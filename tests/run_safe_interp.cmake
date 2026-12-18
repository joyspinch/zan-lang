# S6 Context-aware safe interpolation (SqlInterpolation / HtmlInterpolation / ArgvInterpolation) & S0134/S0135 gate.
if(NOT DEFINED ZANC2 OR NOT DEFINED ERR_SRC OR NOT DEFINED OK_SRC OR NOT DEFINED OUT_DIR)
  message(FATAL_ERROR "ZANC2, ERR_SRC, OK_SRC and OUT_DIR are required")
endif()

file(MAKE_DIRECTORY "${OUT_DIR}")

# 1. Clean safe interpolation usage must compile with --publish and execute cleanly with --check-leaks.
set(_ok_exe "${OUT_DIR}/safe_interp_ok.exe")
execute_process(
  COMMAND "${ZANC2}" "${OK_SRC}" --auto-stdlib --publish --no-strict-null --no-strict-sendable -O2 -o "${_ok_exe}"
  WORKING_DIRECTORY "${OUT_DIR}"
  RESULT_VARIABLE rc OUTPUT_VARIABLE outp ERROR_VARIABLE errp TIMEOUT 300)
set(_ok_log "${outp}\n${errp}")
if(NOT "${rc}" STREQUAL "0")
  message(FATAL_ERROR "[S6] safe_interp_ok --publish failed (rc=${rc}):\n${_ok_log}")
endif()
if("${_ok_log}" MATCHES "S0134|S0135|S0136")
  message(FATAL_ERROR "[S6] safe_interp_ok must not emit S0134/S0135:\n${_ok_log}")
endif()

execute_process(
  COMMAND "${_ok_exe}" --check-leaks
  RESULT_VARIABLE run_rc OUTPUT_VARIABLE run_out ERROR_VARIABLE run_err TIMEOUT 60)
if(NOT "${run_rc}" STREQUAL "0")
  message(FATAL_ERROR "[S6] safe_interp_ok runtime failed (rc=${run_rc}):\n${run_out}\n${run_err}")
endif()
if(NOT "${run_out}" MATCHES "SAFE_INTERP_OK")
  message(FATAL_ERROR "[S6] unexpected output from safe_interp_ok:\n${run_out}\n${run_err}")
endif()

# 2. Dynamic string passed where SqlInterpolation / HtmlInterpolation / ArgvInterpolation exists:
#    Standard mode (no --publish) emits S0134 warnings (exit 0 with --check-only).
execute_process(
  COMMAND "${ZANC2}" "${ERR_SRC}" --auto-stdlib --check-only
  WORKING_DIRECTORY "${OUT_DIR}"
  RESULT_VARIABLE warn_rc OUTPUT_VARIABLE warn_out ERROR_VARIABLE warn_err TIMEOUT 300)
set(_warn_log "${warn_out}\n${warn_err}")
if(NOT "${warn_rc}" STREQUAL "0")
  message(FATAL_ERROR "[S6] safe_interp_err Standard mode must warn cleanly (rc=${warn_rc}):\n${_warn_log}")
endif()
string(REGEX MATCHALL "S0136" _shell_warnings "${_warn_log}")
list(LENGTH _shell_warnings _shell_count)
if(NOT _shell_count EQUAL 3)
  message(FATAL_ERROR "Expected one deprecation warning per shell overload. ${_warn_log}")
endif()
foreach(_pat "S0134" "SqlInterpolation" "HtmlInterpolation" "ArgvInterpolation")
  if(NOT "${_warn_log}" MATCHES "${_pat}")
    message(FATAL_ERROR "[S6] Standard mode output missing '${_pat}':\n${_warn_log}")
  endif()
endforeach()

# 3. Production mode (--publish) must reject dynamic string bypass with S0135 error (rc != 0).
execute_process(
  COMMAND "${ZANC2}" "${ERR_SRC}" --auto-stdlib --publish --no-strict-null --no-strict-sendable --check-only
  WORKING_DIRECTORY "${OUT_DIR}"
  RESULT_VARIABLE pub_rc OUTPUT_VARIABLE pub_out ERROR_VARIABLE pub_err TIMEOUT 300)
set(_pub_log "${pub_out}\n${pub_err}")
if("${pub_rc}" STREQUAL "0")
  message(FATAL_ERROR "[S6] safe_interp_err --publish must fail with S0135:\n${_pub_log}")
endif()
foreach(_pat "S0135" "SqlInterpolation" "HtmlInterpolation" "ArgvInterpolation")
  if(NOT "${_pub_log}" MATCHES "${_pat}")
    message(FATAL_ERROR "[S6] --publish output missing '${_pat}':\n${_pub_log}")
  endif()
endforeach()

message(STATUS "S6 safe interpolation (Sql/Html/Argv + S0134/S0135) verified: ${run_out}")
