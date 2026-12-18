# Use the same source, output and object cache to catch preference leakage across builds.
file(MAKE_DIRECTORY "${WORK}")
set(exe "${WORK}/gpu_preference.exe")
foreach(mode default high default)
  set(flags)
  if(mode STREQUAL "high")
    list(APPEND flags --prefer-high-performance-gpu)
  endif()
  execute_process(COMMAND "${ZANC}" "${ROOT}/tests/windows_gpu_preference.zan"
    --auto-stdlib --cache-dir "${WORK}/cache" --publish --no-strict-null --no-strict-sendable -O2 ${flags} -o "${exe}"
    WORKING_DIRECTORY "${WORK}" RESULT_VARIABLE rc ERROR_VARIABLE err TIMEOUT 120)
  if(NOT "${rc}" STREQUAL "0")
    message(FATAL_ERROR "${mode} GPU preference compile failed (${rc}): ${err}")
  endif()
  execute_process(COMMAND "${exe}" "${mode}" RESULT_VARIABLE rc TIMEOUT 15)
  if(NOT "${rc}" STREQUAL "0")
    message(FATAL_ERROR "${mode} GPU preference export mismatch (${rc})")
  endif()
endforeach()
