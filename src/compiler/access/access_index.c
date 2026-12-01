/* 临时容器对象访问完成后及时释放引用 */
static LLVMValueRef finish_index_of_temp(zan_irgen_t *g, zan_ast_node_t *expr,
                                         local_scope_t *locals,
                                         zan_type_t *container_type,
                                         zan_type_t *elem_type,
                                         LLVMValueRef container,
                                         LLVMValueRef elem) {
  if (!container || !container_type ||
      !expr_yields_owned_rc_value(g, expr->index.object, locals) ||
      expr_is_local_ident(expr->index.object, locals) ||
      !is_rc_managed_type(container_type))
    return elem;
  if (elem_type && is_rc_managed_type(elem_type) &&
      LLVMGetTypeKind(LLVMTypeOf(elem)) == LLVMPointerTypeKind)
    emit_rc_retain_for_type(g, elem_type, elem);
  emit_rc_release_for_type(g, container_type, container);
  return elem;
}
/* 索引求值/越界/缺键抛异常前保护临时容器 */
static int emit_index_container_eh_push(zan_irgen_t *g, zan_ast_node_t *expr,
                                        local_scope_t *locals,
                                        zan_type_t *container_type,
                                        LLVMValueRef container) {
  if (!container || !container_type ||
      !expr_yields_owned_rc_value(g, expr->index.object, locals) ||
      expr_is_local_ident(expr->index.object, locals) ||
      !is_rc_managed_type(container_type) ||
      LLVMGetTypeKind(LLVMTypeOf(container)) != LLVMPointerTypeKind)
    return 0;
  emit_eh_tmp_push_slot(g, container, eh_slot_kind_of(container_type));
  return 1;
}
LLVMValueRef emit_expr_index(zan_irgen_t *g, zan_ast_node_t *expr,
                             local_scope_t *locals) {
  /* 实例索引器 obj[i] 降解为 op_index 方法调用 */
  {
    zan_type_t *oit = infer_expr_type(g, expr->index.object, locals);
    if (oit && (oit->kind == TYPE_CLASS || oit->kind == TYPE_STRUCT) &&
        oit->sym) {
      zan_istr_t op_istr = {(char *)"op_index", 8};
      zan_ast_node_t *op_call = zan_ast_new(g->arena, AST_CALL, expr->loc);
      op_call->call.callee = NULL;
      zan_ast_list_init(&op_call->call.args);
      zan_ast_list_init(&op_call->call.type_args);
      zan_ast_list_push(&op_call->call.args, expr->index.index, g->arena);
      zan_symbol_t *op_sym =
          resolve_op_overload(g, oit->sym, op_istr, op_call, locals);
      if (op_sym) {
        for (int fi = irgen_find_function(g, op_sym); fi >= 0; fi = -1) {
          if (g->functions[fi].sym == op_sym) {
            LLVMValueRef recv_val = emit_expr(g, expr->index.object, locals);
            LLVMValueRef *call_args =
                (LLVMValueRef *)calloc(2, sizeof(LLVMValueRef));
            call_args[0] = recv_val;
            if (LLVMGetTypeKind(LLVMTypeOf(recv_val)) == LLVMStructTypeKind) {
              LLVMValueRef rslot =
                  emit_entry_alloca(g, LLVMTypeOf(recv_val), "opx.recv");
              LLVMBuildStore(g->builder, recv_val, rslot);
              call_args[0] = rslot;
            }
            int recv_eh_pushed = 0;
            if (oit->kind == TYPE_CLASS &&
                !expr_is_local_ident(expr->index.object, locals) &&
                expr_yields_owned_rc_value(g, expr->index.object, locals) &&
                LLVMGetTypeKind(LLVMTypeOf(recv_val)) == LLVMPointerTypeKind) {
              emit_eh_tmp_push(g, recv_val);
              recv_eh_pushed = 1;
            }
            call_args[1] = emit_arg_typed(
                g, expr->index.index,
                method_param_type_at(g, op_sym, op_index_param_offset(op_sym),
                                     NULL, expr->index.object, locals),
                locals);
            int idx_eh_pushed = emit_call_arg_eh_push(
                g, expr->index.index, call_args[1], locals);
            LLVMTypeRef mft = g->functions[fi].fn_type;
            LLVMValueRef mfn = route_generic_method(
                g, oit, op_sym, g->functions[fi].fn, mft, &mft);
            LLVMValueRef gctx_arg = route_generic_method_gctx(g, oit, op_sym);
            const char *cn =
                (LLVMGetTypeKind(LLVMGetReturnType(mft)) == LLVMVoidTypeKind)
                    ? ""
                    : "opx";
            LLVMValueRef result = emit_dispatch_call_gctx(
                g, oit->sym, op_sym, mfn, mft, call_args, 2, gctx_arg, cn);
            result = coerce_generic_result(g, result, op_sym, oit);
            if (idx_eh_pushed)
              emit_eh_tmp_pop(g);
            if (recv_eh_pushed)
              emit_eh_tmp_pop(g);
            emit_release_owned_call_temp(g, expr->index.object, recv_val,
                                         locals);
            emit_release_owned_call_temp(g, expr->index.index, call_args[1],
                                         locals);
            free(call_args);
            return result;
          }
        }
      }
    }
  }
  {
    zan_type_t *sot = infer_expr_type(g, expr->index.object, locals);
    if (is_span_type(sot)) {
      zan_type_t *et = container_elem_type(sot);
      LLVMTypeRef elem_llvm = span_elem_storage_type(g, et);
      LLVMValueRef span_val = emit_expr(g, expr->index.object, locals);
      LLVMValueRef base =
          LLVMBuildExtractValue(g->builder, span_val, 0, "spx.base");
      LLVMValueRef typed = LLVMBuildBitCast(
          g->builder, base, LLVMPointerType(elem_llvm, 0), "spx.p");
      LLVMValueRef idx = emit_expr(g, expr->index.index, locals);
      LLVMValueRef span_len =
          LLVMBuildExtractValue(g->builder, span_val, 1, "spx.len");
      if (LLVMGetTypeKind(LLVMTypeOf(idx)) == LLVMIntegerTypeKind &&
          LLVMGetIntTypeWidth(LLVMTypeOf(idx)) < 64)
        idx = LLVMBuildSExt(g->builder, idx, LLVMInt64TypeInContext(g->ctx),
                            "spx.ix");
      int bce_scope = 0;
      bool bce_ok = irgen_bce_check(g, expr->index.object, expr->index.index,
                                    locals, &bce_scope);
      LLVMValueRef ld = NULL;
      if (!bce_ok && g->runtime_checks && g->current_fn) {
        LLVMValueRef oob =
            emit_index_bounds_check(g, idx, span_len, expr->loc, "span");
        LLVMBasicBlockRef fail_bb = LLVMGetInsertBlock(g->builder);
        LLVMValueRef fn = LLVMGetBasicBlockParent(fail_bb);
        LLVMBasicBlockRef load_bb =
            LLVMAppendBasicBlockInContext(g->ctx, fn, "spx.load");
        LLVMBasicBlockRef done_bb =
            LLVMAppendBasicBlockInContext(g->ctx, fn, "spx.done");
        zan_set_branch_weights(
            g, LLVMBuildCondBr(g->builder, oob, done_bb, load_bb), 1, 2000);
        LLVMPositionBuilderAtEnd(g->builder, load_bb);
        LLVMValueRef ep =
            LLVMBuildInBoundsGEP2(g->builder, elem_llvm, typed, &idx, 1, "spx.ep");
        LLVMValueRef raw = LLVMBuildLoad2(g->builder, elem_llvm, ep, "spx.elem");
        LLVMSetAlignment(raw, zan_span_elem_align(g, elem_llvm));
        int na_scope = bce_scope > 0
                           ? bce_scope
                           : zan_local_noalias_scope(expr->index.object, locals);
        if (na_scope > 0)
          zan_attach_noalias_md(g, raw, na_scope);
        LLVMBuildBr(g->builder, done_bb);
        LLVMPositionBuilderAtEnd(g->builder, done_bb);
        LLVMValueRef phi = LLVMBuildPhi(g->builder, elem_llvm, "spx.value");
        LLVMValueRef vals[] = {LLVMConstNull(elem_llvm), raw};
        LLVMBasicBlockRef bbs[] = {fail_bb, load_bb};
        LLVMAddIncoming(phi, vals, bbs, 2);
        ld = phi;
      } else {
        LLVMValueRef ep =
            LLVMBuildInBoundsGEP2(g->builder, elem_llvm, typed, &idx, 1, "spx.ep");
        ld = LLVMBuildLoad2(g->builder, elem_llvm, ep, "spx.elem");
        LLVMSetAlignment(ld, zan_span_elem_align(g, elem_llvm));
        int na_scope = bce_scope > 0
                           ? bce_scope
                           : zan_local_noalias_scope(expr->index.object, locals);
        if (na_scope > 0)
          zan_attach_noalias_md(g, ld, na_scope);
      }
      return promote_loaded(g, ld, et);
    }
    if (is_inline_array_type(sot)) {
      int64_t arr_n = inline_array_len(sot);
      zan_type_t *et = inline_array_elem(sot);
      LLVMTypeRef elem_llvm = span_elem_storage_type(g, et);
      LLVMTypeRef arr_llvm = LLVMArrayType(elem_llvm, (unsigned)(arr_n > 0 ? arr_n : 1));
      LLVMValueRef ptr = emit_ref_lvalue_ptr(g, expr->index.object, locals);
      if (!ptr) {
        LLVMValueRef val = emit_expr(g, expr->index.object, locals);
        ptr = emit_entry_alloca(g, arr_llvm, "ia.tmp");
        LLVMBuildStore(g->builder, val, ptr);
      }
      LLVMValueRef idx = emit_expr(g, expr->index.index, locals);
      LLVMTypeRef i64t = LLVMInt64TypeInContext(g->ctx);
      if (LLVMGetTypeKind(LLVMTypeOf(idx)) == LLVMIntegerTypeKind &&
          LLVMGetIntTypeWidth(LLVMTypeOf(idx)) < 64)
        idx = LLVMBuildSExt(g->builder, idx, i64t, "ia.ix");
      bool safe = false;
      if (LLVMIsAConstantInt(idx)) {
        long long ci = LLVMConstIntGetSExtValue(idx);
        if (ci >= 0 && ci < arr_n)
          safe = true;
      }
      if (!safe) {
        int bce_scope = 0;
        safe = irgen_bce_check(g, expr->index.object, expr->index.index, locals,
                               &bce_scope);
      }
      if (!safe)
        idx = emit_index_safe_bounds(
            g, idx, LLVMConstInt(i64t, (unsigned long long)arr_n, 0),
            expr->loc, "InlineArray");
      LLVMValueRef typed =
          LLVMBuildBitCast(g->builder, ptr, LLVMPointerType(elem_llvm, 0), "ia.p");
      LLVMValueRef ep =
          LLVMBuildInBoundsGEP2(g->builder, elem_llvm, typed, &idx, 1, "ia.ep");
      LLVMValueRef ld = LLVMBuildLoad2(g->builder, elem_llvm, ep, "ia.elem");
      LLVMSetAlignment(ld, zan_span_elem_align(g, elem_llvm));
      return promote_loaded(g, ld, et);
    }
    if (is_vec_type(sot)) {
      int64_t vn = vec_len(sot);
      zan_type_t *et = vec_elem(sot);
      LLVMValueRef vv = emit_expr(g, expr->index.object, locals);
      LLVMValueRef idx = emit_expr(g, expr->index.index, locals);
      LLVMTypeRef i32t = LLVMInt32TypeInContext(g->ctx);
      if (LLVMGetTypeKind(LLVMTypeOf(idx)) == LLVMIntegerTypeKind &&
          LLVMGetIntTypeWidth(LLVMTypeOf(idx)) != 32)
        idx = LLVMBuildIntCast2(g->builder, idx, i32t, 1, "vec.ix");
      bool safe = false;
      if (LLVMIsAConstantInt(idx)) {
        long long ci = LLVMConstIntGetSExtValue(idx);
        if (ci >= 0 && ci < vn)
          safe = true;
      }
      if (!safe) {
        LLVMTypeRef i64t = LLVMInt64TypeInContext(g->ctx);
        LLVMValueRef ix64 = LLVMBuildSExt(g->builder, idx, i64t, "vec.ix64");
        ix64 = emit_index_safe_bounds(
            g, ix64, LLVMConstInt(i64t, (unsigned long long)vn, 0),
            expr->loc, "Vec");
        idx = LLVMBuildTrunc(g->builder, ix64, i32t, "vec.ix32");
      }
      LLVMValueRef ex = LLVMBuildExtractElement(g->builder, vv, idx, "vec.lane");
      return promote_loaded(g, ex, et);
    }
  }
  LLVMValueRef arr_ptr = NULL;
  zan_type_t *arr_type = NULL;
  int is_list = 0;
  if (expr->index.object->kind == AST_IDENTIFIER) {
    local_var_t *local = local_find(locals, expr->index.object->ident.name);
    if (local) {
      arr_ptr = LLVMBuildLoad2(
          g->builder, LLVMPointerType(LLVMInt8TypeInContext(g->ctx), 0),
          local->alloca, "arrload");
      arr_type = local->type;
      if (arr_type && type_named(arr_type, "List", 4)) {
        is_list = 1;
      }
    } else if (g->current_type_sym) {
      zan_symbol_t *fsym =
          get_field_sym(g->current_type_sym, expr->index.object->ident.name);
      if (fsym) {
        arr_type = fsym->type;
        arr_ptr = emit_expr(g, expr->index.object, locals);
        if (arr_type && type_named(arr_type, "List", 4)) {
          is_list = 1;
        }
      }
    }
  } else if (expr->index.object->kind == AST_MEMBER_ACCESS) {
    /* 字段数组索引访问：加载字段指针后进行数组寻址 */
    arr_type = member_access_field_type(g, locals, expr->index.object);
    if (!arr_type)
      arr_type = infer_expr_type(g, expr->index.object, locals);
    if (arr_type) {
      arr_ptr = emit_expr(g, expr->index.object, locals);
      if (type_named(arr_type, "List", 4)) {
        is_list = 1;
      }
    }
  } else {
    /* 通用索引寻址：支持任意产生集合/数组的表达式 */
    arr_type = infer_expr_type(g, expr->index.object, locals);
    if (arr_type) {
      arr_ptr = emit_expr(g, expr->index.object, locals);
      if (type_named(arr_type, "List", 4)) {
        is_list = 1;
      }
    }
  }
  arr_type = concretize(g, arr_type);
  if (arr_ptr && is_list) {
    LLVMTypeRef i64 = LLVMInt64TypeInContext(g->ctx);
    int arr_eh_pushed =
        emit_index_container_eh_push(g, expr, locals, arr_type, arr_ptr);
    LLVMValueRef list_ptr = LLVMBuildBitCast(
        g->builder, arr_ptr, LLVMPointerType(g->list_struct_type, 0), "lptr");
    zan_type_t *et = container_elem_type(arr_type);
    LLVMValueRef idx = emit_expr(g, expr->index.index, locals);
    bool bce_ok = irgen_bce_check(g, expr->index.object, expr->index.index,
                                  locals, NULL);
    LLVMValueRef oob = NULL;
    if (!bce_ok) {
      LLVMValueRef count_field = LLVMBuildStructGEP2(
          g->builder, g->list_struct_type, list_ptr, 0, "countf");
      LLVMValueRef count =
          LLVMBuildLoad2(g->builder, i64, count_field, "count");
      zan_tbaa_tag_cnt(g, count);
      oob = emit_index_bounds_check(g, idx, count, expr->loc, "list");
    }
    if (LLVMGetTypeKind(LLVMTypeOf(idx)) == LLVMIntegerTypeKind &&
        LLVMGetIntTypeWidth(LLVMTypeOf(idx)) < 64) {
      idx = LLVMBuildSExt(g->builder, idx, i64, "ext");
    }
    LLVMTypeRef em = et ? map_type(g, et) : NULL;
    int is_struct_elem = (em && LLVMGetTypeKind(em) == LLVMStructTypeKind);
    LLVMTypeRef res_ty = is_struct_elem ? em : i64;
    bool guarded_list = false;
    if (expr->index.object && expr->index.object->kind == AST_IDENTIFIER) {
      local_var_t *lv = local_find(locals, expr->index.object->ident.name);
      guarded_list = lv && irgen_is_loop_guarded_list(g, lv);
    }
    LLVMValueRef raw_or_struct = NULL;
    if (g->runtime_checks && g->current_fn && oob) {
      /* 单次越界检查 + 安全分支：避免重复 __zan_guard_raise，并在软检查模式下
       * 跳过空表 data==NULL 的解引用。 */
      LLVMBasicBlockRef fail_bb = LLVMGetInsertBlock(g->builder);
      LLVMValueRef fn = LLVMGetBasicBlockParent(fail_bb);
      LLVMBasicBlockRef load_bb =
          LLVMAppendBasicBlockInContext(g->ctx, fn, "listidx.load");
      LLVMBasicBlockRef done_bb =
          LLVMAppendBasicBlockInContext(g->ctx, fn, "listidx.done");
      LLVMValueRef oob_br = LLVMBuildCondBr(g->builder, oob, done_bb, load_bb);
      zan_set_branch_weights(g, oob_br, 1, 2000);
      LLVMPositionBuilderAtEnd(g->builder, load_bb);
      /* 数据指针在下标求值之后取：下标表达式可能改动该表（扩容换缓冲） */
      LLVMValueRef data = guarded_list ? list_data_direct(g, list_ptr, "data")
                                       : list_data_for(g, list_ptr, et, "data");
      LLVMValueRef elem_ptr = list_elem_ptr(g, data, idx, et, "ep");
      LLVMValueRef loaded = is_struct_elem
                                ? load_struct_from_slot(g, elem_ptr, em)
                                : list_slot_load_word(g, elem_ptr, et, "elem");
      LLVMBasicBlockRef load_end = LLVMGetInsertBlock(g->builder);
      LLVMBuildBr(g->builder, done_bb);
      LLVMPositionBuilderAtEnd(g->builder, done_bb);
      LLVMValueRef phi = LLVMBuildPhi(g->builder, res_ty, "listidx.val");
      LLVMValueRef vals[] = {LLVMConstNull(res_ty), loaded};
      LLVMBasicBlockRef bbs[] = {fail_bb, load_end};
      LLVMAddIncoming(phi, vals, bbs, 2);
      raw_or_struct = phi;
    } else {
      /* 数据指针在下标求值之后取：下标表达式可能改动该表（扩容换缓冲） */
      LLVMValueRef data = guarded_list ? list_data_direct(g, list_ptr, "data")
                                       : list_data_for(g, list_ptr, et, "data");
      LLVMValueRef elem_ptr = list_elem_ptr(g, data, idx, et, "ep");
      raw_or_struct = is_struct_elem
                          ? load_struct_from_slot(g, elem_ptr, em)
                          : list_slot_load_word(g, elem_ptr, et, "elem");
    }
    if (arr_eh_pushed)
      emit_eh_tmp_pop(g);
    if (is_struct_elem)
      return finish_index_of_temp(g, expr, locals, arr_type, et, arr_ptr,
                                  raw_or_struct);
    LLVMValueRef raw = raw_or_struct;
    /* 集合物理 i64 槽与非整型元素间的重解释转换 */
    LLVMValueRef out = raw;
    if (em) {
      LLVMTypeKind mk = LLVMGetTypeKind(em);
      if (mk == LLVMPointerTypeKind)
        out = LLVMBuildIntToPtr(g->builder, raw, em, "elp");
      else if (mk == LLVMDoubleTypeKind)
        out = LLVMBuildBitCast(g->builder, raw, em, "elf");
      else if (mk == LLVMFloatTypeKind) {
        /* 浮点槽位 32 位位模式在 64 位槽内的保持 */
        LLVMValueRef narrow = LLVMBuildTrunc(
            g->builder, raw, LLVMInt32TypeInContext(g->ctx), "elf32.t");
        out = LLVMBuildBitCast(g->builder, narrow, em, "elf32.f");
      }
    }
    return finish_index_of_temp(g, expr, locals, arr_type, et, arr_ptr, out);
  }
  /* Dict 索引读取：哈希探测查找条目并提取值字段 */
  if (arr_ptr && arr_type && type_named(arr_type, "Dict", 4)) {
    LLVMTypeRef i64 = LLVMInt64TypeInContext(g->ctx);
    int arr_eh_pushed =
        emit_index_container_eh_push(g, expr, locals, arr_type, arr_ptr);
    LLVMValueRef dp = LLVMBuildBitCast(
        g->builder, arr_ptr, LLVMPointerType(g->dict_struct_type, 0), "dp");
    LLVMValueRef vp =
        LLVMBuildStructGEP2(g->builder, g->dict_struct_type, dp, 3, "vp");
    LLVMValueRef vs =
        LLVMBuildLoad2(g->builder, LLVMPointerType(i64, 0), vp, "vs");
    LLVMValueRef search = coerce_dict_key(
        g, emit_expr(g, expr->index.index, locals), dict_key_type(g, arr_type));
    int key_eh_pushed =
        emit_call_arg_eh_push(g, expr->index.index, search, locals);
    zan_type_t *dvt = dict_value_type(arr_type);
    LLVMTypeRef value_llvm = dvt ? map_type(g, dvt) : i64;
    LLVMValueRef res = emit_entry_alloca(g, value_llvm, "dres");
    zan_store_fit(g, LLVMConstNull(value_llvm), res);
    LLVMValueRef found = emit_dict_find(g, arr_type, arr_ptr, search);
    LLVMValueRef hit = zan_icmp(g->builder, LLVMIntSGE, found,
                                LLVMConstInt(i64, 0, 0), "dihit");
    LLVMBasicBlockRef hit_bb =
        LLVMAppendBasicBlockInContext(g->ctx, g->current_fn, "di.hit");
    LLVMBasicBlockRef miss_bb =
        LLVMAppendBasicBlockInContext(g->ctx, g->current_fn, "di.miss");
    LLVMBasicBlockRef done_bb =
        LLVMAppendBasicBlockInContext(g->ctx, g->current_fn, "di.done");
    LLVMBuildCondBr(g->builder, hit, hit_bb, miss_bb);
    /* 缺 key 读取不能静默返回默认值：至少走 soft runtime error 通道
     * （C# 语义是抛 KeyNotFoundException，见 TASKS.md A508）。 */
    LLVMPositionBuilderAtEnd(g->builder, miss_bb);
    emit_runtime_check(g, LLVMConstInt(LLVMInt1TypeInContext(g->ctx), 1, 0),
                       expr->loc, "Dict key not found in indexer read");
    LLVMBuildBr(g->builder, done_bb);
    LLVMPositionBuilderAtEnd(g->builder, hit_bb);
    bool di_vw1 = (dvt && !type_mentions_canon(dvt) &&
                   elem_slot_words(g, dvt) == 1);
    LLVMValueRef word = di_vw1 ? found
                               : zan_mul(g->builder, found,
                                         load_dict_value_words(g, arr_ptr),
                                         "di.word");
    LLVMValueRef vslot =
        LLVMBuildInBoundsGEP2(g->builder, i64, vs, &word, 1, "vsl");
    zan_store_fit(g, load_collection_slot_value(g, dvt, vslot), res);
    LLVMBuildBr(g->builder, done_bb);
    LLVMPositionBuilderAtEnd(g->builder, done_bb);
    if (key_eh_pushed)
      emit_eh_tmp_pop(g);
    emit_release_owned_call_temp(g, expr->index.index, search, locals);
    if (arr_eh_pushed)
      emit_eh_tmp_pop(g);
    LLVMValueRef dout = LLVMBuildLoad2(g->builder, value_llvm, res, "dval");
    return finish_index_of_temp(g, expr, locals, arr_type, dvt, arr_ptr, dout);
  }
  /* 字符串索引访问：读取单字节 (i8) 并零扩展为字符码 */
  if (arr_ptr && arr_type && arr_type->kind == TYPE_STRING) {
    LLVMValueRef arr_orig = arr_ptr;
    int arr_eh_pushed =
        emit_index_container_eh_push(g, expr, locals, arr_type, arr_orig);
    LLVMValueRef idx = emit_expr(g, expr->index.index, locals);
    if (expr_has_reliable_string_bounds(expr->index.object, locals)) {
      if (!irgen_bce_check(g, expr->index.object, expr->index.index, locals,
                           NULL)) {
        arr_ptr = emit_string_base_guard(g, arr_ptr, expr->loc);
        LLVMValueRef str_len = emit_string_buffer_len(g, arr_ptr, expr->loc);
        idx = emit_index_safe_bounds(g, idx, str_len, expr->loc, "string");
      }
    } else {
      idx = emit_string_elem_guard(g, arr_ptr, idx, expr->loc, &arr_ptr);
    }
    if (LLVMGetTypeKind(LLVMTypeOf(idx)) == LLVMIntegerTypeKind &&
        LLVMGetIntTypeWidth(LLVMTypeOf(idx)) != 64) {
      idx = LLVMBuildSExt(g->builder, idx, LLVMInt64TypeInContext(g->ctx),
                          "idxext");
    }
    LLVMTypeRef i8t = LLVMInt8TypeInContext(g->ctx);
    LLVMValueRef ch_ptr =
        LLVMBuildInBoundsGEP2(g->builder, i8t, arr_ptr, &idx, 1, "chp");
    LLVMValueRef ch = LLVMBuildLoad2(g->builder, i8t, ch_ptr, "ch");
    LLVMValueRef chz =
        LLVMBuildZExt(g->builder, ch, LLVMInt64TypeInContext(g->ctx), "chz");
    if (arr_eh_pushed)
      emit_eh_tmp_pop(g);
    return finish_index_of_temp(g, expr, locals, arr_type, NULL, arr_orig, chz);
  }
  if (arr_ptr && arr_type) {
    LLVMTypeRef elem_llvm = LLVMInt64TypeInContext(g->ctx);
    if (arr_type->element_type) {
      elem_llvm = map_type(g, arr_type->element_type);
    }
    /* The null guards below may swap arr_ptr for a scratch page; a
     * temporary container is released through the original value. */
    LLVMValueRef arr_orig = arr_ptr;
    int arr_eh_pushed =
        emit_index_container_eh_push(g, expr, locals, arr_type, arr_orig);
    /* new T[n][i] / F()[i]: the array temporary is released once the element
     * is read. A struct element is a by-value copy whose reference fields stay
     * borrowed from the array (F()[i].s.Length reads them after this point),
     * so a struct with managed fields keeps the array alive. */
    bool release_temp = !(arr_type->element_type &&
                          arr_type->element_type->kind == TYPE_STRUCT &&
                          type_contains_collection_rc(g, arr_type->element_type, 0));
    bool arr_bce_ok =
        arr_type->array_rank <= 1 &&
        irgen_bce_check(g, expr->index.object, expr->index.index, locals, NULL);
    if (arr_bce_ok) {
      LLVMValueRef idx_1d = emit_expr(g, expr->index.index, locals);
      if (LLVMGetTypeKind(LLVMTypeOf(idx_1d)) == LLVMIntegerTypeKind &&
          LLVMGetIntTypeWidth(LLVMTypeOf(idx_1d)) < 64)
        idx_1d = LLVMBuildSExt(g->builder, idx_1d,
                               LLVMInt64TypeInContext(g->ctx), "arr.ix");
      LLVMValueRef typed_arr = LLVMBuildBitCast(
          g->builder, arr_ptr, LLVMPointerType(elem_llvm, 0), "arrp");
      LLVMValueRef elem_ptr =
          emit_checked_elem_gep(g, elem_llvm, typed_arr, idx_1d, "eidx");
      LLVMValueRef fast = promote_loaded(
          g, LLVMBuildLoad2(g->builder, elem_llvm, elem_ptr, "elem"),
          arr_type->element_type);
      if (arr_eh_pushed)
        emit_eh_tmp_pop(g);
      if (!release_temp)
        return fast;
      return finish_index_of_temp(g, expr, locals, arr_type,
                                  arr_type->element_type, arr_orig, fast);
    }
    LLVMValueRef isnull = LLVMBuildIsNull(g->builder, arr_ptr, "arridx.null");
    emit_runtime_check(g, isnull, expr->loc,
                       "null reference where a string/byte buffer is required "
                       "(element access)");
    /* The empty-array scratch base keeps length and dimension probes safe
     * (length 0) after a soft null error. */
    arr_ptr = emit_soft_array_base_select(g, arr_ptr, isnull);

    LLVMValueRef elem_ptr = NULL, oob;
    LLVMValueRef idx_1d = NULL;
    if (arr_type->array_rank > 1) {
      elem_ptr =
          emit_mdarray_elem_ptr(g, arr_ptr, expr, elem_llvm, locals, &oob);
    } else {
      idx_1d = emit_expr(g, expr->index.index, locals);
      LLVMValueRef arr_len = zan_array_len(g, arr_ptr);
      oob = emit_index_bounds_check(g, idx_1d, arr_len, expr->loc, "array");
    }
    if (!g->runtime_checks || !g->current_fn) {
      if (!elem_ptr) {
        LLVMValueRef typed_arr = LLVMBuildBitCast(
            g->builder, arr_ptr, LLVMPointerType(elem_llvm, 0), "arrp");
        elem_ptr = LLVMBuildInBoundsGEP2(g->builder, elem_llvm, typed_arr,
                                         &idx_1d, 1, "eidx");
      }
      LLVMValueRef fast = promote_loaded(
          g, LLVMBuildLoad2(g->builder, elem_llvm, elem_ptr, "elem"),
          arr_type->element_type);
      if (arr_eh_pushed)
        emit_eh_tmp_pop(g);
      if (!release_temp)
        return fast;
      return finish_index_of_temp(g, expr, locals, arr_type,
                                  arr_type->element_type, arr_orig, fast);
    }

    /* Only the valid edge may load an element, even on an empty array. */
    LLVMValueRef invalid =
        LLVMBuildOr(g->builder, isnull, oob, "arridx.invalid");
    LLVMBasicBlockRef fail_bb = LLVMGetInsertBlock(g->builder);
    LLVMValueRef fn = LLVMGetBasicBlockParent(fail_bb);
    LLVMBasicBlockRef load_bb =
        LLVMAppendBasicBlockInContext(g->ctx, fn, "arridx.load");
    LLVMBasicBlockRef done_bb =
        LLVMAppendBasicBlockInContext(g->ctx, fn, "arridx.done");
    zan_set_branch_weights(
        g, LLVMBuildCondBr(g->builder, invalid, done_bb, load_bb), 1, 2000);
    LLVMPositionBuilderAtEnd(g->builder, load_bb);
    if (!elem_ptr) {
      LLVMValueRef typed_arr = LLVMBuildBitCast(
          g->builder, arr_ptr, LLVMPointerType(elem_llvm, 0), "arrp");
      elem_ptr = emit_checked_elem_gep(g, elem_llvm, typed_arr, idx_1d, "eidx");
    }
    LLVMValueRef elem = LLVMBuildLoad2(g->builder, elem_llvm, elem_ptr, "elem");
    LLVMBuildBr(g->builder, done_bb);
    LLVMPositionBuilderAtEnd(g->builder, done_bb);
    LLVMValueRef result = LLVMBuildPhi(g->builder, elem_llvm, "arridx.value");
    LLVMValueRef values[] = {LLVMConstNull(elem_llvm), elem};
    LLVMBasicBlockRef blocks[] = {fail_bb, load_bb};
    LLVMAddIncoming(result, values, blocks, 2);
    LLVMValueRef loaded = promote_loaded(g, result, arr_type->element_type);
    if (arr_eh_pushed)
      emit_eh_tmp_pop(g);
    if (!release_temp)
      return loaded;
    return finish_index_of_temp(g, expr, locals, arr_type,
                                arr_type->element_type, arr_orig, loaded);
  }
  return LLVMConstInt(LLVMInt64TypeInContext(g->ctx), 0, 0);
}
