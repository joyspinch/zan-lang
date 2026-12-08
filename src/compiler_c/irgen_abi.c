#include "irgen_internal.h"
/* irgen_abi */

typedef enum {
  ABI_TARGET_WIN64,
  ABI_TARGET_SYSV64,
  ABI_TARGET_AARCH64,
  ABI_TARGET_UNSUPPORTED
} abi_target_t;

typedef enum {
  ABI_SLOT_DIRECT, /* passed as declared */
  ABI_SLOT_COERCE,
  ABI_SLOT_INDIRECT, /* passed as a pointer to a copy */
  ABI_SLOT_SRET
} abi_slot_kind_t;

typedef struct {
  abi_slot_kind_t kind;
  LLVMTypeRef ty;
  LLVMTypeRef parts[2];
  LLVMTypeRef wide_storage;
  int nparts;
  bool byval;
  unsigned stack_align;
} abi_slot_t;

static abi_target_t abi_target_of(zan_irgen_t *g) {
  const char *t = g->target_triple;
  if (t && t[0]) {
    if (strncmp(t, "x86_64", 6) == 0 || strncmp(t, "amd64", 5) == 0)
      return strstr(t, "windows") ? ABI_TARGET_WIN64 : ABI_TARGET_SYSV64;
    if (strncmp(t, "aarch64", 7) == 0 || strncmp(t, "arm64", 5) == 0)
      return ABI_TARGET_AARCH64;
    return ABI_TARGET_UNSUPPORTED;
  }
#if defined(_WIN64) || defined(_M_X64)
  return ABI_TARGET_WIN64;
#elif defined(__aarch64__)
  return ABI_TARGET_AARCH64;
#elif defined(__x86_64__)
  return ABI_TARGET_SYSV64;
#else
  return ABI_TARGET_UNSUPPORTED;
#endif
}

static bool abi_target_is_apple(zan_irgen_t *g) {
  const char *t = g->target_triple;
  if (t && t[0])
    return strstr(t, "apple") != NULL;
#if defined(__APPLE__)
  return true;
#else
  return false;
#endif
}
unsigned long abi_size_of(LLVMTypeRef t);
unsigned long abi_align_of(LLVMTypeRef t) {
  switch (LLVMGetTypeKind(t)) {
  case LLVMIntegerTypeKind: {
    unsigned long b = (LLVMGetIntTypeWidth(t) + 7) / 8;
    return b > 8 ? 8 : (b == 0 ? 1 : b);
  }
  case LLVMFloatTypeKind:
    return 4;
  case LLVMDoubleTypeKind:
    return 8;
  case LLVMPointerTypeKind:
    return 8;
  case LLVMArrayTypeKind:
    return abi_align_of(LLVMGetElementType(t));
  case LLVMStructTypeKind: {
    if (LLVMIsPackedStruct(t))
      return 1;
    unsigned n = LLVMCountStructElementTypes(t);
    unsigned long maxa = 1;
    for (unsigned i = 0; i < n; i++) {
      unsigned long a = abi_align_of(LLVMStructGetTypeAtIndex(t, i));
      if (a > maxa)
        maxa = a;
    }
    return maxa;
  }
  default:
    return 8;
  }
}

#define ABI_SIZE_MAX (1ULL << 40)

static uint64_t abi_size_of64(LLVMTypeRef t) {
  switch (LLVMGetTypeKind(t)) {
  case LLVMIntegerTypeKind:
    return ((uint64_t)LLVMGetIntTypeWidth(t) + 7) / 8;
  case LLVMFloatTypeKind:
    return 4;
  case LLVMDoubleTypeKind:
    return 8;
  case LLVMPointerTypeKind:
    return 8;
  case LLVMArrayTypeKind: {
    uint64_t es = abi_size_of64(LLVMGetElementType(t));
    uint64_t n = (uint64_t)LLVMGetArrayLength(t);
    if (es != 0 && n > ABI_SIZE_MAX / es)
      return ABI_SIZE_MAX;
    return n * es;
  }
  case LLVMStructTypeKind: {
    bool packed = LLVMIsPackedStruct(t);
    unsigned n = LLVMCountStructElementTypes(t);
    uint64_t off = 0, maxa = 1;
    for (unsigned i = 0; i < n; i++) {
      LLVMTypeRef f = LLVMStructGetTypeAtIndex(t, i);
      uint64_t a = packed ? 1 : (uint64_t)abi_align_of(f);
      if (a > maxa)
        maxa = a;
      off = (off + a - 1) & ~(a - 1);
      off += abi_size_of64(f);
      if (off > ABI_SIZE_MAX)
        return ABI_SIZE_MAX;
    }
    return (off + maxa - 1) & ~(maxa - 1);
  }
  default:
    return 8;
  }
}
unsigned long abi_size_of(LLVMTypeRef t) {
  uint64_t s = abi_size_of64(t);
  if (s > 0xFFFFFFFFULL)
    s = 0xFFFFFFFFULL;
  return (unsigned long)s;
}

static bool abi_is_aggregate(LLVMTypeRef t) {
  LLVMTypeKind k = LLVMGetTypeKind(t);
  return k == LLVMStructTypeKind || k == LLVMArrayTypeKind;
}

typedef enum {
  SYSV_NONE = 0,
  SYSV_SSE,
  SYSV_INTEGER,
  SYSV_MEMORY
} sysv_class_t;

typedef struct {
  sysv_class_t cls[2];
  bool has_double[2];
  unsigned long used[2];
  unsigned long size;
  bool memory;
} sysv_info_t;

static void sysv_merge(sysv_info_t *in, unsigned long off, unsigned long width,
                       sysv_class_t c, bool is_double) {
  int eb = (int)(off / 8);
  if (eb < 0 || eb > 1) {
    in->memory = true;
    return;
  }
  if (c == SYSV_INTEGER)
    in->cls[eb] = SYSV_INTEGER;
  else if (in->cls[eb] == SYSV_NONE)
    in->cls[eb] = SYSV_SSE;
  if (c == SYSV_SSE && is_double)
    in->has_double[eb] = true;
  unsigned long end = off % 8 + width;
  if (end > 8)
    end = 8;
  if (end > in->used[eb])
    in->used[eb] = end;
}

static void sysv_walk(LLVMTypeRef t, unsigned long off, sysv_info_t *in) {
  switch (LLVMGetTypeKind(t)) {
  case LLVMIntegerTypeKind:
  case LLVMPointerTypeKind: {
    unsigned long w = abi_size_of(t);
    sysv_merge(in, off, w > 8 ? 8 : w, SYSV_INTEGER, false);
    if (w > 8)
      sysv_merge(in, off + 8, w - 8, SYSV_INTEGER, false);
    break;
  }
  case LLVMFloatTypeKind:
    sysv_merge(in, off, 4, SYSV_SSE, false);
    break;
  case LLVMDoubleTypeKind:
    sysv_merge(in, off, 8, SYSV_SSE, true);
    break;
  case LLVMArrayTypeKind: {
    LLVMTypeRef el = LLVMGetElementType(t);
    unsigned long es = abi_size_of(el);
    for (unsigned i = 0; i < LLVMGetArrayLength(t); i++)
      sysv_walk(el, off + i * es, in);
    break;
  }
  case LLVMStructTypeKind: {
    bool packed = LLVMIsPackedStruct(t);
    unsigned n = LLVMCountStructElementTypes(t);
    unsigned long fo = off;
    for (unsigned i = 0; i < n; i++) {
      LLVMTypeRef f = LLVMStructGetTypeAtIndex(t, i);
      unsigned long a = packed ? 1 : abi_align_of(f);
      fo = (fo + a - 1) & ~(a - 1);
      sysv_walk(f, fo, in);
      fo += abi_size_of(f);
    }
    break;
  }
  default:
    in->memory = true;
    break;
  }
}

static void sysv_classify(LLVMTypeRef t, sysv_info_t *in) {
  memset(in, 0, sizeof(*in));
  in->size = abi_size_of(t);
  if (in->size > 16 || in->size == 0) {
    in->memory = true;
    return;
  }
  sysv_walk(t, 0, in);
}

static LLVMTypeRef sysv_part_type(zan_irgen_t *g, sysv_info_t *in, int eb) {
  unsigned long rest = in->size - (unsigned long)eb * 8;
  unsigned long bytes = rest > 8 ? 8 : rest;
  if (in->used[eb] && in->used[eb] < bytes)
    bytes = in->used[eb];
  if (in->cls[eb] == SYSV_INTEGER)
    return LLVMIntTypeInContext(g->ctx, (unsigned)(bytes * 8));
  if (in->has_double[eb])
    return LLVMDoubleTypeInContext(g->ctx);
  if (bytes > 4)
    return LLVMVectorType(LLVMFloatTypeInContext(g->ctx), 2);
  return LLVMFloatTypeInContext(g->ctx);
}

typedef struct {
  unsigned integer;
  unsigned sse;
} sysv_regs_t;

static void sysv_assign_arg_regs(abi_slot_t *slot, sysv_regs_t *free_regs) {
  if (slot->kind == ABI_SLOT_INDIRECT)
    return; /* byval uses the stack */

  bool coerced = slot->kind == ABI_SLOT_COERCE;
  unsigned integer = 0, sse = 0;
  int nparts = coerced ? slot->nparts : 1;
  for (int i = 0; i < nparts; i++) {
    LLVMTypeRef part = coerced ? slot->parts[i] : slot->ty;
    switch (LLVMGetTypeKind(part)) {
    case LLVMIntegerTypeKind:
      integer += (LLVMGetIntTypeWidth(part) + 63) / 64;
      break;
    case LLVMPointerTypeKind:
      integer++;
      break;
    case LLVMFloatTypeKind:
    case LLVMDoubleTypeKind:
    case LLVMVectorTypeKind: /* two floats in one SSE eightbyte */
      sse++;
      break;
    default:
      break;
    }
  }

  if (integer <= free_regs->integer && sse <= free_regs->sse) {
    free_regs->integer -= integer;
    free_regs->sse -= sse;
  } else if (coerced && (integer != 1 || sse != 0)) {
    /* Spill the whole aggregate without consuming either register bank.
     * A single INTEGER eightbyte already spills as one LLVM argument. */
    slot->kind = ABI_SLOT_INDIRECT;
    slot->byval = true;
  }
}

static bool aarch64_hfa(LLVMTypeRef t, LLVMTypeRef *base, int *count) {
  switch (LLVMGetTypeKind(t)) {
  case LLVMFloatTypeKind:
  case LLVMDoubleTypeKind:
    if (*base && *base != t)
      return false;
    *base = t;
    (*count)++;
    return *count <= 4;
  case LLVMArrayTypeKind: {
    LLVMTypeRef el = LLVMGetElementType(t);
    for (unsigned i = 0; i < LLVMGetArrayLength(t); i++)
      if (!aarch64_hfa(el, base, count))
        return false;
    return true;
  }
  case LLVMStructTypeKind: {
    unsigned n = LLVMCountStructElementTypes(t);
    for (unsigned i = 0; i < n; i++)
      if (!aarch64_hfa(LLVMStructGetTypeAtIndex(t, i), base, count))
        return false;
    return true;
  }
  default:
    return false;
  }
}

static void abi_classify(zan_irgen_t *g, abi_target_t tgt, LLVMTypeRef ty,
                         bool is_return, abi_slot_t *slot) {
  memset(slot, 0, sizeof(*slot));
  slot->ty = ty;
  slot->kind = ABI_SLOT_DIRECT;
  if (!abi_is_aggregate(ty))
    return;

  unsigned long size = abi_size_of(ty);

  if (tgt == ABI_TARGET_WIN64) {
    if (size == 1 || size == 2 || size == 4 || size == 8) {
      slot->kind = ABI_SLOT_COERCE;
      slot->parts[0] = LLVMIntTypeInContext(g->ctx, (unsigned)(size * 8));
      slot->nparts = 1;
    } else {
      slot->kind = is_return ? ABI_SLOT_SRET : ABI_SLOT_INDIRECT;
    }
    return;
  }

  if (tgt == ABI_TARGET_SYSV64) {
    sysv_info_t in;
    sysv_classify(ty, &in);
    if (in.memory) {
      slot->kind = is_return ? ABI_SLOT_SRET : ABI_SLOT_INDIRECT;
      slot->byval = !is_return;
      return;
    }
    slot->kind = ABI_SLOT_COERCE;
    slot->parts[0] = sysv_part_type(g, &in, 0);
    slot->nparts = 1;
    if (in.size > 8) {
      slot->parts[1] = sysv_part_type(g, &in, 1);
      slot->nparts = 2;
    }
    return;
  }

  if (tgt == ABI_TARGET_AARCH64) {
    LLVMTypeRef base = NULL;
    int count = 0;
    if (aarch64_hfa(ty, &base, &count) && base && count > 0 && count <= 4) {
      if (is_return)
        return;
      slot->kind = ABI_SLOT_COERCE;
      slot->parts[0] = LLVMArrayType(base, (unsigned)count);
      slot->nparts = 1;
      if (!abi_target_is_apple(g))
        slot->stack_align = 8;
      return;
    }
    if (size > 16) {
      slot->kind = is_return ? ABI_SLOT_SRET : ABI_SLOT_INDIRECT;
      return;
    }
    slot->kind = ABI_SLOT_COERCE;
    slot->nparts = 1;
    if (size <= 8) {
      slot->parts[0] = is_return
                           ? LLVMIntTypeInContext(g->ctx, (unsigned)(size * 8))
                           : LLVMInt64TypeInContext(g->ctx);
    } else {
      slot->parts[0] = LLVMArrayType(LLVMInt64TypeInContext(g->ctx), 2);
    }
    if (abi_size_of(slot->parts[0]) > size)
      slot->wide_storage = slot->parts[0];
    return;
  }
}

static void abi_add_type_attr(zan_irgen_t *g, LLVMValueRef fn,
                              LLVMValueRef call, unsigned idx, const char *name,
                              LLVMTypeRef ty) {
  unsigned kind = LLVMGetEnumAttributeKindForName(name, strlen(name));
  if (!kind)
    return;
  if (fn)
    LLVMAddAttributeAtIndex(fn, idx, LLVMCreateTypeAttribute(g->ctx, kind, ty));
  if (call)
    LLVMAddCallSiteAttribute(call, idx,
                             LLVMCreateTypeAttribute(g->ctx, kind, ty));
}

static void abi_add_int_attr(zan_irgen_t *g, LLVMValueRef fn, LLVMValueRef call,
                             unsigned idx, const char *name, uint64_t val) {
  unsigned kind = LLVMGetEnumAttributeKindForName(name, strlen(name));
  if (!kind)
    return;
  if (fn)
    LLVMAddAttributeAtIndex(fn, idx,
                            LLVMCreateEnumAttribute(g->ctx, kind, val));
  if (call)
    LLVMAddCallSiteAttribute(call, idx,
                             LLVMCreateEnumAttribute(g->ctx, kind, val));
}

static const char *abi_int_ext_attr(zan_type_t *t) {
  if (!t)
    return NULL;
  switch (t->kind) {
  case TYPE_BOOL:
  case TYPE_BYTE:
  case TYPE_USHORT:
    return "zeroext";
  case TYPE_SBYTE:
  case TYPE_SHORT:
    return "signext";
  default:
    return NULL;
  }
}
void abi_add_int_ext_attrs(zan_irgen_t *g, LLVMValueRef fn, zan_type_t *ret,
                           zan_type_t **ptypes, int pc) {
  const char *r = abi_int_ext_attr(ret);
  if (r)
    abi_add_int_attr(g, fn, NULL, (unsigned)LLVMAttributeReturnIndex, r, 0);
  for (int i = 0; i < pc; i++) {
    const char *a = abi_int_ext_attr(ptypes[i]);
    if (a)
      abi_add_int_attr(g, fn, NULL, (unsigned)(i + 1), a, 0);
  }
}

static LLVMValueRef abi_byte_ptr(zan_irgen_t *g, LLVMValueRef base,
                                 unsigned long off) {
  if (off == 0)
    return base;
  LLVMTypeRef i8 = LLVMInt8TypeInContext(g->ctx);
  LLVMValueRef idx = LLVMConstInt(LLVMInt64TypeInContext(g->ctx), off, 0);
  return LLVMBuildInBoundsGEP2(g->builder, i8, base, &idx, 1, "abi.off");
}

static LLVMValueRef abi_slot_alloca(zan_irgen_t *g, const abi_slot_t *slot,
                                    const char *name) {
  /* AArch64 can use a wider ABI carrier than the declared aggregate. */
  LLVMTypeRef storage = slot->wide_storage ? slot->wide_storage : slot->ty;
  LLVMValueRef tmp = LLVMBuildAlloca(g->builder, storage, name);
  unsigned align = (unsigned)abi_align_of(storage);
  LLVMSetAlignment(tmp, align < 8 ? 8 : align);
  return tmp;
}

static void abi_pending_add(zan_irgen_t *g, const char *name) {
  for (int i = 0; i < g->abi_pending_count; i++)
    if (strcmp(g->abi_pending[i], name) == 0)
      return;
  if (!ZAN_TAB_ENSURE(g->abi_pending, g->abi_pending_count, g->abi_pending_cap,
                      8))
    return;
  size_t n = strlen(name) + 1;
  char *copy = (char *)malloc(n);
  if (!copy)
    return;
  memcpy(copy, name, n);
  g->abi_pending[g->abi_pending_count++] = copy;
}
void abi_pending_report(zan_irgen_t *g) {
  if (g->abi_pending_count == 0)
    return;
  for (LLVMValueRef f = LLVMGetFirstFunction(g->mod); f;
       f = LLVMGetNextFunction(f)) {
    if (LLVMCountBasicBlocks(f) == 0)
      continue;
    for (LLVMBasicBlockRef bb = LLVMGetFirstBasicBlock(f); bb;
         bb = LLVMGetNextBasicBlock(bb)) {
      for (LLVMValueRef inst = LLVMGetFirstInstruction(bb); inst;
           inst = LLVMGetNextInstruction(inst)) {
        unsigned op = LLVMGetInstructionOpcode(inst);
        if (op != LLVMCall && op != LLVMInvoke)
          continue;
        LLVMValueRef callee = LLVMGetCalledValue(inst);
        const char *name = callee ? LLVMGetValueName(callee) : NULL;
        if (!name || !name[0])
          continue;
        for (int i = 0; i < g->abi_pending_count; i++) {
          if (strcmp(g->abi_pending[i], name) != 0)
            continue;
          zan_diag_emit_code(
              g->diag, DIAG_ERROR, zan_loc(0, 0, 0, 0), 4000,
              "call to extern '%s' passes a struct by value, "
              "which has no C ABI classification for target '%s'",
              name, g->target_triple[0] ? g->target_triple : "host");
          break;
        }
      }
    }
  }
}
/* A Zan-level function type (structs as first-class LLVM aggregates) lowered to
 * the target C ABI: sret / byval / pointer-to-copy / coerced register views. */
typedef struct {
  abi_target_t tgt;
  unsigned pc;
  LLVMTypeRef *zan_params;
  LLVMTypeRef zan_ret;
  abi_slot_t ret_slot;
  abi_slot_t *arg_slots;
  bool sret;
  LLVMTypeRef c_ret;
  LLVMTypeRef c_ft;
} abi_sig_t;

static void abi_sig_free(abi_sig_t *s) {
  free(s->zan_params);
  free(s->arg_slots);
  s->zan_params = NULL;
  s->arg_slots = NULL;
}

static bool abi_sig_has_aggregate(LLVMTypeRef zan_ft) {
  if (abi_is_aggregate(LLVMGetReturnType(zan_ft)))
    return true;
  unsigned pc = LLVMCountParamTypes(zan_ft);
  if (pc == 0)
    return false;
  LLVMTypeRef *ps = (LLVMTypeRef *)calloc(pc, sizeof(LLVMTypeRef));
  if (!ps)
    return false;
  LLVMGetParamTypes(zan_ft, ps);
  bool any = false;
  for (unsigned i = 0; i < pc && !any; i++)
    any = abi_is_aggregate(ps[i]);
  free(ps);
  return any;
}

/* 1 = lowered, 0 = no aggregate (call as declared), -1 = no ABI for target. */
static int abi_sig_build(zan_irgen_t *g, LLVMTypeRef zan_ft, abi_sig_t *s) {
  memset(s, 0, sizeof(*s));
  if (!abi_sig_has_aggregate(zan_ft))
    return 0;
  s->tgt = abi_target_of(g);
  if (s->tgt == ABI_TARGET_UNSUPPORTED)
    return -1;
  s->pc = LLVMCountParamTypes(zan_ft);
  s->zan_params = (LLVMTypeRef *)calloc(s->pc ? s->pc : 1, sizeof(LLVMTypeRef));
  s->arg_slots = (abi_slot_t *)calloc(s->pc ? s->pc : 1, sizeof(abi_slot_t));
  LLVMTypeRef *c_params =
      (LLVMTypeRef *)calloc((size_t)s->pc * 2 + 1, sizeof(LLVMTypeRef));
  if (!s->zan_params || !s->arg_slots || !c_params) {
    free(c_params);
    abi_sig_free(s);
    return -1;
  }
  if (s->pc)
    LLVMGetParamTypes(zan_ft, s->zan_params);
  s->zan_ret = LLVMGetReturnType(zan_ft);
  abi_classify(g, s->tgt, s->zan_ret, true, &s->ret_slot);
  s->sret = (s->ret_slot.kind == ABI_SLOT_SRET);
  /* A SysV hidden result pointer occupies the first integer argument register. */
  sysv_regs_t free_regs = {s->sret ? 5 : 6, 8};
  for (unsigned i = 0; i < s->pc; i++) {
    abi_classify(g, s->tgt, s->zan_params[i], false, &s->arg_slots[i]);
    if (s->tgt == ABI_TARGET_SYSV64)
      sysv_assign_arg_regs(&s->arg_slots[i], &free_regs);
  }
  unsigned cn = 0;
  LLVMTypeRef ptr_ty = LLVMPointerType(LLVMInt8TypeInContext(g->ctx), 0);
  if (s->sret)
    c_params[cn++] = ptr_ty;
  for (unsigned i = 0; i < s->pc; i++) {
    abi_slot_t *a = &s->arg_slots[i];
    if (a->kind == ABI_SLOT_COERCE)
      for (int k = 0; k < a->nparts; k++)
        c_params[cn++] = a->parts[k];
    else if (a->kind == ABI_SLOT_INDIRECT)
      c_params[cn++] = ptr_ty;
    else
      c_params[cn++] = s->zan_params[i];
  }
  s->c_ret = LLVMVoidTypeInContext(g->ctx);
  if (!s->sret) {
    if (s->ret_slot.kind == ABI_SLOT_COERCE)
      s->c_ret = s->ret_slot.nparts == 1
                     ? s->ret_slot.parts[0]
                     : LLVMStructTypeInContext(g->ctx, s->ret_slot.parts, 2, 0);
    else
      s->c_ret = s->zan_ret;
  }
  s->c_ft = LLVMFunctionType(s->c_ret, c_params, cn, 0);
  free(c_params);
  return 1;
}

/* sret / byval / alignstack attributes on a C-ABI function (fn) or call site. */
static void abi_sig_add_attrs(zan_irgen_t *g, const abi_sig_t *s,
                              LLVMValueRef fn, LLVMValueRef call) {
  if (s->sret) {
    abi_add_type_attr(g, fn, call, 1, "sret", s->zan_ret);
    abi_add_int_attr(g, fn, call, 1, "align", abi_align_of(s->zan_ret));
  }
  unsigned ai = s->sret ? 2 : 1;
  for (unsigned i = 0; i < s->pc; i++) {
    const abi_slot_t *a = &s->arg_slots[i];
    if (a->kind == ABI_SLOT_COERCE) {
      if (a->stack_align)
        abi_add_int_attr(g, fn, call, ai, "alignstack", a->stack_align);
      ai += (unsigned)a->nparts;
      continue;
    }
    if (a->kind == ABI_SLOT_INDIRECT && a->byval) {
      unsigned long al = abi_align_of(s->zan_params[i]);
      abi_add_type_attr(g, fn, call, ai, "byval", s->zan_params[i]);
      abi_add_int_attr(g, fn, call, ai, "align", al < 8 ? 8 : al);
    }
    if (a->stack_align)
      abi_add_int_attr(g, fn, call, ai, "alignstack", a->stack_align);
    ai++;
  }
}

/* Emits a C-ABI call of callee (typed s->c_ft) at the builder position from
 * Zan-level argument values; returns the Zan-level result (NULL for void). */
static LLVMValueRef abi_sig_emit_call(zan_irgen_t *g, const abi_sig_t *s,
                                      LLVMValueRef callee,
                                      LLVMValueRef *zan_args, unsigned cc) {
  LLVMValueRef *c_args =
      (LLVMValueRef *)calloc((size_t)s->pc * 2 + 1, sizeof(LLVMValueRef));
  if (!c_args)
    return NULL;
  unsigned an = 0;
  LLVMValueRef ret_tmp = NULL;
  if (s->sret) {
    ret_tmp = emit_entry_alloca(g, s->zan_ret, "abi.sret");
    LLVMSetAlignment(ret_tmp, (unsigned)abi_align_of(s->zan_ret));
    c_args[an++] = ret_tmp;
  }
  for (unsigned i = 0; i < s->pc; i++) {
    const abi_slot_t *a = &s->arg_slots[i];
    LLVMValueRef v = zan_args[i];
    if (a->kind == ABI_SLOT_DIRECT) {
      c_args[an++] = v;
      continue;
    }
    LLVMTypeRef storage = a->wide_storage ? a->wide_storage : a->ty;
    LLVMValueRef tmp = emit_entry_alloca(g, storage, "abi.arg");
    unsigned al = (unsigned)abi_align_of(storage);
    LLVMSetAlignment(tmp, al < 8 ? 8 : al);
    if (a->wide_storage)
      LLVMBuildStore(g->builder, LLVMConstNull(a->wide_storage), tmp);
    LLVMBuildStore(g->builder, v, tmp);
    if (a->kind == ABI_SLOT_INDIRECT) {
      c_args[an++] = tmp;
      continue;
    }
    for (int k = 0; k < a->nparts; k++) {
      LLVMValueRef p = abi_byte_ptr(g, tmp, (unsigned long)k * 8);
      c_args[an++] = LLVMBuildLoad2(g->builder, a->parts[k], p, "abi.part");
    }
  }
  LLVMValueRef call = LLVMBuildCall2(
      g->builder, s->c_ft, callee, c_args, an,
      LLVMGetTypeKind(s->c_ret) == LLVMVoidTypeKind ? "" : "abi.call");
  LLVMSetInstructionCallConv(call, cc);
  abi_sig_add_attrs(g, s, NULL, call);
  free(c_args);

  if (LLVMGetTypeKind(s->zan_ret) == LLVMVoidTypeKind)
    return NULL;
  if (s->sret)
    return LLVMBuildLoad2(g->builder, s->zan_ret, ret_tmp, "abi.ret");
  if (s->ret_slot.kind == ABI_SLOT_COERCE) {
    LLVMTypeRef storage =
        s->ret_slot.wide_storage ? s->ret_slot.wide_storage : s->zan_ret;
    LLVMValueRef tmp = emit_entry_alloca(g, storage, "abi.rettmp");
    unsigned al = (unsigned)abi_align_of(storage);
    LLVMSetAlignment(tmp, al < 8 ? 8 : al);
    for (int k = 0; k < s->ret_slot.nparts; k++) {
      LLVMValueRef part =
          s->ret_slot.nparts == 1
              ? call
              : LLVMBuildExtractValue(g->builder, call, (unsigned)k, "abi.rp");
      LLVMBuildStore(g->builder, part,
                     abi_byte_ptr(g, tmp, (unsigned long)k * 8));
    }
    return LLVMBuildLoad2(g->builder, s->zan_ret, tmp, "abi.ret");
  }
  return call;
}

LLVMValueRef abi_extern_thunk(zan_irgen_t *g, const char *name,
                              LLVMTypeRef zan_ft) {
  abi_sig_t s;
  int r = abi_sig_build(g, zan_ft, &s);
  if (r == 0)
    return NULL;
  if (r < 0) {
    abi_pending_add(g, name);
    return NULL;
  }

  LLVMValueRef c_fn = LLVMGetNamedFunction(g->mod, name);
  if (!c_fn) {
    c_fn = LLVMAddFunction(g->mod, name, s.c_ft);
    abi_sig_add_attrs(g, &s, c_fn, NULL);
  }

  char tname[320];
  snprintf(tname, sizeof(tname), "zan.abi.%s", name);
  LLVMValueRef thunk = LLVMGetNamedFunction(g->mod, tname);
  if (thunk) {
    abi_sig_free(&s);
    return thunk;
  }
  thunk = LLVMAddFunction(g->mod, tname, zan_ft);
  LLVMSetLinkage(thunk, LLVMInternalLinkage);

  LLVMBasicBlockRef saved = LLVMGetInsertBlock(g->builder);
  LLVMBasicBlockRef entry =
      LLVMAppendBasicBlockInContext(g->ctx, thunk, "entry");
  LLVMPositionBuilderAtEnd(g->builder, entry);
  LLVMValueRef *args =
      (LLVMValueRef *)calloc(s.pc ? s.pc : 1, sizeof(LLVMValueRef));
  for (unsigned i = 0; args && i < s.pc; i++)
    args[i] = LLVMGetParam(thunk, i);
  LLVMValueRef rv = args ? abi_sig_emit_call(g, &s, c_fn, args,
                                             LLVMGetFunctionCallConv(c_fn))
                         : NULL;
  if (LLVMGetTypeKind(s.zan_ret) == LLVMVoidTypeKind)
    LLVMBuildRetVoid(g->builder);
  else
    LLVMBuildRet(g->builder, rv ? rv : LLVMGetUndef(s.zan_ret));
  if (saved)
    LLVMPositionBuilderAtEnd(g->builder, saved);
  free(args);
  abi_sig_free(&s);
  return thunk;
}

/* Indirect C calls (NativeMemory.Invoke*, FunctionPointer of exports) are
 * lowered on SysV x86-64 and AArch64 only, like zanc2's MirCodegen.CAbi;
 * Windows x64 and wasm keep the plain by-value lowering they always had. */
static bool abi_indirect_target(zan_irgen_t *g) {
  abi_target_t t = abi_target_of(g);
  return t == ABI_TARGET_SYSV64 || t == ABI_TARGET_AARCH64;
}

/* NativeMemory.Invoke* through a raw function address: lower struct
 * arguments / results to the target C ABI at the call site.  *handled is false
 * when the signature has no aggregates (or no ABI exists for the target) and
 * the caller must emit its plain call. */
LLVMValueRef abi_indirect_call(zan_irgen_t *g, LLVMTypeRef zan_ft,
                               LLVMValueRef fn_addr, LLVMValueRef *zan_args,
                               unsigned cc, bool *handled) {
  *handled = false;
  if (cc != LLVMCCallConv || !abi_indirect_target(g))
    return NULL;
  abi_sig_t s;
  if (abi_sig_build(g, zan_ft, &s) != 1)
    return NULL;
  LLVMValueRef fptr = fn_addr;
  if (LLVMGetTypeKind(LLVMTypeOf(fptr)) == LLVMIntegerTypeKind)
    fptr = LLVMBuildIntToPtr(g->builder, fptr, LLVMPointerType(s.c_ft, 0),
                             "abi.fn");
  LLVMValueRef rv = abi_sig_emit_call(g, &s, fptr, zan_args, cc);
  abi_sig_free(&s);
  *handled = true;
  return rv;
}

/* NativeMemory.FunctionPointer on an [UnmanagedCallersOnly]/[Export] function
 * whose signature carries structs: native code calls it with the C ABI, so hand
 * out an internal adapter that takes C-ABI parameters and forwards to the
 * Zan-level body.  Returns NULL when no adapter is needed. */
LLVMValueRef abi_export_thunk(zan_irgen_t *g, const char *name,
                              LLVMValueRef zan_fn) {
  if (!zan_fn || !abi_indirect_target(g))
    return NULL;
  LLVMTypeRef zan_ft = LLVMGlobalGetValueType(zan_fn);
  if (!zan_ft || LLVMGetTypeKind(zan_ft) != LLVMFunctionTypeKind ||
      LLVMIsFunctionVarArg(zan_ft))
    return NULL;
  abi_sig_t s;
  if (abi_sig_build(g, zan_ft, &s) != 1)
    return NULL;

  char tname[320];
  snprintf(tname, sizeof(tname), "zan.abi.export.%s", name);
  LLVMValueRef thunk = LLVMGetNamedFunction(g->mod, tname);
  if (thunk) {
    abi_sig_free(&s);
    return thunk;
  }
  thunk = LLVMAddFunction(g->mod, tname, s.c_ft);
  LLVMSetLinkage(thunk, LLVMInternalLinkage);
  abi_sig_add_attrs(g, &s, thunk, NULL);

  LLVMBasicBlockRef saved = LLVMGetInsertBlock(g->builder);
  LLVMBasicBlockRef entry =
      LLVMAppendBasicBlockInContext(g->ctx, thunk, "entry");
  LLVMPositionBuilderAtEnd(g->builder, entry);

  LLVMValueRef *args =
      (LLVMValueRef *)calloc(s.pc ? s.pc : 1, sizeof(LLVMValueRef));
  unsigned pi = 0;
  LLVMValueRef sret_ptr = NULL;
  if (s.sret)
    sret_ptr = LLVMGetParam(thunk, pi++);
  for (unsigned i = 0; args && i < s.pc; i++) {
    const abi_slot_t *a = &s.arg_slots[i];
    if (a->kind == ABI_SLOT_DIRECT) {
      args[i] = LLVMGetParam(thunk, pi++);
      continue;
    }
    if (a->kind == ABI_SLOT_INDIRECT) {
      args[i] = LLVMBuildLoad2(g->builder, s.zan_params[i],
                               LLVMGetParam(thunk, pi++), "abi.in");
      continue;
    }
    LLVMValueRef tmp = abi_slot_alloca(g, a, "abi.in.tmp");
    for (int k = 0; k < a->nparts; k++)
      LLVMBuildStore(g->builder, LLVMGetParam(thunk, pi++),
                     abi_byte_ptr(g, tmp, (unsigned long)k * 8));
    args[i] = LLVMBuildLoad2(g->builder, s.zan_params[i], tmp, "abi.in");
  }
  LLVMValueRef call = LLVMBuildCall2(
      g->builder, zan_ft, zan_fn, args, s.pc,
      LLVMGetTypeKind(s.zan_ret) == LLVMVoidTypeKind ? "" : "abi.body");
  LLVMSetInstructionCallConv(call, LLVMGetFunctionCallConv(zan_fn));

  if (LLVMGetTypeKind(s.zan_ret) == LLVMVoidTypeKind) {
    LLVMBuildRetVoid(g->builder);
  } else if (s.sret) {
    LLVMBuildStore(g->builder, call, sret_ptr);
    LLVMBuildRetVoid(g->builder);
  } else if (s.ret_slot.kind == ABI_SLOT_COERCE) {
    LLVMTypeRef storage =
        s.ret_slot.wide_storage ? s.ret_slot.wide_storage : s.zan_ret;
    LLVMValueRef tmp = LLVMBuildAlloca(g->builder, storage, "abi.out");
    unsigned al = (unsigned)abi_align_of(storage);
    LLVMSetAlignment(tmp, al < 8 ? 8 : al);
    if (s.ret_slot.wide_storage)
      LLVMBuildStore(g->builder, LLVMConstNull(storage), tmp);
    LLVMBuildStore(g->builder, call, tmp);
    LLVMValueRef rv;
    if (s.ret_slot.nparts == 1) {
      rv = LLVMBuildLoad2(g->builder, s.ret_slot.parts[0], tmp, "abi.out.v");
    } else {
      rv = LLVMGetUndef(s.c_ret);
      for (int k = 0; k < s.ret_slot.nparts; k++) {
        LLVMValueRef part = LLVMBuildLoad2(
            g->builder, s.ret_slot.parts[k],
            abi_byte_ptr(g, tmp, (unsigned long)k * 8), "abi.out.p");
        rv = LLVMBuildInsertValue(g->builder, rv, part, (unsigned)k,
                                  "abi.out.v");
      }
    }
    LLVMBuildRet(g->builder, rv);
  } else {
    LLVMBuildRet(g->builder, call);
  }

  if (saved)
    LLVMPositionBuilderAtEnd(g->builder, saved);
  free(args);
  abi_sig_free(&s);
  return thunk;
}

static bool abi_can_adapt_scalar_ptr(LLVMTypeRef src, LLVMTypeRef dst) {
  if (src == dst)
    return true;
  LLVMTypeKind sk = LLVMGetTypeKind(src);
  LLVMTypeKind dk = LLVMGetTypeKind(dst);
  if ((sk == LLVMIntegerTypeKind && dk == LLVMPointerTypeKind) ||
      (sk == LLVMPointerTypeKind && dk == LLVMIntegerTypeKind))
    return true;
  return false;
}

static LLVMValueRef abi_build_scalar_ptr_cast(LLVMBuilderRef b, LLVMValueRef v,
                                              LLVMTypeRef dst,
                                              const char *name) {
  LLVMTypeRef src = LLVMTypeOf(v);
  if (src == dst)
    return v;
  LLVMTypeKind sk = LLVMGetTypeKind(src);
  LLVMTypeKind dk = LLVMGetTypeKind(dst);
  if (sk == LLVMIntegerTypeKind && dk == LLVMPointerTypeKind)
    return LLVMBuildIntToPtr(b, v, dst, name);
  if (sk == LLVMPointerTypeKind && dk == LLVMIntegerTypeKind)
    return LLVMBuildPtrToInt(b, v, dst, name);
  return v;
}

/* When a [DllImport] binds an extern symbol already declared in the module
 * (e.g. pre-declared libc `strlen(ptr)` bound via `nint` -> `i64`), calling
 * the declaration with a mismatched function type breaks LLVM's TLI/MemorySSA
 * argmem analysis (e.g. `memory(argmem: read)` on `strlen(ptr)` treats a call
 * with an `i64` arg as reading no memory, allowing LICM to hoist it out of
 * loops). Emit an internal alwaysinline adapter thunk that converts ptr<->int
 * and invokes the declaration with its true LLVM signature. */
LLVMValueRef abi_extern_sig_adapt_thunk(zan_irgen_t *g, const char *name,
                                        LLVMValueRef existing_fn,
                                        LLVMTypeRef zan_ft) {
  if (!existing_fn || !zan_ft)
    return NULL;
  LLVMTypeRef ex_ft = LLVMGlobalGetValueType(existing_fn);
  if (!ex_ft || ex_ft == zan_ft ||
      LLVMGetTypeKind(ex_ft) != LLVMFunctionTypeKind)
    return NULL;

  unsigned ex_pc = LLVMCountParamTypes(ex_ft);
  unsigned zan_pc = LLVMCountParamTypes(zan_ft);
  bool ex_vararg = LLVMIsFunctionVarArg(ex_ft) != 0;
  if ((!ex_vararg && ex_pc != zan_pc) || (ex_vararg && zan_pc < ex_pc))
    return NULL;

  LLVMTypeRef ex_ret = LLVMGetReturnType(ex_ft);
  LLVMTypeRef zan_ret = LLVMGetReturnType(zan_ft);
  bool ret_void_discard =
      LLVMGetTypeKind(zan_ret) == LLVMVoidTypeKind &&
      LLVMGetTypeKind(ex_ret) != LLVMVoidTypeKind;
  if (!ret_void_discard && !abi_can_adapt_scalar_ptr(ex_ret, zan_ret))
    return NULL;

  LLVMTypeRef *ex_params =
      (LLVMTypeRef *)calloc(ex_pc ? ex_pc : 1, sizeof(LLVMTypeRef));
  LLVMTypeRef *zan_params =
      (LLVMTypeRef *)calloc(zan_pc ? zan_pc : 1, sizeof(LLVMTypeRef));
  if (!ex_params || !zan_params) {
    free(ex_params);
    free(zan_params);
    return NULL;
  }
  if (ex_pc)
    LLVMGetParamTypes(ex_ft, ex_params);
  if (zan_pc)
    LLVMGetParamTypes(zan_ft, zan_params);

  bool ok = true;
  for (unsigned i = 0; i < ex_pc; i++) {
    if (!abi_can_adapt_scalar_ptr(zan_params[i], ex_params[i])) {
      ok = false;
      break;
    }
  }
  if (!ok) {
    free(ex_params);
    free(zan_params);
    return NULL;
  }

  char tname[320];
  LLVMValueRef thunk = NULL;
  for (unsigned idx = 0; idx < 64; idx++) {
    if (idx == 0)
      snprintf(tname, sizeof(tname), "zan.extadapt.%s", name);
    else
      snprintf(tname, sizeof(tname), "zan.extadapt.%s.%u", name, idx);
    LLVMValueRef prev = LLVMGetNamedFunction(g->mod, tname);
    if (!prev)
      break;
    if (LLVMGlobalGetValueType(prev) == zan_ft) {
      free(ex_params);
      free(zan_params);
      return prev;
    }
  }
  if (LLVMGetNamedFunction(g->mod, tname)) {
    free(ex_params);
    free(zan_params);
    return NULL;
  }

  thunk = LLVMAddFunction(g->mod, tname, zan_ft);
  LLVMSetLinkage(thunk, LLVMInternalLinkage);
  unsigned ai_kind = LLVMGetEnumAttributeKindForName("alwaysinline", 12);
  if (ai_kind) {
    LLVMAttributeRef ai_attr = LLVMCreateEnumAttribute(g->ctx, ai_kind, 0);
    LLVMAddAttributeAtIndex(thunk, LLVMAttributeFunctionIndex, ai_attr);
  }

  LLVMBasicBlockRef saved = LLVMGetInsertBlock(g->builder);
  LLVMBasicBlockRef entry =
      LLVMAppendBasicBlockInContext(g->ctx, thunk, "entry");
  LLVMPositionBuilderAtEnd(g->builder, entry);

  LLVMValueRef *call_args =
      (LLVMValueRef *)calloc(zan_pc ? zan_pc : 1, sizeof(LLVMValueRef));
  if (!call_args) {
    if (saved)
      LLVMPositionBuilderAtEnd(g->builder, saved);
    LLVMDeleteFunction(thunk);
    free(ex_params);
    free(zan_params);
    return NULL;
  }
  for (unsigned i = 0; i < zan_pc; i++) {
    LLVMValueRef p = LLVMGetParam(thunk, i);
    if (i < ex_pc)
      call_args[i] =
          abi_build_scalar_ptr_cast(g->builder, p, ex_params[i], "ext.arg");
    else
      call_args[i] = p;
  }

  LLVMValueRef call = LLVMBuildCall2(
      g->builder, ex_ft, existing_fn, call_args, zan_pc,
      LLVMGetTypeKind(ex_ret) == LLVMVoidTypeKind ? "" : "ext.call");
  LLVMSetInstructionCallConv(call, LLVMGetFunctionCallConv(existing_fn));

  if (LLVMGetTypeKind(zan_ret) == LLVMVoidTypeKind) {
    LLVMBuildRetVoid(g->builder);
  } else {
    LLVMValueRef r =
        abi_build_scalar_ptr_cast(g->builder, call, zan_ret, "ext.ret");
    LLVMBuildRet(g->builder, r);
  }

  if (saved)
    LLVMPositionBuilderAtEnd(g->builder, saved);
  free(call_args);
  free(ex_params);
  free(zan_params);
  return thunk;
}
