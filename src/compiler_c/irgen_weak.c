#include "irgen_internal.h"

#define ZAN_WEAK_BUCKET_COUNT 8192

static LLVMTypeRef weak_i8ptr(zan_irgen_t *g) {
  return LLVMPointerType(LLVMInt8TypeInContext(g->ctx), 0);
}

static LLVMTypeRef weak_slot_type(zan_irgen_t *g) {
  return LLVMPointerType(weak_i8ptr(g), 0);
}

static LLVMTypeRef weak_node_type(zan_irgen_t *g) {
  if (!g->weak_node_type) {
    LLVMTypeRef fields[] = {weak_i8ptr(g), weak_i8ptr(g), weak_slot_type(g)};
    g->weak_node_type = LLVMStructCreateNamed(g->ctx, "zan.weak.node");
    LLVMStructSetBody(g->weak_node_type, fields, 3, 0);
  }
  return g->weak_node_type;
}

static LLVMValueRef weak_bucket_for(zan_irgen_t *g, LLVMValueRef buckets,
                                    LLVMValueRef obj, const char *name) {
  LLVMBuilderRef b = g->builder;
  LLVMTypeRef i64 = LLVMInt64TypeInContext(g->ctx);
  LLVMValueRef addr = LLVMBuildPtrToInt(b, obj, i64, "weak.addr");
  LLVMValueRef shifted =
      LLVMBuildLShr(b, addr, LLVMConstInt(i64, 4, 0), "weak.addr.shift");
  LLVMValueRef mixed = LLVMBuildMul(
      b, shifted, LLVMConstInt(i64, UINT64_C(0x9E3779B97F4A7C15), 0),
      "weak.addr.mix");
  LLVMValueRef index =
      LLVMBuildLShr(b, mixed, LLVMConstInt(i64, 51, 0), "weak.bucket.index");
  index =
      LLVMBuildAnd(b, index, LLVMConstInt(i64, ZAN_WEAK_BUCKET_COUNT - 1, 0),
                   "weak.bucket.mask");
  LLVMTypeRef buckets_t = LLVMArrayType(weak_i8ptr(g), ZAN_WEAK_BUCKET_COUNT);
  LLVMValueRef typed = LLVMBuildBitCast(
      b, buckets, LLVMPointerType(buckets_t, 0), "weak.buckets.typed");
  LLVMValueRef indices[] = {LLVMConstInt(i64, 0, 0), index};
  return LLVMBuildGEP2(b, buckets_t, typed, indices, 2, name);
}

static LLVMValueRef weak_node_field(zan_irgen_t *g, LLVMValueRef node,
                                    unsigned index, const char *name) {
  LLVMTypeRef nt = weak_node_type(g);
  LLVMValueRef np =
      LLVMBuildBitCast(g->builder, node, LLVMPointerType(nt, 0), "weak.node");
  return LLVMBuildStructGEP2(g->builder, nt, np, index, name);
}

static LLVMValueRef weak_atomic_count_add(zan_irgen_t *g, LLVMAtomicRMWBinOp op,
                                          LLVMValueRef value) {
  return LLVMBuildAtomicRMW(g->builder, op, g->weak_count, value,
                            LLVMAtomicOrderingMonotonic, 0);
}

static unsigned weak_ptr_align(zan_irgen_t *g) {
  const char *t = LLVMGetTarget(g->mod);
  if (!t || !t[0])
    t = g->target_triple;
  if (g->target_is_wasm ||
      (t && (strncmp(t, "wasm32", 6) == 0 || strncmp(t, "riscv32", 7) == 0 ||
             strncmp(t, "i386", 4) == 0 || strncmp(t, "i686", 4) == 0)))
    return 4;
  return 8;
}

static void emit_weak_spin_pause(zan_irgen_t *g) {
  const char *t = LLVMGetTarget(g->mod);
  if (!t || !t[0])
    t = g->target_triple;
  bool is_x86 = false;
  bool is_arm64 = false;
  if (t && t[0]) {
    is_x86 = (strncmp(t, "x86_64", 6) == 0 || strncmp(t, "i386", 4) == 0 ||
              strncmp(t, "i686", 4) == 0);
    is_arm64 = (strncmp(t, "aarch64", 7) == 0 || strncmp(t, "arm64", 5) == 0);
  } else if (!g->target_is_wasm) {
#if defined(__x86_64__) || defined(_M_X64) || defined(__i386__) || defined(_M_IX86)
    is_x86 = true;
#elif defined(__aarch64__) || defined(_M_ARM64)
    is_arm64 = true;
#endif
  }
  LLVMTypeRef void_ty = LLVMFunctionType(LLVMVoidTypeInContext(g->ctx), NULL, 0, 0);
  if (is_x86) {
    LLVMValueRef pause_fn = LLVMGetNamedFunction(g->mod, "llvm.x86.sse2.pause");
    if (!pause_fn)
      pause_fn = LLVMAddFunction(g->mod, "llvm.x86.sse2.pause", void_ty);
    zan_call2(g->builder, void_ty, pause_fn, NULL, 0, "");
  } else if (is_arm64) {
    LLVMValueRef yield_asm = LLVMGetInlineAsm(
        void_ty, "yield", 5, "", 0, 1, 0, LLVMInlineAsmDialectATT, 0);
    zan_call2(g->builder, void_ty, yield_asm, NULL, 0, "");
  }
}

static LLVMBasicBlockRef emit_weak_lock(zan_irgen_t *g, LLVMValueRef fn) {
  LLVMTypeRef i32 = LLVMInt32TypeInContext(g->ctx);
  LLVMValueRef zero = LLVMConstInt(i32, 0, 0);
  LLVMValueRef one = LLVMConstInt(i32, 1, 0);
  LLVMBasicBlockRef try_bb =
      LLVMAppendBasicBlockInContext(g->ctx, fn, "weak.try");
  LLVMBasicBlockRef spin_bb =
      LLVMAppendBasicBlockInContext(g->ctx, fn, "weak.spin");
  LLVMBasicBlockRef got_bb =
      LLVMAppendBasicBlockInContext(g->ctx, fn, "weak.locked");
  LLVMBuildBr(g->builder, try_bb);
  LLVMPositionBuilderAtEnd(g->builder, try_bb);
  LLVMValueRef old =
      LLVMBuildAtomicRMW(g->builder, LLVMAtomicRMWBinOpXchg, g->weak_lock, one,
                         LLVMAtomicOrderingAcquire, 0);
  LLVMValueRef held =
      LLVMBuildICmp(g->builder, LLVMIntNE, old, zero, "weak.held");
  LLVMBuildCondBr(g->builder, held, spin_bb, got_bb);
  LLVMPositionBuilderAtEnd(g->builder, spin_bb);
  emit_weak_spin_pause(g);
  LLVMValueRef cur =
      LLVMBuildLoad2(g->builder, i32, g->weak_lock, "weak.lock.cur");
  LLVMSetAlignment(cur, 4);
  LLVMSetOrdering(cur, LLVMAtomicOrderingMonotonic);
  LLVMValueRef busy =
      LLVMBuildICmp(g->builder, LLVMIntNE, cur, zero, "weak.busy");
  LLVMBuildCondBr(g->builder, busy, spin_bb, try_bb);
  LLVMPositionBuilderAtEnd(g->builder, got_bb);
  return got_bb;
}

static void emit_weak_unlock(zan_irgen_t *g) {
  LLVMValueRef st = LLVMBuildStore(
      g->builder, LLVMConstInt(LLVMInt32TypeInContext(g->ctx), 0, 0),
      g->weak_lock);
  LLVMSetAlignment(st, 4);
  LLVMSetOrdering(st, LLVMAtomicOrderingRelease);
}

static LLVMValueRef weak_buckets_load_acq(zan_irgen_t *g, const char *name) {
  LLVMValueRef cur =
      LLVMBuildLoad2(g->builder, weak_i8ptr(g), g->weak_buckets, name);
  LLVMSetAlignment(cur, weak_ptr_align(g));
  LLVMSetOrdering(cur, LLVMAtomicOrderingAcquire);
  return cur;
}

static void weak_bucket_store_rel(zan_irgen_t *g, LLVMValueRef val,
                                  LLVMValueRef bucket_ptr) {
  LLVMValueRef st = LLVMBuildStore(g->builder, val, bucket_ptr);
  LLVMSetAlignment(st, weak_ptr_align(g));
  LLVMSetOrdering(st, LLVMAtomicOrderingRelease);
}

/* 无锁懒初始化弱引用桶表（全程在自旋锁外完成 calloc / 竞态丢弃 free），
 * 并用目标指针宽 LLVMSizeOf(i8ptr) 消除跨架构 sizeof(void*) 硬编码。 */
static LLVMValueRef weak_buckets_ensure_lockfree(zan_irgen_t *g,
                                                 LLVMValueRef fn,
                                                 LLVMValueRef calloc_fn) {
  LLVMBuilderRef b = g->builder;
  LLVMTypeRef i8ptr = weak_i8ptr(g);
  LLVMTypeRef i64 = LLVMInt64TypeInContext(g->ctx);
  LLVMValueRef null = LLVMConstPointerNull(i8ptr);
  LLVMBasicBlockRef entry_bb = LLVMGetInsertBlock(b);
  LLVMValueRef cur = weak_buckets_load_acq(g, "weak.buckets.load");
  LLVMValueRef have = LLVMBuildICmp(b, LLVMIntNE, cur, null, "weak.buckets.have");
  LLVMBasicBlockRef alloc_bb =
      LLVMAppendBasicBlockInContext(g->ctx, fn, "weak.buckets.alloc");
  LLVMBasicBlockRef lost_bb =
      LLVMAppendBasicBlockInContext(g->ctx, fn, "weak.buckets.lost");
  LLVMBasicBlockRef join_bb =
      LLVMAppendBasicBlockInContext(g->ctx, fn, "weak.buckets.ready");
  LLVMBuildCondBr(b, have, join_bb, alloc_bb);

  LLVMPositionBuilderAtEnd(b, alloc_bb);
  LLVMValueRef ptr_sz =
      LLVMBuildZExtOrBitCast(b, LLVMSizeOf(i8ptr), i64, "weak.ptrsz");
  LLVMValueRef args[] = {LLVMConstInt(i64, ZAN_WEAK_BUCKET_COUNT, 0), ptr_sz};
  LLVMValueRef mem = zan_call2(b, LLVMGlobalGetValueType(calloc_fn), calloc_fn,
                               args, 2, "weak.buckets.calloc");
  zan_irgen_emit_oom_check(g, fn, mem);
  LLVMValueRef cas = LLVMBuildAtomicCmpXchg(
      b, g->weak_buckets, null, mem, LLVMAtomicOrderingAcquireRelease,
      LLVMAtomicOrderingAcquire, 0);
  LLVMValueRef prev = LLVMBuildExtractValue(b, cas, 0, "weak.buckets.prev");
  LLVMValueRef ok = LLVMBuildExtractValue(b, cas, 1, "weak.buckets.ok");
  LLVMBasicBlockRef won_bb = LLVMGetInsertBlock(b);
  LLVMBuildCondBr(b, ok, join_bb, lost_bb);

  LLVMPositionBuilderAtEnd(b, lost_bb);
  zan_call2(b, LLVMGlobalGetValueType(g->fn_free), g->fn_free, &mem, 1, "");
  LLVMBuildBr(b, join_bb);

  LLVMPositionBuilderAtEnd(b, join_bb);
  LLVMValueRef phi = LLVMBuildPhi(b, i8ptr, "weak.buckets.base");
  LLVMValueRef incoming[] = {cur, mem, prev};
  LLVMBasicBlockRef blocks[] = {entry_bb, won_bb, lost_bb};
  LLVMAddIncoming(phi, incoming, blocks, 3);
  return phi;
}

static void emit_weak_free_list(zan_irgen_t *g, LLVMValueRef fn,
                                LLVMValueRef head_val) {
  LLVMBuilderRef b = g->builder;
  LLVMTypeRef i8ptr = weak_i8ptr(g);
  LLVMValueRef null = LLVMConstPointerNull(i8ptr);
  LLVMValueRef cur_mem = LLVMBuildAlloca(b, i8ptr, "weak.free.cur");
  LLVMBuildStore(b, head_val, cur_mem);
  LLVMBasicBlockRef loop_bb =
      LLVMAppendBasicBlockInContext(g->ctx, fn, "weak.free.loop");
  LLVMBasicBlockRef body_bb =
      LLVMAppendBasicBlockInContext(g->ctx, fn, "weak.free.body");
  LLVMBasicBlockRef done_bb =
      LLVMAppendBasicBlockInContext(g->ctx, fn, "weak.free.done");
  LLVMBuildBr(b, loop_bb);

  LLVMPositionBuilderAtEnd(b, loop_bb);
  LLVMValueRef cur = LLVMBuildLoad2(b, i8ptr, cur_mem, "weak.free.load");
  LLVMValueRef has = LLVMBuildICmp(b, LLVMIntNE, cur, null, "weak.free.has");
  LLVMBuildCondBr(b, has, body_bb, done_bb);

  LLVMPositionBuilderAtEnd(b, body_bb);
  LLVMValueRef next =
      LLVMBuildLoad2(b, i8ptr, weak_node_field(g, cur, 0, "weak.free.nextp"),
                     "weak.free.next");
  zan_call2(b, LLVMGlobalGetValueType(g->fn_free), g->fn_free, &cur, 1, "");
  LLVMBuildStore(b, next, cur_mem);
  LLVMBuildBr(b, loop_bb);

  LLVMPositionBuilderAtEnd(b, done_bb);
}

/* 锁外 O(1) 空桶快路径：即使全进程 weak_count > 0，若目标对象所在桶头为空，
 * 直接返回而完全不碰 zan_weak_lock，彻底消除“1 个弱引用拖慢全进程析构”的悬崖。 */
static void emit_weak_bucket_empty_fastpath(zan_irgen_t *g, LLVMValueRef fn,
                                            LLVMValueRef obj,
                                            LLVMBasicBlockRef empty_bb,
                                            LLVMBasicBlockRef need_lock_bb) {
  LLVMBuilderRef b = g->builder;
  LLVMTypeRef i8ptr = weak_i8ptr(g);
  LLVMValueRef null = LLVMConstPointerNull(i8ptr);
  LLVMValueRef buckets = weak_buckets_load_acq(g, "weak.fast.buckets");
  LLVMValueRef has_tbl =
      LLVMBuildICmp(b, LLVMIntNE, buckets, null, "weak.fast.hastbl");
  LLVMBasicBlockRef check_bkt =
      LLVMAppendBasicBlockInContext(g->ctx, fn, "weak.fast.bkt");
  LLVMBuildCondBr(b, has_tbl, check_bkt, empty_bb);

  LLVMPositionBuilderAtEnd(b, check_bkt);
  LLVMValueRef bucket = weak_bucket_for(g, buckets, obj, "weak.fast.bucket");
  LLVMValueRef head = LLVMBuildLoad2(b, i8ptr, bucket, "weak.fast.head");
  LLVMSetAlignment(head, weak_ptr_align(g));
  LLVMSetOrdering(head, LLVMAtomicOrderingAcquire);
  LLVMValueRef is_empty =
      LLVMBuildICmp(b, LLVMIntEQ, head, null, "weak.fast.empty");
  LLVMBuildCondBr(b, is_empty, empty_bb, need_lock_bb);
}

static void emit_weak_store_body(zan_irgen_t *g, LLVMValueRef weak_calloc) {
  LLVMBuilderRef b = g->builder;
  LLVMTypeRef i8ptr = weak_i8ptr(g);
  LLVMTypeRef slot_t = weak_slot_type(g);
  LLVMTypeRef i64 = LLVMInt64TypeInContext(g->ctx);
  LLVMTypeRef nt = weak_node_type(g);
  LLVMValueRef slot = LLVMGetParam(g->rt_weak_store, 0);
  LLVMValueRef newobj = LLVMGetParam(g->rt_weak_store, 1);
  LLVMValueRef null = LLVMConstPointerNull(i8ptr);

  /* 锁外预分配节点与桶表，彻底杜绝自旋锁临界区内调用 malloc/calloc/free */
  LLVMValueRef pre_node_mem = LLVMBuildAlloca(b, i8ptr, "weak.prenode");
  LLVMValueRef free_node_mem = LLVMBuildAlloca(b, i8ptr, "weak.freenode");
  LLVMBuildStore(b, null, pre_node_mem);
  LLVMBuildStore(b, null, free_node_mem);
  LLVMValueRef new_present0 =
      LLVMBuildICmp(b, LLVMIntNE, newobj, null, "weak.hasnew0");
  LLVMBasicBlockRef pre_alloc_bb = LLVMAppendBasicBlockInContext(
      g->ctx, g->rt_weak_store, "weak.prealloc");
  LLVMBasicBlockRef lock_enter_bb = LLVMAppendBasicBlockInContext(
      g->ctx, g->rt_weak_store, "weak.lock.enter");
  LLVMBuildCondBr(b, new_present0, pre_alloc_bb, lock_enter_bb);

  LLVMPositionBuilderAtEnd(b, pre_alloc_bb);
  (void)weak_buckets_ensure_lockfree(g, g->rt_weak_store, weak_calloc);
  LLVMValueRef node_size = LLVMSizeOf(nt);
  LLVMValueRef pre_node = zan_call2(b, LLVMGlobalGetValueType(g->fn_malloc),
                                    g->fn_malloc, &node_size, 1,
                                    "weak.node.alloc");
  zan_irgen_emit_oom_check(g, g->rt_weak_store, pre_node);
  LLVMBuildStore(b, pre_node, pre_node_mem);
  LLVMBuildBr(b, lock_enter_bb);

  LLVMPositionBuilderAtEnd(b, lock_enter_bb);
  emit_weak_lock(g, g->rt_weak_store);
  LLVMValueRef buckets = weak_buckets_load_acq(g, "weak.store.buckets");

  LLVMValueRef old = LLVMBuildLoad2(b, i8ptr, slot, "weak.old");
  LLVMValueRef old_present =
      LLVMBuildICmp(b, LLVMIntNE, old, null, "weak.hasold");
  LLVMValueRef tbl_present =
      LLVMBuildICmp(b, LLVMIntNE, buckets, null, "weak.hastbl");
  LLVMValueRef do_old =
      LLVMBuildAnd(b, old_present, tbl_present, "weak.do.old");
  LLVMBasicBlockRef old_bb = LLVMAppendBasicBlockInContext(
      g->ctx, g->rt_weak_store, "weak.remove.old");
  LLVMBasicBlockRef set_bb =
      LLVMAppendBasicBlockInContext(g->ctx, g->rt_weak_store, "weak.set");
  LLVMBuildCondBr(b, do_old, old_bb, set_bb);

  LLVMPositionBuilderAtEnd(b, old_bb);
  LLVMValueRef bucket = weak_bucket_for(g, buckets, old, "weak.old.bucket");
  LLVMValueRef head = LLVMBuildLoad2(b, i8ptr, bucket, "weak.old.head");
  LLVMValueRef curr_mem = LLVMBuildAlloca(b, i8ptr, "weak.curr");
  LLVMValueRef prev_mem = LLVMBuildAlloca(b, i8ptr, "weak.prev");
  LLVMBuildStore(b, head, curr_mem);
  LLVMBuildStore(b, null, prev_mem);
  LLVMBasicBlockRef loop_bb = LLVMAppendBasicBlockInContext(
      g->ctx, g->rt_weak_store, "weak.remove.loop");
  LLVMBasicBlockRef check_bb = LLVMAppendBasicBlockInContext(
      g->ctx, g->rt_weak_store, "weak.remove.check");
  LLVMBasicBlockRef old_done_bb = LLVMAppendBasicBlockInContext(
      g->ctx, g->rt_weak_store, "weak.remove.done");
  LLVMBuildBr(b, loop_bb);

  LLVMPositionBuilderAtEnd(b, loop_bb);
  LLVMValueRef curr = LLVMBuildLoad2(b, i8ptr, curr_mem, "weak.curr.load");
  LLVMValueRef curr_present =
      LLVMBuildICmp(b, LLVMIntNE, curr, null, "weak.curr.present");
  LLVMBuildCondBr(b, curr_present, check_bb, old_done_bb);

  LLVMPositionBuilderAtEnd(b, check_bb);
  LLVMValueRef next =
      LLVMBuildLoad2(b, i8ptr, weak_node_field(g, curr, 0, "weak.node.next"),
                     "weak.node.next.load");
  LLVMValueRef node_slot =
      LLVMBuildLoad2(b, slot_t, weak_node_field(g, curr, 2, "weak.node.slot"),
                     "weak.node.slot.load");
  LLVMValueRef match =
      LLVMBuildICmp(b, LLVMIntEQ, node_slot, slot, "weak.slot.match");
  LLVMBasicBlockRef found_bb = LLVMAppendBasicBlockInContext(
      g->ctx, g->rt_weak_store, "weak.remove.found");
  LLVMBasicBlockRef next_bb = LLVMAppendBasicBlockInContext(
      g->ctx, g->rt_weak_store, "weak.remove.next");
  LLVMBuildCondBr(b, match, found_bb, next_bb);

  LLVMPositionBuilderAtEnd(b, found_bb);
  LLVMValueRef prev = LLVMBuildLoad2(b, i8ptr, prev_mem, "weak.prev.load");
  LLVMValueRef has_prev =
      LLVMBuildICmp(b, LLVMIntNE, prev, null, "weak.hasprev");
  LLVMBasicBlockRef unlink_head_bb = LLVMAppendBasicBlockInContext(
      g->ctx, g->rt_weak_store, "weak.unlink.head");
  LLVMBasicBlockRef unlink_prev_bb = LLVMAppendBasicBlockInContext(
      g->ctx, g->rt_weak_store, "weak.unlink.prev");
  LLVMBasicBlockRef removed_bb =
      LLVMAppendBasicBlockInContext(g->ctx, g->rt_weak_store, "weak.unlinked");
  LLVMBuildCondBr(b, has_prev, unlink_prev_bb, unlink_head_bb);

  LLVMPositionBuilderAtEnd(b, unlink_head_bb);
  weak_bucket_store_rel(g, next, bucket);
  LLVMBuildBr(b, removed_bb);

  LLVMPositionBuilderAtEnd(b, unlink_prev_bb);
  LLVMBuildStore(b, next, weak_node_field(g, prev, 0, "weak.prev.next"));
  LLVMBuildBr(b, removed_bb);

  LLVMPositionBuilderAtEnd(b, removed_bb);
  LLVMBuildStore(b, curr, free_node_mem);
  weak_atomic_count_add(g, LLVMAtomicRMWBinOpSub, LLVMConstInt(i64, 1, 0));
  LLVMBuildBr(b, set_bb);

  LLVMPositionBuilderAtEnd(b, next_bb);
  LLVMBuildStore(b, curr, prev_mem);
  LLVMBuildStore(b, next, curr_mem);
  LLVMBuildBr(b, loop_bb);

  LLVMPositionBuilderAtEnd(b, old_done_bb);
  LLVMBuildBr(b, set_bb);

  LLVMPositionBuilderAtEnd(b, set_bb);
  LLVMBuildStore(b, newobj, slot);
  LLVMValueRef new_present =
      LLVMBuildICmp(b, LLVMIntNE, newobj, null, "weak.hasnew");
  LLVMBasicBlockRef add_bb =
      LLVMAppendBasicBlockInContext(g->ctx, g->rt_weak_store, "weak.add");
  LLVMBasicBlockRef done_bb =
      LLVMAppendBasicBlockInContext(g->ctx, g->rt_weak_store, "weak.done");
  LLVMBuildCondBr(b, new_present, add_bb, done_bb);

  LLVMPositionBuilderAtEnd(b, add_bb);
  LLVMValueRef node = LLVMBuildLoad2(b, i8ptr, pre_node_mem, "weak.node.ld");
  LLVMValueRef new_bucket =
      weak_bucket_for(g, buckets, newobj, "weak.new.bucket");
  LLVMValueRef new_head = LLVMBuildLoad2(b, i8ptr, new_bucket, "weak.new.head");
  LLVMBuildStore(b, new_head, weak_node_field(g, node, 0, "weak.node.next"));
  LLVMBuildStore(b, newobj, weak_node_field(g, node, 1, "weak.node.target"));
  LLVMBuildStore(b, slot, weak_node_field(g, node, 2, "weak.node.slot"));
  weak_bucket_store_rel(g, node, new_bucket);
  weak_atomic_count_add(g, LLVMAtomicRMWBinOpAdd, LLVMConstInt(i64, 1, 0));
  LLVMBuildBr(b, done_bb);

  LLVMPositionBuilderAtEnd(b, done_bb);
  emit_weak_unlock(g);
  LLVMValueRef to_free = LLVMBuildLoad2(b, i8ptr, free_node_mem, "weak.tofree");
  LLVMValueRef has_free =
      LLVMBuildICmp(b, LLVMIntNE, to_free, null, "weak.hasfree");
  LLVMBasicBlockRef free_bb =
      LLVMAppendBasicBlockInContext(g->ctx, g->rt_weak_store, "weak.free.old");
  LLVMBasicBlockRef ret_bb =
      LLVMAppendBasicBlockInContext(g->ctx, g->rt_weak_store, "weak.ret");
  LLVMBuildCondBr(b, has_free, free_bb, ret_bb);

  LLVMPositionBuilderAtEnd(b, free_bb);
  zan_call2(b, LLVMGlobalGetValueType(g->fn_free), g->fn_free, &to_free, 1, "");
  LLVMBuildBr(b, ret_bb);

  LLVMPositionBuilderAtEnd(b, ret_bb);
  LLVMBuildRetVoid(b);
}

static void emit_weak_nil_scan(zan_irgen_t *g, LLVMValueRef fn,
                               LLVMValueRef obj, LLVMValueRef free_head_mem,
                               LLVMBasicBlockRef done_bb) {
  LLVMBuilderRef b = g->builder;
  LLVMTypeRef i8ptr = weak_i8ptr(g);
  LLVMTypeRef slot_t = weak_slot_type(g);
  LLVMTypeRef i64 = LLVMInt64TypeInContext(g->ctx);
  LLVMValueRef null = LLVMConstPointerNull(i8ptr);

  LLVMValueRef buckets = weak_buckets_load_acq(g, "weak.nil.buckets");
  LLVMValueRef has_tbl =
      LLVMBuildICmp(b, LLVMIntNE, buckets, null, "weak.nil.hastbl");
  LLVMBasicBlockRef scan_start =
      LLVMAppendBasicBlockInContext(g->ctx, fn, "weak.nil.start");
  LLVMBuildCondBr(b, has_tbl, scan_start, done_bb);

  LLVMPositionBuilderAtEnd(b, scan_start);
  LLVMValueRef bucket = weak_bucket_for(g, buckets, obj, "weak.nil.bucket");
  LLVMValueRef head = LLVMBuildLoad2(b, i8ptr, bucket, "weak.nil.head");
  LLVMValueRef curr_mem = LLVMBuildAlloca(b, i8ptr, "weak.nil.curr");
  LLVMValueRef prev_mem = LLVMBuildAlloca(b, i8ptr, "weak.nil.prev");
  LLVMBuildStore(b, head, curr_mem);
  LLVMBuildStore(b, null, prev_mem);
  LLVMBasicBlockRef loop_bb =
      LLVMAppendBasicBlockInContext(g->ctx, fn, "weak.nil.loop");
  LLVMBasicBlockRef check_bb =
      LLVMAppendBasicBlockInContext(g->ctx, fn, "weak.nil.check");
  LLVMBuildBr(b, loop_bb);

  LLVMPositionBuilderAtEnd(b, loop_bb);
  LLVMValueRef curr = LLVMBuildLoad2(b, i8ptr, curr_mem, "weak.nil.curr.load");
  LLVMValueRef present =
      LLVMBuildICmp(b, LLVMIntNE, curr, null, "weak.nil.curr.present");
  LLVMBuildCondBr(b, present, check_bb, done_bb);

  LLVMPositionBuilderAtEnd(b, check_bb);
  LLVMValueRef next =
      LLVMBuildLoad2(b, i8ptr, weak_node_field(g, curr, 0, "weak.nil.next"),
                     "weak.nil.next.load");
  LLVMValueRef target =
      LLVMBuildLoad2(b, i8ptr, weak_node_field(g, curr, 1, "weak.nil.target"),
                     "weak.nil.target.load");
  LLVMValueRef match =
      LLVMBuildICmp(b, LLVMIntEQ, target, obj, "weak.nil.target.match");
  LLVMBasicBlockRef found_bb =
      LLVMAppendBasicBlockInContext(g->ctx, fn, "weak.nil.found");
  LLVMBasicBlockRef next_bb =
      LLVMAppendBasicBlockInContext(g->ctx, fn, "weak.nil.next");
  LLVMBuildCondBr(b, match, found_bb, next_bb);

  LLVMPositionBuilderAtEnd(b, found_bb);
  LLVMValueRef slot =
      LLVMBuildLoad2(b, slot_t, weak_node_field(g, curr, 2, "weak.nil.slot"),
                     "weak.nil.slot.load");
  LLVMBuildStore(b, null, slot);
  LLVMValueRef prev = LLVMBuildLoad2(b, i8ptr, prev_mem, "weak.nil.prev.load");
  LLVMValueRef has_prev =
      LLVMBuildICmp(b, LLVMIntNE, prev, null, "weak.nil.hasprev");
  LLVMBasicBlockRef unlink_head_bb =
      LLVMAppendBasicBlockInContext(g->ctx, fn, "weak.nil.unlink.head");
  LLVMBasicBlockRef unlink_prev_bb =
      LLVMAppendBasicBlockInContext(g->ctx, fn, "weak.nil.unlink.prev");
  LLVMBasicBlockRef removed_bb =
      LLVMAppendBasicBlockInContext(g->ctx, fn, "weak.nil.unlinked");
  LLVMBuildCondBr(b, has_prev, unlink_prev_bb, unlink_head_bb);

  LLVMPositionBuilderAtEnd(b, unlink_head_bb);
  weak_bucket_store_rel(g, next, bucket);
  LLVMBuildBr(b, removed_bb);

  LLVMPositionBuilderAtEnd(b, unlink_prev_bb);
  LLVMBuildStore(b, next, weak_node_field(g, prev, 0, "weak.nil.prev.next"));
  LLVMBuildBr(b, removed_bb);

  LLVMPositionBuilderAtEnd(b, removed_bb);
  /* 挂入本地待释放链，解锁后再统一 free */
  LLVMValueRef old_fh = LLVMBuildLoad2(b, i8ptr, free_head_mem, "weak.fh.ld");
  LLVMBuildStore(b, old_fh, weak_node_field(g, curr, 0, "weak.fh.link"));
  LLVMBuildStore(b, curr, free_head_mem);
  weak_atomic_count_add(g, LLVMAtomicRMWBinOpSub, LLVMConstInt(i64, 1, 0));
  LLVMBuildStore(b, next, curr_mem);
  LLVMBuildBr(b, loop_bb);

  LLVMPositionBuilderAtEnd(b, next_bb);
  LLVMBuildStore(b, curr, prev_mem);
  LLVMBuildStore(b, next, curr_mem);
  LLVMBuildBr(b, loop_bb);
}

static void emit_weak_count_check(zan_irgen_t *g, LLVMValueRef fn,
                                  LLVMBasicBlockRef empty_bb,
                                  LLVMBasicBlockRef lock_bb) {
  LLVMBuilderRef b = g->builder;
  LLVMTypeRef i64 = LLVMInt64TypeInContext(g->ctx);
  LLVMValueRef count = LLVMBuildLoad2(b, i64, g->weak_count, "weak.count");
  LLVMSetAlignment(count, 8);
  LLVMSetOrdering(count, LLVMAtomicOrderingMonotonic);
  LLVMValueRef empty =
      LLVMBuildICmp(b, LLVMIntEQ, count, LLVMConstInt(i64, 0, 0), "weak.empty");
  LLVMBuildCondBr(b, empty, empty_bb, lock_bb);
}

static void weak_add_attr(zan_irgen_t *g, LLVMValueRef fn, const char *name) {
  unsigned k = LLVMGetEnumAttributeKindForName(name, strlen(name));
  if (k)
    LLVMAddAttributeAtIndex(fn, (LLVMAttributeIndex)LLVMAttributeFunctionIndex,
                            LLVMCreateEnumAttribute(g->ctx, k, 0));
}

static void emit_weak_nil_all_body(zan_irgen_t *g) {
  LLVMBuilderRef b = g->builder;
  LLVMTypeRef i8ptr = weak_i8ptr(g);
  LLVMValueRef null = LLVMConstPointerNull(i8ptr);
  LLVMTypeRef slow_ty =
      LLVMFunctionType(LLVMVoidTypeInContext(g->ctx), &i8ptr, 1, 0);
  LLVMValueRef slow_fn =
      LLVMAddFunction(g->mod, "__zan_weak_nil_all_slow", slow_ty);
  LLVMSetLinkage(slow_fn, LLVMInternalLinkage);
  weak_add_attr(g, slow_fn, "noinline");
  weak_add_attr(g, slow_fn, "cold");

  LLVMBasicBlockRef slow_entry =
      LLVMAppendBasicBlockInContext(g->ctx, slow_fn, "entry");
  LLVMBasicBlockRef fast_ret =
      LLVMAppendBasicBlockInContext(g->ctx, slow_fn, "weak.nil.fastret");
  LLVMBasicBlockRef need_lock =
      LLVMAppendBasicBlockInContext(g->ctx, slow_fn, "weak.nil.lock");
  LLVMBasicBlockRef slow_done =
      LLVMAppendBasicBlockInContext(g->ctx, slow_fn, "weak.nil.done");
  LLVMPositionBuilderAtEnd(b, slow_entry);
  LLVMValueRef slow_obj = LLVMGetParam(slow_fn, 0);
  LLVMValueRef free_head_mem = LLVMBuildAlloca(b, i8ptr, "weak.nil.fh");
  LLVMBuildStore(b, null, free_head_mem);
  emit_weak_bucket_empty_fastpath(g, slow_fn, slow_obj, fast_ret, need_lock);

  LLVMPositionBuilderAtEnd(b, fast_ret);
  LLVMBuildRetVoid(b);

  LLVMPositionBuilderAtEnd(b, need_lock);
  emit_weak_lock(g, slow_fn);
  emit_weak_nil_scan(g, slow_fn, slow_obj, free_head_mem, slow_done);
  LLVMPositionBuilderAtEnd(b, slow_done);
  emit_weak_unlock(g);
  LLVMValueRef fh = LLVMBuildLoad2(b, i8ptr, free_head_mem, "weak.nil.fh.ld");
  emit_weak_free_list(g, slow_fn, fh);
  LLVMBuildRetVoid(b);

  LLVMBasicBlockRef fast_entry =
      LLVMAppendBasicBlockInContext(g->ctx, g->rt_weak_nil_all, "entry");
  LLVMPositionBuilderAtEnd(b, fast_entry);
  LLVMValueRef obj = LLVMGetParam(g->rt_weak_nil_all, 0);
  LLVMBasicBlockRef ret_bb = LLVMAppendBasicBlockInContext(
      g->ctx, g->rt_weak_nil_all, "weak.nil.empty");
  LLVMBasicBlockRef slow_bb = LLVMAppendBasicBlockInContext(
      g->ctx, g->rt_weak_nil_all, "weak.nil.slow");
  emit_weak_count_check(g, g->rt_weak_nil_all, ret_bb, slow_bb);
  LLVMPositionBuilderAtEnd(b, ret_bb);
  LLVMBuildRetVoid(b);

  LLVMPositionBuilderAtEnd(b, slow_bb);
  zan_call2(b, slow_ty, slow_fn, &obj, 1, "");
  LLVMBuildRetVoid(b);
}

static void emit_weak_destroy_begin_body(zan_irgen_t *g) {
  LLVMBuilderRef b = g->builder;
  LLVMTypeRef i1 = LLVMInt1TypeInContext(g->ctx);
  LLVMTypeRef i8ptr = weak_i8ptr(g);
  LLVMValueRef null = LLVMConstPointerNull(i8ptr);
  LLVMTypeRef slow_ty = LLVMFunctionType(i1, &i8ptr, 1, 0);
  LLVMValueRef slow_fn =
      LLVMAddFunction(g->mod, "__zan_weak_destroy_begin_slow", slow_ty);
  LLVMSetLinkage(slow_fn, LLVMInternalLinkage);
  weak_add_attr(g, slow_fn, "noinline");
  weak_add_attr(g, slow_fn, "cold");

  LLVMBasicBlockRef slow_entry =
      LLVMAppendBasicBlockInContext(g->ctx, slow_fn, "entry");
  LLVMBasicBlockRef fast_true =
      LLVMAppendBasicBlockInContext(g->ctx, slow_fn, "weak.begin.fasttrue");
  LLVMBasicBlockRef need_lock =
      LLVMAppendBasicBlockInContext(g->ctx, slow_fn, "weak.begin.lock");
  LLVMBasicBlockRef scan_bb =
      LLVMAppendBasicBlockInContext(g->ctx, slow_fn, "weak.begin.scan");
  LLVMBasicBlockRef abort_bb =
      LLVMAppendBasicBlockInContext(g->ctx, slow_fn, "weak.begin.abort");
  LLVMBasicBlockRef done_bb =
      LLVMAppendBasicBlockInContext(g->ctx, slow_fn, "weak.begin.done");
  LLVMPositionBuilderAtEnd(b, slow_entry);
  LLVMValueRef slow_obj = LLVMGetParam(slow_fn, 0);
  LLVMValueRef free_head_mem = LLVMBuildAlloca(b, i8ptr, "weak.begin.fh");
  LLVMBuildStore(b, null, free_head_mem);
  emit_weak_bucket_empty_fastpath(g, slow_fn, slow_obj, fast_true, need_lock);

  LLVMPositionBuilderAtEnd(b, fast_true);
  LLVMBuildRet(b, LLVMConstInt(i1, 1, 0));

  LLVMPositionBuilderAtEnd(b, need_lock);
  emit_weak_lock(g, slow_fn);
  LLVMTypeRef rc_ty = LLVMInt32TypeInContext(g->ctx);
  LLVMValueRef rcip = zan_rc_ptr(g, b, slow_obj, "weak.begin.rcp");
  LLVMValueRef rc = LLVMBuildLoad2(b, rc_ty, rcip, "weak.begin.rc");
  LLVMSetAlignment(rc, 4);
  LLVMSetOrdering(rc, LLVMAtomicOrderingAcquire);
  LLVMValueRef is_dead =
      LLVMBuildICmp(b, LLVMIntEQ, rc, LLVMConstInt(rc_ty, 0, 0), "weak.begin.ok");
  LLVMBuildCondBr(b, is_dead, scan_bb, abort_bb);

  LLVMPositionBuilderAtEnd(b, scan_bb);
  emit_weak_nil_scan(g, slow_fn, slow_obj, free_head_mem, done_bb);

  LLVMPositionBuilderAtEnd(b, done_bb);
  emit_weak_unlock(g);
  LLVMValueRef fh = LLVMBuildLoad2(b, i8ptr, free_head_mem, "weak.begin.fh.ld");
  emit_weak_free_list(g, slow_fn, fh);
  LLVMBuildRet(b, LLVMConstInt(i1, 1, 0));

  LLVMPositionBuilderAtEnd(b, abort_bb);
  emit_weak_unlock(g);
  LLVMBuildRet(b, LLVMConstInt(i1, 0, 0));

  LLVMBasicBlockRef fast_entry =
      LLVMAppendBasicBlockInContext(g->ctx, g->rt_weak_destroy_begin, "entry");
  LLVMPositionBuilderAtEnd(b, fast_entry);
  LLVMValueRef obj = LLVMGetParam(g->rt_weak_destroy_begin, 0);
  LLVMBasicBlockRef true_bb = LLVMAppendBasicBlockInContext(
      g->ctx, g->rt_weak_destroy_begin, "weak.begin.empty");
  LLVMBasicBlockRef slow_bb = LLVMAppendBasicBlockInContext(
      g->ctx, g->rt_weak_destroy_begin, "weak.begin.slow");
  emit_weak_count_check(g, g->rt_weak_destroy_begin, true_bb, slow_bb);
  LLVMPositionBuilderAtEnd(b, true_bb);
  LLVMBuildRet(b, LLVMConstInt(i1, 1, 0));

  LLVMPositionBuilderAtEnd(b, slow_bb);
  LLVMValueRef res = zan_call2(b, slow_ty, slow_fn, &obj, 1, "weak.begin.r");
  LLVMBuildRet(b, res);
}

static void emit_weak_load_retain_body(zan_irgen_t *g) {
  LLVMBuilderRef b = g->builder;
  LLVMTypeRef i8ptr = weak_i8ptr(g);
  LLVMTypeRef rc_ty = LLVMInt32TypeInContext(g->ctx);
  LLVMValueRef slot = LLVMGetParam(g->rt_weak_load_retain, 0);
  LLVMValueRef null = LLVMConstPointerNull(i8ptr);

  LLVMBasicBlockRef locked_bb = emit_weak_lock(g, g->rt_weak_load_retain);
  LLVMValueRef v = LLVMBuildLoad2(b, i8ptr, slot, "weak.ld.val");
  LLVMBasicBlockRef check_bb = LLVMAppendBasicBlockInContext(
      g->ctx, g->rt_weak_load_retain, "weak.ld.check");
  LLVMBasicBlockRef cas_bb = LLVMAppendBasicBlockInContext(
      g->ctx, g->rt_weak_load_retain, "weak.ld.cas");
  LLVMBasicBlockRef alive_bb = LLVMAppendBasicBlockInContext(
      g->ctx, g->rt_weak_load_retain, "weak.ld.alive");
  LLVMBasicBlockRef try_cas_bb = LLVMAppendBasicBlockInContext(
      g->ctx, g->rt_weak_load_retain, "weak.ld.trycas");
  LLVMBasicBlockRef unlock_bb = LLVMAppendBasicBlockInContext(
      g->ctx, g->rt_weak_load_retain, "weak.ld.unlock");
  LLVMBuildCondBr(b, LLVMBuildICmp(b, LLVMIntEQ, v, null, "weak.ld.isnull"),
                  unlock_bb, check_bb);

  LLVMPositionBuilderAtEnd(b, check_bb);
  LLVMValueRef rcip = zan_rc_ptr(g, b, v, "weak.ld.rcp");
  LLVMValueRef rc0 = LLVMBuildLoad2(b, rc_ty, rcip, "weak.ld.rc0");
  LLVMSetAlignment(rc0, 4);
  LLVMSetOrdering(rc0, LLVMAtomicOrderingMonotonic);
  LLVMBuildBr(b, cas_bb);

  LLVMPositionBuilderAtEnd(b, cas_bb);
  LLVMValueRef rc_phi = LLVMBuildPhi(b, rc_ty, "weak.ld.rc");
  LLVMValueRef is_immortal = LLVMBuildICmp(
      b, LLVMIntEQ, rc_phi, LLVMConstInt(rc_ty, ZAN_RC_IMMORTAL, 0),
      "weak.ld.immortal");
  LLVMBuildCondBr(b, is_immortal, unlock_bb, alive_bb);

  LLVMPositionBuilderAtEnd(b, alive_bb);
  LLVMValueRef is_alive = LLVMBuildICmp(
      b, LLVMIntSGT, rc_phi, LLVMConstInt(rc_ty, 0, 0), "weak.ld.isalive");
  LLVMBuildCondBr(b, is_alive, try_cas_bb, unlock_bb);

  LLVMPositionBuilderAtEnd(b, try_cas_bb);
  LLVMValueRef rc_next =
      LLVMBuildAdd(b, rc_phi, LLVMConstInt(rc_ty, 1, 0), "weak.ld.rcnext");
  LLVMValueRef cas = LLVMBuildAtomicCmpXchg(
      b, rcip, rc_phi, rc_next, LLVMAtomicOrderingMonotonic,
      LLVMAtomicOrderingMonotonic, 0);
  LLVMValueRef rc_prev = LLVMBuildExtractValue(b, cas, 0, "weak.ld.rcprev");
  LLVMValueRef ok = LLVMBuildExtractValue(b, cas, 1, "weak.ld.casok");
  LLVMBuildCondBr(b, ok, unlock_bb, cas_bb);

  LLVMValueRef rc_in_vals[] = {rc0, rc_prev};
  LLVMBasicBlockRef rc_in_bbs[] = {check_bb, try_cas_bb};
  LLVMAddIncoming(rc_phi, rc_in_vals, rc_in_bbs, 2);

  LLVMPositionBuilderAtEnd(b, unlock_bb);
  LLVMValueRef res_phi = LLVMBuildPhi(b, i8ptr, "weak.ld.res");
  LLVMValueRef res_in_vals[] = {null, v, null, v};
  LLVMBasicBlockRef res_in_bbs[] = {locked_bb, cas_bb, alive_bb, try_cas_bb};
  LLVMAddIncoming(res_phi, res_in_vals, res_in_bbs, 4);
  emit_weak_unlock(g);
  LLVMBuildRet(b, res_phi);
}
static void emit_live_registry_fallback(zan_irgen_t *g);
void emit_weak_runtime(zan_irgen_t *g) {
  LLVMTypeRef i8ptr = weak_i8ptr(g);
  LLVMTypeRef slot_t = weak_slot_type(g);
  LLVMTypeRef i32 = LLVMInt32TypeInContext(g->ctx);
  LLVMTypeRef i64 = LLVMInt64TypeInContext(g->ctx);

  g->weak_buckets = LLVMAddGlobal(g->mod, i8ptr, "zan_weak_buckets");
  LLVMSetInitializer(g->weak_buckets, LLVMConstNull(i8ptr));
  LLVMSetLinkage(g->weak_buckets, LLVMInternalLinkage);
  LLVMSetAlignment(g->weak_buckets, weak_ptr_align(g));
  g->weak_lock = LLVMAddGlobal(g->mod, i32, "zan_weak_lock");
  LLVMSetInitializer(g->weak_lock, LLVMConstInt(i32, 0, 0));
  LLVMSetLinkage(g->weak_lock, LLVMInternalLinkage);
  LLVMSetAlignment(g->weak_lock, 4);
  g->weak_count = LLVMAddGlobal(g->mod, i64, "zan_weak_count");
  LLVMSetInitializer(g->weak_count, LLVMConstInt(i64, 0, 0));
  LLVMSetLinkage(g->weak_count, LLVMInternalLinkage);
  LLVMSetAlignment(g->weak_count, 8);
  (void)weak_node_type(g);

  LLVMTypeRef calloc_args[] = {i64, i64};
  LLVMTypeRef calloc_type = LLVMFunctionType(i8ptr, calloc_args, 2, 0);
  LLVMValueRef weak_calloc = LLVMGetNamedFunction(g->mod, "calloc");
  if (!weak_calloc)
    weak_calloc = LLVMAddFunction(g->mod, "calloc", calloc_type);

  LLVMTypeRef store_args[] = {slot_t, i8ptr};
  LLVMTypeRef store_type =
      LLVMFunctionType(LLVMVoidTypeInContext(g->ctx), store_args, 2, 0);
  g->rt_weak_store = LLVMAddFunction(g->mod, "zan_rt_weak_store", store_type);
  weak_add_attr(g, g->rt_weak_store, "noinline");
  LLVMTypeRef nil_args[] = {i8ptr};
  LLVMTypeRef nil_type =
      LLVMFunctionType(LLVMVoidTypeInContext(g->ctx), nil_args, 1, 0);
  g->rt_weak_nil_all = LLVMAddFunction(g->mod, "zan_rt_weak_nil_all", nil_type);
  LLVMTypeRef load_args[] = {slot_t};
  LLVMTypeRef load_type = LLVMFunctionType(i8ptr, load_args, 1, 0);
  g->rt_weak_load_retain =
      LLVMAddFunction(g->mod, "zan_rt_weak_load_retain", load_type);
  weak_add_attr(g, g->rt_weak_load_retain, "noinline");
  LLVMTypeRef begin_args[] = {i8ptr};
  LLVMTypeRef begin_type =
      LLVMFunctionType(LLVMInt1TypeInContext(g->ctx), begin_args, 1, 0);
  g->rt_weak_destroy_begin =
      LLVMAddFunction(g->mod, "zan_rt_weak_destroy_begin", begin_type);

  LLVMBasicBlockRef store_entry =
      LLVMAppendBasicBlockInContext(g->ctx, g->rt_weak_store, "entry");
  LLVMPositionBuilderAtEnd(g->builder, store_entry);
  emit_weak_store_body(g, weak_calloc);

  emit_weak_nil_all_body(g);

  LLVMBasicBlockRef load_entry =
      LLVMAppendBasicBlockInContext(g->ctx, g->rt_weak_load_retain, "entry");
  LLVMPositionBuilderAtEnd(g->builder, load_entry);
  emit_weak_load_retain_body(g);

  emit_weak_destroy_begin_body(g);

  emit_live_registry_fallback(g);
}

/* B-ID78 延迟释放队列的形态自足弱回退：rt_release_dyn 的深树防护无条件
 * 引用 zan_rt_defer_push/pending/drain（类释放胶水），但 rt_mem.o 只在
 * 原生 exe 与跨端 linux exe 链入——Windows DLL、macOS dylib、Android
 * 静态链（bionic 上 --wrap=malloc 崩，刻意不链）与 selfhost 对象束都拿
 * 不到它，B-ID78 后这些形态全部断链（emit_lib 门 2026-11-03 实锤：
 * dll/dylib undefined reference to zan_rt_defer_*）。这里对 release_dyn
 * 已建好的三个声明补弱链路 + 函数体：真队列现在 rt_timer.o（2026-11-23
 * 从 rt_mem.o 迁出，hosted 原生 exe 含 macOS 全覆盖），链入它的形态由强定义覆盖
 * （真队列语义不变，与 zan_io_pump 的弱覆盖先例同款）；未链入的形态
 * 退化为 push 即同步调析构——与真实现自身节点分配失败的 fail-open 路径
 * 同语义，不泄漏、不挂队列，深树级联在该形态回到 B-ID78 前的同步递归。
 * Release spills to a per-thread queue when recursion reaches its limit. The
 * outer release drains that same queue, including work added by destructors.
 * 必须在 defer 声明建成之后调用：LLVMAddFunction 不查重名，先建会让
 * release_dyn 的同名声明被 mangler 改名（zan_rt_defer_push.5）而指空。 */
void emit_defer_fallback(zan_irgen_t *g) {
  if (!g->rt_defer_push || !g->rt_defer_pending || !g->rt_defer_drain)
    return;
  LLVMBasicBlockRef saved = LLVMGetInsertBlock(g->builder);
  LLVMBuilderRef b = g->builder;
  LLVMTypeRef ptr = weak_i8ptr(g);
  LLVMTypeRef i32 = LLVMInt32TypeInContext(g->ctx);
  LLVMTypeRef node_type =
      LLVMStructTypeInContext(g->ctx, (LLVMTypeRef[]){ptr, ptr, ptr}, 3, 0);
  LLVMTypeRef dtor_type =
      LLVMFunctionType(LLVMVoidTypeInContext(g->ctx), &ptr, 1, 0);
  LLVMValueRef head = LLVMAddGlobal(g->mod, ptr, "zan.arc.defer.head");
  LLVMSetInitializer(head, LLVMConstNull(ptr));
  LLVMSetLinkage(head, LLVMInternalLinkage);
  if (!g->target_is_wasm)
    LLVMSetThreadLocal(head, 1);
  LLVMSetLinkage(g->rt_defer_push, LLVMInternalLinkage);
  LLVMSetLinkage(g->rt_defer_pending, LLVMInternalLinkage);
  LLVMSetLinkage(g->rt_defer_drain, LLVMInternalLinkage);
  zan_mark_nounwind(g, g->rt_defer_push);
  zan_mark_nounwind(g, g->rt_defer_pending);
  zan_mark_nounwind(g, g->rt_defer_drain);

  LLVMPositionBuilderAtEnd(
      b, LLVMAppendBasicBlockInContext(g->ctx, g->rt_defer_push, "entry"));
  LLVMValueRef node_size = LLVMSizeOf(node_type);
  LLVMValueRef node = zan_call2(b, LLVMGlobalGetValueType(g->fn_malloc),
                                g->fn_malloc, &node_size, 1, "node");
  zan_irgen_emit_oom_check(g, g->rt_defer_push, node);
  LLVMBuildStore(b, LLVMBuildLoad2(b, ptr, head, "head"),
                 LLVMBuildStructGEP2(b, node_type, node, 0, "next.slot"));
  LLVMBuildStore(b, LLVMGetParam(g->rt_defer_push, 0),
                 LLVMBuildStructGEP2(b, node_type, node, 1, "fn.slot"));
  LLVMBuildStore(b, LLVMGetParam(g->rt_defer_push, 1),
                 LLVMBuildStructGEP2(b, node_type, node, 2, "obj.slot"));
  LLVMBuildStore(b, node, head);
  LLVMBuildRetVoid(b);

  LLVMPositionBuilderAtEnd(
      b, LLVMAppendBasicBlockInContext(g->ctx, g->rt_defer_pending, "entry"));
  LLVMValueRef pending =
      LLVMBuildICmp(b, LLVMIntNE, LLVMBuildLoad2(b, ptr, head, "head"),
                    LLVMConstNull(ptr), "pending");
  LLVMBuildRet(b, LLVMBuildZExt(b, pending, i32, "pending.i32"));

  LLVMBasicBlockRef entry =
      LLVMAppendBasicBlockInContext(g->ctx, g->rt_defer_drain, "entry");
  LLVMBasicBlockRef loop =
      LLVMAppendBasicBlockInContext(g->ctx, g->rt_defer_drain, "loop");
  LLVMBasicBlockRef pop =
      LLVMAppendBasicBlockInContext(g->ctx, g->rt_defer_drain, "pop");
  LLVMBasicBlockRef done =
      LLVMAppendBasicBlockInContext(g->ctx, g->rt_defer_drain, "done");
  LLVMPositionBuilderAtEnd(b, entry);
  /* Reserve the outer depth so releases inside a destructor cannot start a
   * second drain. They append work to this loop instead. */
  LLVMBuildStore(b, LLVMConstInt(i32, 1, 0), g->arc_defer_depth);
  LLVMBuildBr(b, loop);

  LLVMPositionBuilderAtEnd(b, loop);
  node = LLVMBuildLoad2(b, ptr, head, "head");
  LLVMBuildCondBr(
      b, LLVMBuildICmp(b, LLVMIntEQ, node, LLVMConstNull(ptr), "empty"), done,
      pop);

  LLVMPositionBuilderAtEnd(b, pop);
  LLVMValueRef next = LLVMBuildLoad2(
      b, ptr, LLVMBuildStructGEP2(b, node_type, node, 0, "next.slot"), "next");
  LLVMValueRef dtor = LLVMBuildLoad2(
      b, ptr, LLVMBuildStructGEP2(b, node_type, node, 1, "fn.slot"), "fn");
  LLVMValueRef obj = LLVMBuildLoad2(
      b, ptr, LLVMBuildStructGEP2(b, node_type, node, 2, "obj.slot"), "obj");
  LLVMBuildStore(b, next, head);
  zan_call2(b, LLVMGlobalGetValueType(g->fn_free), g->fn_free, &node, 1, "");
  zan_mark_nounwind(g, zan_call2(b, dtor_type, dtor, &obj, 1, ""));
  LLVMBuildBr(b, loop);

  LLVMPositionBuilderAtEnd(b, done);
  LLVMBuildStore(b, LLVMConstNull(i32), g->arc_defer_depth);
  LLVMBuildRetVoid(b);
  if (saved)
    LLVMPositionBuilderAtEnd(b, saved);
}

/* Without rt_mem, heap registration is inert and scans report unavailable. */
static void emit_live_registry_fallback(zan_irgen_t *g) {
  LLVMBasicBlockRef saved_bb = LLVMGetInsertBlock(g->builder);
  LLVMTypeRef hook_type =
      LLVMFunctionType(LLVMVoidTypeInContext(g->ctx), NULL, 0, 0);
  const char *gate_names[] = {"zan_rt_heap_diagnostics_enable",
                              "zan_rt_heap_mutator_enter",
                              "zan_rt_heap_mutator_leave"};
  LLVMValueRef hooks[] = {g->rt_live_register,
                          g->rt_live_register_named,
                          g->rt_live_register_array,
                          g->rt_live_unregister,
                          NULL,
                          NULL,
                          NULL};
  for (size_t i = 0; i < sizeof(gate_names) / sizeof(gate_names[0]); i++) {
    LLVMValueRef fn = LLVMGetNamedFunction(g->mod, gate_names[i]);
    hooks[4 + i] = fn ? fn : LLVMAddFunction(g->mod, gate_names[i], hook_type);
  }
  for (size_t i = 0; i < sizeof(hooks) / sizeof(hooks[0]); i++) {
    if (!hooks[i])
      continue;
    LLVMSetLinkage(hooks[i], LLVMWeakAnyLinkage);
    LLVMPositionBuilderAtEnd(
        g->builder, LLVMAppendBasicBlockInContext(g->ctx, hooks[i], "entry"));
    LLVMBuildRetVoid(g->builder);
  }

  LLVMTypeRef i64t = LLVMInt64TypeInContext(g->ctx);
  LLVMTypeRef i8p = LLVMPointerType(LLVMInt8TypeInContext(g->ctx), 0);

  LLVMValueRef cyc_fn = LLVMGetNamedFunction(g->mod, "zan_gc_detect_cycles");
  if (!cyc_fn) {
    cyc_fn = LLVMAddFunction(g->mod, "zan_gc_detect_cycles",
                             LLVMFunctionType(i64t, NULL, 0, 0));
  }
  LLVMSetLinkage(cyc_fn, LLVMWeakAnyLinkage);
  LLVMBasicBlockRef cyc_entry =
      LLVMAppendBasicBlockInContext(g->ctx, cyc_fn, "entry");
  LLVMPositionBuilderAtEnd(g->builder, cyc_entry);
  LLVMBuildRet(g->builder, LLVMConstAllOnes(i64t));

  LLVMValueRef snap_fn =
      LLVMGetNamedFunction(g->mod, "zan_gc_write_heap_snapshot");
  if (!snap_fn) {
    snap_fn =
        LLVMAddFunction(g->mod, "zan_gc_write_heap_snapshot",
                        LLVMFunctionType(i64t, (LLVMTypeRef[]){i8p}, 1, 0));
  }
  LLVMSetLinkage(snap_fn, LLVMWeakAnyLinkage);
  LLVMBasicBlockRef snap_entry =
      LLVMAppendBasicBlockInContext(g->ctx, snap_fn, "entry");
  LLVMPositionBuilderAtEnd(g->builder, snap_entry);
  LLVMBuildRet(g->builder, LLVMConstAllOnes(i64t));

  LLVMValueRef reg_fg_fn =
      LLVMGetNamedFunction(g->mod, "zan_rt_register_site_field_graphs");
  if (!reg_fg_fn) {
    LLVMTypeRef rfg_args[] = {LLVMPointerType(i8p, 0), LLVMPointerType(i8p, 0),
                              i64t};
    reg_fg_fn = LLVMAddFunction(
        g->mod, "zan_rt_register_site_field_graphs",
        LLVMFunctionType(LLVMVoidTypeInContext(g->ctx), rfg_args, 3, 0));
  }
  LLVMSetLinkage(reg_fg_fn, LLVMWeakAnyLinkage);
  LLVMBasicBlockRef rfg_entry =
      LLVMAppendBasicBlockInContext(g->ctx, reg_fg_fn, "entry");
  LLVMPositionBuilderAtEnd(g->builder, rfg_entry);
  LLVMBuildRetVoid(g->builder);

  /* 默认模式的站点号 → 描述符表登记（docs/OBJECT_LAYOUT.md）；无运行时
   * GC 走图的目标（wasm/bare）由这个弱空实现兜底 */
  LLVMValueRef reg_dt_fn =
      LLVMGetNamedFunction(g->mod, "zan_rt_register_desc_table");
  if (!reg_dt_fn) {
    LLVMTypeRef rdt_args[] = {LLVMPointerType(i8p, 0), i64t};
    reg_dt_fn = LLVMAddFunction(
        g->mod, "zan_rt_register_desc_table",
        LLVMFunctionType(LLVMVoidTypeInContext(g->ctx), rdt_args, 2, 0));
  }
  LLVMSetLinkage(reg_dt_fn, LLVMWeakAnyLinkage);
  LLVMPositionBuilderAtEnd(
      g->builder, LLVMAppendBasicBlockInContext(g->ctx, reg_dt_fn, "entry"));
  LLVMBuildRetVoid(g->builder);

  LLVMValueRef col_fn = LLVMGetNamedFunction(g->mod, "zan_gc_collect_cycles");
  if (!col_fn) {
    col_fn = LLVMAddFunction(g->mod, "zan_gc_collect_cycles",
                             LLVMFunctionType(i64t, NULL, 0, 0));
  }
  LLVMSetLinkage(col_fn, LLVMWeakAnyLinkage);
  LLVMPositionBuilderAtEnd(
      g->builder, LLVMAppendBasicBlockInContext(g->ctx, col_fn, "entry"));
  LLVMBuildRet(g->builder, LLVMConstInt(i64t, 0, 0));

  if (saved_bb)
    LLVMPositionBuilderAtEnd(g->builder, saved_bb);
}
void emit_weak_store(zan_irgen_t *g, LLVMValueRef field_ptr,
                     LLVMValueRef value) {
  LLVMTypeRef i8ptr = weak_i8ptr(g);
  LLVMTypeRef slot_t = weak_slot_type(g);
  LLVMValueRef slot =
      LLVMBuildBitCast(g->builder, field_ptr, slot_t, "weak.slot");
  LLVMValueRef obj = value;
  if (LLVMTypeOf(obj) != i8ptr)
    obj = LLVMBuildBitCast(g->builder, obj, i8ptr, "weak.value");
  LLVMValueRef args[] = {slot, obj};
  zan_call2(g->builder, LLVMGlobalGetValueType(g->rt_weak_store),
            g->rt_weak_store, args, 2, "");
}
LLVMValueRef emit_weak_field_load(zan_irgen_t *g, LLVMValueRef field_ptr,
                                  LLVMTypeRef val_ty) {
  LLVMTypeRef i8ptr = weak_i8ptr(g);
  LLVMTypeRef slot_t = weak_slot_type(g);
  LLVMValueRef sp =
      (LLVMTypeOf(field_ptr) == slot_t)
          ? field_ptr
          : LLVMBuildBitCast(g->builder, field_ptr, slot_t, "weak.rsp");
  LLVMValueRef args[] = {sp};
  LLVMValueRef v =
      zan_call2(g->builder, LLVMGlobalGetValueType(g->rt_weak_load_retain),
                g->rt_weak_load_retain, args, 1, "weak.rload");
  if (val_ty != i8ptr)
    v = LLVMBuildBitCast(g->builder, v, val_ty, "weak.rval");
  return v;
}

/* —— 热路径守卫：每个对象分配/释放都会经过的可选设施，先内联判一次再调 ——
 * 曾无条件调用：zan_rt_live_register/unregister（活对象注册表，默认关）与
 * zan_rt_weak_nil_all/destroy_begin（弱引用表，程序里没有 weak 时恒空），
 * 对象密集代码里合计约 10% 采样，几乎全是调用开销——被调者第一件事就是读
 * 同一个开关然后返回。语义不变：判据与被调者内部的早退判据相同。 */

/* i1：弱引用表非空（与 emit_weak_count_check 同一读法） */
LLVMValueRef zan_emit_weak_any(zan_irgen_t *g) {
    LLVMTypeRef i64 = LLVMInt64TypeInContext(g->ctx);
    LLVMValueRef count = LLVMBuildLoad2(g->builder, i64, g->weak_count, "weak.any.n");
    LLVMSetAlignment(count, 8);
    LLVMSetOrdering(count, LLVMAtomicOrderingMonotonic);
    return LLVMBuildICmp(g->builder, LLVMIntNE, count,
                         LLVMConstInt(i64, 0, 0), "weak.any");
}

/* 模块内的注册表开关：用 GC.DetectCycles/CollectCycles/WriteHeapSnapshot 的
 * 程序编译期置 1；否则由启动构造器按环境变量 ZAN_DETECT_LEAKS 置位
 * （zan_request_live_registry）。纯模块内全局，不新增运行时 ABI 符号。 */
LLVMValueRef zan_live_flag_global(zan_irgen_t *g) {
    LLVMValueRef gv = LLVMGetNamedGlobal(g->mod, "__zan_live_on");
    if (gv) return gv;
    LLVMTypeRef i8 = LLVMInt8TypeInContext(g->ctx);
    gv = LLVMAddGlobal(g->mod, i8, "__zan_live_on");
    LLVMSetLinkage(gv, LLVMInternalLinkage);
    LLVMSetInitializer(gv, LLVMConstInt(i8, 0, 0));
    return gv;
}

/* cond 为真才调用 fn(args...)（返回值丢弃）；结束时 builder 停在汇合块 */
void zan_emit_call_if(zan_irgen_t *g, LLVMValueRef cond, LLVMValueRef fn,
                      LLVMValueRef *args, unsigned n) {
    LLVMValueRef cur = LLVMGetBasicBlockParent(LLVMGetInsertBlock(g->builder));
    LLVMBasicBlockRef call_bb = LLVMAppendBasicBlockInContext(g->ctx, cur, "opt.call");
    LLVMBasicBlockRef done_bb = LLVMAppendBasicBlockInContext(g->ctx, cur, "opt.done");
    LLVMBuildCondBr(g->builder, cond, call_bb, done_bb);
    LLVMPositionBuilderAtEnd(g->builder, call_bb);
    zan_call2(g->builder, LLVMGlobalGetValueType(fn), fn, args, n, "");
    LLVMBuildBr(g->builder, done_bb);
    LLVMPositionBuilderAtEnd(g->builder, done_bb);
}

/* i1：注册表开关已开 */
LLVMValueRef zan_emit_live_on(zan_irgen_t *g) {
    LLVMTypeRef i8 = LLVMInt8TypeInContext(g->ctx);
    LLVMValueRef v = LLVMBuildLoad2(g->builder, i8, zan_live_flag_global(g), "live.on.v");
    LLVMSetAlignment(v, 1);
    LLVMSetOrdering(v, LLVMAtomicOrderingMonotonic);
    return LLVMBuildICmp(g->builder, LLVMIntNE, v, LLVMConstInt(i8, 0, 0), "live.on");
}
