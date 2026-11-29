
#define ZAN_RT_FAULT_MESSAGE 0xE0A2C010u
static void emit_fatal_report_inline(zan_irgen_t *g, LLVMValueRef text,
                                     LLVMValueRef exit_code_val) {
  LLVMTypeRef i32t = LLVMInt32TypeInContext(g->ctx);
  LLVMTypeRef i64t = LLVMInt64TypeInContext(g->ctx);
  LLVMTypeRef i8p = LLVMPointerType(LLVMInt8TypeInContext(g->ctx), 0);
  LLVMValueRef fmt = zan_irgen_intern_string(g, "%s");
  LLVMValueRef pargs[] = {fmt, text};
  zan_call2(g->builder, g->printf_type, g->fn_printf, pargs, 2, "");

  if (g->target_is_windows) {
    LLVMTypeRef fl_ty = LLVMFunctionType(i32t, &i8p, 1, 0);
    LLVMValueRef fl = LLVMGetNamedFunction(g->mod, "fflush");
    if (!fl)
      fl = LLVMAddFunction(g->mod, "fflush", fl_ty);
    LLVMValueRef nullp = LLVMConstPointerNull(i8p);
    zan_call2(g->builder, fl_ty, fl, &nullp, 1, "");

    LLVMTypeRef re_args[] = {i32t, i32t, i32t, LLVMPointerType(i64t, 0)};
    LLVMTypeRef re_ty =
        LLVMFunctionType(LLVMVoidTypeInContext(g->ctx), re_args, 4, 0);
    LLVMValueRef re = LLVMGetNamedFunction(g->mod, "RaiseException");
    if (!re)
      re = LLVMAddFunction(g->mod, "RaiseException", re_ty);
    LLVMValueRef slots = LLVMBuildArrayAlloca(
        g->builder, i64t, LLVMConstInt(i32t, 2, 0), "fatalargs");
    LLVMValueRef vals[2] = {
        LLVMBuildPtrToInt(g->builder, text, i64t, "fatalmsg"),
        LLVMBuildZExt(g->builder, exit_code_val, i64t, "fatalcode")};
    for (int i = 0; i < 2; i++) {
      LLVMValueRef idx = LLVMConstInt(i32t, (unsigned long long)i, 0);
      LLVMValueRef slot =
          LLVMBuildGEP2(g->builder, i64t, slots, &idx, 1, "fatalslot");
      LLVMBuildStore(g->builder, vals[i], slot);
    }
    LLVMValueRef cargs[] = {LLVMConstInt(i32t, ZAN_RT_FAULT_MESSAGE, 0),
                            LLVMConstInt(i32t, 0, 0), LLVMConstInt(i32t, 2, 0),
                            slots};
    zan_call2(g->builder, re_ty, re, cargs, 4, "");
  }
  zan_call2(g->builder, g->exit_type, g->fn_exit, &exit_code_val, 1, "");
  LLVMBuildUnreachable(g->builder);
}

static LLVMValueRef get_fatal_report_fn(zan_irgen_t *g) {
  LLVMValueRef fn = LLVMGetNamedFunction(g->mod, "__zan_fatal_report");
  if (fn)
    return fn;
  LLVMTypeRef i32t = LLVMInt32TypeInContext(g->ctx);
  LLVMTypeRef i8p = LLVMPointerType(LLVMInt8TypeInContext(g->ctx), 0);
  LLVMTypeRef fty = LLVMFunctionType(LLVMVoidTypeInContext(g->ctx),
                                     (LLVMTypeRef[]){i8p, i32t}, 2, 0);
  fn = LLVMAddFunction(g->mod, "__zan_fatal_report", fty);
  LLVMSetLinkage(fn, LLVMInternalLinkage);
  const char *attrs[] = {"noinline", "cold", "noreturn"};
  for (size_t i = 0; i < sizeof(attrs) / sizeof(attrs[0]); i++) {
    unsigned k = LLVMGetEnumAttributeKindForName(attrs[i], strlen(attrs[i]));
    if (k)
      LLVMAddAttributeAtIndex(fn, (LLVMAttributeIndex)LLVMAttributeFunctionIndex,
                              LLVMCreateEnumAttribute(g->ctx, k, 0));
  }

  zan_builder_point_t saved = zan_builder_save(g);
  if (g->emit_debug)
    LLVMSetCurrentDebugLocation2(g->builder, NULL);
  g->current_fn = fn;
  LLVMBasicBlockRef entry = LLVMAppendBasicBlockInContext(g->ctx, fn, "entry");
  LLVMPositionBuilderAtEnd(g->builder, entry);
  emit_fatal_report_inline(g, LLVMGetParam(fn, 0), LLVMGetParam(fn, 1));
  zan_builder_restore(g, saved);
  return fn;
}

void emit_fatal_report(zan_irgen_t *g, LLVMValueRef text, int exit_code) {
  LLVMTypeRef i32t = LLVMInt32TypeInContext(g->ctx);
  LLVMTypeRef i8p = LLVMPointerType(LLVMInt8TypeInContext(g->ctx), 0);
  LLVMTypeRef fty = LLVMFunctionType(LLVMVoidTypeInContext(g->ctx),
                                     (LLVMTypeRef[]){i8p, i32t}, 2, 0);
  LLVMValueRef code = LLVMConstInt(i32t, (unsigned long long)exit_code, 0);
  zan_call2(g->builder, fty, get_fatal_report_fn(g),
            (LLVMValueRef[]){text, code}, 2, "");
  LLVMBuildUnreachable(g->builder);
}

static void emit_guard_hard(zan_irgen_t *g, LLVMValueRef text, int exit_code) {
  emit_fatal_report(g, text, exit_code);
}
void emit_guard_report3(zan_irgen_t *g, LLVMValueRef file_gv, unsigned line,
                        unsigned col, LLVMValueRef msg_gv);
void emit_guard_report_merged(zan_irgen_t *g, LLVMValueRef text);
void emit_guard_report3(zan_irgen_t *g, LLVMValueRef file_gv, unsigned line,
                        unsigned col, LLVMValueRef msg_gv) {
  LLVMTypeRef i8p = LLVMPointerType(LLVMInt8TypeInContext(g->ctx), 0);
  LLVMTypeRef i32t = LLVMInt32TypeInContext(g->ctx);
  LLVMTypeRef fail_ty =
      LLVMFunctionType(LLVMVoidTypeInContext(g->ctx),
                       (LLVMTypeRef[]){i8p, i32t, i32t, i8p}, 4, 0);
  LLVMValueRef fail_fn = LLVMGetNamedFunction(g->mod, "zan_rt_guard_fail3");
  if (!fail_fn)
    fail_fn = LLVMAddFunction(g->mod, "zan_rt_guard_fail3", fail_ty);
  LLVMValueRef fargs[] = {file_gv, LLVMConstInt(i32t, line, 0),
                          LLVMConstInt(i32t, col, 0), msg_gv};
  zan_call2(g->builder, fail_ty, fail_fn, fargs, 4, "");
}
static void guard_add_attr(zan_irgen_t *g, LLVMValueRef fn, const char *name) {
  unsigned kind = LLVMGetEnumAttributeKindForName(name, strlen(name));
  if (kind == 0)
    return;
  LLVMAttributeRef attr = LLVMCreateEnumAttribute(g->ctx, kind, 0);
  LLVMAddAttributeAtIndex(fn, (LLVMAttributeIndex)LLVMAttributeFunctionIndex,
                          attr);
}

static LLVMValueRef get_guard_report_merged_fn(zan_irgen_t *g) {
  LLVMValueRef fn = LLVMGetNamedFunction(g->mod, "__zan_guard_report_merged");
  if (fn)
    return fn;
  LLVMTypeRef i32t = LLVMInt32TypeInContext(g->ctx);
  LLVMTypeRef i8p = LLVMPointerType(LLVMInt8TypeInContext(g->ctx), 0);
  LLVMTypeRef fnty = LLVMFunctionType(LLVMVoidTypeInContext(g->ctx), &i8p, 1, 0);
  fn = LLVMAddFunction(g->mod, "__zan_guard_report_merged", fnty);
  LLVMSetLinkage(fn, LLVMInternalLinkage);
  guard_add_attr(g, fn, "noinline");
  guard_add_attr(g, fn, "cold");

  LLVMBasicBlockRef saved_bb = LLVMGetInsertBlock(g->builder);
  LLVMValueRef saved_fn = g->current_fn;
  g->current_fn = fn;

  LLVMBasicBlockRef entry = LLVMAppendBasicBlockInContext(g->ctx, fn, "entry");
  LLVMBasicBlockRef hard_bb =
      LLVMAppendBasicBlockInContext(g->ctx, fn, "rt.hardpath");
  LLVMBasicBlockRef soft_cont_bb =
      LLVMAppendBasicBlockInContext(g->ctx, fn, "rt.softcont");
  LLVMPositionBuilderAtEnd(g->builder, entry);

  LLVMTypeRef ishard_ty = LLVMFunctionType(i32t, NULL, 0, 0);
  LLVMValueRef ishard_fn = LLVMGetNamedFunction(g->mod, "zan_rt_soft_is_hard");
  if (!ishard_fn)
    ishard_fn = LLVMAddFunction(g->mod, "zan_rt_soft_is_hard", ishard_ty);
  LLVMValueRef hard =
      zan_call2(g->builder, ishard_ty, ishard_fn, NULL, 0, "rt.hard");

  LLVMTypeRef note_ty = LLVMFunctionType(LLVMVoidTypeInContext(g->ctx),
                                         (LLVMTypeRef[]){i8p}, 1, 0);
  LLVMValueRef note_fn = LLVMGetNamedFunction(g->mod, "zan_rt_soft_note");
  if (!note_fn)
    note_fn = LLVMAddFunction(g->mod, "zan_rt_soft_note", note_ty);

  LLVMBuildCondBr(g->builder,
                  zan_icmp(g->builder, LLVMIntNE, hard,
                           LLVMConstInt(i32t, 0, 0), "rt.hardcmp"),
                  hard_bb, soft_cont_bb);

  LLVMValueRef text = LLVMGetParam(fn, 0);
  LLVMPositionBuilderAtEnd(g->builder, hard_bb);
  emit_guard_hard(g, text, 70);

  LLVMPositionBuilderAtEnd(g->builder, soft_cont_bb);
  zan_call2(g->builder, note_ty, note_fn, &text, 1, "");
  LLVMBuildRetVoid(g->builder);

  g->current_fn = saved_fn;
  if (saved_bb)
    LLVMPositionBuilderAtEnd(g->builder, saved_bb);
  return fn;
}

void emit_guard_report_merged(zan_irgen_t *g, LLVMValueRef text) {
  LLVMTypeRef i8p = LLVMPointerType(LLVMInt8TypeInContext(g->ctx), 0);
  LLVMTypeRef fnty = LLVMFunctionType(LLVMVoidTypeInContext(g->ctx), &i8p, 1, 0);
  zan_call2(g->builder, fnty, get_guard_report_merged_fn(g), &text, 1, "");
}
void emit_io_abort_if(zan_irgen_t *g, LLVMValueRef cond, const char *msg) {
  if (!g->current_fn)
    return;
  LLVMBasicBlockRef fail_bb =
      LLVMAppendBasicBlockInContext(g->ctx, g->current_fn, "io.fail");
  LLVMBasicBlockRef cont_bb =
      LLVMAppendBasicBlockInContext(g->ctx, g->current_fn, "io.cont");
  LLVMBuildCondBr(g->builder, cond, fail_bb, cont_bb);
  LLVMPositionBuilderAtEnd(g->builder, fail_bb);
  LLVMValueRef text = zan_irgen_intern_string(g, msg);
  emit_fatal_report(g, text, 1);
  LLVMPositionBuilderAtEnd(g->builder, cont_bb);
}
void emit_fopen_check(zan_irgen_t *g, LLVMValueRef fp, const char *msg) {
  if (!g->current_fn)
    return;
  LLVMTypeRef i8ptr = LLVMPointerType(LLVMInt8TypeInContext(g->ctx), 0);
  LLVMValueRef isnull = zan_icmp(g->builder, LLVMIntEQ, fp,
                                 LLVMConstPointerNull(i8ptr), "fp.isnull");
  emit_io_abort_if(g, isnull, msg);
}

static LLVMValueRef emit_expect_false(zan_irgen_t *g, LLVMValueRef cond) {
  if (!cond)
    return cond;
  if (LLVMGetTypeKind(LLVMTypeOf(cond)) != LLVMIntegerTypeKind)
    return cond;
  if (LLVMGetIntTypeWidth(LLVMTypeOf(cond)) != 1)
    return cond;
  if (!g->expect_false_fn) {
    LLVMTypeRef i1 = LLVMInt1TypeInContext(g->ctx);
    LLVMTypeRef ty = LLVMFunctionType(i1, (LLVMTypeRef[]){i1, i1}, 2, 0);
    g->expect_false_fn = LLVMAddFunction(g->mod, "llvm.expect.i1", ty);
  }
  LLVMValueRef args[] = {cond,
                         LLVMConstInt(LLVMInt1TypeInContext(g->ctx), 0, 0)};
  return LLVMBuildCall2(g->builder, LLVMGlobalGetValueType(g->expect_false_fn),
                        g->expect_false_fn, args, 2, "guard.expect");
}

static zan_symbol_t *lookup_sys_class(zan_irgen_t *g, const char *short_name,
                                      const char *full_name) {
  if (!g->binder)
    return NULL;
  zan_symbol_t *sym = zan_binder_lookup(
      g->binder, (zan_istr_t){(char *)short_name, (int)strlen(short_name)});
  if (!sym) {
    sym = zan_binder_lookup(
        g->binder, (zan_istr_t){(char *)full_name, (int)strlen(full_name)});
  }
  return sym;
}

static zan_symbol_t *infer_guard_exception_sym(zan_irgen_t *g,
                                               const char *msg) {
  zan_symbol_t *sym = NULL;
  if (strstr(msg, "InvalidCast")) {
    /* B-ID163③：强转/拆箱失败抛 InvalidCastException。放分支链最前，
     * 防消息体其他子串（"instance"/"target" 等）被后面的分支误判。 */
    sym = lookup_sys_class(g, "InvalidCastException",
                           "System.InvalidCastException");
  } else if (strstr(msg, "division by zero")) {
    sym = lookup_sys_class(g, "DivideByZeroException",
                           "System.DivideByZeroException");
  } else if (strstr(msg, "not a valid")) {
    /* 解析失败（int.Parse / Convert.ToInt* 等的 "input is not a valid
     * ..."）。必须放在 "range" 分支之前：旧解析文案带 "(or out of
     * range)" 尾巴，曾被 "range" 子串整体误判成 IndexOutOfRange。 */
    sym = lookup_sys_class(g, "FormatException", "System.FormatException");
  } else if (strstr(msg, "outside the range")) {
    sym = lookup_sys_class(g, "OverflowException", "System.OverflowException");
  } else if (strstr(msg, "out of bounds") || strstr(msg, "index") ||
             strstr(msg, "range")) {
    sym = lookup_sys_class(g, "IndexOutOfRangeException",
                           "System.IndexOutOfRangeException");
  } else if (strstr(msg, "null reference")) {
    sym = lookup_sys_class(g, "NullReferenceException",
                           "System.NullReferenceException");
  } else if (strstr(msg, "overflow")) {
    sym = lookup_sys_class(g, "OverflowException", "System.OverflowException");
  }
  if (!sym) {
    sym = lookup_sys_class(g, "Exception", "System.Exception");
  }
  return sym;
}

static LLVMValueRef get_guard_prep_exc_fn(zan_irgen_t *g) {
  LLVMValueRef fn = LLVMGetNamedFunction(g->mod, "__zan_guard_prep_exc");
  if (fn)
    return fn;
  LLVMTypeRef i64 = LLVMInt64TypeInContext(g->ctx);
  LLVMTypeRef i32t = LLVMInt32TypeInContext(g->ctx);
  LLVMTypeRef i8ptr = LLVMPointerType(LLVMInt8TypeInContext(g->ctx), 0);
  LLVMTypeRef fnty = LLVMFunctionType(
      LLVMVoidTypeInContext(g->ctx), (LLVMTypeRef[]){i8ptr, i8ptr, i8ptr}, 3, 0);
  fn = LLVMAddFunction(g->mod, "__zan_guard_prep_exc", fnty);
  LLVMSetLinkage(fn, LLVMInternalLinkage);
  guard_add_attr(g, fn, "noinline");
  guard_add_attr(g, fn, "cold");

  zan_builder_point_t saved = zan_builder_save(g);
  if (g->emit_debug)
    LLVMSetCurrentDebugLocation2(g->builder, NULL);
  LLVMValueRef saved_owner = g->eh_state_owner;
  LLVMValueRef saved_cached = g->eh_state_cached;
  LLVMValueRef saved_fields[sizeof(g->eh_state_fields) /
                            sizeof(g->eh_state_fields[0])];
  memcpy(saved_fields, g->eh_state_fields, sizeof(saved_fields));

  g->current_fn = fn;
  g->eh_state_owner = NULL;
  g->eh_state_cached = NULL;
  memset(g->eh_state_fields, 0, sizeof(g->eh_state_fields));

  LLVMBasicBlockRef entry = LLVMAppendBasicBlockInContext(g->ctx, fn, "entry");
  LLVMPositionBuilderAtEnd(g->builder, entry);

  LLVMValueRef vtg_ptr = LLVMGetParam(fn, 0);
  LLVMValueRef msg_str = LLVMGetParam(fn, 1);
  LLVMValueRef tid_ptr = LLVMGetParam(fn, 2);

  LLVMTypeRef alloc_ty =
      LLVMFunctionType(i8ptr, (LLVMTypeRef[]){i64, i64, i8ptr}, 3, 0);
  LLVMValueRef site_val = LLVMConstInt(i64, 0, 0);
  LLVMValueRef site_name = zan_irgen_intern_string(g, "runtime_exception");
  LLVMValueRef raw =
      zan_call2(g->builder, alloc_ty, g->rt_alloc,
                (LLVMValueRef[]){LLVMConstInt(i64, 24, 0), site_val, site_name},
                3, "rt.exc");
  LLVMValueRef obj_arr =
      LLVMBuildBitCast(g->builder, raw, LLVMPointerType(i8ptr, 0), "rt.fields");

  LLVMValueRef f0 =
      LLVMBuildGEP2(g->builder, i8ptr, obj_arr,
                    (LLVMValueRef[]){LLVMConstInt(i64, 0, 0)}, 1, "f0");
  LLVMBuildStore(g->builder, vtg_ptr, f0);

  LLVMValueRef f1 =
      LLVMBuildGEP2(g->builder, i8ptr, obj_arr,
                    (LLVMValueRef[]){LLVMConstInt(i64, 1, 0)}, 1, "f1");
  LLVMBuildStore(g->builder, msg_str, f1);

  LLVMValueRef f2 =
      LLVMBuildGEP2(g->builder, i8ptr, obj_arr,
                    (LLVMValueRef[]){LLVMConstInt(i64, 2, 0)}, 1, "f2");
  LLVMBuildStore(g->builder, LLVMConstNull(i8ptr), f2);

  LLVMValueRef top_g, bufs_g, exc_g;
  get_eh_globals(g, &top_g, &bufs_g, &exc_g);
  LLVMValueRef owned_g = get_eh_exc_owned_global(g);
  LLVMValueRef tid_g = get_eh_exc_tid_global(g);

  zan_store_fit(g, raw, exc_g);
  zan_store_fit(g, LLVMConstInt(i32t, 1, 0), owned_g);
  zan_store_fit(g, tid_ptr, tid_g);
  (void)top_g;
  LLVMBuildRetVoid(g->builder);

  g->eh_state_owner = saved_owner;
  g->eh_state_cached = saved_cached;
  memcpy(g->eh_state_fields, saved_fields, sizeof(saved_fields));
  zan_builder_restore(g, saved);
  return fn;
}

static LLVMValueRef get_throw_guard_fn(zan_irgen_t *g) {
  LLVMValueRef fn = LLVMGetNamedFunction(g->mod, "__zan_throw_guard");
  if (fn)
    return fn;
  LLVMTypeRef i64 = LLVMInt64TypeInContext(g->ctx);
  LLVMTypeRef i32t = LLVMInt32TypeInContext(g->ctx);
  LLVMTypeRef i8ptr = LLVMPointerType(LLVMInt8TypeInContext(g->ctx), 0);
  LLVMTypeRef fnty = LLVMFunctionType(
      LLVMVoidTypeInContext(g->ctx), (LLVMTypeRef[]){i8ptr, i8ptr, i8ptr}, 3, 0);
  fn = LLVMAddFunction(g->mod, "__zan_throw_guard", fnty);
  LLVMSetLinkage(fn, LLVMInternalLinkage);
  guard_add_attr(g, fn, "noinline");
  guard_add_attr(g, fn, "cold");
  guard_add_attr(g, fn, "noreturn");

  zan_builder_point_t saved = zan_builder_save(g);
  if (g->emit_debug)
    LLVMSetCurrentDebugLocation2(g->builder, NULL);
  LLVMValueRef saved_owner = g->eh_state_owner;
  LLVMValueRef saved_cached = g->eh_state_cached;
  LLVMValueRef saved_fields[sizeof(g->eh_state_fields) /
                            sizeof(g->eh_state_fields[0])];
  memcpy(saved_fields, g->eh_state_fields, sizeof(saved_fields));

  g->current_fn = fn;
  g->eh_state_owner = NULL;
  g->eh_state_cached = NULL;
  memset(g->eh_state_fields, 0, sizeof(g->eh_state_fields));

  LLVMBasicBlockRef entry = LLVMAppendBasicBlockInContext(g->ctx, fn, "entry");
  LLVMPositionBuilderAtEnd(g->builder, entry);

  LLVMValueRef vtg_ptr = LLVMGetParam(fn, 0);
  LLVMValueRef msg_str = LLVMGetParam(fn, 1);
  LLVMValueRef tid_ptr = LLVMGetParam(fn, 2);

  if (g->publish_mode) {
    zan_call2(g->builder, fnty, get_guard_prep_exc_fn(g),
              (LLVMValueRef[]){vtg_ptr, msg_str, tid_ptr}, 3, "");
  } else {
    /* Allocate 24-byte Exception object (vtable, Message, InnerException) */
    LLVMTypeRef alloc_ty =
        LLVMFunctionType(i8ptr, (LLVMTypeRef[]){i64, i64, i8ptr}, 3, 0);
    LLVMValueRef site_val = LLVMConstInt(i64, 0, 0);
    LLVMValueRef site_name = zan_irgen_intern_string(g, "runtime_exception");
    LLVMValueRef raw = zan_call2(
        g->builder, alloc_ty, g->rt_alloc,
        (LLVMValueRef[]){LLVMConstInt(i64, 24, 0), site_val, site_name}, 3,
        "rt.exc");
    LLVMValueRef obj_arr = LLVMBuildBitCast(
        g->builder, raw, LLVMPointerType(i8ptr, 0), "rt.fields");

    LLVMValueRef f0 =
        LLVMBuildGEP2(g->builder, i8ptr, obj_arr,
                      (LLVMValueRef[]){LLVMConstInt(i64, 0, 0)}, 1, "f0");
    LLVMBuildStore(g->builder, vtg_ptr, f0);

    LLVMValueRef f1 =
        LLVMBuildGEP2(g->builder, i8ptr, obj_arr,
                      (LLVMValueRef[]){LLVMConstInt(i64, 1, 0)}, 1, "f1");
    LLVMBuildStore(g->builder, msg_str, f1);

    LLVMValueRef f2 =
        LLVMBuildGEP2(g->builder, i8ptr, obj_arr,
                      (LLVMValueRef[]){LLVMConstInt(i64, 2, 0)}, 1, "f2");
    LLVMBuildStore(g->builder, LLVMConstNull(i8ptr), f2);

    LLVMValueRef top_g, bufs_g, exc_g;
    get_eh_globals(g, &top_g, &bufs_g, &exc_g);
    LLVMValueRef owned_g = get_eh_exc_owned_global(g);
    LLVMValueRef tid_g = get_eh_exc_tid_global(g);

    zan_store_fit(g, raw, exc_g);
    zan_store_fit(g, LLVMConstInt(i32t, 1, 0), owned_g);
    zan_store_fit(g, tid_ptr, tid_g);
    (void)top_g;
  }

  emit_raise_exception(g);

  g->eh_state_owner = saved_owner;
  g->eh_state_cached = saved_cached;
  memcpy(g->eh_state_fields, saved_fields, sizeof(saved_fields));
  zan_builder_restore(g, saved);
  return fn;
}

static void emit_throw_guard_exception(zan_irgen_t *g, zan_symbol_t *sym,
                                       const char *msg) {
  LLVMTypeRef i8ptr = LLVMPointerType(LLVMInt8TypeInContext(g->ctx), 0);
  LLVMValueRef vtg = get_vtable_global(g, sym);
  LLVMValueRef vtg_ptr =
      vtg ? LLVMBuildBitCast(g->builder, vtg, i8ptr, "vtg.ptr")
          : LLVMConstNull(i8ptr);
  LLVMValueRef msg_str =
      emit_string_literal_rc(g, (zan_istr_t){(char *)msg, (int)strlen(msg)});
  LLVMValueRef tid = get_class_tid_global(g, sym);
  LLVMValueRef tid_ptr = LLVMBuildBitCast(g->builder, tid, i8ptr, "tid.ptr");

  if (!g->current_async_frame) {
    /* Run local finallys before leaving this frame, then call the cold
     * outlined throw helper via call/invoke so guard sites stay compact. */
    if (g->finally_count > 0 && g->current_locals) {
      emit_finallys_left_by_throw(g, (local_scope_t *)g->current_locals);
      if (LLVMGetBasicBlockTerminator(LLVMGetInsertBlock(g->builder)))
        return;
    }
    LLVMTypeRef tg_ty = LLVMFunctionType(
        LLVMVoidTypeInContext(g->ctx),
        (LLVMTypeRef[]){i8ptr, i8ptr, i8ptr}, 3, 0);
    LLVMValueRef tg_fn = get_throw_guard_fn(g);
    zan_call_or_invoke(g, g->builder, tg_ty, tg_fn,
                       (LLVMValueRef[]){vtg_ptr, msg_str, tid_ptr}, 3, "");
    LLVMBuildUnreachable(g->builder);
    return;
  }

  if (g->publish_mode) {
    LLVMTypeRef prep_ty = LLVMFunctionType(
        LLVMVoidTypeInContext(g->ctx),
        (LLVMTypeRef[]){i8ptr, i8ptr, i8ptr}, 3, 0);
    zan_call2(g->builder, prep_ty, get_guard_prep_exc_fn(g),
              (LLVMValueRef[]){vtg_ptr, msg_str, tid_ptr}, 3, "");
  } else {
    LLVMTypeRef i64 = LLVMInt64TypeInContext(g->ctx);
    LLVMTypeRef i32t = LLVMInt32TypeInContext(g->ctx);
    LLVMTypeRef alloc_ty =
        LLVMFunctionType(i8ptr, (LLVMTypeRef[]){i64, i64, i8ptr}, 3, 0);
    LLVMValueRef site_val = LLVMConstInt(i64, 0, 0);
    LLVMValueRef site_name = zan_irgen_intern_string(g, "runtime_exception");
    LLVMValueRef raw = zan_call2(
        g->builder, alloc_ty, g->rt_alloc,
        (LLVMValueRef[]){LLVMConstInt(i64, 24, 0), site_val, site_name}, 3,
        "rt.exc");
    LLVMValueRef obj_arr = LLVMBuildBitCast(
        g->builder, raw, LLVMPointerType(i8ptr, 0), "rt.fields");

    LLVMValueRef f0 =
        LLVMBuildGEP2(g->builder, i8ptr, obj_arr,
                      (LLVMValueRef[]){LLVMConstInt(i64, 0, 0)}, 1, "f0");
    LLVMBuildStore(g->builder, vtg_ptr, f0);

    LLVMValueRef f1 =
        LLVMBuildGEP2(g->builder, i8ptr, obj_arr,
                      (LLVMValueRef[]){LLVMConstInt(i64, 1, 0)}, 1, "f1");
    LLVMBuildStore(g->builder, msg_str, f1);

    LLVMValueRef f2 =
        LLVMBuildGEP2(g->builder, i8ptr, obj_arr,
                      (LLVMValueRef[]){LLVMConstInt(i64, 2, 0)}, 1, "f2");
    LLVMBuildStore(g->builder, LLVMConstNull(i8ptr), f2);

    LLVMValueRef top_g, bufs_g, exc_g;
    get_eh_globals(g, &top_g, &bufs_g, &exc_g);
    LLVMValueRef owned_g = get_eh_exc_owned_global(g);
    LLVMValueRef tid_g = get_eh_exc_tid_global(g);

    zan_store_fit(g, raw, exc_g);
    zan_store_fit(g, LLVMConstInt(i32t, 1, 0), owned_g);
    zan_store_fit(g, tid_ptr, tid_g);
    (void)top_g;
  }

  if (g->finally_count > 0 && g->current_locals) {
    emit_finallys_left_by_throw(g, (local_scope_t *)g->current_locals);
    if (LLVMGetBasicBlockTerminator(LLVMGetInsertBlock(g->builder)))
      return;
  }

  emit_raise_exception(g);
}
void emit_runtime_check(zan_irgen_t *g, LLVMValueRef is_error, zan_loc_t loc,
                        const char *msg) {
  if (!g->runtime_checks || !g->current_fn)
    return;
  is_error = emit_expect_false(g, is_error);

  LLVMBasicBlockRef bad_bb =
      LLVMAppendBasicBlockInContext(g->ctx, g->current_fn, "rt.bad");
  LLVMBasicBlockRef cont_bb =
      LLVMAppendBasicBlockInContext(g->ctx, g->current_fn, "rt.cont");
  LLVMBuildCondBr(g->builder, is_error, bad_bb, cont_bb);
  LLVMPositionBuilderAtEnd(g->builder, bad_bb);

  zan_symbol_t *sym = infer_guard_exception_sym(g, msg);
  /* Common case: one call into the shared cold helper (see
   * zan_eh_guard_raise_fn). Inline finally blocks still need the
   * per-site path: they run before the throw. */
  if (sym && !g->target_is_wasm && g->rt_guard_split &&
      !(g->finally_count > 0 && g->current_locals)) {
    LLVMTypeRef i8ptr = LLVMPointerType(LLVMInt8TypeInContext(g->ctx), 0);
    LLVMTypeRef i32t = LLVMInt32TypeInContext(g->ctx);
    LLVMValueRef vtg = get_vtable_global(g, sym);
    LLVMValueRef vt =
        vtg ? LLVMConstBitCast(vtg, i8ptr) : LLVMConstNull(i8ptr);
    LLVMValueRef ex_msg =
        emit_string_literal_rc(g, (zan_istr_t){(char *)msg, (int)strlen(msg)});
    LLVMValueRef tid = LLVMConstBitCast(get_class_tid_global(g, sym), i8ptr);
    char mbuf[320];
    snprintf(mbuf, sizeof(mbuf), "%s\n", msg);
    LLVMValueRef args[] = {
        LLVMConstNull(i8ptr), /* helper looks up the EH state */
        vt,
        ex_msg,
        tid,
        zan_irgen_intern_string(g, loc_site_file(g, loc)),
        LLVMConstInt(i32t, g->hide_diagnostics ? 0 : loc.line, 0),
        LLVMConstInt(i32t, g->hide_diagnostics ? 0 : loc.col, 0),
        zan_irgen_intern_string(g, mbuf)};
    zan_emit_raise_call(g, zan_eh_guard_raise_fn(g), args, 8, cont_bb,
                        !g->current_async_frame);
    LLVMPositionBuilderAtEnd(g->builder, cont_bb);
    return;
  }
  if (sym && !g->target_is_wasm) {
    LLVMValueRef top_g, bufs_g, exc_g;
    get_eh_globals(g, &top_g, &bufs_g, &exc_g);
    LLVMTypeRef i32t = LLVMInt32TypeInContext(g->ctx);
    LLVMValueRef top_val = LLVMBuildLoad2(g->builder, i32t, top_g, "rt.top");
    LLVMValueRef in_try = zan_icmp(g->builder, LLVMIntSGE, top_val,
                                   LLVMConstInt(i32t, 0, 0), "rt.intry");

    LLVMBasicBlockRef throw_bb =
        LLVMAppendBasicBlockInContext(g->ctx, g->current_fn, "rt.throw");
    LLVMBasicBlockRef nothrow_bb =
        LLVMAppendBasicBlockInContext(g->ctx, g->current_fn, "rt.nothrow");
    LLVMBuildCondBr(g->builder, in_try, throw_bb, nothrow_bb);

    LLVMPositionBuilderAtEnd(g->builder, throw_bb);
    emit_throw_guard_exception(g, sym, msg);

    LLVMPositionBuilderAtEnd(g->builder, nothrow_bb);
  }

  if (!g->rt_guard_split) {
    char buf[640];
    const char *file0 = loc_site_file(g, loc);
    if (g->hide_diagnostics) {
      snprintf(buf, sizeof(buf), "%s: runtime error: %s\n", file0, msg);
    } else {
      snprintf(buf, sizeof(buf), "%s:%u:%u: runtime error: %s\n", file0,
               loc.line, loc.col, msg);
    }
    LLVMValueRef text0 = zan_irgen_intern_string(g, buf);
    emit_guard_report_merged(g, text0);
    LLVMBuildBr(g->builder, cont_bb);
  } else {
    LLVMValueRef file_gv = zan_irgen_intern_string(g, loc_site_file(g, loc));
    char mbuf[320];
    snprintf(mbuf, sizeof(mbuf), "%s\n", msg);
    LLVMValueRef msg_gv = zan_irgen_intern_string(g, mbuf);
    uint32_t line_arg = g->hide_diagnostics ? 0 : loc.line;
    uint32_t col_arg = g->hide_diagnostics ? 0 : loc.col;
    emit_guard_report3(g, file_gv, line_arg, col_arg, msg_gv);
    LLVMBuildBr(g->builder, cont_bb);
  }

  LLVMPositionBuilderAtEnd(g->builder, cont_bb);
}

/* 已经过 emit_index_safe_bounds 钳位的数组元素地址。下标此时
 * 必在 [0, len)（越界侧钳为 0），GEP 可标 inbounds nuw：别名分析据此知道
 * 元素写不会碰到 base-16 处的长度头，长度读可以外提/合并。 */
LLVMValueRef emit_checked_elem_gep(zan_irgen_t *g, LLVMTypeRef elem_ty, LLVMValueRef base,
                                   LLVMValueRef idx, const char *name) {
    if (!g->runtime_checks) return LLVMBuildGEP2(g->builder, elem_ty, base, &idx, 1, name);
#if ZAN_LLVM_MAJOR >= 19
    return LLVMBuildGEPWithNoWrapFlags(g->builder, elem_ty, base, &idx, 1, name,
                                       LLVMGEPFlagInBounds | LLVMGEPFlagNUW);
#else
    return LLVMBuildInBoundsGEP2(g->builder, elem_ty, base, &idx, 1, name);
#endif
}

/* 不可续跑的检查（分配失败）。软失败模式下旧做法报告后照常
 * 续跑，紧接着往空指针写头部而 SIGSEGV；而合流又让 LLVM 失去"分配结果
 * 非空"，此后每次访问该数组都得重查空值、经 soft.base phi 取址。这里失败
 * 侧照常报告（try 内照常抛出），报告返回后 exit(70) 硬失败，成功侧不再合流。 */
void emit_runtime_check_noreturn(zan_irgen_t *g, LLVMValueRef is_error, zan_loc_t loc,
                                 const char *msg) {
    if (!g->runtime_checks || !g->current_fn) return;
    LLVMBasicBlockRef bad_bb = LLVMAppendBasicBlockInContext(g->ctx, g->current_fn, "rt.fatal");
    LLVMBasicBlockRef ok_bb = LLVMAppendBasicBlockInContext(g->ctx, g->current_fn, "rt.ok");
    LLVMBuildCondBr(g->builder, emit_expect_false(g, is_error), bad_bb, ok_bb);
    LLVMPositionBuilderAtEnd(g->builder, bad_bb);
    emit_runtime_check(g, LLVMConstInt(LLVMInt1TypeInContext(g->ctx), 1, 0), loc, msg);
    if (!LLVMGetBasicBlockTerminator(LLVMGetInsertBlock(g->builder))) {
        LLVMValueRef code = LLVMConstInt(LLVMInt32TypeInContext(g->ctx), 70, 0);
        zan_call2(g->builder, g->exit_type, g->fn_exit, &code, 1, "");
        LLVMBuildUnreachable(g->builder);
    }
    LLVMPositionBuilderAtEnd(g->builder, ok_bb);
}

/* B-ID163②：擦除体（泛型类/泛型方法的未特化变体，类型实参未定，
 * irgen_call_spec.c 同款场景）里的 new T() 落到 irgen 兜底——旧实现直接
 * 返回零值，调用方拿 null 继续跑（TASKS B-ID163② 静默失效实录）。擦除体
 * 编译期造不出对象（实参未定；单态化路径不经过兜底，conformance
 * generic_new_constraint 不受影响），改为运行期响亮硬失败：擦除体真被
 * 调到这里即 exit 70 带明确文案。 */
void emit_erased_new_hard_fail(zan_irgen_t *g) {
  if (!g->current_fn)
    return;
  LLVMValueRef text =
      zan_irgen_intern_string(g, "new T() in a generic-erased body: the type "
                                 "argument is not available here");
  emit_guard_hard(g, text, 70);
}

/* B-ID163③：引用下转强转/拆箱失败一律抛异常（A509 软失败通道停用于
 * 强转族——旧实现 try 外 stderr 一次后拿 null 继续跑，正是静默默认值
 * 缺陷本体）。try 内可 catch（emit_raise_exception 的 lpad 通路）；
 * try 外未捕获由运行时按未处理异常终止进程。C# 同语义。wasm 无 EH
 * 通道，兜底硬失败 exit 70。调用方发射后续块前需检查/补 terminator。 */
void emit_cast_throw(zan_irgen_t *g, zan_loc_t loc, const char *msg) {
  (void)loc;
  if (!g->current_fn)
    return;
  zan_symbol_t *sym = infer_guard_exception_sym(g, msg);
  if (sym && !g->target_is_wasm) {
    emit_throw_guard_exception(g, sym, msg);
    return;
  }
  LLVMValueRef text = zan_irgen_intern_string(g, msg);
  emit_guard_hard(g, text, 70);
}

/* B-ID180：浮点→整型全通道 poison 收口（cast / 三元统一 / Convert 族，
 * 自举孪生三处同口径）。LLVM fptosi 对溢出值产生 poison：x86 得 0x8000…、
 * ARM64 饱和、WASM trap——三平台三种结果且优化器可任意利用，违反
 * 本仓「无 UB」承诺（探针 _scratch/bid180_probe：越界值打印
 * 出 -0 垃圾、try 内毫无异常分发）。发射序：
 *   ① 范围谓词 [-2^63, 2^63)：NaN 两个比较全 false 自动落网；
 *   ② emit_runtime_check —— try 内抛 OverflowException（消息含
 *      "outside the range" 走既有映射），try 外 soft 报告后继续；
 *   ③ clamp 归一化（上越界→INT64_MAX、下越界→INT64_MIN、NaN→0），
 *      fptosi 输入必定义，绝无 poison；
 *   ④ 窄目标（<64 位）先按目标位宽饱和再截断：旧实现只在 i64 上饱和，
 *      再截断到目标宽度——(int)-1e308 落 INT64_MIN 后截成 0，语义既不是
 *      饱和也不是回绕。现在域外值直接落到目标类型的 MIN/MAX。 */
LLVMValueRef emit_fptosi_guarded(zan_irgen_t *g, LLVMValueRef val,
                                 LLVMTypeRef target, zan_loc_t loc,
                                 LLVMValueRef arm_mask) {
  LLVMTypeRef dbl = LLVMDoubleTypeInContext(g->ctx);
  if (LLVMGetTypeKind(LLVMTypeOf(val)) == LLVMFloatTypeKind)
    val = LLVMBuildFPExt(g->builder, val, dbl, "f2i.ext");
  /* f64 可精确表示 ±2^63；上界开区间（fptosi(2^63) 即 poison）。 */
  LLVMValueRef lo = LLVMConstReal(dbl, -9223372036854775808.0);
  LLVMValueRef hi = LLVMConstReal(dbl, 9223372036854775808.0);
  LLVMValueRef ge_lo =
      LLVMBuildFCmp(g->builder, LLVMRealOGE, val, lo, "f2i.lo");
  LLVMValueRef lt_hi =
      LLVMBuildFCmp(g->builder, LLVMRealOLT, val, hi, "f2i.hi");
  LLVMValueRef in_range = LLVMBuildAnd(g->builder, ge_lo, lt_hi, "f2i.in");
  LLVMBasicBlockRef cur_bb = LLVMGetInsertBlock(g->builder);
  LLVMValueRef cur_fn = cur_bb ? LLVMGetBasicBlockParent(cur_bb) : NULL;
  if (g->runtime_checks && cur_fn && cur_fn == g->current_fn && loc.line > 0 &&
      !arm_mask) {
    LLVMValueRef bad = LLVMBuildNot(g->builder, in_range, "f2i.bad");
    emit_runtime_check(g, bad, loc,
                       "value is outside the range of the target type");
  }
  /* clamp：域内值正常转，域外/NaN
   * 归一化（上越界→INT64_MAX、下越界→INT64_MIN、NaN→0） */
  LLVMTypeRef i64t = LLVMInt64TypeInContext(g->ctx);
  LLVMValueRef safe_f = LLVMBuildSelect(g->builder, in_range, val,
                                        LLVMConstReal(dbl, 0.0), "f2i.safe_f");
  LLVMValueRef converted = LLVMBuildFPToSI(g->builder, safe_f, i64t, "f2i.val");
  LLVMValueRef ge_hi =
      LLVMBuildFCmp(g->builder, LLVMRealOGE, val, hi, "f2i.chi");
  LLVMValueRef lt_lo =
      LLVMBuildFCmp(g->builder, LLVMRealOLT, val, lo, "f2i.clo");
  LLVMValueRef clamped = LLVMBuildSelect(
      g->builder, ge_hi, LLVMConstInt(i64t, INT64_MAX, 1),
      LLVMBuildSelect(g->builder, lt_lo, LLVMConstInt(i64t, INT64_MIN, 1),
                      converted, "f2i.clo"),
      "f2i.chi");
  unsigned tw = LLVMGetIntTypeWidth(target);
  if (tw < 64 && tw > 1) {
    int64_t tmin = -((int64_t)1 << (tw - 1));
    int64_t tmax = ((int64_t)1 << (tw - 1)) - 1;
    LLVMValueRef lo_t = LLVMConstInt(i64t, (uint64_t)tmin, 1);
    LLVMValueRef hi_t = LLVMConstInt(i64t, (uint64_t)tmax, 1);
    LLVMValueRef below =
        zan_icmp(g->builder, LLVMIntSLT, clamped, lo_t, "f2i.tlo");
    LLVMValueRef above =
        zan_icmp(g->builder, LLVMIntSGT, clamped, hi_t, "f2i.thi");
    /* checked 上下文：目标位宽域外必须抛 OverflowException（与整型窄化
     * 强转同口径），不能在 unchecked 的饱和值上静默继续。 */
    if (g->irgen_checked_depth > 0) {
      LLVMValueRef ovf = LLVMBuildOr(g->builder, below, above, "f2i.tovf");
      emit_runtime_check(g, ovf, loc, "integer overflow in checked operation");
    }
    LLVMValueRef hi_sel =
        LLVMBuildSelect(g->builder, above, hi_t, clamped, "f2i.thi.sel");
    clamped = LLVMBuildSelect(g->builder, below, lo_t, hi_sel, "f2i.tclamp");
  }
  if (tw < 64)
    return LLVMBuildTrunc(g->builder, clamped, target, "f2i.trunc");
  return clamped;
}

static void emit_string_null_report(zan_irgen_t *g, LLVMValueRef payload,
                                    zan_loc_t loc) {
  if (!g->rt_guard_split) {
    char buf[160];
    const char *file0 = loc_site_file(g, loc);
    if (g->hide_diagnostics) {
      snprintf(buf, sizeof(buf),
               "%s: runtime error: null reference where a string/byte "
               "buffer is required (length probe)\n",
               file0);
    } else {
      snprintf(buf, sizeof(buf),
               "%s:%u:%u: runtime error: null reference where a string/byte "
               "buffer is required (length probe)\n",
               file0, loc.line, loc.col);
    }
    emit_guard_report_merged(g, zan_irgen_intern_string(g, buf));
    return;
  }
  const char *file = loc_site_file(g, loc);
  LLVMValueRef file_gv = zan_irgen_intern_string(g, file);
  LLVMValueRef msg_gv = zan_irgen_intern_string(
      g,
      "null reference where a string/byte buffer is required (length probe)\n");
  uint32_t line_arg = g->hide_diagnostics ? 0 : loc.line;
  uint32_t col_arg = g->hide_diagnostics ? 0 : loc.col;
  emit_guard_report3(g, file_gv, line_arg, col_arg, msg_gv);
}
LLVMValueRef emit_index_i64(zan_irgen_t *g, LLVMValueRef value,
                            const char *name) {
  LLVMTypeRef i64 = LLVMInt64TypeInContext(g->ctx);
  LLVMTypeKind kind = LLVMGetTypeKind(LLVMTypeOf(value));
  if (kind != LLVMIntegerTypeKind)
    return value;
  unsigned width = LLVMGetIntTypeWidth(LLVMTypeOf(value));
  if (width < 64)
    return LLVMBuildSExt(g->builder, value, i64, name);
  if (width > 64)
    return LLVMBuildTrunc(g->builder, value, i64, name);
  return value;
}
LLVMValueRef emit_index_range_check(zan_irgen_t *g, LLVMValueRef index,
                                    LLVMValueRef length, bool allow_end,
                                    zan_loc_t loc, const char *kind) {
  if (!g->runtime_checks || !g->current_fn)
    return NULL;
  index = emit_index_i64(g, index, "idx.i64");
  length = emit_index_i64(g, length, "len.i64");
  /* 容器长度恒满足 0 <= length <= INT64_MAX：
   * (uint64_t)index >= (uint64_t)length 等价于 index < 0 || index >= length，
   * 单条无符号比较匹配 LLVM SCEV/IndVarSimplify 边界检查外提模式。 */
  LLVMIntPredicate pred = allow_end ? LLVMIntUGT : LLVMIntUGE;
  LLVMValueRef bad = zan_icmp(g->builder, pred, index, length, "idx.bad");
  char msg[96];
  snprintf(msg, sizeof(msg), "%s index out of bounds", kind ? kind : "array");
  emit_runtime_check(g, bad, loc, msg);
  return bad;
}
LLVMValueRef emit_index_bounds_check(zan_irgen_t *g, LLVMValueRef index,
                                     LLVMValueRef length, zan_loc_t loc,
                                     const char *kind) {
  return emit_index_range_check(g, index, length, false, loc, kind);
}

/* A507 越界写保护（TASKS.md）：与 emit_index_range_check 同一谓词，但把
 * "坏"标志返回给调用方——store 位点用它做 cond_br 跳过写入。曾
 * `a[9]=99` 诊断照发后仍钳位落进槽 0（静默覆盖 a[0]）。 */
LLVMValueRef emit_index_oob_pred(zan_irgen_t *g, LLVMValueRef index,
                                 LLVMValueRef length) {
  LLVMTypeRef i1 = LLVMInt1TypeInContext(g->ctx);
  if (!g->runtime_checks || !g->current_fn)
    return LLVMConstInt(i1, 0, 0);
  if (LLVMGetTypeKind(LLVMTypeOf(index)) != LLVMIntegerTypeKind ||
      LLVMGetTypeKind(LLVMTypeOf(length)) != LLVMIntegerTypeKind)
    return LLVMConstInt(i1, 0, 0);
  index = emit_index_i64(g, index, "oob.idx");
  length = emit_index_i64(g, length, "oob.len");
  return zan_icmp(g->builder, LLVMIntUGE, index, length, "oob.bad");
}

/* 越界写位点协议：split 在诊断之后切控制流（oob → end，否则 → do 块），
 * 调用方把 store（连着配套的 retain/release）发射在 do 块里，finish 收口。
 * end_bb 为 NULL 表示谓词恒假/检查关闭，store 照旧直落。 */
void emit_oob_store_split(zan_irgen_t *g, LLVMValueRef oob,
                          LLVMBasicBlockRef *do_bb, LLVMBasicBlockRef *end_bb) {
  *do_bb = NULL;
  *end_bb = NULL;
  if (!g->runtime_checks || !g->current_fn)
    return;
  if (!oob || (LLVMIsConstant(oob) && LLVMConstIntGetZExtValue(oob) == 0))
    return; /* 恒假：不切块 */
  LLVMValueRef fn = LLVMGetBasicBlockParent(LLVMGetInsertBlock(g->builder));
  *do_bb = LLVMAppendBasicBlockInContext(g->ctx, fn, "sto.do");
  *end_bb = LLVMAppendBasicBlockInContext(g->ctx, fn, "sto.end");
  zan_set_branch_weights(g, LLVMBuildCondBr(g->builder, oob, *end_bb, *do_bb),
                         1, 2000);
  LLVMPositionBuilderAtEnd(g->builder, *do_bb);
}
void emit_oob_store_finish(zan_irgen_t *g, LLVMBasicBlockRef do_bb,
                           LLVMBasicBlockRef end_bb) {
  if (!end_bb)
    return;
  (void)do_bb;
  LLVMBuildBr(g->builder, end_bb);
  LLVMPositionBuilderAtEnd(g->builder, end_bb);
}
LLVMValueRef emit_index_safe_check(zan_irgen_t *g, LLVMValueRef index,
                                   LLVMValueRef length, bool allow_end,
                                   zan_loc_t loc, const char *kind) {
  if (!g->runtime_checks || !g->current_fn)
    return index;
  LLVMValueRef bad =
      emit_index_range_check(g, index, length, allow_end, loc, kind);
  if (LLVMGetTypeKind(LLVMTypeOf(index)) != LLVMIntegerTypeKind || !bad)
    return index;
  return LLVMBuildSelect(g->builder, bad,
                         LLVMConstInt(LLVMTypeOf(index), 0, 0), index,
                         "safeidx.ok");
}
LLVMValueRef emit_index_safe_bounds(zan_irgen_t *g, LLVMValueRef index,
                                    LLVMValueRef length, zan_loc_t loc,
                                    const char *kind) {
  return emit_index_safe_check(g, index, length, false, loc, kind);
}
LLVMValueRef emit_string_base_guard(zan_irgen_t *g, LLVMValueRef payload,
                                    zan_loc_t loc) {
  if (!g->runtime_checks || !g->current_fn)
    return payload;
  if (LLVMGetTypeKind(LLVMTypeOf(payload)) != LLVMPointerTypeKind)
    return payload;
  LLVMValueRef fn = LLVMGetBasicBlockParent(LLVMGetInsertBlock(g->builder));
  if (!fn)
    return payload;
  LLVMValueRef isnull =
      zan_icmp(g->builder, LLVMIntEQ, payload,
               LLVMConstNull(LLVMTypeOf(payload)), "strbase.null");
  LLVMBasicBlockRef fast_bb = LLVMGetInsertBlock(g->builder);
  LLVMBasicBlockRef slow_bb =
      LLVMAppendBasicBlockInContext(g->ctx, fn, "strbase.null");
  LLVMBasicBlockRef done_bb =
      LLVMAppendBasicBlockInContext(g->ctx, fn, "strbase.done");
  LLVMBuildCondBr(g->builder, isnull, slow_bb, done_bb);
  LLVMPositionBuilderAtEnd(g->builder, slow_bb);
  emit_runtime_check(
      g, isnull, loc,
      "null reference where a string/byte buffer is required (element access)");
  LLVMValueRef scratch = emit_soft_scratch_cached(g);
  scratch = LLVMBuildBitCast(g->builder, scratch, LLVMTypeOf(payload),
                             "soft.scratch.bc");
  LLVMBasicBlockRef slow_end = LLVMGetInsertBlock(g->builder);
  LLVMBuildBr(g->builder, done_bb);
  LLVMPositionBuilderAtEnd(g->builder, done_bb);
  LLVMValueRef phi =
      LLVMBuildPhi(g->builder, LLVMTypeOf(payload), "strbase.phi");
  LLVMValueRef vals[2] = {payload, scratch};
  LLVMBasicBlockRef bbs[2] = {fast_bb, slow_end};
  LLVMAddIncoming(phi, vals, bbs, 2);
  return phi;
}

/* 软失败暂存区只在真的遇到空引用时才用到。曾在函数入口无条件取一次（入口
 * 缓存），递归/热调用函数每次进入都白付一次运行时调用（对象树基准 ~3% 采样）。
 * 现在只在冷的空值分支里就地调用，并标记 cold/nounwind 防止优化器反向提升。 */
static LLVMValueRef emit_soft_scratch_cached(zan_irgen_t *g) {
  LLVMTypeRef i8p = LLVMPointerType(LLVMInt8TypeInContext(g->ctx), 0);
  LLVMTypeRef fn_ty = LLVMFunctionType(i8p, NULL, 0, 0);
  LLVMValueRef sf = LLVMGetNamedFunction(g->mod, "zan_rt_soft_scratch");
  if (!sf) {
    sf = LLVMAddFunction(g->mod, "zan_rt_soft_scratch", fn_ty);
    guard_add_attr(g, sf, "cold");
    guard_add_attr(g, sf, "nounwind");
    guard_add_attr(g, sf, "willreturn");
    unsigned mk = LLVMGetEnumAttributeKindForName("memory", 6);
    if (mk)
      LLVMAddAttributeAtIndex(sf, LLVMAttributeFunctionIndex,
                              LLVMCreateEnumAttribute(g->ctx, mk, 0x0Cu));
  }
  return zan_call2(g->builder, fn_ty, sf, NULL, 0, "soft.scratch");
}
LLVMValueRef emit_soft_base_select(zan_irgen_t *g, LLVMValueRef base,
                                   LLVMValueRef isnull, zan_loc_t loc);
LLVMValueRef emit_string_elem_guard(zan_irgen_t *g, LLVMValueRef payload,
                                    LLVMValueRef index, zan_loc_t loc,
                                    LLVMValueRef *arr_ptr_out) {
  if (!g->runtime_checks || !g->current_fn)
    return index;
  LLVMValueRef isnull =
      zan_icmp(g->builder, LLVMIntEQ, payload,
               LLVMConstNull(LLVMTypeOf(payload)), "stridx.null");
  emit_runtime_check(
      g, isnull, loc,
      "null reference where a string/byte buffer is required (element access)");
  payload = emit_soft_base_select(g, payload, isnull, loc);
  if (arr_ptr_out)
    *arr_ptr_out = payload;
  LLVMValueRef unsafe = isnull;
  if (LLVMGetTypeKind(LLVMTypeOf(index)) != LLVMIntegerTypeKind)
    return index;
  LLVMTypeRef i64 = LLVMInt64TypeInContext(g->ctx);
  LLVMValueRef idx = emit_index_i64(g, index, "stridx.i64");
  LLVMValueRef neg = zan_icmp(g->builder, LLVMIntSLT, idx,
                              LLVMConstInt(i64, 0, 0), "stridx.neg");
  emit_runtime_check(g, neg, loc, "string index out of bounds");
  unsafe = LLVMBuildOr(g->builder, unsafe, neg, "stridx.unsafe");
  return LLVMBuildSelect(g->builder, unsafe,
                         LLVMConstInt(LLVMTypeOf(idx), 0, 0), idx,
                         "stridx.safe");
}
LLVMValueRef emit_soft_base_select(zan_irgen_t *g, LLVMValueRef base,
                                   LLVMValueRef isnull, zan_loc_t loc) {
  if (!g->runtime_checks || !g->current_fn)
    return base;
  if (LLVMGetTypeKind(LLVMTypeOf(base)) != LLVMPointerTypeKind)
    return base;
  LLVMValueRef fn = LLVMGetBasicBlockParent(LLVMGetInsertBlock(g->builder));
  if (!fn)
    return base;
  (void)loc;
  LLVMBasicBlockRef fast_bb = LLVMGetInsertBlock(g->builder);
  LLVMBasicBlockRef slow_bb =
      LLVMAppendBasicBlockInContext(g->ctx, fn, "soft.null");
  LLVMBasicBlockRef done_bb =
      LLVMAppendBasicBlockInContext(g->ctx, fn, "soft.done");
  LLVMBuildCondBr(g->builder, isnull, slow_bb, done_bb);
  LLVMPositionBuilderAtEnd(g->builder, slow_bb);
  LLVMValueRef scratch = LLVMBuildBitCast(
      g->builder, emit_soft_scratch_cached(g), LLVMTypeOf(base), "soft.scratch.bc");
  LLVMBasicBlockRef slow_end = LLVMGetInsertBlock(g->builder);
  LLVMBuildBr(g->builder, done_bb);
  LLVMPositionBuilderAtEnd(g->builder, done_bb);
  LLVMValueRef phi = LLVMBuildPhi(g->builder, LLVMTypeOf(base), "soft.base");
  LLVMValueRef vals[2] = {base, scratch};
  LLVMBasicBlockRef bbs[2] = {fast_bb, slow_end};
  LLVMAddIncoming(phi, vals, bbs, 2);
  return phi;
}

/* Array flavour of emit_soft_base_select: a null array continues on the
 * scratch's empty array (count 0, zero element bytes; ZAN_SOFT_ARR_BASE_OFF in
 * zan_abi.h), so its Length is 0 and every index is out of range. The object
 * scratch cannot serve: its [-16] word carries the object rc, which reads as a
 * 2^62 array count. */
LLVMValueRef emit_soft_array_base_select(zan_irgen_t *g, LLVMValueRef base, LLVMValueRef isnull) {
    if (!g->runtime_checks || !g->current_fn) return base;
    if (LLVMGetTypeKind(LLVMTypeOf(base)) != LLVMPointerTypeKind) return base;
    LLVMValueRef fn = LLVMGetBasicBlockParent(LLVMGetInsertBlock(g->builder));
    if (!fn) return base;
    LLVMBasicBlockRef fast_bb = LLVMGetInsertBlock(g->builder);
    LLVMBasicBlockRef slow_bb = LLVMAppendBasicBlockInContext(g->ctx, fn, "soft.nullarr");
    LLVMBasicBlockRef done_bb = LLVMAppendBasicBlockInContext(g->ctx, fn, "soft.arrdone");
    LLVMBuildCondBr(g->builder, isnull, slow_bb, done_bb);
    LLVMPositionBuilderAtEnd(g->builder, slow_bb);
    LLVMValueRef off = LLVMConstInt(LLVMInt64TypeInContext(g->ctx),
                                    (unsigned long long)(long long)ZAN_SOFT_ARR_BASE_OFF, 1);
    LLVMValueRef arr = LLVMBuildGEP2(g->builder, LLVMInt8TypeInContext(g->ctx),
                                     emit_soft_scratch_cached(g), &off, 1, "soft.arr");
    arr = LLVMBuildBitCast(g->builder, arr, LLVMTypeOf(base), "soft.arr.bc");
    LLVMBasicBlockRef slow_end = LLVMGetInsertBlock(g->builder);
    LLVMBuildBr(g->builder, done_bb);
    LLVMPositionBuilderAtEnd(g->builder, done_bb);
    LLVMValueRef phi = LLVMBuildPhi(g->builder, LLVMTypeOf(base), "soft.arrbase");
    LLVMValueRef vals[2] = {base, arr};
    LLVMBasicBlockRef bbs[2] = {fast_bb, slow_end};
    LLVMAddIncoming(phi, vals, bbs, 2);
    return phi;
}

/* Null guard for an array about to be indexed, read or written: try ->
 * NullReferenceException; outside a try report once and continue on the
 * empty scratch array (stores then fall out of range and are skipped). */
LLVMValueRef emit_array_null_guard(zan_irgen_t *g, LLVMValueRef arr, zan_loc_t loc,
                                   const char *msg) {
    if (!g->runtime_checks || !g->current_fn || !arr) return arr;
    if (LLVMGetTypeKind(LLVMTypeOf(arr)) != LLVMPointerTypeKind) return arr;
    LLVMValueRef isnull = LLVMBuildIsNull(g->builder, arr, "arr.null");
    emit_runtime_check(g, isnull, loc, msg);
    return emit_soft_array_base_select(g, arr, isnull);
}

/* Outlined-helper context: the null report reads file/line/col from the
 * helper's parameters instead of baking the call site's constants. */
typedef struct {
    LLVMValueRef file, line, col;
} strlen_site_args_t;

static LLVMValueRef emit_string_len_inline(zan_irgen_t *g, LLVMValueRef payload, int array_count,
                                           zan_loc_t loc, const strlen_site_args_t *site);

/* String length used to expand inline at every use: a null check, a header
 * page-readability check, the cached-length probe, the array-count path, a
 * strlen slow path that stamps the cache, a foreign-pointer path and a guard
 * report -- ~30 instructions in 10 blocks. A 1200-line method with heavy
 * string building reached 85k IR instructions, and LLVM's time and memory
 * follow IR size. Emit one call to a shared internal helper per use instead;
 * the optimizer still inlines it where that pays off. */
static void tag_strlen_fn_attrs(zan_irgen_t *g, LLVMValueRef fn, bool is_slow) {
  guard_add_attr(g, fn, "nounwind");
  guard_add_attr(g, fn, is_slow ? "noinline" : "inlinehint");
  if (is_slow)
    guard_add_attr(g, fn, "cold");
  unsigned mk = LLVMGetEnumAttributeKindForName("memory", 6);
  if (mk) {
    /* argmem: read (0x01) + inaccessiblemem: readwrite (0x0C) = 0x0D when
     * runtime_checks may call zan_rt_guard_fail3/zan_rt_hdr_readable;
     * otherwise pure argmem: read (0x01). */
    uint64_t mem_bits = g->runtime_checks ? 0x0Du : 0x01u;
    LLVMAddAttributeAtIndex(fn, LLVMAttributeFunctionIndex,
                            LLVMCreateEnumAttribute(g->ctx, mk, mem_bits));
  }
  unsigned nc = LLVMGetEnumAttributeKindForName("nocapture", 9);
  if (nc)
    LLVMAddAttributeAtIndex(fn, 1, LLVMCreateEnumAttribute(g->ctx, nc, 0));
}

static LLVMValueRef get_string_len_slow_helper(zan_irgen_t *g, int array_count) {
  const char *name =
      array_count ? "__zan_str_len_arr_slow" : "__zan_str_len_slow";
  LLVMValueRef fn = LLVMGetNamedFunction(g->mod, name);
  if (fn)
    return fn;
  LLVMTypeRef i8p = LLVMPointerType(LLVMInt8TypeInContext(g->ctx), 0);
  LLVMTypeRef i32t = LLVMInt32TypeInContext(g->ctx);
  LLVMTypeRef i64 = LLVMInt64TypeInContext(g->ctx);
  LLVMTypeRef fty =
      LLVMFunctionType(i64, (LLVMTypeRef[]){i8p, i8p, i32t, i32t}, 4, 0);
  fn = LLVMAddFunction(g->mod, name, fty);
  LLVMSetLinkage(fn, LLVMInternalLinkage);
  LLVMSetFunctionCallConv(fn, LLVMFastCallConv);
  tag_strlen_fn_attrs(g, fn, true);
  LLVMBasicBlockRef saved_bb = LLVMGetInsertBlock(g->builder);
  LLVMValueRef saved_fn = g->current_fn;
  g->current_fn = fn;
  LLVMPositionBuilderAtEnd(g->builder,
                           LLVMAppendBasicBlockInContext(g->ctx, fn, "entry"));
  strlen_site_args_t site = {LLVMGetParam(fn, 1), LLVMGetParam(fn, 2),
                             LLVMGetParam(fn, 3)};
  LLVMValueRef len = emit_string_len_inline(g, LLVMGetParam(fn, 0), array_count,
                                            zan_loc(0, 0, 0, 0), &site);
  LLVMBuildRet(g->builder, len);
  g->current_fn = saved_fn;
  if (saved_bb)
    LLVMPositionBuilderAtEnd(g->builder, saved_bb);
  return fn;
}

/* The helper is split in two: a tiny entry (null / header-readable / cached
 * length probe, ~8 instructions) that LLVM inlines at hot sites, and the
 * full body (array count, strlen, foreign pointer, null report) kept out of
 * line. */
static LLVMValueRef get_string_len_helper(zan_irgen_t *g, int array_count) {
    const char *name = array_count ? "__zan_str_len_arr" : "__zan_str_len";
    LLVMValueRef fn = LLVMGetNamedFunction(g->mod, name);
    if (fn) return fn;
    LLVMTypeRef i8 = LLVMInt8TypeInContext(g->ctx);
    LLVMTypeRef i8p = LLVMPointerType(i8, 0);
    LLVMTypeRef i32t = LLVMInt32TypeInContext(g->ctx);
    LLVMTypeRef i64 = LLVMInt64TypeInContext(g->ctx);
    LLVMTypeRef fty = LLVMFunctionType(i64, (LLVMTypeRef[]){i8p, i8p, i32t, i32t}, 4, 0);
    fn = LLVMAddFunction(g->mod, name, fty);
    LLVMSetLinkage(fn, LLVMInternalLinkage);
    LLVMSetFunctionCallConv(fn, LLVMFastCallConv);
    tag_strlen_fn_attrs(g, fn, false);
    LLVMValueRef slow_fn = get_string_len_slow_helper(g, array_count);
    LLVMBasicBlockRef saved_bb = LLVMGetInsertBlock(g->builder);
    LLVMValueRef saved_fn = g->current_fn;
    g->current_fn = fn;
    LLVMBasicBlockRef entry = LLVMAppendBasicBlockInContext(g->ctx, fn, "entry");
    LLVMBasicBlockRef probe = LLVMAppendBasicBlockInContext(g->ctx, fn, "probe");
    LLVMBasicBlockRef fast_ret = LLVMAppendBasicBlockInContext(g->ctx, fn, "fast.ret");
    LLVMBasicBlockRef slow = LLVMAppendBasicBlockInContext(g->ctx, fn, "slow");
    LLVMPositionBuilderAtEnd(g->builder, entry);
    LLVMValueRef payload = LLVMGetParam(fn, 0);
    LLVMValueRef nonnull = zan_icmp(g->builder, LLVMIntNE, payload,
                                    LLVMConstNull(i8p), "nn");
    LLVMValueRef addr = LLVMBuildPtrToInt(g->builder, payload, i64, "addr");
    LLVMValueRef samepage = zan_icmp(
        g->builder, LLVMIntNE,
        zan_and(g->builder, addr, LLVMConstInt(i64, 4080, 0), "pgoff"),
        LLVMConstInt(i64, 0, 0), "samepg");
    LLVMValueRef br0 = LLVMBuildCondBr(
        g->builder, zan_and(g->builder, nonnull, samepage, "canprobe"),
        probe, slow);
    zan_set_branch_weights(g, br0, 2000, 1);

    LLVMPositionBuilderAtEnd(g->builder, probe);
    LLVMValueRef word = LLVMBuildLoad2(
        g->builder, i64, zan_hdr_word_ptr(g, g->builder, payload, "hdrp"),
        "hdr");
    /* 长度在 [-12]（docs/OBJECT_LAYOUT.md），标签在头字高 32 位 */
    LLVMValueRef cached = LLVMBuildZExt(
        g->builder,
        LLVMBuildLoad2(g->builder, i32t,
                       zan_str_len_ptr(g, g->builder, payload, "lenp"), "len32"),
        i64, "cached");
    LLVMValueRef is_str = zan_hdr_is_string(g, word, "isstr");
    LLVMValueRef measured = zan_icmp(
        g->builder, LLVMIntNE, cached,
        LLVMConstInt(i64, ZAN_STR_LEN_UNKNOWN, 0), "measured");
    LLVMValueRef br1 = LLVMBuildCondBr(
        g->builder, zan_and(g->builder, is_str, measured, "known"),
        fast_ret, slow);
    zan_set_branch_weights(g, br1, 2000, 1);

    LLVMPositionBuilderAtEnd(g->builder, fast_ret);
    LLVMBuildRet(g->builder, cached);

    LLVMPositionBuilderAtEnd(g->builder, slow);
    LLVMValueRef sargs[4] = {payload, LLVMGetParam(fn, 1), LLVMGetParam(fn, 2),
                             LLVMGetParam(fn, 3)};
    LLVMValueRef slen = zan_call2(g->builder, fty, slow_fn, sargs, 4, "slen");
    LLVMSetInstructionCallConv(slen, LLVMFastCallConv);
    LLVMSetTailCall(slen, 1);
    LLVMBuildRet(g->builder, slen);

    g->current_fn = saved_fn;
    if (saved_bb) LLVMPositionBuilderAtEnd(g->builder, saved_bb);
    return fn;
}

static LLVMValueRef emit_string_len_ex(zan_irgen_t *g, LLVMValueRef payload,
                                      int array_count, zan_loc_t loc) {
  if (LLVMGetTypeKind(LLVMTypeOf(payload)) != LLVMPointerTypeKind ||
      !g->rt_guard_split || !g->current_fn || getenv("ZAN_INLINE_STRLEN"))
    return emit_string_len_inline(g, payload, array_count, loc, NULL);
  LLVMTypeRef i8p = LLVMPointerType(LLVMInt8TypeInContext(g->ctx), 0);
  LLVMTypeRef i32t = LLVMInt32TypeInContext(g->ctx);
  LLVMValueRef fn = get_string_len_helper(g, array_count);
  LLVMValueRef file = g->runtime_checks
                          ? zan_irgen_intern_string(g, loc_site_file(g, loc))
                          : LLVMConstNull(i8p);
  unsigned line = g->hide_diagnostics ? 0 : loc.line;
  unsigned col = g->hide_diagnostics ? 0 : loc.col;
  LLVMValueRef args[4] = {LLVMBuildBitCast(g->builder, payload, i8p, "strlen.p"),
                          file, LLVMConstInt(i32t, line, 0),
                          LLVMConstInt(i32t, col, 0)};
  LLVMValueRef r =
      zan_call2(g->builder, LLVMGlobalGetValueType(fn), fn, args, 4, "strbuf.len");
  LLVMSetInstructionCallConv(r, LLVMFastCallConv);
  return r;
}

static LLVMValueRef emit_string_len_inline(zan_irgen_t *g, LLVMValueRef payload,
                                           int array_count, zan_loc_t loc,
                                           const strlen_site_args_t *site) {
  LLVMTypeRef i8 = LLVMInt8TypeInContext(g->ctx);
  LLVMTypeRef i8p = LLVMPointerType(i8, 0);
  LLVMTypeRef i64 = LLVMInt64TypeInContext(g->ctx);
  LLVMTypeRef i64p = LLVMPointerType(i64, 0);
  LLVMTypeRef strlen_ty = LLVMFunctionType(i64, (LLVMTypeRef[]){i8p}, 1, 0);
  if (LLVMGetTypeKind(LLVMTypeOf(payload)) != LLVMPointerTypeKind)
    return zan_call2(g->builder, strlen_ty, g->fn_strlen, &payload, 1,
                     "strbuf.strlen");

  LLVMBasicBlockRef entry_bb = LLVMGetInsertBlock(g->builder);
  LLVMValueRef fn = LLVMGetBasicBlockParent(entry_bb);
  LLVMBasicBlockRef probe_bb =
      LLVMAppendBasicBlockInContext(g->ctx, fn, "strbuf.probe");
  LLVMBasicBlockRef arr_bb =
      array_count ? LLVMAppendBasicBlockInContext(g->ctx, fn, "strbuf.arr")
                  : NULL;
  LLVMBasicBlockRef slow_bb =
      LLVMAppendBasicBlockInContext(g->ctx, fn, "strbuf.slow");
  LLVMBasicBlockRef raw_bb =
      LLVMAppendBasicBlockInContext(g->ctx, fn, "strbuf.raw");
  LLVMBasicBlockRef done_bb =
      LLVMAppendBasicBlockInContext(g->ctx, fn, "strbuf.done");

  LLVMValueRef hdr_ptr = LLVMBuildGEP2(
      g->builder, i8, payload,
      &(LLVMValueRef){LLVMConstInt(i64, (uint64_t)ZAN_HDR_WORD_OFF, 1)}, 1,
      "strbuf.hdrp");
  LLVMValueRef probe_ok =
      zan_icmp(g->builder, LLVMIntNE, payload,
               LLVMConstNull(LLVMTypeOf(payload)), "strbuf.nonnull");
  /* 非空但头字不可读（外来指针贴页首）：不探测、不盖戳，直接 strlen */
  LLVMBasicBlockRef chk_bb =
      LLVMAppendBasicBlockInContext(g->ctx, fn, "strbuf.hdrchk");
  LLVMValueRef nn_br = LLVMBuildCondBr(g->builder, probe_ok, chk_bb, raw_bb);
  zan_set_branch_weights(g, nn_br, 2000, 1);
  LLVMPositionBuilderAtEnd(g->builder, chk_bb);
  LLVMBasicBlockRef foreign_bb = NULL;
  LLVMValueRef foreign_len = NULL;
  LLVMValueRef read_ok = zan_hdr_read_ok(g, payload);
  if (read_ok) {
    foreign_bb = LLVMAppendBasicBlockInContext(g->ctx, fn, "strbuf.foreign");
    LLVMValueRef rok_br = LLVMBuildCondBr(g->builder, read_ok, probe_bb, foreign_bb);
    zan_set_branch_weights(g, rok_br, 2000, 1);
    LLVMPositionBuilderAtEnd(g->builder, foreign_bb);
    foreign_len = zan_call2(g->builder, strlen_ty, g->fn_strlen, &payload, 1,
                            "strbuf.foreignlen");
    LLVMBuildBr(g->builder, done_bb);
  } else {
    LLVMBuildBr(g->builder, probe_bb);
  }

  LLVMPositionBuilderAtEnd(g->builder, probe_bb);
  LLVMValueRef hdr_iptr =
      LLVMBuildBitCast(g->builder, hdr_ptr, i64p, "strbuf.hdrip");
  LLVMValueRef word = LLVMBuildLoad2(g->builder, i64, hdr_iptr, "strbuf.hdr");
  LLVMValueRef is_str = zan_hdr_is_string(g, word, "strbuf.isstr");
  LLVMTypeRef i32 = LLVMInt32TypeInContext(g->ctx);
  LLVMValueRef len_ptr = zan_str_len_ptr(g, g->builder, payload, "strbuf.lenp");
  LLVMValueRef cached = LLVMBuildZExt(
      g->builder, LLVMBuildLoad2(g->builder, i32, len_ptr, "strbuf.len32"), i64,
      "strbuf.cached");
  LLVMValueRef measured =
      zan_icmp(g->builder, LLVMIntNE, cached,
               LLVMConstInt(i64, ZAN_STR_LEN_UNKNOWN, 0), "strbuf.measured");
  LLVMValueRef known = zan_and(g->builder, is_str, measured, "strbuf.known");
  LLVMValueRef kn_br = LLVMBuildCondBr(g->builder, known, done_bb, arr_bb ? arr_bb : slow_bb);
  zan_set_branch_weights(g, kn_br, 2000, 1);

  LLVMValueRef count = NULL;
  LLVMValueRef phi_raw = NULL;
  LLVMBasicBlockRef phi_raw_pred = NULL;
  if (arr_bb) {
    LLVMBasicBlockRef arr_test_bb = arr_bb;
    arr_bb = LLVMAppendBasicBlockInContext(g->ctx, fn, "strbuf.arrcount");
    LLVMPositionBuilderAtEnd(g->builder, arr_test_bb);
    LLVMValueRef is_array =
        zan_icmp(g->builder, LLVMIntEQ, word,
                 LLVMConstInt(i64, ZAN_ARRAY_MAGIC, 0), "strbuf.isarr");
    LLVMBuildCondBr(g->builder, is_array, arr_bb, slow_bb);
    LLVMPositionBuilderAtEnd(g->builder, arr_bb);
    LLVMValueRef cnt_ptr = LLVMBuildGEP2(
        g->builder, i8, payload,
        &(LLVMValueRef){LLVMConstInt(i64, (uint64_t)ZAN_ARR_COUNT_OFF, 1)}, 1,
        "strbuf.countp");
    count = LLVMBuildLoad2(
        g->builder, i64,
        LLVMBuildBitCast(g->builder, cnt_ptr, i64p, "strbuf.countip"),
        "strbuf.count");
    LLVMBuildBr(g->builder, done_bb);
  }

  LLVMPositionBuilderAtEnd(g->builder, slow_bb);
  LLVMValueRef string_len = zan_call2(g->builder, strlen_ty, g->fn_strlen,
                                      &payload, 1, "strbuf.strlen");
  LLVMBuildBr(g->builder, done_bb);

  LLVMPositionBuilderAtEnd(g->builder, raw_bb);
  if (g->runtime_checks) {
    if (site) {
      LLVMTypeRef i32t = LLVMInt32TypeInContext(g->ctx);
      LLVMTypeRef fail_ty = LLVMFunctionType(LLVMVoidTypeInContext(g->ctx),
                                             (LLVMTypeRef[]){i8p, i32t, i32t, i8p}, 4, 0);
      LLVMValueRef fail_fn = LLVMGetNamedFunction(g->mod, "zan_rt_guard_fail3");
      if (!fail_fn) {
        fail_fn = LLVMAddFunction(g->mod, "zan_rt_guard_fail3", fail_ty);
        guard_add_attr(g, fail_fn, "noinline");
        guard_add_attr(g, fail_fn, "cold");
        guard_add_attr(g, fail_fn, "nounwind");
        unsigned mk = LLVMGetEnumAttributeKindForName("memory", 6);
        if (mk)
          LLVMAddAttributeAtIndex(fail_fn, LLVMAttributeFunctionIndex,
                                  LLVMCreateEnumAttribute(g->ctx, mk, 0x0Du));
      }
      LLVMValueRef msg = zan_irgen_intern_string(
          g, "null reference where a string/byte buffer is required (length probe)\n");
      zan_call2(g->builder, fail_ty, fail_fn,
                (LLVMValueRef[]){site->file, site->line, site->col, msg}, 4, "");
    } else {
      emit_string_null_report(g, payload, loc);
    }
    LLVMBuildBr(g->builder, done_bb);
    phi_raw = LLVMConstInt(i64, 0, 0);
    phi_raw_pred = LLVMGetInsertBlock(g->builder);
  } else {
    phi_raw = zan_call2(g->builder, strlen_ty, g->fn_strlen, &payload, 1,
                        "strbuf.rawlen");
    LLVMBuildBr(g->builder, done_bb);
    phi_raw_pred = raw_bb;
  }
  LLVMPositionBuilderAtEnd(g->builder, done_bb);
  LLVMValueRef phi = LLVMBuildPhi(g->builder, i64, "strbuf.len");
  LLVMAddIncoming(phi, (LLVMValueRef[]){cached},
                  (LLVMBasicBlockRef[]){probe_bb}, 1);
  if (arr_bb)
    LLVMAddIncoming(phi, (LLVMValueRef[]){count}, (LLVMBasicBlockRef[]){arr_bb},
                    1);
  LLVMAddIncoming(phi, (LLVMValueRef[]){string_len},
                  (LLVMBasicBlockRef[]){slow_bb}, 1);
  if (phi_raw)
    LLVMAddIncoming(phi, (LLVMValueRef[]){phi_raw},
                    (LLVMBasicBlockRef[]){phi_raw_pred}, 1);
  if (foreign_bb)
    LLVMAddIncoming(phi, (LLVMValueRef[]){foreign_len},
                    (LLVMBasicBlockRef[]){foreign_bb}, 1);
  return phi;
}
void emit_string_len_invalidate(zan_irgen_t *g, LLVMValueRef payload) {
    if (LLVMGetTypeKind(LLVMTypeOf(payload)) != LLVMPointerTypeKind) return;
    LLVMTypeRef i8 = LLVMInt8TypeInContext(g->ctx);
    LLVMTypeRef i64 = LLVMInt64TypeInContext(g->ctx);
    LLVMTypeRef i64p = LLVMPointerType(i64, 0);
    LLVMBasicBlockRef entry_bb = LLVMGetInsertBlock(g->builder);
    LLVMValueRef fn = LLVMGetBasicBlockParent(entry_bb);
    LLVMBasicBlockRef probe_bb = LLVMAppendBasicBlockInContext(g->ctx, fn, "strinv.probe");
    LLVMBasicBlockRef clear_bb = LLVMAppendBasicBlockInContext(g->ctx, fn, "strinv.clear");
    LLVMBasicBlockRef done_bb = LLVMAppendBasicBlockInContext(g->ctx, fn, "strinv.done");
    LLVMValueRef hdr_ptr = LLVMBuildGEP2(
        g->builder, i8, payload, &(LLVMValueRef){LLVMConstInt(i64, (uint64_t)ZAN_HDR_WORD_OFF, 1)},
        1, "strinv.hdrp");
    LLVMValueRef nonnull = zan_icmp(g->builder, LLVMIntNE, payload,
        LLVMConstNull(LLVMTypeOf(payload)), "strinv.nonnull");
    LLVMBasicBlockRef chk_bb = LLVMAppendBasicBlockInContext(g->ctx, fn, "strinv.hdrchk");
    LLVMBuildCondBr(g->builder, nonnull, chk_bb, done_bb);
    LLVMPositionBuilderAtEnd(g->builder, chk_bb);
    LLVMValueRef read_ok = zan_hdr_read_ok(g, payload);
    if (read_ok) LLVMBuildCondBr(g->builder, read_ok, probe_bb, done_bb);
    else LLVMBuildBr(g->builder, probe_bb);

    LLVMPositionBuilderAtEnd(g->builder, probe_bb);
    LLVMValueRef hdr_iptr = LLVMBuildBitCast(g->builder, hdr_ptr, i64p,
                                             "strinv.hdrip");
    LLVMValueRef word = LLVMBuildLoad2(g->builder, i64, hdr_iptr, "strinv.hdr");
    LLVMTypeRef i32 = LLVMInt32TypeInContext(g->ctx);
    LLVMValueRef len_ptr = zan_str_len_ptr(g, g->builder, payload, "strinv.lenp");
    LLVMValueRef stale = zan_and(
        g->builder, zan_hdr_is_string(g, word, "strinv.isstr"),
        zan_icmp(g->builder, LLVMIntNE, LLVMBuildLoad2(g->builder, i32, len_ptr, "strinv.cached"),
                 LLVMConstInt(i32, ZAN_STR_LEN_UNKNOWN, 0), "strinv.measured"),
        "strinv.stale");
    LLVMBuildCondBr(g->builder, stale, clear_bb, done_bb);

    LLVMPositionBuilderAtEnd(g->builder, clear_bb);
    LLVMTypeRef rc_ty = LLVMInt32TypeInContext(g->ctx);
    LLVMValueRef rc = LLVMBuildLoad2(g->builder, rc_ty,
        zan_rc_ptr(g, g->builder, payload, "strinv.rcp"), "strinv.rc");
    LLVMBasicBlockRef store_bb = LLVMAppendBasicBlockInContext(g->ctx, fn, "strinv.store");
    LLVMBuildCondBr(g->builder,
        zan_icmp(g->builder, LLVMIntNE, rc,
                 LLVMConstInt(rc_ty, ZAN_RC_IMMORTAL, 0),
                 "strinv.writable"),
        store_bb, done_bb);
    LLVMPositionBuilderAtEnd(g->builder, store_bb);
    LLVMBuildStore(g->builder, LLVMConstInt(i32, ZAN_STR_LEN_UNKNOWN, 0), len_ptr);
    LLVMBuildBr(g->builder, done_bb);

  LLVMPositionBuilderAtEnd(g->builder, done_bb);
}
static void emit_string_len_set_inline(zan_irgen_t *g, LLVMValueRef payload,
                                       LLVMValueRef len) {
    LLVMTypeRef i8 = LLVMInt8TypeInContext(g->ctx);
    LLVMTypeRef i64 = LLVMInt64TypeInContext(g->ctx);
    LLVMValueRef fits = zan_and(g->builder,
        zan_icmp(g->builder, LLVMIntULE, len,
                 LLVMConstInt(i64, ZAN_STR_LEN_MASK, 0), "strset.fits32"),
        zan_icmp(g->builder, LLVMIntNE, len,
                 LLVMConstInt(i64, ZAN_STR_LEN_UNKNOWN, 0), "strset.notunk"),
        "strset.ok");
    LLVMTypeRef i32 = LLVMInt32TypeInContext(g->ctx);
    LLVMValueRef half = LLVMBuildSelect(g->builder, fits, len,
        LLVMConstInt(i64, ZAN_STR_LEN_UNKNOWN, 0), "strset.half");
    /* 长度在 [-12]；同时补写 [-4] 的 ZANS 标签（不碰 [-8] 的 rc） */
    LLVMBuildStore(g->builder, LLVMBuildTrunc(g->builder, half, i32, "strset.len32"),
                   zan_str_len_ptr(g, g->builder, payload, "strset.lenp"));
    LLVMValueRef tag_ptr = LLVMBuildGEP2(
        g->builder, i8, payload, &(LLVMValueRef){LLVMConstInt(i64, (uint64_t)ZAN_OBJ_TW_OFF, 1)}, 1,
        "strset.tagp");
    LLVMBuildStore(g->builder, LLVMConstInt(i32, ZAN_STRING_TAG, 0), tag_ptr);
}

static LLVMValueRef get_str_set_hdr_fn(zan_irgen_t *g) {
    LLVMValueRef fn = LLVMGetNamedFunction(g->mod, "__zan_str_set_hdr");
    if (fn) return fn;
    LLVMTypeRef i8ptr = LLVMPointerType(LLVMInt8TypeInContext(g->ctx), 0);
    LLVMTypeRef i64 = LLVMInt64TypeInContext(g->ctx);
    LLVMTypeRef fty = LLVMFunctionType(LLVMVoidTypeInContext(g->ctx),
                                       (LLVMTypeRef[]){i8ptr, i64}, 2, 0);
    fn = LLVMAddFunction(g->mod, "__zan_str_set_hdr", fty);
    LLVMSetLinkage(fn, LLVMInternalLinkage);
    LLVMSetFunctionCallConv(fn, LLVMFastCallConv);
    guard_add_attr(g, fn, "noinline");
    guard_add_attr(g, fn, "nounwind");
    guard_add_attr(g, fn, "willreturn");

    zan_builder_point_t saved = zan_builder_save(g);
    if (g->emit_debug)
        LLVMSetCurrentDebugLocation2(g->builder, NULL);
    g->current_fn = fn;
    LLVMBasicBlockRef entry = LLVMAppendBasicBlockInContext(g->ctx, fn, "entry");
    LLVMPositionBuilderAtEnd(g->builder, entry);
    emit_string_len_set_inline(g, LLVMGetParam(fn, 0), LLVMGetParam(fn, 1));
    LLVMBuildRetVoid(g->builder);
    zan_builder_restore(g, saved);
    return fn;
}

void emit_string_len_set(zan_irgen_t *g, LLVMValueRef payload,
                                LLVMValueRef len) {
    if (g->publish_mode && !LLVMIsConstant(len)) {
        LLVMTypeRef i8ptr = LLVMPointerType(LLVMInt8TypeInContext(g->ctx), 0);
        LLVMTypeRef i64 = LLVMInt64TypeInContext(g->ctx);
        LLVMTypeRef fty = LLVMFunctionType(LLVMVoidTypeInContext(g->ctx),
                                           (LLVMTypeRef[]){i8ptr, i64}, 2, 0);
        LLVMValueRef call = zan_call2(g->builder, fty, get_str_set_hdr_fn(g),
                                      (LLVMValueRef[]){payload, len}, 2, "");
        LLVMSetInstructionCallConv(call, LLVMFastCallConv);
        return;
    }
    emit_string_len_set_inline(g, payload, len);
}
bool sym_declares_extern(zan_symbol_t *sym) {
  if (!sym || !sym->decl || sym->decl->kind != AST_METHOD_DECL)
    return false;
  return zan_ast_method_extern_lib(sym->decl).str != NULL ||
         (sym->decl->method_decl.modifiers & MOD_EXTERN) != 0;
}

static zan_symbol_t *extern_check_callee_sym(zan_irgen_t *g,
                                             zan_ast_node_t *call) {
  zan_ast_node_t *callee = call->call.callee;
  if (!callee)
    return NULL;
  if (callee->kind == AST_IDENTIFIER) {
    if (g->current_type_sym)
      return get_method_sym(g->current_type_sym, callee->ident.name);
    return zan_binder_lookup(g->binder, callee->ident.name);
  }
  if (callee->kind == AST_MEMBER_ACCESS &&
      callee->member.object->kind == AST_IDENTIFIER) {
    zan_symbol_t *cls =
        zan_binder_lookup(g->binder, callee->member.object->ident.name);
    if (cls)
      return get_method_sym(cls, callee->member.name);
  }
  return NULL;
}
void emit_extern_call_len_invalidate(zan_irgen_t *g, LLVMValueRef fn,
                                     LLVMValueRef *args, int argc,
                                     zan_ast_node_t *call,
                                     local_scope_t *locals) {
  if (!fn || !args || argc <= 0 || !call)
    return;
  if (!LLVMIsAFunction(fn))
    return;
  zan_symbol_t *cs = extern_check_callee_sym(g, call);
  if (!sym_declares_extern(cs))
    return;
  int m = call->call.args.count;
  if (m <= 0 || m > argc)
    return;
  for (int i = 0; i < m; i++) {
    LLVMValueRef v = args[argc - m + i];
    if (!v || LLVMGetTypeKind(LLVMTypeOf(v)) != LLVMPointerTypeKind)
      continue;
    if (!is_string_expr(g, call->call.args.items[i], locals))
      continue;
    emit_string_len_invalidate(g, v);
  }
}
LLVMValueRef emit_string_buffer_len(zan_irgen_t *g, LLVMValueRef payload,
                                    zan_loc_t loc) {
  return emit_string_len_ex(g, payload, 1, loc);
}
