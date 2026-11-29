/* LLVM 23 splits the br opcode into LLVMUncondBr / LLVMCondBr; older
 * releases have one LLVMBr for both. ZAN_OP_IS_BR matches either form
 * (same definition as optimizer.c). */
#ifndef ZAN_OP_IS_BR
#if ZAN_LLVM_MAJOR >= 23
#define ZAN_OP_IS_BR(op) ((op) == LLVMUncondBr || (op) == LLVMCondBr)
#else
#define ZAN_OP_IS_BR(op) ((op) == LLVMBr)
#endif
#endif

bool expr_is_ulong(zan_irgen_t *g, zan_ast_node_t *e, local_scope_t *locals) {
  zan_type_t *t = infer_expr_type(g, e, locals);
  return t && t->kind == TYPE_ULONG;
}
bool expr_is_uint(zan_irgen_t *g, zan_ast_node_t *e, local_scope_t *locals) {
  zan_type_t *t = infer_expr_type(g, e, locals);
  return t && t->kind == TYPE_UINT;
}
bool expr_is_longish(zan_irgen_t *g, zan_ast_node_t *e, local_scope_t *locals) {
  zan_type_t *t = infer_expr_type(g, e, locals);
  return t && (t->kind == TYPE_LONG || t->kind == TYPE_ULONG);
}
bool expr_is_int32(zan_irgen_t *g, zan_ast_node_t *e, local_scope_t *locals) {
  zan_type_t *t = infer_expr_type(g, e, locals);
  return t && t->kind == TYPE_INT;
}
bool expr_is_bool(zan_irgen_t *g, zan_ast_node_t *e, local_scope_t *locals) {
  zan_type_t *t = infer_expr_type(g, e, locals);
  return t && t->kind == TYPE_BOOL;
}
bool expr_is_unsigned_int(zan_irgen_t *g, zan_ast_node_t *e,
                          local_scope_t *locals) {
  zan_type_t *t = infer_expr_type(g, e, locals);
  if (!t)
    return false;
  if (t->kind == TYPE_ULONG || t->kind == TYPE_UINT || t->kind == TYPE_USHORT ||
      t->kind == TYPE_BYTE)
    return true;
  return false;
}
bool expr_is_char(zan_irgen_t *g, zan_ast_node_t *e, local_scope_t *locals) {
  zan_type_t *t = infer_expr_type(g, e, locals);
  return t && t->kind == TYPE_CHAR;
}
zan_symbol_t *expr_class_sym(zan_irgen_t *g, zan_ast_node_t *e,
                             local_scope_t *locals) {
  zan_type_t *t = infer_expr_type(g, e, locals);
  if (t && t->kind == TYPE_TYPE_PARAM)
    t = concretize(g, t);
  if (t && (t->kind == TYPE_CLASS || t->kind == TYPE_STRUCT))
    return t->sym;
  return NULL;
}

/* 返回the field symbol when `e` is a read of a weak instance field */
static zan_symbol_t *weak_field_read_sym(zan_irgen_t *g, zan_ast_node_t *e,
                                         local_scope_t *locals) {
  zan_symbol_t *field = NULL;
  if (!e)
    return NULL;
  if (e->kind == AST_IDENTIFIER) {
    if (local_find(locals, e->ident.name) || !g->current_type_sym)
      return NULL;
    if (get_field_index(g->current_type_sym, e->ident.name) >= 0)
      field = get_field_sym(g->current_type_sym, e->ident.name);
    if (field && field_member_is_static(field))
      return NULL;
  } else if (e->kind == AST_MEMBER_ACCESS && !e->member.null_cond) {
    zan_symbol_t *owner = expr_class_sym(g, e->member.object, locals);
    if (!owner)
      return NULL;
    if (get_field_index(owner, e->member.name) >= 0)
      field = get_field_sym(owner, e->member.name);
    if (field && field_member_is_static(field))
      return NULL;
  }
  return field && (field->modifiers & MOD_WEAK) ? field : NULL;
}
static bool expr_is_definitely_nonnull_obj(zan_ast_node_t *e) {
  if (!e)
    return false;
  switch (e->kind) {
  case AST_THIS_EXPR:
  case AST_BASE_EXPR:
  case AST_NEW_EXPR:
  case AST_STRING_LITERAL:
  case AST_STRING_INTERP:
    return true;
  default:
    return false;
  }
}

/* 直线/线性支配域内同局部非空守卫复用缓存（仅复用首次 emit_soft_base_select
 * 得到的非空 safe_val，绝不覆写 lv->alloca，因此后续 `if (x == null)` 仍读原值，
 * 跨 try/catch/finally/循环/任意重新赋值或地址逃逸均自动失效）。 */
#define ZAN_LOCAL_GUARD_CACHE_SIZE 16
typedef struct {
  zan_irgen_t *g;
  LLVMValueRef fn;
  local_var_t *lv;
  LLVMValueRef alloca_val;
  LLVMValueRef safe_val;
  LLVMBasicBlockRef guard_bb;
  LLVMBasicBlockRef continue_target;
  LLVMBasicBlockRef break_target;
  int eh_armed_count;
  int catch_cleanup_count;
  int finally_count;
  int store_count;
  bool entry_immutable_dom;
} zan_local_guard_entry_t;

static zan_local_guard_entry_t s_lg_cache[ZAN_LOCAL_GUARD_CACHE_SIZE];
static unsigned s_lg_clock = 0;

/* 统计 alloca 的直接 store 次数；若存在任意非 Load/非目标 Store 的逃逸使用返回 -1。 */
static int alloca_safe_store_count(LLVMValueRef alloca_val) {
  if (!alloca_val || !LLVMIsAAllocaInst(alloca_val))
    return -1;
  int stores = 0;
  for (LLVMUseRef u = LLVMGetFirstUse(alloca_val); u; u = LLVMGetNextUse(u)) {
    LLVMValueRef user = LLVMGetUser(u);
    if (!user)
      return -1;
    LLVMOpcode op = LLVMGetInstructionOpcode(user);
    if (op == LLVMLoad)
      continue;
    if (op == LLVMStore && LLVMGetOperand(user, 1) == alloca_val &&
        LLVMGetOperand(user, 0) != alloca_val) {
      stores++;
      continue;
    }
    return -1;
  }
  return stores;
}

static int bb_get_preds(LLVMBasicBlockRef bb, LLVMBasicBlockRef out[3]) {
  int n = 0;
  for (LLVMUseRef u = LLVMGetFirstUse(LLVMBasicBlockAsValue(bb)); u;
       u = LLVMGetNextUse(u)) {
    LLVMValueRef user = LLVMGetUser(u);
    if (!user || !LLVMIsATerminatorInst(user))
      return 99;
    LLVMBasicBlockRef p = LLVMGetInstructionParent(user);
    int dup = 0;
    for (int i = 0; i < n; i++) {
      if (out[i] == p) {
        dup = 1;
        break;
      }
    }
    if (dup)
      continue;
    if (n >= 3)
      return 99;
    out[n++] = p;
  }
  return n;
}

static bool bb_is_exit_only(LLVMBasicBlockRef bb) {
  for (int steps = 0; steps < 32 && bb; steps++) {
    LLVMValueRef t = LLVMGetBasicBlockTerminator(bb);
    if (!t)
      return false;
    LLVMOpcode op = LLVMGetInstructionOpcode(t);
    if (op == LLVMRet || op == LLVMUnreachable || op == LLVMResume)
      return true;
    if (ZAN_OP_IS_BR(op) && LLVMGetNumSuccessors(t) == 1) {
      bb = LLVMGetSuccessor(t, 0);
      continue;
    }
    return false;
  }
  return false;
}

static bool bb_is_unwind_exit_only(LLVMBasicBlockRef bb) {
  if (!bb)
    return false;
  LLVMValueRef t = LLVMGetBasicBlockTerminator(bb);
  if (!t) {
    /* 函数级 ARC cleanup landingpad（fn.lpad.active）在函数尾才补 resume，
     * 函数体发射期间尚无终结指令；try.lpad 总在离开 try 前已闭合为 br try.catch。 */
    LLVMValueRef first = LLVMGetFirstInstruction(bb);
    return !first || LLVMGetInstructionOpcode(first) == LLVMLandingPad;
  }
  return bb_is_exit_only(bb);
}

static bool bb_unconditionally_goes_to(LLVMBasicBlockRef src,
                                       LLVMBasicBlockRef dst) {
  if (!src || !dst)
    return false;
  LLVMValueRef t = LLVMGetBasicBlockTerminator(src);
  if (!t)
    return false;
  LLVMOpcode op = LLVMGetInstructionOpcode(t);
  if (ZAN_OP_IS_BR(op)) {
    unsigned ns = LLVMGetNumSuccessors(t);
    if (ns == 1)
      return LLVMGetSuccessor(t, 0) == dst;
    if (ns == 2) {
      LLVMBasicBlockRef s0 = LLVMGetSuccessor(t, 0);
      LLVMBasicBlockRef s1 = LLVMGetSuccessor(t, 1);
      if (s0 == dst && bb_is_exit_only(s1))
        return true;
      if (s1 == dst && bb_is_exit_only(s0))
        return true;
    }
    return false;
  }
  if (op == LLVMInvoke) {
    return LLVMGetSuccessor(t, 0) == dst &&
           bb_is_unwind_exit_only(LLVMGetSuccessor(t, 1));
  }
  return false;
}

/* 保守判定 target 是否位于“从 entry 出发至今所有非早退路径必经主干”上：
 * 若成立，则 target 支配此后在本函数内发射的所有正常基本块（跨后续 if/else/
 * switch/循环均成立）。任何尚未闭合的 if.else/if.end 旁路都会立即返回 false。 */
static bool bb_postdominates_entry_so_far(LLVMBasicBlockRef target,
                                          LLVMBasicBlockRef entry) {
  LLVMBasicBlockRef bb = target;
  for (int steps = 0; steps < 128 && bb; steps++) {
    if (bb == entry)
      return true;
    LLVMValueRef first = LLVMGetFirstInstruction(bb);
    if (first && LLVMGetInstructionOpcode(first) == LLVMLandingPad)
      return false;
    LLVMBasicBlockRef preds[3];
    int np = bb_get_preds(bb, preds);
    if (np == 1) {
      if (bb_unconditionally_goes_to(preds[0], bb)) {
        bb = preds[0];
        continue;
      }
      return false;
    }
    if (np == 2) {
      LLVMBasicBlockRef p0[3], p1[3];
      int n0 = bb_get_preds(preds[0], p0);
      int n1 = bb_get_preds(preds[1], p1);
      if (n1 == 1 && p1[0] == preds[0] &&
          bb_unconditionally_goes_to(preds[1], bb)) {
        LLVMValueRef pt = LLVMGetBasicBlockTerminator(preds[0]);
        if (pt && ZAN_OP_IS_BR(LLVMGetInstructionOpcode(pt)) &&
            LLVMGetNumSuccessors(pt) == 2) {
          bb = preds[0];
          continue;
        }
      }
      if (n0 == 1 && p0[0] == preds[1] &&
          bb_unconditionally_goes_to(preds[0], bb)) {
        LLVMValueRef pt = LLVMGetBasicBlockTerminator(preds[1]);
        if (pt && ZAN_OP_IS_BR(LLVMGetInstructionOpcode(pt)) &&
            LLVMGetNumSuccessors(pt) == 2) {
          bb = preds[1];
          continue;
        }
      }
      if (n0 == 1 && n1 == 1 && p0[0] == p1[0] &&
          bb_unconditionally_goes_to(preds[0], bb) &&
          bb_unconditionally_goes_to(preds[1], bb)) {
        LLVMValueRef pt = LLVMGetBasicBlockTerminator(p0[0]);
        if (pt && ZAN_OP_IS_BR(LLVMGetInstructionOpcode(pt)) &&
            LLVMGetNumSuccessors(pt) == 2) {
          bb = p0[0];
          continue;
        }
      }
    }
    return false;
  }
  return false;
}

/* 保守判定 target 是否线性支配 cur：仅沿单前驱边或简单两前驱菱形回溯，
 * 遇到 landingpad 或复杂汇合点即停止。 */
static bool bb_linearly_dominated_by(LLVMBasicBlockRef cur,
                                     LLVMBasicBlockRef target) {
  LLVMBasicBlockRef bb = cur;
  for (int steps = 0; steps < 128 && bb; steps++) {
    if (bb == target)
      return true;
    LLVMValueRef first = LLVMGetFirstInstruction(bb);
    if (first && LLVMGetInstructionOpcode(first) == LLVMLandingPad)
      return false;
    LLVMBasicBlockRef preds[3];
    int np = bb_get_preds(bb, preds);
    if (np == 1) {
      bb = preds[0];
      continue;
    }
    if (np == 2) {
      LLVMBasicBlockRef p0[3], p1[3];
      int n0 = bb_get_preds(preds[0], p0);
      int n1 = bb_get_preds(preds[1], p1);
      if (n1 == 1 && p1[0] == preds[0]) {
        bb = preds[0];
        continue;
      }
      if (n0 == 1 && p0[0] == preds[1]) {
        bb = preds[1];
        continue;
      }
      if (n0 == 1 && n1 == 1 && p0[0] == p1[0]) {
        bb = p0[0];
        continue;
      }
    }
    return false;
  }
  return false;
}

static bool fn_has_goto_label(zan_irgen_t *g) {
  for (int i = 0; i < g->goto_label_count; i++) {
    if (g->goto_labels[i].fn == g->current_fn)
      return true;
  }
  return false;
}

static bool local_guard_cache_eligible(zan_irgen_t *g, local_var_t *lv) {
  if (!g || !g->runtime_checks || !g->current_fn || g->current_async_frame ||
      fn_has_goto_label(g) || !lv)
    return false;
  if (lv->byref_slot || lv->box_cell || lv->async_decl)
    return false;
  return lv->alloca && LLVMIsAAllocaInst(lv->alloca);
}

LLVMValueRef zan_local_guard_lookup(zan_irgen_t *g, local_var_t *lv,
                                    LLVMTypeRef want_ty) {
  if (!local_guard_cache_eligible(g, lv))
    return NULL;
  LLVMBasicBlockRef cur_bb = LLVMGetInsertBlock(g->builder);
  if (!cur_bb)
    return NULL;
  for (int i = 0; i < ZAN_LOCAL_GUARD_CACHE_SIZE; i++) {
    zan_local_guard_entry_t *e = &s_lg_cache[i];
    if (e->g != g || e->fn != g->current_fn || e->lv != lv ||
        e->alloca_val != lv->alloca)
      continue;
    if (e->eh_armed_count != g->eh_armed_count ||
        e->catch_cleanup_count != g->catch_cleanup_count ||
        e->finally_count != g->finally_count)
      continue;
    if (!e->safe_val || (want_ty && LLVMTypeOf(e->safe_val) != want_ty))
      continue;
    int sc = alloca_safe_store_count(lv->alloca);
    if (sc < 0 || sc != e->store_count)
      continue;
    if (e->entry_immutable_dom) {
      LLVMValueRef first = LLVMGetFirstInstruction(cur_bb);
      if (!(first && LLVMGetInstructionOpcode(first) == LLVMLandingPad) &&
          (cur_bb == e->guard_bb ||
           cur_bb != LLVMGetEntryBasicBlock(g->current_fn)))
        return e->safe_val;
    }
    if (e->continue_target != g->continue_target ||
        e->break_target != g->break_target)
      continue;
    if (bb_linearly_dominated_by(cur_bb, e->guard_bb))
      return e->safe_val;
  }
  return NULL;
}

void zan_local_guard_record(zan_irgen_t *g, local_var_t *lv,
                            LLVMValueRef safe_val) {
  if (!safe_val || !local_guard_cache_eligible(g, lv))
    return;
  LLVMBasicBlockRef cur_bb = LLVMGetInsertBlock(g->builder);
  if (!cur_bb)
    return;
  int sc = alloca_safe_store_count(lv->alloca);
  if (sc < 0)
    return;
  bool zan_local_never_reassigned(zan_irgen_t *, zan_istr_t);
  bool entry_imm =
      g->eh_armed_count == 0 && g->catch_cleanup_count == 0 &&
      g->finally_count == 0 && g->continue_target == NULL &&
      g->break_target == NULL &&
      bb_postdominates_entry_so_far(cur_bb,
                                    LLVMGetEntryBasicBlock(g->current_fn)) &&
      zan_local_never_reassigned(g, lv->name);
  int slot = -1;
  for (int i = 0; i < ZAN_LOCAL_GUARD_CACHE_SIZE; i++) {
    if (s_lg_cache[i].g == g && s_lg_cache[i].fn == g->current_fn &&
        s_lg_cache[i].lv == lv) {
      if (s_lg_cache[i].entry_immutable_dom && !entry_imm)
        return; /* 保留更强的全函数主干支配记录，不被内层分支覆盖 */
      slot = i;
      break;
    }
  }
  if (slot < 0)
    slot = (int)(s_lg_clock++ % ZAN_LOCAL_GUARD_CACHE_SIZE);
  s_lg_cache[slot] = (zan_local_guard_entry_t){
      .g = g,
      .fn = g->current_fn,
      .lv = lv,
      .alloca_val = lv->alloca,
      .safe_val = safe_val,
      .guard_bb = cur_bb,
      .continue_target = g->continue_target,
      .break_target = g->break_target,
      .eh_armed_count = g->eh_armed_count,
      .catch_cleanup_count = g->catch_cleanup_count,
      .finally_count = g->finally_count,
      .store_count = sc,
      .entry_immutable_dom = entry_imm,
  };
}
void emit_weak_read_guard(zan_irgen_t *g, zan_ast_node_t *read_expr,
                          LLVMValueRef value, zan_loc_t loc,
                          local_scope_t *locals) {
  if (expr_is_definitely_nonnull_obj(read_expr))
    return;
  zan_type_t *rt = infer_expr_type(g, read_expr, locals);
  bool reflike = rt && (rt->kind == TYPE_OBJECT || rt->kind == TYPE_CLASS ||
                        rt->kind == TYPE_INTERFACE ||
                        rt->kind == TYPE_TYPE_PARAM || rt->kind == TYPE_ERROR);
  if (reflike && value &&
      LLVMGetTypeKind(LLVMTypeOf(value)) == LLVMPointerTypeKind) {
    LLVMValueRef is_null =
        zan_icmp(g->builder, LLVMIntEQ, value, LLVMConstNull(LLVMTypeOf(value)),
                 "recv.null");
    char msg[256];
    if (read_expr && read_expr->kind == AST_IDENTIFIER)
      snprintf(msg, sizeof(msg), "null reference: receiver '%.*s' is null",
               (int)read_expr->ident.name.len, read_expr->ident.name.str);
    else
      snprintf(msg, sizeof(msg),
               "null reference where an object is required (member access)");
    emit_runtime_check(g, is_null, loc, msg);
  }
  zan_symbol_t *field = weak_field_read_sym(g, read_expr, locals);
  if (!field || !value ||
      LLVMGetTypeKind(LLVMTypeOf(value)) != LLVMPointerTypeKind)
    return;
  LLVMTypeRef ptr_type = LLVMTypeOf(value);
  LLVMValueRef is_null = zan_icmp(g->builder, LLVMIntEQ, value,
                                  LLVMConstNull(ptr_type), "weak.null");
  char msg[256];
  snprintf(msg, sizeof(msg), "null reference: weak field '%.*s' was cleared",
           (int)field->name.len, field->name.str);
  emit_runtime_check(g, is_null, loc, msg);
}
static LLVMValueRef guard_member_object_value(zan_irgen_t *g,
                                              zan_ast_node_t *member,
                                              local_scope_t *locals,
                                              bool async_gate,
                                              LLVMValueRef value) {
  local_var_t *cache_lv = NULL;
  if (member && !member->member.null_cond && !async_gate && value &&
      LLVMGetTypeKind(LLVMTypeOf(value)) == LLVMPointerTypeKind &&
      member->member.object && member->member.object->kind == AST_IDENTIFIER &&
      !weak_field_read_sym(g, member->member.object, locals)) {
    zan_type_t *rt0 = infer_expr_type(g, member->member.object, locals);
    bool reflike0 =
        rt0 && (rt0->kind == TYPE_OBJECT || rt0->kind == TYPE_CLASS ||
                rt0->kind == TYPE_INTERFACE || rt0->kind == TYPE_TYPE_PARAM ||
                rt0->kind == TYPE_ERROR);
    if (reflike0) {
      cache_lv = local_find(locals, member->member.object->ident.name);
      if (cache_lv) {
        LLVMValueRef hit =
            zan_local_guard_lookup(g, cache_lv, LLVMTypeOf(value));
        if (hit)
          return hit;
      }
    }
  }
  if (member && !member->member.null_cond)
    emit_weak_read_guard(g, member->member.object, value,
                         member->member.object->loc, locals);
  if (member && value &&
      !expr_is_definitely_nonnull_obj(member->member.object) &&
      LLVMGetTypeKind(LLVMTypeOf(value)) == LLVMPointerTypeKind) {
    zan_type_t *rt = infer_expr_type(g, member->member.object, locals);
    bool reflike =
        rt && (rt->kind == TYPE_OBJECT || rt->kind == TYPE_CLASS ||
               rt->kind == TYPE_INTERFACE || rt->kind == TYPE_TYPE_PARAM ||
               rt->kind == TYPE_ERROR);
    if (reflike && !member->member.null_cond) {
      LLVMValueRef isnull =
          zan_icmp(g->builder, LLVMIntEQ, value,
                   LLVMConstNull(LLVMTypeOf(value)), "recv.null");
      /* A550：async 被调者 + null 接收者不能走软基址——scratch 会被
       * 当协程帧调度，协程序言的虚表派发/retain 读哨兵字节。走到这里
       * = 不在 try（在 try 的 emit_weak_read_guard 已 longjmp 转
       * NRE），async 调用没有有效续延，响亮中止；同步调用维持软基址
       * （成员访问触发软诊断，报告后继续）。 */
      if (async_gate) {
        LLVMValueRef gfn =
            LLVMGetBasicBlockParent(LLVMGetInsertBlock(g->builder));
        LLVMBasicBlockRef live_bb =
            LLVMAppendBasicBlockInContext(g->ctx, gfn, "recv.live");
        LLVMBasicBlockRef dead_bb =
            LLVMAppendBasicBlockInContext(g->ctx, gfn, "recv.dead");
        LLVMBuildCondBr(g->builder, isnull, dead_bb, live_bb);
        LLVMPositionBuilderAtEnd(g->builder, dead_bb);
        LLVMTypeRef abty =
            LLVMFunctionType(LLVMVoidTypeInContext(g->ctx), NULL, 0, 0);
        zan_call2(g->builder, abty, get_libc_fn(g, "abort", abty), NULL, 0, "");
        LLVMBuildUnreachable(g->builder);
        LLVMPositionBuilderAtEnd(g->builder, live_bb);
        return value;
      }
      value =
          emit_soft_base_select(g, value, isnull, member->member.object->loc);
      if (cache_lv)
        zan_local_guard_record(g, cache_lv, value);
    }
  }
  return value;
}

LLVMValueRef emit_guarded_member_object_ex(zan_irgen_t *g,
                                           zan_ast_node_t *member,
                                           local_scope_t *locals,
                                           bool async_gate) {
  LLVMValueRef value = emit_expr(g, member->member.object, locals);
  return guard_member_object_value(g, member, locals, async_gate, value);
}

LLVMValueRef emit_hold_call_receiver(zan_irgen_t *g, zan_ast_node_t *object,
                                     LLVMValueRef value,
                                     local_scope_t *locals) {
  zan_type_t *type = infer_expr_type(g, object, locals);
  if (g->current_fn_no_runtime || !object || !type ||
      (type->kind != TYPE_CLASS && type->kind != TYPE_INTERFACE) ||
      object->kind == AST_THIS_EXPR || object->kind == AST_BASE_EXPR ||
      expr_yields_owned_rc_value(g, object, locals) ||
      LLVMGetTypeKind(LLVMTypeOf(value)) != LLVMPointerTypeKind)
    return NULL;
  /* 自持引用且全函数不改指向的局部/参数：调用期间引用不会消失，免钉住
   * （stmt/stmt_borrow.c zan_receiver_needs_no_pin） */
  bool zan_receiver_needs_no_pin(zan_irgen_t *, zan_ast_node_t *,
                                 local_scope_t *);
  if (zan_receiver_needs_no_pin(g, object, locals))
    return NULL;
  bool zan_borrowed_local_receiver_needs_no_pin(zan_irgen_t *, zan_ast_node_t *,
                                                zan_ast_node_t *,
                                                local_scope_t *);
  if (zan_borrowed_local_receiver_needs_no_pin(g, object, g->hold_call_expr,
                                               locals))
    return NULL;
  /* arr[i].M(...) where nothing in the call can write an array slot */
  bool zan_elem_receiver_needs_no_pin(zan_irgen_t *, zan_ast_node_t *,
                                      zan_ast_node_t *, local_scope_t *);
  if (zan_elem_receiver_needs_no_pin(g, object, g->hold_call_expr, locals))
    return NULL;
  bool zan_field_receiver_needs_no_pin(zan_irgen_t *, zan_ast_node_t *,
                                       zan_ast_node_t *, local_scope_t *);
  if (zan_field_receiver_needs_no_pin(g, object, g->hold_call_expr, locals))
    return NULL;
  /* Protect the loaded value before null guards substitute scratch. Even an
   * owned local's slot can be cleared by a ref argument before dispatch. */
  emit_retain_obj_value(g, value);
  emit_eh_tmp_push_obj(g, value);
  return value;
}

LLVMValueRef emit_call_member_object(zan_irgen_t *g, zan_ast_node_t *member,
                                     local_scope_t *locals, bool async_gate,
                                     LLVMValueRef *borrowed_owner) {
  zan_type_t *ot = infer_expr_type(g, member->member.object, locals);
  if (ot && ot->kind == TYPE_STRUCT && !ot->is_nullable &&
      !is_span_type(ot) && !is_inline_array_type(ot) &&
      !is_vec_type(ot) &&
      !(ot->name.len == 7 && memcmp(ot->name.str, "decimal", 7) == 0)) {
    LLVMValueRef lval = emit_ref_lvalue_ptr(g, member->member.object, locals);
    if (lval) {
      *borrowed_owner = NULL;
      return lval;
    }
  }
  LLVMValueRef value = emit_expr(g, member->member.object, locals);
  *borrowed_owner =
      emit_hold_call_receiver(g, member->member.object, value, locals);
  return guard_member_object_value(g, member, locals, async_gate, value);
}

void emit_drop_call_receiver(zan_irgen_t *g, LLVMValueRef borrowed_owner) {
  if (!borrowed_owner)
    return;
  emit_eh_tmp_pop(g);
  emit_release_obj_value(g, borrowed_owner);
}

/* 读路径（字段/下标/属性等）维持原口径：软基址替换，报告后继续。 */
LLVMValueRef emit_guarded_member_object(zan_irgen_t *g, zan_ast_node_t *member,
                                        local_scope_t *locals) {
  return emit_guarded_member_object_ex(g, member, locals, false);
}
bool class_implements_iface(zan_symbol_t *cls, zan_symbol_t *iface) {
  /* 与 checker 共用 binder 里的同一份判定：两边对"接口方法算不算这个
   * 类型的成员"必须口径一致，否则 checker 报"没有这个方法"而 irgen
   * 又能把同一个调用发出去。 */
  return zan_binder_class_implements_iface(cls, iface);
}
zan_symbol_t *get_method_sym(zan_symbol_t *cls, zan_istr_t name);
bool zan_type_defines(zan_irgen_t *g, const char *type_name,
                      const char *method) {
  if (!g || !g->binder)
    return false;
  zan_istr_t tn = {(char *)type_name, (uint32_t)strlen(type_name)};
  zan_symbol_t *sym = zan_binder_lookup(g->binder, tn);
  if (!sym || !sym->type)
    return false;
  if (sym->type->kind != TYPE_CLASS && sym->type->kind != TYPE_STRUCT)
    return false;
  zan_istr_t mn = {(char *)method, (uint32_t)strlen(method)};
  return get_method_sym(sym, mn) != NULL;
}

/* A443：Convert.ToString 的真重载进 stdlib 后，内建特判只该在「实参与
 * 某个 ToString 重载的形参**精确同型**」时让路——精确匹配的实参由静态
 * 解析（irgen_call.c 的 resolve_overload_typed 路径）发真方法；其余形状
 * （可空/object/枚举/数组/协变数值）继续走内建：内建的形状覆盖面
 * （可空 emit_to_cstr_u、object 指针拷贝、class/struct/array/delegate 的
 * A463 拒绝措辞）是 reject/golden 锁住的既有行为，真方法的参数表表达
 * 不了，宽容打分更会把可空的 box 指针当 i64 送进真方法（LLVM verify 炸）。 */
bool zan_convert_tostring_exact_decl(zan_irgen_t *g, zan_ast_node_t *arg,
                                     local_scope_t *locals) {
  if (!g || !g->binder || !arg)
    return false;
  zan_istr_t tn = {"Convert", 7};
  zan_symbol_t *sym = zan_binder_lookup(g->binder, tn);
  if (!sym || !sym->type ||
      (sym->type->kind != TYPE_CLASS && sym->type->kind != TYPE_STRUCT))
    return false;
  zan_type_t *at = infer_expr_type(g, arg, locals);
  if (!at || type_mentions_tp(at))
    return false;
  for (int i = 0; i < sym->member_count; i++) {
    zan_symbol_t *m = sym->members[i];
    if (m->kind != SYM_METHOD || !m->decl || m->decl->kind != AST_METHOD_DECL)
      continue;
    if (m->name.len != 8 || memcmp(m->name.str, "ToString", 8) != 0)
      continue;
    if (m->decl->method_decl.params.count != 1)
      continue;
    zan_type_t *pt = method_param_type(g, m, 0);
    if (pt && types_concrete_equal(pt, at))
      return true;
  }
  return false;
}
void emit_runtime_check(zan_irgen_t *g, LLVMValueRef is_error, zan_loc_t loc,
                        const char *msg);

static void zan_arr_hdr_store(zan_irgen_t *g, LLVMValueRef raw, int off,
                              LLVMValueRef val, const char *name) {
  LLVMTypeRef i64 = LLVMInt64TypeInContext(g->ctx);
  LLVMTypeRef i8 = LLVMInt8TypeInContext(g->ctx);
  LLVMValueRef o = LLVMConstInt(i64, (unsigned long long)off, 0);
  LLVMValueRef p = LLVMBuildGEP2(g->builder, i8, raw, &o, 1, name);
  LLVMBuildStore(
      g->builder, val,
      LLVMBuildBitCast(g->builder, p, LLVMPointerType(i64, 0), name));
}

static void zan_register_array(zan_irgen_t *g, LLVMValueRef array,
                               LLVMValueRef bytes, uint64_t data_offset,
                               zan_type_t *elem_type) {
  LLVMValueRef fn = g->rt_live_register_array;
  if (!fn)
    return;
  LLVMValueRef offset =
      LLVMConstInt(LLVMInt64TypeInContext(g->ctx), data_offset, 0);
  LLVMValueRef refs = LLVMConstInt(LLVMInt32TypeInContext(g->ctx),
                                   is_rc_managed_type(elem_type), 0);
  LLVMValueRef args[] = {array, bytes, offset, refs};
  LLVMValueRef zan_emit_live_on(zan_irgen_t *);
  void zan_emit_call_if(zan_irgen_t *, LLVMValueRef, LLVMValueRef,
                        LLVMValueRef *, unsigned);
  zan_emit_call_if(g, zan_emit_live_on(g), fn, args, 4);
}

static LLVMValueRef zan_array_alloc_impl(zan_irgen_t *g, LLVMValueRef total,
                                         LLVMValueRef count,
                                         zan_type_t *elem_type, int zero_init) {
  LLVMTypeRef i64 = LLVMInt64TypeInContext(g->ctx);
  LLVMTypeRef i8 = LLVMInt8TypeInContext(g->ctx);
  LLVMTypeRef i8ptr = LLVMPointerType(i8, 0);
  LLVMValueRef max_i64 = LLVMConstInt(i64, UINT64_MAX, 0);
  LLVMValueRef header = LLVMConstInt(i64, ZAN_ARR_HDR_SIZE, 0);
  LLVMValueRef max_total = LLVMBuildSub(g->builder, max_i64, header, "arr.max");
  LLVMValueRef overflow =
      zan_icmp(g->builder, LLVMIntUGT, total, max_total, "arr.overflow");
  emit_runtime_check(g, overflow, (zan_loc_t){0}, "array allocation overflow");
  total = LLVMBuildSelect(g->builder, overflow, LLVMConstInt(i64, 0, 0), total,
                          "arr.total.safe");
  count = LLVMBuildSelect(g->builder, overflow, LLVMConstInt(i64, 0, 0), count,
                          "arr.count.safe");
  LLVMValueRef bytes = LLVMBuildAdd(g->builder, total, header, "arr.bytes");
  LLVMValueRef raw;
  if (zero_init) {
    raw = zan_call2(
        g->builder, LLVMFunctionType(i8ptr, (LLVMTypeRef[]){i64, i64}, 2, 0),
        get_calloc_fn(g), (LLVMValueRef[]){bytes, LLVMConstInt(i64, 1, 0)}, 2,
        "arr.raw");
  } else {
    /* 仅用于调用方随即全量 memcpy 覆盖载荷的纯标量数组，省去无效 calloc 清零 */
    raw = zan_call2(g->builder,
                    LLVMFunctionType(i8ptr, (LLVMTypeRef[]){i64}, 1, 0),
                    g->fn_malloc, &bytes, 1, "arr.raw");
  }
  if (g->current_fn) {
    zan_irgen_emit_oom_check(g, g->current_fn, raw);
  } else {
    LLVMValueRef null_raw = LLVMBuildIsNull(g->builder, raw, "arr.null");
    emit_runtime_check_noreturn(g, null_raw, (zan_loc_t){0},
                                "array allocation failed");
  }
  emit_rt_alloc_add(g, bytes);
  zan_arr_hdr_store(g, raw, ZAN_ARR_HDR_SIZE + ZAN_ARR_RC_OFF,
                    LLVMConstInt(i64, 1, 0), "arr.rc");
  zan_arr_hdr_store(g, raw, ZAN_ARR_HDR_SIZE + ZAN_ARR_RC_MAGIC_OFF,
                    LLVMConstInt(i64, ZAN_ARRAY_RC_MAGIC, 0), "arr.rcmagic");
  zan_arr_hdr_store(g, raw, ZAN_ARR_HDR_SIZE + ZAN_ARR_COUNT_OFF, count,
                    "arr.count");
  if (elem_type && is_rc_managed_type(elem_type)) {
    LLVMValueRef desc = get_array_desc(g, elem_type);
    LLVMValueRef desc_i64 =
        LLVMBuildPtrToInt(g->builder, desc, i64, "arr.desci");
    zan_arr_hdr_store(g, raw, ZAN_ARR_HDR_SIZE + ZAN_HDR_WORD_OFF, desc_i64,
                      "arr.desc");
  } else {
    zan_arr_hdr_store(g, raw, ZAN_ARR_HDR_SIZE + ZAN_HDR_WORD_OFF,
                      LLVMConstInt(i64, ZAN_ARRAY_MAGIC, 0), "arr.magic");
  }
  LLVMValueRef off = LLVMConstInt(i64, ZAN_ARR_HDR_SIZE, 0);
  LLVMValueRef arr_ptr =
      LLVMBuildInBoundsGEP2(g->builder, i8, raw, &off, 1, "arr");
  zan_register_array(g, arr_ptr, bytes, 0, elem_type);
  return arr_ptr;
}
LLVMValueRef zan_array_alloc_typed(zan_irgen_t *g, LLVMValueRef total,
                                   LLVMValueRef count, zan_type_t *elem_type) {
  return zan_array_alloc_impl(g, total, count, elem_type, 1);
}
LLVMValueRef zan_array_alloc_uninit_typed(zan_irgen_t *g, LLVMValueRef total,
                                          LLVMValueRef count,
                                          zan_type_t *elem_type) {
  return zan_array_alloc_impl(g, total, count, elem_type, 0);
}
LLVMValueRef zan_array_alloc(zan_irgen_t *g, LLVMValueRef total,
                             LLVMValueRef count) {
  return zan_array_alloc_impl(g, total, count, NULL, 1);
}
LLVMValueRef zan_array_len(zan_irgen_t *g, LLVMValueRef arr) {
  LLVMTypeRef i64 = LLVMInt64TypeInContext(g->ctx);
  LLVMTypeRef i8 = LLVMInt8TypeInContext(g->ctx);
  LLVMValueRef off =
      LLVMConstInt(i64, (unsigned long long)ZAN_ARR_COUNT_OFF, 1);
  LLVMValueRef hdr = LLVMBuildGEP2(g->builder, i8, arr, &off, 1, "arr.hdrp");
  LLVMValueRef len = LLVMBuildLoad2(
      g->builder, i64,
      LLVMBuildBitCast(g->builder, hdr, LLVMPointerType(i64, 0), "arr.hdrc"),
      "arr.len");
  LLVMSetAlignment(len, 8);
  /* 数组长度在分配后终生不可变，标 invariant.load 供 GVN/LICM/BCE 折叠与外提 */
  unsigned inv_kind = LLVMGetMDKindIDInContext(g->ctx, "invariant.load", 14);
  LLVMSetMetadata(len, inv_kind, LLVMMDNodeInContext(g->ctx, NULL, 0));
  zan_tbaa_tag_array_len(g, len);
  /* 长度恒非负（建数组时负长/溢出都已钳成 0；soft 空数组的 scratch 页该位是
   * 1<<62，同样落在范围内）。
   * !range [0, INT64_MAX) 让 InstCombine 把下标检查 `idx < 0 || idx >= len`
   * 并成一次无符号比较 `(u64)sext(idx) >= len`：每次数组访问少一对比较+分支
   * （分块划分排序 0.16 → 0.14 s）。 */
  unsigned range_kind = LLVMGetMDKindIDInContext(g->ctx, "range", 5);
  LLVMMetadataRef range_ops[2] = {
      LLVMValueAsMetadata(LLVMConstInt(i64, 0, 0)),
      LLVMValueAsMetadata(LLVMConstInt(i64, (unsigned long long)INT64_MAX, 0))};
  LLVMSetMetadata(
      len, range_kind,
      LLVMMetadataAsValue(g->ctx, LLVMMDNodeInContext2(g->ctx, range_ops, 2)));
  return len;
}
LLVMValueRef zan_mdarray_alloc(zan_irgen_t *g, LLVMValueRef *dims, int rank,
                               LLVMTypeRef elem_llvm, zan_type_t *elem_type) {
  LLVMTypeRef i64 = LLVMInt64TypeInContext(g->ctx);
  LLVMTypeRef i8 = LLVMInt8TypeInContext(g->ctx);
  LLVMTypeRef i8ptr = LLVMPointerType(i8, 0);
  LLVMValueRef total = LLVMConstInt(i64, 1, 0);
  for (int d = 0; d < rank; d++)
    total = zan_mul(g->builder, total, dims[d], "md.total");
  LLVMValueRef neg = zan_icmp(g->builder, LLVMIntSLT, total,
                              LLVMConstInt(i64, 0, 0), "md.neg");
  emit_runtime_check(g, neg, (zan_loc_t){0}, "array allocation overflow");
  total = LLVMBuildSelect(g->builder, neg, LLVMConstInt(i64, 0, 0), total,
                          "md.total.safe");
  LLVMValueRef hdr =
      LLVMConstInt(i64, (unsigned long long)(ZAN_ARR_HDR_SIZE + 8 * rank), 0);
  LLVMValueRef bytes =
      zan_add(g->builder, hdr,
              zan_mul(g->builder, total, LLVMSizeOf(elem_llvm), "md.bytes"),
              "md.totalb");
  LLVMValueRef nbytes =
      zan_icmp(g->builder, LLVMIntSLT, bytes, LLVMConstInt(i64, 0, 0), "md.nb");
  emit_runtime_check(g, nbytes, (zan_loc_t){0}, "array allocation overflow");
  bytes = LLVMBuildSelect(g->builder, nbytes,
                          LLVMConstInt(i64, ZAN_ARR_HDR_SIZE + 8 * rank, 0),
                          bytes, "md.bytes.safe");
  LLVMValueRef raw = zan_call2(
      g->builder, LLVMFunctionType(i8ptr, (LLVMTypeRef[]){i64, i64}, 2, 0),
      get_calloc_fn(g), (LLVMValueRef[]){bytes, LLVMConstInt(i64, 1, 0)}, 2,
      "md.raw");
  if (g->current_fn) {
    zan_irgen_emit_oom_check(g, g->current_fn, raw);
  } else {
    LLVMValueRef null_raw = LLVMBuildIsNull(g->builder, raw, "md.null");
    emit_runtime_check_noreturn(g, null_raw, (zan_loc_t){0},
                                "array allocation failed");
  }
  emit_rt_alloc_add(g, bytes);
  LLVMValueRef hdri64 =
      LLVMBuildBitCast(g->builder, raw, LLVMPointerType(i64, 0), "md.hdr");
  zan_arr_hdr_store(g, raw, ZAN_ARR_HDR_SIZE + ZAN_ARR_RC_OFF,
                    LLVMConstInt(i64, 1, 0), "md.rc");
  zan_arr_hdr_store(g, raw, ZAN_ARR_HDR_SIZE + ZAN_ARR_RC_MAGIC_OFF,
                    LLVMConstInt(i64, ZAN_ARRAY_RC_MAGIC, 0), "md.rcmagic");
  zan_arr_hdr_store(g, raw, ZAN_ARR_HDR_SIZE + ZAN_ARR_COUNT_OFF, total,
                    "md.count");
  zan_arr_hdr_store(g, raw, ZAN_ARR_HDR_SIZE + ZAN_HDR_WORD_OFF,
                    LLVMConstInt(i64, rank, 0), "md.rank");
  for (int d = 0; d < rank; d++) {
    LLVMValueRef off =
        LLVMConstInt(i64, ZAN_ARR_HDR_SIZE / 8 + (unsigned long long)d, 0);
    LLVMBuildStore(
        g->builder, dims[d],
        LLVMBuildInBoundsGEP2(g->builder, i64, hdri64, &off, 1, "md.dim"));
  }
  LLVMValueRef hdr_off = LLVMConstInt(i64, ZAN_ARR_HDR_SIZE, 0);
  LLVMValueRef arr_ptr =
      LLVMBuildInBoundsGEP2(g->builder, i8, raw, &hdr_off, 1, "md.arr");
  zan_register_array(g, arr_ptr, bytes, (uint64_t)rank * 8, elem_type);
  return arr_ptr;
}

static LLVMValueRef zan_itoa_fn(zan_irgen_t *g) {
  LLVMValueRef fn = LLVMGetNamedFunction(g->mod, "__zan_itoa");
  if (fn)
    return fn;
  LLVMTypeRef i8 = LLVMInt8TypeInContext(g->ctx);
  LLVMTypeRef i8ptr = LLVMPointerType(i8, 0);
  LLVMTypeRef i32t = LLVMInt32TypeInContext(g->ctx);
  LLVMTypeRef i64t = LLVMInt64TypeInContext(g->ctx);
  LLVMTypeRef fnty =
      LLVMFunctionType(i64t, (LLVMTypeRef[]){i8ptr, i64t, i32t}, 3, 0);
  fn = LLVMAddFunction(g->mod, "__zan_itoa", fnty);
  LLVMSetLinkage(fn, LLVMInternalLinkage);

  LLVMBasicBlockRef saved = LLVMGetInsertBlock(g->builder);
  LLVMBasicBlockRef entry = LLVMAppendBasicBlockInContext(g->ctx, fn, "entry");
  LLVMBasicBlockRef loop = LLVMAppendBasicBlockInContext(g->ctx, fn, "loop");
  LLVMBasicBlockRef sign = LLVMAppendBasicBlockInContext(g->ctx, fn, "sign");
  LLVMBasicBlockRef neg_bb = LLVMAppendBasicBlockInContext(g->ctx, fn, "neg");
  LLVMBasicBlockRef copy = LLVMAppendBasicBlockInContext(g->ctx, fn, "copy");

  LLVMPositionBuilderAtEnd(g->builder, entry);
  LLVMValueRef buf = LLVMGetParam(fn, 0);
  LLVMValueRef val = LLVMGetParam(fn, 1);
  LLVMValueRef uns = LLVMGetParam(fn, 2);
  LLVMTypeRef tmp_ty = LLVMArrayType(i8, 24);
  LLVMValueRef tmp = LLVMBuildAlloca(g->builder, tmp_ty, "itoa.tmp");
  LLVMValueRef zero64 = LLVMConstInt(i64t, 0, 0);
  LLVMValueRef ten = LLVMConstInt(i64t, 10, 0);
  LLVMValueRef is_signed = zan_icmp(g->builder, LLVMIntEQ, uns,
                                    LLVMConstInt(i32t, 0, 0), "itoa.signed");
  LLVMValueRef is_lt0 =
      zan_icmp(g->builder, LLVMIntSLT, val, zero64, "itoa.lt0");
  LLVMValueRef is_neg = LLVMBuildAnd(g->builder, is_signed, is_lt0, "itoa.neg");
  LLVMValueRef mag = LLVMBuildSelect(g->builder, is_neg,
                                     LLVMBuildNeg(g->builder, val, "itoa.abs"),
                                     val, "itoa.mag");
  LLVMBuildBr(g->builder, loop);

  LLVMPositionBuilderAtEnd(g->builder, loop);
  LLVMValueRef v = LLVMBuildPhi(g->builder, i64t, "itoa.v");
  LLVMValueRef pos = LLVMBuildPhi(g->builder, i64t, "itoa.pos");
  LLVMValueRef q = LLVMBuildUDiv(g->builder, v, ten, "itoa.q");
  LLVMValueRef r = LLVMBuildURem(g->builder, v, ten, "itoa.r");
  LLVMValueRef next_pos =
      LLVMBuildSub(g->builder, pos, LLVMConstInt(i64t, 1, 0), "itoa.pos1");
  LLVMValueRef digit = LLVMBuildTrunc(
      g->builder,
      LLVMBuildAdd(g->builder, r, LLVMConstInt(i64t, '0', 0), "itoa.ch"), i8,
      "itoa.ch8");
  LLVMValueRef gep_idx[] = {zero64, next_pos};
  LLVMBuildStore(g->builder, digit,
                 LLVMBuildGEP2(g->builder, tmp_ty, tmp, gep_idx, 2, "itoa.dp"));
  LLVMValueRef more = zan_icmp(g->builder, LLVMIntNE, q, zero64, "itoa.more");
  LLVMBuildCondBr(g->builder, more, loop, sign);
  LLVMAddIncoming(v, (LLVMValueRef[]){mag, q},
                  (LLVMBasicBlockRef[]){entry, loop}, 2);
  LLVMAddIncoming(pos, (LLVMValueRef[]){LLVMConstInt(i64t, 24, 0), next_pos},
                  (LLVMBasicBlockRef[]){entry, loop}, 2);

  LLVMPositionBuilderAtEnd(g->builder, sign);
  LLVMBuildCondBr(g->builder, is_neg, neg_bb, copy);

  LLVMPositionBuilderAtEnd(g->builder, neg_bb);
  LLVMValueRef minus_pos =
      LLVMBuildSub(g->builder, next_pos, LLVMConstInt(i64t, 1, 0), "itoa.mpos");
  LLVMValueRef minus_idx[] = {zero64, minus_pos};
  LLVMBuildStore(
      g->builder, LLVMConstInt(i8, '-', 0),
      LLVMBuildGEP2(g->builder, tmp_ty, tmp, minus_idx, 2, "itoa.mp"));
  LLVMBuildBr(g->builder, copy);

  LLVMPositionBuilderAtEnd(g->builder, copy);
  LLVMValueRef start = LLVMBuildPhi(g->builder, i64t, "itoa.start");
  LLVMAddIncoming(start, (LLVMValueRef[]){next_pos, minus_pos},
                  (LLVMBasicBlockRef[]){sign, neg_bb}, 2);
  LLVMValueRef len =
      LLVMBuildSub(g->builder, LLVMConstInt(i64t, 24, 0), start, "itoa.len");
  LLVMValueRef src_idx[] = {zero64, start};
  LLVMValueRef src =
      LLVMBuildGEP2(g->builder, tmp_ty, tmp, src_idx, 2, "itoa.src");
  LLVMTypeRef memcpy_ty =
      LLVMFunctionType(i8ptr, (LLVMTypeRef[]){i8ptr, i8ptr, i64t}, 3, 0);
  zan_call2(g->builder, memcpy_ty, get_libc_fn(g, "memcpy", memcpy_ty),
            (LLVMValueRef[]){buf, src, len}, 3, "");
  LLVMBuildStore(g->builder, LLVMConstInt(i8, 0, 0),
                 LLVMBuildGEP2(g->builder, i8, buf, &len, 1, "itoa.end"));
  LLVMBuildRet(g->builder, len);

  if (saved)
    LLVMPositionBuilderAtEnd(g->builder, saved);
  return fn;
}

/* 发射`__zan_itoa(buf, val, is_unsigned)`; `val` must already be i64 */
static LLVMValueRef zan_emit_itoa(zan_irgen_t *g, LLVMValueRef buf,
                                  LLVMValueRef val, bool is_unsigned) {
  LLVMTypeRef i8ptr = LLVMPointerType(LLVMInt8TypeInContext(g->ctx), 0);
  LLVMTypeRef i32t = LLVMInt32TypeInContext(g->ctx);
  LLVMTypeRef i64t = LLVMInt64TypeInContext(g->ctx);
  LLVMTypeRef fnty =
      LLVMFunctionType(i64t, (LLVMTypeRef[]){i8ptr, i64t, i32t}, 3, 0);
  return zan_call2(
      g->builder, fnty, zan_itoa_fn(g),
      (LLVMValueRef[]){buf, val, LLVMConstInt(i32t, is_unsigned ? 1 : 0, 0)}, 3,
      "itoa.n");
}
bool istr_matches_class(zan_istr_t name, const char *cls) {
  if (!name.str)
    return false;
  size_t len = strlen(cls);
  if (name.len == len && memcmp(name.str, cls, len) == 0)
    return true;
  if (name.len > len + 1 && name.str[name.len - len - 1] == '_' &&
      memcmp(name.str + (name.len - len), cls, len) == 0) {
    return true;
  }
  return false;
}
bool is_call_to(zan_ast_node_t *expr, const char *obj, const char *method) {
  if (expr->kind != AST_CALL)
    return false;
  if (expr->call.resolved_sym != NULL && !expr->call.is_intrinsic)
    return false;
  zan_ast_node_t *callee = expr->call.callee;
  if (callee->kind != AST_MEMBER_ACCESS)
    return false;

  zan_istr_t obj_name = {NULL, 0};
  if (callee->member.object->kind == AST_IDENTIFIER) {
    obj_name = callee->member.object->ident.name;
  } else if (callee->member.object->kind == AST_MEMBER_ACCESS) {
    obj_name = callee->member.object->member.name;
  } else {
    return false;
  }

  zan_istr_t method_name = callee->member.name;
  size_t method_len = strlen(method);

  bool obj_ok = istr_matches_class(obj_name, obj);
  if (!obj_ok && expr->call.resolved_sym && expr->call.resolved_sym->parent) {
    obj_ok = istr_matches_class(expr->call.resolved_sym->parent->name, obj);
  }
  if (!obj_ok)
    return false;

  if (method_name.len != method_len ||
      memcmp(method_name.str, method, method_len) != 0)
    return false;
  return true;
}
