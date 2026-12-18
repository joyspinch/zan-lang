# S29 [FrameHot] (W2204 warning + fix-it) & [ZeroAlloc] (E3100 error) diagnostic contract.
if(NOT DEFINED ZANC2 OR NOT DEFINED WARN_SRC OR NOT DEFINED OK_SRC OR NOT DEFINED ZERO_ERR_SRC OR NOT DEFINED OUT_DIR)
  message(FATAL_ERROR "ZANC2, WARN_SRC, OK_SRC, ZERO_ERR_SRC and OUT_DIR are required")
endif()

file(MAKE_DIRECTORY "${OUT_DIR}")

function(zanc2_fh_compile src out_exe out_rc_var out_log_var)
  execute_process(
    COMMAND "${ZANC2}" "${src}" --auto-stdlib -O2 -o "${out_exe}"
    WORKING_DIRECTORY "${OUT_DIR}"
    RESULT_VARIABLE rc OUTPUT_VARIABLE outp ERROR_VARIABLE errp TIMEOUT 300)
  set(${out_rc_var} "${rc}" PARENT_SCOPE)
  set(${out_log_var} "${outp}\n${errp}" PARENT_SCOPE)
endfunction()

# 1. [FrameHot] warn case: compiles (warnings only) and reports all 5 W2204 categories.
zanc2_fh_compile("${WARN_SRC}" "${OUT_DIR}/frame_hot_warn.exe" rc log)
if(NOT "${rc}" STREQUAL "0")
  message(FATAL_ERROR "[FrameHot] warn case must compile (rc=${rc}):\n${log}")
endif()
foreach(_pat
    "W2204"
    "heap object allocation in \\[FrameHot\\]"
    "heap array allocation in \\[FrameHot\\]"
    "string concatenation allocates on the heap in \\[FrameHot\\]"
    "calls allocating method 'AllocHelper'"
    "ARC retain/release traffic inside loop in \\[FrameHot\\]")
  if(NOT "${log}" MATCHES "${_pat}")
    message(FATAL_ERROR "missing expected W2204 pattern '${_pat}':\n${log}")
  endif()
endforeach()

# 2. [FrameHot] + [ZeroAlloc] clean case: 0 W2204 warnings and 0 errors.
zanc2_fh_compile("${OK_SRC}" "${OUT_DIR}/frame_hot_ok.exe" rc log)
if(NOT "${rc}" STREQUAL "0")
  message(FATAL_ERROR "[FrameHot] clean case must compile (rc=${rc}):\n${log}")
endif()
if("${log}" MATCHES "W2204")
  message(FATAL_ERROR "[FrameHot] clean case (stack-promoted + scalar structs) must not emit W2204:\n${log}")
endif()

# 3. [ZeroAlloc] violation: hard E3100 compile error.
zanc2_fh_compile("${ZERO_ERR_SRC}" "${OUT_DIR}/zero_alloc_err.exe" rc log)
if("${rc}" STREQUAL "0")
  message(FATAL_ERROR "[ZeroAlloc] violation must fail compilation:\n${log}")
endif()
if(NOT "${log}" MATCHES "E3100")
  message(FATAL_ERROR "[ZeroAlloc] violation must report E3100:\n${log}")
endif()

message(STATUS "S29 [FrameHot]/[ZeroAlloc] diagnostic contract verified")
