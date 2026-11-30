static bool type_mentions_tp_path(zan_type_t *t, zan_type_t **path, int depth) {
  if (!t)
    return false;
  if (t->kind == TYPE_TYPE_PARAM)
    return true;
  for (int i = 0; i < depth; i++)
    if (path[i] == t)
      return false;
  /* Conservatively keep substitution enabled beyond the traversal budget. */
  if (depth >= 64)
    return true;
  path[depth++] = t;
  if (t->kind == TYPE_ARRAY || t->kind == TYPE_NULLABLE)
    return type_mentions_tp_path(t->element_type, path, depth);
  if (t->kind == TYPE_DELEGATE) {
    if (type_mentions_tp_path(t->delegate_ret_type, path, depth))
      return true;
    for (int i = 0; i < t->delegate_param_count; i++)
      if (type_mentions_tp_path(t->delegate_param_types[i], path, depth))
        return true;
  }
  for (int i = 0; i < t->type_arg_count; i++)
    if (type_mentions_tp_path(t->type_args[i], path, depth))
      return true;
  return false;
}

bool type_mentions_tp(zan_type_t *t) {
  zan_type_t *path[64];
  return type_mentions_tp_path(t, path, 0);
}

static void unify_method_tp(zan_type_t *dp, zan_type_t *at, zan_ast_list_t *tps,
                            zan_type_t **bind) {
  if (!dp || !at || at->kind == TYPE_VOID)
    return;
  if (dp->kind == TYPE_TYPE_PARAM) {
    for (int i = 0; i < tps->count; i++) {
      zan_istr_t tn = tps->items[i]->ident.name;
      if (tn.len == dp->name.len &&
          memcmp(tn.str, dp->name.str, (size_t)dp->name.len) == 0) {
        if (!bind[i])
          bind[i] = at;
        return;
      }
    }
    return;
  }
  if ((dp->kind == TYPE_ARRAY || dp->kind == TYPE_NULLABLE) &&
      dp->kind == at->kind) {
    unify_method_tp(dp->element_type, at->element_type, tps, bind);
    return;
  }
  for (int i = 0; i < dp->type_arg_count && i < at->type_arg_count; i++)
    unify_method_tp(dp->type_args[i], at->type_args[i], tps, bind);
}
zan_type_t *subst_method_tp(zan_irgen_t *g, zan_type_t *t, zan_ast_list_t *tps,
                            zan_type_t **bind) {
  if (!t || !type_mentions_tp(t))
    return t;
  if (t->kind == TYPE_TYPE_PARAM) {
    if (t->element_type && t->element_type->kind == TYPE_TYPE_PARAM) {
      zan_type_t *base = subst_method_tp(g, t->element_type, tps, bind);
      if (base && base != t->element_type) {
        const char *dot = (const char *)memchr(t->name.str, '.', (size_t)t->name.len);
        if (dot) {
          zan_istr_t rhs = {
              dot + 1, (uint32_t)(t->name.len - (uint32_t)(dot + 1 - t->name.str))};
          zan_type_t *proj = zan_binder_lookup_assoc_type(g->binder, base, rhs);
          if (proj)
            return proj;
        }
      }
      return t;
    }
    for (int i = 0; i < tps->count; i++) {
      zan_istr_t tn = tps->items[i]->ident.name;
      if (bind[i] && tn.len == t->name.len &&
          memcmp(tn.str, t->name.str, (size_t)t->name.len) == 0)
        return bind[i];
    }
    return t;
  }
  zan_type_t *nt = (zan_type_t *)zan_arena_alloc(g->arena, sizeof(zan_type_t));
  *nt = *t;
  if (t->kind == TYPE_ARRAY || t->kind == TYPE_NULLABLE) {
    nt->element_type = subst_method_tp(g, t->element_type, tps, bind);
    return nt;
  }
  if (t->kind == TYPE_DELEGATE) {
    nt->delegate_ret_type = subst_method_tp(g, t->delegate_ret_type, tps, bind);
    if (t->delegate_param_count > 0) {
      nt->delegate_param_types = (zan_type_t **)zan_arena_alloc(
          g->arena, sizeof(zan_type_t *) * (size_t)t->delegate_param_count);
      for (int i = 0; i < t->delegate_param_count; i++)
        nt->delegate_param_types[i] =
            subst_method_tp(g, t->delegate_param_types[i], tps, bind);
    }
  }
  if (t->type_arg_count > 0) {
    nt->type_args = (zan_type_t **)zan_arena_alloc(
        g->arena, sizeof(zan_type_t *) * (size_t)t->type_arg_count);
    for (int i = 0; i < t->type_arg_count; i++)
      nt->type_args[i] = subst_method_tp(g, t->type_args[i], tps, bind);
  }
  return nt;
}

/* 接收者表达式是否占第 0 个实参：只有**扩展方法**（static + 首参 `this`）。
 * 早先按「static 且有接收者表达式」判：`Meta.BuildFor<T>()` 写在有同名字段
 * `Meta` 的类里（C# 的 Color Color 情形），接收者被当成实参 0，形参数对不上，
 * 特化被拒、退回擦除版——T 丢失，ORM 元数据为空（SELECT  FROM）。 */
bool method_recv_is_arg0(zan_symbol_t *msym, zan_ast_node_t *recv_expr) {
    if (!recv_expr || !msym || !msym->decl || msym->decl->kind != AST_METHOD_DECL)
        return false;
    if (!(msym->decl->method_decl.modifiers & MOD_STATIC)) return false;
    zan_ast_list_t *ps = &msym->decl->method_decl.params;
    return ps->count > 0 && ps->items[0]->param.is_this;
}

/* 泛型方法调用点推导类型实参绑定 */
void infer_method_tp_bindings(zan_irgen_t *g, zan_symbol_t *msym,
                              zan_ast_node_t *call, zan_ast_node_t *recv_expr,
                              local_scope_t *locals, zan_type_t **bind) {
  zan_ast_list_t *tps = &msym->decl->method_decl.type_params;
  for (int i = 0; i < tps->count && i < call->call.type_args.count; i++)
    bind[i] = resolve_type_ctx(g, call->call.type_args.items[i]);

  /* collect_inst_expr 的实例收集路径没有词法作用域（locals=NULL）：
   * 显式类型实参的绑定已在上面完成，其余两遍推导都要把实参表达式
   * 交给 infer_expr_type/local_find——local_find 对 NULL scope 直接
   * 解引用，`ParseScoped<T>(json, lambda)` 编译期段错误
   * （json_scoped_scratch/reflect_* 一线）。没有 locals 就到此为止。 */
  if (!locals)
    return;
  zan_ast_list_t *params = &msym->decl->method_decl.params;
  /* 形参与实参的映射口径必须和发射端一致（try_method_spec /
   * emit_method_spec_call）： 只有「静态方法经实例表达式调用」时接收者才占第 0
   * 个实参；实例方法的接收者是 this，不是声明形参之一。早期这里写成 recv_expr ?
   * 1 : 0，导致实例泛型方法 拿接收者去合一形参类型，真正的实参没参与绑定 → bind
   * 为空 → 退化成擦除版 → 形参里的 `is T` 被折成常量 false。 */
  int arg_base = method_recv_is_arg0(msym, recv_expr) ? 1 : 0;
  for (int j = 0; j < params->count; j++) {
    zan_ast_node_t *aexpr = NULL;
    if (arg_base == 1 && j == 0)
      aexpr = recv_expr;
    else if (j - arg_base < call->call.args.count)
      aexpr = call->call.args.items[j - arg_base];
    if (!aexpr || aexpr->kind == AST_LAMBDA)
      continue;
    zan_type_t *dp = method_param_type(g, msym, j);
    if (!dp || !type_mentions_tp(dp))
      continue;
    zan_type_t *at = infer_expr_type(g, aexpr, locals);
    zan_compile_trace(
        "  tp param %d: dp_kind=%d dp_args=%d at_kind=%d at_args=%d", j,
        (int)dp->kind, dp->type_arg_count, at ? (int)at->kind : -1,
        at ? at->type_arg_count : -1);
    /* 具体化变体里，泛型类的类型实参已定：把实参类型里的类类型参数
     * 换成实参，否则「类类型参数 → 方法类型参数」的绑定推不出来，
     * 泛型方法会退化成擦除版（返回值是默认值，判定全错）。 */
    if (at && g->cur_inst)
      at = subst_type_param_deep(g, at, g->cur_inst);
    if (at && !type_mentions_tp(at))
      unify_method_tp(dp, at, tps, bind);
  }

  /* 第二遍推导：根据委托形参签名推导 Lambda 参数与返回类型 */
  for (int j = 0; j < params->count; j++) {
    int ai = j - arg_base;
    if (ai < 0 || ai >= call->call.args.count)
      continue;
    zan_ast_node_t *a = call->call.args.items[ai];
    if (!a || a->kind != AST_LAMBDA)
      continue;
    zan_type_t *dp = method_param_type(g, msym, j);
    if (!dp || dp->kind != TYPE_DELEGATE || !type_mentions_tp(dp))
      continue;
    if (a->lambda.params.count != dp->delegate_param_count)
      continue;
    zan_type_t *sdp = subst_method_tp(g, dp, tps, bind);
    int mark = locals->count;
    unsigned mark_gen = g_local_gen;
    bool params_known = true;
    for (int k = 0; k < a->lambda.params.count; k++) {
      zan_ast_node_t *lp = a->lambda.params.items[k];
      zan_type_t *lpt = lp->param.type
                            ? zan_binder_resolve_type(g->binder, lp->param.type)
                            : sdp->delegate_param_types[k];
      /* 外层泛型类的类型实参在这里已经定下来了：委托的形参类型
       * 可能正是类的类型参数（Func<T,V>），不替换的话它永远算
       * 「未定」，lambda 的返回类型就推不出来，方法类型参数绑不上。 */
      if (lpt && g->cur_inst)
        lpt = subst_type_param_deep(g, lpt, g->cur_inst);
      if (lpt && !type_mentions_tp(lpt)) {
        if (lp->param.type)
          unify_method_tp(dp->delegate_param_types[k], lpt, tps, bind);
        local_add(locals, lp->param.name, NULL, lpt);
      } else {
        params_known = false;
      }
    }
    if (params_known && type_mentions_tp(dp->delegate_ret_type) &&
        a->lambda.body && a->lambda.body->kind != AST_BLOCK) {
      zan_type_t *bt = infer_expr_type(g, a->lambda.body, locals);
      if (!bt || type_mentions_tp(bt)) {
        switch (expr_family(g, a->lambda.body, locals)) {
        case FAM_BOOL:
          bt = g->binder->type_bool;
          break;
        case FAM_INT:
          bt = g->binder->type_int;
          break;
        case FAM_FLOAT:
          bt = g->binder->type_double;
          break;
        case FAM_STRING:
          bt = g->binder->type_string;
          break;
        default:
          bt = NULL;
          break;
        }
      }
      if (bt && !type_mentions_tp(bt))
        unify_method_tp(dp->delegate_ret_type, bt, tps, bind);
    }
    locals->count = mark;
    g_local_gen = mark_gen;
  }
}

/* 泛型形参类型实参代换 */
zan_type_t *method_param_type_at(zan_irgen_t *g, zan_symbol_t *msym, int idx,
                                 zan_ast_node_t *call,
                                 zan_ast_node_t *recv_expr,
                                 local_scope_t *locals) {
  zan_type_t *pt = method_param_type(g, msym, idx);
  if (!pt)
    return pt;
  /* 外层泛型类类型形参代换 */
  if (pt->kind == TYPE_DELEGATE) {
    zan_type_t *recv =
        g->cur_recv_type
            ? g->cur_recv_type
            : (recv_expr ? infer_expr_type(g, recv_expr, locals) : g->cur_inst);
    if (recv && recv->type_arg_count > 0)
      pt = subst_delegate_sig(g, pt, recv);
  }
  if (!msym->decl || msym->decl->kind != AST_METHOD_DECL)
    return pt;
  zan_ast_list_t *tps = &msym->decl->method_decl.type_params;
  if (tps->count == 0 || tps->count > 8)
    return pt;
  if (!type_mentions_tp(pt))
    return pt;
  if (!call || call->kind != AST_CALL)
    return pt;

  zan_type_t *bind[8] = {NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL};
  infer_method_tp_bindings(g, msym, call, recv_expr, locals, bind);
  return subst_method_tp(g, pt, tps, bind);
}

/* Infer closed type arguments for an uninstantiated generic class/struct
 * receiver in a static call such as `Box.Create(8)`. Returns NULL when any
 * class type parameter cannot be concretely unified from the call arguments. */
zan_type_t *infer_generic_static_recv_inst(zan_irgen_t *g,
                                           zan_symbol_t *type_sym,
                                           zan_symbol_t *method_sym,
                                           zan_ast_node_t *call,
                                           local_scope_t *locals) {
  if (!g || !type_sym || !method_sym || !call || call->kind != AST_CALL)
    return NULL;
  if (!is_user_generic_sym(type_sym) || !type_sym->type || !type_sym->decl ||
      (type_sym->decl->kind != AST_CLASS_DECL &&
       type_sym->decl->kind != AST_STRUCT_DECL))
    return NULL;
  if (!(method_sym->modifiers & MOD_STATIC) || !method_sym->decl ||
      method_sym->decl->kind != AST_METHOD_DECL)
    return NULL;
  zan_ast_list_t *tps = &type_sym->decl->type_decl.type_params;
  if (tps->count <= 0 || tps->count > 8)
    return NULL;

  local_scope_t empty_locals = {0};
  local_scope_t *eff_locals = locals ? locals : &empty_locals;
  zan_type_t *bind[8] = {NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL};
  zan_ast_list_t *params = &method_sym->decl->method_decl.params;
  for (int j = 0; j < params->count && j < call->call.args.count; j++) {
    zan_ast_node_t *aexpr = call->call.args.items[j];
    if (aexpr && aexpr->kind == AST_NAMED_ARG)
      aexpr = aexpr->named_arg.expr;
    if (!aexpr || aexpr->kind == AST_LAMBDA)
      continue;
    zan_type_t *dp = method_param_type(g, method_sym, j);
    if (!dp || !type_mentions_tp(dp))
      continue;
    zan_type_t *at = infer_expr_type(g, aexpr, eff_locals);
    if (at && g->cur_inst)
      at = subst_type_param_deep(g, at, g->cur_inst);
    else if (at && g->collect_inst_ctx)
      at = subst_type_param_deep(g, at, g->collect_inst_ctx);
    if (at && !type_mentions_tp(at))
      unify_method_tp(dp, at, tps, bind);
  }
  for (int i = 0; i < tps->count; i++) {
    if (!bind[i] || !type_is_concrete(bind[i]))
      return NULL;
  }

  zan_type_t *inst =
      (zan_type_t *)zan_arena_alloc(g->arena, sizeof(zan_type_t));
  *inst = *type_sym->type;
  inst->type_args = (zan_type_t **)zan_arena_alloc(
      g->arena, sizeof(zan_type_t *) * (size_t)tps->count);
  inst->type_arg_count = tps->count;
  memcpy(inst->type_args, bind, sizeof(zan_type_t *) * (size_t)tps->count);
  if (type_sym->type->interface_count > 0 && type_sym->type->interfaces &&
      g->binder) {
    inst->interfaces = (zan_type_t **)zan_arena_alloc(
        g->arena,
        sizeof(zan_type_t *) * (size_t)type_sym->type->interface_count);
    inst->interface_count = type_sym->type->interface_count;
    for (int i = 0; i < type_sym->type->interface_count; i++)
      inst->interfaces[i] = zan_binder_subst_named(
          g->binder, type_sym->type->interfaces[i], tps, inst->type_args);
  }
  return inst;
}

/* 判断方法返回类型是否为该方法自身声明的泛型类型形参 */
bool method_ret_is_bare_tp(zan_symbol_t *msym) {
  if (!msym || !msym->decl || msym->decl->kind != AST_METHOD_DECL)
    return false;
  zan_ast_list_t *tps = &msym->decl->method_decl.type_params;
  if (tps->count == 0)
    return false;
  zan_ast_node_t *ret_ref = msym->decl->method_decl.return_type;
  if (!ret_ref || ret_ref->kind != AST_TYPE_REF)
    return false;
  if (ret_ref->type_ref.type_args.count > 0 || ret_ref->type_ref.is_array)
    return false;
  zan_istr_t rn = ret_ref->type_ref.name;
  for (int i = 0; i < tps->count; i++) {
    zan_istr_t tn = tps->items[i]->ident.name;
    if (tn.len == rn.len && memcmp(tn.str, rn.str, (size_t)rn.len) == 0)
      return true;
  }
  return false;
}
zan_type_t *method_ret_type_at(zan_irgen_t *g, zan_symbol_t *msym,
                               zan_ast_node_t *call, zan_ast_node_t *recv_expr,
                               local_scope_t *locals) {
  zan_type_t *rt = msym ? msym->type : NULL;
  if (!rt || !msym->decl || msym->decl->kind != AST_METHOD_DECL)
    return rt;
  zan_ast_list_t *tps = &msym->decl->method_decl.type_params;
  if (tps->count == 0 || tps->count > 8)
    return rt;
  if (!type_mentions_tp(rt))
    return rt;
  if (!call || call->kind != AST_CALL)
    return rt;
  zan_type_t *bind[8] = {NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL};
  infer_method_tp_bindings(g, msym, call, recv_expr, locals, bind);
  return subst_method_tp(g, rt, tps, bind);
}

/* Target-typed method groups never re-enter the first-same-name value
 * emitter. The shared resolver selects using this emission's concrete types. */
LLVMValueRef emit_method_group_conversion(zan_irgen_t *g, zan_ast_node_t *expr,
                                          zan_type_t *target,
                                          local_scope_t *locals) {
  zan_type_t *owner = NULL;
  zan_symbol_t *method =
      resolve_method_group_conversion(g, expr, target, locals, &owner);
  if (!method) {
    char target_name[256];
    zan_type_display(target, target_name, sizeof(target_name));
    zan_diag_emit_code(
        g->diag, DIAG_ERROR, expr->loc, 3047,
        "method group cannot be converted to delegate type '%s': "
        "signature is not compatible or the conversion is ambiguous",
        target_name);
    return LLVMConstNull(map_type(g, target));
  }
  if (owner) {
    if (g->cur_mtps)
      owner = subst_method_tp(g, owner, g->cur_mtps, g->cur_mbind);
    if (g->cur_inst)
      owner = subst_type_param_deep(g, owner, g->cur_inst);
  }
  if (method->modifiers & MOD_STATIC) {
    if (target_is_wasm32(g))
      return emit_method_group_closure_typed(g, method, NULL, owner, expr->loc);
    int fi = irgen_find_function(g, method);
    if (fi >= 0) {
      LLVMTypeRef fn_type = g->functions[fi].fn_type;
      LLVMValueRef fn = route_generic_method(g, owner, method,
                                             g->functions[fi].fn, fn_type,
                                             &fn_type);
      LLVMValueRef gctx_arg = route_generic_method_gctx(g, owner, method);
      if (gctx_arg) {
        if (LLVMIsAConstant(gctx_arg)) {
          zan_type_t *thk_owner = owner;
          if (method->parent && thk_owner && thk_owner->sym != method->parent &&
              is_user_generic_sym(method->parent)) {
            zan_type_t *vo = vtable_owner_inst(g, thk_owner, method->parent);
            if (vo) thk_owner = vo;
          }
          return build_gctx_vtable_thunk(g, fn, fn_type, thk_owner, NULL, 0,
                                         &fn_type);
        }
        return emit_method_group_closure_typed(g, method, NULL, owner,
                                               expr->loc);
      }
      return fn;
    }
  } else {
    LLVMValueRef receiver = NULL;
    zan_type_t *receiver_type = NULL;
    zan_ast_node_t *receiver_expr = NULL;
    if (expr->kind == AST_IDENTIFIER) {
      if (g->current_this)
        receiver =
            LLVMBuildLoad2(g->builder, LLVMGetAllocatedType(g->current_this),
                           g->current_this, "this");
    } else {
      receiver_expr = expr->member.object;
      receiver_type = infer_expr_type(g, receiver_expr, locals);
      receiver = emit_guarded_member_object(g, expr, locals);
    }
    LLVMValueRef closure = receiver ? emit_method_group_closure_typed(
                                          g, method, receiver, owner, expr->loc)
                                    : NULL;
    if (closure) {
      if (receiver_expr && receiver_is_owned_temp(g, receiver_expr, locals,
                                                  receiver_type, receiver))
        emit_rc_release_for_type(g, receiver_type, receiver);
      return closure;
    }
  }
  zan_diag_emit_code(g->diag, DIAG_ERROR, expr->loc, 3047,
                     "cannot emit selected method group '%.*s'",
                     (int)method->name.len, method->name.str);
  return LLVMConstNull(map_type(g, target));
}

/* Legacy callers only validate; selection is shared with typed emission. */
void check_delegate_async_match(zan_irgen_t *g, zan_ast_node_t *e,
                                zan_type_t *dt, local_scope_t *locals) {
  if (!e || !dt || dt->kind != TYPE_DELEGATE)
    return;
  zan_type_t *target = zan_binder_method_group_target(e);
  if (target && !resolve_method_group_conversion(g, e, dt, locals, NULL)) {
    char target_name[256];
    zan_type_display(dt, target_name, sizeof(target_name));
    zan_diag_emit_code(
        g->diag, DIAG_ERROR, e->loc, 3047,
        "method group cannot be converted to delegate type '%s': "
        "signature is not compatible or the conversion is ambiguous",
        target_name);
  }
}

static zan_ast_node_t *ast_type_from_zan_type(zan_irgen_t *g, zan_type_t *type,
                                              zan_loc_t loc) {
  if (!g || !type)
    return NULL;
  zan_ast_node_t *ref = zan_ast_new(g->arena, AST_TYPE_REF, loc);
  ref->type_ref.name = type->name;
  zan_ast_list_init(&ref->type_ref.type_args);
  ref->type_ref.is_nullable = false;
  ref->type_ref.is_array = false;
  for (int i = 0; i < type->type_arg_count; i++) {
    zan_ast_node_t *arg = ast_type_from_zan_type(g, type->type_args[i], loc);
    if (!arg)
      return NULL;
    zan_ast_list_push(&ref->type_ref.type_args, arg, g->arena);
  }
  return ref;
}

/* 原地改写构造实参以复用类构造管线 */
static bool wrap_implicit_ctor_arg(zan_irgen_t *g, zan_ast_node_t *arg,
                                   zan_type_t *ptype) {
  if (!g || !arg || !ptype)
    return false;
  zan_ast_node_t *type_ref = ast_type_from_zan_type(g, ptype, arg->loc);
  if (!type_ref)
    return false;
  zan_ast_node_t *original =
      (zan_ast_node_t *)zan_arena_alloc(g->arena, sizeof(zan_ast_node_t));
  if (!original)
    return false;
  *original = *arg;
  zan_ast_node_t replacement;
  memset(&replacement, 0, sizeof(replacement));
  replacement.kind = AST_NEW_EXPR;
  replacement.loc = arg->loc;
  replacement.new_expr.type = type_ref;
  replacement.new_expr.is_array = false;
  replacement.new_expr.array_init = false;
  zan_ast_list_init(&replacement.new_expr.args);
  zan_ast_list_push(&replacement.new_expr.args, original, g->arena);
  *arg = replacement;
  infer_cache_invalidate();
  return true;
}
LLVMValueRef emit_arg_typed(zan_irgen_t *g, zan_ast_node_t *arg,
                            zan_type_t *ptype, local_scope_t *locals) {
  zan_type_t *atype = infer_expr_type(g, arg, locals);
  if (type_is_binding(ptype) && !type_is_binding(atype)) {
    if (arg && arg->kind == AST_NULL_LITERAL)
      return LLVMConstNull(map_type(g, ptype));
    LLVMValueRef binding = emit_binding_value(g, ptype, arg, locals);
    note_emitted_arg_owner(g, arg, binding, ptype, locals);
    return binding;
  }
  check_implicit_narrowing(g, ptype, atype, arg, "argument");
  check_value_type_mismatch(g, ptype, atype, arg, "argument");
  check_generic_invariance(g, ptype, atype, arg, "argument");
  if (ptype && atype && ptype->kind == TYPE_CLASS &&
      is_implicit_ctor_source(atype)) {
    if (implicit_ctor_for_arg(g, ptype, atype, arg, locals)) {
      wrap_implicit_ctor_arg(g, arg, ptype);
      return emit_expr(g, arg, locals);
    }
    zan_diag_emit_code(
        g->diag, DIAG_ERROR, arg->loc, 3048,
        "cannot convert '%s' to '%s' in argument: no matching constructor",
        atype->name.str ? atype->name.str : "?",
        ptype->name.str ? ptype->name.str : "?");
    return LLVMConstNull(map_type(g, ptype));
  }
  if (arg && ptype && ptype->kind == TYPE_DELEGATE) {
    if (arg->kind == AST_LAMBDA)
      return emit_lambda_typed(g, arg, ptype, locals);
    if (arg->kind == AST_CONDITIONAL)
      return emit_expr_conditional_typed(g, arg, ptype, locals);
    if (zan_binder_method_group_target(arg) ||
        resolve_method_group_conversion(g, arg, ptype, locals, NULL))
      return emit_method_group_conversion(g, arg, ptype, locals);
  }
  LLVMValueRef v = emit_expr(g, arg, locals);
  if (arg && arg->kind != AST_REF_ARG)
    emit_move_clear_drop_flag(g, arg, locals);
  if (v && ptype && atype)
    v = emit_user_conversion(g, atype, ptype, "op_implicit", v, arg, locals);
  /* A556-1 隐式装箱：值形状实参流向 object/接口形参 */
  v = emit_implicit_box(g, ptype, v, arg, locals);
  if (v && ptype && (ptype->kind == TYPE_DOUBLE || ptype->kind == TYPE_FLOAT) &&
      LLVMGetTypeKind(LLVMTypeOf(v)) == LLVMIntegerTypeKind &&
      LLVMGetIntTypeWidth(LLVMTypeOf(v)) > 1)
    v = coerce_int_to(g, v, map_type(g, ptype));
  if (v && ptype && ptype->kind == TYPE_NULLABLE)
    v = coerce_int_to(g, v, map_type(g, ptype));
  return v;
}

bool decl_param_is_in(zan_ast_node_t *mdecl, int param_idx) {
  if (!mdecl)
    return false;
  if (mdecl->kind != AST_METHOD_DECL && mdecl->kind != AST_CONSTRUCTOR_DECL)
    return false;
  zan_ast_list_t *ps = &mdecl->method_decl.params;
  if (param_idx < 0 || param_idx >= ps->count)
    return false;
  zan_ast_node_t *p = ps->items[param_idx];
  return p && p->kind == AST_PARAM && p->param.by_ref == 3;
}

static LLVMValueRef emit_in_lvalue_ptr(zan_irgen_t *g, zan_ast_node_t *tgt,
                                       zan_type_t *ptype,
                                       local_scope_t *locals) {
  if (!tgt || !ptype)
    return NULL;
  zan_type_t *it = infer_expr_type(g, tgt, locals);
  if (!it)
    return NULL;
  LLVMTypeRef want_ty = map_type(g, ptype);
  if (map_type(g, it) != want_ty)
    return NULL;
  if (ptype->kind == TYPE_STRUCT && it->kind == TYPE_STRUCT &&
      ptype->sym != it->sym)
    return NULL;
  if (tgt->kind == AST_IDENTIFIER) {
    local_var_t *l = local_find(locals, tgt->ident.name);
    if (l)
      return l->alloca;
    if (g->current_type_sym) {
      zan_symbol_t *fs = get_field_sym(g->current_type_sym, tgt->ident.name);
      LLVMValueRef gv =
          fs ? get_static_field_global(g, g->current_type_sym, fs, NULL) : NULL;
      if (gv)
        return gv;
      int fi = get_field_index(g->current_type_sym, tgt->ident.name);
      LLVMTypeRef st = get_struct_llvm_type(g, g->current_type_sym);
      if (fi >= 0 && st && g->current_this) {
        LLVMValueRef this_ptr = LLVMBuildLoad2(
            g->builder, LLVMPointerType(st, 0), g->current_this, "this");
        return emit_field_ptr(g, g->current_type_sym, st, this_ptr, fi,
                              "in.this");
      }
    }
    return NULL;
  }
  if (tgt->kind == AST_THIS_EXPR || tgt->kind == AST_MEMBER_ACCESS ||
      tgt->kind == AST_INDEX ||
      (tgt->kind == AST_CALL && call_returns_ref(g, tgt, locals))) {
    return emit_ref_lvalue_ptr(g, tgt, locals);
  }
  return NULL;
}

LLVMValueRef emit_arg_for_param(zan_irgen_t *g, zan_ast_node_t *mdecl,
                                int param_idx, zan_ast_node_t *arg,
                                zan_type_t *ptype, local_scope_t *locals,
                                LLVMValueRef *out_in_tmp,
                                zan_type_t **out_in_tmp_ty) {
  if (out_in_tmp)
    *out_in_tmp = NULL;
  if (out_in_tmp_ty)
    *out_in_tmp_ty = NULL;
  if (!decl_param_is_in(mdecl, param_idx))
    return emit_arg_typed(g, arg, ptype, locals);
  zan_ast_node_t *inner = arg;
  if (inner && inner->kind == AST_REF_ARG && inner->ref_arg.is_out == 2)
    inner = inner->ref_arg.expr;
  LLVMTypeRef want_ty = ptype ? map_type(g, ptype) : NULL;
  LLVMValueRef lval =
      (ptype && want_ty) ? emit_in_lvalue_ptr(g, inner, ptype, locals) : NULL;
  if (lval) {
    LLVMTypeRef want_ptr = LLVMPointerType(want_ty, 0);
    if (LLVMTypeOf(lval) != want_ptr &&
        LLVMGetTypeKind(LLVMTypeOf(lval)) == LLVMPointerTypeKind)
      lval = LLVMBuildBitCast(g->builder, lval, want_ptr, "in.bc");
    return lval;
  }
  if (!ptype)
    ptype = infer_expr_type(g, inner, locals);
  LLVMValueRef val = emit_arg_typed(g, inner, ptype, locals);
  LLVMTypeRef tmp_ty = want_ty ? want_ty : LLVMTypeOf(val);
  LLVMValueRef tmp = emit_entry_alloca(g, tmp_ty, "in.tmp");
  zan_store_fit(g, val, tmp);
  if (ptype && ptype->kind == TYPE_STRUCT && g->lpad_depth > 0 &&
      (struct_needs_raii_drop(g, ptype, 0) ||
       (type_contains_collection_rc(g, ptype, 0) &&
        expr_yields_owned_rc_value(g, inner, locals)))) {
    LLVMTypeRef i1 = LLVMInt1TypeInContext(g->ctx);
    zan_builder_point_t pt = zan_builder_save(g);
    LLVMValueRef fn = pt.bb ? LLVMGetBasicBlockParent(pt.bb) : g->current_fn;
    LLVMBasicBlockRef entry = LLVMGetEntryBasicBlock(fn);
    LLVMValueRef term = LLVMGetBasicBlockTerminator(entry);
    if (term)
      LLVMPositionBuilderBefore(g->builder, term);
    else
      LLVMPositionBuilderAtEnd(g->builder, entry);
    LLVMValueRef flag = LLVMBuildAlloca(g->builder, i1, "in.drop");
    LLVMBuildStore(g->builder, LLVMConstInt(i1, 0, 0), flag);
    zan_builder_restore(g, pt);
    LLVMBuildStore(g->builder, LLVMConstInt(i1, 1, 0), flag);
    local_var_t tv;
    memset(&tv, 0, sizeof(tv));
    tv.alloca = tmp;
    tv.type = ptype;
    tv.drop_flag = flag;
    lpad_register_local(g, &tv);
  }
  if (out_in_tmp)
    *out_in_tmp = tmp;
  if (out_in_tmp_ty)
    *out_in_tmp_ty = ptype;
  return tmp;
}

void emit_release_call_arg_slot(zan_irgen_t *g, zan_ast_node_t *mdecl,
                                int param_idx, zan_ast_node_t *arg,
                                LLVMValueRef val, LLVMValueRef in_tmp,
                                zan_type_t *in_tmp_ty, local_scope_t *locals) {
  if (in_tmp) {
    zan_ast_node_t *inner = arg;
    if (inner && inner->kind == AST_REF_ARG && inner->ref_arg.is_out == 2)
      inner = inner->ref_arg.expr;
    LLVMValueRef drop_flag = lpad_find_drop_flag(g, in_tmp);
    if (drop_flag && in_tmp_ty) {
      local_var_t tv;
      memset(&tv, 0, sizeof(tv));
      tv.alloca = in_tmp;
      tv.type = in_tmp_ty;
      tv.drop_flag = drop_flag;
      emit_raii_drop_local(g, &tv);
    } else if (in_tmp_ty && struct_needs_raii_drop(g, in_tmp_ty, 0)) {
      emit_raii_drop_value_at(g, in_tmp_ty, in_tmp, false);
    } else if (in_tmp_ty) {
      LLVMValueRef lv =
          LLVMBuildLoad2(g->builder, map_type(g, in_tmp_ty), in_tmp, "in.rel");
      emit_release_owned_call_temp(g, inner, lv, locals);
    }
    return;
  }
  if (decl_param_is_in(mdecl, param_idx))
    return;
  emit_release_owned_call_temp(g, arg, val, locals);
}

/* ref / out 实参处理：传递局部变量或存储槽的内存地址 */
LLVMValueRef emit_ref_lvalue_ptr(zan_irgen_t *g, zan_ast_node_t *tgt,
                                 local_scope_t *locals) {
  if (!tgt)
    return NULL;
  if (tgt->kind == AST_THIS_EXPR) {
    if (g->current_this && g->current_type_sym) {
      LLVMTypeRef st = get_struct_llvm_type(g, g->current_type_sym);
      if (st) {
        return LLVMBuildLoad2(g->builder, LLVMPointerType(st, 0),
                              g->current_this, "ref.this");
      }
    }
    return NULL;
  }
  if (tgt->kind == AST_IDENTIFIER) {
    local_var_t *local = local_find(locals, tgt->ident.name);
    if (local)
      return local->alloca;
    if (g->current_type_sym) {
      zan_symbol_t *field = get_field_sym(g->current_type_sym, tgt->ident.name);
      LLVMValueRef global =
          field ? get_static_field_global(g, g->current_type_sym, field, NULL)
                : NULL;
      if (global)
        return global;
      int fi = get_field_index(g->current_type_sym, tgt->ident.name);
      LLVMTypeRef st = get_struct_llvm_type(g, g->current_type_sym);
      if (fi >= 0 && st && g->current_this) {
        LLVMValueRef self = LLVMBuildLoad2(g->builder, LLVMPointerType(st, 0),
                                           g->current_this, "ref.this");
        return emit_field_ptr(g, g->current_type_sym, st, self, fi, "ref.fld");
      }
    }
    return NULL;
  }

  if (tgt->kind == AST_MEMBER_ACCESS && !tgt->member.null_cond) {
    zan_ast_node_t *obj_expr = tgt->member.object;
    if (obj_expr->kind == AST_IDENTIFIER &&
        !local_find(locals, obj_expr->ident.name)) {
      zan_symbol_t *cs = zan_binder_lookup(g->binder, obj_expr->ident.name);
      if (cs && (cs->kind == SYM_CLASS || cs->kind == SYM_STRUCT)) {
        zan_symbol_t *fs = get_field_sym(cs, tgt->member.name);
        LLVMValueRef gv = fs ? get_static_field_global(
                                   g, cs, fs, static_access_inst(g, obj_expr))
                             : NULL;
        if (gv)
          return gv;
      }
    }
    zan_symbol_t *cls = expr_class_sym(g, obj_expr, locals);
    if (cls) {
      int fi = get_field_index(cls, tgt->member.name);
      LLVMTypeRef st = get_struct_llvm_type(g, cls);
      if (fi >= 0 && st) {
        LLVMValueRef obj_val = cls->kind == SYM_STRUCT
                                   ? emit_ref_lvalue_ptr(g, obj_expr, locals)
                                   : emit_guarded_member_object(g, tgt, locals);
        if (obj_val &&
            LLVMGetTypeKind(LLVMTypeOf(obj_val)) == LLVMPointerTypeKind) {
          if (LLVMTypeOf(obj_val) != LLVMPointerType(st, 0))
            obj_val = LLVMBuildBitCast(g->builder, obj_val,
                                       LLVMPointerType(st, 0), "ref.obj");
          return emit_field_ptr(g, cls, st, obj_val, fi, "ref.fld");
        }
      }
    }
    return NULL;
  }

  /* 集合/数组/Span 元素取地址传参 */
  if (tgt->kind == AST_INDEX)
    return emit_struct_elem_ptr(g, tgt, locals);

  if (tgt->kind == AST_CALL && call_returns_ref(g, tgt, locals)) {
    zan_ast_node_t *saved_call = g->hold_call_expr;
    g->hold_call_expr = tgt;
    LLVMValueRef ptr = emit_expr_call(g, tgt, locals);
    g->hold_call_expr = saved_call;
    return ptr;
  }

  return NULL;
}

bool call_returns_ref(zan_irgen_t *g, zan_ast_node_t *expr,
                      local_scope_t *locals) {
  if (!expr || expr->kind != AST_CALL || !expr->call.callee)
    return false;
  zan_ast_node_t *callee = expr->call.callee;
  zan_symbol_t *ms = NULL;
  if (callee->kind == AST_IDENTIFIER) {
    if (g->current_type_sym)
      ms = resolve_overload_typed(g, g->current_type_sym, callee->ident.name,
                                  expr, locals);
    if (!ms)
      ms = zan_binder_lookup(g->binder, callee->ident.name);
  } else if (callee->kind == AST_MEMBER_ACCESS && !callee->member.null_cond) {
    if (callee->member.object &&
        callee->member.object->kind == AST_IDENTIFIER &&
        callee->member.object->ident.name.len == 12 &&
        memcmp(callee->member.object->ident.name.str, "NativeMemory", 12) == 0 &&
        !local_find(locals, callee->member.object->ident.name) &&
        ((callee->member.name.len == 5 &&
          memcmp(callee->member.name.str, "AsRef", 5) == 0) ||
         (callee->member.name.len == 2 &&
          memcmp(callee->member.name.str, "At", 2) == 0))) {
      return true;
    }
    zan_symbol_t *cls = expr_class_sym(g, callee->member.object, locals);
    if (!cls && callee->member.object &&
        callee->member.object->kind == AST_IDENTIFIER)
      cls = receiver_type_symbol(g, callee->member.object, locals);
    if (cls)
      ms = resolve_overload_typed(g, cls, callee->member.name, expr, locals);
  }
  return ms && ms->decl && ms->decl->kind == AST_METHOD_DECL &&
         ms->decl->method_decl.is_ref_return;
}
LLVMValueRef emit_ref_arg(zan_irgen_t *g, zan_ast_node_t *arg,
                          local_scope_t *locals) {
  zan_ast_node_t *tgt = arg->ref_arg.expr;
  if (arg->ref_arg.decl_type && tgt && tgt->kind == AST_IDENTIFIER) {
    zan_type_t *dt = resolve_type_ctx(g, arg->ref_arg.decl_type);
    dt = concretize(g, dt);
    LLVMTypeRef lt = map_type(g, dt);
    LLVMValueRef a = emit_entry_alloca(g, lt, "out");
    zan_store_fit(g, LLVMConstNull(lt), a);
    local_add(locals, tgt->ident.name, a, dt);
    locals->vars[locals->count - 1].binding_decl = arg;
    if (dt && is_rc_managed_type(dt) &&
        LLVMGetTypeKind(lt) == LLVMPointerTypeKind) {
      arc_own_local(g, locals);
    } else if (dt && dt->kind == TYPE_STRUCT &&
               LLVMGetTypeKind(lt) == LLVMStructTypeKind) {
      if (struct_needs_raii_drop(g, dt, 0)) {
        emit_arm_drop_flag(g, locals, locals->count - 1, true);
      } else if (type_contains_collection_rc(g, dt, 0)) {
        locals->vars[locals->count - 1].struct_rc = 1;
        lpad_register_local(g, &locals->vars[locals->count - 1]);
      }
    }
    return a;
  }
  if (tgt && tgt->kind == AST_IDENTIFIER) {
    local_var_t *l = local_find(locals, tgt->ident.name);
    if (l)
      return l->alloca;
    if (g->current_type_sym) {
      zan_symbol_t *fs = get_field_sym(g->current_type_sym, tgt->ident.name);
      LLVMValueRef gv =
          fs ? get_static_field_global(g, g->current_type_sym, fs, NULL) : NULL;
      if (gv)
        return gv;
      int fi = get_field_index(g->current_type_sym, tgt->ident.name);
      LLVMTypeRef st = get_struct_llvm_type(g, g->current_type_sym);
      if (fi >= 0 && st && g->current_this) {
        LLVMValueRef this_ptr = LLVMBuildLoad2(
            g->builder, LLVMPointerType(st, 0), g->current_this, "this");
        return emit_field_ptr(g, g->current_type_sym, st, this_ptr, fi,
                              "ref.this");
      }
    }
  }
  /* 位置表达式 (obj.field, arr[i]) 取地址传参 */
  LLVMValueRef place = emit_ref_lvalue_ptr(g, tgt, locals);
  if (place) {
    if (LLVMGetTypeKind(LLVMTypeOf(place)) != LLVMPointerTypeKind)
      return LLVMBuildIntToPtr(
          g->builder, place, LLVMPointerType(LLVMInt8TypeInContext(g->ctx), 0),
          "ref.ip");
    return place;
  }
  zan_diag_emit_code(
      g->diag, DIAG_ERROR, arg->loc, 3049,
      "ref/out argument must be a variable, a field, or an element");
  return emit_expr(g, tgt, locals);
}
