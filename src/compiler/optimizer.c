
#include "optimizer.h"
#include "build_cache.h"
#include "list_width_hoist.h"
#include "guard_version.h"
#include "irgen.h"
#include "irgen_compact.h"
#include "binder.h"
#include "zan_abi.h"
#include "codegen_split.h"
#include <llvm-c/Core.h>
#include <llvm-c/Analysis.h>
#include <llvm-c/Transforms/PassBuilder.h>
#include <stdio.h>
#include <string.h>
#include <stdlib.h>
#if defined(_WIN32)
#include <malloc.h>
#else
#include <alloca.h>
#endif

#ifdef _WIN32
#include <windows.h>
static double get_time_ms(void) {
  LARGE_INTEGER freq, count;
  QueryPerformanceFrequency(&freq);
  QueryPerformanceCounter(&count);
  return (double)count.QuadPart * 1000.0 / (double)freq.QuadPart;
}
#else
#include <time.h>
static double get_time_ms(void) {
  struct timespec ts;
  clock_gettime(CLOCK_MONOTONIC, &ts);
  return ts.tv_sec * 1000.0 + ts.tv_nsec / 1e6;
}
#endif

/* LLVM 23 splits the br opcode into LLVMUncondBr / LLVMCondBr; older
 * releases have one LLVMBr for both. ZAN_OP_IS_BR matches either form. */
#if ZAN_LLVM_MAJOR >= 23
#define ZAN_OP_IS_BR(op) ((op) == LLVMUncondBr || (op) == LLVMCondBr)
#else
#define ZAN_OP_IS_BR(op) ((op) == LLVMBr)
#endif

typedef enum {
  ARC_NONE = 0,
  ARC_RETAIN_OBJ,
  ARC_RELEASE_OBJ,
  ARC_RETAIN_STR,
  ARC_RELEASE_STR,
} zan_arc_call_kind_t;

static zan_arc_call_kind_t get_arc_call_kind(LLVMValueRef inst) {
  if (!inst || LLVMGetInstructionOpcode(inst) != LLVMCall)
    return ARC_NONE;
  LLVMValueRef callee = LLVMGetCalledValue(inst);
  if (!callee)
    return ARC_NONE;
  const char *fn_name = LLVMGetValueName(callee);
  if (!fn_name)
    return ARC_NONE;
  if (strcmp(fn_name, "zan_rt_retain") == 0 ||
      strcmp(fn_name, "zan_retain") == 0)
    return ARC_RETAIN_OBJ;
  if (strcmp(fn_name, "zan_rt_release") == 0 ||
      strcmp(fn_name, "zan_rt_release_dyn") == 0 ||
      strcmp(fn_name, "zan_release") == 0)
    return ARC_RELEASE_OBJ;
  if (strcmp(fn_name, "zan_rt_str_retain") == 0)
    return ARC_RETAIN_STR;
  if (strcmp(fn_name, "zan_rt_str_release") == 0)
    return ARC_RELEASE_STR;
  return ARC_NONE;
}

static LLVMValueRef strip_pointer_casts(LLVMValueRef v) {
  int depth = 0;
  while (v && depth < 16) {
    if (LLVMIsAInstruction(v)) {
      LLVMOpcode op = LLVMGetInstructionOpcode(v);
      if (op == LLVMBitCast || op == LLVMAddrSpaceCast) {
        v = LLVMGetOperand(v, 0);
        depth++;
        continue;
      }
    } else if (LLVMIsAConstantExpr(v)) {
      LLVMOpcode op = LLVMGetConstOpcode(v);
      if (op == LLVMBitCast || op == LLVMAddrSpaceCast) {
        v = LLVMGetOperand(v, 0);
        depth++;
        continue;
      }
    }
    break;
  }
  return v;
}

static bool is_noop_closure_arc_call(LLVMValueRef inst) {
  if (!inst || LLVMGetInstructionOpcode(inst) != LLVMCall ||
      LLVMGetNumArgOperands(inst) != 1)
    return false;
  LLVMValueRef callee = LLVMGetCalledValue(inst);
  const char *cn =
      (callee && LLVMIsAFunction(callee)) ? LLVMGetValueName(callee) : NULL;
  if (!cn || (strcmp(cn, "__zan_retain_clo") != 0 &&
              strcmp(cn, "__zan_release_clo") != 0))
    return false;
  LLVMValueRef v = strip_pointer_casts(LLVMGetOperand(inst, 0));
  return v && (LLVMIsAConstantPointerNull(v) || LLVMIsAFunction(v));
}

static int drop_noop_closure_arc_mod(LLVMModuleRef mod) {
  if (!mod)
    return 0;
  int removed = 0;
  for (LLVMValueRef fn = LLVMGetFirstFunction(mod); fn;
       fn = LLVMGetNextFunction(fn)) {
    if (LLVMIsDeclaration(fn))
      continue;
    for (LLVMBasicBlockRef bb = LLVMGetFirstBasicBlock(fn); bb;
         bb = LLVMGetNextBasicBlock(bb)) {
      for (LLVMValueRef inst = LLVMGetFirstInstruction(bb); inst;) {
        LLVMValueRef next = LLVMGetNextInstruction(inst);
        if (is_noop_closure_arc_call(inst)) {
          LLVMInstructionEraseFromParent(inst);
          removed++;
        }
        inst = next;
      }
    }
  }
  return removed;
}

static bool gep_const_byte_offset(LLVMModuleRef mod, LLVMValueRef v,
                                  LLVMValueRef *out_base, uint64_t *out_off) {
  uint64_t total_off = 0;
  LLVMTargetDataRef td = LLVMGetModuleDataLayout(mod);
  if (!td)
    return false;
  for (int depth = 0; depth < 6; depth++) {
    v = strip_pointer_casts(v);
    if (!v)
      return false;
    bool is_gep = false;
    if (LLVMIsAInstruction(v) &&
        LLVMGetInstructionOpcode(v) == LLVMGetElementPtr) {
      is_gep = true;
    } else if (LLVMIsAConstantExpr(v) &&
               LLVMGetConstOpcode(v) == LLVMGetElementPtr) {
      is_gep = true;
    }
    if (!is_gep) {
      *out_base = v;
      *out_off = total_off;
      return depth > 0;
    }
    unsigned nops = (unsigned)LLVMGetNumOperands(v);
    if (nops < 2)
      return false;
    LLVMTypeRef cur_ty = LLVMGetGEPSourceElementType(v);
    if (!cur_ty)
      return false;
    for (unsigned i = 1; i < nops; i++) {
      LLVMValueRef idx_v = LLVMGetOperand(v, i);
      if (!idx_v || !LLVMIsAConstantInt(idx_v))
        return false;
      long long idx = LLVMConstIntGetSExtValue(idx_v);
      if (idx < 0)
        return false;
      if (i == 1) {
        total_off += (uint64_t)idx * LLVMABISizeOfType(td, cur_ty);
      } else {
        LLVMTypeKind tk = LLVMGetTypeKind(cur_ty);
        if (tk == LLVMStructTypeKind) {
          if ((unsigned)idx >= LLVMCountStructElementTypes(cur_ty))
            return false;
          total_off += LLVMOffsetOfElement(td, cur_ty, (unsigned)idx);
          cur_ty = LLVMStructGetTypeAtIndex(cur_ty, (unsigned)idx);
        } else if (tk == LLVMArrayTypeKind) {
          LLVMTypeRef elem_ty = LLVMGetElementType(cur_ty);
          total_off += (uint64_t)idx * LLVMABISizeOfType(td, elem_ty);
          cur_ty = elem_ty;
        } else {
          return false;
        }
      }
    }
    v = LLVMGetOperand(v, 0);
  }
  return false;
}

static bool is_immortal_arc_value(LLVMModuleRef mod, LLVMValueRef v,
                                  LLVMValueRef *visited, int nvis, int depth) {
  if (!v || depth > 8)
    return false;
  v = strip_pointer_casts(v);
  if (!v)
    return false;
  if (LLVMIsNull(v))
    return true;

  if (LLVMIsAInstruction(v)) {
    LLVMOpcode op = LLVMGetInstructionOpcode(v);
    if (op == LLVMPHI) {
      for (int i = 0; i < nvis; i++) {
        if (visited[i] == v)
          return true;
      }
      if (nvis >= 8)
        return false;
      unsigned n = LLVMCountIncoming(v);
      if (n == 0 || n > 16)
        return false;
      LLVMValueRef next_vis[8];
      for (int i = 0; i < nvis; i++)
        next_vis[i] = visited[i];
      next_vis[nvis] = v;
      for (unsigned i = 0; i < n; i++) {
        if (!is_immortal_arc_value(mod, LLVMGetIncomingValue(v, i), next_vis,
                                   nvis + 1, depth + 1))
          return false;
      }
      return true;
    }
    if (op == LLVMSelect && LLVMGetNumOperands(v) >= 3) {
      return is_immortal_arc_value(mod, LLVMGetOperand(v, 1), visited, nvis,
                                   depth + 1) &&
             is_immortal_arc_value(mod, LLVMGetOperand(v, 2), visited, nvis,
                                   depth + 1);
    }
  }

  LLVMValueRef base = NULL;
  uint64_t off = 0;
  if (!gep_const_byte_offset(mod, v, &base, &off))
    return false;
  if (!base || !LLVMIsAGlobalVariable(base) || off < 16)
    return false;
  LLVMValueRef init = LLVMGetInitializer(base);
  if (!init)
    return false;

  if (LLVMIsAConstantDataSequential(init)) {
    LLVMTypeRef it = LLVMTypeOf(init);
    LLVMTypeRef et = LLVMGetElementType(it);
    if (!et || LLVMGetTypeKind(et) != LLVMIntegerTypeKind ||
        LLVMGetIntTypeWidth(et) != 8)
      return false;
    const char *gname = LLVMGetValueName(base);
    if (!LLVMIsGlobalConstant(base) &&
        !(gname && (strncmp(gname, "__zan.strlit.", 13) == 0 ||
                    strcmp(gname, "__zan.ascii128") == 0)))
      return false;
    size_t len = 0;
    const char *raw = LLVMGetAsString(init, &len);
    if (!raw || off > len)
      return false;
    /* 16B 字符串头：[off-16..off-9]=ZAN_STR_LIT_W0(len), [off-8..off-1]=ZAN_STR_LIT_W1 */
    uint64_t str_w1 = ZAN_STR_LIT_W1;
    if (memcmp(raw + (off - 8), &str_w1, 8) == 0)
      return true;
    /* 兼容旧 8B 全 0xFF 哨兵头 */
    for (int k = 0; k < 8; k++) {
      if ((uint8_t)raw[off - 16 + (size_t)k] != 0xFF)
        return false;
    }
    return true;
  }

  LLVMTypeRef st = LLVMTypeOf(init);
  if (LLVMGetTypeKind(st) == LLVMStructTypeKind && !LLVMIsPackedStruct(st) &&
      LLVMIsGlobalConstant(base)) {
    LLVMTargetDataRef td = LLVMGetModuleDataLayout(mod);
    unsigned nf = LLVMCountStructElementTypes(st);
    for (unsigned f = 0; f < nf; f++) {
      uint64_t foff = LLVMOffsetOfElement(td, st, f);
      if (foff == off - 8 || foff == off - 16) {
        LLVMTypeRef ft = LLVMStructGetTypeAtIndex(st, f);
        if (ft && LLVMGetTypeKind(ft) == LLVMIntegerTypeKind &&
            LLVMGetIntTypeWidth(ft) == 64) {
          LLVMValueRef fv = LLVMGetAggregateElement(init, f);
          if (fv && LLVMIsAConstantInt(fv)) {
            uint64_t uv = LLVMConstIntGetZExtValue(fv);
            if ((foff == off - 8 && uv == ZAN_STR_LIT_W1) ||
                (foff == off - 16 && uv == UINT64_MAX))
              return true;
          }
        }
      }
    }
  }

  return false;
}

static LLVMValueRef get_arc_operand(LLVMValueRef call) {
  if (!call || LLVMGetNumOperands(call) < 1)
    return NULL;
  return strip_pointer_casts(LLVMGetOperand(call, 0));
}

static bool are_same_arc_object(LLVMValueRef op1, LLVMValueRef op2) {
  op1 = strip_pointer_casts(op1);
  op2 = strip_pointer_casts(op2);
  /* Distinct loads of one slot can observe different objects after a callback
   * rewrites it. Only SSA identity proves retain/release cancellation safe. */
  return op1 && op1 == op2;
}

static bool is_safe_pure_function(const char *fn_name) {
  if (!fn_name)
    return false;

  /* LLVM 基础诊断与数值内联 */
  if (strncmp(fn_name, "llvm.lifetime.", 14) == 0 ||
      strncmp(fn_name, "llvm.dbg.", 9) == 0 ||
      strncmp(fn_name, "llvm.assume", 11) == 0 ||
      strncmp(fn_name, "llvm.expect", 11) == 0 ||
      strncmp(fn_name, "llvm.sadd.", 10) == 0 ||
      strncmp(fn_name, "llvm.uadd.", 10) == 0 ||
      strncmp(fn_name, "llvm.ssub.", 10) == 0 ||
      strncmp(fn_name, "llvm.usub.", 10) == 0 ||
      strncmp(fn_name, "llvm.smul.", 10) == 0 ||
      strncmp(fn_name, "llvm.umul.", 10) == 0 ||
      strncmp(fn_name, "llvm.smin.", 10) == 0 ||
      strncmp(fn_name, "llvm.smax.", 10) == 0 ||
      strncmp(fn_name, "llvm.umin.", 10) == 0 ||
      strncmp(fn_name, "llvm.umax.", 10) == 0 ||
      strncmp(fn_name, "llvm.abs.", 9) == 0 ||
      strncmp(fn_name, "llvm.bswap.", 11) == 0 ||
      strncmp(fn_name, "llvm.ctpop.", 11) == 0 ||
      strncmp(fn_name, "llvm.ctlz.", 10) == 0 ||
      strncmp(fn_name, "llvm.cttz.", 10) == 0 ||
      strncmp(fn_name, "llvm.sin.", 9) == 0 ||
      strncmp(fn_name, "llvm.cos.", 9) == 0 ||
      strncmp(fn_name, "llvm.sqrt.", 10) == 0 ||
      strncmp(fn_name, "llvm.fabs.", 10) == 0 ||
      strncmp(fn_name, "llvm.pow.", 9) == 0 ||
      strncmp(fn_name, "llvm.floor.", 11) == 0 ||
      strncmp(fn_name, "llvm.ceil.", 10) == 0 ||
      strncmp(fn_name, "llvm.round.", 11) == 0 ||
      strncmp(fn_name, "llvm.trunc.", 11) == 0 ||
      strncmp(fn_name, "llvm.minnum.", 12) == 0 ||
      strncmp(fn_name, "llvm.maxnum.", 12) == 0 ||
      strncmp(fn_name, "llvm.log.", 9) == 0 ||
      strncmp(fn_name, "llvm.exp.", 9) == 0) {
    return true;
  }

  /* 边界检查、只读运行时探针与不释放既有对象的分配/EH 助手（不修改目标对象引用计数） */
  if (strcmp(fn_name, "zan_bound_check") == 0 ||
      strcmp(fn_name, "zan_rt_bound_check") == 0 ||
      strcmp(fn_name, "zan_rt_str_len") == 0 ||
      strcmp(fn_name, "zan_rt_str_compare") == 0 ||
      strcmp(fn_name, "zan_rt_str_equal") == 0 ||
      strcmp(fn_name, "zan_rt_str_hash") == 0 ||
      strcmp(fn_name, "zan_rt_str_bytes") == 0 ||
      strcmp(fn_name, "zan_rt_arr_len") == 0 ||
      strcmp(fn_name, "zan_rt_now_ms") == 0 ||
      strcmp(fn_name, "zan_rt_tick_us") == 0 ||
      strcmp(fn_name, "zan_rt_alloc") == 0 ||
      strcmp(fn_name, "zan_rt_str_alloc") == 0 ||
      strcmp(fn_name, "zan_rt_soft_is_hard") == 0 ||
      strcmp(fn_name, "zan_rt_soft_scratch") == 0 ||
      strcmp(fn_name, "__zan_str_len") == 0 ||
      strcmp(fn_name, "__zan_str_len_arr") == 0 ||
      strcmp(fn_name, "__zan_str_len_nn") == 0 ||
      strcmp(fn_name, "__zan_str_len_arr_nn") == 0 ||
      strcmp(fn_name, "__zan_str_len_slow") == 0 ||
      strcmp(fn_name, "__zan_str_len_arr_slow") == 0 ||
      strcmp(fn_name, "__zan_str_eq") == 0 ||
      strcmp(fn_name, "__zan_str_ocmp") == 0 ||
      strcmp(fn_name, "__zan_str_set_hdr") == 0 ||
      strcmp(fn_name, "__zan_dict_find_str") == 0 ||
      strcmp(fn_name, "__zan_dict_find_int") == 0 ||
      strcmp(fn_name, "__zan_dict_find_ptr") == 0 ||
      strcmp(fn_name, "__zan_dict_hash") == 0 ||
      strcmp(fn_name, "__zan_dict_hash_ir") == 0 ||
      strcmp(fn_name, "__zan_dict_hash_raw") == 0 ||
      strcmp(fn_name, "__zan_eh_state") == 0 ||
      strcmp(fn_name, "__zan_eh_state_fast") == 0 ||
      strcmp(fn_name, "GetCurrentThreadId") == 0 ||
      strcmp(fn_name, "pthread_self") == 0) {
    return true;
  }

  /* 标准 C 纯数学函数 (libm / msvcrt) */
  if (strcmp(fn_name, "sin") == 0 || strcmp(fn_name, "cos") == 0 ||
      strcmp(fn_name, "tan") == 0 || strcmp(fn_name, "asin") == 0 ||
      strcmp(fn_name, "acos") == 0 || strcmp(fn_name, "atan") == 0 ||
      strcmp(fn_name, "atan2") == 0 || strcmp(fn_name, "exp") == 0 ||
      strcmp(fn_name, "log") == 0 || strcmp(fn_name, "log10") == 0 ||
      strcmp(fn_name, "log2") == 0 || strcmp(fn_name, "pow") == 0 ||
      strcmp(fn_name, "sqrt") == 0 || strcmp(fn_name, "ceil") == 0 ||
      strcmp(fn_name, "floor") == 0 || strcmp(fn_name, "fabs") == 0 ||
      strcmp(fn_name, "round") == 0 || strcmp(fn_name, "fmod") == 0) {
    return true;
  }

  /* 标准 C 内存与字符串只读查询 */
  if (strcmp(fn_name, "strlen") == 0 || strcmp(fn_name, "memcmp") == 0 ||
      strcmp(fn_name, "strcmp") == 0 || strcmp(fn_name, "strncmp") == 0) {
    return true;
  }

  return false;
}

static bool is_safe_arc_intermediate(LLVMValueRef inst,
                                     LLVMValueRef target_obj) {
  if (!inst)
    return false;
  LLVMOpcode opcode = LLVMGetInstructionOpcode(inst);

  if (LLVMIsATerminatorInst(inst))
    return false;

  if (opcode == LLVMCall) {
    zan_arc_call_kind_t k = get_arc_call_kind(inst);
    if (k != ARC_NONE) {
      LLVMValueRef op = get_arc_operand(inst);
      if (are_same_arc_object(op, target_obj))
        return false;
      return true;
    }
    LLVMValueRef callee = LLVMGetCalledValue(inst);
    if (callee) {
      const char *fn_name = LLVMGetValueName(callee);
      if (fn_name) {
        if (is_safe_pure_function(fn_name) ||
            strncmp(fn_name, "__zan_list_repack", 17) == 0) {
          return true;
        }
        /* 内存拷贝内联：若目标地址不是 target_obj 且不是 target_obj
         * 的来源槽位，则安全 */
        if (strncmp(fn_name, "llvm.memcpy.", 12) == 0 ||
            strncmp(fn_name, "llvm.memmove.", 13) == 0 ||
            strncmp(fn_name, "llvm.memset.", 12) == 0) {
          if (LLVMGetNumOperands(inst) >= 1) {
            LLVMValueRef dst = strip_pointer_casts(LLVMGetOperand(inst, 0));
            if (dst == target_obj)
              return false;
            if (LLVMIsAInstruction(target_obj) &&
                LLVMGetInstructionOpcode(target_obj) == LLVMLoad) {
              LLVMValueRef src_ptr =
                  strip_pointer_casts(LLVMGetOperand(target_obj, 0));
              if (dst == src_ptr)
                return false;
            }
          }
          return true;
        }
      }
    }
    return false;
  }

  if (opcode == LLVMStore) {
    LLVMValueRef val = LLVMGetOperand(inst, 0);
    LLVMValueRef dst = strip_pointer_casts(LLVMGetOperand(inst, 1));
    if (strip_pointer_casts(val) == target_obj) {
      return false;
    }
    if (LLVMIsAInstruction(target_obj) &&
        LLVMGetInstructionOpcode(target_obj) == LLVMLoad) {
      LLVMValueRef src_ptr = strip_pointer_casts(LLVMGetOperand(target_obj, 0));
      if (dst == src_ptr) {
        return false;
      }
    }
    return true;
  }

  if (opcode == LLVMFence || opcode == LLVMAtomicRMW ||
      opcode == LLVMAtomicCmpXchg) {
    return false;
  }

  return true;
}

static bool is_branch_terminator(LLVMValueRef term) {
  if (!term)
    return false;
  LLVMOpcode op = LLVMGetInstructionOpcode(term);
  return ZAN_OP_IS_BR(op);
}

static int find_bb_in_list(LLVMBasicBlockRef *bbs, int count,
                           LLVMBasicBlockRef bb) {
  for (int i = 0; i < count; i++) {
    if (bbs[i] == bb)
      return i;
  }
  return -1;
}

static bool all_preds_in_dom_set(LLVMBasicBlockRef bb, LLVMBasicBlockRef *bbs,
                                 int count) {
  LLVMValueRef bb_val = LLVMBasicBlockAsValue(bb);
  LLVMUseRef u = LLVMGetFirstUse(bb_val);
  while (u) {
    LLVMValueRef user = LLVMGetUser(u);
    if (user && LLVMIsATerminatorInst(user)) {
      LLVMBasicBlockRef pred = LLVMGetInstructionParent(user);
      if (find_bb_in_list(bbs, count, pred) < 0)
        return false;
    }
    u = LLVMGetNextUse(u);
  }
  return true;
}

static bool try_cross_block_arc(LLVMBasicBlockRef b0, LLVMValueRef retain_inst,
                                zan_arc_call_kind_t k1, LLVMValueRef op1,
                                int start_depth, zan_arc_opt_stats_t *stats) {
  enum { MAX_XBLK_BLOCKS = 24, MAX_XBLK_MATCHES = 32, MAX_XBLK_INSTS = 256 };
  LLVMValueRef term0 = LLVMGetBasicBlockTerminator(b0);
  if (!is_branch_terminator(term0))
    return false;
  LLVMValueRef fn = LLVMGetBasicBlockParent(b0);
  if (!fn)
    return false;
  LLVMBasicBlockRef entry_bb = LLVMGetEntryBasicBlock(fn);

  LLVMBasicBlockRef dom_bbs[MAX_XBLK_BLOCKS];
  dom_bbs[0] = b0;
  int dom_count = 1;
  bool grew = true;
  while (grew && dom_count < MAX_XBLK_BLOCKS) {
    grew = false;
    for (int i = 0; i < dom_count && dom_count < MAX_XBLK_BLOCKS; i++) {
      LLVMValueRef term = LLVMGetBasicBlockTerminator(dom_bbs[i]);
      if (!is_branch_terminator(term))
        continue;
      unsigned ns = LLVMGetNumSuccessors(term);
      for (unsigned s = 0; s < ns && dom_count < MAX_XBLK_BLOCKS; s++) {
        LLVMBasicBlockRef succ = LLVMGetSuccessor(term, s);
        if (!succ || succ == entry_bb)
          continue;
        if (find_bb_in_list(dom_bbs, dom_count, succ) >= 0)
          continue;
        if (all_preds_in_dom_set(succ, dom_bbs, dom_count)) {
          dom_bbs[dom_count++] = succ;
          grew = true;
        }
      }
    }
  }
  if (dom_count <= 1)
    return false;

  int entry_bal[MAX_XBLK_BLOCKS];
  for (int i = 0; i < MAX_XBLK_BLOCKS; i++)
    entry_bal[i] = -1;

  int q_bb[MAX_XBLK_BLOCKS * 2];
  int q_bal[MAX_XBLK_BLOCKS * 2];
  int q_head = 0, q_tail = 0;

  unsigned ns0 = LLVMGetNumSuccessors(term0);
  if (ns0 == 0)
    return false;
  for (unsigned s = 0; s < ns0; s++) {
    int si = find_bb_in_list(dom_bbs, dom_count, LLVMGetSuccessor(term0, s));
    if (si <= 0)
      return false;
    if (q_tail >= MAX_XBLK_BLOCKS * 2)
      return false;
    q_bb[q_tail] = si;
    q_bal[q_tail] = start_depth;
    q_tail++;
  }

  LLVMValueRef matches[MAX_XBLK_MATCHES];
  int n_matches = 0;
  int total_insts = 0;

  while (q_head < q_tail) {
    int bi = q_bb[q_head];
    int bal = q_bal[q_head];
    q_head++;

    if (entry_bal[bi] != -1) {
      if (entry_bal[bi] != bal)
        return false;
      continue;
    }
    entry_bal[bi] = bal;

    bool path_balanced = false;
    LLVMValueRef c = LLVMGetFirstInstruction(dom_bbs[bi]);
    while (c) {
      if (++total_insts > MAX_XBLK_INSTS)
        return false;
      if (LLVMIsAPHINode(c)) {
        c = LLVMGetNextInstruction(c);
        continue;
      }
      zan_arc_call_kind_t k2 = get_arc_call_kind(c);
      if (k2 != ARC_NONE) {
        LLVMValueRef op2 = get_arc_operand(c);
        if (are_same_arc_object(op1, op2)) {
          if ((k1 == ARC_RETAIN_OBJ && k2 == ARC_RETAIN_OBJ) ||
              (k1 == ARC_RETAIN_STR && k2 == ARC_RETAIN_STR)) {
            bal++;
          } else if ((k1 == ARC_RETAIN_OBJ && k2 == ARC_RELEASE_OBJ) ||
                     (k1 == ARC_RETAIN_STR && k2 == ARC_RELEASE_STR)) {
            bal--;
            if (bal == 0) {
              if (n_matches >= MAX_XBLK_MATCHES)
                return false;
              matches[n_matches++] = c;
              path_balanced = true;
              break;
            }
          }
        } else if (k2 == ARC_RELEASE_OBJ || k2 == ARC_RELEASE_STR) {
          return false;
        }
      }

      if (LLVMIsATerminatorInst(c))
        break;
      if (!is_safe_arc_intermediate(c, op1))
        return false;
      c = LLVMGetNextInstruction(c);
    }

    if (!path_balanced) {
      LLVMValueRef term = LLVMGetBasicBlockTerminator(dom_bbs[bi]);
      if (!is_branch_terminator(term))
        return false;
      unsigned ns = LLVMGetNumSuccessors(term);
      if (ns == 0)
        return false;
      for (unsigned s = 0; s < ns; s++) {
        int si = find_bb_in_list(dom_bbs, dom_count, LLVMGetSuccessor(term, s));
        if (si <= 0 || q_tail >= MAX_XBLK_BLOCKS * 2)
          return false;
        q_bb[q_tail] = si;
        q_bal[q_tail] = bal;
        q_tail++;
      }
    }
  }

  if (n_matches == 0)
    return false;
  for (int i = 0; i < n_matches; i++)
    LLVMInstructionEraseFromParent(matches[i]);
  LLVMInstructionEraseFromParent(retain_inst);
  stats->pairs_elided++;
  return true;
}

/* 只读借用游标循环 ARC 消除（Wave 8C）：
 * 识别纯只读遍历循环（例如 while (cur != null) { ...; cur = cur.Next; }）：
 *   pre:   retain(seed); [if (seed == null) goto exit;] goto H;
 *   H:     P = phi [seed, pre], [next, latch]
 *          ... 无堆写、无逃逸、无异对象释放的纯读体 ...
 *   latch: next = load(gep(P, ...)); retain(next); release(P);
 *          br (next == null), exit, H
 * 数学不变式：循环内不修改任何堆字段也不释放任何外部对象，seed 所可达对象图在
 * 整个循环期间恒存活且 rc >= 1；每次迭代 +1(next) - 1(cur) 望远镜相消，总净
 * 引用计数增量为 0。安全擦除 retain(seed)、retain(next)、release(P) 及匹配早退 release。 */
static bool arc_val_derived_from_load_of(LLVMValueRef v, LLVMValueRef root,
                                         LLVMBasicBlockRef *loop_bbs,
                                         int loop_cnt, int depth) {
  if (!v || depth > 8)
    return false;
  v = strip_pointer_casts(v);
  if (v == root)
    return true;
  if (!LLVMIsAInstruction(v))
    return false;
  LLVMOpcode op = LLVMGetInstructionOpcode(v);
  if (op == LLVMGetElementPtr)
    return arc_val_derived_from_load_of(LLVMGetOperand(v, 0), root, loop_bbs,
                                        loop_cnt, depth + 1);
  if (op == LLVMLoad) {
    if (find_bb_in_list(loop_bbs, loop_cnt, LLVMGetInstructionParent(v)) < 0)
      return false;
    return arc_val_derived_from_load_of(LLVMGetOperand(v, 0), root, loop_bbs,
                                        loop_cnt, depth + 1);
  }
  if (op == LLVMSelect) {
    if (find_bb_in_list(loop_bbs, loop_cnt, LLVMGetInstructionParent(v)) < 0)
      return false;
    LLVMValueRef t = LLVMGetOperand(v, 1);
    LLVMValueRef f = LLVMGetOperand(v, 2);
    bool tok = LLVMIsAConstantPointerNull(t) ||
               arc_val_derived_from_load_of(t, root, loop_bbs, loop_cnt,
                                            depth + 1);
    bool fok = LLVMIsAConstantPointerNull(f) ||
               arc_val_derived_from_load_of(f, root, loop_bbs, loop_cnt,
                                            depth + 1);
    return tok && fok;
  }
  return false;
}

static bool arc_edge_proves_null(LLVMValueRef br, LLVMBasicBlockRef target_bb,
                                 LLVMValueRef ptr_val) {
  if (!br || !ZAN_OP_IS_BR(LLVMGetInstructionOpcode(br)) || !LLVMIsConditional(br))
    return false;
  LLVMValueRef cond = LLVMGetCondition(br);
  if (!cond || !LLVMIsAICmpInst(cond))
    return false;
  LLVMIntPredicate pred = LLVMGetICmpPredicate(cond);
  LLVMValueRef a = LLVMGetOperand(cond, 0);
  LLVMValueRef b = LLVMGetOperand(cond, 1);
  bool matches = (a == ptr_val && LLVMIsAConstantPointerNull(b)) ||
                 (b == ptr_val && LLVMIsAConstantPointerNull(a));
  if (!matches)
    return false;
  LLVMBasicBlockRef tbb = LLVMGetSuccessor(br, 0);
  LLVMBasicBlockRef fbb = LLVMGetSuccessor(br, 1);
  if (pred == LLVMIntEQ && target_bb == tbb && tbb != fbb)
    return true;
  if (pred == LLVMIntNE && target_bb == fbb && tbb != fbb)
    return true;
  return false;
}

static bool arc_loop_inst_is_pure_read(LLVMValueRef inst, LLVMValueRef phi_val,
                                       LLVMValueRef next_val) {
  LLVMOpcode op = LLVMGetInstructionOpcode(inst);
  if (LLVMIsATerminatorInst(inst))
    return ZAN_OP_IS_BR(op);
  if (op == LLVMPHI || op == LLVMGetElementPtr || op == LLVMBitCast ||
      op == LLVMICmp || op == LLVMFCmp || op == LLVMSelect || op == LLVMZExt ||
      op == LLVMSExt || op == LLVMTrunc || op == LLVMFPTrunc ||
      op == LLVMFPExt || op == LLVMUIToFP || op == LLVMSIToFP ||
      op == LLVMFPToUI || op == LLVMFPToSI || op == LLVMAdd || op == LLVMSub ||
      op == LLVMMul || op == LLVMUDiv || op == LLVMSDiv || op == LLVMURem ||
      op == LLVMSRem || op == LLVMShl || op == LLVMLShr || op == LLVMAShr ||
      op == LLVMAnd || op == LLVMOr || op == LLVMXor || op == LLVMFAdd ||
      op == LLVMFSub || op == LLVMFMul || op == LLVMFDiv || op == LLVMFRem ||
      op == LLVMFNeg || op == LLVMFreeze || op == LLVMExtractValue)
    return true;
  if (op == LLVMLoad) {
    return !LLVMGetVolatile(inst) &&
           LLVMGetOrdering(inst) == LLVMAtomicOrderingNotAtomic;
  }
  if (op == LLVMCall) {
    LLVMValueRef callee = LLVMGetCalledValue(inst);
    const char *cn = callee ? LLVMGetValueName(callee) : NULL;
    if (!cn || !is_safe_pure_function(cn))
      return false;
    int nargs = (int)LLVMGetNumArgOperands(inst);
    for (int i = 0; i < nargs; i++) {
      LLVMValueRef a = strip_pointer_casts(LLVMGetArgOperand(inst, (unsigned)i));
      if (a == phi_val || a == next_val)
        return false;
    }
    return true;
  }
  return false;
}

static bool arc_value_used_outside_loop(LLVMValueRef val,
                                        LLVMBasicBlockRef *loop_bbs,
                                        int loop_cnt,
                                        LLVMValueRef *allowed_ext,
                                        int n_allowed_ext) {
  for (LLVMUseRef u = LLVMGetFirstUse(val); u; u = LLVMGetNextUse(u)) {
    LLVMValueRef user = LLVMGetUser(u);
    if (!LLVMIsAInstruction(user))
      return true;
    if (find_bb_in_list(loop_bbs, loop_cnt, LLVMGetInstructionParent(user)) >= 0)
      continue;
    bool ok = false;
    for (int i = 0; i < n_allowed_ext; i++) {
      if (allowed_ext[i] == user) {
        ok = true;
        break;
      }
    }
    if (!ok)
      return true;
  }
  return false;
}

static bool try_elide_loop_borrow_cursor(LLVMValueRef fn, LLVMBasicBlockRef H,
                                         LLVMValueRef phi,
                                         zan_arc_opt_stats_t *stats) {
  if (!phi || !LLVMIsAPHINode(phi))
    return false;
  if (LLVMGetTypeKind(LLVMTypeOf(phi)) != LLVMPointerTypeKind)
    return false;
  if (LLVMCountIncoming(phi) != 2)
    return false;

  LLVMBasicBlockRef inc_bb[2] = {LLVMGetIncomingBlock(phi, 0),
                                 LLVMGetIncomingBlock(phi, 1)};
  LLVMValueRef inc_val[2] = {LLVMGetIncomingValue(phi, 0),
                             LLVMGetIncomingValue(phi, 1)};
  if (inc_bb[0] == inc_bb[1])
    return false;

  /* 尝试两种 (pre_bb, latch_bb) 角色指派 */
  enum { MAX_LOOP_BBS = 16, MAX_EXIT_RELS = 8 };
  for (int back_idx = 0; back_idx < 2; back_idx++) {
    int pre_idx = 1 - back_idx;
    LLVMBasicBlockRef pre_bb = inc_bb[pre_idx];
    LLVMBasicBlockRef latch_bb = inc_bb[back_idx];
    LLVMValueRef seed = inc_val[pre_idx];
    LLVMValueRef next_val = inc_val[back_idx];
    if (pre_bb == H || !seed || !next_val || LLVMIsAConstantPointerNull(next_val))
      continue;

    /* 收集自然循环块：从 latch_bb 沿前驱反搜到 H */
    LLVMBasicBlockRef loop_bbs[MAX_LOOP_BBS];
    int loop_cnt = 0;
    loop_bbs[loop_cnt++] = H;
    if (latch_bb != H)
      loop_bbs[loop_cnt++] = latch_bb;

    bool valid_loop = true;
    LLVMBasicBlockRef entry_bb = LLVMGetEntryBasicBlock(fn);
    if (latch_bb != H) {
      int qi = 1;
      while (qi < loop_cnt && valid_loop) {
        LLVMBasicBlockRef cur = loop_bbs[qi++];
        if (cur == entry_bb) {
          valid_loop = false;
          break;
        }
        /* 扫描函数所有块找 cur 的前驱（块数很少，循环规模受限） */
        int n_preds = 0;
        for (LLVMBasicBlockRef b = LLVMGetFirstBasicBlock(fn); b;
             b = LLVMGetNextBasicBlock(b)) {
          LLVMValueRef t = LLVMGetBasicBlockTerminator(b);
          if (!t)
            continue;
          unsigned ns = LLVMGetNumSuccessors(t);
          bool is_pred = false;
          for (unsigned s = 0; s < ns; s++) {
            if (LLVMGetSuccessor(t, s) == cur) {
              is_pred = true;
              break;
            }
          }
          if (!is_pred)
            continue;
          n_preds++;
          if (b == pre_bb) {
            valid_loop = false;
            break;
          }
          if (find_bb_in_list(loop_bbs, loop_cnt, b) < 0) {
            if (loop_cnt >= MAX_LOOP_BBS) {
              valid_loop = false;
              break;
            }
            loop_bbs[loop_cnt++] = b;
          }
        }
        if (n_preds == 0)
          valid_loop = false;
      }
    }
    if (!valid_loop)
      continue;

    /* 验证 H 的前驱只有 pre_bb 和 latch_bb，且 pre_bb 不在循环内 */
    if (find_bb_in_list(loop_bbs, loop_cnt, pre_bb) >= 0)
      continue;
    int h_preds = 0;
    for (LLVMBasicBlockRef b = LLVMGetFirstBasicBlock(fn); b;
         b = LLVMGetNextBasicBlock(b)) {
      LLVMValueRef t = LLVMGetBasicBlockTerminator(b);
      if (!t)
        continue;
      unsigned ns = LLVMGetNumSuccessors(t);
      for (unsigned s = 0; s < ns; s++) {
        if (LLVMGetSuccessor(t, s) == H) {
          if (b != pre_bb && b != latch_bb)
            valid_loop = false;
          h_preds++;
        }
      }
    }
    if (!valid_loop || h_preds != 2)
      continue;

    /* 验证 next_val 是从 phi 派生的循环内 load（保证由 seed 对象图保活） */
    if (!LLVMIsAInstruction(next_val) ||
        find_bb_in_list(loop_bbs, loop_cnt,
                        LLVMGetInstructionParent(next_val)) < 0 ||
        !arc_val_derived_from_load_of(next_val, phi, loop_bbs, loop_cnt, 0))
      continue;

    /* 在 pre_bb 中反向寻找匹配的 retain(seed) */
    LLVMValueRef pre_term = LLVMGetBasicBlockTerminator(pre_bb);
    if (!pre_term || !ZAN_OP_IS_BR(LLVMGetInstructionOpcode(pre_term)))
      continue;
    if (LLVMIsConditional(pre_term)) {
      LLVMBasicBlockRef other =
          (LLVMGetSuccessor(pre_term, 0) == H) ? LLVMGetSuccessor(pre_term, 1)
                                               : LLVMGetSuccessor(pre_term, 0);
      if (!arc_edge_proves_null(pre_term, other, seed))
        continue;
    }
    LLVMValueRef retain_seed = NULL;
    zan_arc_call_kind_t retain_kind = ARC_NONE;
    int pre_steps = 0;
    for (LLVMValueRef c = LLVMGetPreviousInstruction(pre_term);
         c && pre_steps < 32; c = LLVMGetPreviousInstruction(c), pre_steps++) {
      zan_arc_call_kind_t k = get_arc_call_kind(c);
      if (k == ARC_RETAIN_OBJ || k == ARC_RETAIN_STR) {
        if (are_same_arc_object(get_arc_operand(c), seed)) {
          retain_seed = c;
          retain_kind = k;
          break;
        }
        continue;
      }
      if (k != ARC_NONE)
        break;
      if (!arc_loop_inst_is_pure_read(c, phi, next_val))
        break;
    }
    if (!retain_seed)
      continue;
    zan_arc_call_kind_t want_rel_kind =
        (retain_kind == ARC_RETAIN_OBJ) ? ARC_RELEASE_OBJ : ARC_RELEASE_STR;

    /* 扫描整个循环：要求唯一一对 (retain_next, release_cur) 位于 latch_bb，
     * 其余所有指令均满足纯只读不变量（无 store、无外部调用、无其他 ARC 调用）。 */
    LLVMValueRef retain_next = NULL;
    LLVMValueRef release_cur = NULL;
    bool body_ok = true;
    for (int bi = 0; bi < loop_cnt && body_ok; bi++) {
      for (LLVMValueRef c = LLVMGetFirstInstruction(loop_bbs[bi]); c;
           c = LLVMGetNextInstruction(c)) {
        zan_arc_call_kind_t k = get_arc_call_kind(c);
        if (k != ARC_NONE) {
          if (loop_bbs[bi] != latch_bb) {
            body_ok = false;
            break;
          }
          LLVMValueRef op = get_arc_operand(c);
          if (k == retain_kind && !retain_next &&
              are_same_arc_object(op, next_val)) {
            retain_next = c;
            continue;
          }
          if (k == want_rel_kind && !release_cur &&
              are_same_arc_object(op, phi)) {
            release_cur = c;
            continue;
          }
          body_ok = false;
          break;
        }
        if (!arc_loop_inst_is_pure_read(c, phi, next_val)) {
          body_ok = false;
          break;
        }
      }
    }
    if (!body_ok || !retain_next || !release_cur)
      continue;

    /* 检查每一条离环边：
     * - latch_bb 离环边（已执行 retain_next + release_cur）：必须证 next_val == null
     * - 非 latch_bb 离环边（尚未执行 retain_next/release_cur）：目标块须独占前驱且
     *   在任何副作用前执行 release(phi) */
    LLVMValueRef exit_rels[MAX_EXIT_RELS];
    int n_exit_rels = 0;
    bool exits_ok = true;
    for (int bi = 0; bi < loop_cnt && exits_ok; bi++) {
      LLVMBasicBlockRef b = loop_bbs[bi];
      LLVMValueRef term = LLVMGetBasicBlockTerminator(b);
      if (!term || !ZAN_OP_IS_BR(LLVMGetInstructionOpcode(term))) {
        exits_ok = false;
        break;
      }
      unsigned ns = LLVMGetNumSuccessors(term);
      for (unsigned s = 0; s < ns; s++) {
        LLVMBasicBlockRef succ = LLVMGetSuccessor(term, s);
        if (find_bb_in_list(loop_bbs, loop_cnt, succ) >= 0)
          continue;
        if (b == latch_bb) {
          if (!arc_edge_proves_null(term, succ, next_val)) {
            exits_ok = false;
            break;
          }
        } else {
          /* 早退块：确认 succ 唯一前驱是 b，并寻找匹配的 release(phi) */
          int succ_preds = 0;
          for (LLVMBasicBlockRef pb = LLVMGetFirstBasicBlock(fn); pb;
               pb = LLVMGetNextBasicBlock(pb)) {
            LLVMValueRef pt = LLVMGetBasicBlockTerminator(pb);
            if (!pt)
              continue;
            unsigned pns = LLVMGetNumSuccessors(pt);
            for (unsigned ps = 0; ps < pns; ps++) {
              if (LLVMGetSuccessor(pt, ps) == succ)
                succ_preds++;
            }
          }
          if (succ_preds != 1) {
            exits_ok = false;
            break;
          }
          LLVMValueRef erel = NULL;
          int esteps = 0;
          for (LLVMValueRef ec = LLVMGetFirstInstruction(succ);
               ec && esteps < 32; ec = LLVMGetNextInstruction(ec), esteps++) {
            if (LLVMIsAPHINode(ec))
              continue;
            zan_arc_call_kind_t ek = get_arc_call_kind(ec);
            if (ek == want_rel_kind &&
                are_same_arc_object(get_arc_operand(ec), phi)) {
              erel = ec;
              break;
            }
            if (ek != ARC_NONE || !arc_loop_inst_is_pure_read(ec, phi, next_val))
              break;
          }
          if (!erel || n_exit_rels >= MAX_EXIT_RELS) {
            exits_ok = false;
            break;
          }
          exit_rels[n_exit_rels++] = erel;
        }
      }
    }
    if (!exits_ok)
      continue;

    /* 验证 phi 与 next_val 不向循环外逃逸（允许的环外使用仅限 exit_rels） */
    if (arc_value_used_outside_loop(phi, loop_bbs, loop_cnt, exit_rels,
                                    n_exit_rels) ||
        arc_value_used_outside_loop(next_val, loop_bbs, loop_cnt, NULL, 0))
      continue;

    /* 全部不变式得证：安全擦除循环借用游标的全部 ARC 流量 */
    LLVMInstructionEraseFromParent(retain_seed);
    LLVMInstructionEraseFromParent(retain_next);
    LLVMInstructionEraseFromParent(release_cur);
    for (int ei = 0; ei < n_exit_rels; ei++)
      LLVMInstructionEraseFromParent(exit_rels[ei]);
    stats->pairs_elided += 2 + n_exit_rels;
    return true;
  }
  return false;
}

static zan_arc_opt_stats_t zan_opt_arc_mod(LLVMModuleRef mod,
                                           zan_opt_level_t level) {
  zan_arc_opt_stats_t stats = {0, 0, 0};
  if (!mod || level == ZAN_OPT_NONE)
    return stats;

  LLVMValueRef fn = LLVMGetFirstFunction(mod);

  while (fn) {
    if (LLVMIsDeclaration(fn)) {
      fn = LLVMGetNextFunction(fn);
      continue;
    }
    bool fn_changed = true;
    int fn_pass = 0;
    while (fn_changed && fn_pass < 8) {
      fn_changed = false;
      fn_pass++;
      LLVMBasicBlockRef bb = LLVMGetFirstBasicBlock(fn);
      while (bb) {
        LLVMValueRef p = LLVMGetFirstInstruction(bb);
        while (p && LLVMIsAPHINode(p)) {
          LLVMValueRef pnext = LLVMGetNextInstruction(p);
          if (try_elide_loop_borrow_cursor(fn, bb, p, &stats))
            fn_changed = true;
          p = pnext;
        }
        LLVMValueRef inst = LLVMGetFirstInstruction(bb);
        while (inst) {
          LLVMValueRef next = LLVMGetNextInstruction(inst);
          zan_arc_call_kind_t k1 = get_arc_call_kind(inst);

          if (is_noop_closure_arc_call(inst)) {
            LLVMInstructionEraseFromParent(inst);
            stats.pairs_elided++;
            fn_changed = true;
            inst = next;
            continue;
          }

          if (k1 != ARC_NONE) {
            LLVMValueRef op = get_arc_operand(inst);
            if (!op || is_immortal_arc_value(mod, op, NULL, 0, 0)) {
              LLVMInstructionEraseFromParent(inst);
              stats.pairs_elided++;
              fn_changed = true;
              inst = next;
              continue;
            }
          }

          if (k1 == ARC_RETAIN_OBJ || k1 == ARC_RETAIN_STR) {
            LLVMValueRef op1 = get_arc_operand(inst);
            if (op1) {
              LLVMValueRef curr = next;
              int steps = 0;
              const int MAX_ARC_WINDOW = 128;
              LLVMValueRef match_release = NULL;
              int retain_depth = 1;
              bool hit_block_end = false;

              while (curr && steps < MAX_ARC_WINDOW) {
                if (LLVMIsATerminatorInst(curr)) {
                  hit_block_end = true;
                  break;
                }
                zan_arc_call_kind_t k2 = get_arc_call_kind(curr);
                if (k2 != ARC_NONE) {
                  LLVMValueRef op2 = get_arc_operand(curr);
                  if (are_same_arc_object(op1, op2)) {
                    if ((k1 == ARC_RETAIN_OBJ && k2 == ARC_RETAIN_OBJ) ||
                        (k1 == ARC_RETAIN_STR && k2 == ARC_RETAIN_STR)) {
                      retain_depth++;
                    } else if ((k1 == ARC_RETAIN_OBJ &&
                                k2 == ARC_RELEASE_OBJ) ||
                               (k1 == ARC_RETAIN_STR &&
                                k2 == ARC_RELEASE_STR)) {
                      retain_depth--;
                      if (retain_depth == 0) {
                        match_release = curr;
                        break;
                      }
                    }
                  } else {
                    /* B-ID96：异对象 ARC 释放不安全——别名判定只认
                     * SSA/同槽 load、不追 GEP 与容器级联，异对象
                     * release 可能在运行期经容器元素/字段别名动到
                     * 目标对象的引用计数。保守关窗；
                     * 异对象 retain 不改目标计数，仍可穿窗。 */
                    if (k2 == ARC_RELEASE_OBJ || k2 == ARC_RELEASE_STR) {
                      break;
                    }
                  }
                }

                if (!is_safe_arc_intermediate(curr, op1)) {
                  break;
                }
                curr = LLVMGetNextInstruction(curr);
                steps++;
              }
              if (!curr)
                hit_block_end = true;

              if (match_release) {
                LLVMValueRef after_retain = LLVMGetNextInstruction(inst);
                if (after_retain == match_release) {
                  after_retain = LLVMGetNextInstruction(match_release);
                }
                LLVMInstructionEraseFromParent(match_release);
                LLVMInstructionEraseFromParent(inst);
                stats.pairs_elided++;
                fn_changed = true;
                inst = after_retain;
                continue;
              }

              if (hit_block_end && retain_depth > 0 &&
                  try_cross_block_arc(bb, inst, k1, op1, retain_depth,
                                      &stats)) {
                fn_changed = true;
                inst = next;
                continue;
              }
            }
          }

          inst = next;
        }
        bb = LLVMGetNextBasicBlock(bb);
      }
    }
    fn = LLVMGetNextFunction(fn);
  }

  return stats;
}

zan_arc_opt_stats_t zan_opt_arc(zan_irgen_t *g, zan_opt_level_t level) {
  if (!g || !g->mod)
    return (zan_arc_opt_stats_t){0, 0, 0};
  return zan_opt_arc_mod(g->mod, level);
}

static LLVMValueRef unwrap_const_bitcasts(LLVMValueRef v) {
  int d = 0;
  while (v && LLVMIsAConstantExpr(v) &&
         LLVMGetConstOpcode(v) == LLVMBitCast && d < 8) {
    v = LLVMGetOperand(v, 0);
    d++;
  }
  return v;
}

static LLVMValueRef lookup_vtable_slot_fn(LLVMValueRef vt_gv,
                                          unsigned long long slot) {
  if (!vt_gv || !LLVMIsAGlobalVariable(vt_gv) || !LLVMIsGlobalConstant(vt_gv))
    return NULL;
  LLVMValueRef init = LLVMGetInitializer(vt_gv);
  if (!init)
    return NULL;
  const char *vt_name = LLVMGetValueName(vt_gv);
  if (!vt_name || strstr(vt_name, "_vtable") == NULL)
    return NULL;
  LLVMValueRef agg = unwrap_const_bitcasts(init);
  unsigned agg_ops = agg ? (unsigned)LLVMGetNumOperands(agg) : 0;
  if (!agg || slot >= agg_ops)
    return NULL;
  LLVMValueRef elem = unwrap_const_bitcasts(LLVMGetOperand(agg, (unsigned)slot));
  return (elem && LLVMIsAFunction(elem)) ? elem : NULL;
}

static LLVMValueRef resolve_vtable_ptr_slot(LLVMModuleRef mod, LLVMValueRef ptr,
                                            unsigned long long *out_slot,
                                            int depth) {
  if (!ptr || depth > 4)
    return NULL;
  ptr = strip_pointer_casts(ptr);
  if (!ptr)
    return NULL;

  /* instcombine/GVN may fold GEP(@__zan_vtable_X, 0, 0) to @__zan_vtable_X */
  if (LLVMIsAGlobalVariable(ptr)) {
    const char *nm = LLVMGetValueName(ptr);
    if (nm && strstr(nm, "_vtable")) {
      LLVMValueRef fn = lookup_vtable_slot_fn(ptr, 0);
      if (fn && out_slot)
        *out_slot = 0;
      return fn;
    }
    return NULL;
  }

  LLVMValueRef base = NULL;
  uint64_t byte_off = 0;
  if (gep_const_byte_offset(mod, ptr, &base, &byte_off)) {
    if (base && LLVMIsAGlobalVariable(base)) {
      const char *nm = LLVMGetValueName(base);
      if (nm && strstr(nm, "_vtable")) {
        LLVMTargetDataRef td = LLVMGetModuleDataLayout(mod);
        LLVMTypeRef i8ptr = LLVMPointerType(
            LLVMInt8TypeInContext(LLVMGetModuleContext(mod)), 0);
        uint64_t ptr_sz = td ? LLVMABISizeOfType(td, i8ptr) : 8;
        if (ptr_sz > 0 && (byte_off % ptr_sz) == 0) {
          unsigned long long slot = byte_off / ptr_sz;
          LLVMValueRef fn = lookup_vtable_slot_fn(base, slot);
          if (fn && out_slot)
            *out_slot = slot;
          return fn;
        }
      }
    }
    return NULL;
  }

  if (LLVMIsAInstruction(ptr)) {
    LLVMOpcode op = LLVMGetInstructionOpcode(ptr);
    if (op == LLVMSelect && LLVMGetNumOperands(ptr) >= 3) {
      unsigned long long s1 = 0, s2 = 0;
      LLVMValueRef f1 =
          resolve_vtable_ptr_slot(mod, LLVMGetOperand(ptr, 1), &s1, depth + 1);
      LLVMValueRef f2 =
          resolve_vtable_ptr_slot(mod, LLVMGetOperand(ptr, 2), &s2, depth + 1);
      if (f1 && f1 == f2) {
        if (out_slot)
          *out_slot = s1;
        return f1;
      }
    } else if (op == LLVMPHI) {
      unsigned n = LLVMCountIncoming(ptr);
      if (n > 0 && n <= 8) {
        LLVMValueRef common = NULL;
        unsigned long long common_s = 0;
        for (unsigned i = 0; i < n; i++) {
          unsigned long long si = 0;
          LLVMValueRef fi = resolve_vtable_ptr_slot(
              mod, LLVMGetIncomingValue(ptr, i), &si, depth + 1);
          if (!fi)
            return NULL;
          if (!common) {
            common = fi;
            common_s = si;
          } else if (fi != common) {
            return NULL;
          }
        }
        if (common && out_slot)
          *out_slot = common_s;
        return common;
      }
    }
  }
  return NULL;
}

static bool vtable_is_possibly_instantiated(LLVMValueRef value, int depth) {
  if (!value)
    return false;
  if (depth > 16)
    return true;
  for (LLVMUseRef u = LLVMGetFirstUse(value); u; u = LLVMGetNextUse(u)) {
    LLVMValueRef user = LLVMGetUser(u);
    if (!user)
      return true;
    if (LLVMIsAInstruction(user)) {
      LLVMOpcode op = LLVMGetInstructionOpcode(user);
      if (op == LLVMICmp)
        continue;
      if (op == LLVMBitCast || op == LLVMAddrSpaceCast) {
        if (vtable_is_possibly_instantiated(user, depth + 1))
          return true;
        continue;
      }
      return true;
    }
    if (LLVMIsAConstantExpr(user)) {
      LLVMOpcode cop = LLVMGetConstOpcode(user);
      if (cop == LLVMBitCast || cop == LLVMAddrSpaceCast) {
        if (vtable_is_possibly_instantiated(user, depth + 1))
          return true;
        continue;
      }
      return true;
    }
    return true;
  }
  return false;
}

static void replace_callee_operand(LLVMBuilderRef b, LLVMValueRef inst,
                                   LLVMValueRef orig_callee,
                                   LLVMValueRef fn_elem) {
  LLVMValueRef target = fn_elem;
  if (LLVMTypeOf(target) != LLVMTypeOf(orig_callee)) {
    LLVMPositionBuilderBefore(b, inst);
    target = LLVMBuildBitCast(b, fn_elem, LLVMTypeOf(orig_callee), "devirt.fn");
  }
  unsigned num_ops = (unsigned)LLVMGetNumOperands(inst);
  for (unsigned k = 0; k < num_ops; k++) {
    if (LLVMGetOperand(inst, k) == orig_callee) {
      LLVMSetOperand(inst, k, target);
      break;
    }
  }
}

static bool struct_idx_is_subclass_of(const zan_irgen_t *g, int sub_idx,
                                      int base_idx) {
  if (!g || sub_idx < 0 || base_idx < 0 || sub_idx >= g->struct_type_count ||
      base_idx >= g->struct_type_count)
    return false;
  int cur = sub_idx;
  for (int steps = 0; cur >= 0 && cur < g->struct_type_count &&
                      steps <= g->struct_type_count;
       steps++) {
    if (cur == base_idx)
      return true;
    cur = g->struct_types[cur].base_struct_idx;
  }
  return false;
}

static LLVMValueRef find_single_live_vcall_impl(zan_irgen_t *g,
                                                LLVMModuleRef mod,
                                                int st_idx,
                                                unsigned long long slot) {
  if (!g || st_idx < 0 || st_idx >= g->struct_type_count)
    return NULL;
  LLVMValueRef single_fn = NULL;
  for (int i = 0; i < g->struct_type_count; i++) {
    if (!struct_idx_is_subclass_of(g, i, st_idx))
      continue;
    if (g->struct_types[i].devirt_abstract)
      continue;
    if (g->struct_types[i].devirt_generic)
      return NULL;
    const char *vt_name = g->struct_types[i].vtable_name;
    if (!vt_name)
      continue;
    LLVMValueRef gv = LLVMGetNamedGlobal(mod, vt_name);
    if (!gv)
      continue;
    if (!vtable_is_possibly_instantiated(gv, 0))
      continue;
    LLVMValueRef fn = lookup_vtable_slot_fn(gv, slot);
    if (!fn)
      return NULL;
    if (!single_fn)
      single_fn = fn;
    else if (single_fn != fn)
      return NULL;
  }
  return single_fn;
}

static bool eh_tmp_bb_dominates(LLVMBasicBlockRef entry_bb,
                                LLVMBasicBlockRef a, LLVMBasicBlockRef b);

static void find_unique_closure_slot_store(
    LLVMModuleRef mod, LLVMValueRef val, LLVMValueRef base, uint64_t cur_off,
    uint64_t target_off, LLVMBasicBlockRef alloc_bb, bool is_stk_raw,
    LLVMValueRef *out_fn, bool *bad, LLVMValueRef *out_store, int *store_cnt,
    LLVMBasicBlockRef *out_hdr_bb, int *hdr_cnt, LLVMValueRef *out_memset,
    int depth) {
  if (*bad || !val || depth > 6) {
    *bad = true;
    return;
  }
  for (LLVMUseRef u = LLVMGetFirstUse(val); u && !*bad; u = LLVMGetNextUse(u)) {
    LLVMValueRef user = LLVMGetUser(u);
    if (!user || !LLVMIsAInstruction(user))
      continue;
    LLVMOpcode op = LLVMGetInstructionOpcode(user);
    if (op == LLVMBitCast || op == LLVMAddrSpaceCast) {
      find_unique_closure_slot_store(
          mod, user, base, cur_off, target_off, alloc_bb, is_stk_raw, out_fn,
          bad, out_store, store_cnt, out_hdr_bb, hdr_cnt, out_memset,
          depth + 1);
    } else if (op == LLVMGetElementPtr) {
      LLVMValueRef gbase = NULL;
      uint64_t goff = 0;
      if (!gep_const_byte_offset(mod, user, &gbase, &goff) ||
          strip_pointer_casts(gbase) != strip_pointer_casts(val)) {
        *bad = true;
        return;
      }
      find_unique_closure_slot_store(
          mod, user, base, cur_off + goff, target_off, alloc_bb, is_stk_raw,
          out_fn, bad, out_store, store_cnt, out_hdr_bb, hdr_cnt, out_memset,
          depth + 1);
    } else if (op == LLVMPHI || op == LLVMSelect) {
      *bad = true;
      return;
    } else if (op == LLVMCall || op == LLVMInvoke) {
      if (is_stk_raw) {
        LLVMValueRef cal = LLVMGetCalledValue(user);
        const char *cn =
            (cal && LLVMIsAFunction(cal)) ? LLVMGetValueName(cal) : NULL;
        if (!cn) {
          *bad = true;
          return;
        }
        if (strncmp(cn, "llvm.memset", 11) == 0) {
          if (out_memset && *out_memset == NULL) {
            *out_memset = user;
          } else {
            *bad = true;
            return;
          }
        } else if (strncmp(cn, "llvm.lifetime.", 14) == 0 ||
                   strncmp(cn, "llvm.dbg.", 9) == 0 ||
                   strcmp(cn, "__zan_eh_tmp_push") == 0 ||
                   strcmp(cn, "__zan_eh_tmp_push_obj") == 0) {
          /* 只读或 EH 登记指针，不修改对象槽位 */
        } else {
          *bad = true;
          return;
        }
      }
    } else if (op == LLVMStore) {
      if (LLVMGetOperand(user, 1) == val) {
        if (out_hdr_bb && cur_off == 8) {
          *out_hdr_bb = LLVMGetInstructionParent(user);
          (*hdr_cnt)++;
        }
        if (cur_off == target_off) {
          if (alloc_bb && LLVMGetInstructionParent(user) != alloc_bb) {
            *bad = true;
            return;
          }
          LLVMValueRef sv = strip_pointer_casts(LLVMGetOperand(user, 0));
          if (!sv || !LLVMIsAFunction(sv)) {
            *bad = true;
            return;
          }
          if (*out_fn && *out_fn != sv) {
            *bad = true;
            return;
          }
          *out_fn = sv;
          *out_store = user;
          (*store_cnt)++;
        }
      } else if (is_stk_raw ||
                 strip_pointer_casts(LLVMGetOperand(user, 0)) != base) {
        *bad = true;
        return;
      }
    }
  }
}

static LLVMValueRef resolve_closure_slot_fn(LLVMModuleRef mod, LLVMValueRef ptr,
                                            LLVMValueRef load_inst,
                                            bool *out_is_stk_raw) {
  if (out_is_stk_raw)
    *out_is_stk_raw = false;
  if (!mod || !ptr || !load_inst)
    return NULL;
  LLVMValueRef base = NULL;
  uint64_t byte_off = 0;
  if (!gep_const_byte_offset(mod, ptr, &base, &byte_off)) {
    base = strip_pointer_casts(ptr);
    byte_off = 0;
  }
  if (!base)
    return NULL;

  bool is_stk_raw = false;
  LLVMBasicBlockRef alloc_bb = NULL;
  if (LLVMIsAAllocaInst(base)) {
    const char *nm = LLVMGetValueName(base);
    if (!nm || strncmp(nm, "stk.raw", 7) != 0 || byte_off < 16)
      return NULL;
    is_stk_raw = true;
  } else if (LLVMIsACallInst(base)) {
    /* 仅解析闭包头槽 0（fn_ptr, +0）与槽 1（dtor_ptr, +8） */
    if (byte_off != 0 && byte_off != 8)
      return NULL;
    LLVMValueRef callee = LLVMGetCalledValue(base);
    const char *cn =
        (callee && LLVMIsAFunction(callee)) ? LLVMGetValueName(callee) : NULL;
    if (!cn)
      return NULL;
    if (strcmp(cn, "__zan_clo_new") == 0 && LLVMGetNumArgOperands(base) >= 4) {
      LLVMValueRef arg = LLVMGetOperand(base, byte_off == 0 ? 2 : 3);
      LLVMValueRef fn = strip_pointer_casts(arg);
      return (fn && LLVMIsAFunction(fn)) ? fn : NULL;
    }
    if (strcmp(cn, "zan_rt_alloc") != 0 && strcmp(cn, "zan_alloc") != 0)
      return NULL;
    alloc_bb = LLVMGetInstructionParent(base);
  } else {
    return NULL;
  }

  LLVMValueRef found_fn = NULL;
  LLVMValueRef store_inst = NULL;
  LLVMValueRef memset_inst = NULL;
  LLVMBasicBlockRef hdr_bb = NULL;
  bool bad = false;
  int store_cnt = 0;
  int hdr_cnt = 0;
  find_unique_closure_slot_store(
      mod, base, base, 0, byte_off, alloc_bb, is_stk_raw, &found_fn, &bad,
      &store_inst, &store_cnt, is_stk_raw ? &hdr_bb : NULL, &hdr_cnt,
      is_stk_raw ? &memset_inst : NULL, 0);
  if (bad || !found_fn || !store_inst || store_cnt != 1)
    return NULL;

  LLVMBasicBlockRef store_bb = LLVMGetInstructionParent(store_inst);
  LLVMBasicBlockRef load_bb = LLVMGetInstructionParent(load_inst);
  if (is_stk_raw) {
    LLVMValueRef fn = LLVMGetBasicBlockParent(load_bb);
    if (!fn || hdr_cnt != 1 || !hdr_bb)
      return NULL;
    LLVMBasicBlockRef entry_bb = LLVMGetEntryBasicBlock(fn);
    if (memset_inst) {
      LLVMBasicBlockRef m_bb = LLVMGetInstructionParent(memset_inst);
      if (m_bb != hdr_bb)
        return NULL;
      if (store_bb == m_bb) {
        bool seen_m = false;
        for (LLVMValueRef cur = LLVMGetNextInstruction(memset_inst); cur;
             cur = LLVMGetNextInstruction(cur)) {
          if (cur == store_inst) {
            seen_m = true;
            break;
          }
        }
        if (!seen_m)
          return NULL;
      }
    }
    if (hdr_bb != store_bb && !eh_tmp_bb_dominates(entry_bb, hdr_bb, store_bb))
      return NULL;
    if (load_bb == store_bb) {
      bool seen_s = false;
      for (LLVMValueRef cur = LLVMGetNextInstruction(store_inst); cur;
           cur = LLVMGetNextInstruction(cur)) {
        if (cur == load_inst) {
          seen_s = true;
          break;
        }
      }
      if (!seen_s)
        return NULL;
    } else if (!eh_tmp_bb_dominates(entry_bb, store_bb, load_bb)) {
      return NULL;
    }
    if (out_is_stk_raw)
      *out_is_stk_raw = true;
    return found_fn;
  }
  if (load_bb == store_bb) {
    for (LLVMValueRef cur = LLVMGetNextInstruction(store_inst); cur;
         cur = LLVMGetNextInstruction(cur)) {
      if (cur == load_inst)
        return found_fn;
    }
    return NULL;
  }
  return found_fn;
}

static zan_devirt_stats_t zan_opt_devirt_mod(LLVMModuleRef mod, zan_irgen_t *g) {
  zan_devirt_stats_t stats = {0, 0};
  if (!mod)
    return stats;

  LLVMContextRef ctx = LLVMGetModuleContext(mod);
  LLVMBuilderRef b = LLVMCreateBuilderInContext(ctx);
  bool closed_world =
      (g != NULL && !g->emit_lib && g->publish_instance_prune &&
       !g->sharded_module);

  if (closed_world) {
    LLVMTypeRef i1 = LLVMInt1TypeInContext(ctx);
    LLVMValueRef vtrue = LLVMConstInt(i1, 1, 0);
    LLVMValueRef vfalse = LLVMConstInt(i1, 0, 0);
    for (LLVMValueRef gv = LLVMGetFirstGlobal(mod); gv;
         gv = LLVMGetNextGlobal(gv)) {
      const char *nm = LLVMGetValueName(gv);
      if (!nm || strncmp(nm, "__zan_vtable_", 13) != 0)
        continue;
      if (!LLVMGetInitializer(gv) || LLVMIsDeclaration(gv))
        continue;
      if (vtable_is_possibly_instantiated(gv, 0))
        continue;
      /* Collect all ICmp users of gv (through bitcasts) and fold them. */
      LLVMValueRef work[64];
      int nw = 0;
      work[nw++] = gv;
      for (int wi = 0; wi < nw; wi++) {
        for (LLVMUseRef u = LLVMGetFirstUse(work[wi]); u;) {
          LLVMUseRef next_u = LLVMGetNextUse(u);
          LLVMValueRef user = LLVMGetUser(u);
          bool erased = false;
          if (user && LLVMIsAICmpInst(user)) {
            LLVMIntPredicate pred = LLVMGetICmpPredicate(user);
            if (pred == LLVMIntEQ) {
              LLVMReplaceAllUsesWith(user, vfalse);
              LLVMInstructionEraseFromParent(user);
              stats.interfaces_resolved++;
              erased = true;
            } else if (pred == LLVMIntNE) {
              LLVMReplaceAllUsesWith(user, vtrue);
              LLVMInstructionEraseFromParent(user);
              stats.interfaces_resolved++;
              erased = true;
            }
          } else if (user &&
                     ((LLVMIsAInstruction(user) &&
                       (LLVMGetInstructionOpcode(user) == LLVMBitCast ||
                        LLVMGetInstructionOpcode(user) == LLVMAddrSpaceCast)) ||
                      (LLVMIsAConstantExpr(user) &&
                       (LLVMGetConstOpcode(user) == LLVMBitCast ||
                        LLVMGetConstOpcode(user) == LLVMAddrSpaceCast)))) {
            if (nw < 64)
              work[nw++] = user;
          }
          u = erased ? LLVMGetFirstUse(work[wi]) : next_u;
        }
      }
    }
  }

  unsigned vcall_md = LLVMGetMDKindIDInContext(ctx, "zan.vcall", 9);
  LLVMValueRef fn = LLVMGetFirstFunction(mod);

  while (fn) {
    if (LLVMIsDeclaration(fn)) {
      fn = LLVMGetNextFunction(fn);
      continue;
    }
    LLVMBasicBlockRef bb = LLVMGetFirstBasicBlock(fn);
    while (bb) {
      LLVMValueRef inst = LLVMGetFirstInstruction(bb);
      while (inst) {
        LLVMValueRef next = LLVMGetNextInstruction(inst);
        LLVMOpcode op = LLVMGetInstructionOpcode(inst);
        if (op == LLVMCall || op == LLVMInvoke) {
          LLVMValueRef callee = LLVMGetCalledValue(inst);
          if (callee && !LLVMIsAFunction(callee)) {
            LLVMValueRef resolved = NULL;
            LLVMValueRef cstripped = strip_pointer_casts(callee);
            if (cstripped && LLVMIsAInstruction(cstripped) &&
                LLVMGetInstructionOpcode(cstripped) == LLVMLoad) {
              LLVMValueRef ptr = LLVMGetOperand(cstripped, 0);
              resolved = resolve_vtable_ptr_slot(mod, ptr, NULL, 0);
              if (!resolved) {
                bool is_stk = false;
                LLVMValueRef cfn =
                    resolve_closure_slot_fn(mod, ptr, cstripped, &is_stk);
                if (cfn &&
                    LLVMGetFunctionCallConv(cfn) ==
                        LLVMGetInstructionCallConv(inst)) {
                  resolved = cfn;
                  if (is_stk &&
                      LLVMTypeOf(cstripped) == LLVMTypeOf(cfn)) {
                    LLVMReplaceAllUsesWith(cstripped, cfn);
                  }
                }
              }
            }
            if (!resolved && closed_world) {
              LLVMValueRef md = LLVMGetMetadata(inst, vcall_md);
              if (md && LLVMGetNumOperands(md) == 2) {
                LLVMValueRef v0 = LLVMGetOperand(md, 0);
                LLVMValueRef v1 = LLVMGetOperand(md, 1);
                if (v0 && LLVMIsAConstantInt(v0) && v1 &&
                    LLVMIsAConstantInt(v1)) {
                  int st_idx = (int)LLVMConstIntGetSExtValue(v0);
                  unsigned long long slot = LLVMConstIntGetZExtValue(v1);
                  resolved = find_single_live_vcall_impl(g, mod, st_idx, slot);
                }
              }
            }
            if (resolved) {
              LLVMValueRef cur_callee = LLVMGetCalledValue(inst);
              if (cur_callee != resolved)
                replace_callee_operand(b, inst, cur_callee, resolved);
              if (LLVMGetMetadata(inst, vcall_md))
                LLVMSetMetadata(inst, vcall_md, NULL);
              stats.calls_devirtualized++;
            }
          }
        }
        inst = next;
      }
      bb = LLVMGetNextBasicBlock(bb);
    }
    fn = LLVMGetNextFunction(fn);
  }

  LLVMDisposeBuilder(b);
  return stats;
}

zan_devirt_stats_t zan_opt_devirtualize(zan_irgen_t *g, zan_binder_t *binder) {
  (void)binder;
  if (!g || !g->mod)
    return (zan_devirt_stats_t){0, 0};
  return zan_opt_devirt_mod(g->mod, g);
}

static zan_constfold_stats_t zan_opt_const_fold_mod(LLVMModuleRef mod) {
  zan_constfold_stats_t stats = {0, 0, 0};
  if (!mod)
    return stats;

  LLVMContextRef ctx = LLVMGetModuleContext(mod);
  LLVMBuilderRef b_shared = LLVMCreateBuilderInContext(ctx);
  LLVMValueRef fn = LLVMGetFirstFunction(mod);

  while (fn) {
    if (LLVMIsDeclaration(fn)) {
      fn = LLVMGetNextFunction(fn);
      continue;
    }
    bool fn_changed = true;
    int pass = 0;
    while (fn_changed && pass < 4) {
      fn_changed = false;
      pass++;
      LLVMBasicBlockRef bb = LLVMGetFirstBasicBlock(fn);
      while (bb) {
        LLVMValueRef inst = LLVMGetFirstInstruction(bb);
        while (inst) {
          LLVMValueRef next = LLVMGetNextInstruction(inst);
          unsigned opcode = LLVMGetInstructionOpcode(inst);

          if (opcode == LLVMAdd || opcode == LLVMSub || opcode == LLVMMul ||
              opcode == LLVMSDiv) {
            LLVMValueRef lhs = LLVMGetOperand(inst, 0);
            LLVMValueRef rhs = LLVMGetOperand(inst, 1);
            if (LLVMIsAConstantInt(lhs) && LLVMIsAConstantInt(rhs)) {
              long long v1 = (long long)LLVMConstIntGetSExtValue(lhs);
              long long v2 = (long long)LLVMConstIntGetSExtValue(rhs);
              bool can_fold = true;
              long long res = 0;
              if (opcode == LLVMAdd)
                res = v1 + v2;
              else if (opcode == LLVMSub)
                res = v1 - v2;
              else if (opcode == LLVMMul)
                res = v1 * v2;
              else if (opcode == LLVMSDiv) {
                if (v2 != 0)
                  res = v1 / v2;
                else
                  can_fold = false;
              }
              if (can_fold) {
                LLVMTypeRef ty = LLVMTypeOf(inst);
                LLVMValueRef folded =
                    LLVMConstInt(ty, (unsigned long long)res, 1);
                LLVMReplaceAllUsesWith(inst, folded);
                LLVMInstructionEraseFromParent(inst);
                stats.constants_folded++;
                fn_changed = true;
                inst = next;
                continue;
              }
            }
          }

#if ZAN_LLVM_MAJOR >= 23
          if (opcode == LLVMCondBr && LLVMGetNumOperands(inst) == 3) {
#else
          if (opcode == LLVMBr && LLVMGetNumOperands(inst) == 3) {
#endif
            LLVMValueRef cond = LLVMGetCondition(inst);
            if (cond && LLVMIsAConstantInt(cond)) {
              unsigned long long cval = LLVMConstIntGetZExtValue(cond);
              LLVMBasicBlockRef target_bb = (cval != 0)
                                                ? LLVMGetSuccessor(inst, 0)
                                                : LLVMGetSuccessor(inst, 1);
              LLVMBasicBlockRef dead_bb = (cval != 0)
                                              ? LLVMGetSuccessor(inst, 1)
                                              : LLVMGetSuccessor(inst, 0);
              if (target_bb) {
                /* 折叠分支删掉"本块→dead_bb"这条边时，dead_bb 的
                 * PHI 里来自本块的 incoming 条目必须一并删除——
                 * 否则模块非法（PHINode 缺 predecessor 条目）。
                 * A595：非法 IR 曾让 VerifyModule 静默失败、
                 * default<O1> 整条管线被跳过，后续 pass 和后端
                 * 在非法 IR 上产出错码（字符串长度探测误报 0）。 */
                if (dead_bb && dead_bb != target_bb) {
                  LLVMValueRef phi = LLVMGetFirstInstruction(dead_bb);
                  while (phi && LLVMIsAPHINode(phi)) {
                    LLVMValueRef phi_next = LLVMGetNextInstruction(phi);
                    unsigned n = LLVMCountIncoming(phi);
                    bool has_this = false;
                    for (unsigned i = 0; i < n; i++) {
                      if (LLVMGetIncomingBlock(phi, i) == bb) {
                        has_this = true;
                        break;
                      }
                    }
                    if (has_this) {
                      LLVMValueRef *vals = (LLVMValueRef *)malloc(
                          sizeof(LLVMValueRef) * (n > 0 ? n : 1));
                      LLVMBasicBlockRef *blks = (LLVMBasicBlockRef *)malloc(
                          sizeof(LLVMBasicBlockRef) * (n > 0 ? n : 1));
                      unsigned m = 0;
                      if (vals && blks) {
                        for (unsigned i = 0; i < n; i++) {
                          if (LLVMGetIncomingBlock(phi, i) == bb)
                            continue;
                          vals[m] = LLVMGetIncomingValue(phi, i);
                          blks[m] = LLVMGetIncomingBlock(phi, i);
                          m++;
                        }
                      }
                      LLVMPositionBuilderBefore(b_shared, phi);
                      if (m > 0) {
                        LLVMValueRef np =
                            LLVMBuildPhi(b_shared, LLVMTypeOf(phi), "");
                        LLVMAddIncoming(np, vals, blks, m);
                        LLVMReplaceAllUsesWith(phi, np);
                      } else {
                        /* 本块是唯一前驱：边删后 dead_bb 不可达，
                         * PHI 悬空——用 undef 顶替引用，块本身
                         * 交给后续死代码清理。 */
                        LLVMReplaceAllUsesWith(phi,
                                               LLVMConstNull(LLVMTypeOf(phi)));
                      }
                      LLVMInstructionEraseFromParent(phi);
                      free(vals);
                      free(blks);
                    }
                    phi = phi_next;
                  }
                }
                LLVMPositionBuilderBefore(b_shared, inst);
                LLVMBuildBr(b_shared, target_bb);
                LLVMInstructionEraseFromParent(inst);
                stats.branches_eliminated++;
                fn_changed = true;
                inst = next;
                continue;
              }
            }
          }

          inst = next;
        }
        bb = LLVMGetNextBasicBlock(bb);
      }
    }
    fn = LLVMGetNextFunction(fn);
  }

  LLVMDisposeBuilder(b_shared);
  return stats;
}

zan_constfold_stats_t zan_opt_const_fold(zan_irgen_t *g) {
  if (!g || !g->mod)
    return (zan_constfold_stats_t){0, 0, 0};
  return zan_opt_const_fold_mod(g->mod);
}

static zan_dce_stats_t zan_opt_dce_mod(LLVMModuleRef mod) {
  zan_dce_stats_t stats = {0, 0, 0};
  if (!mod)
    return stats;

  LLVMValueRef fn = LLVMGetFirstFunction(mod);

  while (fn) {
    if (LLVMIsDeclaration(fn)) {
      fn = LLVMGetNextFunction(fn);
      continue;
    }
    bool changed = true;
    int pass = 0;
    while (changed && pass < 8) {
      changed = false;
      pass++;
      LLVMBasicBlockRef bb = LLVMGetFirstBasicBlock(fn);
      while (bb) {
        LLVMValueRef inst = LLVMGetFirstInstruction(bb);
        while (inst) {
          LLVMValueRef next = LLVMGetNextInstruction(inst);
          unsigned opcode = LLVMGetInstructionOpcode(inst);

          bool dead_eh_call = false;
          if (opcode == LLVMCall && !LLVMGetFirstUse(inst)) {
            LLVMValueRef callee = LLVMGetCalledValue(inst);
            const char *cn = callee ? LLVMGetValueName(callee) : NULL;
            if (cn && strcmp(cn, "__zan_eh_state_fast") == 0)
              dead_eh_call = true;
          }
          bool dead_plain_load =
              (opcode == LLVMLoad && !LLVMGetVolatile(inst) &&
               LLVMGetOrdering(inst) == LLVMAtomicOrderingNotAtomic);
          if (dead_eh_call || dead_plain_load ||
              opcode == LLVMAlloca || opcode == LLVMAdd || opcode == LLVMSub ||
              opcode == LLVMMul || opcode == LLVMBitCast ||
              opcode == LLVMAddrSpaceCast || opcode == LLVMZExt ||
              opcode == LLVMSExt || opcode == LLVMTrunc ||
              opcode == LLVMICmp || opcode == LLVMGetElementPtr) {
            if (!LLVMGetFirstUse(inst)) {
              LLVMInstructionEraseFromParent(inst);
              stats.dead_stores++;
              changed = true;
              inst = next;
              continue;
            }
          }
          inst = next;
        }
        bb = LLVMGetNextBasicBlock(bb);
      }
    }
    fn = LLVMGetNextFunction(fn);
  }

  return stats;
}

zan_dce_stats_t zan_opt_dce(zan_irgen_t *g) {
  if (!g || !g->mod)
    return (zan_dce_stats_t){0, 0, 0};
  return zan_opt_dce_mod(g->mod);
}

zan_inline_stats_t zan_opt_inline(zan_irgen_t *g, zan_opt_level_t level) {
  (void)g;
  (void)level;
  /* ARC 跨内联边界生命周期受控，交由 LLVM 标准成本模型决策 */
  zan_inline_stats_t stats = {0, 0};
  return stats;
}

static bool zan_fn_wants_tiered_minsize(LLVMValueRef fn, const char *name) {
  if (name) {
    if (strncmp(name, "__zan_release_", 14) == 0 ||
        strncmp(name, "__zan_refl_", 11) == 0 ||
        strncmp(name, "__zan_guard_", 12) == 0 ||
        strncmp(name, "__zan_sinit_", 12) == 0 ||
        strncmp(name, "__zan_eh_", 9) == 0 ||
        strncmp(name, "__zan_wrap_", 11) == 0 ||
        strstr(name, "unlikely") != NULL ||
        strstr(name, "_ctor") != NULL ||
        strstr(name, ".ctor") != NULL ||
        strcmp(name, "Main") == 0) {
      return true;
    }
  }
  /* Large functions (>160 IR instructions) are typically UI layout/paint,
   * startup wiring, or switch dispatchers; minsize stops inlining bloat
   * while compact hot loops stay at optsize. */
  long insns = 0;
  for (LLVMBasicBlockRef bb = LLVMGetFirstBasicBlock(fn); bb && insns <= 160;
       bb = LLVMGetNextBasicBlock(bb)) {
    for (LLVMValueRef in = LLVMGetFirstInstruction(bb); in;
         in = LLVMGetNextInstruction(in)) {
      if (++insns > 160)
        return true;
    }
  }
  return false;
}

/* Zan 闭包 ABI 不变量：堆闭包用指针最低位 bit 0 == 1 标记，裸函数指针必须
 * 始终为偶数地址（bit 0 == 0）。LLVM 在 x86-64 的 optsize/minsize 下默认允许
 * 函数 1 字节对齐，若裸函数恰好落到奇数地址，退出作用域时的 __zan_release_clo
 * 或闭包分发会误将其当作堆闭包解引用而触发 Access Violation。
 * 给所有已定义函数强制至少 2 字节对齐（平均每函数 0.5 字节，几乎零膨胀），
 * 永久消除 -Os/-Oz 下的奇数函数指针崩溃，同时让 LLVM ValueTracking 已知 bit0=0。 */
static void zan_opt_enforce_closure_fn_align(LLVMModuleRef mod) {
  for (LLVMValueRef fn = LLVMGetFirstFunction(mod); fn;
       fn = LLVMGetNextFunction(fn)) {
    if (LLVMIsDeclaration(fn))
      continue;
    if (LLVMGetAlignment(fn) < 2)
      LLVMSetAlignment(fn, 2);
  }
}

/* 为模块内所有定义函数打上 optsize（-Oz 全量 minsize；-Os 分级 minsize）：
 * 1. 非导出内部/私有函数标 unnamed_addr，激活 mergefunc 零跳板折叠与链接器
 *    --icf=safe（配合 EmitAddrsig）跨单元/跨分片合并等价函数；
 * 2. -Os 下对冷路径/析构/反射/守卫/构造/初始化及大型函数标 minsize，抑制
 *    内联膨胀同时让中小型循环函数保留 optsize 吞吐。 */
static void zan_opt_mark_size(LLVMModuleRef mod, bool min_size) {
  LLVMContextRef ctx = LLVMGetModuleContext(mod);
  LLVMAttributeRef opt = LLVMCreateEnumAttribute(
      ctx, LLVMGetEnumAttributeKindForName("optsize", 7), 0);
  LLVMAttributeRef mins = LLVMCreateEnumAttribute(
      ctx, LLVMGetEnumAttributeKindForName("minsize", 7), 0);
  bool tiered = !min_size && !getenv("ZAN_NO_TIERED_MINSIZE");
  for (LLVMValueRef fn = LLVMGetFirstFunction(mod); fn;
       fn = LLVMGetNextFunction(fn)) {
    if (LLVMIsDeclaration(fn))
      continue;
    if (LLVMGetAlignment(fn) < 2)
      LLVMSetAlignment(fn, 2);
    LLVMLinkage lk = LLVMGetLinkage(fn);
    if ((lk == LLVMInternalLinkage || lk == LLVMPrivateLinkage) &&
        LLVMGetDLLStorageClass(fn) != LLVMDLLExportStorageClass) {
      LLVMSetUnnamedAddress(fn, LLVMGlobalUnnamedAddr);
    }
    LLVMAddAttributeAtIndex(fn, (LLVMAttributeIndex)(-1), opt);
    if (min_size ||
        (tiered && zan_fn_wants_tiered_minsize(fn, LLVMGetValueName(fn)))) {
      LLVMAddAttributeAtIndex(fn, (LLVMAttributeIndex)(-1), mins);
    }
  }
}

/* Very large functions are dispatch code (an AST-walking switch over many
 * cases, a giant Main): inlining into them multiplies IR that LLVM's
 * codegen must hold at once and buys little speed. Give them optsize, which
 * lowers the inline threshold for calls made from them. ZAN_HUGE_FN sets the
 * pre-optimization instruction count (default 4000; 0 disables). */
static void zan_opt_mark_huge(LLVMModuleRef mod) {
    long limit = 4000;
    const char *env = getenv("ZAN_HUGE_FN");
    if (env && *env) limit = strtol(env, NULL, 10);
    if (limit <= 0) return;
    LLVMContextRef ctx = LLVMGetModuleContext(mod);
    unsigned kind = LLVMGetEnumAttributeKindForName("optsize", 7);
    LLVMAttributeRef opt = LLVMCreateEnumAttribute(ctx, kind, 0);
    for (LLVMValueRef fn = LLVMGetFirstFunction(mod); fn; fn = LLVMGetNextFunction(fn)) {
        if (LLVMIsDeclaration(fn)) continue;
        long n = 0;
        for (LLVMBasicBlockRef bb = LLVMGetFirstBasicBlock(fn); bb && n <= limit;
             bb = LLVMGetNextBasicBlock(bb))
            for (LLVMValueRef in = LLVMGetFirstInstruction(bb); in; in = LLVMGetNextInstruction(in))
                n++;
        if (n > limit) LLVMAddAttributeAtIndex(fn, (LLVMAttributeIndex)(-1), opt);
    }
}

zan_status_t zan_opt_validate_cpu(zan_irgen_t *g, LLVMModuleRef mod) {
  if (!g->cpu_profile && !g->target_cpu_override && !g->target_features_override)
    return ZAN_OK;
  /* Also preserve explicit requirements for external consumers of --emit-ir.
   * The TargetMachine remains authoritative for optimization and emission. */
  LLVMContextRef ctx = LLVMGetModuleContext(mod);
  for (LLVMValueRef fn = LLVMGetFirstFunction(mod); fn;
       fn = LLVMGetNextFunction(fn)) {
    if (LLVMIsDeclaration(fn))
      continue;
    LLVMAddAttributeAtIndex(
        fn, (LLVMAttributeIndex)-1,
        LLVMCreateStringAttribute(ctx, "target-cpu", 10, g->target_cpu,
                                  (unsigned)strlen(g->target_cpu)));
    LLVMAddAttributeAtIndex(fn, (LLVMAttributeIndex)-1,
                            LLVMCreateStringAttribute(
                                ctx, "target-features", 15, g->target_features,
                                (unsigned)strlen(g->target_features)));
  }
  if (!g->cpu_profile || strcmp(g->cpu_profile, "baseline") != 0)
    return ZAN_OK;
  for (LLVMValueRef fn = LLVMGetFirstFunction(mod); fn;
       fn = LLVMGetNextFunction(fn)) {
    for (LLVMBasicBlockRef bb = LLVMGetFirstBasicBlock(fn); bb;
         bb = LLVMGetNextBasicBlock(bb)) {
      for (LLVMValueRef inst = LLVMGetFirstInstruction(bb); inst;
           inst = LLVMGetNextInstruction(inst)) {
        if (!LLVMIsACallInst(inst) && !LLVMIsAInvokeInst(inst))
          continue;
        LLVMValueRef callee = LLVMGetCalledValue(inst);
        const char *name = callee ? LLVMGetValueName(callee) : NULL;
        if (!name || strncmp(name, "llvm.x86.", 9) != 0)
          continue;
        /* SSE and SSE2 are guaranteed by x86-64. Anything newer
         * must have taken a portable lowering, or fail before LLVM
         * instruction selection (which may abort on such intrinsics). */
        if (strncmp(name, "llvm.x86.sse.", 13) == 0 ||
            strncmp(name, "llvm.x86.sse2.", 14) == 0)
          continue;
        fprintf(stderr,
                "error: --cpu-profile baseline does not support hardware "
                "intrinsic '%s' used by '%s'; use --cpu-profile avx2\n",
                name, LLVMGetValueName(fn));
        return ZAN_ERROR;
      }
    }
  }
  return ZAN_OK;
}

static bool zan_verify_ir_strict(void) {
  static int cached = -1;
  if (cached < 0) {
    const char *env = getenv("ZAN_VERIFY_IR");
    cached = (env && env[0] && strcmp(env, "0") != 0) ? 1 : 0;
  }
  return cached != 0;
}

zan_status_t zan_opt_verify_module(LLVMModuleRef mod, const char *stage) {
  if (!mod) {
    fprintf(stderr, "error: missing LLVM module %s\n", stage);
    return ZAN_ERROR;
  }
  char *msg = NULL;
  bool failed = LLVMVerifyModule(mod, LLVMReturnStatusAction, &msg) != 0;
  if (failed)
    fprintf(stderr, "error: module verification failed %s: %s\n", stage,
            msg ? msg : "(no message)");
  if (msg)
    LLVMDisposeMessage(msg);
  return failed ? ZAN_ERROR : ZAN_OK;
}

/* All LLVM pipelines share the same fail-closed protocol.
 * Boundary verifications run at IRgen exit and pre-codegen; intermediate
 * per-pass verifications are opt-in via ZAN_VERIFY_IR=1. */
static zan_status_t run_checked_passes(LLVMModuleRef mod,
                                       LLVMTargetMachineRef tm,
                                       const char *passes) {
  if (zan_verify_ir_strict() &&
      zan_opt_verify_module(mod, "before pass pipeline") != ZAN_OK)
    return ZAN_ERROR;
  LLVMPassBuilderOptionsRef opts = LLVMCreatePassBuilderOptions();
  LLVMPassBuilderOptionsSetVerifyEach(opts, 0);
  LLVMPassBuilderOptionsSetDebugLogging(opts, 0);
  LLVMErrorRef err = LLVMRunPasses(mod, passes, tm, opts);
  LLVMDisposePassBuilderOptions(opts);
  if (err) {
    char *msg = LLVMGetErrorMessage(err);
    fprintf(stderr, "error: LLVM pass pipeline '%s' failed: %s\n", passes, msg);
    LLVMDisposeErrorMessage(msg);
    return ZAN_ERROR;
  }
  if (zan_verify_ir_strict())
    return zan_opt_verify_module(mod, "after pass pipeline");
  return ZAN_OK;
}

/* ===================== 收缩 pass：nothrow 闭包 + invoke 塌缩
 * ===================== 账本 §3.2 全局 pass ②（实施收口见账本 §10）。Zan
 * 在任何带 landing pad 作用域内的调用一律降级为 invoke（irgen_rt.c
 * zan_call_or_invoke， lpad_depth>0 即
 * invoke），对可证不抛的调用是纯体积税：每站点多 norm/lpad 两个后继、landingpad
 * cleanup、__zan_eh_state/tmp_top 簿记。
 *
 * 契约（design.md §11 S-UNWIND）：
 *   nothrow(F) ⇔ F 无直接 raise 源调用（RaiseException/__cxa_throw，
 *   fatal 形态 RaiseException→exit→unreachable 除外——personality 拒
 *   收自定义 SEH code，无 landing pad 可达）
 *             ∧ 所有直接被调者 nothrow。
 *   extern 播种（失败方向 = 少塌缩）：Zan 名注册表命中（跨片 declare，
 *   zan_opt_note_zan_fn_name 喂入）→ MAYTHROW；__zan_eh_tmp_unwind
 *   （重抛）与 raise 源 → MAYTHROW；__cxa_/__gxx_/llvm./zan_/__zan_
 *   前缀（native runtime/驱动/编译器助手，纯 C 无 cxa）与 CRT/Win32
 *   精确名表 → nothrow；其余 extern 一律保守 MAYTHROW。递归由不动点
 *   自然处理（初值 UNKNOWN，无证据不晋级）。
 * 塌缩：仅被调者可解析为 Function 且 nothrow 的 invoke → call + br
 * normal（call conv/call-site 属性逐槽保留；invoke 无 tail 语义，C API
 * LLVMIsTailCall 按 CallInst 强转 InvokeInst，禁用）。personality 语义
 * 不变：可抛调用一个不动，剩余 invoke 的 lpad 原样保留，死 lpad 交
 * LLVM 管线清理。行为等价性由 nothrow 定义保证（不抛者调用序列无
 * unwind 可观察差异）。LLVM C API 三陷阱（Erase 非 Remove / PHI 前驱
 * 重建 / 站点函数类型）实录见 design.md §11.1。
 */
typedef enum {
  SHRINK_UNKNOWN = 0,
  SHRINK_NOTHROW = 1,
  SHRINK_MAYTHROW = 2
} shrink_state_t;

typedef struct {
  LLVMValueRef *keys;
  int *vals;
  unsigned mask;
} shrink_map_t;

static unsigned shrink_hash_ptr(const void *p) {
  unsigned long long v = (unsigned long long)(uintptr_t)p;
  v ^= v >> 17;
  v *= 0x9E3779B9U;
  v ^= v >> 13;
  return (unsigned)v;
}

static bool shrink_map_init(shrink_map_t *m, unsigned cap_hint) {
  unsigned cap = 1024;
  while (cap < cap_hint * 2u)
    cap <<= 1;
  m->keys = (LLVMValueRef *)calloc(cap, sizeof(LLVMValueRef));
  m->vals = (int *)calloc(cap, sizeof(int));
  if (!m->keys || !m->vals)
    return false;
  m->mask = cap - 1;
  return true;
}

/* 键不存在时插入并以 *fresh 标记；返回槽位指针 */
static int *shrink_map_slot(shrink_map_t *m, LLVMValueRef k, bool *fresh) {
  unsigned i = shrink_hash_ptr(k) & m->mask;
  while (m->keys[i] && m->keys[i] != k)
    i = (i + 1) & m->mask;
  if (fresh)
    *fresh = (m->keys[i] == NULL);
  m->keys[i] = k;
  return &m->vals[i];
}

static void shrink_map_free(shrink_map_t *m) {
  free(m->keys);
  free(m->vals);
  m->keys = NULL;
  m->vals = NULL;
  m->mask = 0;
}

/* raise 源（Zan EH 仅由这些符号及 guard/rethrow 抛异常助手发起）。 */
static bool shrink_is_raise_source(const char *n) {
  return strcmp(n, "RaiseException") == 0 || strcmp(n, "__cxa_throw") == 0 ||
         strcmp(n, "__cxa_rethrow") == 0 ||
         strcmp(n, "__zan_throw_guard") == 0 ||
         strcmp(n, "__zan_guard_raise") == 0;
}

/* ---- Zan 函数名注册表（irgen_register_function 逐个喂入）----
 * publish 跨片时，别的分片的 Zan 函数在本模块只是 declaration——
 * 名字形状与 C 导入无法区分（App_FrameApp vs CancelIoEx），只能靠
 * 编译器自己的发射记录。registry 命中 ⇒ 该 declaration 是 Zan 函数
 * ⇒ 可抛。内容哈希 + strcmp：LLVM 函数名指针随分片模块销毁重建会
 * 变，不能按指针判等；strdup 自持串，生命周期跨模块。 */
static unsigned shrink_hash_str(const char *s) {
  unsigned long long v = 1469598103934665603ULL;
  for (const unsigned char *p = (const unsigned char *)s; *p; p++) {
    v ^= *p;
    v *= 1099511628211ULL;
  }
  return (unsigned)v;
}

typedef struct {
  char **keys;
  unsigned mask;
} shrink_strset_t;

static shrink_strset_t shrink_zan_set;
static bool shrink_zan_set_ready;

static bool shrink_strset_init(shrink_strset_t *m, unsigned cap_hint) {
  unsigned cap = 1024;
  while (cap < cap_hint * 2u)
    cap <<= 1;
  m->keys = (char **)calloc(cap, sizeof(char *));
  if (!m->keys)
    return false;
  m->mask = cap - 1;
  return true;
}

static void shrink_strset_add(shrink_strset_t *m, const char *s) {
  unsigned i = shrink_hash_str(s) & m->mask;
  while (m->keys[i]) {
    if (strcmp(m->keys[i], s) == 0)
      return;
    i = (i + 1) & m->mask;
  }
  m->keys[i] = strdup(s);
}

static bool shrink_strset_has(shrink_strset_t *m, const char *s) {
  if (!shrink_zan_set_ready)
    return false;
  unsigned i = shrink_hash_str(s) & m->mask;
  while (m->keys[i]) {
    if (strcmp(m->keys[i], s) == 0)
      return true;
    i = (i + 1) & m->mask;
  }
  return false;
}

void zan_opt_note_zan_fn_name(const char *name) {
  if (!name || !*name)
    return;
  if (!shrink_zan_set_ready) {
    if (!shrink_strset_init(&shrink_zan_set, 16384))
      return;
    shrink_zan_set_ready = true;
  }
  shrink_strset_add(&shrink_zan_set, name);
}

/* native CRT/Win32 精确名（语料实测声明全集；新导入不进表 = 保守
 * MAYTHROW，只损失塌缩不损失正确性）。均为 OS/CRT 函数：其 SEH 为
 * OS 层，__gxx personality 拒收非 C++ code，无 Zan landing pad 可达。 */
static const char *const shrink_native_names[] = {
    "abort",
    "calloc",
    "malloc",
    "free",
    "realloc",
    "exit",
    "_exit",
    "fflush",
    "printf",
    "snprintf",
    "vsnprintf",
    "sprintf",
    "puts",
    "setvbuf",
    "strlen",
    "strcmp",
    "strncmp",
    "memcpy",
    "memmove",
    "memset",
    "memcmp",
    "_setmode",
    "__acrt_iob_func",
    "_ZSt13set_terminatePFvvE",
    "SetConsoleCP",
    "SetConsoleOutputCP",
    "AcquireSRWLockExclusive",
    "ReleaseSRWLockExclusive",
    "InitializeSRWLock",
    "GetCurrentThreadId",
    "Sleep",
    "usleep",
    "nanosleep",
    "CancelIoEx",
    "DestroyWindow",
    "GetWindowLongPtrW",
    "SetFocus",
    "SetForegroundWindow",
    "ShowWindow",
    "UpdateWindow",
    /* POSIX/Win32：EH 线程状态（__zan_eh_state_tsd）与运行时锁用到的 libc/
     * libpthread/TLS 函数，纯 C 不展开。曾缺席时每个读 EH 状态的 Zan 函数
     * 都被判可抛——macOS/Linux 上几乎没有 invoke 能塌缩。 */
    "pthread_getspecific",
    "pthread_setspecific",
    "pthread_key_create",
    "pthread_key_delete",
    "pthread_self",
    "pthread_mutex_lock",
    "pthread_mutex_unlock",
    "getenv",
    "TlsGetValue",
    "TlsSetValue",
    "TlsAlloc",
    "FlsGetValue",
    "FlsSetValue",
    "FlsAlloc",
    /* WASI / POSIX / C11 纯 C 叶子系统调用（无用户回调，纯 Zan 运行时高频调用）：
     * 避免在 wasm32/POSIX 纯 Zan 运行时对象中残留无谓的 invoke 与死 EH 垫片。 */
    "__wasi_clock_time_get",
    "__errno_location",
    "fopen",
    "fclose",
    "fread",
    "fwrite",
    "fseek",
    "ftell",
    "fseeko",
    "ftello",
    "feof",
    "ferror",
    "fileno",
    "fsync",
    "open",
    "close",
    "read",
    "write",
    "stat",
    "fstat",
    "rename",
    "remove",
    "mkdir",
    "futimens",
    "sched_yield",
    "arc4random_buf",
    "time",
    "timegm",
    "localtime_r",
    "strtod",
    "strtof",
    "strchr",
    "strrchr",
    "raise",
    "sysconf",
    "readlink",
    "mmap",
    "munmap",
    "clock_gettime",
    "getrandom",
    "getpid",
    "gettid",
    "atexit",
    "pthread_mutex_init",
    "pthread_mutex_destroy",
    "pthread_cond_init",
    "pthread_cond_destroy",
    "pthread_cond_wait",
    "pthread_cond_timedwait",
    "pthread_cond_signal",
    "pthread_cond_broadcast",
    "pthread_equal",
};

static bool shrink_is_native_leaf(const char *n) {
  for (unsigned i = 0;
       i < sizeof(shrink_native_names) / sizeof(shrink_native_names[0]); i++) {
    if (strcmp(n, shrink_native_names[i]) == 0)
      return true;
  }
  return false;
}

/* 可安全向 LLVM 声明附加 nounwind 属性的纯叶子声明（无用户回调、非内建、非 EH 抛出源）。 */
static bool shrink_decl_safe_nounwind(const char *n) {
  if (!n || !*n || shrink_is_raise_source(n))
    return false;
  if (strcmp(n, "__zan_eh_tmp_unwind") == 0 ||
      shrink_strset_has(&shrink_zan_set, n))
    return false;
  if (shrink_is_native_leaf(n))
    return true;
  if (strcmp(n, "zan_rt_soft_scratch") == 0 ||
      strcmp(n, "zan_rt_soft_is_hard") == 0 ||
      strcmp(n, "zan_rt_soft_report") == 0 ||
      strcmp(n, "zan_rt_live_register") == 0 ||
      strcmp(n, "zan_rt_live_register_named") == 0 ||
      strcmp(n, "zan_rt_live_unregister") == 0 ||
      strcmp(n, "zan_rt_now_ms") == 0 ||
      strcmp(n, "zan_rt_tick_us") == 0 ||
      strcmp(n, "zan_rt_str_len") == 0 ||
      strcmp(n, "zan_rt_str_compare") == 0 ||
      strcmp(n, "zan_rt_str_equal") == 0 ||
      strcmp(n, "zan_rt_str_hash") == 0 ||
      strcmp(n, "zan_rt_str_bytes") == 0 ||
      strcmp(n, "zan_rt_arr_len") == 0 ||
      strcmp(n, "zan_rt_bound_check") == 0 ||
      strcmp(n, "zan_bound_check") == 0 ||
      strcmp(n, "__zan_dict_hash") == 0)
    return true;
  return false;
}

/* declaration 的 nothrow 白名单（严格，宁漏勿错）：
 * - raise 源（RaiseException/__cxa_throw）与重抛助手
 *   __zan_eh_tmp_unwind 恒 MAYTHROW；
 * - Zan 名注册表命中（跨片 Zan 函数）恒 MAYTHROW；
 * - 前缀 __cxa_/__gxx_/llvm.：C++ ABI 支撑与 LLVM 内建；
 * - 前缀 zan_（含 zan_rt_/zan_gui_/zan_dispatch_…）与 __zan_：native
 *   runtime/驱动/编译器助手，纯 C 无 __cxa_*（实测 src/runtime、
 *   src/drivers），其 RaiseException 为 fatal 形态（自定义 SEH code，
 *   personality 拒收，无 landing pad 可达）；registry 先判，Zan 函数
 *   即便撞前缀也判可抛；
 * - CRT/Win32 精确名表。
 * 其余 declaration → MAYTHROW。第一版"C ABI 默认 nothrow"被 IDE GUI
 * smoke 证伪：跨片 Zan 声明被误判，塌缩拆掉了必需的 unwind 边（绿
 * exe 启动即 FileNotFoundException，红 exe 正常起窗）——失败方向必须
 * 是"少塌缩"。 */
static bool shrink_extern_nothrow(const char *n) {
  if (shrink_is_raise_source(n))
    return false;
  if (strcmp(n, "__zan_eh_tmp_unwind") == 0)
    return false;
  if (shrink_strset_has(&shrink_zan_set, n))
    return false;
  if (strncmp(n, "__cxa_", 6) == 0 || strncmp(n, "__gxx_", 6) == 0 ||
      strncmp(n, "llvm.", 5) == 0 || strncmp(n, "zan_", 4) == 0 ||
      strncmp(n, "__zan_", 6) == 0)
    return true;
  return shrink_is_native_leaf(n);
}

static unsigned shrink_nounwind_kind(void) {
  return LLVMGetEnumAttributeKindForName("nounwind", 8);
}
/* 调用站点的直接被调者（穿透常量 bitcast 到 Function），无则 NULL */
static LLVMValueRef shrink_callee_fn(LLVMValueRef inst) {
  LLVMValueRef callee = LLVMGetCalledValue(inst);
  if (!callee)
    return NULL;
  for (int d = 0; d < 8 && LLVMIsAConstantExpr(callee) &&
                  LLVMGetConstOpcode(callee) == LLVMBitCast;
       d++) {
    callee = LLVMGetOperand(callee, 0);
  }
  return LLVMIsAFunction(callee) ? callee : NULL;
}

typedef struct {
  unsigned *v;
  unsigned n, cap;
} shrink_uvec_t;

static bool shrink_uvec_push(shrink_uvec_t *u, unsigned x) {
  if (u->n == u->cap) {
    unsigned nc = u->cap ? u->cap * 2 : 8;
    unsigned *nv = (unsigned *)realloc(u->v, nc * sizeof(unsigned));
    if (!nv)
      return false;
    u->v = nv;
    u->cap = nc;
  }
  u->v[u->n++] = x;
  return true;
}

/* fatal raise 形态（账本 §3.2/_lbpr 解剖）：RaiseException → exit →
 * unreachable 紧邻。personality 是 __gxx_personality_v0/seh0，只认
 * C++ ABI 魔数；RaiseException 的自定义 SEH code 不会进任何 Zan
 * landing pad，进程即告终止——因此该形态不构成"可抛"，调用它的
 * 函数对塌缩而言等价 nothrow。非此形态的 RaiseException 站点保守
 * 记 MAYTHROW。 */
static bool shrink_fatal_raise_after(LLVMValueRef raise_call) {
  LLVMValueRef inst = LLVMGetNextInstruction(raise_call);
  if (!inst || LLVMGetInstructionOpcode(inst) != LLVMCall)
    return false;
  LLVMValueRef c = LLVMGetCalledValue(inst);
  if (!c || !LLVMIsAFunction(c) || strcmp(LLVMGetValueName(c), "exit") != 0)
    return false;
  inst = LLVMGetNextInstruction(inst);
  return inst && LLVMGetInstructionOpcode(inst) == LLVMUnreachable;
}
static void shrink_collapse_invoke(LLVMBuilderRef b, LLVMValueRef inv) {
  LLVMValueRef fn = shrink_callee_fn(inv);
  if (!fn)
    return;
  unsigned nparams = LLVMGetNumArgOperands(inv);
  LLVMValueRef *args =
      (LLVMValueRef *)alloca((nparams ? nparams : 1) * sizeof(LLVMValueRef));
  for (unsigned i = 0; i < nparams; i++)
    args[i] = LLVMGetOperand(inv, i);
  LLVMBasicBlockRef norm = LLVMGetNormalDest(inv);
  LLVMBasicBlockRef unw = LLVMGetUnwindDest(inv);

  LLVMPositionBuilderBefore(b, inv);
  /* 站点函数类型：runtime 的 C-ABI int-abi 会给同一符号混用不同函数
   * 类型（如 invoke i64 @calloc vs declare ptr @calloc）——必须用
   * 站点类型 LLVMGetCalledFunctionType，不能用 LLVMGlobalGetValueType
   * 的声明规范类型，否则 RAUW 把 i64 结果静默改成 ptr（下游 icmp/call
   * 全部类型错位）。 */
  LLVMValueRef call =
      LLVMBuildCall2(b, LLVMGetCalledFunctionType(inv), fn, args, nparams, "");
  LLVMSetInstructionCallConv(call, LLVMGetInstructionCallConv(inv));
  for (unsigned idx = 0; idx <= nparams; idx++) {
    unsigned cnt = LLVMGetCallSiteAttributeCount(inv, idx);
    if (!cnt)
      continue;
    LLVMAttributeRef *attrs =
        (LLVMAttributeRef *)alloca(cnt * sizeof(LLVMAttributeRef));
    LLVMGetCallSiteAttributes(inv, idx, attrs);
    for (unsigned a = 0; a < cnt; a++)
      LLVMAddCallSiteAttribute(call, idx, attrs[a]);
  }
  {
    unsigned vcall_md =
        LLVMGetMDKindIDInContext(LLVMGetModuleContext(LLVMGetGlobalParent(fn)),
                                 "zan.vcall", 9);
    LLVMValueRef md = LLVMGetMetadata(inv, vcall_md);
    if (md)
      LLVMSetMetadata(call, vcall_md, md);
  }
  LLVMReplaceAllUsesWith(inv, call);
  LLVMBasicBlockRef blk = LLVMGetInstructionParent(inv);
  /* unwind 目标块的 PHI 仍持有 (值, blk) 入口——RAUW 只修 value 不修
   * CFG 前驱，erase 后该入口成悬空前驱（verifier: PHINode should
   * have one entry for each predecessor）。对齐 LLVM
   * BasicBlock::removePredecessor 语义：C API 无删入口接口，重建
   * PHI 去掉该入口；入口全失（本 invoke 是 unw 唯一前驱）则整块
   * 已不可达，RAUW undef 后删除 PHI。 */
  LLVMValueRef phi = LLVMGetFirstInstruction(unw);
  while (phi && LLVMGetInstructionOpcode(phi) == LLVMPHI) {
    LLVMValueRef next = LLVMGetNextInstruction(phi);
    unsigned n = LLVMCountIncoming(phi);
    unsigned keep = 0, stale_at = n;
    for (unsigned i = 0; i < n; i++) {
      if (LLVMGetIncomingBlock(phi, i) == blk)
        stale_at = i;
      else
        keep++;
    }
    if (stale_at < n) {
      if (keep == 0) {
        /* unw 只剩这一个（已消失的）前驱：块不可达 */
        LLVMReplaceAllUsesWith(phi, LLVMGetUndef(LLVMTypeOf(phi)));
        LLVMInstructionEraseFromParent(phi);
      } else {
        LLVMValueRef *vals =
            (LLVMValueRef *)alloca(keep * sizeof(LLVMValueRef));
        LLVMBasicBlockRef *blks =
            (LLVMBasicBlockRef *)alloca(keep * sizeof(LLVMBasicBlockRef));
        unsigned k = 0;
        for (unsigned i = 0; i < n; i++) {
          if (i == stale_at)
            continue;
          vals[k] = LLVMGetIncomingValue(phi, i);
          blks[k] = LLVMGetIncomingBlock(phi, i);
          k++;
        }
        LLVMPositionBuilderBefore(b, phi);
        LLVMValueRef nphi = LLVMBuildPhi(b, LLVMTypeOf(phi), "");
        LLVMAddIncoming(nphi, vals, blks, keep);
        LLVMReplaceAllUsesWith(phi, nphi);
        LLVMInstructionEraseFromParent(phi);
      }
    }
    phi = next;
  }
  /* 必须用 Erase（真删除）：RemoveFromParent 只摘链不销毁，被摘下的
   * invoke 仍持有 normal/unwind 两个目标块的 use——目标块留下幽灵
   * 前驱（打印器显 <null operand!>，verifier 解引用崩溃）。RAUW 已
   * 先行，此刻 value 无引用，可安全删除。 */
  LLVMInstructionEraseFromParent(inv);
  LLVMPositionBuilderAtEnd(b, blk);
  LLVMBuildBr(b, norm);
}

static bool shrink_is_arc_release_fn(const char *name) {
  if (!name)
    return false;
  return strcmp(name, "zan_rt_release_dyn") == 0 ||
         strcmp(name, "zan_rt_release_dyn_slow") == 0 ||
         strcmp(name, "zan_rt_release") == 0 ||
         strcmp(name, "zan_rt_retain") == 0 ||
         strcmp(name, "zan_rt_str_release") == 0 ||
         strcmp(name, "zan_rt_str_retain") == 0 ||
         strcmp(name, "zan_rt_arr_release") == 0 ||
         strcmp(name, "zan_rt_arr_retain") == 0 ||
         strcmp(name, "__zan_arc_defer_drain") == 0 ||
         strncmp(name, "__zan_release_", 14) == 0 ||
         strncmp(name, "__zan_retain_", 13) == 0;
}

static int zan_shrink_collapse_invokes_impl(LLVMModuleRef mod, bool verbose) {
  unsigned nfn = 0;
  for (LLVMValueRef f = LLVMGetFirstFunction(mod); f;
       f = LLVMGetNextFunction(f))
    nfn++;
  if (nfn == 0)
    return 0;

  shrink_map_t idx; /* Function -> 下标 + 1；0 = 未登记 */
  if (!shrink_map_init(&idx, nfn))
    return 0;

  LLVMValueRef *fns = (LLVMValueRef *)calloc(nfn, sizeof(LLVMValueRef));
  shrink_uvec_t *callers = (shrink_uvec_t *)calloc(nfn, sizeof(shrink_uvec_t));
  bool *may_throw = (bool *)calloc(nfn, sizeof(bool));
  unsigned *queue = (unsigned *)malloc(nfn * sizeof(unsigned));
  if (!fns || !callers || !may_throw || !queue)
    goto fail;
  {
    unsigned fi = 0;
    for (LLVMValueRef f = LLVMGetFirstFunction(mod); f;
         f = LLVMGetNextFunction(f), fi++) {
      fns[fi] = f;
      bool fresh = false;
      int *slot = shrink_map_slot(&idx, f, &fresh);
      *slot = (int)(fi + 1);
      (void)fresh;
      if (LLVMIsDeclaration(f)) {
        const char *n = LLVMGetValueName(f);
        may_throw[fi] = shrink_is_raise_source(n) || !shrink_extern_nothrow(n);
      }
    }
    /* 反向边收集：callee -> caller（模块内定义）+ 直接 may_throw 种子标记。
     * 仅扫描从 entry 沿“正常控制流边”（不含 invoke unwind 边与 catchswitch）
     * 可达的基本块：若正常路径上没有任何指令或被调者可抛，则任何仅靠 unwind 边
     * 进入的清理垫片（含 wasm32 把 resume 降级为 __cxa_throw 的 fn.cleanup）
     * 均数学不可达，绝不能反过来把本函数毒化为 may_throw。 */
    LLVMBasicBlockRef *bb_q = NULL;
    LLVMBasicBlockRef *bb_vis = NULL;
    unsigned bb_q_cap = 0;
    unsigned bb_vis_cap = 0;
    for (unsigned i = 0; i < nfn; i++) {
      LLVMValueRef f = fns[i];
      if (LLVMIsDeclaration(f))
        continue;
      /* 编译器生成的 ARC 释放器/延迟排空函数只释放字段与 free，绝不调用用户代码或抛异常；
       * 其内部对描述符 dtor/闭包 dtor 的间接调用不构成 may_throw 种子。 */
      if (shrink_is_arc_release_fn(LLVMGetValueName(f)))
        continue;
      LLVMBasicBlockRef entry_bb = LLVMGetEntryBasicBlock(f);
      if (!entry_bb)
        continue;
      unsigned nbb = LLVMCountBasicBlocks(f);
      if (nbb > bb_q_cap) {
        unsigned nc = bb_q_cap ? bb_q_cap : 64;
        while (nc < nbb)
          nc <<= 1;
        LLVMBasicBlockRef *nq =
            (LLVMBasicBlockRef *)realloc(bb_q, nc * sizeof(LLVMBasicBlockRef));
        if (!nq) {
          free(bb_q);
          free(bb_vis);
          goto oom;
        }
        bb_q = nq;
        bb_q_cap = nc;
      }
      unsigned need_vis = 64;
      while (need_vis < nbb * 2u)
        need_vis <<= 1;
      if (need_vis > bb_vis_cap) {
        LLVMBasicBlockRef *nv = (LLVMBasicBlockRef *)realloc(
            bb_vis, need_vis * sizeof(LLVMBasicBlockRef));
        if (!nv) {
          free(bb_q);
          free(bb_vis);
          goto oom;
        }
        bb_vis = nv;
        bb_vis_cap = need_vis;
      }
      memset(bb_vis, 0, need_vis * sizeof(LLVMBasicBlockRef));
      unsigned vmask = need_vis - 1;
      unsigned bqh = 0, bqt = 0;
      bb_vis[shrink_hash_ptr(entry_bb) & vmask] = entry_bb;
      bb_q[bqt++] = entry_bb;
      while (bqh < bqt) {
        LLVMBasicBlockRef bb = bb_q[bqh++];
        for (LLVMValueRef inst = LLVMGetFirstInstruction(bb); inst;
             inst = LLVMGetNextInstruction(inst)) {
          unsigned op = LLVMGetInstructionOpcode(inst);
          if (op != LLVMCall && op != LLVMInvoke)
            continue;
          LLVMValueRef c = LLVMGetCalledValue(inst);
          const char *cn = c ? LLVMGetValueName(c) : NULL;
          if (cn && strcmp(cn, "RaiseException") == 0 &&
              shrink_fatal_raise_after(inst))
            continue; /* fatal 形态：不构成可抛 */
          c = shrink_callee_fn(inst);
          if (!c) {
            /* Unknown indirect targets may unwind. Skipping the
             * edge without this mark incorrectly proves wrappers
             * (reflection/delegates/vtables) nothrow. The one
             * exception is inline asm (mrs/TLS read) or a site the
             * emitter itself stamped nounwind (ARC descriptor dtor). */
            LLVMValueRef cv = LLVMGetCalledValue(inst);
            bool asm_site = cv && LLVMIsAInlineAsm(cv);
            if (!asm_site &&
                !LLVMGetCallSiteEnumAttribute(inst, LLVMAttributeFunctionIndex,
                                              shrink_nounwind_kind()))
              may_throw[i] = true;
            continue;
          }
          const char *callee_name = LLVMGetValueName(c);
          bool fresh = false;
          int ci1 = *shrink_map_slot(&idx, c, &fresh);
          if (ci1 == 0) {
            if (!shrink_extern_nothrow(callee_name) ||
                shrink_is_raise_source(callee_name))
              may_throw[i] = true;
            continue;
          }
          unsigned ci = (unsigned)ci1 - 1;
          if (shrink_is_raise_source(callee_name)) {
            may_throw[i] = true;
            continue;
          }
          if (ci != i && !shrink_uvec_push(&callers[ci], i)) {
            free(bb_q);
            free(bb_vis);
            goto oom;
          }
        }
        LLVMValueRef term = LLVMGetBasicBlockTerminator(bb);
        if (!term)
          continue;
        LLVMOpcode top = LLVMGetInstructionOpcode(term);
        if (top == LLVMInvoke) {
          LLVMBasicBlockRef nd = LLVMGetNormalDest(term);
          if (nd) {
            unsigned slot = shrink_hash_ptr(nd) & vmask;
            while (bb_vis[slot] && bb_vis[slot] != nd)
              slot = (slot + 1) & vmask;
            if (!bb_vis[slot]) {
              bb_vis[slot] = nd;
              bb_q[bqt++] = nd;
            }
          }
        } else if (top != LLVMCatchSwitch && top != LLVMCleanupRet &&
                   top != LLVMResume) {
          unsigned nsucc = LLVMGetNumSuccessors(term);
          for (unsigned s = 0; s < nsucc; s++) {
            LLVMBasicBlockRef succ = LLVMGetSuccessor(term, s);
            if (!succ)
              continue;
            unsigned slot = shrink_hash_ptr(succ) & vmask;
            while (bb_vis[slot] && bb_vis[slot] != succ)
              slot = (slot + 1) & vmask;
            if (!bb_vis[slot]) {
              bb_vis[slot] = succ;
              bb_q[bqt++] = succ;
            }
          }
        }
      }
    }
    free(bb_q);
    free(bb_vis);
    /* O(V+E) 乐观反向可达性：仅从 may_throw 种子沿 callers[] 反向传播。
     * 任何无法抵达 raise 源 / 间接调用 / 可抛外部声明的函数（包括纯递归
     * 与互递归 SCC）均精确证为 nothrow。 */
    unsigned qhead = 0, qtail = 0;
    for (unsigned i = 0; i < nfn; i++) {
      if (may_throw[i])
        queue[qtail++] = i;
    }
    while (qhead < qtail) {
      unsigned u = queue[qhead++];
      for (unsigned k = 0; k < callers[u].n; k++) {
        unsigned caller = callers[u].v[k];
        if (!may_throw[caller]) {
          may_throw[caller] = true;
          queue[qtail++] = caller;
        }
      }
    }

    /* 将证明结果落地为 LLVM nounwind 属性：让后续 default<O2/O3> 的内联器、
     * DSE、LICM、SimplifyCFG 和 SEH 代码生成不再把安全辅助函数重写成 invoke。 */
    LLVMContextRef ctx = LLVMGetModuleContext(mod);
    unsigned nounwind_kind = LLVMGetEnumAttributeKindForName("nounwind", 8);
    LLVMAttributeRef nounwind_attr =
        nounwind_kind ? LLVMCreateEnumAttribute(ctx, nounwind_kind, 0) : NULL;
    if (nounwind_attr) {
      for (unsigned i = 0; i < nfn; i++) {
        if (may_throw[i])
          continue;
        LLVMValueRef f = fns[i];
        if (LLVMIsDeclaration(f) &&
            !shrink_decl_safe_nounwind(LLVMGetValueName(f)))
          continue;
        if (!LLVMGetEnumAttributeAtIndex(
                f, (LLVMAttributeIndex)LLVMAttributeFunctionIndex,
                nounwind_kind)) {
          LLVMAddAttributeAtIndex(
              f, (LLVMAttributeIndex)LLVMAttributeFunctionIndex, nounwind_attr);
        }
      }
    }

    /* 塌缩：被调者 nothrow 且可解析为 Function 的 invoke → call+br。
     * 先取后继再迭代（擦除只动 invoke 自己，插入的 call/br 不含
     * invoke，按 next 指针继续安全）。 */
    int collapsed = 0, total_inv = 0, nthr = 0;
    LLVMBuilderRef b = LLVMCreateBuilderInContext(ctx);
    for (unsigned i = 0; i < nfn; i++) {
      LLVMValueRef f = fns[i];
      if (LLVMIsDeclaration(f))
        continue;
      for (LLVMBasicBlockRef bb = LLVMGetFirstBasicBlock(f); bb;
           bb = LLVMGetNextBasicBlock(bb)) {
        LLVMValueRef inst = LLVMGetFirstInstruction(bb);
        while (inst) {
          LLVMValueRef next = LLVMGetNextInstruction(inst);
          if (LLVMGetInstructionOpcode(inst) == LLVMInvoke) {
            total_inv++;
            LLVMValueRef c = shrink_callee_fn(inst);
            bool c_nothrow = false;
            if (c) {
              bool fresh = false;
              int ci1 = *shrink_map_slot(&idx, c, &fresh);
              if (ci1 > 0)
                c_nothrow = !may_throw[(unsigned)ci1 - 1];
            }
            if (c_nothrow) {
              /* invoke 无 tail 语义（musttail 仅 CallInst），
               * 无需检查——C API LLVMIsTailCall 会按 CallInst
               * 强转 InvokeInst，不可用。 */
              shrink_collapse_invoke(b, inst);
              collapsed++;
            }
          }
          inst = next;
        }
      }
    }
    for (unsigned i = 0; i < nfn; i++) {
      if (!may_throw[i])
        nthr++;
    }
    LLVMDisposeBuilder(b);
    if (zan_verify_ir_strict())
      zan_opt_verify_module(mod, "after shrink collapse");
    if (verbose) {
      zan_bcache_logf(
          "shrink: nounwind: %d/%d invokes collapsed (%d/%u fns nothrow)\n",
          collapsed, total_inv, nthr, nfn);
    }
    for (unsigned i = 0; i < nfn; i++)
      free(callers[i].v);
    free(fns);
    free(callers);
    free(may_throw);
    free(queue);
    shrink_map_free(&idx);
    return collapsed;
  }
oom:
fail:
  if (callers) {
    for (unsigned i = 0; i < nfn; i++)
      free(callers[i].v);
  }
  free(fns);
  free(callers);
  free(may_throw);
  free(queue);
  shrink_map_free(&idx);
  return 0;
}

int zan_shrink_collapse_invokes(LLVMModuleRef mod) {
  (void)zan_shrink_collapse_invokes_impl(mod, true);
  return 0;
}

/* 优化后清理已无任何 EH 指令的残留 personality，并删除未被引用的 EH 外部声明，
 * 避免纯 nothrow 模块（尤其 wasm32 纯 Zan 运行时对象）携带空壳 __gxx_wasm_personality_v0
 * / __cpp_exception / __cxa_throw 引用。 */
static void zan_opt_prune_dead_eh_personality(LLVMModuleRef mod) {
  if (!mod)
    return;
  for (LLVMValueRef f = LLVMGetFirstFunction(mod); f;
       f = LLVMGetNextFunction(f)) {
    if (LLVMIsDeclaration(f) || !LLVMHasPersonalityFn(f))
      continue;
    bool has_eh = false;
    for (LLVMBasicBlockRef bb = LLVMGetFirstBasicBlock(f); bb && !has_eh;
         bb = LLVMGetNextBasicBlock(bb)) {
      for (LLVMValueRef inst = LLVMGetFirstInstruction(bb); inst;
           inst = LLVMGetNextInstruction(inst)) {
        LLVMOpcode op = LLVMGetInstructionOpcode(inst);
        if (op == LLVMInvoke || op == LLVMLandingPad ||
            op == LLVMCatchSwitch || op == LLVMCatchPad ||
            op == LLVMCleanupPad || op == LLVMResume) {
          has_eh = true;
          break;
        }
      }
    }
    if (!has_eh)
      LLVMSetPersonalityFn(f, NULL);
  }
  static const char *const dead_eh_decls[] = {
      "__gxx_wasm_personality_v0",
      "__gxx_personality_v0",
      "__gxx_personality_seh0",
      "__cxa_throw",
      "__cxa_rethrow",
      "__cxa_allocate_exception",
      "__cxa_begin_catch",
      "__cxa_end_catch",
  };
  for (unsigned i = 0;
       i < sizeof(dead_eh_decls) / sizeof(dead_eh_decls[0]); i++) {
    LLVMValueRef fn = LLVMGetNamedFunction(mod, dead_eh_decls[i]);
    if (fn && LLVMIsDeclaration(fn) && LLVMGetFirstUse(fn) == NULL)
      LLVMDeleteFunction(fn);
  }
}

static void insert_entry_alloca(LLVMBuilderRef b, LLVMValueRef fn) {
  LLVMBasicBlockRef entry = LLVMGetEntryBasicBlock(fn);
  LLVMValueRef first = LLVMGetFirstInstruction(entry);
  while (first && LLVMIsAAllocaInst(first)) {
    first = LLVMGetNextInstruction(first);
  }
  if (first) {
    LLVMPositionBuilderBefore(b, first);
  } else {
    LLVMPositionBuilderAtEnd(b, entry);
  }
}

static void eh_tmp_erase_dead_chain(LLVMValueRef v, int depth) {
  if (!v || depth > 8 || !LLVMIsAInstruction(v) || LLVMGetFirstUse(v) != NULL)
    return;
  LLVMOpcode op = LLVMGetInstructionOpcode(v);
  if (op != LLVMBitCast && op != LLVMAddrSpaceCast && op != LLVMIntToPtr &&
      op != LLVMPtrToInt && op != LLVMOr && op != LLVMAnd && op != LLVMICmp &&
      op != LLVMSelect && op != LLVMTrunc && op != LLVMZExt &&
      op != LLVMSExt && op != LLVMGetElementPtr)
    return;
  unsigned nops = (unsigned)LLVMGetNumOperands(v);
  LLVMValueRef ops[4];
  unsigned keep = nops < 4 ? nops : 4;
  for (unsigned i = 0; i < keep; i++)
    ops[i] = LLVMGetOperand(v, i);
  LLVMInstructionEraseFromParent(v);
  for (unsigned i = 0; i < keep; i++)
    eh_tmp_erase_dead_chain(ops[i], depth + 1);
}

static bool eh_tmp_call_is_nothrow(LLVMValueRef call, unsigned nounwind_kind) {
  if (!call || LLVMGetInstructionOpcode(call) != LLVMCall)
    return false;
  if (nounwind_kind &&
      LLVMGetCallSiteEnumAttribute(
          call, (LLVMAttributeIndex)LLVMAttributeFunctionIndex, nounwind_kind))
    return true;
  LLVMValueRef callee = LLVMGetCalledValue(call);
  if (!callee || !LLVMIsAFunction(callee))
    return false;
  const char *cn = LLVMGetValueName(callee);
  if (!cn || !cn[0])
    return false;
  if (strncmp(cn, "llvm.", 5) == 0)
    return true;
  if (strcmp(cn, "__zan_eh_tmp_unwind") == 0 ||
      strcmp(cn, "__zan_eh_tmp_drop") == 0 ||
      strcmp(cn, "__zan_guard_raise") == 0 ||
      strcmp(cn, "__zan_throw_guard") == 0 ||
      strcmp(cn, "__cxa_throw") == 0 ||
      strncmp(cn, "__zan_throw", 11) == 0)
    return false;
  if (nounwind_kind &&
      LLVMGetEnumAttributeAtIndex(
          callee, (LLVMAttributeIndex)LLVMAttributeFunctionIndex,
          nounwind_kind))
    return true;
  if (shrink_is_arc_release_fn(cn) || shrink_decl_safe_nounwind(cn))
    return true;
  return false;
}

static bool eh_tmp_callee_never_pushes(LLVMValueRef inst,
                                       unsigned nounwind_kind) {
  LLVMOpcode op = LLVMGetInstructionOpcode(inst);
  if (op == LLVMCall && eh_tmp_call_is_nothrow(inst, nounwind_kind))
    return true;
  LLVMValueRef callee = LLVMGetCalledValue(inst);
  if (!callee || !LLVMIsAFunction(callee))
    return false;
  const char *cn = LLVMGetValueName(callee);
  if (!cn)
    return false;
  return strcmp(cn, "__zan_guard_raise") == 0 ||
         strcmp(cn, "__zan_throw_guard") == 0 ||
         strcmp(cn, "__cxa_throw") == 0 ||
         strcmp(cn, "__zan_eh_tmp_unwind") == 0;
}

static bool is_eh_tmp_push_name(const char *cn) {
  return cn && (strcmp(cn, "__zan_eh_tmp_push") == 0 ||
                strcmp(cn, "__zan_eh_tmp_push_obj") == 0);
}

/* 消除不可能抛异常区间内的成对 __zan_eh_tmp_push / __zan_eh_tmp_pop，以及
 * 无临时栈活动且仅触发守卫异常的函数中冗余的 __zan_eh_tmp_unwind。
 * 必须在 shrink（标注 nounwind）之后、escape 分析之前运行，释放 new T(...) 栈提升。 */
static int zan_opt_eh_tmp_mod(LLVMModuleRef mod) {
  if (!mod)
    return 0;
  unsigned nounwind_kind = LLVMGetEnumAttributeKindForName("nounwind", 8);
  int removed = 0;
  for (LLVMValueRef fn = LLVMGetFirstFunction(mod); fn;
       fn = LLVMGetNextFunction(fn)) {
    if (LLVMIsDeclaration(fn))
      continue;
    /* Pass A: 块内无抛出间隔的 push/pop 配对消除 */
    for (LLVMBasicBlockRef bb = LLVMGetFirstBasicBlock(fn); bb;
         bb = LLVMGetNextBasicBlock(bb)) {
      LLVMValueRef stack[64];
      int sp = 0;
      for (LLVMValueRef inst = LLVMGetFirstInstruction(bb); inst;) {
        LLVMValueRef next = LLVMGetNextInstruction(inst);
        LLVMOpcode op = LLVMGetInstructionOpcode(inst);
        if (op == LLVMCall) {
          LLVMValueRef callee = LLVMGetCalledValue(inst);
          const char *cn =
              (callee && LLVMIsAFunction(callee)) ? LLVMGetValueName(callee) : NULL;
          if (is_eh_tmp_push_name(cn)) {
            if (sp < 64)
              stack[sp++] = inst;
            else
              sp = 0;
          } else if (cn && strcmp(cn, "__zan_eh_tmp_pop") == 0) {
            if (sp > 0) {
              LLVMValueRef push_i = stack[--sp];
              LLVMValueRef arg0 = LLVMGetNumArgOperands(push_i) >= 1
                                      ? LLVMGetOperand(push_i, 0)
                                      : NULL;
              LLVMInstructionEraseFromParent(inst);
              LLVMInstructionEraseFromParent(push_i);
              if (arg0)
                eh_tmp_erase_dead_chain(arg0, 0);
              removed++;
            }
          } else if (!eh_tmp_call_is_nothrow(inst, nounwind_kind)) {
            sp = 0;
          }
        } else if (op == LLVMInvoke) {
          sp = 0;
        }
        inst = next;
      }
    }

    /* Pass B: 若函数体已无任何 push/pop/drop 且所有可能抛出的调用都绝不压栈
     * （仅 __zan_guard_raise/__cxa_throw），则 landingpad 里的 __zan_eh_tmp_unwind
     * 必为空操作，连带释放死 fn.tmp.top0 与 __zan_eh_state_fast。 */
    bool has_tmp_activity = false;
    bool has_other_throw = false;
    int unwind_calls = 0;
    for (LLVMBasicBlockRef bb = LLVMGetFirstBasicBlock(fn);
         bb && !has_tmp_activity && !has_other_throw;
         bb = LLVMGetNextBasicBlock(bb)) {
      for (LLVMValueRef inst = LLVMGetFirstInstruction(bb); inst;
           inst = LLVMGetNextInstruction(inst)) {
        LLVMOpcode op = LLVMGetInstructionOpcode(inst);
        if (op != LLVMCall && op != LLVMInvoke)
          continue;
        LLVMValueRef callee = LLVMGetCalledValue(inst);
        const char *cn =
            (callee && LLVMIsAFunction(callee)) ? LLVMGetValueName(callee) : NULL;
        if (is_eh_tmp_push_name(cn) ||
            (cn && (strcmp(cn, "__zan_eh_tmp_pop") == 0 ||
                    strcmp(cn, "__zan_eh_tmp_drop") == 0))) {
          has_tmp_activity = true;
          break;
        }
        if (cn && strcmp(cn, "__zan_eh_tmp_unwind") == 0) {
          if (op == LLVMCall)
            unwind_calls++;
          else
            has_other_throw = true;
          continue;
        }
        if (!eh_tmp_callee_never_pushes(inst, nounwind_kind)) {
          has_other_throw = true;
          break;
        }
      }
    }
    if (!has_tmp_activity && !has_other_throw && unwind_calls > 0) {
      for (LLVMBasicBlockRef bb = LLVMGetFirstBasicBlock(fn); bb;
           bb = LLVMGetNextBasicBlock(bb)) {
        for (LLVMValueRef inst = LLVMGetFirstInstruction(bb); inst;) {
          LLVMValueRef next = LLVMGetNextInstruction(inst);
          if (LLVMGetInstructionOpcode(inst) == LLVMCall) {
            LLVMValueRef callee = LLVMGetCalledValue(inst);
            const char *cn = (callee && LLVMIsAFunction(callee))
                                 ? LLVMGetValueName(callee)
                                 : NULL;
            if (cn && strcmp(cn, "__zan_eh_tmp_unwind") == 0) {
              LLVMValueRef arg0 = LLVMGetNumArgOperands(inst) >= 1
                                      ? LLVMGetOperand(inst, 0)
                                      : NULL;
              LLVMInstructionEraseFromParent(inst);
              if (arg0)
                eh_tmp_erase_dead_chain(arg0, 0);
              removed++;
            }
          }
          inst = next;
        }
      }
    }
  }
  return removed;
}

static LLVMValueRef dtor_strip_ptr_base(LLVMValueRef ptr) {
  for (int d = 0; ptr && d < 8; d++) {
    if (LLVMIsAInstruction(ptr)) {
      LLVMOpcode pop = LLVMGetInstructionOpcode(ptr);
      if (pop == LLVMBitCast || pop == LLVMAddrSpaceCast ||
          pop == LLVMGetElementPtr) {
        ptr = LLVMGetOperand(ptr, 0);
        continue;
      }
    }
    break;
  }
  return ptr;
}

static bool dtor_fn_is_self_only_rec(LLVMValueRef fn, int depth) {
  if (!fn || !LLVMIsAFunction(fn) || LLVMIsDeclaration(fn) || depth > 4)
    return false;
  const char *fn_name = LLVMGetValueName(fn);
  if (fn_name && strncmp(fn_name, "__zan_release_coll_", 19) == 0)
    return false;
  LLVMValueRef self_param = LLVMCountParams(fn) >= 1 ? LLVMGetParam(fn, 0) : NULL;
  for (LLVMBasicBlockRef bb = LLVMGetFirstBasicBlock(fn); bb;
       bb = LLVMGetNextBasicBlock(bb)) {
    for (LLVMValueRef inst = LLVMGetFirstInstruction(bb); inst;
         inst = LLVMGetNextInstruction(inst)) {
      LLVMOpcode op = LLVMGetInstructionOpcode(inst);
      if (op == LLVMInvoke)
        return false;
      if (op == LLVMStore) {
        LLVMValueRef dst = dtor_strip_ptr_base(LLVMGetOperand(inst, 1));
        if (!self_param || dst != self_param)
          return false;
      }
      if (op == LLVMAtomicRMW || op == LLVMAtomicCmpXchg) {
        LLVMValueRef ptr = dtor_strip_ptr_base(LLVMGetOperand(inst, 0));
        if (!self_param || ptr != self_param)
          return false;
      }
      if (op == LLVMCall) {
        LLVMValueRef callee = LLVMGetCalledValue(inst);
        if (!callee || !LLVMIsAFunction(callee))
          return false;
        const char *cn = LLVMGetValueName(callee);
        if (!cn)
          return false;
        if ((strcmp(cn, "free") == 0 &&
             LLVMGetNumArgOperands(inst) >= 1 && self_param &&
             dtor_strip_ptr_base(LLVMGetOperand(inst, 0)) == self_param) ||
            strcmp(cn, "__zan_arc_free") == 0 ||
            strcmp(cn, "__zan_arc_free_obj") == 0 ||
            strcmp(cn, "__zan_arc_free_obj16") == 0 ||
            strcmp(cn, "zan_rt_weak_nil_all") == 0 ||
            strcmp(cn, "zan_rt_weak_destroy_begin") == 0 ||
            strcmp(cn, "zan_rt_live_unregister") == 0 ||
            strncmp(cn, "llvm.", 5) == 0 ||
            (strcmp(cn, "zan_rt_release") == 0 &&
             LLVMGetNumArgOperands(inst) >= 1 &&
             self_param &&
             strip_pointer_casts(LLVMGetOperand(inst, 0)) == self_param))
          continue;
        /* MergeFunctions (-Os / --publish) 可把等价析构函数折叠为尾调用跳板 */
        if (strncmp(cn, "__zan_release_", 14) == 0 && callee != fn &&
            LLVMGetNumArgOperands(inst) == 1 && self_param &&
            strip_pointer_casts(LLVMGetOperand(inst, 0)) == self_param &&
            dtor_fn_is_self_only_rec(callee, depth + 1))
          continue;
        return false;
      }
    }
  }
  return true;
}

static bool dtor_fn_is_self_only(LLVMValueRef fn) {
  return dtor_fn_is_self_only_rec(fn, 0);
}

static bool desc_global_dtor_is_self_only(LLVMValueRef g) {
  if (!g || LLVMIsNull(g))
    return true;
  if (LLVMIsAGlobalVariable(g) && LLVMIsGlobalConstant(g)) {
    LLVMValueRef init = LLVMGetInitializer(g);
    if (init && LLVMGetTypeKind(LLVMTypeOf(init)) == LLVMStructTypeKind &&
        LLVMGetNumOperands(init) >= 1) {
      LLVMValueRef dtor = strip_pointer_casts(LLVMGetOperand(init, 0));
      if (!dtor || LLVMIsNull(dtor))
        return true;
      if (LLVMIsAFunction(dtor))
        return dtor_fn_is_self_only(dtor);
    }
  }
  return false;
}

static bool desc_dtor_is_self_only(LLVMModuleRef mod, LLVMValueRef site_val) {
  if (!site_val)
    return false;
  if (LLVMIsAConstantInt(site_val)) {
    uint64_t site_idx =
        LLVMConstIntGetZExtValue(site_val) & (uint64_t)ZAN_OBJ_TW_SITE_MASK;
    if (site_idx == 0)
      return true;
    LLVMValueRef tbl = mod ? LLVMGetNamedGlobal(mod, "__zan_desc_tbl") : NULL;
    if (tbl && LLVMIsGlobalConstant(tbl)) {
      LLVMValueRef tinit = LLVMGetInitializer(tbl);
      if (!tinit || LLVMIsNull(tinit))
        return true;
      if (LLVMGetTypeKind(LLVMTypeOf(tinit)) == LLVMArrayTypeKind &&
          site_idx < (uint64_t)LLVMGetNumOperands(tinit)) {
        LLVMValueRef elem =
            strip_pointer_casts(LLVMGetOperand(tinit, (unsigned)site_idx));
        return desc_global_dtor_is_self_only(elem);
      }
    }
    return false;
  }
  if (LLVMIsAConstantExpr(site_val) &&
      LLVMGetConstOpcode(site_val) == LLVMPtrToInt) {
    LLVMValueRef g = strip_pointer_casts(LLVMGetOperand(site_val, 0));
    return desc_global_dtor_is_self_only(g);
  }
  return false;
}

static bool phi_other_incomings_are_const(LLVMValueRef phi,
                                          LLVMValueRef base_val) {
  if (!phi || LLVMGetInstructionOpcode(phi) != LLVMPHI)
    return false;
  unsigned n = LLVMCountIncoming(phi);
  if (n == 0)
    return false;
  for (unsigned i = 0; i < n; i++) {
    LLVMValueRef inc = strip_pointer_casts(LLVMGetIncomingValue(phi, i));
    if (inc != base_val && !LLVMIsConstant(inc))
      return false;
  }
  return true;
}

/* 保守估计无符号 i64 表达式的静态上界（无法证明则返回 UINT64_MAX）。
 * 用于将插值/拼接等“表达式动态但长度有界”的非逃逸字符串直接提升到栈上。 */
static uint64_t val_max_u64(LLVMValueRef v, int depth) {
  if (!v || depth > 10)
    return UINT64_MAX;
  if (LLVMIsAConstantInt(v))
    return LLVMConstIntGetZExtValue(v);
  if (!LLVMIsAInstruction(v))
    return UINT64_MAX;
  LLVMOpcode op = LLVMGetInstructionOpcode(v);
  if (op == LLVMAdd) {
    uint64_t a = val_max_u64(LLVMGetOperand(v, 0), depth + 1);
    uint64_t b = val_max_u64(LLVMGetOperand(v, 1), depth + 1);
    if (a == UINT64_MAX || b == UINT64_MAX || a > UINT64_MAX - b)
      return UINT64_MAX;
    return a + b;
  }
  if (op == LLVMAnd) {
    LLVMValueRef rhs = LLVMGetOperand(v, 1);
    if (LLVMIsAConstantInt(rhs)) {
      uint64_t mask = LLVMConstIntGetZExtValue(rhs);
      uint64_t a = val_max_u64(LLVMGetOperand(v, 0), depth + 1);
      return a < mask ? a : mask;
    }
    return UINT64_MAX;
  }
  if (op == LLVMSelect) {
    uint64_t a = val_max_u64(LLVMGetOperand(v, 1), depth + 1);
    uint64_t b = val_max_u64(LLVMGetOperand(v, 2), depth + 1);
    return a > b ? a : b;
  }
  if (op == LLVMZExt) {
    LLVMValueRef src = LLVMGetOperand(v, 0);
    uint64_t a = val_max_u64(src, depth + 1);
    if (a != UINT64_MAX)
      return a;
    LLVMTypeRef st = LLVMTypeOf(src);
    if (LLVMGetTypeKind(st) == LLVMIntegerTypeKind) {
      unsigned w = LLVMGetIntTypeWidth(st);
      if (w > 0 && w < 64)
        return (UINT64_C(1) << w) - 1;
    }
    return UINT64_MAX;
  }
  if (op == LLVMCall) {
    LLVMValueRef callee = LLVMGetCalledValue(v);
    const char *cn =
        (callee && LLVMIsAFunction(callee)) ? LLVMGetValueName(callee) : NULL;
    if (!cn)
      return UINT64_MAX;
    if (strcmp(cn, "__zan_itoa64") == 0 || strcmp(cn, "__zan_u64toa") == 0)
      return 21;
    if (strcmp(cn, "__zan_char_to_stack") == 0)
      return 4;
    if (strcmp(cn, "llvm.umax.i64") == 0 && LLVMGetNumArgOperands(v) == 2) {
      uint64_t a = val_max_u64(LLVMGetOperand(v, 0), depth + 1);
      uint64_t b = val_max_u64(LLVMGetOperand(v, 1), depth + 1);
      return a > b ? a : b;
    }
    if (strcmp(cn, "llvm.umin.i64") == 0 && LLVMGetNumArgOperands(v) == 2) {
      uint64_t a = val_max_u64(LLVMGetOperand(v, 0), depth + 1);
      uint64_t b = val_max_u64(LLVMGetOperand(v, 1), depth + 1);
      return a < b ? a : b;
    }
  }
  return UINT64_MAX;
}

static void erase_stack_obj_arc_calls(LLVMValueRef val, bool is_str,
                                      int depth) {
  if (!val || depth > 8)
    return;
  LLVMValueRef base_val = strip_pointer_casts(val);
  LLVMUseRef u = LLVMGetFirstUse(val);
  while (u) {
    LLVMValueRef user = LLVMGetUser(u);
    LLVMUseRef next_u = LLVMGetNextUse(u);
    if (user && LLVMIsAInstruction(user)) {
      LLVMOpcode op = LLVMGetInstructionOpcode(user);
      if (op == LLVMBitCast || op == LLVMAddrSpaceCast ||
          (is_str && op == LLVMPHI &&
           phi_other_incomings_are_const(user, base_val))) {
        erase_stack_obj_arc_calls(user, is_str, depth + 1);
        next_u = LLVMGetNextUse(u);
      } else if (op == LLVMStore) {
        LLVMValueRef store_val = strip_pointer_casts(LLVMGetOperand(user, 0));
        LLVMValueRef store_dst = strip_pointer_casts(LLVMGetOperand(user, 1));
        if (store_dst != base_val && store_val == base_val &&
            LLVMIsAAllocaInst(store_dst)) {
          LLVMUseRef au = LLVMGetFirstUse(store_dst);
          while (au) {
            LLVMValueRef auser = LLVMGetUser(au);
            LLVMUseRef next_au = LLVMGetNextUse(au);
            if (auser && auser != user && LLVMIsAInstruction(auser) &&
                LLVMGetInstructionOpcode(auser) == LLVMLoad) {
              erase_stack_obj_arc_calls(auser, is_str, depth + 1);
            }
            au = next_au;
          }
          next_u = LLVMGetNextUse(u);
        }
      } else if (op == LLVMCall) {
        LLVMValueRef callee = LLVMGetCalledValue(user);
        const char *cn =
            (callee && LLVMIsAFunction(callee)) ? LLVMGetValueName(callee) : NULL;
        bool match = false;
        if (cn) {
          if (strcmp(cn, "zan_rt_retain") == 0 ||
              strcmp(cn, "zan_retain") == 0 ||
              strcmp(cn, "zan_rt_release") == 0 ||
              strcmp(cn, "zan_rt_release_dyn") == 0 ||
              strcmp(cn, "zan_release") == 0 ||
              strcmp(cn, "__zan_retain_obj") == 0 ||
              strcmp(cn, "__zan_release_obj") == 0) {
            match = true;
          } else if (is_str && (strcmp(cn, "zan_rt_str_retain") == 0 ||
                                strcmp(cn, "zan_rt_str_release") == 0)) {
            match = true;
          } else if (!is_str && strncmp(cn, "__zan_release_", 14) == 0 &&
                     dtor_fn_is_self_only(callee)) {
            match = true;
          }
        }
        if (match && LLVMGetFirstUse(user) == NULL) {
          LLVMInstructionEraseFromParent(user);
          u = LLVMGetFirstUse(val);
          continue;
        }
      }
    }
    u = next_u;
  }
}

static LLVMValueRef desc_layout_release_table(LLVMModuleRef mod,
                                              LLVMValueRef site_val) {
  if (!mod || !site_val)
    return NULL;
  LLVMValueRef desc_g = NULL;
  if (LLVMIsAConstantInt(site_val)) {
    uint64_t site_idx =
        LLVMConstIntGetZExtValue(site_val) & (uint64_t)ZAN_OBJ_TW_SITE_MASK;
    if (site_idx == 0)
      return NULL;
    LLVMValueRef tbl = LLVMGetNamedGlobal(mod, "__zan_desc_tbl");
    if (!tbl || !LLVMIsGlobalConstant(tbl))
      return NULL;
    LLVMValueRef tinit = LLVMGetInitializer(tbl);
    if (!tinit || LLVMIsNull(tinit) ||
        LLVMGetTypeKind(LLVMTypeOf(tinit)) != LLVMArrayTypeKind ||
        site_idx >= (uint64_t)LLVMGetArrayLength(LLVMTypeOf(tinit)))
      return NULL;
    desc_g = strip_pointer_casts(
        LLVMGetAggregateElement(tinit, (unsigned)site_idx));
  } else if (LLVMIsAConstantExpr(site_val) &&
             LLVMGetConstOpcode(site_val) == LLVMPtrToInt) {
    desc_g = strip_pointer_casts(LLVMGetOperand(site_val, 0));
  }
  if (!desc_g || !LLVMIsAGlobalVariable(desc_g) || !LLVMIsGlobalConstant(desc_g))
    return NULL;
  LLVMValueRef dinit = LLVMGetInitializer(desc_g);
  if (!dinit || LLVMGetTypeKind(LLVMTypeOf(dinit)) != LLVMStructTypeKind ||
      LLVMGetNumOperands(dinit) < 1)
    return NULL;
  LLVMValueRef dtor = strip_pointer_casts(LLVMGetOperand(dinit, 0));
  if (!dtor || !LLVMIsAFunction(dtor) || LLVMIsDeclaration(dtor) ||
      LLVMCountParams(dtor) != 1 || LLVMCountBasicBlocks(dtor) != 1)
    return NULL;
  LLVMBasicBlockRef bb = LLVMGetEntryBasicBlock(dtor);
  LLVMValueRef call_inst = NULL;
  for (LLVMValueRef it = LLVMGetFirstInstruction(bb); it;
       it = LLVMGetNextInstruction(it)) {
    LLVMOpcode op = LLVMGetInstructionOpcode(it);
    if (op == LLVMRet) {
      if (LLVMGetNumOperands(it) != 0)
        return NULL;
      break;
    }
    if (op == LLVMCall && !call_inst) {
      LLVMValueRef cal = LLVMGetCalledValue(it);
      const char *cn =
          (cal && LLVMIsAFunction(cal)) ? LLVMGetValueName(cal) : NULL;
      if (cn && strcmp(cn, "__zan_layout_release") == 0 &&
          LLVMGetNumArgOperands(it) == 2 &&
          strip_pointer_casts(LLVMGetOperand(it, 0)) == LLVMGetParam(dtor, 0)) {
        call_inst = it;
        continue;
      }
    }
    return NULL;
  }
  if (!call_inst)
    return NULL;
  LLVMValueRef rl_tbl = strip_pointer_casts(LLVMGetOperand(call_inst, 1));
  if (rl_tbl && LLVMIsAConstantExpr(rl_tbl) &&
      LLVMGetConstOpcode(rl_tbl) == LLVMGetElementPtr)
    rl_tbl = strip_pointer_casts(LLVMGetOperand(rl_tbl, 0));
  if (!rl_tbl || !LLVMIsAGlobalVariable(rl_tbl) || !LLVMIsGlobalConstant(rl_tbl))
    return NULL;
  LLVMValueRef rl_init = LLVMGetInitializer(rl_tbl);
  if (!rl_init || LLVMGetTypeKind(LLVMTypeOf(rl_init)) != LLVMArrayTypeKind ||
      LLVMGetArrayLength(LLVMTypeOf(rl_init)) < 2)
    return NULL;
  return rl_init;
}

static LLVMValueRef rl_tag_helper(LLVMModuleRef mod, unsigned tag) {
  if (tag == 1)
    return LLVMGetNamedFunction(mod, "zan_rt_str_release");
  if (tag == 2) {
    LLVMValueRef f = LLVMGetNamedFunction(mod, "zan_rt_release_dyn");
    return f ? f : LLVMGetNamedFunction(mod, "zan_rt_release");
  }
  if (tag == 3)
    return LLVMGetNamedFunction(mod, "__zan_release_clo");
  if (tag == 4)
    return LLVMGetNamedFunction(mod, "__zan_release_obj");
  if (tag == 5)
    return LLVMGetNamedFunction(mod, "zan_rt_arr_release");
  return NULL;
}

static bool rl_table_helpers_available(LLVMModuleRef mod, LLVMValueRef rl_init,
                                       int *out_entries) {
  unsigned n = LLVMGetArrayLength(LLVMTypeOf(rl_init));
  int cnt = 0;
  for (unsigned i = 1; i < n; i++) {
    LLVMValueRef elem = LLVMGetAggregateElement(rl_init, i);
    if (!elem || !LLVMIsAConstantInt(elem))
      return false;
    uint64_t w = LLVMConstIntGetZExtValue(elem);
    if (w == 0) {
      if (out_entries)
        *out_entries = cnt;
      return cnt > 0;
    }
    unsigned tag = (unsigned)(w & 7u);
    if (tag < 1 || tag > 5 || !rl_tag_helper(mod, tag))
      return false;
    cnt++;
  }
  return false;
}

static bool collect_stack_obj_releases(LLVMValueRef val, LLVMValueRef *out_rels,
                                       int *rel_cnt, int max_rels, int depth) {
  if (!val || depth > 8)
    return false;
  LLVMValueRef base_val = strip_pointer_casts(val);
  for (LLVMUseRef u = LLVMGetFirstUse(val); u; u = LLVMGetNextUse(u)) {
    LLVMValueRef user = LLVMGetUser(u);
    if (!user || !LLVMIsAInstruction(user))
      return false;
    LLVMOpcode op = LLVMGetInstructionOpcode(user);
    if (op == LLVMBitCast || op == LLVMAddrSpaceCast) {
      if (!collect_stack_obj_releases(user, out_rels, rel_cnt, max_rels,
                                      depth + 1))
        return false;
    } else if (op == LLVMPHI || op == LLVMSelect) {
      return false;
    } else if (op == LLVMStore) {
      LLVMValueRef store_val = strip_pointer_casts(LLVMGetOperand(user, 0));
      LLVMValueRef store_dst = strip_pointer_casts(LLVMGetOperand(user, 1));
      if (store_dst != base_val && store_val == base_val &&
          LLVMIsAAllocaInst(store_dst)) {
        int store_n = 0;
        LLVMBasicBlockRef sbb = LLVMGetInstructionParent(user);
        for (LLVMUseRef au = LLVMGetFirstUse(store_dst); au;
             au = LLVMGetNextUse(au)) {
          LLVMValueRef auser = LLVMGetUser(au);
          if (!auser || !LLVMIsAInstruction(auser))
            return false;
          LLVMOpcode aop = LLVMGetInstructionOpcode(auser);
          if (aop == LLVMStore) {
            if (strip_pointer_casts(LLVMGetOperand(auser, 1)) != store_dst)
              return false;
            store_n++;
            if (store_n > 1)
              return false;
          } else if (aop == LLVMLoad) {
            if (LLVMGetInstructionParent(auser) != sbb ||
                !collect_stack_obj_releases(auser, out_rels, rel_cnt, max_rels,
                                            depth + 1))
              return false;
          } else {
            return false;
          }
        }
      }
    } else if (op == LLVMCall) {
      if (LLVMGetTailCallKind(user) == LLVMTailCallKindMustTail)
        return false;
      LLVMValueRef callee = LLVMGetCalledValue(user);
      const char *cn =
          (callee && LLVMIsAFunction(callee)) ? LLVMGetValueName(callee) : NULL;
      if (!cn)
        return false;
      if (strcmp(cn, "zan_rt_retain") == 0 ||
          strcmp(cn, "zan_retain") == 0 ||
          strcmp(cn, "__zan_retain_obj") == 0 ||
          strcmp(cn, "zan_rt_arr_retain") == 0 ||
          strcmp(cn, "zan_rt_str_retain") == 0) {
        return false;
      }
      if (strcmp(cn, "zan_rt_release_dyn") == 0 ||
          strcmp(cn, "zan_rt_release") == 0 ||
          strcmp(cn, "zan_release") == 0 ||
          strcmp(cn, "__zan_release_obj") == 0) {
        if (LLVMGetFirstUse(user) != NULL || *rel_cnt >= max_rels)
          return false;
        out_rels[(*rel_cnt)++] = user;
      }
    } else if (op == LLVMInvoke) {
      return false;
    }
  }
  return true;
}

static void rewrite_succ_phi_bb(LLVMBasicBlockRef succ,
                                LLVMBasicBlockRef old_bb,
                                LLVMBasicBlockRef new_bb,
                                LLVMBuilderRef b_tmp) {
  if (!succ || old_bb == new_bb)
    return;
  LLVMValueRef phi = LLVMGetFirstInstruction(succ);
  while (phi && LLVMIsAPHINode(phi)) {
    LLVMValueRef phi_next = LLVMGetNextInstruction(phi);
    unsigned n = LLVMCountIncoming(phi);
    bool has_old = false;
    for (unsigned i = 0; i < n; i++) {
      if (LLVMGetIncomingBlock(phi, i) == old_bb) {
        has_old = true;
        break;
      }
    }
    if (has_old && n > 0) {
      LLVMValueRef *vals =
          (LLVMValueRef *)malloc(sizeof(LLVMValueRef) * n);
      LLVMBasicBlockRef *blks =
          (LLVMBasicBlockRef *)malloc(sizeof(LLVMBasicBlockRef) * n);
      if (vals && blks) {
        for (unsigned i = 0; i < n; i++) {
          vals[i] = LLVMGetIncomingValue(phi, i);
          LLVMBasicBlockRef ib = LLVMGetIncomingBlock(phi, i);
          blks[i] = (ib == old_bb) ? new_bb : ib;
        }
        LLVMPositionBuilderBefore(b_tmp, phi);
        LLVMValueRef np = LLVMBuildPhi(b_tmp, LLVMTypeOf(phi), "");
        LLVMAddIncoming(np, vals, blks, n);
        LLVMReplaceAllUsesWith(phi, np);
        LLVMInstructionEraseFromParent(phi);
      }
      free(vals);
      free(blks);
    }
    phi = phi_next;
  }
}

static void unroll_one_stack_obj_release(LLVMModuleRef mod, LLVMValueRef rel_call,
                                         LLVMValueRef stk_usr,
                                         LLVMValueRef rl_init, int n_entries) {
  LLVMContextRef ctx = LLVMGetModuleContext(mod);
  LLVMTypeRef i8 = LLVMInt8TypeInContext(ctx);
  LLVMTypeRef i64 = LLVMInt64TypeInContext(ctx);
  LLVMTypeRef i8ptr = LLVMPointerType(i8, 0);
  LLVMTypeRef i8pp = LLVMPointerType(i8ptr, 0);
  unsigned total_ops = LLVMGetArrayLength(LLVMTypeOf(rl_init));
  unsigned nn_kind = LLVMGetEnumAttributeKindForName("nonnull", 7);

  bool need_split = false;
  if (nn_kind != 0) {
    for (unsigned i = 1; i < total_ops; i++) {
      uint64_t w =
          LLVMConstIntGetZExtValue(LLVMGetAggregateElement(rl_init, i));
      if (w == 0)
        break;
      LLVMValueRef helper = rl_tag_helper(mod, (unsigned)(w & 7u));
      if (helper && LLVMGetEnumAttributeAtIndex(
                        helper, (LLVMAttributeIndex)1, nn_kind)) {
        need_split = true;
        break;
      }
    }
  }

  LLVMBuilderRef b = LLVMCreateBuilderInContext(ctx);
  if (!need_split) {
    LLVMPositionBuilderBefore(b, rel_call);
    LLVMValueRef obj_i8 =
        (LLVMTypeOf(stk_usr) == i8ptr)
            ? stk_usr
            : LLVMBuildBitCast(b, stk_usr, i8ptr, "unroll.obj");
    for (unsigned i = 1; i < total_ops; i++) {
      uint64_t w =
          LLVMConstIntGetZExtValue(LLVMGetAggregateElement(rl_init, i));
      if (w == 0)
        break;
      uint64_t off = ((uint64_t)(w >> 3)) << 2;
      unsigned tag = (unsigned)(w & 7u);
      LLVMValueRef helper = rl_tag_helper(mod, tag);
      LLVMValueRef off_v = LLVMConstInt(i64, off, 0);
      LLVMValueRef fp = LLVMBuildGEP2(b, i8, obj_i8, &off_v, 1, "unroll.fp");
      LLVMValueRef fpp = LLVMBuildBitCast(b, fp, i8pp, "unroll.fpp");
      LLVMValueRef fval = LLVMBuildLoad2(b, i8ptr, fpp, "unroll.fv");
      LLVMValueRef call = LLVMBuildCall2(b, LLVMGlobalGetValueType(helper),
                                         helper, &fval, 1, "");
      LLVMSetInstructionCallConv(call, LLVMGetFunctionCallConv(helper));
    }
    LLVMInstructionEraseFromParent(rel_call);
    LLVMDisposeBuilder(b);
    return;
  }

  LLVMBasicBlockRef cur_bb = LLVMGetInstructionParent(rel_call);
  LLVMValueRef fn = LLVMGetBasicBlockParent(cur_bb);
  LLVMBasicBlockRef after_cur = LLVMGetNextBasicBlock(cur_bb);
  LLVMBasicBlockRef cont_bb =
      after_cur ? LLVMInsertBasicBlockInContext(ctx, after_cur, "unroll.cont")
                : LLVMAppendBasicBlockInContext(ctx, fn, "unroll.cont");

  LLVMPositionBuilderAtEnd(b, cont_bb);
  for (LLVMValueRef mv = LLVMGetNextInstruction(rel_call); mv;) {
    LLVMValueRef mv_next = LLVMGetNextInstruction(mv);
    LLVMInstructionRemoveFromParent(mv);
    LLVMInsertIntoBuilder(b, mv);
    mv = mv_next;
  }

  LLVMValueRef term = LLVMGetBasicBlockTerminator(cont_bb);
  if (term) {
    unsigned ns = LLVMGetNumSuccessors(term);
    LLVMBasicBlockRef seen_s[16];
    unsigned n_seen = 0;
    for (unsigned i = 0; i < ns; i++) {
      LLVMBasicBlockRef sb = LLVMGetSuccessor(term, i);
      bool dup = false;
      for (unsigned k = 0; k < n_seen; k++) {
        if (seen_s[k] == sb) {
          dup = true;
          break;
        }
      }
      if (!dup) {
        if (n_seen < 16)
          seen_s[n_seen++] = sb;
        rewrite_succ_phi_bb(sb, cur_bb, cont_bb, b);
      }
    }
  }

  LLVMValueRef obj_i8 =
      (LLVMTypeOf(stk_usr) == i8ptr)
          ? stk_usr
          : LLVMBuildBitCast(b, stk_usr, i8ptr, "unroll.obj");
  LLVMInstructionEraseFromParent(rel_call);
  LLVMPositionBuilderAtEnd(b, cur_bb);
  if (LLVMTypeOf(stk_usr) != i8ptr) {
    LLVMInstructionRemoveFromParent(obj_i8);
    LLVMInsertIntoBuilder(b, obj_i8);
  }

  int emitted = 0;
  for (unsigned i = 1; i < total_ops; i++) {
    uint64_t w = LLVMConstIntGetZExtValue(LLVMGetAggregateElement(rl_init, i));
    if (w == 0)
      break;
    emitted++;
    bool is_last = (emitted == n_entries);
    uint64_t off = ((uint64_t)(w >> 3)) << 2;
    unsigned tag = (unsigned)(w & 7u);
    LLVMValueRef helper = rl_tag_helper(mod, tag);
    LLVMValueRef off_v = LLVMConstInt(i64, off, 0);
    LLVMValueRef fp = LLVMBuildGEP2(b, i8, obj_i8, &off_v, 1, "unroll.fp");
    LLVMValueRef fpp = LLVMBuildBitCast(b, fp, i8pp, "unroll.fpp");
    LLVMValueRef fval = LLVMBuildLoad2(b, i8ptr, fpp, "unroll.fv");

    if (!LLVMGetEnumAttributeAtIndex(helper, (LLVMAttributeIndex)1, nn_kind)) {
      LLVMValueRef call = LLVMBuildCall2(b, LLVMGlobalGetValueType(helper),
                                         helper, &fval, 1, "");
      LLVMSetInstructionCallConv(call, LLVMGetFunctionCallConv(helper));
      if (is_last)
        LLVMBuildBr(b, cont_bb);
    } else {
      LLVMBasicBlockRef rel_bb =
          LLVMInsertBasicBlockInContext(ctx, cont_bb, "unroll.rel");
      LLVMBasicBlockRef next_cur =
          is_last ? cont_bb
                  : LLVMInsertBasicBlockInContext(ctx, cont_bb, "unroll.step");
      LLVMValueRef is_nn = LLVMBuildICmp(
          b, LLVMIntNE, fval, LLVMConstNull(i8ptr), "unroll.nn");
      LLVMBuildCondBr(b, is_nn, rel_bb, next_cur);

      LLVMPositionBuilderAtEnd(b, rel_bb);
      LLVMValueRef call = LLVMBuildCall2(b, LLVMGlobalGetValueType(helper),
                                         helper, &fval, 1, "");
      LLVMSetInstructionCallConv(call, LLVMGetFunctionCallConv(helper));
      LLVMBuildBr(b, next_cur);

      cur_bb = next_cur;
      if (!is_last)
        LLVMPositionBuilderAtEnd(b, cur_bb);
    }
  }
  LLVMDisposeBuilder(b);
}

static void replace_known_str_len_calls(LLVMValueRef val, LLVMValueRef known_len,
                                        int depth) {
  if (!val || !known_len || depth > 8)
    return;
  LLVMUseRef u = LLVMGetFirstUse(val);
  while (u) {
    LLVMValueRef user = LLVMGetUser(u);
    LLVMUseRef next_u = LLVMGetNextUse(u);
    if (user && LLVMIsAInstruction(user)) {
      LLVMOpcode op = LLVMGetInstructionOpcode(user);
      if (op == LLVMBitCast || op == LLVMAddrSpaceCast) {
        replace_known_str_len_calls(user, known_len, depth + 1);
        next_u = LLVMGetNextUse(u);
      } else if (op == LLVMCall) {
        LLVMValueRef callee = LLVMGetCalledValue(user);
        const char *cn =
            (callee && LLVMIsAFunction(callee)) ? LLVMGetValueName(callee) : NULL;
        if (cn && (strcmp(cn, "__zan_str_len") == 0 ||
                   strcmp(cn, "__zan_str_len_arr") == 0 ||
                   strcmp(cn, "__zan_str_len_nn") == 0 ||
                   strcmp(cn, "__zan_str_len_arr_nn") == 0 ||
                   strcmp(cn, "zan_rt_str_len") == 0) &&
            LLVMGetNumArgOperands(user) >= 1 &&
            LLVMGetOperand(user, 0) == val &&
            LLVMTypeOf(user) == LLVMTypeOf(known_len)) {
          LLVMReplaceAllUsesWith(user, known_len);
          LLVMInstructionEraseFromParent(user);
          u = LLVMGetFirstUse(val);
          continue;
        }
      }
    }
    u = next_u;
  }
}

static bool check_tagged_int_escapes(LLVMValueRef v, int depth) {
  if (depth > 12)
    return true;
  LLVMUseRef u = LLVMGetFirstUse(v);
  while (u) {
    LLVMValueRef user = LLVMGetUser(u);
    if (!user || !LLVMIsAInstruction(user))
      return true;
    LLVMOpcode op = LLVMGetInstructionOpcode(user);
    if (op == LLVMPtrToInt || op == LLVMOr || op == LLVMAnd ||
        op == LLVMIntToPtr || op == LLVMBitCast ||
        op == LLVMAddrSpaceCast) {
      if (check_tagged_int_escapes(user, depth + 1))
        return true;
    } else if (op == LLVMICmp) {
      /* 仅检查 tag 位或判空，不逃逸 */
    } else if (op == LLVMCall) {
      if (LLVMGetTailCallKind(user) == LLVMTailCallKindMustTail)
        return true;
      LLVMValueRef callee = LLVMGetCalledValue(user);
      const char *name =
          (callee && LLVMIsAFunction(callee)) ? LLVMGetValueName(callee) : NULL;
      if (!name || (strcmp(name, "__zan_retain_clo") != 0 &&
                    strcmp(name, "__zan_release_clo") != 0))
        return true;
    } else {
      return true;
    }
    u = LLVMGetNextUse(u);
  }
  return false;
}

static bool eh_tmp_bb_dominates(LLVMBasicBlockRef entry_bb,
                                LLVMBasicBlockRef def_bb,
                                LLVMBasicBlockRef use_bb) {
  if (def_bb == use_bb || def_bb == entry_bb)
    return true;
  if (use_bb == entry_bb)
    return false;
  LLVMBasicBlockRef stk[512];
  LLVMBasicBlockRef *q = stk;
  int cap = 512, head = 0, tail = 0;
  q[tail++] = entry_bb;
  bool dom = true;
  while (head < tail) {
    LLVMBasicBlockRef cur = q[head++];
    if (cur == use_bb) {
      dom = false;
      break;
    }
    if (cur == def_bb)
      continue;
    LLVMValueRef term = LLVMGetBasicBlockTerminator(cur);
    unsigned ns = term ? LLVMGetNumSuccessors(term) : 0;
    for (unsigned i = 0; i < ns; i++) {
      LLVMBasicBlockRef sb = LLVMGetSuccessor(term, i);
      if (sb == def_bb)
        continue;
      if (sb == use_bb) {
        dom = false;
        break;
      }
      bool seen = false;
      for (int k = 0; k < tail; k++) {
        if (q[k] == sb) {
          seen = true;
          break;
        }
      }
      if (!seen) {
        if (tail >= cap) {
          if (cap >= 16384) {
            dom = false;
            break;
          }
          int ncap = cap * 2;
          LLVMBasicBlockRef *nq =
              (LLVMBasicBlockRef *)malloc((size_t)ncap * sizeof(*nq));
          if (!nq) {
            dom = false;
            break;
          }
          memcpy(nq, q, (size_t)tail * sizeof(*nq));
          if (q != stk)
            free(q);
          q = nq;
          cap = ncap;
        }
        q[tail++] = sb;
      }
    }
    if (!dom)
      break;
  }
  if (q != stk)
    free(q);
  return dom;
}

static bool eh_tmp_bb_can_reach(LLVMBasicBlockRef src, LLVMBasicBlockRef dst,
                                LLVMBasicBlockRef stop_bb) {
  if (src == dst)
    return true;
  LLVMBasicBlockRef stk[512];
  LLVMBasicBlockRef *q = stk;
  int cap = 512, head = 0, tail = 0;
  q[tail++] = src;
  bool reach = false;
  bool overflow = false;
  while (head < tail && !reach && !overflow) {
    LLVMBasicBlockRef cur = q[head++];
    LLVMValueRef term = LLVMGetBasicBlockTerminator(cur);
    unsigned ns = term ? LLVMGetNumSuccessors(term) : 0;
    for (unsigned i = 0; i < ns; i++) {
      LLVMBasicBlockRef sb = LLVMGetSuccessor(term, i);
      if (sb == dst) {
        reach = true;
        break;
      }
      if (sb == stop_bb)
        continue;
      bool seen = false;
      for (int k = 0; k < tail; k++) {
        if (q[k] == sb) {
          seen = true;
          break;
        }
      }
      if (!seen) {
        if (tail >= cap) {
          if (cap >= 16384) {
            overflow = true; /* conservative: assume reachable */
            break;
          }
          int ncap = cap * 2;
          LLVMBasicBlockRef *nq =
              (LLVMBasicBlockRef *)malloc((size_t)ncap * sizeof(*nq));
          if (!nq) {
            overflow = true;
            break;
          }
          memcpy(nq, q, (size_t)tail * sizeof(*nq));
          if (q != stk)
            free(q);
          q = nq;
          cap = ncap;
        }
        q[tail++] = sb;
      }
    }
  }
  if (q != stk)
    free(q);
  return reach || overflow;
}

static bool eh_tmp_arg_is_safe_top0_rec(LLVMValueRef top_arg,
                                        LLVMValueRef push_call,
                                        LLVMBasicBlockRef push_bb,
                                        LLVMBasicBlockRef entry_bb,
                                        LLVMBasicBlockRef cur_bb,
                                        LLVMBasicBlockRef prev_bb, int depth) {
  if (!top_arg || depth > 8)
    return false;
  if (LLVMIsAConstantInt(top_arg))
    return LLVMConstIntGetZExtValue(top_arg) == 0;
  if (!LLVMIsAInstruction(top_arg))
    return false;
  LLVMOpcode op = LLVMGetInstructionOpcode(top_arg);
  if (op == LLVMPHI) {
    unsigned n = LLVMCountIncoming(top_arg);
    if (n == 0)
      return false;
    LLVMBasicBlockRef phi_bb = LLVMGetInstructionParent(top_arg);
    if (phi_bb == cur_bb && prev_bb != NULL) {
      for (unsigned i = 0; i < n; i++) {
        if (LLVMGetIncomingBlock(top_arg, i) == prev_bb) {
          LLVMValueRef iv = LLVMGetIncomingValue(top_arg, i);
          return iv != top_arg &&
                 eh_tmp_arg_is_safe_top0_rec(iv, push_call, push_bb, entry_bb,
                                             prev_bb, NULL, depth + 1);
        }
      }
      return false;
    }
    bool any = false;
    for (unsigned i = 0; i < n; i++) {
      LLVMValueRef iv = LLVMGetIncomingValue(top_arg, i);
      LLVMBasicBlockRef ib = LLVMGetIncomingBlock(top_arg, i);
      if (iv == top_arg)
        continue;
      any = true;
      if (!eh_tmp_arg_is_safe_top0_rec(iv, push_call, push_bb, entry_bb, ib,
                                       NULL, depth + 1))
        return false;
    }
    return any;
  }
  if (op != LLVMLoad)
    return false;
  LLVMBasicBlockRef def_bb = LLVMGetInstructionParent(top_arg);
  if (def_bb == push_bb) {
    for (LLVMValueRef it = LLVMGetNextInstruction(top_arg); it;
         it = LLVMGetNextInstruction(it)) {
      if (it == push_call)
        return true;
      if (LLVMGetInstructionOpcode(it) == LLVMCall) {
        LLVMValueRef cal = LLVMGetCalledValue(it);
        const char *cn =
            (cal && LLVMIsAFunction(cal)) ? LLVMGetValueName(cal) : NULL;
        if (cn && (strcmp(cn, "__zan_eh_tmp_pop") == 0 ||
                   strcmp(cn, "__zan_eh_tmp_unwind") == 0))
          return false;
      }
    }
    return false;
  }
  if (!eh_tmp_bb_dominates(entry_bb, def_bb, push_bb))
    return false;

  /* Verify no path from def_bb to push_call drops EH tmp stack below top_arg. */
  typedef struct {
    LLVMBasicBlockRef bb;
    int depth;
  } top0_st_t;
  top0_st_t stk[64];
  top0_st_t *q = stk;
  int cap = 64, head = 0, tail = 0;
  q[tail++] = (top0_st_t){def_bb, 0};
  bool ok = true;
  while (head < tail && ok) {
    top0_st_t st = q[head++];
    LLVMValueRef it = (st.bb == def_bb) ? LLVMGetNextInstruction(top_arg)
                                        : LLVMGetFirstInstruction(st.bb);
    int d = st.depth;
    bool reached_push = false;
    while (it) {
      if (it == push_call) {
        reached_push = true;
        break;
      }
      if (LLVMGetInstructionOpcode(it) == LLVMCall) {
        LLVMValueRef cal = LLVMGetCalledValue(it);
        const char *cn =
            (cal && LLVMIsAFunction(cal)) ? LLVMGetValueName(cal) : NULL;
        if (is_eh_tmp_push_name(cn)) {
          if (++d > 16) {
            ok = false;
            break;
          }
        } else if (cn && strcmp(cn, "__zan_eh_tmp_pop") == 0) {
          if (d <= 0) {
            ok = false;
            break;
          }
          d--;
        } else if (cn && strcmp(cn, "__zan_eh_tmp_unwind") == 0) {
          ok = false;
          break;
        }
      }
      it = LLVMGetNextInstruction(it);
    }
    if (!ok)
      break;
    if (reached_push)
      continue;
    LLVMValueRef term = LLVMGetBasicBlockTerminator(st.bb);
    unsigned ns = term ? LLVMGetNumSuccessors(term) : 0;
    for (unsigned i = 0; i < ns; i++) {
      LLVMBasicBlockRef sb = LLVMGetSuccessor(term, i);
      if (sb == def_bb)
        continue;
      if (!eh_tmp_bb_dominates(entry_bb, def_bb, sb))
        continue;
      if (!eh_tmp_bb_can_reach(sb, push_bb, def_bb))
        continue;
      bool seen = false;
      for (int k = 0; k < tail; k++) {
        if (q[k].bb == sb && q[k].depth == d) {
          seen = true;
          break;
        }
      }
      if (!seen) {
        if (tail >= cap) {
          if (cap >= 2048) {
            ok = false;
            break;
          }
          int ncap = cap * 2;
          top0_st_t *nq = (top0_st_t *)malloc((size_t)ncap * sizeof(*nq));
          if (!nq) {
            ok = false;
            break;
          }
          memcpy(nq, q, (size_t)tail * sizeof(*nq));
          if (q != stk)
            free(q);
          q = nq;
          cap = ncap;
        }
        q[tail++] = (top0_st_t){sb, d};
      }
    }
  }
  if (q != stk)
    free(q);
  return ok;
}

static bool eh_tmp_push_is_frame_local(LLVMValueRef push_call,
                                       LLVMBasicBlockRef alloc_bb,
                                       LLVMBasicBlockRef entry_bb) {
  if (!push_call)
    return false;
  LLVMBasicBlockRef push_bb = LLVMGetInstructionParent(push_call);
  unsigned nounwind_kind = LLVMGetEnumAttributeKindForName("nounwind", 8);

  typedef struct {
    LLVMBasicBlockRef bb;
    LLVMBasicBlockRef prev_bb;
    int depth;
    bool unwound;
  } eh_st_t;
  eh_st_t stk[64];
  eh_st_t *q = stk;
  int cap = 64, head = 0, tail = 0;
  q[tail++] = (eh_st_t){push_bb, NULL, 0, false};
  bool ok = true;

  while (head < tail && ok) {
    eh_st_t st = q[head++];
    LLVMValueRef it = (head == 1) ? LLVMGetNextInstruction(push_call)
                                  : LLVMGetFirstInstruction(st.bb);
    int d = st.depth;
    bool cleared = false;
    while (it && !LLVMIsATerminatorInst(it)) {
      if (LLVMGetInstructionOpcode(it) == LLVMCall) {
        LLVMValueRef cal = LLVMGetCalledValue(it);
        const char *cn =
            (cal && LLVMIsAFunction(cal)) ? LLVMGetValueName(cal) : NULL;
        if (!st.unwound && is_eh_tmp_push_name(cn)) {
          if (++d > 16) {
            ok = false;
            break;
          }
        } else if (cn && strcmp(cn, "__zan_eh_tmp_pop") == 0) {
          if (d == 0) {
            cleared = true;
            break;
          }
          d--;
        } else if (cn && strcmp(cn, "__zan_eh_tmp_unwind") == 0) {
          if (LLVMGetNumArgOperands(it) >= 1 &&
              eh_tmp_arg_is_safe_top0_rec(LLVMGetOperand(it, 0), push_call,
                                          push_bb, entry_bb, st.bb,
                                          st.prev_bb, 0)) {
            cleared = true;
            break;
          }
        } else if (!eh_tmp_call_is_nothrow(it, nounwind_kind)) {
          ok = false;
          break;
        }
      }
      it = LLVMGetNextInstruction(it);
    }
    if (!ok)
      break;
    if (cleared)
      continue;

    LLVMValueRef term = LLVMGetBasicBlockTerminator(st.bb);
    if (!term) {
      ok = false;
      break;
    }
    LLVMOpcode top = LLVMGetInstructionOpcode(term);
    if (top == LLVMUnreachable)
      continue;
    if (top == LLVMRet || top == LLVMResume) {
      ok = false;
      break;
    }

    if (top == LLVMInvoke) {
      LLVMBasicBlockRef norm_bb = LLVMGetNormalDest(term);
      LLVMBasicBlockRef unwd_bb = LLVMGetUnwindDest(term);
      LLVMBasicBlockRef succs[2] = {norm_bb, unwd_bb};
      bool succ_unw[2] = {st.unwound, true};
      for (int si = 0; si < 2; si++) {
        LLVMBasicBlockRef sb = succs[si];
        if (!sb || (sb == alloc_bb && alloc_bb != entry_bb)) {
          ok = false;
          break;
        }
        LLVMValueRef fi = LLVMGetFirstInstruction(sb);
        LLVMBasicBlockRef next_prev = (fi && LLVMIsAPHINode(fi)) ? st.bb : NULL;
        bool seen = false;
        for (int k = 0; k < tail; k++) {
          if (q[k].bb == sb && q[k].prev_bb == next_prev && q[k].depth == d &&
              q[k].unwound == succ_unw[si]) {
            seen = true;
            break;
          }
        }
        if (!seen) {
          if (tail >= cap) {
            if (cap >= 2048) {
              ok = false;
              break;
            }
            int ncap = cap * 2;
            eh_st_t *nq = (eh_st_t *)malloc((size_t)ncap * sizeof(*nq));
            if (!nq) {
              ok = false;
              break;
            }
            memcpy(nq, q, (size_t)tail * sizeof(*nq));
            if (q != stk)
              free(q);
            q = nq;
            cap = ncap;
          }
          q[tail++] = (eh_st_t){sb, next_prev, d, succ_unw[si]};
        }
      }
    } else {
      unsigned ns = LLVMGetNumSuccessors(term);
      for (unsigned i = 0; i < ns; i++) {
        LLVMBasicBlockRef sb = LLVMGetSuccessor(term, i);
        if (!sb || (sb == alloc_bb && alloc_bb != entry_bb)) {
          ok = false;
          break;
        }
        LLVMValueRef fi = LLVMGetFirstInstruction(sb);
        LLVMBasicBlockRef next_prev = (fi && LLVMIsAPHINode(fi)) ? st.bb : NULL;
        bool seen = false;
        for (int k = 0; k < tail; k++) {
          if (q[k].bb == sb && q[k].prev_bb == next_prev && q[k].depth == d &&
              q[k].unwound == st.unwound) {
            seen = true;
            break;
          }
        }
        if (!seen) {
          if (tail >= cap) {
            if (cap >= 2048) {
              ok = false;
              break;
            }
            int ncap = cap * 2;
            eh_st_t *nq = (eh_st_t *)malloc((size_t)ncap * sizeof(*nq));
            if (!nq) {
              ok = false;
              break;
            }
            memcpy(nq, q, (size_t)tail * sizeof(*nq));
            if (q != stk)
              free(q);
            q = nq;
            cap = ncap;
          }
          q[tail++] = (eh_st_t){sb, next_prev, d, st.unwound};
        }
      }
    }
  }
  if (q != stk)
    free(q);
  return ok;
}

static bool check_val_escapes(LLVMValueRef val, LLVMBasicBlockRef alloc_bb,
                              LLVMBasicBlockRef entry_bb, int depth) {
  if (depth > 12)
    return true; /* 保守深度封顶 */
  LLVMValueRef base_val = strip_pointer_casts(val);
  LLVMUseRef u = LLVMGetFirstUse(val);
  while (u) {
    LLVMValueRef user = LLVMGetUser(u);
    if (!user || !LLVMIsAInstruction(user))
      return true;
    LLVMOpcode op = LLVMGetInstructionOpcode(user);

    if (op == LLVMPtrToInt || op == LLVMIntToPtr || op == LLVMOr ||
        op == LLVMAnd) {
      /* 闭包标签指针链（ptrtoint -> or/and -> inttoptr）：仅在下游只喂给
       * 判空/标签检查或 __zan_retain_clo/__zan_release_clo（或全死）时不逃逸 */
      if (check_tagged_int_escapes(user, depth + 1))
        return true;
    } else if (op == LLVMBitCast || op == LLVMAddrSpaceCast ||
               op == LLVMGetElementPtr || op == LLVMSelect ||
               (op == LLVMPHI && phi_other_incomings_are_const(user, base_val))) {
      if (check_val_escapes(user, alloc_bb, entry_bb, depth + 1))
        return true;
    } else if (op == LLVMICmp || op == LLVMFCmp) {
      /* 仅比较指针地址（如判空）不逃逸 */
    } else if (op == LLVMLoad) {
      /* 读字段或取值不逃逸基对象 */
    } else if (op == LLVMStore) {
      LLVMValueRef store_val = strip_pointer_casts(LLVMGetOperand(user, 0));
      LLVMValueRef store_dst = strip_pointer_casts(LLVMGetOperand(user, 1));
      if (store_dst == base_val) {
        /* 写入对象自身字段：对象自身不逃逸 */
      } else if (store_val == base_val) {
        /* 对象被存入某目标 */
        if (LLVMIsAAllocaInst(store_dst)) {
          /* 若分配在非入口块（可能位于循环中），存入长寿命栈槽可能跨迭代存活 */
          if (alloc_bb != entry_bb) {
            LLVMUseRef au_chk = LLVMGetFirstUse(store_dst);
            while (au_chk) {
              LLVMValueRef auser_chk = LLVMGetUser(au_chk);
              if (!auser_chk || !LLVMIsAInstruction(auser_chk) ||
                  LLVMGetInstructionParent(auser_chk) != alloc_bb)
                return true;
              au_chk = LLVMGetNextUse(au_chk);
            }
          }
          /* 存入局部栈槽，递归检查对该栈槽的所有使用 */
          LLVMUseRef au = LLVMGetFirstUse(store_dst);
          while (au) {
            LLVMValueRef auser = LLVMGetUser(au);
            if (auser != user) {
              if (!LLVMIsAInstruction(auser))
                return true;
              LLVMOpcode aop = LLVMGetInstructionOpcode(auser);
              if (aop == LLVMLoad) {
                if (check_val_escapes(auser, alloc_bb, entry_bb, depth + 1))
                  return true;
              } else if (aop == LLVMStore) {
                /* 只有覆盖写入 store_dst 才安全；把 store_dst 指针本身作为值存出则逃逸 */
                if (strip_pointer_casts(LLVMGetOperand(auser, 1)) != store_dst)
                  return true;
              } else {
                return true;
              }
            }
            au = LLVMGetNextUse(au);
          }
        } else {
          return true;
        }
      } else {
        return true;
      }
    } else if (op == LLVMCall) {
      if (LLVMGetTailCallKind(user) == LLVMTailCallKindMustTail)
        return true;
      LLVMValueRef callee = LLVMGetCalledValue(user);
      const char *name = callee ? LLVMGetValueName(callee) : NULL;
      if (!name)
        return true;
      if (strcmp(name, "zan_rt_retain") == 0 ||
          strcmp(name, "zan_retain") == 0 ||
          strcmp(name, "zan_rt_release") == 0 ||
          strcmp(name, "zan_rt_release_dyn") == 0 ||
          strcmp(name, "zan_release") == 0 ||
          strcmp(name, "zan_rt_str_retain") == 0 ||
          strcmp(name, "zan_rt_str_release") == 0 ||
          strcmp(name, "zan_rt_arr_retain") == 0 ||
          strcmp(name, "zan_rt_arr_release") == 0 ||
          strcmp(name, "zan_rt_str_len") == 0 ||
          strcmp(name, "__zan_str_len") == 0 ||
          strcmp(name, "__zan_str_len_arr") == 0 ||
          strcmp(name, "__zan_str_len_nn") == 0 ||
          strcmp(name, "__zan_str_len_arr_nn") == 0 ||
          strcmp(name, "__zan_str_len_slow") == 0 ||
          strcmp(name, "__zan_str_len_arr_slow") == 0 ||
          strcmp(name, "__zan_str_eq") == 0 ||
          strcmp(name, "__zan_dict_hash") == 0 ||
          strcmp(name, "__zan_dict_find_str") == 0 ||
          strcmp(name, "__zan_sb_grow") == 0 ||
          strcmp(name, "zan_rt_str_compare") == 0 ||
          strcmp(name, "zan_rt_str_equal") == 0 ||
          strcmp(name, "zan_rt_str_hash") == 0 ||
          strcmp(name, "zan_rt_str_bytes") == 0 ||
          strcmp(name, "zan_rt_arr_len") == 0 ||
          strcmp(name, "zan_bound_check") == 0 ||
          strcmp(name, "zan_rt_bound_check") == 0 ||
          strcmp(name, "zan_rt_live_register") == 0 ||
          strcmp(name, "zan_rt_live_register_named") == 0 ||
          strcmp(name, "zan_rt_live_unregister") == 0 ||
          strcmp(name, "strlen") == 0 ||
          strcmp(name, "memcmp") == 0 ||
          strcmp(name, "strcmp") == 0 ||
          strcmp(name, "strncmp") == 0 ||
          strncmp(name, "llvm.memset", 11) == 0 ||
          strncmp(name, "llvm.memcpy", 11) == 0 ||
          strncmp(name, "llvm.memmove", 12) == 0 ||
          strncmp(name, "llvm.lifetime", 13) == 0 ||
          strcmp(name, "__zan_retain_obj") == 0 ||
          strcmp(name, "__zan_release_obj") == 0 ||
          strcmp(name, "__zan_retain_clo") == 0 ||
          strcmp(name, "__zan_release_clo") == 0 ||
          strncmp(name, "__zan_clo_dtor_", 15) == 0 ||
          strncmp(name, "__zan_release_", 14) == 0 ||
          strcmp(name, "__zan_layout_release") == 0 ||
          (is_eh_tmp_push_name(name) &&
           eh_tmp_push_is_frame_local(user, alloc_bb, entry_bb))) {
        /* 安全内部调用 */
      } else if (LLVMIsAFunction(callee)) {
        unsigned nocap_k = LLVMGetEnumAttributeKindForName("nocapture", 9);
        bool all_args_nocap = (nocap_k != 0);
        if (all_args_nocap) {
          unsigned nargs = (unsigned)LLVMGetNumArgOperands(user);
          bool saw_arg = false;
          for (unsigned ai = 0; ai < nargs; ai++) {
            if (LLVMGetOperand(user, ai) == val) {
              saw_arg = true;
              LLVMAttributeIndex idx = (LLVMAttributeIndex)(ai + 1);
              if (!LLVMGetCallSiteEnumAttribute(user, idx, nocap_k) &&
                  !LLVMGetEnumAttributeAtIndex(callee, idx, nocap_k)) {
                all_args_nocap = false;
                break;
              }
            }
          }
          if (!saw_arg || LLVMGetCalledValue(user) == val)
            all_args_nocap = false;
        }
        if (!all_args_nocap)
          return true;
      } else {
        return true;
      }
    } else if (op == LLVMRet) {
      return true; /* 返回指针则逃逸 */
    } else {
      return true;
    }

    u = LLVMGetNextUse(u);
  }
  return false;
}

/* 栈提升把堆指针替换为 caller 帧内的 alloca；若前置 LLVM pass 已给接收该指针的
 * 外部调用标过 tail，后续 DSE 会依据 tail 不读 caller alloca 的假设把头部 rc/site
 * 存储删掉，必须在替换前清除所有可达调用点上的 tail 标记。 */
static void clear_escape_user_tail_calls(LLVMValueRef val, int depth) {
  if (!val || depth > 12)
    return;
  LLVMValueRef base_val = strip_pointer_casts(val);
  LLVMUseRef u = LLVMGetFirstUse(val);
  while (u) {
    LLVMValueRef user = LLVMGetUser(u);
    if (user && LLVMIsAInstruction(user)) {
      LLVMOpcode op = LLVMGetInstructionOpcode(user);
      if (op == LLVMBitCast || op == LLVMAddrSpaceCast ||
          op == LLVMGetElementPtr || op == LLVMSelect ||
          op == LLVMPtrToInt || op == LLVMIntToPtr ||
          op == LLVMOr || op == LLVMAnd ||
          (op == LLVMPHI && phi_other_incomings_are_const(user, base_val))) {
        clear_escape_user_tail_calls(user, depth + 1);
      } else if (op == LLVMStore) {
        LLVMValueRef store_val = strip_pointer_casts(LLVMGetOperand(user, 0));
        LLVMValueRef store_dst = strip_pointer_casts(LLVMGetOperand(user, 1));
        if (store_dst != base_val && store_val == base_val &&
            LLVMIsAAllocaInst(store_dst)) {
          LLVMUseRef au = LLVMGetFirstUse(store_dst);
          while (au) {
            LLVMValueRef auser = LLVMGetUser(au);
            if (auser && auser != user && LLVMIsAInstruction(auser) &&
                LLVMGetInstructionOpcode(auser) == LLVMLoad) {
              clear_escape_user_tail_calls(auser, depth + 1);
            }
            au = LLVMGetNextUse(au);
          }
        }
      } else if (op == LLVMCall) {
        if (LLVMGetTailCallKind(user) == LLVMTailCallKindTail)
          LLVMSetTailCallKind(user, LLVMTailCallKindNone);
      }
    }
    u = LLVMGetNextUse(u);
  }
}

typedef struct {
  LLVMValueRef inst;
  uint64_t off;
  uint64_t size;
  bool is_memset_zero;
} stk_eh_write_t;

static bool stk_eh_ptr_offset(LLVMModuleRef mod, LLVMValueRef ptr,
                              LLVMValueRef stk_usr, uint64_t *out_off) {
  ptr = strip_pointer_casts(ptr);
  if (ptr == stk_usr) {
    *out_off = 0;
    return true;
  }
  LLVMValueRef base = NULL;
  uint64_t off = 0;
  if (gep_const_byte_offset(mod, ptr, &base, &off) &&
      strip_pointer_casts(base) == stk_usr) {
    *out_off = off;
    return true;
  }
  return false;
}

static bool stk_eh_collect_uses(LLVMModuleRef mod, LLVMTargetDataRef td,
                                LLVMValueRef val, LLVMValueRef base_ptr,
                                uint64_t user_base_off, LLVMValueRef *visited,
                                int *n_vis, stk_eh_write_t *writes,
                                int *n_writes, LLVMValueRef *out_push,
                                LLVMValueRef *out_stk_usr, int depth) {
  if (!val || depth > 8)
    return false;
  for (int i = 0; i < *n_vis; i++) {
    if (visited[i] == val)
      return true;
  }
  if (*n_vis >= 64)
    return false;
  visited[(*n_vis)++] = val;

  for (LLVMUseRef u = LLVMGetFirstUse(val); u; u = LLVMGetNextUse(u)) {
    LLVMValueRef user = LLVMGetUser(u);
    if (!user || !LLVMIsAInstruction(user))
      return false;
    LLVMOpcode op = LLVMGetInstructionOpcode(user);
    if (op == LLVMBitCast || op == LLVMAddrSpaceCast ||
        op == LLVMGetElementPtr) {
      if (!stk_eh_collect_uses(mod, td, user, base_ptr, user_base_off, visited,
                               n_vis, writes, n_writes, out_push, out_stk_usr,
                               depth + 1))
        return false;
      continue;
    }
    if (op == LLVMLoad) {
      continue;
    }
    if (op == LLVMStore) {
      if (strip_pointer_casts(LLVMGetOperand(user, 0)) == val)
        return false;
      uint64_t off = 0;
      if (!stk_eh_ptr_offset(mod, LLVMGetOperand(user, 1), base_ptr, &off))
        return false;
      uint64_t sz = LLVMABISizeOfType(td, LLVMTypeOf(LLVMGetOperand(user, 0)));
      if (sz == 0 || *n_writes >= 64)
        return false;
      if (off + sz <= user_base_off)
        continue;
      if (off < user_base_off)
        return false;
      writes[(*n_writes)++] =
          (stk_eh_write_t){user, off - user_base_off, sz, false};
      continue;
    }
    if (op == LLVMCall) {
      LLVMValueRef cal = LLVMGetCalledValue(user);
      const char *cn =
          (cal && LLVMIsAFunction(cal)) ? LLVMGetValueName(cal) : NULL;
      if (!cn)
        return false;
      if (strncmp(cn, "llvm.lifetime.", 14) == 0)
        continue;
      if (strncmp(cn, "llvm.memset.", 12) == 0 &&
          LLVMGetNumArgOperands(user) >= 3) {
        uint64_t off = 0;
        if (!stk_eh_ptr_offset(mod, LLVMGetOperand(user, 0), base_ptr, &off))
          return false;
        LLVMValueRef fill_v = LLVMGetOperand(user, 1);
        LLVMValueRef len_v = LLVMGetOperand(user, 2);
        if (!LLVMIsAConstantInt(fill_v) ||
            LLVMConstIntGetZExtValue(fill_v) != 0 ||
            !LLVMIsAConstantInt(len_v) || *n_writes >= 64)
          return false;
        uint64_t sz = LLVMConstIntGetZExtValue(len_v);
        if (off + sz <= user_base_off)
          continue;
        if (off < user_base_off) {
          uint64_t adj = user_base_off - off;
          writes[(*n_writes)++] =
              (stk_eh_write_t){user, 0, sz - adj, true};
        } else {
          writes[(*n_writes)++] =
              (stk_eh_write_t){user, off - user_base_off, sz, true};
        }
        continue;
      }
      if (is_eh_tmp_push_name(cn) && LLVMGetNumArgOperands(user) >= 1) {
        uint64_t poff = 0;
        LLVMValueRef arg0 = LLVMGetOperand(user, 0);
        if (stk_eh_ptr_offset(mod, arg0, base_ptr, &poff) &&
            poff == user_base_off) {
          if (*out_push && *out_push != user)
            return false;
          *out_push = user;
          if (out_stk_usr)
            *out_stk_usr = arg0;
          continue;
        }
      }
      return false;
    }
    return false;
  }
  return true;
}

static bool stk_eh_comes_before(LLVMValueRef a, LLVMValueRef b) {
  if (!a || !b || LLVMGetInstructionParent(a) != LLVMGetInstructionParent(b))
    return false;
  for (LLVMValueRef c = LLVMGetNextInstruction(a); c;
       c = LLVMGetNextInstruction(c)) {
    if (c == b)
      return true;
  }
  return false;
}

static bool stk_eh_push_window_avoids_bb(LLVMValueRef push_call,
                                         LLVMBasicBlockRef push_bb,
                                         LLVMBasicBlockRef entry_bb) {
  unsigned nounwind_kind = LLVMGetEnumAttributeKindForName("nounwind", 8);
  typedef struct {
    LLVMBasicBlockRef bb;
    LLVMBasicBlockRef prev_bb;
    int depth;
    bool unwound;
  } st_t;
  st_t q[128];
  int head = 0, tail = 0;
  q[tail++] = (st_t){push_bb, NULL, 0, false};

  while (head < tail) {
    st_t st = q[head++];
    LLVMValueRef it = (head == 1) ? LLVMGetNextInstruction(push_call)
                                  : LLVMGetFirstInstruction(st.bb);
    int d = st.depth;
    bool cleared = false;
    while (it && !LLVMIsATerminatorInst(it)) {
      if (LLVMGetInstructionOpcode(it) == LLVMCall) {
        LLVMValueRef cal = LLVMGetCalledValue(it);
        const char *cn =
            (cal && LLVMIsAFunction(cal)) ? LLVMGetValueName(cal) : NULL;
        if (!st.unwound && is_eh_tmp_push_name(cn)) {
          if (++d > 16)
            return false;
        } else if (cn && strcmp(cn, "__zan_eh_tmp_pop") == 0) {
          if (d == 0) {
            cleared = true;
            break;
          }
          d--;
        } else if (cn && strcmp(cn, "__zan_eh_tmp_unwind") == 0) {
          if (LLVMGetNumArgOperands(it) >= 1 &&
              eh_tmp_arg_is_safe_top0_rec(LLVMGetOperand(it, 0), push_call,
                                          push_bb, entry_bb, st.bb,
                                          st.prev_bb, 0)) {
            cleared = true;
            break;
          }
        } else if (!eh_tmp_call_is_nothrow(it, nounwind_kind)) {
          return false;
        }
      }
      it = LLVMGetNextInstruction(it);
    }
    if (cleared)
      continue;
    LLVMValueRef term = LLVMGetBasicBlockTerminator(st.bb);
    if (!term)
      return false;
    LLVMOpcode top = LLVMGetInstructionOpcode(term);
    if (top == LLVMUnreachable)
      continue;
    if (top == LLVMRet || top == LLVMResume)
      return false;
    unsigned ns = LLVMGetNumSuccessors(term);
    for (unsigned si = 0; si < ns; si++) {
      LLVMBasicBlockRef sb = LLVMGetSuccessor(term, si);
      if (!sb || sb == push_bb)
        return false;
      bool next_unw = st.unwound || (top == LLVMInvoke && si == 1);
      LLVMValueRef fi = LLVMGetFirstInstruction(sb);
      LLVMBasicBlockRef next_prev = (fi && LLVMIsAPHINode(fi)) ? st.bb : NULL;
      bool seen = false;
      for (int k = 0; k < tail; k++) {
        if (q[k].bb == sb && q[k].prev_bb == next_prev && q[k].depth == d &&
            q[k].unwound == next_unw) {
          seen = true;
          break;
        }
      }
      if (!seen) {
        if (tail >= 128)
          return false;
        q[tail++] = (st_t){sb, next_prev, d, next_unw};
      }
    }
  }
  return true;
}

static bool scalarize_stack_obj_eh_tmp_push(LLVMModuleRef mod,
                                            LLVMValueRef base_ptr,
                                            uint64_t user_base_off,
                                            LLVMValueRef rl_init,
                                            LLVMBasicBlockRef entry_bb) {
  LLVMTargetDataRef td = LLVMGetModuleDataLayout(mod);
  if (!td || !base_ptr || !rl_init)
    return false;
  unsigned total_ops = LLVMGetArrayLength(LLVMTypeOf(rl_init));
  uint64_t foffs[32];
  unsigned ftags[32];
  int nf = 0;
  for (unsigned i = 1; i < total_ops; i++) {
    uint64_t w = LLVMConstIntGetZExtValue(LLVMGetAggregateElement(rl_init, i));
    if (w == 0)
      break;
    if (nf >= 32)
      return false;
    foffs[nf] = ((uint64_t)(w >> 3)) << 2;
    ftags[nf] = (unsigned)(w & 7u);
    nf++;
  }
  if (nf == 0)
    return false;

  LLVMValueRef visited[64];
  int n_vis = 0;
  stk_eh_write_t writes[64];
  int n_writes = 0;
  LLVMValueRef push_call = NULL;
  LLVMValueRef stk_usr = NULL;
  if (!stk_eh_collect_uses(mod, td, base_ptr, base_ptr, user_base_off, visited,
                           &n_vis, writes, &n_writes, &push_call, &stk_usr,
                           0) ||
      !push_call || !stk_usr)
    return false;

  LLVMBasicBlockRef push_bb = LLVMGetInstructionParent(push_call);
  for (int wi = 0; wi < n_writes; wi++) {
    for (int fi = 0; fi < nf; fi++) {
      if (writes[wi].off < foffs[fi] + 8 &&
          foffs[fi] < writes[wi].off + writes[wi].size) {
        if (!stk_eh_comes_before(writes[wi].inst, push_call))
          return false;
        break;
      }
    }
  }
  if (!stk_eh_push_window_avoids_bb(push_call, push_bb, entry_bb))
    return false;

  int active_cnt = 0;
  int active_idx = -1;
  for (int fi = 0; fi < nf; fi++) {
    uint64_t foff = foffs[fi];
    unsigned ftag = ftags[fi];
    bool is_noop = false;
    bool found_write = false;
    for (LLVMValueRef c = LLVMGetPreviousInstruction(push_call); c;
         c = LLVMGetPreviousInstruction(c)) {
      for (int wi = 0; wi < n_writes; wi++) {
        if (writes[wi].inst != c)
          continue;
        if (writes[wi].off < foff + 8 &&
            foff < writes[wi].off + writes[wi].size) {
          found_write = true;
          if (writes[wi].is_memset_zero && writes[wi].off <= foff &&
              foff + 8 <= writes[wi].off + writes[wi].size) {
            is_noop = true;
          } else if (!writes[wi].is_memset_zero && writes[wi].off == foff &&
                     writes[wi].size == 8) {
            LLVMValueRef sv =
                strip_pointer_casts(LLVMGetOperand(writes[wi].inst, 0));
            if (sv && (LLVMIsAConstantPointerNull(sv) ||
                       (ftag == 3 && LLVMIsAFunction(sv))))
              is_noop = true;
          }
          break;
        }
      }
      if (found_write)
        break;
    }
    if (!found_write)
      return false;
    if (!is_noop) {
      active_cnt++;
      active_idx = fi;
      if (active_cnt > 1)
        return false;
    }
  }

  LLVMContextRef ctx = LLVMGetModuleContext(mod);
  LLVMTypeRef i8 = LLVMInt8TypeInContext(ctx);
  LLVMTypeRef i64 = LLVMInt64TypeInContext(ctx);
  LLVMTypeRef i8ptr = LLVMPointerType(i8, 0);
  LLVMValueRef push_fn = LLVMGetNamedFunction(mod, "__zan_eh_tmp_push");
  LLVMValueRef push_obj_fn = LLVMGetNamedFunction(mod, "__zan_eh_tmp_push_obj");

  LLVMBuilderRef b = LLVMCreateBuilderInContext(ctx);
  LLVMPositionBuilderBefore(b, push_call);
  if (active_cnt == 0) {
    LLVMValueRef target_fn = push_fn ? push_fn : push_obj_fn;
    if (!target_fn) {
      LLVMDisposeBuilder(b);
      return false;
    }
    LLVMValueRef null_arg = LLVMConstNull(i8ptr);
    LLVMValueRef nc = LLVMBuildCall2(b, LLVMGlobalGetValueType(target_fn),
                                     target_fn, &null_arg, 1, "");
    LLVMSetInstructionCallConv(nc, LLVMGetFunctionCallConv(target_fn));
  } else {
    uint64_t foff = foffs[active_idx];
    unsigned ftag = ftags[active_idx];
    LLVMValueRef target_fn = NULL;
    int eh_slot_kind = -1;
    if (ftag == 2 || ftag == 4) {
      target_fn = push_fn ? push_fn : push_obj_fn;
    } else if (ftag == 3) {
      target_fn = push_obj_fn;
    } else if (ftag == 1 || ftag == 5) {
      target_fn = push_fn;
      eh_slot_kind = (ftag == 1) ? ZAN_EH_SLOT_STR : ZAN_EH_SLOT_ARR;
    }
    if (!target_fn) {
      LLVMDisposeBuilder(b);
      return false;
    }
    LLVMValueRef obj_i8 =
        (LLVMTypeOf(stk_usr) == i8ptr)
            ? stk_usr
            : LLVMBuildBitCast(b, stk_usr, i8ptr, "eh.obj");
    LLVMValueRef off_v = LLVMConstInt(i64, foff, 0);
    LLVMValueRef fp = LLVMBuildGEP2(b, i8, obj_i8, &off_v, 1, "eh.fp");
    LLVMValueRef fpp =
        LLVMBuildBitCast(b, fp, LLVMPointerType(i8ptr, 0), "eh.fpp");
    LLVMValueRef arg = LLVMBuildLoad2(b, i8ptr, fpp, "eh.fval");
    if (eh_slot_kind >= 0) {
      uint64_t slot_tag = 1u | ((uint64_t)eh_slot_kind << 1);
      LLVMValueRef iv = LLVMBuildPtrToInt(b, arg, i64, "eh.slot.i");
      LLVMValueRef tv =
          LLVMBuildOr(b, iv, LLVMConstInt(i64, slot_tag, 0), "eh.slot.t");
      arg = LLVMBuildIntToPtr(b, tv, i8ptr, "eh.slot");
    }
    LLVMValueRef nc = LLVMBuildCall2(b, LLVMGlobalGetValueType(target_fn),
                                     target_fn, &arg, 1, "");
    LLVMSetInstructionCallConv(nc, LLVMGetFunctionCallConv(target_fn));
  }
  LLVMDisposeBuilder(b);
  LLVMInstructionEraseFromParent(push_call);
  return true;
}

static bool stk_eh_find_stack_hdr_site(LLVMModuleRef mod, LLVMTargetDataRef td,
                                       LLVMValueRef val, LLVMValueRef raw_base,
                                       uint64_t *out_site, bool *found,
                                       int depth) {
  if (!val || depth > 8)
    return false;
  for (LLVMUseRef u = LLVMGetFirstUse(val); u; u = LLVMGetNextUse(u)) {
    LLVMValueRef user = LLVMGetUser(u);
    if (!user || !LLVMIsAInstruction(user))
      continue;
    LLVMOpcode op = LLVMGetInstructionOpcode(user);
    if (op == LLVMBitCast || op == LLVMAddrSpaceCast ||
        op == LLVMGetElementPtr) {
      if (!stk_eh_find_stack_hdr_site(mod, td, user, raw_base, out_site, found,
                                      depth + 1))
        return false;
    } else if (op == LLVMStore &&
               strip_pointer_casts(LLVMGetOperand(user, 0)) != val) {
      uint64_t off = 0;
      if (!stk_eh_ptr_offset(mod, LLVMGetOperand(user, 1), raw_base, &off))
        continue;
      uint64_t sz = LLVMABISizeOfType(td, LLVMTypeOf(LLVMGetOperand(user, 0)));
      if (off == 8 && sz == 8) {
        LLVMValueRef sv = LLVMGetOperand(user, 0);
        if (!LLVMIsAConstantInt(sv))
          return false;
        uint64_t hv = LLVMConstIntGetZExtValue(sv);
        if (!(hv & (uint64_t)ZAN_OBJ_STACK_FLAG) ||
            !((hv >> 32) & (uint64_t)ZAN_OBJ_TW_MARK))
          return false;
        uint64_t site = (hv >> 32) & (uint64_t)ZAN_OBJ_TW_SITE_MASK;
        if (*found && site != *out_site)
          return false;
        *out_site = site;
        *found = true;
      }
    }
  }
  return true;
}

static int scalarize_all_stack_obj_eh_tmp_pushes(LLVMModuleRef mod) {
  if (!mod)
    return 0;
  LLVMValueRef push_obj_fn = LLVMGetNamedFunction(mod, "__zan_eh_tmp_push_obj");
  if (!push_obj_fn)
    return 0;
  LLVMTargetDataRef td = LLVMGetModuleDataLayout(mod);
  if (!td)
    return 0;
  LLVMContextRef ctx = LLVMGetModuleContext(mod);
  LLVMTypeRef i64 = LLVMInt64TypeInContext(ctx);
  int rewritten = 0;

  for (LLVMValueRef fn = LLVMGetFirstFunction(mod); fn;
       fn = LLVMGetNextFunction(fn)) {
    if (LLVMIsDeclaration(fn))
      continue;
    LLVMValueRef cands[64];
    int n_cands = 0;
    for (LLVMBasicBlockRef bb = LLVMGetFirstBasicBlock(fn); bb;
         bb = LLVMGetNextBasicBlock(bb)) {
      for (LLVMValueRef inst = LLVMGetFirstInstruction(bb); inst;
           inst = LLVMGetNextInstruction(inst)) {
        if (LLVMGetInstructionOpcode(inst) == LLVMCall &&
            LLVMGetCalledValue(inst) == push_obj_fn &&
            LLVMGetNumArgOperands(inst) >= 1 && n_cands < 64) {
          cands[n_cands++] = inst;
        }
      }
    }
    if (n_cands == 0)
      continue;
    LLVMBasicBlockRef entry_bb = LLVMGetEntryBasicBlock(fn);
    for (int ci = 0; ci < n_cands; ci++) {
      LLVMValueRef push_call = cands[ci];
      LLVMValueRef arg0 = strip_pointer_casts(LLVMGetOperand(push_call, 0));
      LLVMValueRef raw_base = NULL;
      uint64_t off = 0;
      if (!gep_const_byte_offset(mod, arg0, &raw_base, &off) || off != 16)
        continue;
      raw_base = strip_pointer_casts(raw_base);
      if (!raw_base || !LLVMIsAAllocaInst(raw_base))
        continue;
      uint64_t site_u64 = 0;
      bool found = false;
      if (!stk_eh_find_stack_hdr_site(mod, td, raw_base, raw_base, &site_u64,
                                      &found, 0) ||
          !found || site_u64 == 0)
        continue;
      LLVMValueRef site_val = LLVMConstInt(i64, site_u64, 0);
      LLVMValueRef rl_init = desc_layout_release_table(mod, site_val);
      if (rl_init &&
          scalarize_stack_obj_eh_tmp_push(mod, raw_base, 16, rl_init, entry_bb))
        rewritten++;
    }
  }
  return rewritten;
}

static zan_escape_stats_t zan_opt_escape_mod(LLVMModuleRef mod) {
  zan_escape_stats_t stats = {0, 0};
  if (!mod)
    return stats;

  LLVMContextRef ctx = LLVMGetModuleContext(mod);
  LLVMTypeRef i64 = LLVMInt64TypeInContext(ctx);
  LLVMTypeRef i32 = LLVMInt32TypeInContext(ctx);
  LLVMTypeRef i8 = LLVMInt8TypeInContext(ctx);

  LLVMValueRef fn = LLVMGetFirstFunction(mod);
  while (fn) {
    if (!LLVMIsDeclaration(fn)) {
      int dyn_sso_count = 0;
      LLVMBasicBlockRef entry_bb = LLVMGetEntryBasicBlock(fn);
      LLVMBasicBlockRef bb = LLVMGetFirstBasicBlock(fn);
      while (bb) {
        LLVMValueRef inst = LLVMGetFirstInstruction(bb);
        while (inst) {
          LLVMValueRef next = LLVMGetNextInstruction(inst);
          if (LLVMGetInstructionOpcode(inst) == LLVMCall) {
            LLVMValueRef callee = LLVMGetCalledValue(inst);
            const char *callee_name = callee ? LLVMGetValueName(callee) : NULL;
            if (callee_name && (strcmp(callee_name, "zan_rt_alloc") == 0 ||
                                strcmp(callee_name, "zan_alloc") == 0) &&
                LLVMGetNumArgOperands(inst) >= 2) {
              stats.objects_analyzed++;
              LLVMValueRef size_val = LLVMGetOperand(inst, 0);
              LLVMValueRef site_val = LLVMGetOperand(inst, 1);
              /* 仅对有界常量尺寸做入口栈提升，防止动态大尺寸或循环内动态 alloca 爆栈/破坏 SSA 支配 */
              if (LLVMIsAConstantInt(size_val)) {
                uint64_t obj_sz = LLVMConstIntGetZExtValue(size_val);
                if (obj_sz <= 4096 &&
                    !check_val_escapes(inst, bb, entry_bb, 0)) {
                  LLVMBuilderRef b_entry = LLVMCreateBuilderInContext(ctx);
                  insert_entry_alloca(b_entry, fn);

                  /* 栈对象一律按 16 对齐放：块 16 对齐、头字在 +8、p = 块 + 16
                   * （对齐 16 的类也满足；栈对象从不 free，前垫不用记） */
                  LLVMValueRef total_val = LLVMConstInt(i64, obj_sz + 16, 0);
                  LLVMValueRef alloca_buf =
                      LLVMBuildArrayAlloca(b_entry, i8, total_val, "stk.raw");
                  LLVMSetAlignment(alloca_buf, 16);
                  LLVMDisposeBuilder(b_entry);

                  LLVMBuilderRef b_inst = LLVMCreateBuilderInContext(ctx);
                  LLVMPositionBuilderBefore(b_inst, inst);

                  /* 头字一次写：raw[8..11]（obj-8）rc = 1，raw[12..15] tw =
                   * 栈标记 | 对象标记 | 站点号（docs/OBJECT_LAYOUT.md） */
                  LLVMValueRef hdr_word = LLVMBuildOr(
                      b_inst,
                      LLVMBuildShl(
                          b_inst,
                          LLVMBuildOr(b_inst, site_val,
                                      LLVMConstInt(i64, ZAN_OBJ_TW_MARK, 0),
                                      "stk.tw"),
                          LLVMConstInt(i64, 32, 0), "stk.tw.hi"),
                      LLVMConstInt(i64, ZAN_OBJ_STACK_FLAG | 1u, 0), "stk.hdr");
                  LLVMValueRef hdr8 =
                      LLVMConstInt(i64, 16 - ZAN_OBJ_HDR_SIZE, 0);
                  LLVMValueRef hdr_ptr = LLVMBuildGEP2(
                      b_inst, i8, alloca_buf, &hdr8, 1, "stk.hdrp");
                  LLVMValueRef hdr_iptr = LLVMBuildBitCast(
                      b_inst, hdr_ptr, LLVMPointerType(i64, 0), "stk.hdrip");
                  LLVMSetAlignment(LLVMBuildStore(b_inst, hdr_word, hdr_iptr),
                                   8);

                  /* user_ptr = raw + 16 */
                  LLVMValueRef hdr_off = LLVMConstInt(i64, 16, 0);
                  LLVMValueRef stk_user_ptr = LLVMBuildGEP2(
                      b_inst, i8, alloca_buf, &hdr_off, 1, "stk.usr");
                  LLVMDisposeBuilder(b_inst);

                  clear_escape_user_tail_calls(inst, 0);
                  LLVMValueRef rl_init_eh = NULL;
                  if (desc_dtor_is_self_only(mod, site_val)) {
                    erase_stack_obj_arc_calls(inst, false, 0);
                  } else {
                    LLVMValueRef rl_init =
                        desc_layout_release_table(mod, site_val);
                    int n_entries = 0;
                    LLVMValueRef rel_calls[32];
                    int n_rels = 0;
                    if (rl_init &&
                        rl_table_helpers_available(mod, rl_init, &n_entries) &&
                        collect_stack_obj_releases(inst, rel_calls, &n_rels, 32,
                                                   0) &&
                        n_rels > 0) {
                      for (int ri = 0; ri < n_rels; ri++) {
                        unroll_one_stack_obj_release(mod, rel_calls[ri],
                                                     stk_user_ptr, rl_init,
                                                     n_entries);
                      }
                      rl_init_eh = rl_init;
                    }
                  }
                  LLVMReplaceAllUsesWith(inst, stk_user_ptr);
                  LLVMInstructionEraseFromParent(inst);
                  if (rl_init_eh)
                    scalarize_stack_obj_eh_tmp_push(mod, stk_user_ptr, 0,
                                                    rl_init_eh, entry_bb);
                  next = LLVMGetNextInstruction(stk_user_ptr);

                  stats.stack_promoted++;
                }
              }
            } else if (callee_name &&
                       strcmp(callee_name, "__zan_itoa_str") == 0 &&
                       LLVMGetNumArgOperands(inst) >= 1) {
              LLVMValueRef itoa64 = LLVMGetNamedFunction(mod, "__zan_itoa64");
              unsigned itoa_n = itoa64 ? LLVMCountParams(itoa64) : 0;
              unsigned str_n = (unsigned)LLVMGetNumArgOperands(inst);
              bool sig_ok = (itoa_n == 3 && str_n == 2) ||
                            (itoa_n == 2 && str_n == 1);
              if (itoa64 && sig_ok) {
                stats.objects_analyzed++;
                if (!check_val_escapes(inst, bb, entry_bb, 0)) {
                  LLVMBuilderRef b_entry = LLVMCreateBuilderInContext(ctx);
                  insert_entry_alloca(b_entry, fn);
                  LLVMValueRef buf_len = LLVMConstInt(i64, 48, 0);
                  LLVMValueRef alloca_buf =
                      LLVMBuildArrayAlloca(b_entry, i8, buf_len, "stk.itoa");
                  LLVMSetAlignment(alloca_buf, 16);
                  LLVMDisposeBuilder(b_entry);

                  LLVMBuilderRef b_inst = LLVMCreateBuilderInContext(ctx);
                  LLVMPositionBuilderBefore(b_inst, inst);
                  /* 12B 字符串头在 [4..15]：len(i32) 在 +4，hdr_word(i64: rc=-1|"ZANS") 在 +8，
                   * 字符数据在 +ZAN_STR_VBASE(+16)。 */
                  LLVMValueRef hdr_off = LLVMConstInt(i64, ZAN_STR_VBASE, 0);
                  LLVMValueRef stk_str = LLVMBuildGEP2(
                      b_inst, i8, alloca_buf, &hdr_off, 1, "stk.s.usr");
                  LLVMValueRef val_arg = LLVMGetOperand(inst, 0);
                  LLVMValueRef call_args[3] = {
                      stk_str, val_arg,
                      itoa_n == 3 ? LLVMGetOperand(inst, 1) : NULL};
                  LLVMValueRef slen = LLVMBuildCall2(
                      b_inst, LLVMGlobalGetValueType(itoa64), itoa64, call_args,
                      itoa_n, "stk.s.len");
                  LLVMSetInstructionCallConv(
                      slen, LLVMGetFunctionCallConv(itoa64));
                  LLVMValueRef len_off = LLVMConstInt(
                      i64, (uint64_t)(ZAN_STR_VBASE + ZAN_STR_LEN_OFF), 0);
                  LLVMValueRef len_ptr = LLVMBuildGEP2(
                      b_inst, i8, alloca_buf, &len_off, 1, "stk.s.lenp");
                  LLVMValueRef len_iptr = LLVMBuildBitCast(
                      b_inst, len_ptr, LLVMPointerType(i32, 0), "stk.s.lenip");
                  LLVMValueRef slen32 =
                      LLVMBuildTrunc(b_inst, slen, i32, "stk.s.len32");
                  LLVMSetAlignment(LLVMBuildStore(b_inst, slen32, len_iptr), 4);
                  LLVMValueRef w1_off = LLVMConstInt(
                      i64, (uint64_t)(ZAN_STR_VBASE + ZAN_HDR_WORD_OFF), 0);
                  LLVMValueRef hdr_ptr = LLVMBuildGEP2(
                      b_inst, i8, alloca_buf, &w1_off, 1, "stk.s.hdrp");
                  LLVMValueRef hdr_iptr = LLVMBuildBitCast(
                      b_inst, hdr_ptr, LLVMPointerType(i64, 0), "stk.s.hdrip");
                  LLVMSetAlignment(
                      LLVMBuildStore(b_inst,
                                     LLVMConstInt(i64, ZAN_STR_LIT_W1, 0),
                                     hdr_iptr),
                      8);
                  LLVMValueRef nul_p = LLVMBuildGEP2(
                      b_inst, i8, stk_str, &slen, 1, "stk.s.nulp");
                  LLVMBuildStore(b_inst, LLVMConstInt(i8, 0, 0), nul_p);
                  LLVMDisposeBuilder(b_inst);

                  clear_escape_user_tail_calls(inst, 0);
                  replace_known_str_len_calls(inst, slen, 0);
                  erase_stack_obj_arc_calls(inst, true, 0);
                  LLVMReplaceAllUsesWith(inst, stk_str);
                  LLVMInstructionEraseFromParent(inst);

                  stats.stack_promoted++;
                }
              }
            } else if (callee_name &&
                       strcmp(callee_name, "zan_rt_str_alloc") == 0 &&
                       LLVMGetNumArgOperands(inst) >= 1) {
              stats.objects_analyzed++;
              LLVMValueRef size_val = LLVMGetOperand(inst, 0);
              uint64_t max_sz = val_max_u64(size_val, 0);
              if (max_sz <= 256) {
                uint64_t obj_sz = max_sz < 16 ? 16 : ((max_sz + 15) & ~UINT64_C(15));
                if (!check_val_escapes(inst, bb, entry_bb, 0)) {
                  LLVMBuilderRef b_entry = LLVMCreateBuilderInContext(ctx);
                  insert_entry_alloca(b_entry, fn);
                  LLVMValueRef total_val =
                      LLVMConstInt(i64, obj_sz + ZAN_STR_VBASE, 0);
                  LLVMValueRef alloca_buf =
                      LLVMBuildArrayAlloca(b_entry, i8, total_val, "stk.sraw");
                  LLVMSetAlignment(alloca_buf, 16);
                  LLVMDisposeBuilder(b_entry);

                  LLVMBuilderRef b_inst = LLVMCreateBuilderInContext(ctx);
                  LLVMPositionBuilderBefore(b_inst, inst);
                  LLVMValueRef len_off = LLVMConstInt(
                      i64, (uint64_t)(ZAN_STR_VBASE + ZAN_STR_LEN_OFF), 0);
                  LLVMValueRef len_ptr = LLVMBuildGEP2(
                      b_inst, i8, alloca_buf, &len_off, 1, "stk.s.lenp");
                  LLVMValueRef len_iptr = LLVMBuildBitCast(
                      b_inst, len_ptr, LLVMPointerType(i32, 0), "stk.s.lenip");
                  LLVMSetAlignment(
                      LLVMBuildStore(b_inst,
                                     LLVMConstInt(i32, ZAN_STR_LEN_UNKNOWN, 0),
                                     len_iptr),
                      4);
                  LLVMValueRef w1_off = LLVMConstInt(
                      i64, (uint64_t)(ZAN_STR_VBASE + ZAN_HDR_WORD_OFF), 0);
                  LLVMValueRef hdr_ptr = LLVMBuildGEP2(
                      b_inst, i8, alloca_buf, &w1_off, 1, "stk.s.hdrp");
                  LLVMValueRef hdr_iptr = LLVMBuildBitCast(
                      b_inst, hdr_ptr, LLVMPointerType(i64, 0), "stk.s.hdrip");
                  LLVMSetAlignment(
                      LLVMBuildStore(b_inst,
                                     LLVMConstInt(i64, ZAN_STR_LIT_W1, 0),
                                     hdr_iptr),
                      8);
                  LLVMValueRef hdr_off = LLVMConstInt(i64, ZAN_STR_VBASE, 0);
                  LLVMValueRef stk_str = LLVMBuildGEP2(
                      b_inst, i8, alloca_buf, &hdr_off, 1, "stk.s.usr");
                  LLVMDisposeBuilder(b_inst);

                  clear_escape_user_tail_calls(inst, 0);
                  erase_stack_obj_arc_calls(inst, true, 0);
                  LLVMReplaceAllUsesWith(inst, stk_str);
                  LLVMInstructionEraseFromParent(inst);

                  stats.stack_promoted++;
                }
              } else if (dyn_sso_count < 8 &&
                         !check_val_escapes(inst, bb, entry_bb, 0)) {
                /* 动态尺寸非逃逸短串 SSO 快路径：<=256B 走入口栈缓冲（rc=0xffffffff 免疫释放），
                 * >256B 回退 zan_rt_str_alloc，并保留原 zan_rt_str_release 以正确释放堆回退。 */
                LLVMBasicBlockRef join_bb =
                    zan_llvm_split_bb(bb, inst, "sso.join");
                if (join_bb) {
                  dyn_sso_count++;
                  LLVMBuilderRef b_entry = LLVMCreateBuilderInContext(ctx);
                  insert_entry_alloca(b_entry, fn);
                  LLVMValueRef total_val =
                      LLVMConstInt(i64, 256 + ZAN_STR_VBASE, 0);
                  LLVMValueRef alloca_buf =
                      LLVMBuildArrayAlloca(b_entry, i8, total_val, "stk.sso");
                  LLVMSetAlignment(alloca_buf, 16);
                  LLVMDisposeBuilder(b_entry);

                  LLVMValueRef old_br = LLVMGetBasicBlockTerminator(bb);
                  if (old_br)
                    LLVMInstructionEraseFromParent(old_br);

                  LLVMBasicBlockRef fast_bb =
                      LLVMInsertBasicBlockInContext(ctx, join_bb, "sso.fast");
                  LLVMBasicBlockRef heap_bb =
                      LLVMInsertBasicBlockInContext(ctx, join_bb, "sso.heap");

                  LLVMBuilderRef b_br = LLVMCreateBuilderInContext(ctx);
                  LLVMPositionBuilderAtEnd(b_br, bb);
                  LLVMValueRef hdr_off = LLVMConstInt(i64, ZAN_STR_VBASE, 0);
                  LLVMValueRef stk_str = LLVMBuildGEP2(
                      b_br, i8, alloca_buf, &hdr_off, 1, "sso.usr");
                  LLVMValueRef is_small = LLVMBuildICmp(
                      b_br, LLVMIntULE, size_val, LLVMConstInt(i64, 256, 0),
                      "sso.small");
                  LLVMBuildCondBr(b_br, is_small, fast_bb, heap_bb);

                  LLVMPositionBuilderAtEnd(b_br, fast_bb);
                  LLVMValueRef len_off = LLVMConstInt(
                      i64, (uint64_t)(ZAN_STR_VBASE + ZAN_STR_LEN_OFF), 0);
                  LLVMValueRef len_ptr = LLVMBuildGEP2(
                      b_br, i8, alloca_buf, &len_off, 1, "sso.lenp");
                  LLVMValueRef len_iptr = LLVMBuildBitCast(
                      b_br, len_ptr, LLVMPointerType(i32, 0), "sso.lenip");
                  LLVMSetAlignment(
                      LLVMBuildStore(b_br,
                                     LLVMConstInt(i32, ZAN_STR_LEN_UNKNOWN, 0),
                                     len_iptr),
                      4);
                  LLVMValueRef w1_off = LLVMConstInt(
                      i64, (uint64_t)(ZAN_STR_VBASE + ZAN_HDR_WORD_OFF), 0);
                  LLVMValueRef hdr_ptr = LLVMBuildGEP2(
                      b_br, i8, alloca_buf, &w1_off, 1, "sso.hdrp");
                  LLVMValueRef hdr_iptr = LLVMBuildBitCast(
                      b_br, hdr_ptr, LLVMPointerType(i64, 0), "sso.hdrip");
                  LLVMSetAlignment(
                      LLVMBuildStore(b_br,
                                     LLVMConstInt(i64, ZAN_STR_LIT_W1, 0),
                                     hdr_iptr),
                      8);
                  LLVMBuildBr(b_br, join_bb);

                  LLVMPositionBuilderAtEnd(b_br, heap_bb);
                  LLVMValueRef heap_str = LLVMBuildCall2(
                      b_br, LLVMGlobalGetValueType(callee), callee, &size_val,
                      1, "sso.heap");
                  LLVMSetInstructionCallConv(
                      heap_str, LLVMGetInstructionCallConv(inst));
                  LLVMBuildBr(b_br, join_bb);

                  LLVMPositionBuilderBefore(b_br, inst);
                  LLVMValueRef sso_phi = LLVMBuildPhi(
                      b_br, LLVMPointerType(i8, 0), "sso.res");
                  LLVMValueRef in_vals[2] = {stk_str, heap_str};
                  LLVMBasicBlockRef in_bbs[2] = {fast_bb, heap_bb};
                  LLVMAddIncoming(sso_phi, in_vals, in_bbs, 2);
                  LLVMDisposeBuilder(b_br);

                  clear_escape_user_tail_calls(inst, 0);
                  LLVMReplaceAllUsesWith(inst, sso_phi);
                  LLVMInstructionEraseFromParent(inst);

                  /* 对 stk.sso 快路径跳过 zan_rt_str_release 原子探测：仅在 sso_phi != stk_str 时释放 */
                  LLVMValueRef rel_calls[8];
                  int nrel = 0;
                  for (LLVMUseRef ru = LLVMGetFirstUse(sso_phi);
                       ru && nrel < 8; ru = LLVMGetNextUse(ru)) {
                    LLVMValueRef u = LLVMGetUser(ru);
                    if (u && get_arc_call_kind(u) == ARC_RELEASE_STR &&
                        get_arc_operand(u) == sso_phi) {
                      LLVMBasicBlockRef ubb = LLVMGetInstructionParent(u);
                      if (ubb != fast_bb && ubb != heap_bb)
                        rel_calls[nrel++] = u;
                    }
                  }
                  for (int ri = 0; ri < nrel; ri++) {
                    LLVMValueRef rc = rel_calls[ri];
                    LLVMBasicBlockRef rbb = LLVMGetInstructionParent(rc);
                    LLVMValueRef rcallee = LLVMGetCalledValue(rc);
                    unsigned rcc = LLVMGetInstructionCallConv(rc);
                    if (rc == next)
                      next = LLVMGetNextInstruction(rc);
                    LLVMBasicBlockRef rjoin =
                        zan_llvm_split_bb(rbb, rc, "sso.rel.join");
                    if (!rjoin)
                      continue;
                    if (rbb == join_bb && rc == LLVMGetFirstInstruction(rjoin) &&
                        next == LLVMGetNextInstruction(rc))
                      join_bb = rjoin;
                    LLVMValueRef rterm = LLVMGetBasicBlockTerminator(rbb);
                    if (rterm)
                      LLVMInstructionEraseFromParent(rterm);
                    LLVMBasicBlockRef rheap = LLVMInsertBasicBlockInContext(
                        ctx, rjoin, "sso.rel.heap");
                    LLVMBuilderRef br2 = LLVMCreateBuilderInContext(ctx);
                    LLVMPositionBuilderAtEnd(br2, rbb);
                    LLVMValueRef need_rel = LLVMBuildICmp(
                        br2, LLVMIntNE, sso_phi, stk_str, "sso.needrel");
                    LLVMBuildCondBr(br2, need_rel, rheap, rjoin);
                    LLVMPositionBuilderAtEnd(br2, rheap);
                    LLVMValueRef rcall = LLVMBuildCall2(
                        br2, LLVMGlobalGetValueType(rcallee), rcallee,
                        &sso_phi, 1, "");
                    LLVMSetInstructionCallConv(rcall, rcc);
                    LLVMBuildBr(br2, rjoin);
                    LLVMDisposeBuilder(br2);
                    LLVMInstructionEraseFromParent(rc);
                  }

                  bb = join_bb;
                  stats.stack_promoted++;
                }
              }
            }
          }
          inst = next;
        }
        bb = LLVMGetNextBasicBlock(bb);
      }
    }
    fn = LLVMGetNextFunction(fn);
  }
  return stats;
}

/* ===================== Late ARC pass: pairs exposed by inlining =====================
 * The early zan_opt_arc only sees a retain and its release when both sit in
 * one function before inlining. The common shape -- a callee returns +1
 * (`Make()` retains a field), the caller uses it as a temporary and releases
 * it -- only meets after LLVM inlines the callee, and by then retain/release
 * are themselves inlined atomics nobody can match. Keeping the ARC, allocation,
 * and temp-stack helpers out of line through the main pipeline lets both the
 * post-inline Zan passes (escape/ARC/eh_tmp) and the late ARC passes cancel
 * cross-block/region pairs before the helpers are inlined and cleaned up.
 * ZAN_NO_LATE_ARC=1 disables the late ARC pair passes (A/B). */
static unsigned late_attr_kind(const char *name) {
  return LLVMGetEnumAttributeKindForName(name, strlen(name));
}

static const char *late_callee_name(LLVMValueRef call) {
  LLVMValueRef callee = LLVMGetCalledValue(call);
  if (!callee || !LLVMIsAFunction(callee))
    return NULL;
  return LLVMGetValueName(callee);
}

static bool late_call_nounwind(LLVMValueRef call) {
  unsigned k = late_attr_kind("nounwind");
  if (LLVMGetCallSiteEnumAttribute(call, LLVMAttributeFunctionIndex, k))
    return true;
  LLVMValueRef callee = LLVMGetCalledValue(call);
  return callee && LLVMIsAFunction(callee) &&
         LLVMGetEnumAttributeAtIndex(callee, LLVMAttributeFunctionIndex, k);
}

/* x read from shared memory with a volatile or atomic load is lock-free
 * publication: another thread may swap the slot and drop the old object at
 * any moment, so the retain is the only thing keeping x alive. Never cancel
 * its pair. */
static bool late_obj_from_sync_load(LLVMValueRef obj) {
  LLVMValueRef v = strip_pointer_casts(obj);
  if (!v || !LLVMIsALoadInst(v))
    return false;
  return LLVMGetVolatile(v) || LLVMGetOrdering(v) != LLVMAtomicOrderingNotAtomic;
}

#define LATE_ARC_WINDOW 64
static bool late_window_ok(LLVMValueRef c, LLVMValueRef obj) {
  zan_arc_call_kind_t k = get_arc_call_kind(c);
  if (k == ARC_RELEASE_OBJ || k == ARC_RELEASE_STR)
    return false;
  /* Storing x itself is the ownership transfer the pair exists for
   * (`this.l = a` inlined from a constructor: retain(a); store a; ...;
   * the caller's release(a) of its temporary). The window already admits
   * no release and no call that could run code, so nothing can drop the
   * stored reference before the release; the store's slot simply inherits
   * the temporary's +1. */
  if (LLVMGetInstructionOpcode(c) == LLVMStore &&
      strip_pointer_casts(LLVMGetOperand(c, 0)) == obj) {
    LLVMValueRef dst = strip_pointer_casts(LLVMGetOperand(c, 1));
    return dst != obj;
  }
  return is_safe_arc_intermediate(c, obj);
}

static bool is_nullable_arc_helper(const char *cn) {
  return cn && (strcmp(cn, "__zan_retain_obj") == 0 ||
                strcmp(cn, "__zan_release_obj") == 0 ||
                strcmp(cn, "__zan_retain_clo") == 0 ||
                strcmp(cn, "__zan_release_clo") == 0 ||
                strcmp(cn, "zan_rt_arr_retain") == 0 ||
                strcmp(cn, "zan_rt_arr_release") == 0);
}

/* Pass 0: retain/release of a constant null is a no-op (inlining a
 * constructor `this.l = null`, or `old` folded to null on a fresh object);
 * left in place it closes every ARC window around it. */
static int late_drop_null_arc(LLVMValueRef fn) {
  int dropped = 0;
  for (LLVMBasicBlockRef bb = LLVMGetFirstBasicBlock(fn); bb;
       bb = LLVMGetNextBasicBlock(bb)) {
    LLVMValueRef inst = LLVMGetFirstInstruction(bb);
    while (inst) {
      LLVMValueRef next = LLVMGetNextInstruction(inst);
      if (is_noop_closure_arc_call(inst)) {
        LLVMInstructionEraseFromParent(inst);
        dropped++;
      } else if (get_arc_call_kind(inst) != ARC_NONE) {
        LLVMValueRef v = get_arc_operand(inst);
        if (v && LLVMIsAConstantPointerNull(v)) {
          LLVMInstructionEraseFromParent(inst);
          dropped++;
        }
      } else if (LLVMGetInstructionOpcode(inst) == LLVMCall &&
                 LLVMGetNumArgOperands(inst) == 1 &&
                 is_nullable_arc_helper(late_callee_name(inst))) {
        LLVMValueRef v = strip_pointer_casts(LLVMGetOperand(inst, 0));
        if (v && LLVMIsAConstantPointerNull(v)) {
          LLVMInstructionEraseFromParent(inst);
          dropped++;
        }
      }
      inst = next;
    }
  }
  return dropped;
}

/* Pass 1: drop push(v)/pop pairs whose window cannot unwind. */
static int late_drop_tmp_pairs(LLVMValueRef fn) {
  int dropped = 0;
  for (LLVMBasicBlockRef bb = LLVMGetFirstBasicBlock(fn); bb;
       bb = LLVMGetNextBasicBlock(bb)) {
    LLVMValueRef inst = LLVMGetFirstInstruction(bb);
    while (inst) {
      LLVMValueRef next = LLVMGetNextInstruction(inst);
      const char *n = LLVMGetInstructionOpcode(inst) == LLVMCall
                          ? late_callee_name(inst)
                          : NULL;
      if (is_eh_tmp_push_name(n)) {
        LLVMValueRef pop = NULL;
        for (LLVMValueRef c = next; c && !LLVMIsATerminatorInst(c);
             c = LLVMGetNextInstruction(c)) {
          if (LLVMGetInstructionOpcode(c) != LLVMCall)
            continue;
          const char *cn = late_callee_name(c);
          if (cn && strcmp(cn, "__zan_eh_tmp_pop") == 0) {
            pop = c;
            break;
          }
          if (cn && strncmp(cn, "__zan_eh_", 9) == 0)
            break;
          if (!late_call_nounwind(c))
            break;
        }
        if (pop) {
          if (next == pop)
            next = LLVMGetNextInstruction(pop);
          LLVMInstructionEraseFromParent(pop);
          LLVMInstructionEraseFromParent(inst);
          dropped++;
        }
      }
      inst = next;
    }
  }
  return dropped;
}

/* Pass 1b: a function that nothing can unwind into or out of never has its
 * temp-stack entries read. */
static int late_drop_dead_tmp(LLVMValueRef fn) {
  if (!LLVMGetEnumAttributeAtIndex(fn, LLVMAttributeFunctionIndex,
                                   late_attr_kind("nounwind")))
    return 0;
  int n = 0;
  for (LLVMBasicBlockRef bb = LLVMGetFirstBasicBlock(fn); bb;
       bb = LLVMGetNextBasicBlock(bb)) {
    for (LLVMValueRef inst = LLVMGetFirstInstruction(bb); inst;
         inst = LLVMGetNextInstruction(inst)) {
      LLVMOpcode op = LLVMGetInstructionOpcode(inst);
      if (op == LLVMInvoke || op == LLVMLandingPad || op == LLVMResume)
        return 0;
      if (op != LLVMCall)
        continue;
      const char *cn = late_callee_name(inst);
      if (!cn)
        continue;
      if (strcmp(cn, "__zan_eh_tmp_unwind") == 0)
        return 0;
      if (is_eh_tmp_push_name(cn) || strcmp(cn, "__zan_eh_tmp_pop") == 0)
        n++;
    }
  }
  if (n == 0)
    return 0;
  int dropped = 0;
  for (LLVMBasicBlockRef bb = LLVMGetFirstBasicBlock(fn); bb;
       bb = LLVMGetNextBasicBlock(bb)) {
    LLVMValueRef inst = LLVMGetFirstInstruction(bb);
    while (inst) {
      LLVMValueRef next = LLVMGetNextInstruction(inst);
      const char *cn = LLVMGetInstructionOpcode(inst) == LLVMCall
                           ? late_callee_name(inst)
                           : NULL;
      if (is_eh_tmp_push_name(cn) || (cn && strcmp(cn, "__zan_eh_tmp_pop") == 0)) {
        LLVMInstructionEraseFromParent(inst);
        dropped++;
      }
      inst = next;
    }
  }
  return dropped / 2;
}

/* Pass 1c: fold loads from a freshly zeroed allocation. */
static LLVMValueRef late_fresh_root(LLVMValueRef p, long long *off) {
  long long o = 0;
  for (int d = 0; d < 8 && p; d++) {
    p = strip_pointer_casts(p);
    if (LLVMIsAGetElementPtrInst(p) && LLVMGetNumOperands(p) == 2 &&
        LLVMGetGEPSourceElementType(p) ==
            LLVMInt8TypeInContext(LLVMGetTypeContext(LLVMTypeOf(p)))) {
      LLVMValueRef idx = LLVMGetOperand(p, 1);
      if (!LLVMIsAConstantInt(idx))
        return NULL;
      o += LLVMConstIntGetSExtValue(idx);
      p = LLVMGetOperand(p, 0);
      continue;
    }
    if (LLVMIsAAllocaInst(p)) {
      *off = o;
      return p;
    }
    if (LLVMIsACallInst(p)) {
      const char *n = late_callee_name(p);
      if (n && (strcmp(n, "malloc") == 0 || strcmp(n, "zan_mem_malloc") == 0 ||
                strcmp(n, "zan_mem_obj_malloc") == 0)) {
        *off = o;
        return p;
      }
    }
    return NULL;
  }
  return NULL;
}

static bool late_value_predates(LLVMValueRef v, LLVMValueRef root) {
  if (LLVMIsAArgument(v) || LLVMIsAConstant(v))
    return true;
  if (!LLVMIsAInstruction(v) ||
      LLVMGetInstructionParent(v) != LLVMGetInstructionParent(root))
    return false;
  for (LLVMValueRef i = LLVMGetPreviousInstruction(root); i;
       i = LLVMGetPreviousInstruction(i))
    if (i == v)
      return true;
  return false;
}

static unsigned long long late_store_size(LLVMTypeRef t) {
  switch (LLVMGetTypeKind(t)) {
  case LLVMPointerTypeKind:
  case LLVMDoubleTypeKind:
    return 8;
  case LLVMFloatTypeKind:
    return 4;
  case LLVMIntegerTypeKind:
    return (LLVMGetIntTypeWidth(t) + 7) / 8;
  default:
    return 0;
  }
}

static int late_fold_fresh_loads(LLVMValueRef fn) {
  int folded = 0;
  for (LLVMBasicBlockRef bb = LLVMGetFirstBasicBlock(fn); bb;
       bb = LLVMGetNextBasicBlock(bb)) {
    LLVMValueRef inst = LLVMGetFirstInstruction(bb);
    while (inst) {
      LLVMValueRef next = LLVMGetNextInstruction(inst);
      long long loff = 0;
      unsigned long long lsz = 0;
      LLVMValueRef root = NULL;
      if (LLVMIsALoadInst(inst) && !LLVMGetVolatile(inst) &&
          LLVMGetOrdering(inst) == LLVMAtomicOrderingNotAtomic &&
          (lsz = late_store_size(LLVMTypeOf(inst))) != 0)
        root = late_fresh_root(LLVMGetOperand(inst, 0), &loff);
      for (LLVMValueRef c = root ? LLVMGetPreviousInstruction(inst) : NULL; c;
           c = LLVMGetPreviousInstruction(c)) {
        if (LLVMIsAStoreInst(c)) {
          long long soff = 0;
          LLVMValueRef sr = late_fresh_root(LLVMGetOperand(c, 1), &soff);
          unsigned long long ssz =
              late_store_size(LLVMTypeOf(LLVMGetOperand(c, 0)));
          if (sr != root || !ssz || LLVMGetVolatile(c))
            break;
          if (soff < loff + (long long)lsz && loff < soff + (long long)ssz)
            break;
          continue;
        }
        if (LLVMIsACallInst(c)) {
          const char *n = late_callee_name(c);
          if (n && strncmp(n, "llvm.memset.", 12) == 0) {
            long long moff = 0;
            LLVMValueRef mr = late_fresh_root(LLVMGetOperand(c, 0), &moff);
            LLVMValueRef val = LLVMGetOperand(c, 1), len = LLVMGetOperand(c, 2);
            if (mr == root && LLVMIsAConstantInt(val) &&
                LLVMConstIntGetZExtValue(val) == 0 && LLVMIsAConstantInt(len) &&
                moff <= loff &&
                loff + (long long)lsz <=
                    moff + (long long)LLVMConstIntGetZExtValue(len)) {
              LLVMReplaceAllUsesWith(inst, LLVMConstNull(LLVMTypeOf(inst)));
              LLVMInstructionEraseFromParent(inst);
              folded++;
            }
            break;
          }
          zan_arc_call_kind_t k = get_arc_call_kind(c);
          if ((k == ARC_RETAIN_OBJ || k == ARC_RETAIN_STR) &&
              ((LLVMIsAAllocaInst(root) && loff >= 16) ||
               late_value_predates(get_arc_operand(c), root)))
            continue;
          if (n && strncmp(n, "llvm.lifetime.", 14) == 0)
            continue;
          break;
        }
        if (c == root)
          break;
        LLVMOpcode op = LLVMGetInstructionOpcode(c);
        if (op == LLVMAtomicRMW || op == LLVMAtomicCmpXchg || op == LLVMFence ||
            op == LLVMInvoke || op == LLVMCallBr)
          break;
      }
      inst = next;
    }
  }
  return folded;
}

/* Pass 2: cancel retain(x) ... release(x) inside one block. */
static int late_drop_arc_pairs(LLVMValueRef fn) {
  int dropped = 0;
  for (LLVMBasicBlockRef bb = LLVMGetFirstBasicBlock(fn); bb;
       bb = LLVMGetNextBasicBlock(bb)) {
    LLVMValueRef inst = LLVMGetFirstInstruction(bb);
    while (inst) {
      LLVMValueRef next = LLVMGetNextInstruction(inst);
      zan_arc_call_kind_t k = get_arc_call_kind(inst);
      if (k == ARC_RETAIN_OBJ || k == ARC_RETAIN_STR) {
        zan_arc_call_kind_t want =
            k == ARC_RETAIN_OBJ ? ARC_RELEASE_OBJ : ARC_RELEASE_STR;
        LLVMValueRef obj = get_arc_operand(inst);
        if (late_obj_from_sync_load(obj)) {
          inst = next;
          continue;
        }
        LLVMValueRef rel = NULL;
        int steps = 0;
        for (LLVMValueRef c = next; c && steps < LATE_ARC_WINDOW;
             c = LLVMGetNextInstruction(c), steps++) {
          zan_arc_call_kind_t ck = get_arc_call_kind(c);
          if (ck == want && are_same_arc_object(get_arc_operand(c), obj)) {
            rel = c;
            break;
          }
          if (!late_window_ok(c, obj))
            break;
        }
        if (rel) {
          if (next == rel)
            next = LLVMGetNextInstruction(rel);
          LLVMInstructionEraseFromParent(rel);
          LLVMInstructionEraseFromParent(inst);
          dropped++;
        }
      }
      inst = next;
    }
  }
  return dropped;
}

/* Pass 2b: retain(x) at the end of block B, release in a successor S. */
static LLVMValueRef late_first_non_phi(LLVMBasicBlockRef bb) {
  LLVMValueRef i = LLVMGetFirstInstruction(bb);
  while (i && LLVMIsAPHINode(i))
    i = LLVMGetNextInstruction(i);
  return i;
}

static LLVMValueRef late_phi_in(LLVMValueRef phi, LLVMBasicBlockRef from) {
  unsigned n = LLVMCountIncoming(phi);
  for (unsigned i = 0; i < n; i++)
    if (LLVMGetIncomingBlock(phi, i) == from)
      return LLVMGetIncomingValue(phi, i);
  return NULL;
}

static bool late_try_cross(LLVMBuilderRef b, LLVMValueRef retain,
                           shrink_map_t *preds) {
  LLVMBasicBlockRef bb = LLVMGetInstructionParent(retain);
  LLVMValueRef obj = get_arc_operand(retain);
  if (late_obj_from_sync_load(obj))
    return false;
  zan_arc_call_kind_t want = get_arc_call_kind(retain) == ARC_RETAIN_OBJ
                                 ? ARC_RELEASE_OBJ
                                 : ARC_RELEASE_STR;
  LLVMValueRef term = LLVMGetBasicBlockTerminator(bb);
#if ZAN_LLVM_MAJOR >= 23
  if (!term || (LLVMGetInstructionOpcode(term) != LLVMUncondBr &&
                LLVMGetInstructionOpcode(term) != LLVMCondBr))
    return false;
#else
  if (!term || LLVMGetInstructionOpcode(term) != LLVMBr)
    return false;
#endif
  int steps = 0;
  for (LLVMValueRef c = LLVMGetNextInstruction(retain); c && c != term;
       c = LLVMGetNextInstruction(c))
    if (++steps > LATE_ARC_WINDOW || !late_window_ok(c, obj))
      return false;
  unsigned ns = LLVMGetNumSuccessors(term);
  if (ns < 1 || ns > 2)
    return false;
  if (ns == 2 && LLVMGetSuccessor(term, 0) == LLVMGetSuccessor(term, 1))
    return false;
  LLVMBasicBlockRef s_bb = NULL, other = NULL;
  LLVMValueRef rel = NULL, rel_phi = NULL;
  for (unsigned si = 0; si < ns; si++) {
    LLVMBasicBlockRef sb = LLVMGetSuccessor(term, si);
    if (s_bb) {
      other = sb;
      continue;
    }
    int sw = 0;
    for (LLVMValueRef c = late_first_non_phi(sb); c && sw < LATE_ARC_WINDOW;
         c = LLVMGetNextInstruction(c), sw++) {
      if (get_arc_call_kind(c) == want) {
        LLVMValueRef v = get_arc_operand(c);
        LLVMValueRef in =
            LLVMIsAPHINode(v) && LLVMGetInstructionParent(v) == sb
                ? late_phi_in(v, bb)
                : NULL;
        int np = *shrink_map_slot(preds, LLVMBasicBlockAsValue(sb), NULL);
        bool via_other = false;
        if (np == 2 && ns == 2) {
          LLVMBasicBlockRef t = LLVMGetSuccessor(term, si == 0 ? 1 : 0);
          LLVMValueRef tt = LLVMGetBasicBlockTerminator(t);
          via_other =
              tt && LLVMGetNumSuccessors(tt) == 1 &&
              LLVMGetSuccessor(tt, 0) == sb &&
              *shrink_map_slot(preds, LLVMBasicBlockAsValue(t), NULL) == 1;
        }
        if (in && are_same_arc_object(in, obj)) {
          rel = c;
          rel_phi = v;
          s_bb = sb;
        } else if (are_same_arc_object(v, obj) && (np == 1 || via_other)) {
          rel = c;
          rel_phi = np == 1 ? NULL : v;
          s_bb = sb;
        }
        break;
      }
      if (!is_safe_arc_intermediate(c, obj))
        break;
      if (get_arc_call_kind(c) != ARC_NONE)
        break;
    }
    if (!s_bb)
      other = sb;
  }
  if (!s_bb)
    return false;
  if (other) {
    if (*shrink_map_slot(preds, LLVMBasicBlockAsValue(other), NULL) != 1)
      return false;
    if (LLVMIsAPHINode(LLVMGetFirstInstruction(other)))
      return false;
  }
  if (rel_phi) {
    LLVMPositionBuilderBefore(b, LLVMGetFirstInstruction(s_bb));
    LLVMValueRef np = LLVMBuildPhi(b, LLVMTypeOf(rel_phi), "late.arc.rel");
    if (LLVMIsAPHINode(rel_phi) && LLVMGetInstructionParent(rel_phi) == s_bb) {
      unsigned n = LLVMCountIncoming(rel_phi);
      for (unsigned i = 0; i < n; i++) {
        LLVMBasicBlockRef ib = LLVMGetIncomingBlock(rel_phi, i);
        LLVMValueRef iv = ib == bb ? LLVMConstNull(LLVMTypeOf(rel_phi))
                                   : LLVMGetIncomingValue(rel_phi, i);
        LLVMAddIncoming(np, &iv, &ib, 1);
      }
    } else {
      LLVMValueRef iv[2] = {LLVMConstNull(LLVMTypeOf(rel_phi)), rel_phi};
      LLVMBasicBlockRef ib[2] = {bb, other};
      LLVMAddIncoming(np, iv, ib, 2);
    }
    LLVMSetOperand(rel, 0, np);
  } else {
    LLVMInstructionEraseFromParent(rel);
  }
  if (other) {
    LLVMPositionBuilderBefore(b, LLVMGetFirstInstruction(other));
    LLVMValueRef again = LLVMInstructionClone(retain);
    LLVMInsertIntoBuilder(b, again);
  }
  LLVMInstructionEraseFromParent(retain);
  return true;
}

static int late_drop_cross_pairs(LLVMValueRef fn) {
  unsigned nblocks = LLVMCountBasicBlocks(fn);
  if (nblocks < 2)
    return 0;
  shrink_map_t preds;
  if (!shrink_map_init(&preds, nblocks))
    return 0;
  for (LLVMBasicBlockRef bb = LLVMGetFirstBasicBlock(fn); bb;
       bb = LLVMGetNextBasicBlock(bb)) {
    LLVMValueRef term = LLVMGetBasicBlockTerminator(bb);
    if (!term)
      continue;
    unsigned ns = LLVMGetNumSuccessors(term);
    for (unsigned i = 0; i < ns; i++)
      (*shrink_map_slot(&preds, LLVMBasicBlockAsValue(LLVMGetSuccessor(term, i)),
                        NULL))++;
  }
  LLVMBuilderRef b =
      LLVMCreateBuilderInContext(LLVMGetModuleContext(LLVMGetGlobalParent(fn)));
  int dropped = 0;
  for (LLVMBasicBlockRef bb = LLVMGetFirstBasicBlock(fn); bb;
       bb = LLVMGetNextBasicBlock(bb)) {
    LLVMValueRef last = NULL;
    for (LLVMValueRef c = LLVMGetFirstInstruction(bb); c;
         c = LLVMGetNextInstruction(c)) {
      zan_arc_call_kind_t k = get_arc_call_kind(c);
      if (k == ARC_RETAIN_OBJ || k == ARC_RETAIN_STR)
        last = c;
    }
    if (last && late_try_cross(b, last, &preds))
      dropped++;
  }
  LLVMDisposeBuilder(b);
  shrink_map_free(&preds);
  return dropped;
}

/* Pass 2c: retain(x) whose releases lie further away, across a loop. */
#define LATE_REGION_BLOCKS 64
#define LATE_REGION_INSTS 4096
#define LATE_REGION_COMPS 8

typedef struct {
  LLVMBasicBlockRef blocks[LATE_REGION_BLOCKS];
  int nblocks;
  LLVMValueRef rels[LATE_REGION_BLOCKS];
  int nrels;
  LLVMValueRef comps[LATE_REGION_COMPS];
  int ncomps;
  bool cont[LATE_REGION_BLOCKS];
  int insts;
} late_region_t;

static int late_region_index(late_region_t *r, LLVMBasicBlockRef bb) {
  for (int i = 0; i < r->nblocks; i++)
    if (r->blocks[i] == bb)
      return i;
  return -1;
}

static bool late_region_comp(late_region_t *r, LLVMValueRef c) {
  if (r->ncomps >= LATE_REGION_COMPS)
    return false;
  r->comps[r->ncomps++] = c;
  return true;
}

static bool late_region_scan(late_region_t *r, LLVMBasicBlockRef bb,
                             LLVMValueRef start, LLVMValueRef obj,
                             zan_arc_call_kind_t want) {
  for (LLVMValueRef c = start; c; c = LLVMGetNextInstruction(c)) {
    if (++r->insts > LATE_REGION_INSTS)
      return false;
    zan_arc_call_kind_t ck = get_arc_call_kind(c);
    if (ck == want && are_same_arc_object(get_arc_operand(c), obj)) {
      if (r->nrels >= LATE_REGION_BLOCKS)
        return false;
      r->rels[r->nrels++] = c;
      return true;
    }
    if (LLVMIsATerminatorInst(c)) {
      LLVMOpcode op = LLVMGetInstructionOpcode(c);
#if ZAN_LLVM_MAJOR >= 23
      bool branch = op == LLVMUncondBr || op == LLVMCondBr || op == LLVMSwitch;
#else
      bool branch = op == LLVMBr || op == LLVMSwitch;
#endif
      if (!branch)
        return late_region_comp(r, c);
      int self = late_region_index(r, bb);
      if (self >= 0)
        r->cont[self] = true;
      unsigned ns = LLVMGetNumSuccessors(c);
      for (unsigned i = 0; i < ns; i++) {
        LLVMBasicBlockRef sb = LLVMGetSuccessor(c, i);
        if (sb == r->blocks[0])
          return false;
        if (late_region_index(r, sb) >= 0)
          continue;
        if (r->nblocks >= LATE_REGION_BLOCKS)
          return false;
        r->blocks[r->nblocks++] = sb;
      }
      return true;
    }
    if (LLVMIsAPHINode(c))
      continue;
    if (!late_window_ok(c, obj))
      return late_region_comp(r, c);
    if (LLVMIsAStoreInst(c) &&
        LLVMGetTypeKind(LLVMTypeOf(LLVMGetOperand(c, 0))) ==
            LLVMPointerTypeKind)
      return late_region_comp(r, c);
  }
  return false;
}

static bool late_try_region(LLVMValueRef retain, shrink_map_t *preds) {
  LLVMValueRef obj = get_arc_operand(retain);
  if (late_obj_from_sync_load(obj))
    return false;
  zan_arc_call_kind_t want = get_arc_call_kind(retain) == ARC_RETAIN_OBJ
                                 ? ARC_RELEASE_OBJ
                                 : ARC_RELEASE_STR;
  late_region_t r;
  memset(&r, 0, sizeof(r));
  r.blocks[r.nblocks++] = LLVMGetInstructionParent(retain);
  if (!late_region_scan(&r, r.blocks[0], LLVMGetNextInstruction(retain), obj,
                        want))
    return false;
  for (int bi = 1; bi < r.nblocks; bi++)
    if (!late_region_scan(&r, r.blocks[bi],
                          LLVMGetFirstInstruction(r.blocks[bi]), obj, want))
      return false;
  if (r.nrels == 0 || r.nblocks < 2)
    return false;
  for (int bi = 1; bi < r.nblocks; bi++) {
    int inside = 0;
    for (int pj = 0; pj < r.nblocks; pj++) {
      if (!r.cont[pj])
        continue;
      LLVMValueRef t = LLVMGetBasicBlockTerminator(r.blocks[pj]);
      unsigned ns = t ? LLVMGetNumSuccessors(t) : 0;
      for (unsigned k = 0; k < ns; k++)
        if (LLVMGetSuccessor(t, k) == r.blocks[bi])
          inside++;
    }
    if (inside !=
        *shrink_map_slot(preds, LLVMBasicBlockAsValue(r.blocks[bi]), NULL))
      return false;
  }
  if (r.ncomps) {
    LLVMBuilderRef b =
        LLVMCreateBuilderInContext(LLVMGetTypeContext(LLVMTypeOf(retain)));
    for (int i = 0; i < r.ncomps; i++) {
      LLVMPositionBuilderBefore(b, r.comps[i]);
      LLVMInsertIntoBuilder(b, LLVMInstructionClone(retain));
    }
    LLVMDisposeBuilder(b);
  }
  for (int i = 0; i < r.nrels; i++)
    LLVMInstructionEraseFromParent(r.rels[i]);
  LLVMInstructionEraseFromParent(retain);
  return true;
}

static int late_drop_region_pairs(LLVMValueRef fn) {
  unsigned nblocks = LLVMCountBasicBlocks(fn);
  if (nblocks < 3)
    return 0;
  shrink_map_t preds;
  if (!shrink_map_init(&preds, nblocks))
    return 0;
  for (LLVMBasicBlockRef bb = LLVMGetFirstBasicBlock(fn); bb;
       bb = LLVMGetNextBasicBlock(bb)) {
    LLVMValueRef term = LLVMGetBasicBlockTerminator(bb);
    if (!term)
      continue;
    unsigned ns = LLVMGetNumSuccessors(term);
    for (unsigned i = 0; i < ns; i++)
      (*shrink_map_slot(&preds, LLVMBasicBlockAsValue(LLVMGetSuccessor(term, i)),
                        NULL))++;
  }
  int dropped = 0;
  for (LLVMBasicBlockRef bb = LLVMGetFirstBasicBlock(fn); bb;
       bb = LLVMGetNextBasicBlock(bb)) {
    LLVMValueRef c = LLVMGetFirstInstruction(bb);
    while (c) {
      LLVMValueRef next = LLVMGetNextInstruction(c);
      zan_arc_call_kind_t k = get_arc_call_kind(c);
      if ((k == ARC_RETAIN_OBJ || k == ARC_RETAIN_STR) &&
          late_try_region(c, &preds)) {
        dropped++;
        break;
      }
      c = next;
    }
  }
  shrink_map_free(&preds);
  return dropped;
}

static int late_arc_run_passes(LLVMModuleRef mod) {
  int tmp = 0, arc = 0;
  const char *dump = getenv("ZAN_DUMP_LATE_ARC_IR");
  if (dump && dump[0])
    LLVMPrintModuleToFile(mod, dump, NULL);
  for (LLVMValueRef fn = LLVMGetFirstFunction(mod); fn;
       fn = LLVMGetNextFunction(fn)) {
    if (LLVMIsDeclaration(fn))
      continue;
    int ftmp = 0;
    for (int d; (d = late_drop_tmp_pairs(fn)) > 0;)
      ftmp += d;
    ftmp += late_drop_dead_tmp(fn);
    tmp += ftmp;
    late_drop_null_arc(fn);
    while (late_fold_fresh_loads(fn) > 0)
      late_drop_null_arc(fn);
    arc += late_drop_arc_pairs(fn);
    arc += late_drop_cross_pairs(fn);
    arc += late_drop_region_pairs(fn);
  }
  if (getenv("ZAN_LATE_ARC_STATS"))
    fprintf(stderr,
            "late-arc: %d temp push/pop pairs, %d retain/release pairs removed\n",
            tmp, arc);
  return tmp + arc;
}

/* 在主 LLVM O* 管线期间暂时给运行时 ARC/alloc/EH 辅助函数加上 noinline
 * （并临时摘除其原有 alwaysinline，避免 noinline+alwaysinline 冲突），
 * 让用户函数先行内联并暴露出完整逃逸/ARC 配对/常量特征，再在后续清理中放行内联。
 * 注意：default<O*> 中的 DeadArgumentElimination/GlobalDCE 可能重建或删除
 * 函数对象，故仅记录布尔标记，管线结束后必须按名称重新查找，禁止缓存 LLVMValueRef。 */
static const char *const k_rt_defer_inline[] = {
    "zan_rt_alloc",      "zan_rt_str_alloc",        "__zan_itoa_str",
    "zan_rt_retain",     "zan_rt_release",          "zan_rt_release_dyn",
    "zan_rt_str_retain", "zan_rt_str_release",      "__zan_str_len",
    "__zan_str_len_arr", "__zan_eh_state_fast",     "__zan_eh_tmp_push",
    "__zan_eh_tmp_push_obj", "__zan_eh_tmp_pop",    "__zan_retain_obj",
    "__zan_release_obj", "__zan_retain_clo",        "__zan_release_clo",
    "__zan_str_eq",      "__zan_eh_tmp_unwind",     "__zan_dict_find_str",
    "__zan_itoa64",      "zan_rt_weak_load_retain", "__zan_arc_free_obj",
};
enum {
  k_rt_defer_n = 24,
  k_rt_arc_first_idx = 3,
  k_rt_arc_last_idx = 7,
  k_rt_eh_fast_idx = 10,
  k_rt_eh_last_idx = 13,
  k_rt_obj_first_idx = 14,
  k_rt_restore_always_from = 10,
  k_rt_restore_always_to = 13
};

typedef struct {
  bool marked[k_rt_defer_n];
  bool had_always[k_rt_defer_n];
  bool eh_fast_mem_added;
  bool guard_raise_ext;
  unsigned noinline_kind;
  unsigned alwaysinl_kind;
  unsigned memory_kind;
} rt_defer_state_t;

static void rt_defer_outline(LLVMModuleRef mod, rt_defer_state_t *st) {
  memset(st, 0, sizeof(*st));
  LLVMContextRef ctx = LLVMGetModuleContext(mod);
  st->noinline_kind = LLVMGetEnumAttributeKindForName("noinline", 8);
  st->alwaysinl_kind = LLVMGetEnumAttributeKindForName("alwaysinline", 12);
  st->memory_kind = LLVMGetEnumAttributeKindForName("memory", 6);
  if (st->noinline_kind == 0)
    return;
  LLVMAttributeRef noinl_attr =
      LLVMCreateEnumAttribute(ctx, st->noinline_kind, 0);
  for (int i = 0; i < k_rt_defer_n; i++) {
    LLVMValueRef fn = LLVMGetNamedFunction(mod, k_rt_defer_inline[i]);
    if (fn && !LLVMIsDeclaration(fn) &&
        !LLVMGetEnumAttributeAtIndex(
            fn, (LLVMAttributeIndex)LLVMAttributeFunctionIndex,
            st->noinline_kind)) {
      if (st->alwaysinl_kind != 0 &&
          LLVMGetEnumAttributeAtIndex(
              fn, (LLVMAttributeIndex)LLVMAttributeFunctionIndex,
              st->alwaysinl_kind)) {
        st->had_always[i] = true;
        LLVMRemoveEnumAttributeAtIndex(
            fn, (LLVMAttributeIndex)LLVMAttributeFunctionIndex,
            st->alwaysinl_kind);
      }
      LLVMAddAttributeAtIndex(
          fn, (LLVMAttributeIndex)LLVMAttributeFunctionIndex, noinl_attr);
      st->marked[i] = true;
      if (i == k_rt_eh_fast_idx && st->memory_kind != 0 &&
          !LLVMGetEnumAttributeAtIndex(
              fn, (LLVMAttributeIndex)LLVMAttributeFunctionIndex,
              st->memory_kind)) {
        /* 在 __zan_eh_state_fast 延后内联期间，@__zan_eh_self 仅对其自身可见；
         * 临时标注 memory(inaccessiblemem: readwrite) 避免冷路径 rt.bad 里的
         * EH 状态获取破坏热循环的别名分析与 LICM/向量化；放行内联前立即撤回。 */
        LLVMAddAttributeAtIndex(
            fn, (LLVMAttributeIndex)LLVMAttributeFunctionIndex,
            LLVMCreateEnumAttribute(ctx, st->memory_kind, 0x0Cu));
        st->eh_fast_mem_added = true;
      }
    }
  }
  /* 阻止 default<O2> 中的 DeadArgumentElimination 裁掉 __zan_guard_raise 的
   * 常量文件名参数并把 memory(argmem: readwrite, inaccessiblemem: readwrite)
   * 退化扩宽为全内存 memory(readwrite)；主管线结束后立即恢复 internal 链接。 */
  LLVMValueRef gr_fn = LLVMGetNamedFunction(mod, "__zan_guard_raise");
  if (gr_fn && !LLVMIsDeclaration(gr_fn) &&
      LLVMGetLinkage(gr_fn) == LLVMInternalLinkage) {
    LLVMSetLinkage(gr_fn, LLVMExternalLinkage);
    st->guard_raise_ext = true;
  }
}

static void rt_defer_restore_guard(LLVMModuleRef mod, rt_defer_state_t *st) {
  if (!st->guard_raise_ext)
    return;
  LLVMValueRef gr_fn = LLVMGetNamedFunction(mod, "__zan_guard_raise");
  if (gr_fn && !LLVMIsDeclaration(gr_fn))
    LLVMSetLinkage(gr_fn, LLVMInternalLinkage);
  st->guard_raise_ext = false;
}

static bool rt_defer_keep_outlined_for_size(int idx, zan_opt_level_t level) {
  if (level == ZAN_OPT_SIZE_MIN)
    return true;
  if (level == ZAN_OPT_SIZE) {
    return (idx >= k_rt_arc_first_idx && idx <= k_rt_arc_last_idx) ||
           (idx >= k_rt_eh_fast_idx && idx <= k_rt_eh_last_idx) ||
           idx >= k_rt_obj_first_idx;
  }
  return false;
}

static bool rt_defer_restore_attrs(LLVMModuleRef mod, rt_defer_state_t *st,
                                   bool add_default_always,
                                   zan_opt_level_t level) {
  bool unmarked = false;
  LLVMContextRef ctx = LLVMGetModuleContext(mod);
  for (int i = 0; i < k_rt_defer_n; i++) {
    if (!st->marked[i])
      continue;
    LLVMValueRef fn = LLVMGetNamedFunction(mod, k_rt_defer_inline[i]);
    if (fn && !LLVMIsDeclaration(fn)) {
      if (i == k_rt_eh_fast_idx && st->eh_fast_mem_added &&
          st->memory_kind != 0)
        LLVMRemoveEnumAttributeAtIndex(
            fn, (LLVMAttributeIndex)LLVMAttributeFunctionIndex,
            st->memory_kind);
      if (add_default_always && rt_defer_keep_outlined_for_size(i, level)) {
        /* -Os/-Oz 下保持运行时 ARC/EH/字符串辅助函数外置（不恢复 alwaysinline、
         * 摘除 inlinehint 并保留 noinline），避免数千处调用点按体量倍增 .text。 */
        unsigned ih = LLVMGetEnumAttributeKindForName("inlinehint", 10);
        if (ih)
          LLVMRemoveEnumAttributeAtIndex(
              fn, (LLVMAttributeIndex)LLVMAttributeFunctionIndex, ih);
        st->marked[i] = false;
        continue;
      }
      LLVMRemoveEnumAttributeAtIndex(
          fn, (LLVMAttributeIndex)LLVMAttributeFunctionIndex,
          st->noinline_kind);
      if (st->alwaysinl_kind != 0 &&
          (st->had_always[i] ||
           (add_default_always && i >= k_rt_restore_always_from &&
            i <= k_rt_restore_always_to))) {
        LLVMAddAttributeAtIndex(
            fn, (LLVMAttributeIndex)LLVMAttributeFunctionIndex,
            LLVMCreateEnumAttribute(ctx, st->alwaysinl_kind, 0));
      }
      unmarked = true;
    }
    st->marked[i] = false;
  }
  st->eh_fast_mem_added = false;
  return unmarked;
}

/* 将重复的 8 参冷路径 @__zan_guard_raise 调用折叠为 0 参（--publish 全常量）或
 * 3 参（仅传递 file/line/col）冷跳板，把每处 55-65B 的参数装载/栈溢出缩至 5-18B；
 * 若紧随 @zan_rt_soft_scratch()（同块或单前驱 soft.null 块），一并融进返回 ptr 的
 * 冷跳板，消去成千上万个空引用软恢复块与二次调用。
 * 必须在 guard_version / list_width_hoist 之后执行，保持热循环守卫优化不变。 */
typedef struct {
  LLVMValueRef inst;
  LLVMValueRef a[8];
  bool full_const;
  bool pack_loc;
  uint32_t packed_loc;
  bool has_soft;
  bool replaced;
  LLVMValueRef soft_call;
  LLVMBasicBlockRef soft_bb;
  LLVMBasicBlockRef soft_done;
} guard_site_t;

typedef struct {
  LLVMValueRef key[8];
  bool has_soft;
  unsigned count;
  LLVMValueRef stub;
  LLVMTypeRef stub_fty;
} guard_group_t;

static void guard_stub_add_attrs(LLVMContextRef ctx, LLVMValueRef fn,
                                 LLVMValueRef gr, zan_opt_level_t level,
                                 bool has_soft) {
  static const char *const base_attrs[] = {"cold", "noinline"};
  for (int i = 0; i < 2; i++) {
    unsigned k =
        LLVMGetEnumAttributeKindForName(base_attrs[i], strlen(base_attrs[i]));
    if (k)
      LLVMAddAttributeAtIndex(fn, (LLVMAttributeIndex)LLVMAttributeFunctionIndex,
                              LLVMCreateEnumAttribute(ctx, k, 0));
  }
  if (level == ZAN_OPT_SIZE || level == ZAN_OPT_SIZE_MIN) {
    unsigned k = LLVMGetEnumAttributeKindForName("minsize", 7);
    if (k)
      LLVMAddAttributeAtIndex(fn, (LLVMAttributeIndex)LLVMAttributeFunctionIndex,
                              LLVMCreateEnumAttribute(ctx, k, 0));
  }
  if (!has_soft) {
    unsigned nr = LLVMGetEnumAttributeKindForName("noreturn", 8);
    if (nr && LLVMGetEnumAttributeAtIndex(
                  gr, (LLVMAttributeIndex)LLVMAttributeFunctionIndex, nr)) {
      LLVMAddAttributeAtIndex(fn,
                              (LLVMAttributeIndex)LLVMAttributeFunctionIndex,
                              LLVMCreateEnumAttribute(ctx, nr, 0));
    }
  }
}

static void guard_detect_soft_chain(LLVMValueRef inst, LLVMValueRef soft_fn,
                                    guard_site_t *s) {
  if (!soft_fn)
    return;
  if (LLVMIsACallInst(inst)) {
    LLVMValueRef nxt = LLVMGetNextInstruction(inst);
    if (nxt && LLVMIsACallInst(nxt) && LLVMGetCalledValue(nxt) == soft_fn &&
        LLVMGetNumArgOperands(nxt) == 0) {
      s->has_soft = true;
      s->soft_call = nxt;
    }
    return;
  }
  if (!LLVMIsAInvokeInst(inst))
    return;
  LLVMBasicBlockRef bb = LLVMGetInstructionParent(inst);
  LLVMBasicBlockRef norm = LLVMGetNormalDest(inst);
  LLVMBasicBlockRef unwind = LLVMGetUnwindDest(inst);
  if (!norm || norm == bb || norm == unwind)
    return;
  if (norm == LLVMGetEntryBasicBlock(LLVMGetBasicBlockParent(bb)))
    return;
  LLVMValueRef first = LLVMGetFirstInstruction(norm);
  bool had_phi = false;
  while (first && LLVMIsAPHINode(first)) {
    had_phi = true;
    first = LLVMGetNextInstruction(first);
  }
  if (!first || !LLVMIsACallInst(first) ||
      LLVMGetCalledValue(first) != soft_fn || LLVMGetNumArgOperands(first) != 0)
    return;
  /* Case A: norm is an empty soft-scratch trampoline (`soft_scratch; br done`).
   * Fuse the invoke directly to `done` and delete `norm`. */
  LLVMValueRef second = LLVMGetNextInstruction(first);
  if (!had_phi && second && LLVMIsABranchInst(second) &&
      !LLVMIsConditional(second) && LLVMGetNextInstruction(second) == NULL) {
    LLVMBasicBlockRef done = LLVMGetSuccessor(second, 0);
    if (done && done != norm && done != bb && done != unwind) {
      unsigned term_uses = 0;
      bool only_done_phis = true;
      for (LLVMUseRef u = LLVMGetFirstUse(LLVMBasicBlockAsValue(norm)); u;
           u = LLVMGetNextUse(u)) {
        LLVMValueRef user = LLVMGetUser(u);
        if (user == inst) {
          term_uses++;
        } else if (LLVMIsAPHINode(user) &&
                   LLVMGetInstructionParent(user) == done) {
          continue;
        } else {
          only_done_phis = false;
          break;
        }
      }
      if (only_done_phis && term_uses == 1) {
        bool dup_edge = false;
        for (LLVMValueRef pi = LLVMGetFirstInstruction(done);
             pi && LLVMIsAPHINode(pi); pi = LLVMGetNextInstruction(pi)) {
          unsigned nc = LLVMCountIncoming(pi);
          for (unsigned k = 0; k < nc; k++) {
            if (LLVMGetIncomingBlock(pi, k) == bb) {
              dup_edge = true;
              break;
            }
          }
          if (dup_edge)
            break;
        }
        if (!dup_edge) {
          s->has_soft = true;
          s->soft_call = first;
          s->soft_bb = norm;
          s->soft_done = done;
          return;
        }
      }
    }
  }
  /* Case B: norm has additional instructions (e.g. merged soft.done block),
   * but inst is still its sole predecessor. Keep norm and fuse soft_scratch
   * into the invoke result, which strictly dominates norm. */
  unsigned term_uses = 0;
  for (LLVMUseRef u = LLVMGetFirstUse(LLVMBasicBlockAsValue(norm)); u;
       u = LLVMGetNextUse(u)) {
    LLVMValueRef user = LLVMGetUser(u);
    if (user == inst) {
      term_uses++;
    } else if (LLVMIsAPHINode(user)) {
      continue;
    } else {
      return;
    }
  }
  if (term_uses != 1)
    return;
  s->has_soft = true;
  s->soft_call = first;
  s->soft_bb = norm;
  s->soft_done = NULL;
}

static void guard_replace_site(LLVMBuilderRef b, const guard_site_t *s,
                               LLVMTypeRef stub_fty, LLVMValueRef stub,
                               LLVMValueRef *args, unsigned nargs) {
  LLVMValueRef inst = s->inst;
  LLVMMetadataRef dloc = LLVMInstructionGetDebugLoc(inst);
  LLVMPositionBuilderBefore(b, inst);
  LLVMValueRef repl = NULL;
  if (s->has_soft) {
    if (s->soft_bb) {
      LLVMBasicBlockRef bb = LLVMGetInstructionParent(inst);
      LLVMBasicBlockRef unwind = LLVMGetUnwindDest(inst);
      if (s->soft_done) {
        repl = LLVMBuildInvoke2(b, stub_fty, stub, args, nargs, s->soft_done,
                                unwind, "soft.s");
        if (repl && dloc)
          LLVMInstructionSetDebugLoc(repl, dloc);
        LLVMReplaceAllUsesWith(s->soft_call, repl);
        LLVMInstructionEraseFromParent(inst);
        LLVMReplaceAllUsesWith(LLVMBasicBlockAsValue(s->soft_bb),
                               LLVMBasicBlockAsValue(bb));
        LLVMDeleteBasicBlock(s->soft_bb);
      } else {
        repl = LLVMBuildInvoke2(b, stub_fty, stub, args, nargs, s->soft_bb,
                                unwind, "soft.s");
        if (repl && dloc)
          LLVMInstructionSetDebugLoc(repl, dloc);
        LLVMReplaceAllUsesWith(s->soft_call, repl);
        LLVMInstructionEraseFromParent(s->soft_call);
        LLVMInstructionEraseFromParent(inst);
      }
    } else {
      repl = LLVMBuildCall2(b, stub_fty, stub, args, nargs, "soft.s");
      if (repl && dloc)
        LLVMInstructionSetDebugLoc(repl, dloc);
      LLVMReplaceAllUsesWith(s->soft_call, repl);
      LLVMInstructionEraseFromParent(s->soft_call);
      LLVMInstructionEraseFromParent(inst);
    }
    return;
  }
  if (LLVMIsAInvokeInst(inst)) {
    LLVMBasicBlockRef norm = LLVMGetNormalDest(inst);
    LLVMBasicBlockRef unwind = LLVMGetUnwindDest(inst);
    repl = LLVMBuildInvoke2(b, stub_fty, stub, args, nargs, norm, unwind, "");
  } else {
    repl = LLVMBuildCall2(b, stub_fty, stub, args, nargs, "");
  }
  if (repl && dloc)
    LLVMInstructionSetDebugLoc(repl, dloc);
  LLVMInstructionEraseFromParent(inst);
}

static bool zan_opt_outline_guard_raises(LLVMModuleRef mod,
                                         zan_opt_level_t level) {
  if (level == ZAN_OPT_NONE || level == ZAN_OPT_BASIC)
    return false;
  LLVMValueRef gr = LLVMGetNamedFunction(mod, "__zan_guard_raise");
  if (!gr || LLVMCountParams(gr) != 8)
    return false;
  LLVMTypeRef gr_fty = LLVMGlobalGetValueType(gr);
  if (LLVMGetTypeKind(LLVMGetReturnType(gr_fty)) != LLVMVoidTypeKind)
    return false;
  LLVMValueRef soft_fn = LLVMGetNamedFunction(mod, "zan_rt_soft_scratch");
  LLVMTypeRef soft_fty = NULL;
  if (soft_fn) {
    soft_fty = LLVMGlobalGetValueType(soft_fn);
    if (LLVMCountParamTypes(soft_fty) != 0 ||
        LLVMGetTypeKind(LLVMGetReturnType(soft_fty)) != LLVMPointerTypeKind) {
      soft_fn = NULL;
      soft_fty = NULL;
    }
  }

  LLVMTypeRef param_tys[8];
  LLVMGetParamTypes(gr_fty, param_tys);
  bool arg0_unused =
      !LLVMIsDeclaration(gr) && LLVMGetFirstUse(LLVMGetParam(gr, 0)) == NULL;
  LLVMValueRef arg0_null = arg0_unused ? LLVMConstNull(param_tys[0]) : NULL;

  size_t cap = 64, n = 0;
  guard_site_t *sites = (guard_site_t *)malloc(cap * sizeof(guard_site_t));
  if (!sites)
    return false;

  for (LLVMValueRef fn = LLVMGetFirstFunction(mod); fn;
       fn = LLVMGetNextFunction(fn)) {
    if (LLVMIsDeclaration(fn) || fn == gr)
      continue;
    for (LLVMBasicBlockRef bb = LLVMGetFirstBasicBlock(fn); bb;
         bb = LLVMGetNextBasicBlock(bb)) {
      for (LLVMValueRef inst = LLVMGetFirstInstruction(bb); inst;
           inst = LLVMGetNextInstruction(inst)) {
        if (!LLVMIsACallInst(inst) && !LLVMIsAInvokeInst(inst))
          continue;
        if (LLVMGetCalledValue(inst) != gr)
          continue;
        if (LLVMGetNumArgOperands(inst) != 8)
          continue;
        guard_site_t s;
        memset(&s, 0, sizeof(s));
        s.inst = inst;
        for (unsigned k = 0; k < 8; k++)
          s.a[k] = LLVMGetOperand(inst, k);
        if (arg0_unused)
          s.a[0] = arg0_null;
        if (!LLVMIsConstant(s.a[0]) || !LLVMIsConstant(s.a[1]) ||
            !LLVMIsConstant(s.a[2]) || !LLVMIsConstant(s.a[3]) ||
            !LLVMIsConstant(s.a[7]))
          continue;
        s.full_const = LLVMIsConstant(s.a[4]) && LLVMIsConstant(s.a[5]) &&
                       LLVMIsConstant(s.a[6]);
        if (LLVMIsAConstantInt(s.a[5]) && LLVMIsAConstantInt(s.a[6])) {
          unsigned long long lv = LLVMConstIntGetZExtValue(s.a[5]);
          unsigned long long cv = LLVMConstIntGetZExtValue(s.a[6]);
          if (lv <= 0xFFFFu && cv <= 0xFFFFu) {
            s.pack_loc = true;
            s.packed_loc = (uint32_t)((lv << 16) | cv);
          }
        }
        guard_detect_soft_chain(inst, soft_fn, &s);
        if (n == cap) {
          size_t ncap = cap * 2;
          guard_site_t *ns =
              (guard_site_t *)realloc(sites, ncap * sizeof(guard_site_t));
          if (!ns) {
            free(sites);
            return false;
          }
          sites = ns;
          cap = ncap;
        }
        sites[n++] = s;
      }
    }
  }

  if (n < 2) {
    free(sites);
    return false;
  }

  LLVMContextRef ctx = LLVMGetModuleContext(mod);
  LLVMBuilderRef b = LLVMCreateBuilderInContext(ctx);
  LLVMTypeRef void_ty = LLVMVoidTypeInContext(ctx);
  LLVMTypeRef ptr_ty = LLVMPointerType(LLVMInt8TypeInContext(ctx), 0);
  bool changed = false;
  unsigned stub_id = 0;

  /* Pass 1: 0-arg stubs for exact 8-constant tuples appearing >= 2 times. */
  guard_group_t *g0 = (guard_group_t *)calloc(n, sizeof(guard_group_t));
  size_t ng0 = 0;
  if (g0) {
    for (size_t i = 0; i < n; i++) {
      if (!sites[i].full_const)
        continue;
      size_t found = ng0;
      for (size_t j = 0; j < ng0; j++) {
        if (g0[j].has_soft == sites[i].has_soft &&
            memcmp(g0[j].key, sites[i].a, sizeof(g0[j].key)) == 0) {
          found = j;
          break;
        }
      }
      if (found == ng0) {
        memcpy(g0[ng0].key, sites[i].a, sizeof(g0[ng0].key));
        g0[ng0].has_soft = sites[i].has_soft;
        g0[ng0].count = 1;
        ng0++;
      } else {
        g0[found].count++;
      }
    }
    LLVMTypeRef fty0_void = LLVMFunctionType(void_ty, NULL, 0, 0);
    LLVMTypeRef fty0_ptr = LLVMFunctionType(ptr_ty, NULL, 0, 0);
    for (size_t j = 0; j < ng0; j++) {
      if (g0[j].count < 2)
        continue;
      char name[48];
      snprintf(name, sizeof(name),
               g0[j].has_soft ? "__zan_guard_soft.%u" : "__zan_guard_stub.%u",
               stub_id++);
      LLVMTypeRef fty0 = g0[j].has_soft ? fty0_ptr : fty0_void;
      LLVMValueRef stub = LLVMAddFunction(mod, name, fty0);
      LLVMSetLinkage(stub, LLVMInternalLinkage);
      guard_stub_add_attrs(ctx, stub, gr, level, g0[j].has_soft);
      LLVMBasicBlockRef entry = LLVMAppendBasicBlockInContext(ctx, stub, "entry");
      LLVMPositionBuilderAtEnd(b, entry);
      LLVMSetCurrentDebugLocation2(b, NULL);
      LLVMBuildCall2(b, gr_fty, gr, g0[j].key, 8, "");
      if (g0[j].has_soft) {
        LLVMValueRef s = LLVMBuildCall2(b, soft_fty, soft_fn, NULL, 0, "soft");
        LLVMBuildRet(b, s);
      } else {
        LLVMBuildRetVoid(b);
      }
      g0[j].stub = stub;
      g0[j].stub_fty = fty0;
    }
    for (size_t i = 0; i < n; i++) {
      if (!sites[i].full_const)
        continue;
      for (size_t j = 0; j < ng0; j++) {
        if (g0[j].stub && g0[j].has_soft == sites[i].has_soft &&
            memcmp(g0[j].key, sites[i].a, sizeof(g0[j].key)) == 0) {
          guard_replace_site(b, &sites[i], g0[j].stub_fty, g0[j].stub, NULL, 0);
          sites[i].replaced = true;
          changed = true;
          break;
        }
      }
    }
    free(g0);
  }

  /* Pass 2: 2-arg stubs (file, (line << 16) | col) for sites with 16-bit
   * constant line/col sharing constant (eh, vt, ex_msg, tid, mbuf) >= 2 times;
   * saves one register setup per guard site while preserving exact file:line:col. */
  LLVMTypeRef i32_ty = LLVMInt32TypeInContext(ctx);
  if (param_tys[5] == i32_ty && param_tys[6] == i32_ty) {
    guard_group_t *g2 = (guard_group_t *)calloc(n, sizeof(guard_group_t));
    size_t ng2 = 0;
    if (g2) {
      for (size_t i = 0; i < n; i++) {
        if (sites[i].replaced || !sites[i].pack_loc)
          continue;
        size_t found = ng2;
        for (size_t j = 0; j < ng2; j++) {
          if (g2[j].has_soft == sites[i].has_soft &&
              g2[j].key[0] == sites[i].a[0] && g2[j].key[1] == sites[i].a[1] &&
              g2[j].key[2] == sites[i].a[2] && g2[j].key[3] == sites[i].a[3] &&
              g2[j].key[7] == sites[i].a[7]) {
            found = j;
            break;
          }
        }
        if (found == ng2) {
          g2[ng2].key[0] = sites[i].a[0];
          g2[ng2].key[1] = sites[i].a[1];
          g2[ng2].key[2] = sites[i].a[2];
          g2[ng2].key[3] = sites[i].a[3];
          g2[ng2].key[7] = sites[i].a[7];
          g2[ng2].has_soft = sites[i].has_soft;
          g2[ng2].count = 1;
          ng2++;
        } else {
          g2[found].count++;
        }
      }
      LLVMTypeRef p2[2] = {param_tys[4], i32_ty};
      LLVMTypeRef fty2_void = LLVMFunctionType(void_ty, p2, 2, 0);
      LLVMTypeRef fty2_ptr = LLVMFunctionType(ptr_ty, p2, 2, 0);
      LLVMValueRef c16 = LLVMConstInt(i32_ty, 16, 0);
      LLVMValueRef cmask = LLVMConstInt(i32_ty, 0xFFFFu, 0);
      for (size_t j = 0; j < ng2; j++) {
        if (g2[j].count < 2)
          continue;
        char name[48];
        snprintf(name, sizeof(name),
                 g2[j].has_soft ? "__zan_guard_soft2.%u" : "__zan_guard_stub2.%u",
                 stub_id++);
        LLVMTypeRef fty2 = g2[j].has_soft ? fty2_ptr : fty2_void;
        LLVMValueRef stub = LLVMAddFunction(mod, name, fty2);
        LLVMSetLinkage(stub, LLVMInternalLinkage);
        guard_stub_add_attrs(ctx, stub, gr, level, g2[j].has_soft);
        LLVMBasicBlockRef entry =
            LLVMAppendBasicBlockInContext(ctx, stub, "entry");
        LLVMPositionBuilderAtEnd(b, entry);
        LLVMSetCurrentDebugLocation2(b, NULL);
        LLVMValueRef loc = LLVMGetParam(stub, 1);
        LLVMValueRef ln = LLVMBuildLShr(b, loc, c16, "ln");
        LLVMValueRef cl = LLVMBuildAnd(b, loc, cmask, "cl");
        LLVMValueRef args[8] = {g2[j].key[0],        g2[j].key[1],
                                g2[j].key[2],        g2[j].key[3],
                                LLVMGetParam(stub, 0), ln,
                                cl,                  g2[j].key[7]};
        LLVMBuildCall2(b, gr_fty, gr, args, 8, "");
        if (g2[j].has_soft) {
          LLVMValueRef s = LLVMBuildCall2(b, soft_fty, soft_fn, NULL, 0, "soft");
          LLVMBuildRet(b, s);
        } else {
          LLVMBuildRetVoid(b);
        }
        g2[j].stub = stub;
        g2[j].stub_fty = fty2;
      }
      for (size_t i = 0; i < n; i++) {
        if (sites[i].replaced || !sites[i].pack_loc)
          continue;
        for (size_t j = 0; j < ng2; j++) {
          if (g2[j].stub && g2[j].has_soft == sites[i].has_soft &&
              g2[j].key[0] == sites[i].a[0] && g2[j].key[1] == sites[i].a[1] &&
              g2[j].key[2] == sites[i].a[2] && g2[j].key[3] == sites[i].a[3] &&
              g2[j].key[7] == sites[i].a[7]) {
            LLVMValueRef a2[2] = {sites[i].a[4],
                                  LLVMConstInt(i32_ty, sites[i].packed_loc, 0)};
            guard_replace_site(b, &sites[i], g2[j].stub_fty, g2[j].stub, a2, 2);
            sites[i].replaced = true;
            changed = true;
            break;
          }
        }
      }
      free(g2);
    }
  }

  /* Pass 3: 3-arg stubs (file, line, col) for any remaining sites sharing
   * constant (eh, vt, ex_msg, tid, mbuf) >= 2 times. */
  guard_group_t *g3 = (guard_group_t *)calloc(n, sizeof(guard_group_t));
  size_t ng3 = 0;
  if (g3) {
    for (size_t i = 0; i < n; i++) {
      if (sites[i].replaced)
        continue;
      size_t found = ng3;
      for (size_t j = 0; j < ng3; j++) {
        if (g3[j].has_soft == sites[i].has_soft &&
            g3[j].key[0] == sites[i].a[0] && g3[j].key[1] == sites[i].a[1] &&
            g3[j].key[2] == sites[i].a[2] && g3[j].key[3] == sites[i].a[3] &&
            g3[j].key[7] == sites[i].a[7]) {
          found = j;
          break;
        }
      }
      if (found == ng3) {
        g3[ng3].key[0] = sites[i].a[0];
        g3[ng3].key[1] = sites[i].a[1];
        g3[ng3].key[2] = sites[i].a[2];
        g3[ng3].key[3] = sites[i].a[3];
        g3[ng3].key[7] = sites[i].a[7];
        g3[ng3].has_soft = sites[i].has_soft;
        g3[ng3].count = 1;
        ng3++;
      } else {
        g3[found].count++;
      }
    }
    LLVMTypeRef p3[3] = {param_tys[4], param_tys[5], param_tys[6]};
    LLVMTypeRef fty3_void = LLVMFunctionType(void_ty, p3, 3, 0);
    LLVMTypeRef fty3_ptr = LLVMFunctionType(ptr_ty, p3, 3, 0);
    for (size_t j = 0; j < ng3; j++) {
      if (g3[j].count < 2)
        continue;
      char name[48];
      snprintf(name, sizeof(name),
               g3[j].has_soft ? "__zan_guard_soft3.%u" : "__zan_guard_stub3.%u",
               stub_id++);
      LLVMTypeRef fty3 = g3[j].has_soft ? fty3_ptr : fty3_void;
      LLVMValueRef stub = LLVMAddFunction(mod, name, fty3);
      LLVMSetLinkage(stub, LLVMInternalLinkage);
      guard_stub_add_attrs(ctx, stub, gr, level, g3[j].has_soft);
      LLVMBasicBlockRef entry = LLVMAppendBasicBlockInContext(ctx, stub, "entry");
      LLVMPositionBuilderAtEnd(b, entry);
      LLVMSetCurrentDebugLocation2(b, NULL);
      LLVMValueRef args[8] = {
          g3[j].key[0], g3[j].key[1], g3[j].key[2], g3[j].key[3],
          LLVMGetParam(stub, 0), LLVMGetParam(stub, 1), LLVMGetParam(stub, 2),
          g3[j].key[7]};
      LLVMBuildCall2(b, gr_fty, gr, args, 8, "");
      if (g3[j].has_soft) {
        LLVMValueRef s = LLVMBuildCall2(b, soft_fty, soft_fn, NULL, 0, "soft");
        LLVMBuildRet(b, s);
      } else {
        LLVMBuildRetVoid(b);
      }
      g3[j].stub = stub;
      g3[j].stub_fty = fty3;
    }
    for (size_t i = 0; i < n; i++) {
      if (sites[i].replaced)
        continue;
      for (size_t j = 0; j < ng3; j++) {
        if (g3[j].stub && g3[j].has_soft == sites[i].has_soft &&
            g3[j].key[0] == sites[i].a[0] && g3[j].key[1] == sites[i].a[1] &&
            g3[j].key[2] == sites[i].a[2] && g3[j].key[3] == sites[i].a[3] &&
            g3[j].key[7] == sites[i].a[7]) {
          LLVMValueRef a3[3] = {sites[i].a[4], sites[i].a[5], sites[i].a[6]};
          guard_replace_site(b, &sites[i], g3[j].stub_fty, g3[j].stub, a3, 3);
          sites[i].replaced = true;
          changed = true;
          break;
        }
      }
    }
    free(g3);
  }

  LLVMDisposeBuilder(b);
  free(sites);
  return changed;
}

typedef struct {
  LLVMValueRef inst;
  LLVMValueRef stub2;
  LLVMValueRef file;
  LLVMValueRef loc;
} guard_file_site_t;

typedef struct {
  LLVMValueRef stub2;
  LLVMValueRef file;
  unsigned count;
  LLVMValueRef tramp;
  LLVMTypeRef tramp_fty;
} guard_file_group_t;

/* Pass 2b (-Os/-Oz): collapse repeated 2-arg guard stub calls sharing the same
 * (stub2, file_gv) (>= 5 sites) into a 1-arg tail-jumping trampoline
 * __zan_guard_soft1.K(i32) / __zan_guard_stub1.K(i32), dropping the 7-byte
 * RIP-relative file address load at every guard call site. */
static bool guard_outline_file_trampolines(LLVMModuleRef mod,
                                           zan_opt_level_t level) {
  if (level != ZAN_OPT_SIZE && level != ZAN_OPT_SIZE_MIN)
    return false;
  size_t cap = 64, n = 0;
  guard_file_site_t *sites =
      (guard_file_site_t *)malloc(cap * sizeof(guard_file_site_t));
  if (!sites)
    return false;
  for (LLVMValueRef fn = LLVMGetFirstFunction(mod); fn;
       fn = LLVMGetNextFunction(fn)) {
    if (LLVMIsDeclaration(fn))
      continue;
    const char *fn_name = LLVMGetValueName(fn);
    if (fn_name && (strncmp(fn_name, "__zan_guard_soft", 16) == 0 ||
                    strncmp(fn_name, "__zan_guard_stub", 16) == 0))
      continue;
    for (LLVMBasicBlockRef bb = LLVMGetFirstBasicBlock(fn); bb;
         bb = LLVMGetNextBasicBlock(bb)) {
      for (LLVMValueRef inst = LLVMGetFirstInstruction(bb); inst;
           inst = LLVMGetNextInstruction(inst)) {
        if (!LLVMIsACallInst(inst) && !LLVMIsAInvokeInst(inst))
          continue;
        if (LLVMGetNumArgOperands(inst) != 2)
          continue;
        LLVMValueRef callee = LLVMGetCalledValue(inst);
        if (!callee || !LLVMIsAFunction(callee))
          continue;
        const char *cn = LLVMGetValueName(callee);
        if (!cn || (strncmp(cn, "__zan_guard_soft2.", 18) != 0 &&
                    strncmp(cn, "__zan_guard_stub2.", 18) != 0))
          continue;
        LLVMValueRef farg = LLVMGetOperand(inst, 0);
        LLVMValueRef larg = LLVMGetOperand(inst, 1);
        if (!LLVMIsConstant(farg))
          continue;
        if (n == cap) {
          size_t ncap = cap * 2;
          guard_file_site_t *ns = (guard_file_site_t *)realloc(
              sites, ncap * sizeof(guard_file_site_t));
          if (!ns) {
            free(sites);
            return false;
          }
          sites = ns;
          cap = ncap;
        }
        sites[n].inst = inst;
        sites[n].stub2 = callee;
        sites[n].file = farg;
        sites[n].loc = larg;
        n++;
      }
    }
  }
  if (n < 5) {
    free(sites);
    return false;
  }
  guard_file_group_t *groups =
      (guard_file_group_t *)calloc(n, sizeof(guard_file_group_t));
  if (!groups) {
    free(sites);
    return false;
  }
  size_t ng = 0;
  for (size_t i = 0; i < n; i++) {
    size_t found = ng;
    for (size_t j = 0; j < ng; j++) {
      if (groups[j].stub2 == sites[i].stub2 &&
          groups[j].file == sites[i].file) {
        found = j;
        break;
      }
    }
    if (found == ng) {
      groups[ng].stub2 = sites[i].stub2;
      groups[ng].file = sites[i].file;
      groups[ng].count = 1;
      ng++;
    } else {
      groups[found].count++;
    }
  }
  LLVMContextRef ctx = LLVMGetModuleContext(mod);
  LLVMBuilderRef b = LLVMCreateBuilderInContext(ctx);
  LLVMTypeRef i32_ty = LLVMInt32TypeInContext(ctx);
  unsigned tid = 0;
  bool changed = false;
  for (size_t j = 0; j < ng; j++) {
    if (groups[j].count < 5)
      continue;
    LLVMTypeRef s2_fty = LLVMGlobalGetValueType(groups[j].stub2);
    LLVMTypeRef ret_ty = LLVMGetReturnType(s2_fty);
    bool is_soft = LLVMGetTypeKind(ret_ty) != LLVMVoidTypeKind;
    LLVMTypeRef fty1 = LLVMFunctionType(ret_ty, &i32_ty, 1, 0);
    char name[48];
    snprintf(name, sizeof(name),
             is_soft ? "__zan_guard_soft1.%u" : "__zan_guard_stub1.%u", tid++);
    LLVMValueRef tramp = LLVMAddFunction(mod, name, fty1);
    LLVMSetLinkage(tramp, LLVMInternalLinkage);
    unsigned cc = LLVMGetFunctionCallConv(groups[j].stub2);
    LLVMSetFunctionCallConv(tramp, cc);
    guard_stub_add_attrs(ctx, tramp, groups[j].stub2, level, is_soft);
    LLVMBasicBlockRef entry = LLVMAppendBasicBlockInContext(ctx, tramp, "entry");
    LLVMPositionBuilderAtEnd(b, entry);
    LLVMSetCurrentDebugLocation2(b, NULL);
    LLVMValueRef a2[2] = {groups[j].file, LLVMGetParam(tramp, 0)};
    LLVMValueRef c =
        LLVMBuildCall2(b, s2_fty, groups[j].stub2, a2, 2, is_soft ? "r" : "");
    LLVMSetInstructionCallConv(c, cc);
    LLVMSetTailCall(c, 1);
    if (is_soft)
      LLVMBuildRet(b, c);
    else
      LLVMBuildRetVoid(b);
    groups[j].tramp = tramp;
    groups[j].tramp_fty = fty1;
  }
  for (size_t i = 0; i < n; i++) {
    for (size_t j = 0; j < ng; j++) {
      if (groups[j].tramp && groups[j].stub2 == sites[i].stub2 &&
          groups[j].file == sites[i].file) {
        LLVMValueRef inst = sites[i].inst;
        LLVMMetadataRef dloc = LLVMInstructionGetDebugLoc(inst);
        unsigned cc = LLVMGetInstructionCallConv(inst);
        bool is_void = LLVMGetTypeKind(LLVMTypeOf(inst)) == LLVMVoidTypeKind;
        LLVMPositionBuilderBefore(b, inst);
        LLVMValueRef repl = NULL;
        if (LLVMIsAInvokeInst(inst)) {
          repl = LLVMBuildInvoke2(
              b, groups[j].tramp_fty, groups[j].tramp, &sites[i].loc, 1,
              LLVMGetNormalDest(inst), LLVMGetUnwindDest(inst),
              is_void ? "" : "soft.s");
        } else {
          repl = LLVMBuildCall2(b, groups[j].tramp_fty, groups[j].tramp,
                                &sites[i].loc, 1, is_void ? "" : "soft.s");
        }
        LLVMSetInstructionCallConv(repl, cc);
        if (dloc)
          LLVMInstructionSetDebugLoc(repl, dloc);
        if (!is_void)
          LLVMReplaceAllUsesWith(inst, repl);
        LLVMInstructionEraseFromParent(inst);
        changed = true;
        break;
      }
    }
  }
  LLVMDisposeBuilder(b);
  free(groups);
  free(sites);
  return changed;
}

static bool strlen_arg_known_nonnull(LLVMValueRef call, LLVMValueRef arg,
                                     unsigned nonnull_kind) {
  if (nonnull_kind &&
      LLVMGetCallSiteEnumAttribute(call, (LLVMAttributeIndex)1, nonnull_kind))
    return true;
  LLVMValueRef base = strip_pointer_casts(arg);
  if (!base)
    return false;
  if (LLVMIsAAllocaInst(base) || LLVMIsAGlobalVariable(base))
    return true;
  if (nonnull_kind && LLVMIsAArgument(base)) {
    LLVMValueRef parent = LLVMGetParamParent(base);
    unsigned nparams = LLVMCountParams(parent);
    for (unsigned i = 0; i < nparams; i++) {
      if (LLVMGetParam(parent, i) == base) {
        if (LLVMGetEnumAttributeAtIndex(
                parent, (LLVMAttributeIndex)(i + 1), nonnull_kind))
          return true;
        break;
      }
    }
  }
  return false;
}

/* Collapse 4-arg @__zan_str_len(_arr)(nonnull p, file, line, col) calls into a
 * 1-arg pure readonly nounwind willreturn helper @__zan_str_len(_arr)_nn(p).
 * Non-null payloads never hit the null-guard diagnostic path, so dropping the
 * 3 location args shrinks every call site by ~17 B and lets EarlyCSE/GVN merge
 * repeated `.Length` queries on the same string. */
static bool zan_opt_shrink_nonnull_strlen(LLVMModuleRef mod,
                                          zan_opt_level_t level) {
  if (level == ZAN_OPT_NONE || level == ZAN_OPT_BASIC)
    return false;
  static const char *const k_src[2] = {"__zan_str_len", "__zan_str_len_arr"};
  static const char *const k_dst[2] = {"__zan_str_len_nn",
                                       "__zan_str_len_arr_nn"};
  LLVMValueRef orig[2] = {LLVMGetNamedFunction(mod, k_src[0]),
                          LLVMGetNamedFunction(mod, k_src[1])};
  if (!orig[0] && !orig[1])
    return false;
  LLVMContextRef ctx = LLVMGetModuleContext(mod);
  unsigned nonnull_k = LLVMGetEnumAttributeKindForName("nonnull", 7);
  unsigned nounwind_k = LLVMGetEnumAttributeKindForName("nounwind", 8);
  unsigned willret_k = LLVMGetEnumAttributeKindForName("willreturn", 10);
  unsigned mem_k = LLVMGetEnumAttributeKindForName("memory", 6);
  unsigned nocap_k = LLVMGetEnumAttributeKindForName("nocapture", 9);
  unsigned readonly_k = LLVMGetEnumAttributeKindForName("readonly", 8);
  unsigned noinl_k = LLVMGetEnumAttributeKindForName("noinline", 8);
  unsigned minsize_k = LLVMGetEnumAttributeKindForName("minsize", 7);
  unsigned optsize_k = LLVMGetEnumAttributeKindForName("optsize", 7);
  LLVMTypeRef i8p = LLVMPointerType(LLVMInt8TypeInContext(ctx), 0);
  LLVMTypeRef i32t = LLVMInt32TypeInContext(ctx);
  LLVMTypeRef i64t = LLVMInt64TypeInContext(ctx);
  LLVMTypeRef nn_fty = LLVMFunctionType(i64t, &i8p, 1, 0);
  LLVMValueRef wrap[2] = {NULL, NULL};
  LLVMBuilderRef b = LLVMCreateBuilderInContext(ctx);
  bool changed = false;

  for (LLVMValueRef fn = LLVMGetFirstFunction(mod); fn;
       fn = LLVMGetNextFunction(fn)) {
    if (LLVMIsDeclaration(fn) || fn == orig[0] || fn == orig[1])
      continue;
    const char *fname = LLVMGetValueName(fn);
    if (fname && (strcmp(fname, k_dst[0]) == 0 || strcmp(fname, k_dst[1]) == 0))
      continue;
    for (LLVMBasicBlockRef bb = LLVMGetFirstBasicBlock(fn); bb;
         bb = LLVMGetNextBasicBlock(bb)) {
      for (LLVMValueRef inst = LLVMGetFirstInstruction(bb); inst;) {
        LLVMValueRef next = LLVMGetNextInstruction(inst);
        if (LLVMIsACallInst(inst) && LLVMGetNumArgOperands(inst) == 4) {
          LLVMValueRef callee = LLVMGetCalledValue(inst);
          int idx = (callee == orig[0]) ? 0 : (callee == orig[1]) ? 1 : -1;
          if (idx >= 0) {
            LLVMValueRef arg0 = LLVMGetOperand(inst, 0);
            if (strlen_arg_known_nonnull(inst, arg0, nonnull_k)) {
              if (!wrap[idx]) {
                LLVMValueRef wf = LLVMGetNamedFunction(mod, k_dst[idx]);
                if (!wf) {
                  wf = LLVMAddFunction(mod, k_dst[idx], nn_fty);
                  LLVMSetLinkage(wf, LLVMInternalLinkage);
                  LLVMSetFunctionCallConv(wf, LLVMFastCallConv);
                  if (nounwind_k)
                    LLVMAddAttributeAtIndex(
                        wf, LLVMAttributeFunctionIndex,
                        LLVMCreateEnumAttribute(ctx, nounwind_k, 0));
                  if (willret_k)
                    LLVMAddAttributeAtIndex(
                        wf, LLVMAttributeFunctionIndex,
                        LLVMCreateEnumAttribute(ctx, willret_k, 0));
                  if (mem_k)
                    LLVMAddAttributeAtIndex(
                        wf, LLVMAttributeFunctionIndex,
                        LLVMCreateEnumAttribute(ctx, mem_k, 0x05u));
                  if ((level == ZAN_OPT_SIZE || level == ZAN_OPT_SIZE_MIN) &&
                      noinl_k)
                    LLVMAddAttributeAtIndex(
                        wf, LLVMAttributeFunctionIndex,
                        LLVMCreateEnumAttribute(ctx, noinl_k, 0));
                  if (level == ZAN_OPT_SIZE && optsize_k)
                    LLVMAddAttributeAtIndex(
                        wf, LLVMAttributeFunctionIndex,
                        LLVMCreateEnumAttribute(ctx, optsize_k, 0));
                  if (level == ZAN_OPT_SIZE_MIN && minsize_k)
                    LLVMAddAttributeAtIndex(
                        wf, LLVMAttributeFunctionIndex,
                        LLVMCreateEnumAttribute(ctx, minsize_k, 0));
                  if (nocap_k)
                    LLVMAddAttributeAtIndex(
                        wf, (LLVMAttributeIndex)1,
                        LLVMCreateEnumAttribute(ctx, nocap_k, 0));
                  if (readonly_k)
                    LLVMAddAttributeAtIndex(
                        wf, (LLVMAttributeIndex)1,
                        LLVMCreateEnumAttribute(ctx, readonly_k, 0));
                  if (nonnull_k)
                    LLVMAddAttributeAtIndex(
                        wf, (LLVMAttributeIndex)1,
                        LLVMCreateEnumAttribute(ctx, nonnull_k, 0));
                  LLVMBasicBlockRef eb =
                      LLVMAppendBasicBlockInContext(ctx, wf, "entry");
                  LLVMPositionBuilderAtEnd(b, eb);
                  LLVMSetCurrentDebugLocation2(b, NULL);
                  LLVMValueRef a4[4] = {LLVMGetParam(wf, 0), LLVMConstNull(i8p),
                                        LLVMConstInt(i32t, 0, 0),
                                        LLVMConstInt(i32t, 0, 0)};
                  LLVMValueRef tc = LLVMBuildCall2(
                      b, LLVMGlobalGetValueType(orig[idx]), orig[idx], a4, 4,
                      "len");
                  LLVMSetInstructionCallConv(tc, LLVMFastCallConv);
                  LLVMSetTailCall(tc, 1);
                  LLVMBuildRet(b, tc);
                }
                wrap[idx] = wf;
              }
              LLVMMetadataRef dloc = LLVMInstructionGetDebugLoc(inst);
              LLVMPositionBuilderBefore(b, inst);
              LLVMValueRef repl =
                  LLVMBuildCall2(b, nn_fty, wrap[idx], &arg0, 1, "strbuf.len");
              LLVMSetInstructionCallConv(repl, LLVMFastCallConv);
              if (LLVMIsTailCall(inst))
                LLVMSetTailCall(repl, 1);
              if (nonnull_k)
                LLVMAddCallSiteAttribute(
                    repl, (LLVMAttributeIndex)1,
                    LLVMCreateEnumAttribute(ctx, nonnull_k, 0));
              if (dloc)
                LLVMInstructionSetDebugLoc(repl, dloc);
              LLVMReplaceAllUsesWith(inst, repl);
              LLVMInstructionEraseFromParent(inst);
              changed = true;
            }
          }
        }
        inst = next;
      }
    }
  }
  LLVMDisposeBuilder(b);
  return changed;
}

/* 外提后清掉死 repack 块、把循环里重读的 Count/数据指针提出去。 */
/* loop-rotate: a foreach loop whose check was lifted from an unrotated
 * header-exits-first shape must be rotated before the second pipeline half,
 * or the vectorizer skips it (foreach over List<int> 0.17 s -> vectorised).
 * Running simplifycfg + instcombine + loop(indvars) + simplifycfg a second
 * time after the first indvars ensures i32 loop counters (whose nsw/nuw flags
 * are inferred by the first indvars + simplified CFG) get widened to i64 so
 * in-loop bounds checks against List.Count are proved dead before vectorize. */
#define LIST_HOIST_CLEANUP                                                     \
  "function(instcombine<no-verify-fixpoint>,loop(loop-rotate),"                \
  "loop-mssa(licm),gvn,loop(indvars),simplifycfg,"                             \
  "instcombine<no-verify-fixpoint>,loop(indvars),simplifycfg)"

/* ZAN_NO_LIST_HOIST=1 关断 List 槽宽检查外提（红绿对照用）。 */
static bool list_hoist_wanted(zan_opt_level_t level, bool custom_pipe) {
  return (level == ZAN_OPT_FULL || level == ZAN_OPT_AGGRESSIVE ||
          level == ZAN_OPT_SIZE) &&
         !getenv("ZAN_NO_LIST_HOIST") && !custom_pipe;
}

static bool guard_version_wanted(zan_opt_level_t level, bool custom_pipe) {
  return (level == ZAN_OPT_FULL || level == ZAN_OPT_AGGRESSIVE) && !custom_pipe;
}

static bool late_arc_wanted(zan_opt_level_t level, bool custom_pipe) {
  return (level == ZAN_OPT_FULL || level == ZAN_OPT_AGGRESSIVE ||
          level == ZAN_OPT_SIZE || level == ZAN_OPT_SIZE_MIN) &&
         !getenv("ZAN_NO_LATE_ARC") && !custom_pipe;
}

/* Level-dependent attribute marking shared by the one-piece and split
 * pipelines. Returns the default<ON> text pipeline, or NULL for a bad level;
 * *ol gets N and *vec whether the vectorizer tuning flags are on. */
static const char *zan_opt_prepare_level(LLVMModuleRef mod,
                                         zan_opt_level_t level,
                                         const zan_opt_knobs_t *knobs, int *ol,
                                         int *vec, bool shrink) {
  /* S-UNWIND（全局 pass ②）：在 LLVM
   * 管线前塌缩可证不抛的 invoke，死 lpad 块交给后续管线清理。
   * -fno-opt-shrink（或回退 ZAN_NO_UNWIND_SHRINK=1）关断（红绿对照用）。
   * 分区单元（build_partition.h）不跑：整模块在切分前已跑过一遍。 */
  if (shrink &&
      !zan_opt_knob_off(knobs ? knobs->no_shrink : 0, "ZAN_NO_UNWIND_SHRINK")) {
    zan_shrink_collapse_invokes(mod);
  }
  *vec = level == ZAN_OPT_FULL || level == ZAN_OPT_AGGRESSIVE;
  switch (level) {
  case ZAN_OPT_BASIC:
    *ol = 1;
    return "default<O1>";
  case ZAN_OPT_FULL:
    zan_opt_mark_huge(mod);
    *ol = 2;
    return "default<O2>";
#if ZAN_LLVM_MAJOR >= 23
  case ZAN_OPT_SIZE:
    zan_opt_mark_size(mod, false);
    *ol = 2;
    return "default<O2>,mergefunc,globaldce";
  case ZAN_OPT_SIZE_MIN:
    zan_opt_mark_size(mod, true);
    *ol = 2;
    return "default<O2>,mergefunc,globaldce";
#else
  case ZAN_OPT_SIZE:
    zan_opt_mark_size(mod, false);
    *ol = 0;
    return "default<Os>,mergefunc,globaldce";
  case ZAN_OPT_SIZE_MIN:
    zan_opt_mark_size(mod, true);
    *ol = 0;
    return "default<Oz>,mergefunc,globaldce";
#endif
  case ZAN_OPT_AGGRESSIVE:
    zan_opt_mark_huge(mod);
    *ol = 3;
    return "default<O3>";
  default:
    return NULL;
  }
}

/* Split pipeline (codegen_split.h): run the simplification half -- every
 * inlining decision -- on the whole module now, and leave the finish half to
 * object emission, which runs it per partition in parallel with codegen
 * (or on the whole module when it does not split). */
static bool zan_opt_can_defer_finish(zan_irgen_t *g, zan_opt_level_t level) {
#if ZAN_LLVM_MAJOR < 23
  /* default<Os>/<Oz> have no split form here. */
  if (level == ZAN_OPT_SIZE || level == ZAN_OPT_SIZE_MIN)
    return false;
#else
  (void)level;
#endif
  const char *e = getenv("ZAN_OPT_SPLIT");
  if (e && e[0] == '0')
    return false;
  if (!g->defer_opt_finish_ok)
    return false;
  if ((e = getenv("ZAN_OPT_PIPELINE")) && e[0])
    return false;
  if ((e = getenv("ZAN_DUMP_OPT_IR")) && e[0])
    return false;
  return true;
}

bool zan_opt_plan_finish(zan_irgen_t *g, zan_opt_level_t level) {
  g->opt_finish_level = 0;
  g->opt_finish_vectorize = false;
  if (level == ZAN_OPT_NONE || !zan_opt_can_defer_finish(g, level))
    return false;
  switch (level) {
  case ZAN_OPT_BASIC:
    g->opt_finish_level = 1;
    break;
  case ZAN_OPT_FULL:
  case ZAN_OPT_SIZE:
  case ZAN_OPT_SIZE_MIN:
    g->opt_finish_level = 2;
    break;
  case ZAN_OPT_AGGRESSIVE:
    g->opt_finish_level = 3;
    break;
  default:
    return false;
  }
  g->opt_finish_vectorize = level == ZAN_OPT_FULL || level == ZAN_OPT_AGGRESSIVE;
  return true;
}

/* Post-inline Zan + Late ARC 优化 pass：先塌缩新暴露的 nothrow invoke、消除无抛出间隔的
 * EH 临时栈 push/pop 与死 unwind，再消除栈逃逸、ARC/跨块/跨循环冗余、虚调用、常量与死代码。 */
static bool zan_opt_run_post_inline_passes(LLVMModuleRef mod,
                                           zan_opt_level_t level,
                                           const zan_opt_knobs_t *knobs,
                                           zan_irgen_t *g_opt,
                                           zan_opt_report_t *report_out,
                                           bool shrink, bool run_late_arc) {
  bool post_changed = false;
  if (!zan_opt_knob_off(knobs->no_devirt, "ZAN_NO_OPT_DEVIRT")) {
    zan_devirt_stats_t ds = zan_opt_devirt_mod(mod, g_opt);
    if (ds.calls_devirtualized > 0)
      post_changed = true;
    if (report_out)
      report_out->devirt.calls_devirtualized += ds.calls_devirtualized;
  }
  if (shrink && !zan_opt_knob_off(knobs->no_shrink, "ZAN_NO_UNWIND_SHRINK")) {
    if (zan_shrink_collapse_invokes_impl(mod, false) > 0)
      post_changed = true;
  }
  if (zan_opt_eh_tmp_mod(mod) > 0)
    post_changed = true;
  if (!zan_opt_knob_off(knobs->no_escape, "ZAN_NO_OPT_ESCAPE")) {
    zan_escape_stats_t es = zan_opt_escape_mod(mod);
    if (es.stack_promoted > 0)
      post_changed = true;
    if (report_out) {
      report_out->escape.objects_analyzed += es.objects_analyzed;
      report_out->escape.stack_promoted += es.stack_promoted;
    }
  }
  if (!zan_opt_knob_off(knobs->no_arc, "ZAN_NO_OPT_ARC")) {
    zan_arc_opt_stats_t as = zan_opt_arc_mod(mod, level);
    if (as.pairs_elided > 0)
      post_changed = true;
    if (report_out)
      report_out->arc.pairs_elided += as.pairs_elided;
    if (run_late_arc && late_arc_run_passes(mod) > 0)
      post_changed = true;
  }
  if (!zan_opt_knob_off(knobs->no_constfold, "ZAN_NO_OPT_CONSTFOLD")) {
    zan_constfold_stats_t cs = zan_opt_const_fold_mod(mod);
    if (cs.constants_folded > 0)
      post_changed = true;
    if (report_out)
      report_out->constfold.constants_folded += cs.constants_folded;
  }
  if (!zan_opt_knob_off(knobs->no_dce, "ZAN_NO_OPT_DCE")) {
    zan_dce_stats_t ds2 = zan_opt_dce_mod(mod);
    if (ds2.dead_stores > 0)
      post_changed = true;
    if (report_out)
      report_out->dce.dead_stores += ds2.dead_stores;
  }
  return post_changed;
}

typedef struct {
  LLVMTargetMachineRef tm;
  zan_opt_level_t level;
  const zan_opt_knobs_t *knobs;
  zan_irgen_t *g_opt;
  zan_opt_report_t *report_out;
  bool shrink;
  zan_status_t status;
} zan_pre_gv_ctx_t;

/* GuardVersionPass 之前先跑一次去虚化/unwind 收缩/eh_tmp 消除/逃逸栈提升，
 * 并用受 defer 保护（运行库仍带 noinline）的 SROA+inline 把栈提升迭代器与
 * 闭包内联展开、再清第二轮暴露的 eh_tmp，避免 .gv 循环克隆把分配和并成 PHI。 */
static zan_status_t zan_opt_run_pre_gv_passes(
    LLVMModuleRef mod, LLVMTargetMachineRef tm, zan_opt_level_t level,
    const zan_opt_knobs_t *knobs, zan_irgen_t *g_opt,
    zan_opt_report_t *report_out, bool shrink) {
  if (level == ZAN_OPT_BASIC)
    return ZAN_OK;
  bool any = false;
  if (!zan_opt_knob_off(knobs->no_devirt, "ZAN_NO_OPT_DEVIRT")) {
    zan_devirt_stats_t ds = zan_opt_devirt_mod(mod, g_opt);
    if (ds.calls_devirtualized > 0) {
      any = true;
      if (report_out)
        report_out->devirt.calls_devirtualized += ds.calls_devirtualized;
    }
  }
  if (shrink && !zan_opt_knob_off(knobs->no_shrink, "ZAN_NO_UNWIND_SHRINK")) {
    if (zan_shrink_collapse_invokes_impl(mod, false) > 0)
      any = true;
  }
  if (zan_opt_eh_tmp_mod(mod) > 0)
    any = true;
  if (!zan_opt_knob_off(knobs->no_escape, "ZAN_NO_OPT_ESCAPE")) {
    zan_escape_stats_t es = zan_opt_escape_mod(mod);
    if (es.stack_promoted > 0)
      any = true;
    if (report_out) {
      report_out->escape.objects_analyzed += es.objects_analyzed;
      report_out->escape.stack_promoted += es.stack_promoted;
    }
  }
  if (!any)
    return ZAN_OK;

  bool full_inline =
      (level == ZAN_OPT_FULL || level == ZAN_OPT_AGGRESSIVE);
  const char *mid_pipe =
      full_inline
          ? "function(sroa,early-cse<memssa>,instcombine<no-verify-fixpoint>),"
            "cgscc(inline),"
            "function(sroa,early-cse<memssa>,instcombine<no-verify-fixpoint>,"
            "simplifycfg,dse)"
          : "function(sroa,early-cse<memssa>,instcombine<no-verify-fixpoint>,"
            "simplifycfg,dse)";
  if (tm && run_checked_passes(mod, tm, mid_pipe) != ZAN_OK)
    return ZAN_ERROR;

  bool any2 = false;
  bool need_inline2 = false;
  if (!zan_opt_knob_off(knobs->no_devirt, "ZAN_NO_OPT_DEVIRT")) {
    zan_devirt_stats_t ds2 = zan_opt_devirt_mod(mod, g_opt);
    if (ds2.calls_devirtualized > 0) {
      any2 = true;
      need_inline2 = true;
      if (report_out)
        report_out->devirt.calls_devirtualized += ds2.calls_devirtualized;
    }
  }
  if (shrink && !zan_opt_knob_off(knobs->no_shrink, "ZAN_NO_UNWIND_SHRINK")) {
    if (zan_shrink_collapse_invokes_impl(mod, false) > 0)
      any2 = true;
  }
  if (zan_opt_eh_tmp_mod(mod) > 0)
    any2 = true;
  if (!zan_opt_knob_off(knobs->no_escape, "ZAN_NO_OPT_ESCAPE")) {
    zan_escape_stats_t es2 = zan_opt_escape_mod(mod);
    if (es2.stack_promoted > 0) {
      any2 = true;
      need_inline2 = true;
    }
    if (report_out) {
      report_out->escape.objects_analyzed += es2.objects_analyzed;
      report_out->escape.stack_promoted += es2.stack_promoted;
    }
  }
  if (any2 && tm) {
    const char *tail_pipe =
        (need_inline2 && full_inline)
            ? mid_pipe
            : "function(sroa,early-cse<memssa>,instcombine<no-verify-fixpoint>,"
              "simplifycfg,dse)";
    if (run_checked_passes(mod, tm, tail_pipe) != ZAN_OK)
      return ZAN_ERROR;
    if (need_inline2 && full_inline) {
      if (!zan_opt_knob_off(knobs->no_devirt, "ZAN_NO_OPT_DEVIRT")) {
        zan_devirt_stats_t ds3 = zan_opt_devirt_mod(mod, g_opt);
        if (ds3.calls_devirtualized > 0) {
          if (report_out)
            report_out->devirt.calls_devirtualized += ds3.calls_devirtualized;
          if (run_checked_passes(mod, tm, mid_pipe) != ZAN_OK)
            return ZAN_ERROR;
        }
      }
    }
  }
  if (tm) {
    bool post_eh = false;
    if (!zan_opt_knob_off(knobs->no_arc, "ZAN_NO_OPT_ARC") &&
        drop_noop_closure_arc_mod(mod) > 0)
      post_eh = true;
    if (scalarize_all_stack_obj_eh_tmp_pushes(mod) > 0)
      post_eh = true;
    if (shrink && !zan_opt_knob_off(knobs->no_shrink, "ZAN_NO_UNWIND_SHRINK")) {
      if (zan_shrink_collapse_invokes_impl(mod, false) > 0)
        post_eh = true;
    }
    if (zan_opt_eh_tmp_mod(mod) > 0)
      post_eh = true;
    if (post_eh) {
      if (run_checked_passes(
              mod, tm,
              "function(sroa,early-cse<memssa>,instcombine<no-verify-fixpoint>,"
              "simplifycfg,dse)") != ZAN_OK)
        return ZAN_ERROR;
    }
  }
  return ZAN_OK;
}

static void zan_pre_gv_trampoline(void *raw_ctx, LLVMModuleRef mod) {
  zan_pre_gv_ctx_t *c = (zan_pre_gv_ctx_t *)raw_ctx;
  if (!c || c->status != ZAN_OK)
    return;
  c->status = zan_opt_run_pre_gv_passes(mod, c->tm, c->level, c->knobs,
                                        c->g_opt, c->report_out, c->shrink);
}

static const char *zan_opt_post_cleanup_pipeline(zan_opt_level_t level,
                                                 bool rt_unmarked,
                                                 bool post_changed) {
  if (level == ZAN_OPT_FULL || level == ZAN_OPT_AGGRESSIVE) {
    if (rt_unmarked || post_changed)
      return "function(sroa,early-cse<memssa>,instcombine<no-verify-fixpoint>),"
             "cgscc(inline),"
             "function(sroa,early-cse<memssa>,instcombine<no-verify-fixpoint>,"
             "simplifycfg,dse),globaldce";
  } else if (level == ZAN_OPT_SIZE) {
    /* -Os 下放行已摘除临时 noinline 的核心运行库按成本模型内联（不再永远禁止），
     * 同时保留 mergefunc/globaldce 控体积。 */
    if (rt_unmarked || post_changed)
      return "cgscc(inline),"
             "function(sroa,early-cse<memssa>,instcombine<no-verify-fixpoint>,"
             "simplifycfg,dse),mergefunc,globaldce";
  } else if (level == ZAN_OPT_SIZE_MIN) {
    if (rt_unmarked || post_changed)
      return "always-inline,"
             "function(sroa,early-cse<memssa>,instcombine<no-verify-fixpoint>,"
             "simplifycfg,dse),mergefunc,globaldce";
  } else if (post_changed) {
    return "function(sroa,early-cse<memssa>,instcombine<no-verify-fixpoint>,"
           "simplifycfg,dse)";
  }
  return NULL;
}

static zan_status_t zan_opt_run_passes_ex(LLVMModuleRef mod,
                                          LLVMTargetMachineRef tm,
                                          zan_opt_level_t level,
                                          const zan_opt_knobs_t *knobs,
                                          zan_irgen_t *g_opt,
                                          zan_opt_report_t *report_out,
                                          bool shrink) {
  static const zan_opt_knobs_t default_knobs;
  if (!knobs)
    knobs = &default_knobs;
  if (zan_verify_ir_strict() &&
      zan_opt_verify_module(mod, "before optimization") != ZAN_OK)
    return ZAN_ERROR;
  zan_opt_enforce_closure_fn_align(mod);
  if (level == ZAN_OPT_NONE)
    return ZAN_OK;

  int ol = 0, vec = 0;
  const char *passes =
      zan_opt_prepare_level(mod, level, knobs, &ol, &vec, shrink);
  if (!passes)
    return ZAN_ERROR;

  /* 调试旋钮：--opt-pipeline（或回退 ZAN_OPT_PIPELINE）覆盖默认管线
   * 文本（如 "sroa" 逐 pass 二分），"none" 完全跳过 LLVM 管线——定位
   * 优化缺陷用（A595）。 */
  bool custom_pipe = false;
  {
    const char *pipe =
        knobs->pipeline ? knobs->pipeline : getenv("ZAN_OPT_PIPELINE");
    if (pipe && pipe[0]) {
      if (strcmp(pipe, "none") == 0) {
        return ZAN_OK;
      }
      passes = pipe;
      custom_pipe = true;
    }
  }

  rt_defer_state_t defer;
  memset(&defer, 0, sizeof(defer));
  if (!custom_pipe && level != ZAN_OPT_BASIC)
    rt_defer_outline(mod, &defer);

  LLVMPassBuilderOptionsRef opts = LLVMCreatePassBuilderOptions();
  LLVMPassBuilderOptionsSetVerifyEach(opts, 0);
  LLVMPassBuilderOptionsSetDebugLogging(opts, 0);

  if (vec) {
    LLVMPassBuilderOptionsSetLoopInterleaving(opts, 1);
    LLVMPassBuilderOptionsSetLoopVectorization(opts, 1);
    LLVMPassBuilderOptionsSetSLPVectorization(opts, 1);
    LLVMPassBuilderOptionsSetLoopUnrolling(opts, 1);
  }

  /* -O2/-O3 add soft-guard region versioning (guard_version.cpp)
   * at the optimizer-early extension point; same pipeline otherwise. */
  LLVMErrorRef err;
  zan_pre_gv_ctx_t pre_ctx = {tm, level, knobs, g_opt, report_out, shrink, ZAN_OK};
  if (guard_version_wanted(level, custom_pipe)) {
    zan_pipeline_opts_t po = {vec, vec, vec, vec, vec, 1, zan_pre_gv_trampoline, &pre_ctx};
    err = zan_run_passes_guarded(mod, passes, tm, &po);
  } else {
    err = LLVMRunPasses(mod, passes, tm, opts);
  }
  LLVMDisposePassBuilderOptions(opts);
  rt_defer_restore_guard(mod, &defer);
  if (!err && pre_ctx.status != ZAN_OK) {
    rt_defer_restore_attrs(mod, &defer, false, ZAN_OPT_FULL);
    return pre_ctx.status;
  }
  if (err) {
    rt_defer_restore_attrs(mod, &defer, false, ZAN_OPT_FULL);
    char *msg = LLVMGetErrorMessage(err);
    fprintf(stderr, "error: LLVM pass pipeline '%s' failed: %s\n", passes, msg);
    LLVMDisposeErrorMessage(msg);
    return ZAN_ERROR;
  }

  if (!custom_pipe) {
    /* List<T> 槽宽标签检查提出循环（list_width_hoist.cpp）：循环里那条冷的
     * __zan_list_repack 调用让 LLVM 每轮重读标签/数据指针/Count；提到循环前
     * 置头后折掉循环内分支，再用一小段管线清掉死块、外提不变量并向量化。 */
    if (list_hoist_wanted(level, custom_pipe) &&
        zan_opt_hoist_list_width_checks(mod) > 0) {
      if (run_checked_passes(mod, tm,
                             LIST_HOIST_CLEANUP
                             ",function(loop-vectorize,"
                             "instcombine<no-verify-fixpoint>,simplifycfg)") !=
          ZAN_OK) {
        rt_defer_restore_attrs(mod, &defer, false, ZAN_OPT_FULL);
        return ZAN_ERROR;
      }
    }

    bool post_changed = zan_opt_run_post_inline_passes(
        mod, level, knobs, g_opt, report_out, shrink,
        late_arc_wanted(level, custom_pipe));
    if (zan_opt_outline_guard_raises(mod, level))
      post_changed = true;
    if (guard_outline_file_trampolines(mod, level))
      post_changed = true;
    if (zan_opt_shrink_nonnull_strlen(mod, level))
      post_changed = true;
    bool rt_unmarked = rt_defer_restore_attrs(mod, &defer, true, level);

    const char *cleanup =
        zan_opt_post_cleanup_pipeline(level, rt_unmarked, post_changed);
    if (cleanup && run_checked_passes(mod, tm, cleanup) != ZAN_OK)
      return ZAN_ERROR;
    if (cleanup && !zan_opt_knob_off(knobs->no_devirt, "ZAN_NO_OPT_DEVIRT")) {
      zan_devirt_stats_t ds2 = zan_opt_devirt_mod(mod, g_opt);
      if (ds2.calls_devirtualized > 0) {
        if (report_out)
          report_out->devirt.calls_devirtualized += ds2.calls_devirtualized;
        const char *cleanup2 =
            zan_opt_post_cleanup_pipeline(level, false, true);
        if (cleanup2 && run_checked_passes(mod, tm, cleanup2) != ZAN_OK)
          return ZAN_ERROR;
      }
    }
  }
  zan_opt_prune_dead_eh_personality(mod);
  zan_opt_enforce_closure_fn_align(mod);

  if (zan_verify_ir_strict() &&
      zan_opt_verify_module(mod, "after pass pipeline") != ZAN_OK)
    return ZAN_ERROR;
  /* 调试旋钮：ZAN_DUMP_OPT_IR=<路径> 落盘优化后的模块 IR（A595 二分用） */
  {
    const char *dump = getenv("ZAN_DUMP_OPT_IR");
    if (dump && dump[0]) {
      char *err2 = NULL;
      if (LLVMPrintModuleToFile(mod, dump, &err2)) {
        fprintf(stderr, "warning: dump opt IR failed: %s\n",
                err2 ? err2 : "unknown");
        if (err2)
          LLVMDisposeMessage(err2);
      }
    }
  }

  return ZAN_OK;
}

static zan_status_t zan_opt_configure_llvm_passes_ex(
    zan_irgen_t *g, zan_opt_level_t level, const zan_opt_knobs_t *knobs,
    zan_opt_report_t *report_out) {
  static const zan_opt_knobs_t default_knobs;
  if (!knobs)
    knobs = &default_knobs;
  zan_opt_enforce_closure_fn_align(g->mod);
  if (level == ZAN_OPT_NONE)
    return ZAN_OK;

  LLVMTargetMachineRef tm = NULL;
  if (zan_irgen_create_target_machine(g, &tm) != ZAN_OK)
    return ZAN_ERROR;

  zan_status_t status;
  bool has_custom_pipe =
      (knobs->pipeline && knobs->pipeline[0]) ||
      (getenv("ZAN_OPT_PIPELINE") && getenv("ZAN_OPT_PIPELINE")[0]);
  if (!has_custom_pipe && zan_opt_plan_finish(g, level)) {
    status = zan_verify_ir_strict()
                 ? zan_opt_verify_module(g->mod, "before optimization")
                 : ZAN_OK;
    int ol = 0, vec = 0;
    if (status == ZAN_OK &&
        !zan_opt_prepare_level(g->mod, level, knobs, &ol, &vec, true))
      status = ZAN_ERROR;
    rt_defer_state_t defer;
    memset(&defer, 0, sizeof(defer));
    if (status == ZAN_OK && level != ZAN_OPT_BASIC)
      rt_defer_outline(g->mod, &defer);
    if (status == ZAN_OK) {
      zan_opt_simplify_module(g->mod, tm, ol, vec);
      rt_defer_restore_guard(g->mod, &defer);
      if (zan_verify_ir_strict())
        status = zan_opt_verify_module(g->mod, "after simplification pipeline");
    }
    /* Soft-guard region versioning sits at default<ON>'s
     * optimizer-early point, i.e. between the halves (guard_version.cpp). */
    if (status == ZAN_OK && guard_version_wanted(level, false)) {
      status = zan_opt_run_pre_gv_passes(g->mod, tm, level, knobs, g,
                                         report_out, true);
      if (status == ZAN_OK) {
        zan_guard_version_module(g->mod, tm);
        if (zan_verify_ir_strict())
          status = zan_opt_verify_module(g->mod, "after guard versioning");
      }
    }
    if (status == ZAN_OK) {
      bool post_changed = zan_opt_run_post_inline_passes(
          g->mod, level, knobs, g, report_out, true,
          late_arc_wanted(level, false));
      bool rt_unmarked = rt_defer_restore_attrs(g->mod, &defer, true, level);
      const char *cleanup =
          zan_opt_post_cleanup_pipeline(level, rt_unmarked, post_changed);
      if (cleanup) {
        status = run_checked_passes(g->mod, tm, cleanup);
        if (status == ZAN_OK &&
            !zan_opt_knob_off(knobs->no_devirt, "ZAN_NO_OPT_DEVIRT")) {
          zan_devirt_stats_t ds2 = zan_opt_devirt_mod(g->mod, g);
          if (ds2.calls_devirtualized > 0) {
            if (report_out)
              report_out->devirt.calls_devirtualized += ds2.calls_devirtualized;
            const char *cleanup2 =
                zan_opt_post_cleanup_pipeline(level, false, true);
            if (cleanup2)
              status = run_checked_passes(g->mod, tm, cleanup2);
          }
        }
      }
    } else {
      rt_defer_restore_attrs(g->mod, &defer, false, ZAN_OPT_FULL);
    }
    /* List 槽宽检查提出循环（见 zan_opt_run_passes_on_module 同名步骤）。
     * 放在两半之间：后半段只有 LICM 没有 GVN，循环里重读的 Count/数据指针
     * 要先在这里外提，后半段的向量化才看得到干净循环。 */
    if (status == ZAN_OK && list_hoist_wanted(level, false)) {
      if (zan_opt_hoist_list_width_checks(g->mod) > 0)
        status = run_checked_passes(g->mod, tm, LIST_HOIST_CLEANUP);
    }
    bool guard_or_strlen = zan_opt_outline_guard_raises(g->mod, level);
    if (guard_outline_file_trampolines(g->mod, level))
      guard_or_strlen = true;
    if (zan_opt_shrink_nonnull_strlen(g->mod, level))
      guard_or_strlen = true;
    if (status == ZAN_OK && guard_or_strlen)
      status = run_checked_passes(g->mod, tm, "function(early-cse<memssa>,simplifycfg)");
    /* Drop bodies the inliner left dead now, so extern-library pruning
     * between here and object emission sees the final call graph. */
    if (status == ZAN_OK) {
      zan_opt_prune_dead_eh_personality(g->mod);
      status = run_checked_passes(g->mod, NULL, "globaldce");
    }
    if (status != ZAN_OK)
      g->opt_finish_level = 0;
  } else {
    status = zan_opt_run_passes_ex(g->mod, tm, level, knobs, g, report_out,
                                   true);
  }
  if (tm)
    LLVMDisposeTargetMachine(tm);
  return status;
}

zan_status_t zan_opt_configure_llvm_passes(zan_irgen_t *g,
                                           zan_opt_level_t level,
                                           const zan_opt_knobs_t *knobs) {
  return zan_opt_configure_llvm_passes_ex(g, level, knobs, NULL);
}

zan_status_t zan_opt_run_passes_on_module(LLVMModuleRef mod,
                                          LLVMTargetMachineRef tm,
                                          zan_opt_level_t level,
                                          const zan_opt_knobs_t *knobs) {
  return zan_opt_run_passes_ex(mod, tm, level, knobs, NULL, NULL, true);
}

void zan_opt_unit_prelude(LLVMModuleRef mod) {
  /* The nothrow collapse needs every callee body: run it on the whole
   * module before it is split, never on a unit. */
  if (!getenv("ZAN_NO_UNWIND_SHRINK"))
    zan_shrink_collapse_invokes(mod);
}

int zan_opt_run_passes_on_unit(LLVMModuleRef mod, LLVMTargetMachineRef tm,
                               int level) {
  return zan_opt_run_passes_ex(mod, tm, (zan_opt_level_t)level, NULL, NULL,
                               NULL, false) == ZAN_OK
             ? 0
             : -1;
}

/* 全局死代码消除 (GlobalDCE)：纯可达性扫描剔除未引用的内部符号 */
zan_status_t zan_opt_strip_unused(zan_irgen_t *g) {
  return run_checked_passes(g->mod, NULL, "globaldce");
}

zan_escape_stats_t zan_opt_escape(zan_irgen_t *g) {
  if (!g || !g->mod) {
    zan_escape_stats_t empty = {0, 0};
    return empty;
  }
  return zan_opt_escape_mod(g->mod);
}

bool zan_opt_knob_off(signed char knob, const char *env) {
  if (knob == 1)
    return true;
  if (knob == 0)
    return getenv(env) != NULL;
  return false;
}

static zan_status_t zan_opt_early_mem2reg(zan_irgen_t *g,
                                          const zan_opt_knobs_t *knobs) {
  const char *early =
      knobs->early_passes ? knobs->early_passes : getenv("ZAN_EARLY_PASSES");
  if (early && strcmp(early, "none") == 0)
    return ZAN_OK;
  return run_checked_passes(g->mod, NULL,
                            (early && early[0]) ? early : "sroa,early-cse");
}

/* --fp-contract: fuse `a*b + c` written in one expression into
 * llvm.fmuladd, as clang does for -ffp-contract=on (mandel 0.60 s -> C's
 * 0.45 s). Run right after irgen, before any CSE: a single-use fmul feeding
 * an fadd/fsub is then exactly a product inside the same source expression
 * (locals still live in allocas, so nothing is fused across statements).
 * Off by default: a fused result can differ in the last bit from the
 * separately rounded one, and Zan, like C#, otherwise gives the same float
 * results on every CPU. */
static LLVMValueRef fpc_single_mul(LLVMValueRef v) {
  if (!LLVMIsAInstruction(v) || LLVMGetInstructionOpcode(v) != LLVMFMul)
    return NULL;
  LLVMUseRef u = LLVMGetFirstUse(v);
  return u && !LLVMGetNextUse(u) ? v : NULL;
}

static int zan_opt_fp_contract(LLVMModuleRef mod) {
  LLVMContextRef ctx = LLVMGetModuleContext(mod);
  LLVMBuilderRef b = LLVMCreateBuilderInContext(ctx);
  unsigned id = LLVMLookupIntrinsicID("llvm.fmuladd", 12);
  int n = 0;
  for (LLVMValueRef fn = LLVMGetFirstFunction(mod); fn;
       fn = LLVMGetNextFunction(fn))
    for (LLVMBasicBlockRef bb = LLVMGetFirstBasicBlock(fn); bb;
         bb = LLVMGetNextBasicBlock(bb)) {
      LLVMValueRef i = LLVMGetFirstInstruction(bb);
      while (i) {
        LLVMValueRef next = LLVMGetNextInstruction(i);
        LLVMOpcode op = LLVMGetInstructionOpcode(i);
        LLVMTypeRef ty = LLVMTypeOf(i);
        LLVMTypeKind tk = LLVMGetTypeKind(ty);
        if ((op == LLVMFAdd || op == LLVMFSub) &&
            (tk == LLVMDoubleTypeKind || tk == LLVMFloatTypeKind)) {
          LLVMValueRef l = LLVMGetOperand(i, 0), r = LLVMGetOperand(i, 1);
          LLVMValueRef mul = fpc_single_mul(l);
          bool mul_left = mul != NULL;
          if (!mul)
            mul = fpc_single_mul(r);
          if (mul) {
            LLVMPositionBuilderBefore(b, i);
            LLVMValueRef x = LLVMGetOperand(mul, 0), y = LLVMGetOperand(mul, 1);
            LLVMValueRef addend = mul_left ? r : l;
            if (op == LLVMFSub) {
              if (mul_left)
                addend = LLVMBuildFNeg(b, addend, "fpc.neg"); /* a*b - c */
              else
                x = LLVMBuildFNeg(b, x, "fpc.neg"); /* c - a*b */
            }
            LLVMValueRef fma = LLVMGetIntrinsicDeclaration(mod, id, &ty, 1);
            LLVMValueRef args[3] = {x, y, addend};
            LLVMValueRef call = LLVMBuildCall2(b, LLVMGlobalGetValueType(fma),
                                               fma, args, 3, "fpc.fma");
            LLVMReplaceAllUsesWith(i, call);
            LLVMInstructionEraseFromParent(i);
            LLVMInstructionEraseFromParent(mul);
            n++;
          }
        }
        i = next;
      }
    }
  LLVMDisposeBuilder(b);
  return n;
}

/* Remove unused __zan_eh_state_fast lookups (and unused GEPs/bitcasts hanging
 * off them) before optimizing so inlining into loops does not carry dead TSD
 * lookups. */
static int zan_opt_drop_dead_eh_state(LLVMModuleRef mod) {
  LLVMValueRef sf = LLVMGetNamedFunction(mod, "__zan_eh_state_fast");
  if (!sf)
    return 0;
  int n = 0;
  LLVMUseRef u = LLVMGetFirstUse(sf);
  while (u) {
    LLVMValueRef call = LLVMGetUser(u);
    u = LLVMGetNextUse(u);
    if (!LLVMIsACallInst(call) || LLVMGetCalledValue(call) != sf)
      continue;
    bool changed = true;
    while (changed) {
      changed = false;
      for (LLVMUseRef cu = LLVMGetFirstUse(call); cu; cu = LLVMGetNextUse(cu)) {
        LLVMValueRef user = LLVMGetUser(cu);
        if ((LLVMIsAGetElementPtrInst(user) || LLVMIsABitCastInst(user)) &&
            !LLVMGetFirstUse(user)) {
          LLVMInstructionEraseFromParent(user);
          changed = true;
          break;
        }
      }
    }
    if (!LLVMGetFirstUse(call)) {
      if (u && LLVMGetUser(u) == call)
        u = LLVMGetNextUse(u);
      LLVMInstructionEraseFromParent(call);
      n++;
    }
  }
  return n;
}

/* Fixed-size allocas emitted mid-function are dynamic allocations to LLVM:
 * hoist them to the entry block so loops do not grow the stack. Runs at every
 * optimization level, -O0 included. */
static int zan_hoist_static_allocas(LLVMModuleRef mod) {
  LLVMBuilderRef b = LLVMCreateBuilderInContext(LLVMGetModuleContext(mod));
  int moved = 0;
  for (LLVMValueRef fn = LLVMGetFirstFunction(mod); fn;
       fn = LLVMGetNextFunction(fn)) {
    if (LLVMIsDeclaration(fn) || LLVMCountBasicBlocks(fn) < 2)
      continue;
    LLVMBasicBlockRef entry = LLVMGetEntryBasicBlock(fn);
    LLVMValueRef at = LLVMGetFirstInstruction(entry);
    while (at && LLVMIsAAllocaInst(at))
      at = LLVMGetNextInstruction(at);
    if (!at)
      continue;
    for (LLVMBasicBlockRef bb = LLVMGetNextBasicBlock(entry); bb;
         bb = LLVMGetNextBasicBlock(bb)) {
      LLVMValueRef i = LLVMGetFirstInstruction(bb);
      while (i) {
        LLVMValueRef next = LLVMGetNextInstruction(i);
        if (LLVMIsAAllocaInst(i) &&
            LLVMIsAConstantInt(LLVMGetOperand(i, 0))) {
          LLVMInstructionRemoveFromParent(i);
          LLVMPositionBuilderBefore(b, at);
          LLVMInsertIntoBuilder(b, i);
          moved++;
        }
        i = next;
      }
    }
  }
  LLVMDisposeBuilder(b);
  return moved;
}

zan_opt_report_t zan_optimize(zan_irgen_t *g, zan_binder_t *binder,
                              zan_opt_level_t level,
                              const zan_opt_knobs_t *knobs) {
  zan_opt_report_t report;
  static const zan_opt_knobs_t default_knobs;
  if (!knobs)
    knobs = &default_knobs;
  memset(&report, 0, sizeof(report));
  if (zan_opt_verify_module(g->mod, "before optimizer") != ZAN_OK)
    return report;
  report.success = true;
  zan_hoist_static_allocas(g->mod);
  if (level == ZAN_OPT_NONE)
    return report;

  double t0 = get_time_ms();

  /* 调试旋钮：-fno-opt-<name>（或回退 ZAN_NO_OPT_<NAME>=1）跳过对应
   * 自定义 pass（A595 二分） */
  zan_opt_tbaa(g->mod);
  if (!getenv("ZAN_KEEP_DEAD_EH_STATE"))
    zan_opt_drop_dead_eh_state(g->mod);
  if (g->fp_contract)
    zan_opt_fp_contract(g->mod);
  if (!zan_opt_knob_off(knobs->no_early, "ZAN_NO_OPT_EARLY") &&
      zan_opt_early_mem2reg(g, knobs) != ZAN_OK) {
    report.success = false;
    return report;
  }
  zan_opt_eh_tmp_mod(g->mod);
  if (!zan_opt_knob_off(knobs->no_escape, "ZAN_NO_OPT_ESCAPE"))
    report.escape = zan_opt_escape(g);
  if (!zan_opt_knob_off(knobs->no_arc, "ZAN_NO_OPT_ARC"))
    report.arc = zan_opt_arc(g, level);
  if (!zan_opt_knob_off(knobs->no_devirt, "ZAN_NO_OPT_DEVIRT"))
    report.devirt = zan_opt_devirtualize(g, binder);
  if (!zan_opt_knob_off(knobs->no_constfold, "ZAN_NO_OPT_CONSTFOLD"))
    report.constfold = zan_opt_const_fold(g);
  if (!zan_opt_knob_off(knobs->no_dce, "ZAN_NO_OPT_DCE"))
    report.dce = zan_opt_dce(g);
  if (!zan_opt_knob_off(knobs->no_inline, "ZAN_NO_OPT_INLINE"))
    report.inlining = zan_opt_inline(g, level);
  if (g->opt_zan_passes_only) {
    /* Partitioned backend: the LLVM pipeline runs per unit (or, when the
     * module is not split, through zan_opt_configure_llvm_passes). */
    report.success =
        zan_opt_verify_module(g->mod, "after Zan passes") == ZAN_OK;
  } else {
    report.success =
        zan_opt_configure_llvm_passes_ex(g, level, knobs, &report) == ZAN_OK;
  }

  double t1 = get_time_ms();
  report.time_ms = t1 - t0;

  return report;
}

void zan_opt_report_print(const zan_opt_report_t *report) {
  zan_bcache_logf("Optimization report (%.1f ms):\n", report->time_ms);
  if (report->escape.stack_promoted > 0)
    zan_bcache_logf("  Escape: %d objects promoted to stack (of %d analyzed)\n",
                    report->escape.stack_promoted,
                    report->escape.objects_analyzed);
  if (report->arc.pairs_elided > 0)
    zan_bcache_logf("  ARC: %d retain/release pairs elided\n",
                    report->arc.pairs_elided);
  if (report->devirt.calls_devirtualized > 0)
    zan_bcache_logf("  Devirt: %d virtual calls resolved\n",
                    report->devirt.calls_devirtualized);
  if (report->constfold.constants_folded > 0)
    zan_bcache_logf("  Const: %d expressions folded\n",
                    report->constfold.constants_folded);
  if (report->dce.dead_stores > 0)
    zan_bcache_logf("  DCE: %d dead stores removed\n",
                    report->dce.dead_stores);
  if (report->inlining.functions_inlined > 0)
    zan_bcache_logf("  Inline: %d functions inlined\n",
                    report->inlining.functions_inlined);
}
