cmake_policy(SET CMP0012 NEW)

if(NOT ZANC2 OR NOT SRC OR NOT OUT_DIR)
  message(FATAL_ERROR "run_emit_zmod.cmake: ZANC2, SRC, OUT_DIR are required")
endif()

set(_zmod_work "${OUT_DIR}/emit_zmod_test")
file(REMOVE_RECURSE "${_zmod_work}")
file(MAKE_DIRECTORY "${_zmod_work}/cache")

set(_zmod_out "${_zmod_work}/sample.zmod")
execute_process(
  COMMAND "${ZANC2}" "${SRC}" --auto-stdlib --no-strict-float-eq --emit-zmod -o "${_zmod_out}"
  RESULT_VARIABLE _rc_zmod
  OUTPUT_VARIABLE _out_zmod
  ERROR_VARIABLE _err_zmod
)
if(NOT _rc_zmod EQUAL 0)
  message(FATAL_ERROR "zanc2 --emit-zmod failed (rc=${_rc_zmod}):\n${_out_zmod}\n${_err_zmod}")
endif()
if(NOT EXISTS "${_zmod_out}")
  message(FATAL_ERROR ".zmod output missing: ${_zmod_out}")
endif()

file(READ "${_zmod_out}" _zmod_hex LIMIT 12 HEX)
string(SUBSTRING "${_zmod_hex}" 0 8 _zmod_magic)
if(NOT _zmod_magic STREQUAL "5a4d4f44")
  message(FATAL_ERROR "invalid .zmod magic: ${_zmod_magic}")
endif()

set(_exe_ext "")
if(WIN32)
  set(_exe_ext ".exe")
endif()

set(_exe_out "${_zmod_work}/sample_exe${_exe_ext}")
set(ENV{ZAN_CACHE_DIR} "${_zmod_work}/cache")
execute_process(
  COMMAND "${ZANC2}" "${SRC}" --auto-stdlib --no-strict-float-eq --codegen-units=2 -O2 -o "${_exe_out}"
  RESULT_VARIABLE _rc_exe1
  OUTPUT_VARIABLE _out_exe1
  ERROR_VARIABLE _err_exe1
)
if(NOT _rc_exe1 EQUAL 0)
  message(FATAL_ERROR "partitioned cached build 1 failed:\n${_out_exe1}\n${_err_exe1}")
endif()

if(NOT WIN32)
  file(GLOB _unit_objs "${_zmod_work}/cache/units/*.o")
  list(LENGTH _unit_objs _unit_count)
  if(_unit_count LESS 2)
    message(FATAL_ERROR "expected >= 2 partitioned unit objects in ${_zmod_work}/cache/units, got ${_unit_count}")
  endif()
else()
  file(GLOB _cache_objs "${_zmod_work}/cache/*.obj")
  list(LENGTH _cache_objs _cache_count)
  if(_cache_count LESS 1)
    message(FATAL_ERROR "expected >= 1 cached object in ${_zmod_work}/cache on Windows, got ${_cache_count}")
  endif()
endif()

execute_process(
  COMMAND "${_exe_out}"
  RESULT_VARIABLE _rc_run
  OUTPUT_VARIABLE _out_run
  ERROR_VARIABLE _err_run
)
if(NOT _rc_run EQUAL 0)
  message(FATAL_ERROR "cached executable failed (rc=${_rc_run}): ${_err_run}")
endif()

# Verify --zmod link consumption
set(_helper_src "${_zmod_work}/zmod_helper.zan")
file(WRITE "${_helper_src}" "namespace ZmodHelper;\n\npublic class Helper {\n    [UnmanagedCallersOnly(EntryPoint = \"zan_zmod_test_add\")]\n    public static int Add(int a, int b) {\n        return a + b;\n    }\n}\n")
set(_helper_zmod "${_zmod_work}/zmod_helper.zmod")
execute_process(
  COMMAND "${ZANC2}" "${_helper_src}" --emit-zmod -o "${_helper_zmod}"
  RESULT_VARIABLE _rc_helper
  OUTPUT_VARIABLE _out_helper
  ERROR_VARIABLE _err_helper
)
if(NOT _rc_helper EQUAL 0)
  message(FATAL_ERROR "helper --emit-zmod failed (rc=${_rc_helper}):\n${_out_helper}\n${_err_helper}")
endif()

set(_consumer_src "${_zmod_work}/zmod_consumer.zan")
file(WRITE "${_consumer_src}" "namespace ZmodConsumer;\nusing System;\n\nclass Program {\n    [DllImport(\"c\", EntryPoint = \"zan_zmod_test_add\")]\n    private static extern int ZmodAdd(int a, int b);\n\n    public static int Main() {\n        int r = ZmodAdd(19, 23);\n        Console.WriteLine($\"zmod_sum={r}\");\n        return r == 42 ? 0 : 1;\n    }\n}\n")
# The first input stages an object. A later invalid artifact must unwind it,
# the main object and the Windows icon before the linker is invoked.
set(_invalid_exe "${_zmod_work}/invalid_consumer${_exe_ext}")
execute_process(
  COMMAND "${ZANC2}" "${_consumer_src}" --auto-stdlib --zmod "${_helper_zmod}"
    --zmod "${_zmod_work}/missing.zmod" -o "${_invalid_exe}"
  RESULT_VARIABLE _bad_rc OUTPUT_VARIABLE _bad_out ERROR_VARIABLE _bad_err)
file(GLOB _leftovers "${_invalid_exe}*")
if(NOT "${_bad_rc}" STREQUAL "1" OR NOT _bad_err MATCHES "D0001" OR _leftovers)
  message(FATAL_ERROR "invalid zmod exit=${_bad_rc}, retained ${_leftovers}: ${_bad_out}${_bad_err}")
endif()

set(_consumer_exe "${_zmod_work}/zmod_consumer_exe${_exe_ext}")
execute_process(
  COMMAND "${ZANC2}" "${_consumer_src}" --auto-stdlib --zmod "${_helper_zmod}" -o "${_consumer_exe}"
  RESULT_VARIABLE _rc_consumer
  OUTPUT_VARIABLE _out_consumer
  ERROR_VARIABLE _err_consumer
)
if(NOT _rc_consumer EQUAL 0)
  message(FATAL_ERROR "consumer --zmod link failed (rc=${_rc_consumer}):\n${_out_consumer}\n${_err_consumer}")
endif()

execute_process(
  COMMAND "${_consumer_exe}"
  RESULT_VARIABLE _rc_crun
  OUTPUT_VARIABLE _out_crun
  ERROR_VARIABLE _err_crun
)
if(NOT _rc_crun EQUAL 0)
  message(FATAL_ERROR "consumer executable failed (rc=${_rc_crun}): ${_err_crun}")
endif()
if(NOT _out_crun MATCHES "zmod_sum=42")
  message(FATAL_ERROR "unexpected consumer output: ${_out_crun}")
endif()

file(REMOVE_RECURSE "${_zmod_work}")
