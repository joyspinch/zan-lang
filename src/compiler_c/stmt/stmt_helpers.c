#include "irgen_internal.h"
void emit_release_static_rc_fields(zan_irgen_t *g, zan_ast_node_t *unit);
static bool async_slot_type_compatible(zan_type_t *a, zan_type_t *b) {
  if (a == b)
    return true;
  if (!a || !b)
    return false;
  int depth = 0;
  while (a && b && depth < 32) {
    if (a == b)
      return true;
    /* 类型参数一侧放行：预接线槽冻结的是首趟发射的类型（开放泛型），
     * 固定点重发趟已具体化（E→string）——同一帧槽按 LLVM 布局同型，
     * 按开放实参拒接会让重发趟跌回未接线 alloca（mem2reg 提升后跨
     * 挂起丢值：尾声释放读幻影槽 = 泄漏，await 后再读 = NRE）。 */
    if (a->kind == TYPE_TYPE_PARAM || b->kind == TYPE_TYPE_PARAM)
      return true;
    if (a->kind != b->kind)
      return false;
    if (a->name.len != b->name.len ||
        (a->name.len &&
         memcmp(a->name.str, b->name.str, (size_t)a->name.len) != 0))
      return false;
    if (a->type_arg_count != b->type_arg_count)
      return false;
    for (int i = 0; i < a->type_arg_count; i++)
      if (!async_slot_type_compatible(a->type_args[i], b->type_args[i]))
        return false;
    a = a->element_type;
    b = b->element_type;
    depth++;
  }
  return a == b;
}

static bool stmt_contains_label(zan_ast_node_t *st, zan_istr_t name) {
  if (!st)
    return false;
  switch (st->kind) {
  case AST_LABEL_STMT:
    return st->ident.name.len == name.len &&
           memcmp(st->ident.name.str, name.str, (size_t)name.len) == 0;
  case AST_BLOCK:
    for (int i = 0; i < st->block.stmts.count; i++)
      if (stmt_contains_label(st->block.stmts.items[i], name))
        return true;
    break;
  case AST_IF_STMT:
    return stmt_contains_label(st->if_stmt.then_body, name) ||
           stmt_contains_label(st->if_stmt.else_body, name);
  case AST_WHILE_STMT:
  case AST_DO_WHILE_STMT:
    return stmt_contains_label(st->while_stmt.body, name);
  case AST_FOR_STMT:
    return stmt_contains_label(st->for_stmt.body, name);
  case AST_FOREACH_STMT:
    return stmt_contains_label(st->foreach_stmt.body, name);
  case AST_LOCK_STMT:
    return stmt_contains_label(st->lock_stmt.body, name);
  case AST_CHECKED_STMT:
    return stmt_contains_label(st->checked_stmt.body, name);
  case AST_SWITCH_STMT:
    for (int i = 0; i < st->switch_stmt.cases.count; i++)
      if (stmt_contains_label(st->switch_stmt.cases.items[i]->switch_case.body,
                              name))
        return true;
    break;
  case AST_TRY_STMT:
    /* A nested finally owns its own labels. */
    if (stmt_contains_label(st->try_stmt.try_body, name))
      return true;
    for (int i = 0; i < st->try_stmt.catches.count; i++)
      if (stmt_contains_label(st->try_stmt.catches.items[i]->catch_clause.body,
                              name))
        return true;
    break;
  default:
    break;
  }
  return false;
}

/* 收集循环体内被下标访问的 List<T> 局部/形参，供循环 preheader 预做一次
 * 槽宽守卫，打破循环内 __zan_list_repack 与越界检查的循环依赖。 */
#define ZAN_LOOP_LIST_GUARD_MAX 4
static void collect_loop_indexed_lists(zan_ast_node_t *n, local_scope_t *locals,
                                       local_var_t **out, int *count, int depth) {
  if (!n || *count >= ZAN_LOOP_LIST_GUARD_MAX || depth > 16)
    return;
  switch (n->kind) {
  case AST_BLOCK:
    for (int i = 0; i < n->block.stmts.count && *count < ZAN_LOOP_LIST_GUARD_MAX; i++)
      collect_loop_indexed_lists(n->block.stmts.items[i], locals, out, count, depth + 1);
    break;
  case AST_EXPR_STMT:
    collect_loop_indexed_lists(n->expr_stmt.expr, locals, out, count, depth + 1);
    break;
  case AST_VAR_DECL:
    collect_loop_indexed_lists(n->var_decl.initializer, locals, out, count, depth + 1);
    break;
  case AST_IF_STMT:
    collect_loop_indexed_lists(n->if_stmt.cond, locals, out, count, depth + 1);
    collect_loop_indexed_lists(n->if_stmt.then_body, locals, out, count, depth + 1);
    collect_loop_indexed_lists(n->if_stmt.else_body, locals, out, count, depth + 1);
    break;
  case AST_WHILE_STMT:
  case AST_DO_WHILE_STMT:
    collect_loop_indexed_lists(n->while_stmt.cond, locals, out, count, depth + 1);
    collect_loop_indexed_lists(n->while_stmt.body, locals, out, count, depth + 1);
    break;
  case AST_FOR_STMT:
    collect_loop_indexed_lists(n->for_stmt.cond, locals, out, count, depth + 1);
    collect_loop_indexed_lists(n->for_stmt.step, locals, out, count, depth + 1);
    collect_loop_indexed_lists(n->for_stmt.body, locals, out, count, depth + 1);
    break;
  case AST_RETURN_STMT:
    collect_loop_indexed_lists(n->ret.value, locals, out, count, depth + 1);
    break;
  case AST_BINARY:
  case AST_ASSIGNMENT:
    collect_loop_indexed_lists(n->binary.left, locals, out, count, depth + 1);
    collect_loop_indexed_lists(n->binary.right, locals, out, count, depth + 1);
    break;
  case AST_UNARY:
  case AST_POSTFIX_UNARY:
    collect_loop_indexed_lists(n->unary.operand, locals, out, count, depth + 1);
    break;
  case AST_CONDITIONAL:
    collect_loop_indexed_lists(n->conditional.cond, locals, out, count, depth + 1);
    collect_loop_indexed_lists(n->conditional.then_expr, locals, out, count, depth + 1);
    collect_loop_indexed_lists(n->conditional.else_expr, locals, out, count, depth + 1);
    break;
  case AST_CAST_EXPR:
    collect_loop_indexed_lists(n->cast.expr, locals, out, count, depth + 1);
    break;
  case AST_CALL:
    collect_loop_indexed_lists(n->call.callee, locals, out, count, depth + 1);
    for (int i = 0; i < n->call.args.count && *count < ZAN_LOOP_LIST_GUARD_MAX; i++)
      collect_loop_indexed_lists(n->call.args.items[i], locals, out, count, depth + 1);
    break;
  case AST_MEMBER_ACCESS:
    collect_loop_indexed_lists(n->member.object, locals, out, count, depth + 1);
    break;
  case AST_INDEX:
    if (n->index.object && n->index.object->kind == AST_IDENTIFIER) {
      local_var_t *lv = local_find(locals, n->index.object->ident.name);
      if (lv && !lv->byref_slot && !lv->box_cell && lv->alloca &&
          lv->type && type_named(lv->type, "List", 4)) {
        bool dup = false;
        for (int i = 0; i < *count; i++) {
          if (out[i] == lv) { dup = true; break; }
        }
        if (!dup && *count < ZAN_LOOP_LIST_GUARD_MAX)
          out[(*count)++] = lv;
      }
    }
    collect_loop_indexed_lists(n->index.object, locals, out, count, depth + 1);
    collect_loop_indexed_lists(n->index.index, locals, out, count, depth + 1);
    break;
  default:
    break;
  }
}

static bool ast_loop_preserves_list_width(zan_ast_node_t *n, local_var_t *lv,
                                          int depth) {
  if (!n)
    return true;
  if (depth > 24)
    return false;
  switch (n->kind) {
  case AST_INT_LITERAL:
  case AST_FLOAT_LITERAL:
  case AST_DECIMAL_LITERAL:
  case AST_STRING_LITERAL:
  case AST_CHAR_LITERAL:
  case AST_BOOL_LITERAL:
  case AST_NULL_LITERAL:
  case AST_IDENTIFIER:
  case AST_BREAK_STMT:
  case AST_CONTINUE_STMT:
    return true;
  case AST_BLOCK:
    for (int i = 0; i < n->block.stmts.count; i++)
      if (!ast_loop_preserves_list_width(n->block.stmts.items[i], lv, depth + 1))
        return false;
    return true;
  case AST_EXPR_STMT:
    return ast_loop_preserves_list_width(n->expr_stmt.expr, lv, depth + 1);
  case AST_VAR_DECL:
    return ast_loop_preserves_list_width(n->var_decl.initializer, lv, depth + 1);
  case AST_IF_STMT:
    return ast_loop_preserves_list_width(n->if_stmt.cond, lv, depth + 1) &&
           ast_loop_preserves_list_width(n->if_stmt.then_body, lv, depth + 1) &&
           ast_loop_preserves_list_width(n->if_stmt.else_body, lv, depth + 1);
  case AST_WHILE_STMT:
  case AST_DO_WHILE_STMT:
    return ast_loop_preserves_list_width(n->while_stmt.cond, lv, depth + 1) &&
           ast_loop_preserves_list_width(n->while_stmt.body, lv, depth + 1);
  case AST_FOR_STMT:
    return ast_loop_preserves_list_width(n->for_stmt.init, lv, depth + 1) &&
           ast_loop_preserves_list_width(n->for_stmt.cond, lv, depth + 1) &&
           ast_loop_preserves_list_width(n->for_stmt.step, lv, depth + 1) &&
           ast_loop_preserves_list_width(n->for_stmt.body, lv, depth + 1);
  case AST_BINARY:
    return ast_loop_preserves_list_width(n->binary.left, lv, depth + 1) &&
           ast_loop_preserves_list_width(n->binary.right, lv, depth + 1);
  case AST_ASSIGNMENT:
    if (n->binary.left && n->binary.left->kind == AST_IDENTIFIER &&
        n->binary.left->ident.name.len == lv->name.len &&
        memcmp(n->binary.left->ident.name.str, lv->name.str,
               (size_t)lv->name.len) == 0)
      return false;
    return ast_loop_preserves_list_width(n->binary.left, lv, depth + 1) &&
           ast_loop_preserves_list_width(n->binary.right, lv, depth + 1);
  case AST_UNARY:
  case AST_POSTFIX_UNARY:
    if (n->unary.operand && n->unary.operand->kind == AST_IDENTIFIER &&
        n->unary.operand->ident.name.len == lv->name.len &&
        memcmp(n->unary.operand->ident.name.str, lv->name.str,
               (size_t)lv->name.len) == 0)
      return false;
    return ast_loop_preserves_list_width(n->unary.operand, lv, depth + 1);
  case AST_CONDITIONAL:
    return ast_loop_preserves_list_width(n->conditional.cond, lv, depth + 1) &&
           ast_loop_preserves_list_width(n->conditional.then_expr, lv, depth + 1) &&
           ast_loop_preserves_list_width(n->conditional.else_expr, lv, depth + 1);
  case AST_CAST_EXPR:
    return ast_loop_preserves_list_width(n->cast.expr, lv, depth + 1);
  case AST_INDEX:
    return ast_loop_preserves_list_width(n->index.object, lv, depth + 1) &&
           ast_loop_preserves_list_width(n->index.index, lv, depth + 1);
  case AST_MEMBER_ACCESS:
    if ((n->member.name.len == 5 &&
         memcmp(n->member.name.str, "Count", 5) == 0) ||
        (n->member.name.len == 6 &&
         memcmp(n->member.name.str, "Length", 6) == 0))
      return ast_loop_preserves_list_width(n->member.object, lv, depth + 1);
    return false;
  default:
    return false;
  }
}

static void emit_loop_preheader_list_guards(zan_irgen_t *g,
                                            zan_ast_node_t *cond,
                                            zan_ast_node_t *step,
                                            zan_ast_node_t *body,
                                            local_scope_t *locals) {
  if (!body || !locals || !g->current_fn)
    return;
  local_var_t *lists[ZAN_LOOP_LIST_GUARD_MAX];
  int nlists = 0;
  collect_loop_indexed_lists(body, locals, lists, &nlists, 0);
  if (nlists == 0)
    return;
  LLVMTypeRef i8ptr = LLVMPointerType(LLVMInt8TypeInContext(g->ctx), 0);
  for (int i = 0; i < nlists; i++) {
    local_var_t *lv = lists[i];
    if (irgen_is_loop_guarded_list(g, lv))
      continue;
    LLVMTypeRef st = local_slot_type(g, lv);
    if (!st || LLVMGetTypeKind(st) != LLVMPointerTypeKind)
      continue;
    LLVMValueRef raw = LLVMBuildLoad2(g->builder, i8ptr, lv->alloca, "lp.lraw");
    LLVMValueRef nn = zan_icmp(g->builder, LLVMIntNE, raw, LLVMConstNull(i8ptr), "lp.lnn");
    LLVMBasicBlockRef guard_bb = LLVMAppendBasicBlockInContext(g->ctx, g->current_fn, "lp.lguard");
    LLVMBasicBlockRef cont_bb = LLVMAppendBasicBlockInContext(g->ctx, g->current_fn, "lp.lcont");
    LLVMValueRef br = LLVMBuildCondBr(g->builder, nn, guard_bb, cont_bb);
    zan_set_branch_weights(g, br, 2000, 1);
    LLVMPositionBuilderAtEnd(g->builder, guard_bb);
    (void)list_data_for(g, raw, container_elem_type(lv->type), "lp.d0");
    LLVMBuildBr(g->builder, cont_bb);
    LLVMPositionBuilderAtEnd(g->builder, cont_bb);
    if (g->loop_guarded_list_count < 16 &&
        ast_loop_preserves_list_width(cond, lv, 0) &&
        ast_loop_preserves_list_width(step, lv, 0) &&
        ast_loop_preserves_list_width(body, lv, 0)) {
      g->loop_guarded_lists[g->loop_guarded_list_count++] = lv;
    }
  }
}

/* --- Loop Bounds Check Elimination (BCE) & Preheader Span Versioning --- */
static bool bce_ident_eq(zan_istr_t a, zan_istr_t b) {
  return a.len > 0 && a.len == b.len && memcmp(a.str, b.str, a.len) == 0;
}

bool irgen_bce_check(zan_irgen_t *g, zan_ast_node_t *container_expr,
                     zan_ast_node_t *index_expr, local_scope_t *locals,
                     int *out_scope_id) {
  if (!g || !container_expr || !index_expr || !locals || g->loop_bce_count <= 0)
    return false;
  if (container_expr->kind != AST_IDENTIFIER)
    return false;
  local_var_t *clv = local_find(locals, container_expr->ident.name);
  if (!clv)
    return false;
  local_var_t *ilv = NULL;
  int64_t off = 0;
  if (index_expr->kind == AST_IDENTIFIER) {
    ilv = local_find(locals, index_expr->ident.name);
    off = 0;
  } else if (index_expr->kind == AST_BINARY && index_expr->binary.op == TK_PLUS) {
    zan_ast_node_t *L = index_expr->binary.left;
    zan_ast_node_t *R = index_expr->binary.right;
    if (L && R && L->kind == AST_IDENTIFIER && R->kind == AST_INT_LITERAL &&
        R->int_val >= 0) {
      ilv = local_find(locals, L->ident.name);
      off = R->int_val;
    } else if (L && R && R->kind == AST_IDENTIFIER && L->kind == AST_INT_LITERAL &&
               L->int_val >= 0) {
      ilv = local_find(locals, R->ident.name);
      off = L->int_val;
    }
  }
  if (!ilv)
    return false;
  for (int i = g->loop_bce_count - 1; i >= 0; i--) {
    if (g->loop_bce[i].container_local == clv &&
        g->loop_bce[i].iv_local == ilv &&
        off <= g->loop_bce[i].max_offset) {
      if (out_scope_id)
        *out_scope_id = g->loop_bce[i].alias_scope_id;
      return true;
    }
  }
  return false;
}

typedef struct {
  zan_istr_t name;
  bool mutated;
  bool has_unsafe_cf;
} bce_mut_scan_t;

static zan_walk_action_t bce_mut_visit(zan_ast_node_t *n, void *u) {
  bce_mut_scan_t *s = (bce_mut_scan_t *)u;
  switch (n->kind) {
  case AST_TRY_STMT:
  case AST_AWAIT_EXPR:
  case AST_YIELD_STMT:
  case AST_GOTO_STMT:
  case AST_LABEL_STMT:
    s->has_unsafe_cf = true;
    break;
  case AST_LAMBDA:
  case AST_METHOD_DECL:
    s->mutated = true;
    s->has_unsafe_cf = true;
    return ZAN_WALK_ABORT;
  case AST_ASSIGNMENT: {
    zan_ast_node_t *l = n->binary.left;
    if (l && l->kind == AST_IDENTIFIER && bce_ident_eq(l->ident.name, s->name))
      s->mutated = true;
    break;
  }
  case AST_UNARY:
  case AST_POSTFIX_UNARY:
    if (n->unary.operand && n->unary.operand->kind == AST_IDENTIFIER &&
        bce_ident_eq(n->unary.operand->ident.name, s->name) &&
        (n->unary.op == TK_PLUS_PLUS || n->unary.op == TK_MINUS_MINUS))
      s->mutated = true;
    break;
  case AST_REF_ARG:
    if (n->ref_arg.expr && n->ref_arg.expr->kind == AST_IDENTIFIER &&
        bce_ident_eq(n->ref_arg.expr->ident.name, s->name))
      s->mutated = true;
    break;
  case AST_VAR_DECL:
    if (bce_ident_eq(n->var_decl.name, s->name))
      s->mutated = true;
    break;
  default:
    break;
  }
  return ZAN_WALK_CONTINUE;
}

static bool bce_var_is_invariant(zan_ast_node_t *node, zan_istr_t name,
                                 bool *out_unsafe_cf) {
  bce_mut_scan_t s = { name, false, false };
  if (node)
    zan_ast_walk(node, bce_mut_visit, NULL, &s);
  if (out_unsafe_cf && s.has_unsafe_cf)
    *out_unsafe_cf = true;
  return !s.mutated;
}

static bool bce_step_is_unit_inc(zan_ast_node_t *step, zan_istr_t iv_name) {
  if (!step)
    return false;
  if (step->kind == AST_EXPR_STMT)
    step = step->expr_stmt.expr;
  if (!step)
    return false;
  if ((step->kind == AST_UNARY || step->kind == AST_POSTFIX_UNARY) &&
      step->unary.op == TK_PLUS_PLUS &&
      step->unary.operand && step->unary.operand->kind == AST_IDENTIFIER &&
      bce_ident_eq(step->unary.operand->ident.name, iv_name))
    return true;
  if (step->kind == AST_ASSIGNMENT &&
      step->binary.left && step->binary.left->kind == AST_IDENTIFIER &&
      bce_ident_eq(step->binary.left->ident.name, iv_name)) {
    if (step->binary.op == TK_PLUS_EQ &&
        step->binary.right && step->binary.right->kind == AST_INT_LITERAL &&
        step->binary.right->int_val == 1)
      return true;
    if (step->binary.op == TK_EQ &&
        step->binary.right && step->binary.right->kind == AST_BINARY &&
        step->binary.right->binary.op == TK_PLUS) {
      zan_ast_node_t *L = step->binary.right->binary.left;
      zan_ast_node_t *R = step->binary.right->binary.right;
      if (L && R && L->kind == AST_IDENTIFIER &&
          bce_ident_eq(L->ident.name, iv_name) &&
          R->kind == AST_INT_LITERAL && R->int_val == 1)
        return true;
    }
  }
  return false;
}

static bool bce_extract_len_bound(zan_ast_node_t *rhs, local_scope_t *locals,
                                  local_var_t **out_clv, int64_t *out_sub,
                                  bool *out_is_list) {
  int64_t sub = 0;
  zan_ast_node_t *base = rhs;
  if (rhs && rhs->kind == AST_BINARY && rhs->binary.op == TK_MINUS &&
      rhs->binary.right && rhs->binary.right->kind == AST_INT_LITERAL &&
      rhs->binary.right->int_val >= 0) {
    sub = rhs->binary.right->int_val;
    base = rhs->binary.left;
  }
  if (!base || base->kind != AST_MEMBER_ACCESS ||
      !base->member.object || base->member.object->kind != AST_IDENTIFIER)
    return false;
  local_var_t *clv = local_find(locals, base->member.object->ident.name);
  if (!clv || !clv->type || clv->box_cell || clv->byref_slot || clv->async_decl)
    return false;
  bool is_len = (base->member.name.len == 6 &&
                 memcmp(base->member.name.str, "Length", 6) == 0);
  bool is_cnt = (base->member.name.len == 5 &&
                 memcmp(base->member.name.str, "Count", 5) == 0);
  bool is_list = false;
  if (is_len && (is_span_type(clv->type) || is_inline_array_type(clv->type) ||
                 (clv->type->kind == TYPE_ARRAY && clv->type->array_rank <= 1) ||
                 clv->type->kind == TYPE_STRING)) {
    is_list = false;
  } else if (is_cnt && type_named(clv->type, "List", 4)) {
    is_list = true;
  } else {
    return false;
  }
  *out_clv = clv;
  *out_sub = sub;
  if (out_is_list)
    *out_is_list = is_list;
  return true;
}

static bool bce_expr_is_pure_int(zan_ast_node_t *e, local_scope_t *locals,
                                 zan_ast_node_t *body) {
  if (!e)
    return false;
  if (e->kind == AST_INT_LITERAL)
    return true;
  if (e->kind == AST_IDENTIFIER) {
    local_var_t *lv = local_find(locals, e->ident.name);
    if (!lv || !lv->type || lv->box_cell || lv->byref_slot)
      return false;
    return bce_var_is_invariant(body, e->ident.name, NULL);
  }
  if (e->kind == AST_MEMBER_ACCESS && e->member.name.len == 6 &&
      memcmp(e->member.name.str, "Length", 6) == 0 &&
      e->member.object && e->member.object->kind == AST_IDENTIFIER) {
    local_var_t *lv = local_find(locals, e->member.object->ident.name);
    return lv && lv->type &&
           (is_span_type(lv->type) || is_inline_array_type(lv->type)) &&
           bce_var_is_invariant(body, lv->name, NULL);
  }
  if (e->kind == AST_BINARY &&
      (e->binary.op == TK_PLUS || e->binary.op == TK_MINUS ||
       e->binary.op == TK_STAR)) {
    return bce_expr_is_pure_int(e->binary.left, locals, body) &&
           bce_expr_is_pure_int(e->binary.right, locals, body);
  }
  return false;
}

typedef struct {
  local_scope_t *locals;
  local_var_t *iv_local;
  zan_ast_node_t *body;
  local_var_t *spans[8];
  int64_t max_off[8];
  bool is_written[8];
  int count;
} bce_span_collect_t;

static void bce_note_span_access(bce_span_collect_t *c, zan_ast_node_t *idx_node,
                                 bool is_write) {
  if (!idx_node || idx_node->kind != AST_INDEX || !idx_node->index.object ||
      idx_node->index.object->kind != AST_IDENTIFIER)
    return;
  local_var_t *slv = local_find(c->locals, idx_node->index.object->ident.name);
  if (!slv || !slv->type || !is_span_type(slv->type))
    return;
  if (!bce_var_is_invariant(c->body, slv->name, NULL))
    return;
  zan_ast_node_t *ix = idx_node->index.index;
  int64_t off = -1;
  if (ix && ix->kind == AST_IDENTIFIER &&
      local_find(c->locals, ix->ident.name) == c->iv_local) {
    off = 0;
  } else if (ix && ix->kind == AST_BINARY && ix->binary.op == TK_PLUS) {
    if (ix->binary.left && ix->binary.left->kind == AST_IDENTIFIER &&
        local_find(c->locals, ix->binary.left->ident.name) == c->iv_local &&
        ix->binary.right && ix->binary.right->kind == AST_INT_LITERAL &&
        ix->binary.right->int_val >= 0)
      off = ix->binary.right->int_val;
    else if (ix->binary.right && ix->binary.right->kind == AST_IDENTIFIER &&
             local_find(c->locals, ix->binary.right->ident.name) == c->iv_local &&
             ix->binary.left && ix->binary.left->kind == AST_INT_LITERAL &&
             ix->binary.left->int_val >= 0)
      off = ix->binary.left->int_val;
  }
  if (off < 0)
    return;
  for (int i = 0; i < c->count; i++) {
    if (c->spans[i] == slv) {
      if (off > c->max_off[i])
        c->max_off[i] = off;
      if (is_write)
        c->is_written[i] = true;
      return;
    }
  }
  if (c->count < 8) {
    c->spans[c->count] = slv;
    c->max_off[c->count] = off;
    c->is_written[c->count] = is_write;
    c->count++;
  }
}

static zan_walk_action_t bce_collect_spans_visit(zan_ast_node_t *n, void *u) {
  bce_span_collect_t *c = (bce_span_collect_t *)u;
  if (n->kind == AST_ASSIGNMENT && n->binary.left &&
      n->binary.left->kind == AST_INDEX) {
    bce_note_span_access(c, n->binary.left, true);
  } else if (n->kind == AST_INDEX) {
    bce_note_span_access(c, n, false);
  }
  return ZAN_WALK_CONTINUE;
}

typedef struct {
  local_var_t *iv_local;
  local_var_t *static_span;
  int64_t static_max_off;
  bool can_version;
  bool unsafe_cf;
  zan_ast_node_t *limit_expr;
  local_var_t *ver_spans[8];
  int64_t ver_max_off[8];
  bool ver_written[8];
  int ver_count;
} bce_for_plan_t;

static void bce_plan_for_loop(zan_irgen_t *g, zan_ast_node_t *stmt,
                              local_scope_t *locals, bce_for_plan_t *plan) {
  memset(plan, 0, sizeof(*plan));
  if (!stmt || !stmt->for_stmt.init || !stmt->for_stmt.cond ||
      !stmt->for_stmt.step || !stmt->for_stmt.body)
    return;
  /* 1. Extract canonical non-negative init of induction variable */
  local_var_t *iv = NULL;
  zan_ast_node_t *init = stmt->for_stmt.init;
  if (init->kind == AST_VAR_DECL && init->var_decl.initializer &&
      init->var_decl.initializer->kind == AST_INT_LITERAL &&
      init->var_decl.initializer->int_val >= 0) {
    iv = local_find(locals, init->var_decl.name);
  } else if (init->kind == AST_EXPR_STMT && init->expr_stmt.expr &&
             init->expr_stmt.expr->kind == AST_ASSIGNMENT &&
             init->expr_stmt.expr->binary.op == TK_EQ &&
             init->expr_stmt.expr->binary.left &&
             init->expr_stmt.expr->binary.left->kind == AST_IDENTIFIER &&
             init->expr_stmt.expr->binary.right &&
             init->expr_stmt.expr->binary.right->kind == AST_INT_LITERAL &&
             init->expr_stmt.expr->binary.right->int_val >= 0) {
    iv = local_find(locals, init->expr_stmt.expr->binary.left->ident.name);
  }
  if (!iv || !iv->type || iv->box_cell || iv->byref_slot || iv->async_decl)
    return;
  if (iv->type->kind != TYPE_INT && iv->type->kind != TYPE_LONG &&
      iv->type->kind != TYPE_UINT && iv->type->kind != TYPE_ULONG)
    return;
  /* 2. Verify step is unit increment and IV is never mutated in body */
  if (!bce_step_is_unit_inc(stmt->for_stmt.step, iv->name))
    return;
  bool unsafe_cf = false;
  if (!bce_var_is_invariant(stmt->for_stmt.body, iv->name, &unsafe_cf))
    return;
  /* 3. Cond must be `iv < rhs` */
  zan_ast_node_t *cond = stmt->for_stmt.cond;
  if (cond->kind != AST_BINARY || cond->binary.op != TK_LESS ||
      !cond->binary.left || cond->binary.left->kind != AST_IDENTIFIER ||
      local_find(locals, cond->binary.left->ident.name) != iv)
    return;
  plan->iv_local = iv;
  plan->unsafe_cf = unsafe_cf;
  plan->limit_expr = cond->binary.right;

  /* 4. Case A: Static zero-overhead BCE (`i < c.Length` / `c.Count` or `- C`) */
  local_var_t *static_clv = NULL;
  int64_t static_sub = 0;
  bool static_is_list = false;
  if (bce_extract_len_bound(cond->binary.right, locals, &static_clv,
                            &static_sub, &static_is_list) &&
      (static_sub == 0 || iv->type->kind == TYPE_INT ||
       iv->type->kind == TYPE_LONG) &&
      bce_var_is_invariant(stmt->for_stmt.body, static_clv->name, NULL) &&
      bce_var_is_invariant(stmt->for_stmt.step, static_clv->name, NULL) &&
      (!static_is_list ||
       (ast_loop_preserves_list_width(stmt->for_stmt.cond, static_clv, 0) &&
        ast_loop_preserves_list_width(stmt->for_stmt.step, static_clv, 0) &&
        ast_loop_preserves_list_width(stmt->for_stmt.body, static_clv, 0)))) {
    plan->static_span = static_clv;
    plan->static_max_off = static_sub;
  }

  /* 5. Case B: Multi-span preheader range + non-overlap fast-path versioning */
  if (!unsafe_cf && !g->current_async_frame && g->runtime_checks &&
      zan_ast_subtree_count(stmt->for_stmt.body) <= 160 &&
      bce_expr_is_pure_int(cond->binary.right, locals, stmt->for_stmt.body)) {
    bce_span_collect_t col;
    memset(&col, 0, sizeof(col));
    col.locals = locals;
    col.iv_local = iv;
    col.body = stmt->for_stmt.body;
    zan_ast_walk(stmt->for_stmt.body, bce_collect_spans_visit, NULL, &col);
    bool has_extra_span = false;
    bool has_write_and_pair = false;
    int any_written = 0;
    for (int i = 0; i < col.count; i++) {
      if (col.is_written[i]) any_written++;
      if (col.spans[i] != plan->static_span ||
          col.max_off[i] > plan->static_max_off)
        has_extra_span = true;
    }
    if (col.count >= 2 && any_written > 0)
      has_write_and_pair = true;
    if (col.count > 0 && (has_extra_span || has_write_and_pair)) {
      plan->can_version = true;
      plan->ver_count = col.count;
      for (int i = 0; i < col.count; i++) {
        plan->ver_spans[i] = col.spans[i];
        plan->ver_max_off[i] = col.max_off[i];
        plan->ver_written[i] = col.is_written[i];
      }
    }
  }
}

static LLVMValueRef bce_emit_preheader_fast_cond(zan_irgen_t *g,
                                                 const bce_for_plan_t *plan,
                                                 local_scope_t *locals) {
  LLVMTypeRef i64 = LLVMInt64TypeInContext(g->ctx);
  LLVMTypeRef i1 = LLVMInt1TypeInContext(g->ctx);
  LLVMValueRef limit = emit_expr(g, plan->limit_expr, locals);
  if (LLVMGetTypeKind(LLVMTypeOf(limit)) == LLVMIntegerTypeKind &&
      LLVMGetIntTypeWidth(LLVMTypeOf(limit)) < 64)
    limit = LLVMBuildSExt(g->builder, limit, i64, "bce.lim64");
  LLVMValueRef zero64 = LLVMConstInt(i64, 0, 0);
  LLVMValueRef le_zero = zan_icmp(g->builder, LLVMIntSLE, limit, zero64, "bce.empty");
  LLVMValueRef ok = LLVMConstInt(i1, 1, 0);

  LLVMValueRef bases[8], ends[8];
  for (int i = 0; i < plan->ver_count; i++) {
    local_var_t *slv = plan->ver_spans[i];
    LLVMValueRef sv = LLVMBuildLoad2(g->builder, g->span_struct_type, slv->alloca, "bce.sv");
    LLVMValueRef bptr = LLVMBuildExtractValue(g->builder, sv, 0, "bce.base");
    LLVMValueRef slen = LLVMBuildExtractValue(g->builder, sv, 1, "bce.len");
    LLVMValueRef req = (plan->ver_max_off[i] > 0)
        ? LLVMBuildAdd(g->builder, limit, LLVMConstInt(i64, (unsigned long long)plan->ver_max_off[i], 0), "bce.req")
        : limit;
    LLVMValueRef in_rng = zan_icmp(g->builder, LLVMIntSLE, req, slen, "bce.rng");
    LLVMValueRef no_ovf = zan_icmp(g->builder, LLVMIntSGE, req, limit, "bce.noovf");
    ok = LLVMBuildAnd(g->builder, ok, LLVMBuildAnd(g->builder, in_rng, no_ovf, "bce.r2"), "bce.ok");

    zan_type_t *et = container_elem_type(slv->type);
    LLVMTypeRef el_ty = span_elem_storage_type(g, et);
    LLVMValueRef baddr = LLVMBuildPtrToInt(g->builder, bptr, i64, "bce.baddr");
    LLVMValueRef bytes = LLVMBuildMul(g->builder, slen, LLVMSizeOf(el_ty), "bce.bytes");
    bases[i] = baddr;
    ends[i] = LLVMBuildAdd(g->builder, baddr, bytes, "bce.eaddr");
  }
  /* Pairwise non-overlap check whenever at least one span in the pair is written */
  for (int i = 0; i < plan->ver_count; i++) {
    for (int j = i + 1; j < plan->ver_count; j++) {
      if (!plan->ver_written[i] && !plan->ver_written[j])
        continue;
      /* If both already have distinct user `noalias` scopes, skip runtime overlap check */
      if (plan->ver_spans[i]->noalias_scope_id > 0 &&
          plan->ver_spans[j]->noalias_scope_id > 0 &&
          plan->ver_spans[i]->noalias_scope_id != plan->ver_spans[j]->noalias_scope_id)
        continue;
      LLVMValueRef disj1 = zan_icmp(g->builder, LLVMIntULE, ends[i], bases[j], "bce.dj1");
      LLVMValueRef disj2 = zan_icmp(g->builder, LLVMIntULE, ends[j], bases[i], "bce.dj2");
      LLVMValueRef disj = LLVMBuildOr(g->builder, disj1, disj2, "bce.disj");
      ok = LLVMBuildAnd(g->builder, ok, disj, "bce.ok2");
    }
  }
  return LLVMBuildOr(g->builder, le_zero, ok, "bce.fast");
}

static zan_irgen_pending_scope_t *goto_label_owner(zan_irgen_t *g,
                                                   zan_istr_t name) {
  for (zan_irgen_pending_scope_t *scope = g->pending.scope; scope;
       scope = scope->parent)
    if (stmt_contains_label(scope->body, name))
      return scope;
  return NULL;
}

static int irgen_goto_label_idx(zan_irgen_t *g, zan_istr_t name) {
  LLVMValueRef fn = LLVMGetBasicBlockParent(LLVMGetInsertBlock(g->builder));
  zan_irgen_pending_scope_t *owner = goto_label_owner(g, name);
  for (int i = 0; i < g->goto_label_count; i++) {
    if (g->goto_labels[i].fn == fn && g->goto_labels[i].label_owner == owner &&
        g->goto_labels[i].name.len == name.len &&
        memcmp(g->goto_labels[i].name.str, name.str, (size_t)name.len) == 0)
      return i;
  }
  if (!ZAN_TAB_ENSURE(g->goto_labels, g->goto_label_count, g->goto_label_cap,
                      64))
    return -1;
  LLVMBasicBlockRef bb = LLVMAppendBasicBlockInContext(g->ctx, fn, "label");
  memset(&g->goto_labels[g->goto_label_count], 0, sizeof(g->goto_labels[0]));
  g->goto_labels[g->goto_label_count].label_owner = owner;
  g->goto_labels[g->goto_label_count].name = name;
  g->goto_labels[g->goto_label_count].fn = fn;
  g->goto_labels[g->goto_label_count].bb = bb;
  g->goto_label_count++;
  return g->goto_label_count - 1;
}

static int irgen_goto_count_owned_locals(local_scope_t *locals) {
  int owned = 0;
  for (int i = 0; i < locals->count; i++) {
    local_var_t *v = &locals->vars[i];
    /* Unnamed pending payloads have compiler-managed exit cleanup. */
    if (v->name.len &&
        (v->arc_owned || v->struct_rc || v->box_cell || v->obj_rc_flag))
      owned++;
  }
  return owned;
}

static LLVMValueRef get_eh_hook_fn(zan_irgen_t *g, const char *name) {
  LLVMValueRef f = LLVMGetNamedFunction(g->mod, name);
  if (f)
    return f;
  LLVMTypeRef fty = LLVMFunctionType(LLVMVoidTypeInContext(g->ctx), NULL, 0, 0);
  f = LLVMAddFunction(g->mod, name, fty);
  LLVMSetLinkage(f, LLVMInternalLinkage);
  LLVMBasicBlockRef saved = LLVMGetInsertBlock(g->builder);
  LLVMBasicBlockRef entry = LLVMAppendBasicBlockInContext(g->ctx, f, "entry");
  LLVMPositionBuilderAtEnd(g->builder, entry);
  LLVMBuildRetVoid(g->builder);
  if (saved)
    LLVMPositionBuilderAtEnd(g->builder, saved);
  return f;
}
void emit_eh_hook_call(zan_irgen_t *g, const char *name) {
  if (!g->emit_debug)
    return;
  LLVMValueRef f = get_eh_hook_fn(g, name);
  LLVMTypeRef fty = LLVMFunctionType(LLVMVoidTypeInContext(g->ctx), NULL, 0, 0);
  zan_call2(g->builder, fty, f, NULL, 0, "");
}
bool call_is_async_callee(zan_irgen_t *g, zan_ast_node_t *call,
                          local_scope_t *locals) {
  if (!call || call->kind != AST_CALL)
    return false;
  if (call->call.resolved_sym && call->call.resolved_sym->decl &&
      call->call.resolved_sym->decl->kind == AST_METHOD_DECL) {
    return (call->call.resolved_sym->decl->method_decl.modifiers & MOD_ASYNC) !=
           0;
  }
  zan_ast_node_t *callee = call->call.callee;
  if (!callee)
    return false;

  if (callee->kind == AST_MEMBER_ACCESS) {
    zan_type_t *obj_ty = infer_expr_type(g, callee->member.object, locals);
    if (obj_ty && obj_ty->kind == TYPE_INTERFACE && obj_ty->sym) {
      zan_symbol_t *iface_m = resolve_iface_overload(
          obj_ty->sym, callee->member.name, call->call.args.count,
          call->call.type_args.count);
      if (iface_m && iface_m->decl && iface_m->decl->kind == AST_METHOD_DECL)
        return (iface_m->decl->method_decl.modifiers & MOD_ASYNC) != 0;
    }
    zan_symbol_t *ts = (obj_ty && obj_ty->sym)
                           ? obj_ty->sym
                           : expr_class_sym(g, callee->member.object, locals);
    if (ts) {
      zan_symbol_t *msym =
          resolve_overload_typed(g, ts, callee->member.name, call, locals);
      if (msym && msym->decl && msym->decl->kind == AST_METHOD_DECL)
        return (msym->decl->method_decl.modifiers & MOD_ASYNC) != 0;
    }
  } else if (callee->kind == AST_IDENTIFIER) {
    if (g->current_type_sym) {
      zan_symbol_t *msym = resolve_overload_typed(
          g, g->current_type_sym, callee->ident.name, call, locals);
      if (msym && msym->decl && msym->decl->kind == AST_METHOD_DECL)
        return (msym->decl->method_decl.modifiers & MOD_ASYNC) != 0;
    }
  }
  return false;
}
void emit_stmt(zan_irgen_t *g, zan_ast_node_t *stmt, local_scope_t *locals);

static void emit_switch_pattern_bind(zan_irgen_t *g, local_scope_t *locals,
                                     zan_ast_node_t *sc,
                                     LLVMValueRef switch_val) {
  if (!sc->switch_case.type_pattern || sc->switch_case.var_name.len == 0)
    return;
  zan_type_t *pt = resolve_type_ctx(g, sc->switch_case.type_pattern);
  if (!pt)
    return;
  LLVMTypeRef ptll = map_type(g, pt);
  LLVMValueRef cv = switch_val;
  if (LLVMTypeOf(cv) != ptll && LLVMGetTypeKind(ptll) == LLVMPointerTypeKind &&
      LLVMGetTypeKind(LLVMTypeOf(cv)) == LLVMPointerTypeKind)
    cv = LLVMBuildBitCast(g->builder, cv, ptll, "cpat.cast");

  int captured = local_is_lambda_captured(g, locals, g->current_fn_body, sc);
  /* object 模式变量捕获解禁（B-ID117，同 var 口径）：rc 指针走
   * 下方既有 retain/box/arc_owned 通路。开泛形参仍 fail-closed。 */
  if (captured && pt->kind == TYPE_TYPE_PARAM) {
    zan_diag_emit_code(g->diag, DIAG_ERROR, sc->loc, 3069,
                       "cannot capture pattern variable '%.*s' of type '%.*s': "
                       "its runtime ownership is not representable yet",
                       (int)sc->switch_case.var_name.len,
                       sc->switch_case.var_name.str, (int)pt->name.len,
                       pt->name.str ? pt->name.str : "");
    return;
  }

  if (captured) {
    pattern_binding_t *pb = local_find_pattern_binding(locals, sc);
    if (!pb || !pb->cell) {
      pb = pb ? pb : local_add_pattern_binding(locals, sc);
      if (!pb)
        return;
      pb->type = pt;
      pb->payload = ptll;
      int aggregate_rc =
          pt->kind == TYPE_STRUCT && type_contains_collection_rc(g, pt, 0);
      if (aggregate_rc)
        emit_collection_value_retain(g, pt, cv, 0);
      else if (is_rc_managed_type(pt) &&
               LLVMGetTypeKind(ptll) == LLVMPointerTypeKind)
        emit_rc_retain_for_type(g, pt, cv);
      pb->cell = emit_box_cell(g, sc->loc, ptll, pt, cv);
      LLVMTypeRef i8ptr = LLVMPointerType(LLVMInt8TypeInContext(g->ctx), 0);
      LLVMTypeRef i64 = LLVMInt64TypeInContext(g->ctx);
      pb->owner_slot = emit_entry_alloca(g, i8ptr, "cpat.owner");
      LLVMValueRef tagged = LLVMBuildIntToPtr(
          g->builder,
          LLVMBuildOr(g->builder,
                      LLVMBuildPtrToInt(g->builder, pb->cell, i64, "cpat.i"),
                      LLVMConstInt(i64, ZAN_CLOSURE_TAG, 0), "cpat.tag"),
          i8ptr, "cpat.owner.v");
      LLVMBuildStore(g->builder, tagged, pb->owner_slot);
    }
    local_var_t *prior = local_find_binding_decl(locals, sc);
    LLVMValueRef slot = box_value_ptr(g, pb->cell, ptll);
    local_add(locals, sc->switch_case.var_name, slot, pt);
    local_var_t *v = &locals->vars[locals->count - 1];
    v->binding_decl = sc;
    v->box_cell = pb->cell;
    v->box_owner_slot = pb->owner_slot;
    v->box_owned = prior == NULL;
    v->eh_slot = v->box_owned ? pb->eh_slot : 0;
    if (is_rc_managed_type(pt))
      v->arc_owned = 1;
    if (pt->kind == TYPE_STRUCT && type_contains_collection_rc(g, pt, 0)) {
      v->struct_rc = 1;
      lpad_register_local(g, v);
    }
    return;
  }

  LLVMValueRef slot = emit_entry_alloca(g, ptll, "cpat");
  zan_store_fit(g, LLVMConstNull(ptll), slot);
  zan_store_fit(g, cv, slot);
  local_add(locals, sc->switch_case.var_name, slot, pt);
  locals->vars[locals->count - 1].binding_decl = sc;
}

static void emit_switch_pattern_fail_release(zan_irgen_t *g,
                                             local_scope_t *locals,
                                             zan_ast_node_t *sc) {
  local_var_t *v = local_find_binding_decl(locals, sc);
  if (!v || !v->box_cell || !v->box_owned)
    return;
  release_boxed_local(g, v);
}

static void emit_monitor_exit(zan_irgen_t *g, LLVMValueRef obj_slot) {
  LLVMTypeRef i8ptr = LLVMPointerType(LLVMInt8TypeInContext(g->ctx), 0);
  LLVMTypeRef mon_ty =
      LLVMFunctionType(LLVMVoidTypeInContext(g->ctx), &i8ptr, 1, 0);
  LLVMValueRef exit_fn = LLVMGetNamedFunction(g->mod, "zan_monitor_exit");
  if (!exit_fn)
    exit_fn = LLVMAddFunction(g->mod, "zan_monitor_exit", mon_ty);
  LLVMValueRef obj = LLVMBuildLoad2(g->builder, i8ptr, obj_slot, "lock.obj");
  zan_call2(g->builder, mon_ty, exit_fn, &obj, 1, "");
}
void emit_eh_disarm_from(zan_irgen_t *g, int base) {
  if (base < g->eh_armed_base)
    base = g->eh_armed_base;
  if (g->eh_armed_count <= base)
    return;
  LLVMTypeRef i32t = LLVMInt32TypeInContext(g->ctx);
  LLVMValueRef top_g, bufs_g, exc_g;
  get_eh_globals(g, &top_g, &bufs_g, &exc_g);
  if (g->current_async_frame) {
    int hc = base - g->eh_armed_base;
    LLVMValueRef entry = LLVMBuildLoad2(
        g->builder, i32t, g->current_async_eh_entry, "eh.exit.entry");
    zan_store_fit(g,
                  LLVMBuildAdd(g->builder, entry,
                               LLVMConstInt(i32t, (unsigned)hc + 1, 0),
                               "eh.exit.top"),
                  top_g);
    zan_store_fit(g, LLVMConstInt(i32t, (unsigned)hc, 0),
                  LLVMBuildStructGEP2(g->builder, g->current_async_frame_type,
                                      g->current_async_frame,
                                      ASYNC_FRAME_HCOUNT, "eh.exit.hc"));
  } else {
    LLVMValueRef ot = LLVMBuildLoad2(
        g->builder, i32t, g->eh_armed[base].old_top_slot, "eh.old.exit");
    if (g->eh_armed[base].restore_tmps)
      zan_store_fit(g, ot, get_eh_tmp_top_global(g));
    else
      zan_store_fit(g, ot, top_g);
  }
}

static zan_irgen_pending_scope_t *
pending_scope_common(zan_irgen_pending_scope_t *a,
                     zan_irgen_pending_scope_t *b) {
  for (zan_irgen_pending_scope_t *p = a; p; p = p->parent)
    for (zan_irgen_pending_scope_t *q = b; q; q = q->parent)
      if (p == q)
        return p;
  return NULL;
}

static void emit_pending_scope_exit(zan_irgen_t *g,
                                    zan_irgen_pending_scope_t *target,
                                    bool preserve_return) {
  if (!g->current_async_frame)
    return;
  zan_irgen_pending_scope_t *scope = g->pending.scope;
  zan_irgen_pending_scope_t *common = pending_scope_common(scope, target);
  if (scope == common)
    return;
  while (scope->parent != common)
    scope = scope->parent;
  LLVMTypeRef i32 = LLVMInt32TypeInContext(g->ctx);
  LLVMTypeRef ft = g->current_async_frame_type;
  LLVMTypeRef hp_type = LLVMStructGetTypeAtIndex(ft, ASYNC_FRAME_HPENDING);
  LLVMValueRef indices[] = {LLVMConstInt(i32, 0, 0),
                            LLVMConstInt(i32, (unsigned)scope->handler_id, 0)};
  LLVMValueRef depth =
      LLVMBuildLoad2(g->builder, i32,
                     LLVMBuildGEP2(g->builder, hp_type,
                                   LLVMBuildStructGEP2(
                                       g->builder, ft, g->current_async_frame,
                                       ASYNC_FRAME_HPENDING, "pending.scope.p"),
                                   indices, 2, "pending.scope.slot"),
                     "pending.scope.depth");
  if (preserve_return)
    emit_async_pending_discard_preserving(g, depth);
  else
    emit_async_pending_discard(g, g->current_async_frame, ft, depth);
}
static int lexical_catch(zan_irgen_t *g) {
  return g->catch_cleanup_count > g->pending.rethrow_base
             ? g->catch_cleanup_count
             : g->pending.rethrow_catch;
}

static zan_finally_lexical_context_t
finally_lexical_context(zan_irgen_t *g, local_scope_t *locals) {
  return (zan_finally_lexical_context_t){
      .break_target = g->break_target,
      .continue_target = g->continue_target,
      .break_scope = g->pending.break_scope,
      .continue_scope = g->pending.continue_scope,
      .locals_count = locals->count,
      .rethrow_catch = lexical_catch(g),
      .break_locals_base = g->break_locals_base,
      .loop_locals_base = g->loop_locals_base,
      .loop_catch_base = g->loop_catch_base,
      .finally_loop_base = g->finally_loop_base,
      .eh_armed_loop_base = g->eh_armed_loop_base,
      .checked_depth = g->irgen_checked_depth,
  };
}

static void
apply_finally_lexical_context(zan_irgen_t *g,
                              const zan_finally_lexical_context_t *context) {
  g->break_target = context->break_target;
  g->continue_target = context->continue_target;
  g->pending.break_scope = context->break_scope;
  g->pending.continue_scope = context->continue_scope;
  g->break_locals_base = context->break_locals_base;
  g->loop_locals_base = context->loop_locals_base;
  g->loop_catch_base = context->loop_catch_base;
  g->finally_loop_base = context->finally_loop_base;
  g->eh_armed_loop_base = context->eh_armed_loop_base;
  g->irgen_checked_depth = context->checked_depth;
}

void emit_finally_body(zan_irgen_t *g, local_scope_t *locals,
                       const zan_irgen_finally_entry_t *entry) {
  zan_irgen_pending_context_t saved = g->pending;
  zan_irgen_pending_scope_t *scope = zan_arena_alloc(g->arena, sizeof(*scope));
  if (g->current_async_frame) {
    *scope = *entry->pending_scope;
  } else {
    memset(scope, 0, sizeof(*scope));
    scope->parent = entry->pending_parent;
  }
  /* Host finally bodies are cloned at each exit too: their local labels
   * need separate identities, while outward jumps retain the parent scope. */
  scope->body = entry->body;
  g->pending.scope = scope;
  zan_finally_lexical_context_t origin = finally_lexical_context(g, locals);
  apply_finally_lexical_context(g, &entry->lexical);
  /* Catches opened by this body shadow its declaration-site catch. */
  g->pending.rethrow_base = g->catch_cleanup_count;
  g->pending.rethrow_catch = entry->lexical.rethrow_catch;
  /* Hide exit-site names but keep their storage visible to ARC cleanup. */
  int first = entry->lexical.locals_count;
  int hidden = origin.locals_count - first;
  zan_istr_t *names = NULL;
  if (hidden > 0) {
    names = zan_arena_alloc(g->arena, sizeof(*names) * (size_t)hidden);
    for (int i = 0; i < hidden; i++) {
      names[i] = locals->vars[first + i].name;
      locals->vars[first + i].name = (zan_istr_t){.str = ""};
    }
  }
  emit_stmt(g, entry->body, locals);
  for (int i = 0; i < hidden; i++)
    locals->vars[first + i].name = names[i];
  apply_finally_lexical_context(g, &origin);
  g->pending = saved;
}

typedef struct zan_irgen_finally_shared {
  struct zan_irgen_finally_shared *next;
  LLVMBasicBlockRef body_bb;
  LLVMValueRef dispatch;
  LLVMBasicBlockRef break_target, continue_target;
  unsigned continuation_count;
  int context[10];
  int local_count, pattern_count, catch_count, armed_count, outer_count;
  local_var_t *vars;
  pattern_binding_t *patterns;
  zan_irgen_catch_cleanup_t *catches;
  LLVMValueRef *armed;
  zan_irgen_finally_entry_t *outers;
  zan_irgen_pending_context_t pending;
} zan_irgen_finally_shared_t;

static void finally_shared_context(zan_irgen_t *g, int context[10]) {
  context[0] = g->throw_locals_base;
  context[1] = g->throw_catch_base;
  context[2] = g->loop_locals_base;
  context[3] = g->loop_catch_base;
  context[4] = g->finally_loop_base;
  context[5] = g->eh_armed_loop_base;
  context[6] = g->eh_armed_base;
  context[7] = g->irgen_checked_depth;
  context[8] = g->finally_count;
  context[9] = g->catch_cleanup_count;
}

static bool finally_shared_matches(zan_irgen_t *g, local_scope_t *locals,
                                   zan_irgen_finally_shared_t *s) {
  int context[10];
  finally_shared_context(g, context);
  if (memcmp(context, s->context, sizeof(context)) ||
      locals->count != s->local_count ||
      locals->pattern_count != s->pattern_count ||
      g->catch_cleanup_count != s->catch_count ||
      g->eh_armed_count != s->armed_count ||
      g->finally_count != s->outer_count ||
      g->break_target != s->break_target ||
      g->continue_target != s->continue_target ||
      g->pending.scope != s->pending.scope ||
      g->pending.break_scope != s->pending.break_scope ||
      g->pending.continue_scope != s->pending.continue_scope)
    return false;
  if (s->local_count &&
      memcmp(locals->vars, s->vars, sizeof(*s->vars) * (size_t)s->local_count))
    return false;
  if (s->pattern_count &&
      memcmp(locals->patterns, s->patterns,
             sizeof(*s->patterns) * (size_t)s->pattern_count))
    return false;
  if (s->catch_count && memcmp(g->catch_cleanups, s->catches,
                               sizeof(*s->catches) * (size_t)s->catch_count))
    return false;
  for (int i = 0; i < s->armed_count; i++)
    if (g->eh_armed[i].old_top_slot != s->armed[i])
      return false;
  for (int i = 0; i < s->outer_count; i++) {
    if (g->finallys[i].body != s->outers[i].body ||
        g->finallys[i].monitor_obj != s->outers[i].monitor_obj ||
        g->finallys[i].outer_armed_depth != s->outers[i].outer_armed_depth ||
        g->finallys[i].outer_throw_locals_base !=
            s->outers[i].outer_throw_locals_base ||
        g->finallys[i].outer_throw_catch_base !=
            s->outers[i].outer_throw_catch_base ||
        g->finallys[i].pending_parent != s->outers[i].pending_parent ||
        g->finallys[i].pending_scope != s->outers[i].pending_scope ||
        g->finallys[i].in_try_body != s->outers[i].in_try_body)
      return false;
  }
  return true;
}

static void *finally_shared_copy(zan_irgen_t *g, const void *p, size_t bytes) {
  if (!bytes)
    return NULL;
  void *copy = zan_arena_alloc(g->arena, bytes);
  memcpy(copy, p, bytes);
  return copy;
}

static void emit_shared_pending_finally(zan_irgen_t *g, local_scope_t *locals,
                                        int fin_idx) {
  zan_irgen_finally_entry_t entry = g->finallys[fin_idx];
  zan_irgen_finally_shared_t *s = entry.shared;
  while (s && !finally_shared_matches(g, locals, s))
    s = s->next;
  LLVMValueRef fn = LLVMGetBasicBlockParent(LLVMGetInsertBlock(g->builder));
  LLVMBasicBlockRef origin = LLVMGetInsertBlock(g->builder);
  LLVMBasicBlockRef cont =
      LLVMAppendBasicBlockInContext(g->ctx, fn, "fin.cont");
  if (!s) {
    s = zan_arena_alloc(g->arena, sizeof(*s));
    s->next = entry.shared;
    entry.shared = s;
    finally_shared_context(g, s->context);
    s->local_count = locals->count;
    s->pattern_count = locals->pattern_count;
    s->catch_count = g->catch_cleanup_count;
    s->armed_count = g->eh_armed_count;
    s->outer_count = g->finally_count;
    s->break_target = g->break_target;
    s->continue_target = g->continue_target;
    s->pending = g->pending;
    s->vars = finally_shared_copy(g, locals->vars,
                                  sizeof(*s->vars) * (size_t)s->local_count);
    s->patterns = finally_shared_copy(
        g, locals->patterns, sizeof(*s->patterns) * (size_t)s->pattern_count);
    s->catches = finally_shared_copy(
        g, g->catch_cleanups, sizeof(*s->catches) * (size_t)s->catch_count);
    s->armed =
        zan_arena_alloc(g->arena, sizeof(*s->armed) * (size_t)s->armed_count);
    for (int i = 0; i < s->armed_count; i++)
      s->armed[i] = g->eh_armed[i].old_top_slot;
    s->outers = finally_shared_copy(
        g, g->finallys, sizeof(*s->outers) * (size_t)s->outer_count);
    s->body_bb = LLVMAppendBasicBlockInContext(g->ctx, fn, "fin.shared");
    LLVMPositionBuilderAtEnd(g->builder, s->body_bb);
    emit_finally_body(g, locals, &entry);
    locals->count = s->local_count;
    g->finallys[fin_idx] = entry;
    if (!LLVMGetBasicBlockTerminator(LLVMGetInsertBlock(g->builder))) {
      LLVMBasicBlockRef tail = LLVMGetInsertBlock(g->builder);
      LLVMBasicBlockRef invalid =
          LLVMAppendBasicBlockInContext(g->ctx, fn, "fin.invalid");
      LLVMPositionBuilderAtEnd(g->builder, invalid);
      LLVMBuildUnreachable(g->builder);
      LLVMPositionBuilderAtEnd(g->builder, tail);
      s->dispatch = LLVMBuildSwitch(
          g->builder,
          LLVMBuildLoad2(g->builder, LLVMInt32TypeInContext(g->ctx),
                         entry.continuation_slot, "fin.next"),
          invalid, 0);
    }
    LLVMPositionBuilderAtEnd(g->builder, origin);
  }
  if (!s->dispatch) {
    LLVMBuildBr(g->builder, s->body_bb);
    LLVMPositionBuilderAtEnd(g->builder, cont);
    LLVMBuildUnreachable(g->builder);
    return;
  }
  LLVMValueRef id =
      LLVMConstInt(LLVMInt32TypeInContext(g->ctx), ++s->continuation_count, 0);
  zan_store_fit(g, id, entry.continuation_slot);
  LLVMBuildBr(g->builder, s->body_bb);
  LLVMAddCase(s->dispatch, id, cont);
  LLVMPositionBuilderAtEnd(g->builder, cont);
}

void emit_pending_finallys(zan_irgen_t *g, local_scope_t *locals,
                           int base, bool preserve_return) {
  if (base < 0)
    base = 0;
  int saved = g->finally_count;
  int saved_armed = g->eh_armed_count;
  int saved_lpad_depth = g->lpad_depth;
  int saved_throw_base = g->throw_locals_base;
  int saved_throw_cbase = g->throw_catch_base;
  void *armed = finally_shared_copy(
      g, g->eh_armed, sizeof(g->eh_armed[0]) * (size_t)saved_armed);
  for (int i = saved - 1; i >= base; i--) {
    zan_irgen_finally_entry_t *entry = &g->finallys[i];
    emit_eh_disarm_from(g, entry->outer_armed_depth);
    g->eh_armed_count = entry->outer_armed_depth;
    g->throw_locals_base = entry->outer_throw_locals_base;
    g->throw_catch_base = entry->outer_throw_catch_base;
    emit_pending_scope_exit(g, entry->pending_parent, preserve_return);
    if (g->finallys[i].monitor_obj) {
      emit_monitor_exit(g, g->finallys[i].monitor_obj);
      continue;
    }
    if (!g->finallys[i].body)
      continue;
    /* A return has left this try before entering its finally. Invokes in
     * the finally must target an outer handler, never this try's lpad.
     * Nested try emission may reuse the hidden stack entries. */
    int outer_lpad = g->lpad_depth;
    LLVMValueRef fn = LLVMGetBasicBlockParent(LLVMGetInsertBlock(g->builder));
    for (int d = g->lpad_depth - 1; d >= 0; d--) {
      if (g->lpad_stack[d].fn != fn)
        break;
      if (g->lpad_stack[d].fin_idx == i) {
        outer_lpad = d;
        break;
      }
    }
    int hidden_lp_count = saved_lpad_depth - outer_lpad;
    zan_lpad_entry_t *hidden_lp =
        finally_shared_copy(g, &g->lpad_stack[outer_lpad],
                            sizeof(*hidden_lp) * (size_t)hidden_lp_count);
    g->lpad_depth = outer_lpad;
    int saved_locals = locals->count;
    int hidden_count = saved - i - 1;
    zan_irgen_finally_entry_t *hidden = finally_shared_copy(
        g, &g->finallys[i + 1], sizeof(*hidden) * (size_t)hidden_count);
    g->finally_count = i;
    if (g->current_async_frame && g->finallys[i].continuation_slot) {
      emit_shared_pending_finally(g, locals, i);
    } else {
      zan_irgen_finally_entry_t entry = g->finallys[i];
      emit_finally_body(g, locals, &entry);
      g->finallys[i] = entry;
    }
    if (hidden_count)
      memcpy(&g->finallys[i + 1], hidden,
             sizeof(*hidden) * (size_t)hidden_count);
    locals->count = saved_locals;
    if (hidden_lp_count)
      memcpy(&g->lpad_stack[outer_lpad], hidden_lp,
             sizeof(*hidden_lp) * (size_t)hidden_lp_count);
    g->lpad_depth = saved_lpad_depth;
    if (LLVMGetBasicBlockTerminator(LLVMGetInsertBlock(g->builder)))
      break;
  }
  g->finally_count = saved;
  if (saved_armed)
    memcpy(g->eh_armed, armed, sizeof(g->eh_armed[0]) * (size_t)saved_armed);
  g->eh_armed_count = saved_armed;
  g->throw_locals_base = saved_throw_base;
  g->throw_catch_base = saved_throw_cbase;
}

static void emit_finally_on_exception_path(zan_irgen_t *g,
                                           local_scope_t *locals, int fin_idx) {
  if (fin_idx < 0)
    return;
  if (g->finallys[fin_idx].monitor_obj) {
    emit_monitor_exit(g, g->finallys[fin_idx].monitor_obj);
    return;
  }
  if (!g->finallys[fin_idx].body)
    return;
  emit_pending_scope_exit(g, g->finallys[fin_idx].pending_parent, false);
  int saved_lpad_depth = g->lpad_depth;
  int outer_lpad = saved_lpad_depth;
  LLVMValueRef fn = LLVMGetBasicBlockParent(LLVMGetInsertBlock(g->builder));
  for (int d = saved_lpad_depth - 1; d >= 0; d--) {
    if (g->lpad_stack[d].fn != fn)
      break;
    if (g->lpad_stack[d].fin_idx >= fin_idx && g->lpad_stack[d].fin_idx >= 0)
      outer_lpad = d;
  }
  int hidden_lp_count = saved_lpad_depth - outer_lpad;
  zan_lpad_entry_t *hidden_lp =
      finally_shared_copy(g, &g->lpad_stack[outer_lpad],
                          sizeof(*hidden_lp) * (size_t)hidden_lp_count);
  g->lpad_depth = outer_lpad;
  int saved_armed = g->eh_armed_count;
  int saved_throw_base = g->throw_locals_base;
  int saved_throw_cbase = g->throw_catch_base;
  void *armed = finally_shared_copy(
      g, g->eh_armed, sizeof(g->eh_armed[0]) * (size_t)saved_armed);
  if (!g->current_async_frame) {
    zan_irgen_finally_entry_t *entry = &g->finallys[fin_idx];
    emit_eh_disarm_from(g, entry->outer_armed_depth);
    g->eh_armed_count = entry->outer_armed_depth;
    g->throw_locals_base = entry->outer_throw_locals_base;
    g->throw_catch_base = entry->outer_throw_catch_base;
  }
  LLVMTypeRef i32t = LLVMInt32TypeInContext(g->ctx);
  LLVMTypeRef i8ptr = LLVMPointerType(LLVMInt8TypeInContext(g->ctx), 0);
  LLVMValueRef top_g, bufs_g, exc_g;
  get_eh_globals(g, &top_g, &bufs_g, &exc_g);
  LLVMValueRef own_g = get_eh_exc_owned_global(g);
  LLVMValueRef tid_g = get_eh_exc_tid_global(g);
  LLVMValueRef s_exc = NULL, s_own = NULL, s_tid = NULL;
  LLVMValueRef owner_flag = NULL;
  int saved_locals = locals->count;
  if (g->current_async_frame) {
    LLVMValueRef owns = LLVMBuildLoad2(g->builder, i32t, own_g, "fin.owned");
    LLVMValueRef kind = LLVMBuildSelect(
        g->builder,
        LLVMBuildICmp(g->builder, LLVMIntNE, owns, LLVMConstInt(i32t, 0, 0),
                      "fin.isowned"),
        LLVMConstInt(i32t, ASYNC_PENDING_EXCEPTION, 0),
        LLVMConstInt(i32t, ASYNC_PENDING_BORROWED_EXCEPTION, 0), "fin.kind");
    emit_async_pending_push(
        g,
        LLVMBuildPtrToInt(g->builder,
                          LLVMBuildLoad2(g->builder, i8ptr, exc_g, "fin.exc.v"),
                          LLVMInt64TypeInContext(g->ctx), "fin.exc.bits"),
        LLVMBuildLoad2(g->builder, i8ptr, tid_g, "fin.tid.v"), kind);
    zan_store_fit(g, LLVMConstNull(i8ptr), exc_g);
    zan_store_fit(g, LLVMConstInt(i32t, 0, 0), own_g);
    zan_store_fit(g, LLVMConstNull(i8ptr), tid_g);
  } else {
    s_exc = emit_entry_alloca(g, i8ptr, "fin.exc");
    s_own = emit_entry_alloca(g, i32t, "fin.own");
    s_tid = emit_entry_alloca(g, i8ptr, "fin.tid");
    zan_store_fit(g, LLVMBuildLoad2(g->builder, i8ptr, exc_g, "fin.exc.v"),
                  s_exc);
    zan_store_fit(g, LLVMBuildLoad2(g->builder, i32t, own_g, "fin.own.v"),
                  s_own);
    zan_store_fit(g, LLVMBuildLoad2(g->builder, i8ptr, tid_g, "fin.tid.v"),
                  s_tid);
    /* Suspend dispatch ownership in a scoped local, like a pending return.
     * Outer landing pads and outward transfers release it; catches created
     * inside this finally start above it and must leave it alive. */
    LLVMTypeRef i1 = LLVMInt1TypeInContext(g->ctx);
    owner_flag = emit_entry_alloca(g, i1, "fin.owns");
    zan_builder_point_t pt = zan_builder_save(g);
    LLVMBasicBlockRef entry =
        LLVMGetEntryBasicBlock(LLVMGetBasicBlockParent(pt.bb));
    LLVMValueRef term = LLVMGetBasicBlockTerminator(entry);
    if (term)
      LLVMPositionBuilderBefore(g->builder, term);
    else
      LLVMPositionBuilderAtEnd(g->builder, entry);
    LLVMBuildStore(g->builder, LLVMConstInt(i1, 0, 0), owner_flag);
    zan_builder_restore(g, pt);
    LLVMBuildStore(
        g->builder,
        LLVMBuildICmp(g->builder, LLVMIntNE,
                      LLVMBuildLoad2(g->builder, i32t, s_own, "fin.own.v"),
                      LLVMConstInt(i32t, 0, 0), "fin.isowned"),
        owner_flag);
    local_add(locals, (zan_istr_t){"", 0}, s_exc, g->binder->type_object);
    locals->vars[locals->count - 1].obj_rc_flag = owner_flag;
    arc_own_local(g, locals);
    zan_store_fit(g, LLVMConstNull(i8ptr), exc_g);
    zan_store_fit(g, LLVMConstInt(i32t, 0, 0), own_g);
    zan_store_fit(g, LLVMConstNull(i8ptr), tid_g);
  }
  int saved_count = g->finally_count;
  int hidden_count = saved_count > fin_idx ? saved_count - fin_idx : 1;
  zan_irgen_finally_entry_t *hidden = finally_shared_copy(
      g, &g->finallys[fin_idx], sizeof(*hidden) * (size_t)hidden_count);
  g->finally_count = fin_idx;
  emit_finally_body(g, locals, &hidden[0]);
  memcpy(&g->finallys[fin_idx], hidden, sizeof(*hidden) * (size_t)hidden_count);
  locals->count = saved_locals;
  g->finally_count = saved_count;
  if (hidden_lp_count)
    memcpy(&g->lpad_stack[outer_lpad], hidden_lp,
           sizeof(*hidden_lp) * (size_t)hidden_lp_count);
  g->lpad_depth = saved_lpad_depth;
  if (saved_armed)
    memcpy(g->eh_armed, armed, sizeof(g->eh_armed[0]) * (size_t)saved_armed);
  g->eh_armed_count = saved_armed;
  g->throw_locals_base = saved_throw_base;
  g->throw_catch_base = saved_throw_cbase;
  if (LLVMGetBasicBlockTerminator(LLVMGetInsertBlock(g->builder)))
    return;
  if (g->current_async_frame) {
    LLVMTypeRef ft = g->current_async_frame_type;
    LLVMValueRef record = emit_async_pending_top(g);
    LLVMValueRef value =
        LLVMBuildLoad2(g->builder, LLVMInt64TypeInContext(g->ctx),
                       async_pending_field(g, ft, record, 0), "fin.exc.bits");
    zan_store_fit(g, LLVMBuildIntToPtr(g->builder, value, i8ptr, "fin.exc.r"),
                  exc_g);
    LLVMValueRef kind = LLVMBuildLoad2(
        g->builder, i32t, async_pending_field(g, ft, record, 2), "fin.kind");
    zan_store_fit(
        g,
        LLVMBuildZExt(
            g->builder,
            LLVMBuildICmp(g->builder, LLVMIntEQ, kind,
                          LLVMConstInt(i32t, ASYNC_PENDING_EXCEPTION, 0),
                          "fin.owns"),
            i32t, "fin.owned"),
        own_g);
    zan_store_fit(g,
                  LLVMBuildLoad2(g->builder, i8ptr,
                                 async_pending_field(g, ft, record, 1),
                                 "fin.tid.r"),
                  tid_g);
    emit_async_pending_pop(g, record);
  } else {
    zan_store_fit(g, LLVMBuildLoad2(g->builder, i8ptr, s_exc, "fin.exc.r"),
                  exc_g);
    zan_store_fit(g, LLVMBuildLoad2(g->builder, i32t, s_own, "fin.own.r"),
                  own_g);
    zan_store_fit(g, LLVMBuildLoad2(g->builder, i8ptr, s_tid, "fin.tid.r"),
                  tid_g);
    LLVMBuildStore(g->builder,
                   LLVMConstInt(LLVMInt1TypeInContext(g->ctx), 0, 0),
                   owner_flag);
    zan_store_fit(g, LLVMConstNull(i8ptr), s_exc);
  }
}
typedef struct {
  local_scope_t *locals;
  zan_lpad_entry_t cleanup;
} async_try_cleanup_t;

static zan_walk_action_t collect_async_try_cleanup(zan_ast_node_t *node,
                                                   void *data) {
  async_try_cleanup_t *walk = data;
  if (node->kind == AST_LAMBDA)
    return ZAN_WALK_SKIP_CHILDREN;
  /* Coroutine frame owners are predeclared before lexical emission. The
   * aliases added while emitting a block do not own their frame slots. */
  for (int i = 0; i < walk->locals->count; i++) {
    local_var_t *v = &walk->locals->vars[i];
    if (v->async_decl != node || !local_needs_cleanup(v))
      continue;
    zan_lpad_entry_t *cleanup = &walk->cleanup;
    if (ZAN_TAB_ENSURE(cleanup->cleanups, cleanup->cleanup_count,
                       cleanup->cleanup_cap, 8))
      cleanup->cleanups[cleanup->cleanup_count++] = *v;
  }
  return ZAN_WALK_CONTINUE;
}

static void emit_async_try_cleanups(zan_irgen_t *g, local_scope_t *locals,
                                    zan_ast_node_t *body) {
  async_try_cleanup_t walk = {.locals = locals};
  zan_ast_walk(body, collect_async_try_cleanup, NULL, &walk);
  /* Slots never entered on this branch are null; cleared slots stay null
   * for the final frame cleanup and for later loop iterations. */
  emit_lpad_cleanups(g, &walk.cleanup);
  free(walk.cleanup.cleanups);
}

void emit_finallys_left_by_throw(zan_irgen_t *g, local_scope_t *locals) {
  int target_fin = 0;
  LLVMBasicBlockRef cur_bb = LLVMGetInsertBlock(g->builder);
  LLVMValueRef cur_fn = cur_bb ? LLVMGetBasicBlockParent(cur_bb) : NULL;
  for (int i = g->lpad_depth - 1; i >= 0; i--) {
    zan_lpad_entry_t *top = &g->lpad_stack[i];
    if (top->fn != cur_fn)
      break;
    if (!g->current_async_frame && top->lpad_bb) {
      /* Synchronous throws enter the same lexical landing as callees.
       * Only entries without a landing of their own (locks) run here. */
      target_fin = top->finally_depth;
      break;
    }
    if (top->catch_bb) {
      /* 只跑被这个 catch 截住之前离开的 finally。无 finally 的
       * try/catch（fin_idx = -1）不能退到 0：它若嵌在别的 finally
       * 体里（async：外层 finally 正在执行、外面还有 try/finally），
       * 退到 0 会把正在执行的与外层的 finally 一并内联跑一遍——
       * pending 栈被丢弃到 0（在途原异常被释放）随后下溢 abort。
       * finally_depth 是入 try 时的 finally_count，正是外层边界。 */
      target_fin =
          (top->fin_idx >= 0) ? top->fin_idx + 1 : top->finally_depth;
      break;
    }
  }
  for (int i = g->finally_count - 1; i >= target_fin; i--) {
    emit_finally_on_exception_path(g, locals, i);
    if (LLVMGetBasicBlockTerminator(LLVMGetInsertBlock(g->builder)))
      return;
  }
}

static void emit_finallys_below_for_propagate(zan_irgen_t *g,
                                              local_scope_t *locals,
                                              int fin_idx) {
  if (LLVMGetBasicBlockTerminator(LLVMGetInsertBlock(g->builder)))
    return;
  if (!g->current_async_frame)
    return; /* Outer landings own their finally. */
  for (int i = fin_idx - 1; i >= 0; i--) {
    if (g->finallys[i].in_try_body)
      break;
    emit_finally_on_exception_path(g, locals, i);
    if (LLVMGetBasicBlockTerminator(LLVMGetInsertBlock(g->builder)))
      return;
  }
}

/* Native exception object ownership. A Zan throw raises a fresh native
 * object (__cxa_allocate_exception + __cxa_throw); the Zan exception itself
 * lives in the EH state, the native object only drives the unwinder. A
 * landing pad whose native object will never be re-raised must delete it,
 * or every caught exception leaks it (exc bench: 83 MB vs 2 MB C++).
 * Only emit_eh_propagate_tail_lpad's sync finally-only path with no
 * enclosing landing re-raises the same object (_Unwind_RaiseException /
 * resume); every other path ends in a Zan catch or raises a new object.
 * Deletion is an immediate __cxa_begin_catch/__cxa_end_catch pair, i.e. what
 * C++ `catch (...) {}` does: it frees native and foreign objects alike and
 * keeps std::uncaught_exceptions() balanced for C++ code in the process
 * (_Unwind_DeleteException would leave that count growing per throw). */
bool eh_lpad_reraises_native(zan_irgen_t *g, LLVMValueRef fn, bool has_catch) {
  if (g->current_async_frame || has_catch)
    return false;
  for (int i = g->lpad_depth - 1; i >= 0; i--) {
    if (g->lpad_stack[i].fn != fn)
      break;
    if (g->lpad_stack[i].lpad_bb)
      return false;
  }
  return true;
}

static LLVMValueRef get_eh_native_delete_fn(zan_irgen_t *g) {
  LLVMValueRef fn = LLVMGetNamedFunction(g->mod, "__zan_eh_delete_native");
  if (fn)
    return fn;
  LLVMTypeRef i8ptr = LLVMPointerType(LLVMInt8TypeInContext(g->ctx), 0);
  LLVMTypeRef fty =
      LLVMFunctionType(LLVMVoidTypeInContext(g->ctx), &i8ptr, 1, 0);
  fn = LLVMAddFunction(g->mod, "__zan_eh_delete_native", fty);
  LLVMSetLinkage(fn, LLVMInternalLinkage);
  unsigned noinline_k = LLVMGetEnumAttributeKindForName("noinline", 8);
  if (noinline_k)
    LLVMAddAttributeAtIndex(fn, (LLVMAttributeIndex)LLVMAttributeFunctionIndex,
                            LLVMCreateEnumAttribute(g->ctx, noinline_k, 0));
  unsigned cold_k = LLVMGetEnumAttributeKindForName("cold", 4);
  if (cold_k)
    LLVMAddAttributeAtIndex(fn, (LLVMAttributeIndex)LLVMAttributeFunctionIndex,
                            LLVMCreateEnumAttribute(g->ctx, cold_k, 0));
  unsigned nounwind_k = LLVMGetEnumAttributeKindForName("nounwind", 8);
  if (nounwind_k)
    LLVMAddAttributeAtIndex(fn, (LLVMAttributeIndex)LLVMAttributeFunctionIndex,
                            LLVMCreateEnumAttribute(g->ctx, nounwind_k, 0));

  zan_builder_point_t saved = zan_builder_save(g);
  if (g->emit_debug)
    LLVMSetCurrentDebugLocation2(g->builder, NULL);
  g->current_fn = fn;
  LLVMBasicBlockRef entry = LLVMAppendBasicBlockInContext(g->ctx, fn, "entry");
  LLVMPositionBuilderAtEnd(g->builder, entry);
  LLVMValueRef native_exc = LLVMGetParam(fn, 0);
  LLVMTypeRef begin_ty = LLVMFunctionType(i8ptr, &i8ptr, 1, 0);
  zan_call2(g->builder, begin_ty, get_libc_fn(g, "__cxa_begin_catch", begin_ty),
            &native_exc, 1, "");
  LLVMTypeRef end_ty =
      LLVMFunctionType(LLVMVoidTypeInContext(g->ctx), NULL, 0, 0);
  zan_call2(g->builder, end_ty, get_libc_fn(g, "__cxa_end_catch", end_ty), NULL,
            0, "");
  LLVMBuildRetVoid(g->builder);
  zan_builder_restore(g, saved);
  return fn;
}

void emit_eh_native_delete(zan_irgen_t *g, LLVMValueRef lp_val) {
  if (g->target_is_wasm)
    return;
  LLVMTypeRef i8ptr = LLVMPointerType(LLVMInt8TypeInContext(g->ctx), 0);
  LLVMValueRef native_exc =
      LLVMBuildExtractValue(g->builder, lp_val, 0, "lp.native");
  if (g->publish_mode) {
    LLVMTypeRef del_ty =
        LLVMFunctionType(LLVMVoidTypeInContext(g->ctx), &i8ptr, 1, 0);
    zan_call2(g->builder, del_ty, get_eh_native_delete_fn(g), &native_exc, 1,
              "");
    return;
  }
  LLVMTypeRef begin_ty = LLVMFunctionType(i8ptr, &i8ptr, 1, 0);
  zan_call2(g->builder, begin_ty, get_libc_fn(g, "__cxa_begin_catch", begin_ty),
            &native_exc, 1, "");
  LLVMTypeRef end_ty =
      LLVMFunctionType(LLVMVoidTypeInContext(g->ctx), NULL, 0, 0);
  zan_call2(g->builder, end_ty, get_libc_fn(g, "__cxa_end_catch", end_ty), NULL,
            0, "");
}

static void emit_eh_propagate_tail_lpad(zan_irgen_t *g, local_scope_t *locals,
                                        LLVMValueRef lp_slot,
                                        LLVMTypeRef lp_ret_ty,
                                        bool is_catch_rethrow) {
  if (g->current_async_frame) {
    /* This try's finally has run; enclosing active tries still own
     * their cleanup and must receive the exception in lexical order. */
    emit_raise_exception_through_cleanups(g);
    return;
  }
  LLVMBasicBlockRef cur_bb = LLVMGetInsertBlock(g->builder);
  LLVMValueRef cur_fn = cur_bb ? LLVMGetBasicBlockParent(cur_bb) : NULL;
  bool enclosing = false;
  for (int i = g->lpad_depth - 1; i >= 0; i--) {
    if (g->lpad_stack[i].fn != cur_fn)
      break;
    if (g->lpad_stack[i].lpad_bb) {
      enclosing = true;
      break;
    }
  }
  if (enclosing) {
    /* A branch straight to catch skipped intervening finally-only tries
     * and their cleanup ledgers. Re-enter only the next outer landing. */
    emit_raise_exception_through_cleanups(g);
  } else if (is_catch_rethrow) {
    emit_release_owned_locals(g, locals);
    emit_raise_exception(g);
  } else {
    if (g->lpad_depth > 0) {
      emit_lpad_cleanups(g, &g->lpad_stack[0]);
    }
    if (g->target_is_wasm) {
      emit_raise_exception(g);
      return;
    }
    LLVMValueRef cur_lp =
        LLVMBuildLoad2(g->builder, lp_ret_ty, lp_slot, "lp.prop");
    /* A finally-only catch-all can be the selected native handler even
     * when no Zan catch remains. Resume is only valid during cleanup
     * unwinding; resuming a selected SEH handler targets this same frame
     * again and reruns its ARC cleanup/finally. Restart the search for a
     * handler outside this region while preserving the native payload. */
    LLVMValueRef selector =
        LLVMBuildExtractValue(g->builder, cur_lp, 1, "lp.selector");
    LLVMBasicBlockRef rethrow =
        LLVMAppendBasicBlockInContext(g->ctx, cur_fn, "lp.rethrow");
    LLVMBasicBlockRef resume =
        LLVMAppendBasicBlockInContext(g->ctx, cur_fn, "lp.resume");
    LLVMBuildCondBr(g->builder,
                    LLVMBuildICmp(g->builder, LLVMIntNE, selector,
                                  LLVMConstNull(LLVMTypeOf(selector)),
                                  "lp.handler"),
                    rethrow, resume);
    LLVMPositionBuilderAtEnd(g->builder, rethrow);
    LLVMTypeRef i8ptr = LLVMPointerType(LLVMInt8TypeInContext(g->ctx), 0);
    LLVMValueRef native_exc =
        LLVMBuildExtractValue(g->builder, cur_lp, 0, "lp.exception");
    LLVMTypeRef raise_ty =
        LLVMFunctionType(LLVMInt32TypeInContext(g->ctx), &i8ptr, 1, 0);
    LLVMValueRef raise_fn = get_libc_fn(g, "_Unwind_RaiseException", raise_ty);
    zan_call2(g->builder, raise_ty, raise_fn, &native_exc, 1, "");
    /* Returning means propagation failed (END_OF_STACK or an unwind
     * error). Resume_or_Rethrow aborts on SEH; use the installed terminate
     * handler so the original Zan exception is diagnosed consistently. */
    LLVMTypeRef void_fn_ty =
        LLVMFunctionType(LLVMVoidTypeInContext(g->ctx), NULL, 0, 0);
    LLVMValueRef terminate_fn = get_libc_fn(g, "_ZSt9terminatev", void_fn_ty);
    zan_call2(g->builder, void_fn_ty, terminate_fn, NULL, 0, "");
    LLVMBuildUnreachable(g->builder);
    LLVMPositionBuilderAtEnd(g->builder, resume);
    LLVMBuildResume(g->builder, cur_lp);
  }
}

static int call_targets_extern(zan_irgen_t *g, zan_ast_node_t *expr) {
  if (!expr || expr->kind != AST_CALL || !expr->call.callee)
    return 0;
  zan_symbol_t *sym = NULL;
  if (expr->call.callee->kind == AST_IDENTIFIER) {
    if (g->current_type_sym)
      sym = get_method_sym(g->current_type_sym, expr->call.callee->ident.name);
    if (!sym)
      sym = zan_binder_lookup(g->binder, expr->call.callee->ident.name);
  } else if (expr->call.callee->kind == AST_MEMBER_ACCESS &&
             expr->call.callee->member.object->kind == AST_IDENTIFIER) {
    /* ClassName.ExternMethod(...) */
    zan_symbol_t *cls = zan_binder_lookup(
        g->binder, expr->call.callee->member.object->ident.name);
    if (cls)
      sym = get_method_sym(cls, expr->call.callee->member.name);
  }
  if (!sym || !sym->decl || sym->decl->kind != AST_METHOD_DECL)
    return 0;
  return zan_ast_method_extern_lib(sym->decl).str != NULL ||
         (sym->decl->method_decl.modifiers & MOD_EXTERN) != 0;
}

static int emit_boxed_var_decl(zan_irgen_t *g, zan_ast_node_t *stmt,
                               local_scope_t *locals) {
  zan_ast_node_t *body =
      g->current_async_frame ? g->current_async_body : g->current_fn_body;
  if (!body)
    return 0;
  zan_type_t *type =
      stmt->var_decl.type
          ? resolve_type_ctx(g, stmt->var_decl.type)
          : (stmt->var_decl.initializer
                 ? infer_expr_type(g, stmt->var_decl.initializer, locals)
                 : NULL);
  if (!type)
    return 0;
  LLVMTypeRef payload = map_type(g, type);
  LLVMTypeKind k = LLVMGetTypeKind(payload);
  int rc = is_rc_managed_type(type) && k == LLVMPointerTypeKind;
  int aggregate_rc =
      type->kind == TYPE_STRUCT && type_contains_collection_rc(g, type, 0);
  if (!local_is_lambda_captured(g, locals, body, stmt))
    return 0;
  /* object 捕获解禁（B-ID117）：object 是 rc 管理的 i8*，与 CLASS 捕获
   * 走同一条 box+ARC 通路（dtor 按类型发 release）。只保留开泛形参的
   * fail-closed 拦截——擦除槽 i64 没有运行期类型信息，闭包若比调用帧
   * 长寿无法代为持有。 */
  if (type->kind == TYPE_TYPE_PARAM) {
    zan_diag_emit_code(g->diag, DIAG_ERROR, stmt->loc, 3070,
                       "cannot capture local '%.*s' of type '%.*s': its "
                       "runtime ownership is not representable yet",
                       (int)stmt->var_decl.name.len, stmt->var_decl.name.str,
                       (int)type->name.len,
                       type->name.str ? type->name.str : "");
    return 0;
  }
  if (!rc && k != LLVMIntegerTypeKind && k != LLVMFloatTypeKind &&
      k != LLVMDoubleTypeKind && k != LLVMStructTypeKind) {
    zan_diag_emit_code(
        g->diag, DIAG_ERROR, stmt->loc, 3071,
        "cannot capture local '%.*s': unsupported value representation",
        (int)stmt->var_decl.name.len, stmt->var_decl.name.str);
    return 0;
  }

  LLVMValueRef slot;
  if (g->current_async_frame) {
    local_var_t *pre = local_find_async_decl(locals, stmt);
    if (!pre || !pre->box_cell)
      return 0;
    int pre_idx = (int)(pre - locals->vars);
    slot = pre->alloca;
    LLVMValueRef owner = pre->box_owner_slot;
    /* Each lexical entry owns a fresh cell. Escaped delegates keep the
     * previous cell alive independently of this frame's current owner. */
    LLVMValueRef fresh = emit_box_cell(g, stmt->loc, payload, type, NULL);
    LLVMTypeRef i64 = LLVMInt64TypeInContext(g->ctx);
    LLVMTypeRef i8ptr = LLVMPointerType(LLVMInt8TypeInContext(g->ctx), 0);
    LLVMValueRef tagged = LLVMBuildIntToPtr(
        g->builder,
        LLVMBuildOr(g->builder,
                    LLVMBuildPtrToInt(g->builder, fresh, i64, "box.i"),
                    LLVMConstInt(i64, ZAN_CLOSURE_TAG, 0), "box.tag"),
        i8ptr, "box.owner");
    LLVMBuildStore(g->builder, tagged, owner);
    LLVMValueRef cell = pre->box_cell;
    local_add(locals, stmt->var_decl.name, slot, type);
    local_var_t *v = &locals->vars[locals->count - 1];
    v->box_cell = cell;
    v->box_owner_slot = owner;
    v->frame_owner = pre_idx;
  } else {
    LLVMValueRef cell = emit_box_cell(g, stmt->loc, payload, type, NULL);
    slot = box_value_ptr(g, cell, payload);
    local_add(locals, stmt->var_decl.name, slot, type);
    own_box_cell(g, &locals->vars[locals->count - 1], cell);
  }
  if (rc)
    locals->vars[locals->count - 1].arc_owned = 1;
  if (aggregate_rc) {
    locals->vars[locals->count - 1].struct_rc = 1;
    lpad_register_local(g, &locals->vars[locals->count - 1]);
  }
  if (type && type->kind == TYPE_STRING && stmt->var_decl.initializer &&
      call_targets_extern(g, stmt->var_decl.initializer))
    locals->vars[locals->count - 1].opaque_string = 1;
  if (stmt->var_decl.initializer) {
    LLVMValueRef init = NULL;
    int init_owned = 0;
    if (type && type_is_binding(type) &&
        !type_is_binding(
            infer_expr_type(g, stmt->var_decl.initializer, locals))) {
      init = emit_binding_value(g, type, stmt->var_decl.initializer, locals);
      if (init)
        init_owned = 1;
    }
    if (!init)
      init = (type->kind == TYPE_DELEGATE &&
              stmt->var_decl.initializer->kind == AST_LAMBDA)
                 ? emit_lambda_typed(g, stmt->var_decl.initializer, type, locals)
                 : emit_expr(g, stmt->var_decl.initializer, locals);
    bool conv_owned = false;
    bool bind_owned = init_owned;
    if (type && !bind_owned) {
      zan_type_t *ity = infer_expr_type(g, stmt->var_decl.initializer, locals);
      if (ity) {
        conv_owned =
            (find_user_conversion(g, ity, type, "op_implicit") != NULL) &&
            is_rc_managed_type(type);
        init = emit_user_conversion(g, ity, type, "op_implicit", init,
                                    stmt->var_decl.initializer, locals);
      }
    }
    init = emit_implicit_box(g, type, init, stmt->var_decl.initializer, locals);
    zan_ast_node_t *rhs_node =
        (conv_owned || bind_owned)
            ? owned_rhs_marker(g, stmt->var_decl.initializer->loc)
            : stmt->var_decl.initializer;
    if (rc)
      emit_rc_capture_local(g, type, slot, init, rhs_node, locals);
    else if (aggregate_rc)
      emit_struct_local_capture(g, type, slot, init, rhs_node, locals);
    else {
      init = coerce_int_to(g, init, payload);
      zan_store_fit(g, init, slot);
    }
  }
  return 1;
}

/* 发射a 0-arg method call on a receiver value already in hand */
static LLVMValueRef emit_foreach_call0(zan_irgen_t *g, zan_type_t *recv_ty,
                                       zan_symbol_t *m, LLVMValueRef recv) {
  if (!m)
    return LLVMConstInt(LLVMInt64TypeInContext(g->ctx), 0, 0);
  bool is_static = (m->modifiers & MOD_STATIC) != 0;
  for (int fi = irgen_find_function(g, m); fi >= 0; fi = -1) {
    if (g->functions[fi].sym != m)
      continue;
    LLVMTypeRef mft = g->functions[fi].fn_type;
    LLVMValueRef mfn =
        route_generic_method(g, recv_ty, m, g->functions[fi].fn, mft, &mft);
    LLVMValueRef gctx_arg = route_generic_method_gctx(g, recv_ty, m);
    LLVMValueRef args[1];
    unsigned na = 0;
    if (!is_static)
      args[na++] = recv;
    LLVMValueRef r = emit_dispatch_call_gctx(g, is_static ? NULL : recv_ty->sym, m,
                                             mfn, mft, args, (int)na, gctx_arg,
                                             "fe.m");
    return coerce_generic_result(g, r, m, recv_ty);
  }
  return LLVMConstInt(LLVMInt64TypeInContext(g->ctx), 0, 0);
}

/* 经接口引用调用零参成员（foreach 协议的 GetEnumerator/MoveNext/Current，
 * A381 第一步：枚举器接口形态）。把接收者值存进临时槽并以接口类型注册为
 * 隐藏局部，合成成员调用走常规调用路径——tag 分发、空接收者守卫、ARC
 * 全部复用既有成员调用降级，不另写一份接口分发。 */
static LLVMValueRef emit_iface_call0(zan_irgen_t *g, zan_type_t *iface_ty,
                                     const char *mname, LLVMValueRef recv,
                                     local_scope_t *locals, zan_loc_t loc) {
  int saved = locals->count;
  LLVMTypeRef slot_ll = LLVMPointerType(LLVMInt8TypeInContext(g->ctx), 0);
  LLVMValueRef slot = emit_entry_alloca(g, slot_ll, "fe.ifc");
  zan_store_fit(g, LLVMBuildBitCast(g->builder, recv, slot_ll, "fe.ifc.b"),
                slot);
  char nm[16];
  snprintf(nm, sizeof(nm), "$fe.ifc");
  zan_istr_t ni = {nm, (uint32_t)strlen(nm)};
  local_add(locals, ni, slot, iface_ty);
  zan_ast_node_t *id = zan_ast_new(g->arena, AST_IDENTIFIER, loc);
  id->ident.name = ni;
  zan_ast_node_t *mem = zan_ast_new(g->arena, AST_MEMBER_ACCESS, loc);
  mem->member.object = id;
  mem->member.name = (zan_istr_t){(char *)mname, (uint32_t)strlen(mname)};
  mem->member.null_cond = 0;
  zan_ast_node_t *call = zan_ast_new(g->arena, AST_CALL, loc);
  call->call.callee = mem;
  zan_ast_list_init(&call->call.args);
  zan_ast_list_init(&call->call.type_args);
  LLVMValueRef r = emit_expr(g, call, locals);
  locals->count = saved;
  return r;
}

typedef struct {
  int case_idx;
  const char *str;
  uint32_t len;
} zan_sw_str_item_t;

static void emit_str_bucket_dispatch(zan_irgen_t *g, LLVMValueRef switch_val,
                                     uint32_t len,
                                     const zan_sw_str_item_t *items, int count,
                                     int depth, LLVMBasicBlockRef *case_bbs,
                                     LLVMBasicBlockRef default_bb,
                                     LLVMTypeRef memcmp_ty,
                                     LLVMValueRef memcmp_fn) {
  LLVMTypeRef i8 = LLVMInt8TypeInContext(g->ctx);
  LLVMTypeRef i32 = LLVMInt32TypeInContext(g->ctx);
  LLVMTypeRef i64 = LLVMInt64TypeInContext(g->ctx);

  if (count <= 0) {
    LLVMBuildBr(g->builder, default_bb);
    return;
  }
  if (len == 0) {
    LLVMBuildBr(g->builder, case_bbs[items[0].case_idx]);
    return;
  }
  if (count >= 3 && depth < 4) {
    int best_pos = -1;
    int best_distinct = 1;
    for (uint32_t pos = 0; pos < len && pos < 64; pos++) {
      unsigned char seen[256] = {0};
      int d = 0;
      for (int i = 0; i < count; i++) {
        unsigned char ch = (unsigned char)items[i].str[pos];
        if (!seen[ch]) {
          seen[ch] = 1;
          d++;
        }
      }
      if (d > best_distinct) {
        best_distinct = d;
        best_pos = (int)pos;
        if (d == count)
          break;
      }
    }
    if (best_pos >= 0 && best_distinct >= 2) {
      LLVMValueRef idx_v = LLVMConstInt(i64, (uint64_t)best_pos, 0);
      LLVMValueRef cp =
          LLVMBuildInBoundsGEP2(g->builder, i8, switch_val, &idx_v, 1, "sw.cp");
      LLVMValueRef chv = LLVMBuildLoad2(g->builder, i8, cp, "sw.ch");
      LLVMValueRef bsw =
          LLVMBuildSwitch(g->builder, chv, default_bb, (unsigned)best_distinct);
      unsigned char done[256] = {0};
      zan_sw_str_item_t *sub =
          (zan_sw_str_item_t *)calloc((size_t)count, sizeof(zan_sw_str_item_t));
      for (int i = 0; i < count; i++) {
        unsigned char b = (unsigned char)items[i].str[best_pos];
        if (done[b])
          continue;
        done[b] = 1;
        int sc = 0;
        for (int j = i; j < count; j++) {
          if ((unsigned char)items[j].str[best_pos] == b)
            sub[sc++] = items[j];
        }
        LLVMBasicBlockRef sub_bb = LLVMAppendBasicBlockInContext(
            g->ctx, g->current_fn, "sw.str.sub");
        LLVMAddCase(bsw, LLVMConstInt(i8, (uint64_t)b, 0), sub_bb);
        LLVMPositionBuilderAtEnd(g->builder, sub_bb);
        if (sc == 1 && len == 1) {
          LLVMBuildBr(g->builder, case_bbs[sub[0].case_idx]);
        } else {
          emit_str_bucket_dispatch(g, switch_val, len, sub, sc, depth + 1,
                                   case_bbs, default_bb, memcmp_ty, memcmp_fn);
        }
      }
      free(sub);
      return;
    }
  }

  for (int i = 0; i < count; i++) {
    LLVMValueRef lit = emit_string_literal_rc(
        g, (zan_istr_t){(char *)items[i].str, items[i].len});
    LLVMValueRef cmp = zan_call2(
        g->builder, memcmp_ty, memcmp_fn,
        (LLVMValueRef[]){switch_val, lit, LLVMConstInt(i64, len, 0)}, 3,
        "sw.mc");
    LLVMValueRef eq =
        zan_icmp(g->builder, LLVMIntEQ, cmp, LLVMConstInt(i32, 0, 0), "sw.meq");
    LLVMBasicBlockRef next_bb =
        (i + 1 < count)
            ? LLVMAppendBasicBlockInContext(g->ctx, g->current_fn, "sw.str.nx")
            : default_bb;
    LLVMBuildCondBr(g->builder, eq, case_bbs[items[i].case_idx], next_bb);
    if (i + 1 < count)
      LLVMPositionBuilderAtEnd(g->builder, next_bb);
  }
}

static bool emit_fast_string_literal_switch(
    zan_irgen_t *g, zan_ast_node_t *stmt, LLVMValueRef switch_val,
    int num_cases, LLVMBasicBlockRef fall_default_bb,
    LLVMBasicBlockRef *case_bbs, int *case_src, int *out_ci,
    int *out_prefix_end, LLVMBasicBlockRef *out_rem_bb) {
  int prefix_end = 0;
  bool saw_non_lit = false;
  for (int i = 0; i < stmt->switch_stmt.cases.count; i++) {
    zan_ast_node_t *sc = stmt->switch_stmt.cases.items[i];
    if (!sc->switch_case.pattern && !sc->switch_case.type_pattern)
      continue;
    if (sc->switch_case.type_pattern || sc->switch_case.when_cond ||
        sc->switch_case.var_name.len > 0 ||
        (sc->switch_case.pattern->kind != AST_STRING_LITERAL &&
         sc->switch_case.pattern->kind != AST_NULL_LITERAL)) {
      saw_non_lit = true;
      break;
    }
    prefix_end = i + 1;
  }
  if (saw_non_lit) {
    while (prefix_end > 0) {
      zan_ast_node_t *prev = stmt->switch_stmt.cases.items[prefix_end - 1];
      if (!prev->switch_case.pattern && !prev->switch_case.type_pattern) {
        prefix_end--;
        continue;
      }
      if (prev->switch_case.body &&
          prev->switch_case.body->block.stmts.count == 0) {
        prefix_end--;
        continue;
      }
      break;
    }
  }

  int total = 0;
  for (int i = 0; i < prefix_end; i++) {
    zan_ast_node_t *sc = stmt->switch_stmt.cases.items[i];
    if (sc->switch_case.pattern &&
        sc->switch_case.pattern->kind == AST_STRING_LITERAL)
      total++;
  }
  if (total < 2)
    return false;

  LLVMTypeRef i8 = LLVMInt8TypeInContext(g->ctx);
  LLVMTypeRef i8ptr = LLVMPointerType(i8, 0);
  LLVMTypeRef i32 = LLVMInt32TypeInContext(g->ctx);
  LLVMTypeRef i64 = LLVMInt64TypeInContext(g->ctx);
  LLVMTypeRef memcmp_ty =
      LLVMFunctionType(i32, (LLVMTypeRef[]){i8ptr, i8ptr, i64}, 3, 0);
  LLVMValueRef memcmp_fn = get_libc_fn(g, "memcmp", memcmp_ty);

  zan_sw_str_item_t *uniq =
      (zan_sw_str_item_t *)calloc((size_t)total, sizeof(zan_sw_str_item_t));
  int uc = 0;
  int ci = 0;
  LLVMBasicBlockRef null_bb = NULL;
  for (int i = 0; i < prefix_end && ci < num_cases; i++) {
    zan_ast_node_t *sc = stmt->switch_stmt.cases.items[i];
    if (!sc->switch_case.pattern)
      continue;
    case_bbs[ci] =
        LLVMAppendBasicBlockInContext(g->ctx, g->current_fn, "sw.case");
    case_src[ci] = i;
    if (sc->switch_case.pattern->kind == AST_NULL_LITERAL) {
      if (!null_bb)
        null_bb = case_bbs[ci];
      ci++;
      continue;
    }
    const char *s = sc->switch_case.pattern->str_val.str
                        ? sc->switch_case.pattern->str_val.str
                        : "";
    uint32_t sl = sc->switch_case.pattern->str_val.len;
    bool dup = false;
    for (int u = 0; u < uc; u++) {
      if (uniq[u].len == sl && (sl == 0 || memcmp(uniq[u].str, s, sl) == 0)) {
        dup = true;
        break;
      }
    }
    if (!dup) {
      uniq[uc].case_idx = ci;
      uniq[uc].str = s;
      uniq[uc].len = sl;
      uc++;
    }
    ci++;
  }
  *out_ci = ci;
  if (out_prefix_end)
    *out_prefix_end = prefix_end;

  bool has_trailing = false;
  for (int i = prefix_end; i < stmt->switch_stmt.cases.count; i++) {
    zan_ast_node_t *sc = stmt->switch_stmt.cases.items[i];
    if (sc->switch_case.pattern || sc->switch_case.type_pattern) {
      has_trailing = true;
      break;
    }
  }
  LLVMBasicBlockRef miss_bb =
      has_trailing
          ? LLVMAppendBasicBlockInContext(g->ctx, g->current_fn, "sw.str.rem")
          : fall_default_bb;
  if (out_rem_bb)
    *out_rem_bb = has_trailing ? miss_bb : NULL;

  LLVMBasicBlockRef nn_bb =
      LLVMAppendBasicBlockInContext(g->ctx, g->current_fn, "sw.str.nn");
  LLVMValueRef is_null = zan_icmp(g->builder, LLVMIntEQ, switch_val,
                                  LLVMConstNull(LLVMTypeOf(switch_val)),
                                  "sw.str.null");
  LLVMBuildCondBr(g->builder, is_null, null_bb ? null_bb : miss_bb, nn_bb);

  LLVMPositionBuilderAtEnd(g->builder, nn_bb);
  LLVMValueRef sw_len = emit_string_length(g, switch_val, stmt->loc);

  int distinct_lens = 0;
  for (int i = 0; i < uc; i++) {
    bool seen_len = false;
    for (int j = 0; j < i; j++) {
      if (uniq[j].len == uniq[i].len) {
        seen_len = true;
        break;
      }
    }
    if (!seen_len)
      distinct_lens++;
  }

  LLVMValueRef lsw =
      LLVMBuildSwitch(g->builder, sw_len, miss_bb, (unsigned)distinct_lens);
  zan_sw_str_item_t *bucket =
      (zan_sw_str_item_t *)calloc((size_t)uc, sizeof(zan_sw_str_item_t));
  unsigned char *len_done = (unsigned char *)calloc((size_t)uc, 1);
  for (int i = 0; i < uc; i++) {
    if (len_done[i])
      continue;
    uint32_t target_len = uniq[i].len;
    int bc = 0;
    for (int j = i; j < uc; j++) {
      if (uniq[j].len == target_len) {
        len_done[j] = 1;
        bucket[bc++] = uniq[j];
      }
    }
    LLVMBasicBlockRef len_bb =
        LLVMAppendBasicBlockInContext(g->ctx, g->current_fn, "sw.str.len");
    LLVMAddCase(lsw, LLVMConstInt(i64, target_len, 0), len_bb);
    LLVMPositionBuilderAtEnd(g->builder, len_bb);
    emit_str_bucket_dispatch(g, switch_val, target_len, bucket, bc, 0,
                             case_bbs, miss_bb, memcmp_ty, memcmp_fn);
  }
  free(len_done);
  free(bucket);
  free(uniq);
  return true;
}
