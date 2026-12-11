# List<T> element access in plain loops must avoid per-iteration slot-width tag checks.
#
# Stage0 (erased List<T>) needed a post-hoc LLVM hoist pass (`lw.esz.hoist`).
# Pure-Zan zanc2 monomorphizes `List<int>` directly to typed `i32[]` loads with
# zero runtime slot-width tag dispatch. This test verifies direct typed `i32`
# GEP/load emission in `Program_SumInts` (or `lw.esz.hoist` on legacy compilers).

set(_ir_on "${WORKDIR}/list_width_hoist_on.ll")
file(REMOVE "${_ir_on}")

execute_process(
  COMMAND "${ZANC}" "${SRC}" --auto-stdlib -O2 --emit-ir
  OUTPUT_VARIABLE _on ERROR_VARIABLE _err RESULT_VARIABLE _rc WORKING_DIRECTORY "${WORKDIR}")
if(NOT _rc EQUAL 0)
  message(FATAL_ERROR "run_list_width_hoist_ir: zanc failed (rc=${_rc})\n${_err}")
endif()
file(WRITE "${_ir_on}" "${_on}")

string(REGEX MATCH "define[^\n]*Program_SumInts\\([^\n]*\\{[^}]+\\}" _sum_fn "${_on}")
if(_sum_fn STREQUAL "")
  message(FATAL_ERROR "run_list_width_hoist_ir: Program_SumInts not found in optimized IR")
endif()
if(_sum_fn MATCHES "zan_list_get|zan_list_repack")
  message(FATAL_ERROR "run_list_width_hoist_ir: Program_SumInts still calls dynamic list getter/repack")
endif()
# zanc emits `getelementptr inbounds i32`; newer LLVM (seen on 23) InstCombine
# canonicalizes the same 4-byte stride to `getelementptr inbounds [4 x i8]`
# (optionally `nuw`). Either spelling feeding a `load i32` is the typed path.
set(_typed_gep "getelementptr inbounds (nuw )?(i32|\\[4 x i8\\]), ")
if(NOT ((_sum_fn MATCHES "${_typed_gep}" AND _sum_fn MATCHES "load i32, ptr %arr\\.at")
        OR _sum_fn MATCHES "lw\\.esz\\.hoist"))
  message(FATAL_ERROR "run_list_width_hoist_ir: Program_SumInts neither monomorphized to direct i32 GEP nor hoisted width check")
endif()
message(STATUS "run_list_width_hoist_ir: ok")
