# S15 IDisposable resource-leak static error (E3116 default) and warning (W2203 under --no-strict-disposable) diagnostic contract.
if(NOT DEFINED ZANC2 OR NOT DEFINED WARN_SRC OR NOT DEFINED OK_SRC OR NOT DEFINED OUT_DIR)
  message(FATAL_ERROR "ZANC2, WARN_SRC, OK_SRC and OUT_DIR are required")
endif()

file(MAKE_DIRECTORY "${OUT_DIR}")

function(zanc2_dl_compile src out_exe extra_flag out_rc_var out_log_var)
  if("${extra_flag}" STREQUAL "")
    execute_process(
      COMMAND "${ZANC2}" "${src}" --auto-stdlib -O2 -o "${out_exe}"
      WORKING_DIRECTORY "${OUT_DIR}"
      RESULT_VARIABLE rc OUTPUT_VARIABLE outp ERROR_VARIABLE errp TIMEOUT 300)
  else()
    execute_process(
      COMMAND "${ZANC2}" "${src}" --auto-stdlib "${extra_flag}" -O2 -o "${out_exe}"
      WORKING_DIRECTORY "${OUT_DIR}"
      RESULT_VARIABLE rc OUTPUT_VARIABLE outp ERROR_VARIABLE errp TIMEOUT 300)
  endif()
  set(${out_rc_var} "${rc}" PARENT_SCOPE)
  set(${out_log_var} "${outp}\n${errp}" PARENT_SCOPE)
endfunction()

# 0. Default strict mode: leaked IDisposable locals are hard errors (E3116).
execute_process(COMMAND "${ZANC2}" "${WARN_SRC}" --auto-stdlib --check-only
  RESULT_VARIABLE rc OUTPUT_VARIABLE outp ERROR_VARIABLE errp TIMEOUT 60)
string(REGEX MATCHALL "\\[E3116\\]" strict_errors "${outp}${errp}")
list(LENGTH strict_errors strict_error_count)
if("${rc}" STREQUAL "0" OR NOT strict_error_count EQUAL 7)
  message(FATAL_ERROR "default --check-only must fail with 7 E3116 errors (rc=${rc}, count=${strict_error_count}):\n${outp}${errp}")
endif()

# 1. Downgraded mode (--no-strict-disposable): each leaked allocation is diagnosed once as W2203.
execute_process(COMMAND "${ZANC2}" "${WARN_SRC}" --auto-stdlib --no-strict-disposable --check-only
  RESULT_VARIABLE rc OUTPUT_VARIABLE outp ERROR_VARIABLE errp TIMEOUT 60)
string(REGEX MATCHALL "\\[W2203\\]" warnings "${outp}${errp}")
list(LENGTH warnings warning_count)
if(NOT "${rc}" STREQUAL "0" OR NOT warning_count EQUAL 7)
  message(FATAL_ERROR "--no-strict-disposable --check-only must emit 7 W2203 warnings:\n${outp}${errp}")
endif()

zanc2_dl_compile("${WARN_SRC}" "${OUT_DIR}/disposable_leak_warn.exe" "--no-strict-disposable" rc log)
if(NOT "${rc}" STREQUAL "0")
  message(FATAL_ERROR "[DisposableLeak] warn case under --no-strict-disposable must compile (rc=${rc}):\n${log}")
endif()
foreach(_pat
    "W2203"
    "IDisposable local 'simpleRes' of type 'MyHandle' is not disposed"
    "IDisposable local 'partialRes' of type 'MyHandle' is not disposed"
    "IDisposable local 'derivedRes' of type 'DerivedHandle' is not disposed"
    "IDisposable local 'loopRes' of type 'MyHandle' is not disposed"
    "IDisposable local 'replaced' of type 'MyHandle' is not disposed"
    "IDisposable local 'cleared' of type 'MyHandle' is not disposed"
    "IDisposable local 'conditional' of type 'MyHandle' is not disposed")
  if(NOT "${log}" MATCHES "${_pat}")
    message(FATAL_ERROR "missing expected W2203 pattern '${_pat}':\n${log}")
  endif()
endforeach()

# 2. Clean case: using, virtual using, try/finally null-guard, Close, return, field, arg, closure -> 0 E3116 / W2203.
zanc2_dl_compile("${OK_SRC}" "${OUT_DIR}/disposable_leak_ok.exe" "" rc log)
if(NOT "${rc}" STREQUAL "0")
  message(FATAL_ERROR "[DisposableLeak] clean case must compile under default strict mode (rc=${rc}):\n${log}")
endif()
if("${log}" MATCHES "W2203|E3116")
  message(FATAL_ERROR "[DisposableLeak] clean case must not emit W2203/E3116:\n${log}")
endif()

message(STATUS "S15 IDisposable leak diagnostic (E3116 default / W2203 downgraded) contract verified")
