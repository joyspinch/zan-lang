if(NOT DEFINED ZANC OR NOT DEFINED SRC OR NOT DEFINED OUT_EXE)
  message(FATAL_ERROR "s14_crash_json.cmake requires ZANC, SRC, OUT_EXE")
endif()

get_filename_component(_out_dir "${OUT_EXE}" DIRECTORY)
file(MAKE_DIRECTORY "${_out_dir}")
set(_json_out "${_out_dir}/s14_crash_report.json")
file(REMOVE "${_json_out}")

execute_process(
  COMMAND "${ZANC}" "${SRC}" --auto-stdlib --no-strict-throws -o "${OUT_EXE}"
  RESULT_VARIABLE _cc_rc
  OUTPUT_VARIABLE _cc_out
  ERROR_VARIABLE _cc_err
)
if(NOT _cc_rc EQUAL 0)
  message(FATAL_ERROR "Compile failed (${_cc_rc}):\n${_cc_out}\n${_cc_err}")
endif()

set(ENV{ZAN_CRASH_FORMAT} "json")
set(ENV{ZAN_CRASH_JSON} "${_json_out}")
execute_process(
  COMMAND "${OUT_EXE}"
  RESULT_VARIABLE _run_rc
  OUTPUT_VARIABLE _run_out
  ERROR_VARIABLE _run_err
)
unset(ENV{ZAN_CRASH_FORMAT})
unset(ENV{ZAN_CRASH_JSON})

if(_run_rc EQUAL 0)
  message(FATAL_ERROR "Expected non-zero exit on unhandled exception, got 0")
endif()

if(NOT EXISTS "${_json_out}")
  message(FATAL_ERROR "Expected JSON crash file at ${_json_out}, stderr:\n${_run_err}")
endif()

file(READ "${_json_out}" _json_file)
foreach(_pat IN ITEMS
  "\"schema\":\"zan-crash-v1\""
  "\"kind\":\"unhandled_exception\""
  "\"exception\":\"InvalidOperationException\""
  "\"message\":\"boom_s14\""
  "\"sched_seed\":4242"
  "\"frame\":101"
  "\"label\":\"MoveUp\""
  "\"frame\":102"
  "\"label\":\"Attack\""
  "\"frames\":["
)
  string(FIND "${_run_err}" "${_pat}" _idx_err)
  if(_idx_err EQUAL -1)
    message(FATAL_ERROR "stderr missing ${_pat}\nGot:\n${_run_err}")
  endif()
  string(FIND "${_json_file}" "${_pat}" _idx_file)
  if(_idx_file EQUAL -1)
    message(FATAL_ERROR "JSON file missing ${_pat}\nGot:\n${_json_file}")
  endif()
endforeach()
