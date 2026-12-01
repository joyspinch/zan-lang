/* Physical reflection ABI. TypeInfo retains its string header and 15 slots.
 * Each member table owns {record-pool pointer, payload-pool pointer, i32
 * IDs[]}. Decoding follows the table's pools, including TypeInfo returned by a
 * library; no consumer may substitute its own module's pools. Logical rows
 * exist only until demand projection and are removed before the module is
 * optimized. */
static LLVMValueRef refl_hdr_ptr(zan_irgen_t *g, LLVMValueRef ti, int off,
                                 const char *name);

static LLVMTypeRef refl_compact_row_type(zan_irgen_t *g, bool method) {
  LLVMTypeRef i32 = LLVMInt32TypeInContext(g->ctx);
  LLVMTypeRef elems[9] = {
      i32, i32, i32, i32, i32, i32, LLVMInt64TypeInContext(g->ctx), i32, i32};
  if (method) {
    elems[6] = i32;
    elems[7] = i32;
  }
  return LLVMStructTypeInContext(g->ctx, elems, method ? 8 : 9, 0);
}

/* CompactTable binary header (self-describing across --emit-lib boundaries):
 *   0: ptr  record_pool   (__zan.refl.compact.fields / .methods)
 *   1: ptr  payload_pool  (__zan.refl.compact.values)
 *   2: ptr  parent        (NULL for flat root tables)
 *   3: i32  split         (mode 1: parent_len; mode 2: own_len; mode 0: 0)
 *   4: i32  flags         (bits 0..1 = mode [0=flat, 1=prefix, 2=subseq],
 *                          bit 2 = u16 elements, bits 8..15 = nskip for mode 2)
 *   5: [M x i16/i32]      (mode 2 stores skips[0..nskip-1] then own[0..split-1])
 */
#define ZAN_REFL_CT_MODE_MASK 3u
#define ZAN_REFL_CT_MODE_FLAT 0u
#define ZAN_REFL_CT_MODE_PREFIX 1u
#define ZAN_REFL_CT_MODE_SUBSEQ 2u
#define ZAN_REFL_CT_FLAG_U16 4u
#define ZAN_REFL_CT_NSKIP_SHIFT 8u
#define ZAN_REFL_CT_MAX_SKIPS 64u

static LLVMTypeRef refl_compact_table_type_ex(zan_irgen_t *g, LLVMTypeRef elem,
                                              unsigned n) {
  LLVMTypeRef ptr = LLVMPointerType(LLVMInt8TypeInContext(g->ctx), 0);
  LLVMTypeRef i32 = LLVMInt32TypeInContext(g->ctx);
  return LLVMStructTypeInContext(
      g->ctx,
      (LLVMTypeRef[]){ptr, ptr, ptr, i32, i32, LLVMArrayType(elem, n)}, 6, 0);
}

static LLVMTypeRef refl_compact_header_type(zan_irgen_t *g) {
  return refl_compact_table_type_ex(g, LLVMInt8TypeInContext(g->ctx), 0);
}

static LLVMValueRef refl_table_id_fn(zan_irgen_t *g) {
  const char *name = "__zan_refl_tid";
  LLVMValueRef fn = LLVMGetNamedFunction(g->mod, name);
  if (fn)
    return fn;
  LLVMTypeRef ptr = LLVMPointerType(LLVMInt8TypeInContext(g->ctx), 0);
  LLVMTypeRef i16 = LLVMInt16TypeInContext(g->ctx);
  LLVMTypeRef i32 = LLVMInt32TypeInContext(g->ctx);
  LLVMTypeRef i64 = LLVMInt64TypeInContext(g->ctx);
  LLVMTypeRef fty = LLVMFunctionType(i32, (LLVMTypeRef[]){ptr, i64}, 2, 0);
  fn = LLVMAddFunction(g->mod, name, fty);
  LLVMSetLinkage(fn, LLVMInternalLinkage);

  refl_list_point_t saved = refl_list_save(g);
  LLVMBasicBlockRef entry = LLVMAppendBasicBlockInContext(g->ctx, fn, "entry");
  LLVMBasicBlockRef loop = LLVMAppendBasicBlockInContext(g->ctx, fn, "loop");
  LLVMBasicBlockRef flat = LLVMAppendBasicBlockInContext(g->ctx, fn, "flat");
  LLVMBasicBlockRef pfx = LLVMAppendBasicBlockInContext(g->ctx, fn, "pfx");
  LLVMBasicBlockRef pfx_up =
      LLVMAppendBasicBlockInContext(g->ctx, fn, "pfx.up");
  LLVMBasicBlockRef pfx_own =
      LLVMAppendBasicBlockInContext(g->ctx, fn, "pfx.own");
  LLVMBasicBlockRef sub = LLVMAppendBasicBlockInContext(g->ctx, fn, "sub");
  LLVMBasicBlockRef sub_own =
      LLVMAppendBasicBlockInContext(g->ctx, fn, "sub.own");
  LLVMBasicBlockRef sub_init =
      LLVMAppendBasicBlockInContext(g->ctx, fn, "sub.init");
  LLVMBasicBlockRef sk_head =
      LLVMAppendBasicBlockInContext(g->ctx, fn, "sk.head");
  LLVMBasicBlockRef sk_body =
      LLVMAppendBasicBlockInContext(g->ctx, fn, "sk.body");
  LLVMBasicBlockRef sk_u16 =
      LLVMAppendBasicBlockInContext(g->ctx, fn, "sk.u16");
  LLVMBasicBlockRef sk_u32 =
      LLVMAppendBasicBlockInContext(g->ctx, fn, "sk.u32");
  LLVMBasicBlockRef sk_cmp =
      LLVMAppendBasicBlockInContext(g->ctx, fn, "sk.cmp");
  LLVMBasicBlockRef sk_bump =
      LLVMAppendBasicBlockInContext(g->ctx, fn, "sk.bump");
  LLVMBasicBlockRef sub_up =
      LLVMAppendBasicBlockInContext(g->ctx, fn, "sub.up");
  LLVMBasicBlockRef rd = LLVMAppendBasicBlockInContext(g->ctx, fn, "rd");
  LLVMBasicBlockRef rd_u16 =
      LLVMAppendBasicBlockInContext(g->ctx, fn, "rd.u16");
  LLVMBasicBlockRef rd_u32 =
      LLVMAppendBasicBlockInContext(g->ctx, fn, "rd.u32");

  LLVMTypeRef hdr = refl_compact_header_type(g);
  LLVMValueRef p_tbl = LLVMGetParam(fn, 0);
  LLVMValueRef p_idx = LLVMGetParam(fn, 1);

  LLVMPositionBuilderAtEnd(g->builder, entry);
  LLVMBuildBr(g->builder, loop);

  LLVMPositionBuilderAtEnd(g->builder, loop);
  LLVMValueRef t_phi = LLVMBuildPhi(g->builder, ptr, "t");
  LLVMValueRef idx_phi = LLVMBuildPhi(g->builder, i64, "idx");
  LLVMValueRef split32 = LLVMBuildLoad2(
      g->builder, i32,
      LLVMBuildStructGEP2(g->builder, hdr, t_phi, 3, "splitp"), "split32");
  LLVMValueRef split = LLVMBuildZExt(g->builder, split32, i64, "split");
  LLVMValueRef flags = LLVMBuildLoad2(
      g->builder, i32,
      LLVMBuildStructGEP2(g->builder, hdr, t_phi, 4, "flagsp"), "flags");
  LLVMValueRef mode = LLVMBuildAnd(
      g->builder, flags, LLVMConstInt(i32, ZAN_REFL_CT_MODE_MASK, 0), "mode");
  LLVMValueRef is_u16 = LLVMBuildICmp(
      g->builder, LLVMIntNE,
      LLVMBuildAnd(g->builder, flags,
                   LLVMConstInt(i32, ZAN_REFL_CT_FLAG_U16, 0), "u16b"),
      LLVMConstInt(i32, 0, 0), "is.u16");
  LLVMValueRef data = LLVMBuildStructGEP2(g->builder, hdr, t_phi, 5, "data");
  LLVMValueRef sw = LLVMBuildSwitch(g->builder, mode, flat, 2);
  LLVMAddCase(sw, LLVMConstInt(i32, ZAN_REFL_CT_MODE_PREFIX, 0), pfx);
  LLVMAddCase(sw, LLVMConstInt(i32, ZAN_REFL_CT_MODE_SUBSEQ, 0), sub);

  LLVMPositionBuilderAtEnd(g->builder, pfx);
  LLVMBuildCondBr(g->builder,
                  LLVMBuildICmp(g->builder, LLVMIntULT, idx_phi, split, "inp"),
                  pfx_up, pfx_own);

  LLVMPositionBuilderAtEnd(g->builder, pfx_up);
  LLVMValueRef pfx_parent = LLVMBuildLoad2(
      g->builder, ptr, LLVMBuildStructGEP2(g->builder, hdr, t_phi, 2, "pp"),
      "parent");
  LLVMBuildBr(g->builder, loop);

  LLVMPositionBuilderAtEnd(g->builder, pfx_own);
  LLVMValueRef oidx = LLVMBuildSub(g->builder, idx_phi, split, "oidx");
  LLVMBuildBr(g->builder, rd);

  LLVMPositionBuilderAtEnd(g->builder, sub);
  LLVMValueRef nskip32 = LLVMBuildAnd(
      g->builder,
      LLVMBuildLShr(g->builder, flags,
                    LLVMConstInt(i32, ZAN_REFL_CT_NSKIP_SHIFT, 0), "nsr"),
      LLVMConstInt(i32, 0xFFu, 0), "nskip32");
  LLVMValueRef nskip = LLVMBuildZExt(g->builder, nskip32, i64, "nskip");
  LLVMBuildCondBr(g->builder,
                  LLVMBuildICmp(g->builder, LLVMIntULT, idx_phi, split, "ino"),
                  sub_own, sub_init);

  LLVMPositionBuilderAtEnd(g->builder, sub_own);
  LLVMValueRef soidx = LLVMBuildAdd(g->builder, nskip, idx_phi, "soidx");
  LLVMBuildBr(g->builder, rd);

  LLVMPositionBuilderAtEnd(g->builder, sub_init);
  LLVMValueRef bidx0 = LLVMBuildSub(g->builder, idx_phi, split, "bidx0");
  LLVMBuildBr(g->builder, sk_head);

  LLVMPositionBuilderAtEnd(g->builder, sk_head);
  LLVMValueRef k_phi = LLVMBuildPhi(g->builder, i64, "k");
  LLVMValueRef bidx_phi = LLVMBuildPhi(g->builder, i64, "bidx");
  LLVMBuildCondBr(
      g->builder,
      LLVMBuildICmp(g->builder, LLVMIntULT, k_phi, nskip, "skmore"), sk_body,
      sub_up);

  LLVMPositionBuilderAtEnd(g->builder, sk_body);
  LLVMBuildCondBr(g->builder, is_u16, sk_u16, sk_u32);

  LLVMPositionBuilderAtEnd(g->builder, sk_u16);
  LLVMValueRef sk16 = LLVMBuildZExt(
      g->builder,
      LLVMBuildLoad2(g->builder, i16,
                     LLVMBuildGEP2(g->builder, i16, data, &k_phi, 1, "sk16p"),
                     "sk16"),
      i64, "sk16.64");
  LLVMBuildBr(g->builder, sk_cmp);

  LLVMPositionBuilderAtEnd(g->builder, sk_u32);
  LLVMValueRef sk32 = LLVMBuildZExt(
      g->builder,
      LLVMBuildLoad2(g->builder, i32,
                     LLVMBuildGEP2(g->builder, i32, data, &k_phi, 1, "sk32p"),
                     "sk32"),
      i64, "sk32.64");
  LLVMBuildBr(g->builder, sk_cmp);

  LLVMPositionBuilderAtEnd(g->builder, sk_cmp);
  LLVMValueRef sk_val = LLVMBuildPhi(g->builder, i64, "sk");
  LLVMAddIncoming(sk_val, (LLVMValueRef[]){sk16, sk32},
                  (LLVMBasicBlockRef[]){sk_u16, sk_u32}, 2);
  LLVMBuildCondBr(
      g->builder,
      LLVMBuildICmp(g->builder, LLVMIntUGE, bidx_phi, sk_val, "skge"), sk_bump,
      sub_up);

  LLVMPositionBuilderAtEnd(g->builder, sk_bump);
  LLVMValueRef bidx1 =
      LLVMBuildAdd(g->builder, bidx_phi, LLVMConstInt(i64, 1, 0), "bidx1");
  LLVMValueRef k1 =
      LLVMBuildAdd(g->builder, k_phi, LLVMConstInt(i64, 1, 0), "k1");
  LLVMBuildBr(g->builder, sk_head);

  LLVMAddIncoming(k_phi, (LLVMValueRef[]){LLVMConstInt(i64, 0, 0), k1},
                  (LLVMBasicBlockRef[]){sub_init, sk_bump}, 2);
  LLVMAddIncoming(bidx_phi, (LLVMValueRef[]){bidx0, bidx1},
                  (LLVMBasicBlockRef[]){sub_init, sk_bump}, 2);

  LLVMPositionBuilderAtEnd(g->builder, sub_up);
  LLVMValueRef bidx_fin = LLVMBuildPhi(g->builder, i64, "bidx.fin");
  LLVMAddIncoming(bidx_fin, (LLVMValueRef[]){bidx_phi, bidx_phi},
                  (LLVMBasicBlockRef[]){sk_head, sk_cmp}, 2);
  LLVMValueRef sub_parent = LLVMBuildLoad2(
      g->builder, ptr, LLVMBuildStructGEP2(g->builder, hdr, t_phi, 2, "spp"),
      "sparent");
  LLVMBuildBr(g->builder, loop);

  LLVMAddIncoming(t_phi, (LLVMValueRef[]){p_tbl, pfx_parent, sub_parent},
                  (LLVMBasicBlockRef[]){entry, pfx_up, sub_up}, 3);
  LLVMAddIncoming(idx_phi, (LLVMValueRef[]){p_idx, idx_phi, bidx_fin},
                  (LLVMBasicBlockRef[]){entry, pfx_up, sub_up}, 3);

  LLVMPositionBuilderAtEnd(g->builder, flat);
  LLVMBuildBr(g->builder, rd);

  LLVMPositionBuilderAtEnd(g->builder, rd);
  LLVMValueRef ridx = LLVMBuildPhi(g->builder, i64, "ridx");
  LLVMAddIncoming(ridx, (LLVMValueRef[]){idx_phi, oidx, soidx},
                  (LLVMBasicBlockRef[]){flat, pfx_own, sub_own}, 3);
  LLVMBuildCondBr(g->builder, is_u16, rd_u16, rd_u32);

  LLVMPositionBuilderAtEnd(g->builder, rd_u16);
  LLVMValueRef v16 = LLVMBuildZExt(
      g->builder,
      LLVMBuildLoad2(g->builder, i16,
                     LLVMBuildGEP2(g->builder, i16, data, &ridx, 1, "id16p"),
                     "id16"),
      i32, "id16.32");
  LLVMBuildRet(g->builder, v16);

  LLVMPositionBuilderAtEnd(g->builder, rd_u32);
  LLVMValueRef v32 = LLVMBuildLoad2(
      g->builder, i32, LLVMBuildGEP2(g->builder, i32, data, &ridx, 1, "id32p"),
      "id32");
  LLVMBuildRet(g->builder, v32);

  refl_list_restore(g, saved);
  return fn;
}

/* After the row IDs, method tables may carry one attribute payload ID per row.
 * Only rows with ZAN_REFL_MF_DECLATTRS can read that optional column. */
static LLVMValueRef refl_table_id(zan_irgen_t *g, LLVMValueRef table,
                                  LLVMValueRef idx) {
  LLVMTypeRef ptr = LLVMPointerType(LLVMInt8TypeInContext(g->ctx), 0);
  LLVMTypeRef i32 = LLVMInt32TypeInContext(g->ctx);
  LLVMTypeRef i64 = LLVMInt64TypeInContext(g->ctx);
  LLVMTypeRef fty = LLVMFunctionType(i32, (LLVMTypeRef[]){ptr, i64}, 2, 0);
  return zan_call2(g->builder, fty, refl_table_id_fn(g),
                   (LLVMValueRef[]){table, idx}, 2, "refl.id");
}

/* The caller checks index bounds/table presence before emitting this load. */
static LLVMValueRef refl_member_row(zan_irgen_t *g, LLVMValueRef table,
                                    LLVMValueRef idx, bool method) {
  LLVMValueRef id = refl_table_id(g, table, idx);
  LLVMValueRef pool = refl_hdr_ptr(g, table, 0, "refl.pool");
  LLVMValueRef wide = LLVMBuildZExt(
      g->builder, id, LLVMInt64TypeInContext(g->ctx), "refl.id64");
  return LLVMBuildGEP2(g->builder, refl_compact_row_type(g, method), pool,
                       &wide, 1, "refl.row");
}

static LLVMValueRef refl_member_u32(zan_irgen_t *g, LLVMValueRef row,
                                    bool method, unsigned slot) {
  LLVMTypeRef i32 = LLVMInt32TypeInContext(g->ctx);
  LLVMValueRef p = LLVMBuildStructGEP2(
      g->builder, refl_compact_row_type(g, method), row, slot, "refl.u32p");
  return LLVMBuildZExt(g->builder,
                       LLVMBuildLoad2(g->builder, i32, p, "refl.u32"),
                       LLVMInt64TypeInContext(g->ctx), "refl.u64");
}

static LLVMValueRef refl_payload_ptr(zan_irgen_t *g, LLVMValueRef table,
                                     LLVMValueRef id) {
  LLVMTypeRef ptr = LLVMPointerType(LLVMInt8TypeInContext(g->ctx), 0);
  LLVMTypeRef header = refl_compact_header_type(g);
  LLVMValueRef pp =
      LLVMBuildStructGEP2(g->builder, header, table, 1, "refl.vpp");
  LLVMValueRef pool = LLVMBuildLoad2(g->builder, ptr, pp, "refl.values");
  LLVMValueRef wide = LLVMBuildZExt(
      g->builder, id, LLVMInt64TypeInContext(g->ctx), "refl.vid64");
  LLVMValueRef p =
      LLVMBuildGEP2(g->builder, ptr, pool, &wide, 1, "refl.valuep");
  return LLVMBuildLoad2(g->builder, ptr, p, "refl.value");
}

static LLVMValueRef refl_member_ptr(zan_irgen_t *g, LLVMValueRef table,
                                    LLVMValueRef row, LLVMValueRef slot) {
  /* All payload IDs precede the first non-i32 field. */
  LLVMTypeRef i32 = LLVMInt32TypeInContext(g->ctx);
  LLVMValueRef idp = LLVMBuildGEP2(g->builder, i32, row, &slot, 1, "refl.vidp");
  return refl_payload_ptr(g, table,
                          LLVMBuildLoad2(g->builder, i32, idp, "refl.vid"));
}

static LLVMValueRef refl_field_ptr(zan_irgen_t *g, LLVMValueRef table,
                                   LLVMValueRef row, unsigned slot) {
  return refl_member_ptr(g, table, row,
                         LLVMConstInt(LLVMInt64TypeInContext(g->ctx), slot, 0));
}

static LLVMValueRef refl_field_offset(zan_irgen_t *g, LLVMValueRef row) {
  LLVMValueRef p = LLVMBuildStructGEP2(
      g->builder, refl_compact_row_type(g, false), row, 6, "refl.offp");
  return LLVMBuildLoad2(g->builder, LLVMInt64TypeInContext(g->ctx), p,
                        "refl.off");
}

static unsigned refl_method_slot(int logical_off) {
  switch (logical_off) {
  case ZAN_REFL_MO_NAME:
    return 0;
  case ZAN_REFL_MO_RET:
    return 1;
  case ZAN_REFL_MO_PTYPES:
    return 2;
  case ZAN_REFL_MO_THUNK:
    return 3;
  case ZAN_REFL_MO_ATTRS:
    return 4;
  case ZAN_REFL_MO_RETKIND:
    return 5;
  case ZAN_REFL_MO_PCOUNT:
    return 6;
  default:
    return 7; /* flags */
  }
}

static LLVMValueRef refl_method_ptr(zan_irgen_t *g, LLVMValueRef table,
                                    LLVMValueRef row, int logical_off) {
  return refl_member_ptr(g, table, row,
                         LLVMConstInt(LLVMInt64TypeInContext(g->ctx),
                                      refl_method_slot(logical_off), 0));
}

static LLVMValueRef refl_method_int(zan_irgen_t *g, LLVMValueRef row,
                                    int logical_off) {
  return refl_member_u32(g, row, true, refl_method_slot(logical_off));
}

/* TypeInfo's direct indexed scalar APIs share this guarded entry. Invalid
 * indices/empty tables never form a load through a null table or payload pool.
 */
static LLVMValueRef refl_field_scalar_fn(zan_irgen_t *g) {
  const char *name = "__zan_refl_fscalar";
  LLVMValueRef fn = LLVMGetNamedFunction(g->mod, name);
  if (fn)
    return fn;
  LLVMTypeRef ptr = LLVMPointerType(LLVMInt8TypeInContext(g->ctx), 0);
  LLVMTypeRef i64 = LLVMInt64TypeInContext(g->ctx);
  LLVMTypeRef type =
      LLVMFunctionType(i64, (LLVMTypeRef[]){ptr, i64, i64}, 3, 0);
  fn = LLVMAddFunction(g->mod, name, type);
  LLVMSetLinkage(fn, LLVMInternalLinkage);
  refl_list_point_t saved = refl_list_save(g);
  LLVMBasicBlockRef entry = LLVMAppendBasicBlockInContext(g->ctx, fn, "entry");
  LLVMBasicBlockRef load = LLVMAppendBasicBlockInContext(g->ctx, fn, "load");
  LLVMBasicBlockRef flags = LLVMAppendBasicBlockInContext(g->ctx, fn, "flags");
  LLVMBasicBlockRef typeinfo =
      LLVMAppendBasicBlockInContext(g->ctx, fn, "typeinfo");
  LLVMBasicBlockRef offset =
      LLVMAppendBasicBlockInContext(g->ctx, fn, "offset");
  LLVMBasicBlockRef bad = LLVMAppendBasicBlockInContext(g->ctx, fn, "bad");
  g->current_fn = fn;
  LLVMPositionBuilderAtEnd(g->builder, entry);
  di_clear(g);
  LLVMValueRef ti = LLVMGetParam(fn, 0), idx = LLVMGetParam(fn, 1);
  LLVMValueRef table = refl_hdr_ptr(g, ti, ZAN_REFL_FIELDS_OFF, "refl.table");
  LLVMValueRef count = refl_hdr_i64(g, ti, ZAN_REFL_COUNT_OFF, "refl.count");
  LLVMValueRef valid =
      LLVMBuildAnd(g->builder,
                   LLVMBuildICmp(g->builder, LLVMIntSGE, idx,
                                 LLVMConstInt(i64, 0, 0), "refl.ge"),
                   LLVMBuildICmp(g->builder, LLVMIntSLT, idx, count, "refl.lt"),
                   "refl.valid");
  valid = LLVMBuildAnd(g->builder, valid,
                       LLVMBuildIsNotNull(g->builder, table, "refl.has"),
                       "refl.live");
  LLVMBuildCondBr(g->builder, valid, load, bad);
  LLVMPositionBuilderAtEnd(g->builder, load);
  LLVMValueRef row = refl_member_row(g, table, idx, false);
  LLVMValueRef sw = LLVMBuildSwitch(g->builder, LLVMGetParam(fn, 2), offset, 2);
  LLVMAddCase(sw, LLVMConstInt(i64, 0, 0), flags);
  LLVMAddCase(sw, LLVMConstInt(i64, 1, 0), typeinfo);
  LLVMPositionBuilderAtEnd(g->builder, flags);
  LLVMBuildRet(g->builder, refl_member_u32(g, row, false, 8));
  LLVMPositionBuilderAtEnd(g->builder, typeinfo);
  LLVMBuildRet(g->builder,
               LLVMBuildPtrToInt(g->builder, refl_field_ptr(g, table, row, 4),
                                 i64, "refl.ti"));
  LLVMPositionBuilderAtEnd(g->builder, offset);
  LLVMBuildRet(g->builder, refl_field_offset(g, row));
  LLVMPositionBuilderAtEnd(g->builder, bad);
  LLVMBuildRet(g->builder, LLVMConstInt(i64, 0, 0));
  refl_list_restore(g, saved);
  return fn;
}

/* Intern LLVM-uniqued complete constants. Hash collisions always compare the
 * original LLVM value; neither a name nor the hash establishes equality. */
typedef struct {
  LLVMValueRef *values;
  unsigned *buckets;
  unsigned count, cap, bucket_cap;
} refl_compact_pool_t;

static unsigned refl_compact_hash(LLVMValueRef value) {
  uintptr_t n = (uintptr_t)value;
  n ^= n >> 17;
  n *= (uintptr_t)0xed5ad4bbU;
  n ^= n >> 11;
  return (unsigned)n;
}

static void refl_compact_fail(zan_irgen_t *g, const char *reason) {
  zan_diag_emit_code(g->diag, DIAG_ERROR, (zan_loc_t){0}, 3101,
                     "reflection descriptor compaction failed: %s", reason);
}

static bool refl_compact_intern(refl_compact_pool_t *pool, LLVMValueRef value,
                                unsigned *out) {
  if (pool->count == UINT_MAX)
    return false;
  if (!pool->bucket_cap || pool->count >= pool->bucket_cap / 2) {
    unsigned cap = pool->bucket_cap ? pool->bucket_cap * 2 : 64;
    if (cap < pool->bucket_cap || cap > SIZE_MAX / sizeof(unsigned))
      return false;
    unsigned *buckets = (unsigned *)calloc(cap, sizeof(*buckets));
    if (!buckets)
      return false;
    for (unsigned i = 0; i < pool->count; i++) {
      unsigned b = refl_compact_hash(pool->values[i]) & (cap - 1);
      while (buckets[b])
        b = (b + 1) & (cap - 1);
      buckets[b] = i + 1;
    }
    free(pool->buckets);
    pool->buckets = buckets;
    pool->bucket_cap = cap;
  }
  unsigned b = refl_compact_hash(value) & (pool->bucket_cap - 1);
  while (pool->buckets[b]) {
    unsigned i = pool->buckets[b] - 1;
    if (pool->values[i] == value) {
      *out = i;
      return true;
    }
    b = (b + 1) & (pool->bucket_cap - 1);
  }
  if (pool->count == pool->cap) {
    unsigned cap = pool->cap ? pool->cap * 2 : 32;
    if (cap < pool->cap || cap > SIZE_MAX / sizeof(LLVMValueRef))
      return false;
    LLVMValueRef *values =
        (LLVMValueRef *)realloc(pool->values, (size_t)cap * sizeof(*values));
    if (!values)
      return false;
    pool->values = values;
    pool->cap = cap;
  }
  *out = pool->count;
  pool->values[pool->count++] = value;
  pool->buckets[b] = pool->count;
  return true;
}

static void refl_compact_dispose(refl_compact_pool_t *pool) {
  free(pool->values);
  free(pool->buckets);
}

static LLVMValueRef refl_compact_global(zan_irgen_t *g, LLVMTypeRef type,
                                        LLVMValueRef init, const char *name) {
  LLVMValueRef gv = LLVMAddGlobal(g->mod, type, name);
  LLVMSetInitializer(gv, init);
  LLVMSetLinkage(gv, LLVMPrivateLinkage);
  LLVMSetGlobalConstant(gv, 1);
  LLVMSetUnnamedAddress(gv, LLVMGlobalUnnamedAddr);
  return gv;
}

static LLVMValueRef refl_compact_source(LLVMValueRef value) {
  while (value && LLVMIsAConstantExpr(value)) {
    LLVMOpcode op = LLVMGetConstOpcode(value);
    if (op != LLVMBitCast && op != LLVMAddrSpaceCast)
      return NULL;
    value = LLVMGetOperand(value, 0);
  }
  return value && LLVMIsAGlobalVariable(value) ? value : NULL;
}

/* Canonicalize parameter arrays by their whole initializer. They otherwise have
 * fresh global addresses for each inherited copy of the same method. */
static LLVMValueRef refl_compact_params(zan_irgen_t *g, LLVMValueRef value,
                                        refl_compact_pool_t *params,
                                        refl_compact_pool_t *param_globals) {
  LLVMValueRef gv = refl_compact_source(value);
  if (!gv && LLVMIsAConstantExpr(value) &&
      LLVMGetConstOpcode(value) == LLVMGetElementPtr)
    gv = refl_compact_source(LLVMGetOperand(value, 0));
  if (!gv || !LLVMIsGlobalConstant(gv))
    return value;
  LLVMValueRef init = LLVMGetInitializer(gv);
  if (!init || LLVMGetTypeKind(LLVMTypeOf(init)) != LLVMArrayTypeKind)
    return value;
  unsigned id;
  if (!refl_compact_intern(params, init, &id))
    return NULL;
  if (id == param_globals->count) {
    unsigned ignored;
    if (!refl_compact_intern(param_globals, gv, &ignored))
      return NULL;
  }
  LLVMTypeRef ptr = LLVMPointerType(LLVMInt8TypeInContext(g->ctx), 0);
  return LLVMConstBitCast(param_globals->values[id], ptr);
}

static LLVMValueRef refl_compact_offset(zan_irgen_t *g, LLVMValueRef value) {
  if (LLVMIsAConstantInt(value))
    return value;
  /* Logical field offsets use ptrtoint(getelementptr T, null, 0, slot).
   * Distinct derived struct types describe the same inherited byte offset;
   * reduce with the module's target DataLayout before comparing whole rows. */
  if (!LLVMIsAConstantExpr(value) || LLVMGetConstOpcode(value) != LLVMPtrToInt)
    return value;
  LLVMValueRef gep = LLVMGetOperand(value, 0);
  if (!LLVMIsAConstantExpr(gep) ||
      LLVMGetConstOpcode(gep) != LLVMGetElementPtr ||
      LLVMGetNumOperands(gep) != 3 || !LLVMIsNull(LLVMGetOperand(gep, 0)))
    return value;
  LLVMValueRef first = LLVMGetOperand(gep, 1), slot = LLVMGetOperand(gep, 2);
  LLVMTypeRef st = LLVMGetGEPSourceElementType(gep);
  if (!LLVMIsAConstantInt(first) || LLVMConstIntGetZExtValue(first) != 0 ||
      !LLVMIsAConstantInt(slot) || LLVMGetTypeKind(st) != LLVMStructTypeKind)
    return value;
  unsigned long long index = LLVMConstIntGetZExtValue(slot);
  if (index >= LLVMCountStructElementTypes(st))
    return value;
  LLVMTargetDataRef layout = LLVMGetModuleDataLayout(g->mod);
  return LLVMConstInt(LLVMInt64TypeInContext(g->ctx),
                      LLVMOffsetOfElement(layout, st, (unsigned)index), 0);
}

typedef struct {
  LLVMValueRef source;
  LLVMValueRef target;
  uint32_t *ids;
  unsigned id_count;
  bool method;
  bool has_declattrs;
} refl_pending_table_t;

static bool refl_compact_collect_table(zan_irgen_t *g, LLVMValueRef source,
                                       bool method, refl_compact_pool_t *rows,
                                       refl_compact_pool_t *payloads,
                                       refl_compact_pool_t *params,
                                       refl_compact_pool_t *param_globals,
                                       refl_pending_table_t *out) {
  LLVMValueRef init = LLVMGetInitializer(source);
  LLVMTypeRef type = LLVMGlobalGetValueType(source);
  if (!init || LLVMGetTypeKind(type) != LLVMArrayTypeKind ||
      LLVMGetElementType(type) !=
          (method ? refl_method_type(g) : refl_field_type(g))) {
    refl_compact_fail(g, "unexpected logical member table");
    return false;
  }
  unsigned n = LLVMGetArrayLength(type);
  uint32_t *ids = (uint32_t *)calloc(
      n ? (size_t)n * (method ? 2 : 1) : 1, sizeof(*ids));
  if (!ids)
    return false;
  LLVMTypeRef i32 = LLVMInt32TypeInContext(g->ctx);
  LLVMTypeRef physical = refl_compact_row_type(g, method);
  const unsigned field_ptrs[] = {0, 1, 4, 6, 7, 8};
  const unsigned method_ptrs[] = {0, 1, 4, 5, 7};
  bool has_declattrs = false;
  for (unsigned i = 0; i < n; i++) {
    LLVMValueRef row = LLVMGetAggregateElement(init, i);
    LLVMValueRef values[9];
    unsigned ptrs = method ? 5 : 6;
    for (unsigned j = 0; j < ptrs; j++) {
      unsigned src = method ? method_ptrs[j] : field_ptrs[j];
      LLVMValueRef value = LLVMGetAggregateElement(row, src);
      if (method && src == 4)
        value = refl_compact_params(g, value, params, param_globals);
      unsigned id;
      if (!value || !refl_compact_intern(payloads, value, &id))
        goto fail;
      values[j] = LLVMConstInt(i32, id, 0);
    }
    const unsigned narrow_method[] = {2, 3, 6};
    const unsigned narrow_field[] = {2, 5};
    for (unsigned j = 0; j < (method ? 3U : 2U); j++) {
      LLVMValueRef value = LLVMGetAggregateElement(
          row, method ? narrow_method[j] : narrow_field[j]);
      if (!LLVMIsAConstantInt(value) ||
          LLVMConstIntGetZExtValue(value) > UINT32_MAX) {
        refl_compact_fail(g, "member scalar exceeds compact ABI range");
        goto fail;
      }
    }
    if (method) {
      values[5] = LLVMConstTrunc(LLVMGetAggregateElement(row, 2), i32);
      values[6] = LLVMConstTrunc(LLVMGetAggregateElement(row, 3), i32);
      unsigned flags =
          (unsigned)LLVMConstIntGetZExtValue(LLVMGetAggregateElement(row, 6));
      LLVMValueRef attrs = LLVMGetAggregateElement(row, 8);
      unsigned attr_id = 0;
      if (!LLVMIsNull(attrs)) {
        if (!refl_compact_intern(payloads, attrs, &attr_id))
          goto fail;
        flags |= ZAN_REFL_MF_DECLATTRS;
        has_declattrs = true;
      }
      ids[n + i] = attr_id;
      values[7] = LLVMConstInt(i32, flags, 0);
    } else {
      values[6] = refl_compact_offset(g, LLVMGetAggregateElement(row, 3));
      values[7] = LLVMConstTrunc(LLVMGetAggregateElement(row, 2), i32);
      values[8] = LLVMConstTrunc(LLVMGetAggregateElement(row, 5), i32);
    }
    unsigned id;
    if (!refl_compact_intern(
            rows, LLVMConstNamedStruct(physical, values, method ? 8 : 9), &id))
      goto fail;
    ids[i] = id;
  }
  out->source = source;
  out->target = NULL;
  out->ids = ids;
  out->id_count = has_declattrs ? n * 2 : n;
  out->method = method;
  out->has_declattrs = has_declattrs;
  return true;
fail:
  free(ids);
  return false;
}

static bool refl_compact_emit_tables(zan_irgen_t *g,
                                     refl_pending_table_t *ptabs,
                                     unsigned count) {
  if (!count)
    return true;
  unsigned *order = (unsigned *)malloc((size_t)count * sizeof(*order));
  if (!order)
    return false;
  for (unsigned i = 0; i < count; i++)
    order[i] = i;
  /* Sort by (id_count, original_index) ascending so parent tables are always
   * emitted before children and chains remain strictly acyclic. */
  for (unsigned gap = count / 2; gap > 0; gap /= 2) {
    for (unsigned i = gap; i < count; i++) {
      unsigned tmp = order[i];
      unsigned j = i;
      while (j >= gap) {
        unsigned a = order[j - gap];
        if (ptabs[a].id_count < ptabs[tmp].id_count ||
            (ptabs[a].id_count == ptabs[tmp].id_count && a < tmp))
          break;
        order[j] = a;
        j -= gap;
      }
      order[j] = tmp;
    }
  }

  LLVMTypeRef ptr = LLVMPointerType(LLVMInt8TypeInContext(g->ctx), 0);
  LLVMTypeRef i16 = LLVMInt16TypeInContext(g->ctx);
  LLVMTypeRef i32 = LLVMInt32TypeInContext(g->ctx);

  for (unsigned pos = 0; pos < count; pos++) {
    refl_pending_table_t *cur = &ptabs[order[pos]];
    uint32_t flat_max = 0;
    for (unsigned k = 0; k < cur->id_count; k++)
      if (cur->ids[k] > flat_max)
        flat_max = cur->ids[k];
    bool best_u16 = flat_max <= 65535u;
    unsigned best_mode = ZAN_REFL_CT_MODE_FLAT;
    int best_parent = -1;
    unsigned best_split = 0;
    unsigned best_nskip = 0;
    uint32_t best_skips[ZAN_REFL_CT_MAX_SKIPS];
    size_t best_bytes = (size_t)cur->id_count * (best_u16 ? 2u : 4u);

    if (!cur->has_declattrs) {
      for (unsigned ppos = 0; ppos < pos; ppos++) {
        unsigned pj = order[ppos];
        refl_pending_table_t *par = &ptabs[pj];
        if (par->method != cur->method || par->has_declattrs ||
            par->id_count < 4u)
          continue;
        /* Mode 1: exact base prefix (typical for class field inheritance). */
        if (par->id_count <= cur->id_count &&
            memcmp(cur->ids, par->ids, (size_t)par->id_count * sizeof(uint32_t)) ==
                0) {
          unsigned own_len = cur->id_count - par->id_count;
          uint32_t max_own = 0;
          for (unsigned k = par->id_count; k < cur->id_count; k++)
            if (cur->ids[k] > max_own)
              max_own = cur->ids[k];
          bool u16 = max_own <= 65535u;
          size_t bytes = (size_t)own_len * (u16 ? 2u : 4u);
          if (bytes < best_bytes) {
            best_bytes = bytes;
            best_mode = ZAN_REFL_CT_MODE_PREFIX;
            best_parent = (int)pj;
            best_split = par->id_count;
            best_u16 = u16;
            best_nskip = 0;
          }
        }
        /* Mode 2: own prefix + base subsequence with sorted skips (typical
         * for class method inheritance where derived overrides appear first). */
        if (par->id_count >= 16u) {
          int bi = (int)par->id_count - 1;
          int ii = (int)cur->id_count - 1;
          unsigned ns = 0;
          unsigned matched = 0;
          uint32_t tmp_skips[ZAN_REFL_CT_MAX_SKIPS];
          while (bi >= 0 && ii >= 0) {
            if (par->ids[bi] == cur->ids[ii]) {
              matched++;
              bi--;
              ii--;
            } else {
              if (ns >= ZAN_REFL_CT_MAX_SKIPS) {
                ns = ZAN_REFL_CT_MAX_SKIPS + 1u;
                break;
              }
              tmp_skips[ns++] = (uint32_t)bi;
              bi--;
            }
          }
          while (bi >= 0 && ns <= ZAN_REFL_CT_MAX_SKIPS) {
            if (ns >= ZAN_REFL_CT_MAX_SKIPS) {
              ns = ZAN_REFL_CT_MAX_SKIPS + 1u;
              break;
            }
            tmp_skips[ns++] = (uint32_t)bi;
            bi--;
          }
          if (ns <= ZAN_REFL_CT_MAX_SKIPS && matched >= 16u) {
            unsigned own_len = (unsigned)(ii + 1);
            uint32_t max_v = par->id_count - 1u;
            for (unsigned k = 0; k < own_len; k++)
              if (cur->ids[k] > max_v)
                max_v = cur->ids[k];
            bool u16 = max_v <= 65535u;
            size_t bytes = (size_t)(ns + own_len) * (u16 ? 2u : 4u);
            if (bytes < best_bytes) {
              best_bytes = bytes;
              best_mode = ZAN_REFL_CT_MODE_SUBSEQ;
              best_parent = (int)pj;
              best_split = own_len;
              best_u16 = u16;
              best_nskip = ns;
              for (unsigned k = 0; k < ns; k++)
                best_skips[k] = tmp_skips[ns - 1u - k];
            }
          }
        }
      }
    }

    unsigned payload_len = 0;
    if (best_mode == ZAN_REFL_CT_MODE_FLAT)
      payload_len = cur->id_count;
    else if (best_mode == ZAN_REFL_CT_MODE_PREFIX)
      payload_len = cur->id_count - best_split;
    else
      payload_len = best_nskip + best_split;

    LLVMTypeRef elem_ty = best_u16 ? i16 : i32;
    LLVMValueRef *elems =
        (LLVMValueRef *)calloc(payload_len ? payload_len : 1u, sizeof(*elems));
    if (!elems) {
      free(order);
      return false;
    }
    if (best_mode == ZAN_REFL_CT_MODE_FLAT) {
      for (unsigned k = 0; k < cur->id_count; k++)
        elems[k] = LLVMConstInt(elem_ty, cur->ids[k], 0);
    } else if (best_mode == ZAN_REFL_CT_MODE_PREFIX) {
      for (unsigned k = 0; k < payload_len; k++)
        elems[k] = LLVMConstInt(elem_ty, cur->ids[best_split + k], 0);
    } else {
      for (unsigned k = 0; k < best_nskip; k++)
        elems[k] = LLVMConstInt(elem_ty, best_skips[k], 0);
      for (unsigned k = 0; k < best_split; k++)
        elems[best_nskip + k] = LLVMConstInt(elem_ty, cur->ids[k], 0);
    }

    unsigned flags = best_mode | (best_u16 ? ZAN_REFL_CT_FLAG_U16 : 0u) |
                     ((best_nskip & 0xFFu) << ZAN_REFL_CT_NSKIP_SHIFT);
    LLVMValueRef parent_val =
        best_parent >= 0
            ? LLVMConstBitCast(ptabs[best_parent].target, ptr)
            : LLVMConstNull(ptr);
    LLVMTypeRef table_type = refl_compact_table_type_ex(g, elem_ty, payload_len);
    LLVMValueRef pool = cur->method ? g->refl_method_pool : g->refl_field_pool;
    cur->target = refl_compact_global(
        g, table_type,
        LLVMConstNamedStruct(
            table_type,
            (LLVMValueRef[]){LLVMConstBitCast(pool, ptr),
                             LLVMConstBitCast(g->refl_value_pool, ptr),
                             parent_val, LLVMConstInt(i32, best_split, 0),
                             LLVMConstInt(i32, flags, 0),
                             LLVMConstArray(elem_ty, elems, payload_len)},
            6),
        "__zan.refl.compact.table");
    free(elems);
  }
  free(order);
  return true;
}

static bool refl_compact_contains(const refl_compact_pool_t *pool,
                                  LLVMValueRef value) {
  if (!pool->bucket_cap)
    return false;
  unsigned b = refl_compact_hash(value) & (pool->bucket_cap - 1);
  while (pool->buckets[b]) {
    if (pool->values[pool->buckets[b] - 1] == value)
      return true;
    b = (b + 1) & (pool->bucket_cap - 1);
  }
  return false;
}

static bool refl_compact_is_root(LLVMValueRef value) {
  LLVMLinkage linkage = LLVMGetLinkage(value);
  if (LLVMGetDLLStorageClass(value) == LLVMDLLExportStorageClass)
    return true;
  return linkage != LLVMPrivateLinkage && linkage != LLVMInternalLinkage &&
         linkage != LLVMAvailableExternallyLinkage &&
         linkage != LLVMLinkOnceAnyLinkage &&
         linkage != LLVMLinkOnceODRLinkage && linkage != LLVMWeakODRLinkage;
}

/* A shared pool must never make an otherwise dead metadata cycle live. Trace
 * forward from emitted/exported definitions and appending roots before adding
 * any pool edges. Constants/functions are visited once, so cycles do not root
 * themselves. This mirrors GlobalDCE's conservative symbol reachability; later
 * instruction optimization can still discard roots, but no unrooted descriptor
 * is introduced into a live pool by merely having been generated earlier. */
static bool refl_compact_live_values(zan_irgen_t *g,
                                     refl_compact_pool_t *live) {
  unsigned ignored;
  for (LLVMValueRef f = LLVMGetFirstFunction(g->mod); f;
       f = LLVMGetNextFunction(f))
    if (!LLVMIsDeclaration(f) && refl_compact_is_root(f) &&
        !refl_compact_intern(live, f, &ignored))
      return false;
  for (LLVMValueRef v = LLVMGetFirstGlobal(g->mod); v; v = LLVMGetNextGlobal(v))
    if (LLVMGetInitializer(v) && refl_compact_is_root(v) &&
        !refl_compact_intern(live, v, &ignored))
      return false;
  for (LLVMValueRef a = LLVMGetFirstGlobalAlias(g->mod); a;
       a = LLVMGetNextGlobalAlias(a))
    if (refl_compact_is_root(a) && !refl_compact_intern(live, a, &ignored))
      return false;
  for (unsigned cursor = 0; cursor < live->count; cursor++) {
    LLVMValueRef v = live->values[cursor];
    if (LLVMIsAFunction(v)) {
      for (LLVMBasicBlockRef bb = LLVMGetFirstBasicBlock(v); bb;
           bb = LLVMGetNextBasicBlock(bb))
        for (LLVMValueRef inst = LLVMGetFirstInstruction(bb); inst;
             inst = LLVMGetNextInstruction(inst)) {
          int n = LLVMGetNumOperands(inst);
          for (int i = 0; i < n; i++) {
            LLVMValueRef operand = LLVMGetOperand(inst, (unsigned)i);
            if (LLVMIsConstant(operand) &&
                !refl_compact_intern(live, operand, &ignored))
              return false;
          }
        }
    } else if (LLVMIsAGlobalVariable(v)) {
      LLVMValueRef init = LLVMGetInitializer(v);
      if (init && !refl_compact_intern(live, init, &ignored))
        return false;
    } else if (LLVMIsAConstantExpr(v) || LLVMIsAConstantArray(v) ||
               LLVMIsAConstantStruct(v) || LLVMIsAConstantVector(v) ||
               LLVMIsAGlobalAlias(v) || LLVMIsABlockAddress(v)) {
      int n = LLVMGetNumOperands(v);
      for (int i = 0; i < n; i++) {
        LLVMValueRef operand = LLVMGetOperand(v, (unsigned)i);
        if (!refl_compact_intern(live, operand, &ignored))
          return false;
      }
    }
  }
  return true;
}

void refl_compact_member_tables(zan_irgen_t *g) {
  if (!g->refl_meta_count)
    return;
  LLVMTypeRef ptr = LLVMPointerType(LLVMInt8TypeInContext(g->ctx), 0);
  /* Forward globals keep cyclic field TypeInfo references constant. RAUW below
   * replaces these declarations with the final, exactly sized arrays. */
  g->refl_field_pool = LLVMAddGlobal(g->mod, refl_compact_row_type(g, false),
                                     "__zan.refl.compact.fields.pending");
  g->refl_method_pool = LLVMAddGlobal(g->mod, refl_compact_row_type(g, true),
                                      "__zan.refl.compact.methods.pending");
  g->refl_value_pool =
      LLVMAddGlobal(g->mod, ptr, "__zan.refl.compact.values.pending");
  refl_compact_pool_t fields = {0}, methods = {0}, payloads = {0};
  refl_compact_pool_t params = {0}, param_globals = {0}, sources = {0};
  refl_compact_pool_t live = {0};
  refl_pending_table_t *ptabs = NULL;
  unsigned ptab_count = 0, ptab_cap = 0;
  unsigned ignored;
  bool ok = refl_compact_live_values(g, &live) &&
            refl_compact_intern(&payloads, LLVMConstNull(ptr), &ignored);
  for (int i = 0; ok && i < g->refl_meta_count; i++) {
    if (!refl_compact_contains(&live, g->refl_metas[i].gv))
      continue;
    LLVMValueRef init = LLVMGetInitializer(g->refl_metas[i].gv);
    if (!init || LLVMIsNull(init))
      continue;
    const unsigned slots[] = {13, 0, 7, 9};
    for (unsigned k = 0; ok && k < 4; k++) {
      LLVMValueRef value = LLVMGetAggregateElement(init, slots[k]);
      if (LLVMIsNull(value))
        continue;
      LLVMValueRef source = refl_compact_source(value);
      if (!source) {
        ok = false;
        break;
      }
      unsigned id;
      ok = refl_compact_intern(&sources, source, &id);
      if (!ok || id < ptab_count)
        continue;
      if (ptab_count == ptab_cap) {
        unsigned ncap = ptab_cap ? ptab_cap * 2u : 32u;
        refl_pending_table_t *np = (refl_pending_table_t *)realloc(
            ptabs, (size_t)ncap * sizeof(*np));
        if (!np) {
          ok = false;
          break;
        }
        ptabs = np;
        ptab_cap = ncap;
      }
      bool method = k >= 2;
      ok = refl_compact_collect_table(g, source, method,
                                      method ? &methods : &fields, &payloads,
                                      &params, &param_globals,
                                      &ptabs[ptab_count]);
      if (ok)
        ptab_count++;
    }
  }
  if (ok)
    ok = refl_compact_emit_tables(g, ptabs, ptab_count);
  if (ok) {
    /* Sever only proven-unrooted metadata. Keep the string-shaped blob so
     * compiler-side caches never retain a deleted TypeInfo LLVM handle. */
    for (int i = 0; i < g->refl_meta_count; i++) {
      LLVMValueRef gv = g->refl_metas[i].gv;
      if (!refl_compact_contains(&live, gv))
        LLVMSetInitializer(gv, LLVMConstNull(LLVMGlobalGetValueType(gv)));
    }
    refl_compact_pool_t *pools[] = {&fields, &methods, &payloads};
    LLVMValueRef *globals[] = {&g->refl_field_pool, &g->refl_method_pool,
                               &g->refl_value_pool};
    const char *names[] = {"__zan.refl.compact.fields",
                           "__zan.refl.compact.methods",
                           "__zan.refl.compact.values"};
    LLVMTypeRef types[] = {refl_compact_row_type(g, false),
                           refl_compact_row_type(g, true), ptr};
    for (unsigned i = 0; i < 3; i++) {
      LLVMTypeRef array = LLVMArrayType(types[i], pools[i]->count);
      LLVMValueRef gv = refl_compact_global(
          g, array, LLVMConstArray(types[i], pools[i]->values, pools[i]->count),
          names[i]);
      LLVMReplaceAllUsesWith(*globals[i],
                             LLVMConstBitCast(gv, LLVMTypeOf(*globals[i])));
      LLVMDeleteGlobal(*globals[i]);
      *globals[i] = gv;
    }
    for (unsigned i = 0; i < ptab_count; i++) {
      LLVMReplaceAllUsesWith(
          ptabs[i].source,
          LLVMConstBitCast(ptabs[i].target, LLVMTypeOf(ptabs[i].source)));
      LLVMDeleteGlobal(ptabs[i].source);
    }
    for (int i = 0; i < g->refl_mtab_count; i++) {
      LLVMValueRef old = g->refl_mtabs[i].gv;
      for (unsigned j = 0; j < ptab_count; j++)
        if (old == ptabs[j].source) {
          g->refl_mtabs[i].gv = ptabs[j].target;
          break;
        }
    }
    /* Clear unreachable logical rows and parameter arrays, including
     * constants in dead cycles. GetFirstUse is deliberately not a liveness
     * criterion: the forward root closure above already made that decision. */
    for (LLVMValueRef gv = LLVMGetFirstGlobal(g->mod); gv;) {
      LLVMValueRef next = LLVMGetNextGlobal(gv);
      LLVMTypeRef type = LLVMGlobalGetValueType(gv);
      const char *name = LLVMGetValueName(gv);
      bool old_rows = LLVMGetTypeKind(type) == LLVMArrayTypeKind &&
                      (LLVMGetElementType(type) == refl_field_type(g) ||
                       LLVMGetElementType(type) == refl_method_type(g));
      bool old_params = name &&
                        (strncmp(name, "__zan.refl.ptypes.", 18) == 0 ||
                         strncmp(name, "__zan.refl.pnames.", 18) == 0) &&
                        !refl_compact_contains(&param_globals, gv);
      if (old_rows || old_params) {
        for (int i = 0; i < g->refl_mtab_count; i++)
          if (g->refl_mtabs[i].gv == gv)
            g->refl_mtabs[i].gv = NULL;
        LLVMReplaceAllUsesWith(gv, LLVMConstNull(LLVMTypeOf(gv)));
        LLVMDeleteGlobal(gv);
      }
      gv = next;
    }
  } else {
    refl_compact_fail(g, "out of memory or invalid member table");
  }
  for (unsigned i = 0; i < ptab_count; i++)
    free(ptabs[i].ids);
  free(ptabs);
  refl_compact_pool_t *all[] = {&fields,        &methods, &payloads, &params,
                                &param_globals, &sources, &live};
  for (unsigned i = 0; i < sizeof(all) / sizeof(all[0]); i++)
    refl_compact_dispose(all[i]);
}
