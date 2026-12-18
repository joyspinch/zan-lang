# Exercise async and decimal runtime selection with and without MIR body consumption.
file(MAKE_DIRECTORY "${WORK}")
set(exe "${WORK}/runtime_link${EXE_EXT}")
set(src "${CMAKE_CURRENT_LIST_DIR}/codegen/runtime_from_source")
file(READ "${src}.out" expected)
string(STRIP "${expected}" expected)
string(RANDOM LENGTH 16 ALPHABET 0123456789abcdef run_id)
set(cache "${WORK}/objects-${run_id}")
foreach(state "0 hit/1 miss" "1 hit/0 miss")
  execute_process(COMMAND "${CMAKE_COMMAND}" -E env ZAN_BUILD_CACHE=1 ZAN_DUMP_OPT_IR=
    "${ZANC}" "${src}.zan" --auto-stdlib --no-packages --time --cache-dir "${cache}" -O2 -o "${exe}"
    WORKING_DIRECTORY "${WORK}" RESULT_VARIABLE rc ERROR_VARIABLE err TIMEOUT 180)
  if(NOT "${rc}" STREQUAL "0" OR NOT err MATCHES "build cache: object ${state}")
    message(FATAL_ERROR "Expected ${state} when linking runtime (${rc})\n${err}")
  endif()
  execute_process(COMMAND "${exe}" WORKING_DIRECTORY "${WORK}" RESULT_VARIABLE rc
    OUTPUT_VARIABLE actual OUTPUT_STRIP_TRAILING_WHITESPACE ERROR_VARIABLE err TIMEOUT 20 ENCODING UTF-8)
  if(NOT "${rc}" STREQUAL "0" OR NOT actual STREQUAL expected)
    message(FATAL_ERROR "Runtime output mismatch after ${state} (${rc})\n${actual}\n${err}")
  endif()
endforeach()
file(REMOVE_RECURSE "${cache}")
