if(NOT DEFINED ZANC OR NOT DEFINED SRC OR NOT DEFINED OUT_EXE)
  message(FATAL_ERROR "run_publish_hardening.cmake requires ZANC, SRC, OUT_EXE")
endif()

get_filename_component(_out_dir "${OUT_EXE}" DIRECTORY)
file(MAKE_DIRECTORY "${_out_dir}")
set(_plain_exe "${OUT_EXE}_plain")

# 1. Compile with --publish --no-obfuscate-strings (proves strings are stripped/compiled out, not merely XORed)
execute_process(
  COMMAND "${ZANC}" "${SRC}" --auto-stdlib --publish --no-obfuscate-strings -o "${_plain_exe}"
  RESULT_VARIABLE _cc_plain_rc
  OUTPUT_VARIABLE _cc_plain_out
  ERROR_VARIABLE _cc_plain_err
)
if(NOT _cc_plain_rc EQUAL 0)
  message(FATAL_ERROR "Publish plain compile failed (${_cc_plain_rc}):\n${_cc_plain_out}\n${_cc_plain_err}")
endif()

# 2. Compile with --publish (default string obfuscation enabled)
execute_process(
  COMMAND "${ZANC}" "${SRC}" --auto-stdlib --publish -o "${OUT_EXE}"
  RESULT_VARIABLE _cc_rc
  OUTPUT_VARIABLE _cc_out
  ERROR_VARIABLE _cc_err
)
if(NOT _cc_rc EQUAL 0)
  message(FATAL_ERROR "Publish compile failed (${_cc_rc}):\n${_cc_out}\n${_cc_err}")
endif()

# Helper: assert none of the forbidden ASCII substrings appear anywhere in the binary
function(assert_binary_clean bin_path)
  file(READ "${bin_path}" _bin_hex HEX)
  string(TOLOWER "${_bin_hex}" _bin_hex)
  foreach(_needle IN ITEMS
    "SecretWidget"
    "ZAN_OOM_INJECT_SITE"
    "ZAN_RT_HARD"
    "ZAN_RT_BACKTRACE"
    "ZAN_CRASH_JSON"
    "ZAN_CRASH_FORMAT"
    "ZAN_CRASH_SYMBOLIZE"
    "ZAN_SOFT_SHARED_SCRATCH"
  )
    string(HEX "${_needle}" _needle_hex)
    string(TOLOWER "${_needle_hex}" _needle_hex)
    string(FIND "${_bin_hex}" "${_needle_hex}" _found_idx)
    if(NOT _found_idx EQUAL -1)
      message(FATAL_ERROR "Forbidden string '${_needle}' found in publish binary: ${bin_path}")
    endif()
  endforeach()
endfunction()

assert_binary_clean("${_plain_exe}")
assert_binary_clean("${OUT_EXE}")

# Verify Exception subclass type name is still preserved in the un-obfuscated publish binary
# (needed by CoreEh.EhPanicUnhandledVt for readable unhandled exception diagnostics).
file(READ "${_plain_exe}" _plain_hex HEX)
string(TOLOWER "${_plain_hex}" _plain_hex)
string(HEX "SecretDomainException" _ex_hex)
string(TOLOWER "${_ex_hex}" _ex_hex)
string(FIND "${_plain_hex}" "${_ex_hex}" _ex_idx)
if(_ex_idx EQUAL -1)
  message(FATAL_ERROR "Expected Exception subclass name 'SecretDomainException' to be preserved in ${_plain_exe}")
endif()

# 3. Run both binaries with OOM injection + diagnostic env vars set; must succeed cleanly
foreach(_exe IN ITEMS "${_plain_exe}" "${OUT_EXE}")
  set(ENV{ZAN_OOM_INJECT_SITE} "all:1")
  set(ENV{ZAN_RT_HARD} "1")
  set(ENV{ZAN_CRASH_FORMAT} "json")
  execute_process(
    COMMAND "${_exe}"
    RESULT_VARIABLE _run_rc
    OUTPUT_VARIABLE _run_out
    ERROR_VARIABLE _run_err
  )
  unset(ENV{ZAN_OOM_INJECT_SITE})
  unset(ENV{ZAN_RT_HARD})
  unset(ENV{ZAN_CRASH_FORMAT})

  if(NOT _run_rc EQUAL 0)
    message(FATAL_ERROR "Publish binary ${_exe} failed with rc=${_run_rc}:\nstdout:\n${_run_out}\nstderr:\n${_run_err}")
  endif()

  string(FIND "${_run_out}" "SecretWidget" _leak_idx)
  if(NOT _leak_idx EQUAL -1)
    message(FATAL_ERROR "Non-exception class name leaked in ToString() output:\n${_run_out}")
  endif()

  foreach(_expect IN ITEMS
    "w=\n"
    "ex=caught-domain-ok"
    "count=2"
    "done"
  )
    string(FIND "${_run_out}" "${_expect}" _idx)
    if(_idx EQUAL -1)
      message(FATAL_ERROR "Publish binary ${_exe} stdout missing '${_expect}':\nGot:\n${_run_out}")
    endif()
  endforeach()
endforeach()
