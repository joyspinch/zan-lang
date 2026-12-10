# S28 exhaustive switch diagnostic (W2205 + fix-it) contract.
if(NOT DEFINED ZANC2 OR NOT DEFINED WARN_SRC OR NOT DEFINED OK_SRC OR NOT DEFINED OUT_DIR)
  message(FATAL_ERROR "ZANC2, WARN_SRC, OK_SRC and OUT_DIR are required")
endif()

file(MAKE_DIRECTORY "${OUT_DIR}")

function(zanc2_se_compile src out_exe out_rc_var out_log_var)
  execute_process(
    COMMAND "${ZANC2}" "${src}" --auto-stdlib -O2 -o "${out_exe}"
    WORKING_DIRECTORY "${OUT_DIR}"
    RESULT_VARIABLE rc OUTPUT_VARIABLE outp ERROR_VARIABLE errp TIMEOUT 300)
  set(${out_rc_var} "${rc}" PARENT_SCOPE)
  set(${out_log_var} "${outp}\n${errp}" PARENT_SCOPE)
endfunction()

# 1. Warn case: compiles (warnings only) and flags all 5 non-exhaustive switch patterns.
zanc2_se_compile("${WARN_SRC}" "${OUT_DIR}/switch_exhaustive_warn.exe" rc log)
if(NOT "${rc}" STREQUAL "0")
  message(FATAL_ERROR "[SwitchExhaustive] warn case must compile (rc=${rc}):\n${log}")
endif()
foreach(_pat
    "W2205"
    "non-exhaustive switch expression on 'Color'; missing case\\(s\\): Blue"
    "non-exhaustive switch expression on 'Shape'; missing case\\(s\\): Circle, Point"
    "non-exhaustive switch expression on 'bool'; missing case\\(s\\): false"
    "non-exhaustive switch statement on 'Shape'; missing case\\(s\\): Rect"
    "non-exhaustive switch statement on 'Color'; missing case\\(s\\): Green")
  if(NOT "${log}" MATCHES "${_pat}")
    message(FATAL_ERROR "missing expected W2205 pattern '${_pat}':\n${log}")
  endif()
endforeach()

# 2. Clean case: 0 W2205 warnings and compiles cleanly.
zanc2_se_compile("${OK_SRC}" "${OUT_DIR}/switch_exhaustive_ok.exe" rc log)
if(NOT "${rc}" STREQUAL "0")
  message(FATAL_ERROR "[SwitchExhaustive] clean case must compile (rc=${rc}):\n${log}")
endif()
if("${log}" MATCHES "W2205")
  message(FATAL_ERROR "[SwitchExhaustive] clean case must not emit W2205:\n${log}")
endif()

message(STATUS "S28 exhaustive switch diagnostic (W2205) contract verified")
