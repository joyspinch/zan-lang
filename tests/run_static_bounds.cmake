# Compile-time static array bounds diagnostic (S0204 warning / S0205 error).
#
#   1. default mode    -> the OOB case warns (S0204) and still compiles
#   2. --strict-bounds -> the OOB case fails (S0205)
#   3. default mode    -> the legal near-miss case compiles clean
#   4. --strict-bounds -> the legal near-miss case still compiles clean
#
# The legal case is the false-positive guard: the diagnostic must stay quiet on
# a narrowing-cast index (`(byte)300` is 44 at runtime), on a non-constant
# index, on an array handed to a call (MIR cannot tell by-value from ref/out),
# and on multi-dimensional arrays (their allocation records only the first
# dimension).
if(NOT DEFINED ZANC2 OR NOT DEFINED OOB_SRC OR NOT DEFINED OK_SRC OR NOT DEFINED OUT_DIR)
  message(FATAL_ERROR "ZANC2, OOB_SRC, OK_SRC and OUT_DIR are required")
endif()

file(MAKE_DIRECTORY "${OUT_DIR}")

function(zanc2_bounds_compile src out_exe strict out_rc_var out_log_var)
  set(_cmd "${ZANC2}" "${src}" --auto-stdlib -O1 -o "${out_exe}")
  if(strict)
    list(APPEND _cmd --strict-bounds)
  else()
    list(APPEND _cmd --no-strict-bounds)
  endif()
  execute_process(
    COMMAND ${_cmd}
    WORKING_DIRECTORY "${OUT_DIR}"
    RESULT_VARIABLE rc OUTPUT_VARIABLE outp ERROR_VARIABLE errp TIMEOUT 300)
  set(${out_rc_var} "${rc}" PARENT_SCOPE)
  set(${out_log_var} "${outp}\n${errp}" PARENT_SCOPE)
endfunction()

# ---- 1. default mode: warn, keep compiling ----
zanc2_bounds_compile("${OOB_SRC}" "${OUT_DIR}/static_bounds_oob_default.exe" 0 rc log)
if(NOT "${rc}" STREQUAL "0")
  message(FATAL_ERROR "default mode must still compile the OOB case (rc=${rc}):\n${log}")
endif()
foreach(_expected "index 7 is not in \\[0, 5\\)" "index 5 is not in \\[0, 5\\)"
                   "index 0 is not in \\[0, 0\\)" "index -1 is not in \\[0, 5\\)"
                   "index 9 is not in \\[0, 5\\)" "index 6 is not in \\[0, 5\\)"
                   "index 8 is not in \\[0, 5\\)" "index 2 is not in \\[0, 2\\)")
  if(NOT "${log}" MATCHES "${_expected}")
    message(FATAL_ERROR "default mode must report '${_expected}' on the OOB case:\n${log}")
  endif()
endforeach()
# Four plain accesses, one element address, two computed lengths and three computed indices.
string(REGEX MATCHALL "S0204" _hits "${log}")
list(LENGTH _hits _hit_count)
if(NOT _hit_count EQUAL 10)
  message(FATAL_ERROR "expected 10 S0204 diagnostics, got ${_hit_count}:\n${log}")
endif()
if(NOT "${log}" MATCHES "S0204")
  message(FATAL_ERROR "default mode must report S0204 on the OOB case:\n${log}")
endif()
if("${log}" MATCHES "S0205")
  message(FATAL_ERROR "default mode must not report S0205 (that is the --strict-bounds code):\n${log}")
endif()

# ---- 2. --strict-bounds: the same case is a hard error ----
zanc2_bounds_compile("${OOB_SRC}" "${OUT_DIR}/static_bounds_oob_strict.exe" 1 rc log)
if("${rc}" STREQUAL "0")
  message(FATAL_ERROR "--strict-bounds must fail the OOB case:\n${log}")
endif()
string(REGEX MATCHALL "S0205" _errors "${log}")
list(LENGTH _errors _error_count)
if(NOT _error_count EQUAL 10)
  message(FATAL_ERROR "expected 10 S0205 diagnostics, got ${_error_count}:\n${log}")
endif()
if("${log}" MATCHES "S0204")
  message(FATAL_ERROR "--strict-bounds must report S0205, not S0204:\n${log}")
endif()

# Publication defaults to strict bounds in both spellings, with explicit override.
foreach(_publish IN ITEMS --publish --release)
  execute_process(COMMAND "${ZANC2}" "${OOB_SRC}" --auto-stdlib --check-only ${_publish}
    RESULT_VARIABLE rc OUTPUT_VARIABLE outp ERROR_VARIABLE errp TIMEOUT 60)
  if("${rc}" STREQUAL "0" OR NOT "${outp}${errp}" MATCHES "S0205")
    message(FATAL_ERROR "${_publish} must block proven bounds faults ${outp}${errp}")
  endif()
  execute_process(COMMAND "${ZANC2}" "${OOB_SRC}" --auto-stdlib --check-only --no-strict-bounds ${_publish}
    RESULT_VARIABLE rc OUTPUT_VARIABLE outp ERROR_VARIABLE errp TIMEOUT 60)
  if(NOT "${rc}" STREQUAL "0" OR NOT "${outp}${errp}" MATCHES "S0204")
    message(FATAL_ERROR "--no-strict-bounds ${_publish} must retain warnings ${outp}${errp}")
  endif()
endforeach()

# ---- 3 & 4. the legal near-miss case must stay clean in both modes ----
zanc2_bounds_compile("${OK_SRC}" "${OUT_DIR}/static_bounds_ok_default.exe" 0 rc log)
if(NOT "${rc}" STREQUAL "0")
  message(FATAL_ERROR "the legal case must compile in default mode (rc=${rc}):\n${log}")
endif()
if("${log}" MATCHES "S0204" OR "${log}" MATCHES "S0205")
  message(FATAL_ERROR "the legal case must not trigger the static bounds diagnostic:\n${log}")
endif()

zanc2_bounds_compile("${OK_SRC}" "${OUT_DIR}/static_bounds_ok_strict.exe" 1 rc log)
if(NOT "${rc}" STREQUAL "0")
  message(FATAL_ERROR "the legal case must compile under --strict-bounds (rc=${rc}):\n${log}")
endif()
if("${log}" MATCHES "S0204" OR "${log}" MATCHES "S0205")
  message(FATAL_ERROR "the legal case must not trigger the static bounds diagnostic:\n${log}")
endif()

# ---- 5 & 6. B-ID252 ② dynamic-length / negative-param / string / List / Span ----
get_filename_component(_diag_dir "${OOB_SRC}" DIRECTORY)
set(_dyn_oob "${_diag_dir}/static_bounds_dynamic_oob.zan")
set(_dyn_ok  "${_diag_dir}/static_bounds_dynamic_ok.zan")
if(EXISTS "${_dyn_oob}" AND EXISTS "${_dyn_ok}")
  zanc2_bounds_compile("${_dyn_oob}" "${OUT_DIR}/static_bounds_dyn_oob_default.exe" 0 rc log)
  if(NOT "${rc}" STREQUAL "0")
    message(FATAL_ERROR "default mode must still compile dynamic OOB case (rc=${rc}):\n${log}")
  endif()
  string(REGEX MATCHALL "S0204" _dyn_hits "${log}")
  list(LENGTH _dyn_hits _dyn_hit_count)
  if(NOT _dyn_hit_count EQUAL 11)
    message(FATAL_ERROR "expected 11 S0204 diagnostics on dynamic OOB case, got ${_dyn_hit_count}:\n${log}")
  endif()

  zanc2_bounds_compile("${_dyn_oob}" "${OUT_DIR}/static_bounds_dyn_oob_strict.exe" 1 rc log)
  if("${rc}" STREQUAL "0")
    message(FATAL_ERROR "--strict-bounds must fail dynamic OOB case:\n${log}")
  endif()
  if(NOT "${log}" MATCHES "S0205")
    message(FATAL_ERROR "--strict-bounds must report S0205 on dynamic OOB case:\n${log}")
  endif()

  zanc2_bounds_compile("${_dyn_ok}" "${OUT_DIR}/static_bounds_dyn_ok_strict.exe" 1 rc log)
  if(NOT "${rc}" STREQUAL "0")
    message(FATAL_ERROR "dynamic legal case must compile under --strict-bounds (rc=${rc}):\n${log}")
  endif()
  if("${log}" MATCHES "S0204" OR "${log}" MATCHES "S0205")
    message(FATAL_ERROR "dynamic legal case must not trigger S0204/S0205:\n${log}")
  endif()
endif()

# ---- 7 & 8. B-ID252 ③ cross-block dominating branch & single-exit loop OOB ----
set(_cfg_oob "${_diag_dir}/static_bounds_cfg_oob.zan")
set(_cfg_ok  "${_diag_dir}/static_bounds_cfg_ok.zan")
if(EXISTS "${_cfg_oob}" AND EXISTS "${_cfg_ok}")
  zanc2_bounds_compile("${_cfg_oob}" "${OUT_DIR}/static_bounds_cfg_oob_default.exe" 0 rc log)
  if(NOT "${rc}" STREQUAL "0")
    message(FATAL_ERROR "default mode must still compile CFG/loop OOB case (rc=${rc}):\n${log}")
  endif()
  string(REGEX MATCHALL "S0204" _cfg_hits "${log}")
  list(LENGTH _cfg_hits _cfg_hit_count)
  if(NOT _cfg_hit_count EQUAL 10)
    message(FATAL_ERROR "expected 10 S0204 diagnostics on CFG/loop OOB case, got ${_cfg_hit_count}:\n${log}")
  endif()

  zanc2_bounds_compile("${_cfg_oob}" "${OUT_DIR}/static_bounds_cfg_oob_strict.exe" 1 rc log)
  if("${rc}" STREQUAL "0")
    message(FATAL_ERROR "--strict-bounds must fail CFG/loop OOB case:\n${log}")
  endif()
  if(NOT "${log}" MATCHES "S0205")
    message(FATAL_ERROR "--strict-bounds must report S0205 on CFG/loop OOB case:\n${log}")
  endif()

  zanc2_bounds_compile("${_cfg_ok}" "${OUT_DIR}/static_bounds_cfg_ok_strict.exe" 1 rc log)
  if(NOT "${rc}" STREQUAL "0")
    message(FATAL_ERROR "CFG/loop legal case must compile under --strict-bounds (rc=${rc}):\n${log}")
  endif()
  if("${log}" MATCHES "S0204" OR "${log}" MATCHES "S0205")
    message(FATAL_ERROR "CFG/loop legal case must not trigger S0204/S0205:\n${log}")
  endif()
endif()

# ---- 9 & 10. B-ID252 ② cross-block interval lattice & non-unit-step loops ----
set(_iv_oob "${_diag_dir}/static_bounds_interval_oob.zan")
set(_iv_ok  "${_diag_dir}/static_bounds_interval_ok.zan")
if(EXISTS "${_iv_oob}" AND EXISTS "${_iv_ok}")
  zanc2_bounds_compile("${_iv_oob}" "${OUT_DIR}/static_bounds_iv_oob_default.exe" 0 rc log)
  if(NOT "${rc}" STREQUAL "0")
    message(FATAL_ERROR "default mode must still compile interval OOB case (rc=${rc}):\n${log}")
  endif()
  string(REGEX MATCHALL "S0204" _iv_hits "${log}")
  list(LENGTH _iv_hits _iv_hit_count)
  if(NOT _iv_hit_count EQUAL 12)
    message(FATAL_ERROR "expected 12 S0204 diagnostics on interval OOB case, got ${_iv_hit_count}:\n${log}")
  endif()

  zanc2_bounds_compile("${_iv_oob}" "${OUT_DIR}/static_bounds_iv_oob_strict.exe" 1 rc log)
  if("${rc}" STREQUAL "0")
    message(FATAL_ERROR "--strict-bounds must fail interval OOB case:\n${log}")
  endif()
  if(NOT "${log}" MATCHES "S0205")
    message(FATAL_ERROR "--strict-bounds must report S0205 on interval OOB case:\n${log}")
  endif()

  zanc2_bounds_compile("${_iv_ok}" "${OUT_DIR}/static_bounds_iv_ok_strict.exe" 1 rc log)
  if(NOT "${rc}" STREQUAL "0")
    message(FATAL_ERROR "interval legal case must compile under --strict-bounds (rc=${rc}):\n${log}")
  endif()
  if("${log}" MATCHES "S0204" OR "${log}" MATCHES "S0205")
    message(FATAL_ERROR "interval legal case must not trigger S0204/S0205:\n${log}")
  endif()
endif()

message(STATUS "static bounds diagnostic contract verified (S0204 warning / S0205 error)")
