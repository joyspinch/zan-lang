# Compile must SUCCEED and the log must carry EXPECT_REGEX at exactly EXPECT_WARN_LINES
# (each line once, no other line) -- for default-mode warnings whose strict twin is an
# error case under run_compile_error.cmake.
if(NOT DEFINED ZANC OR NOT DEFINED SRC OR NOT DEFINED OUT_EXE OR NOT DEFINED EXPECT_REGEX OR
   NOT DEFINED EXPECT_WARN_LINES)
  message(FATAL_ERROR "ZANC, SRC, OUT_EXE, EXPECT_REGEX and EXPECT_WARN_LINES are required")
endif()
set(_zanc_cmd "${ZANC}" "${SRC}")
if(DEFINED ZANC_ARGS)
  foreach(_arg ${ZANC_ARGS})
    list(APPEND _zanc_cmd "${_arg}")
  endforeach()
endif()
execute_process(
  COMMAND ${_zanc_cmd} -o "${OUT_EXE}"
  RESULT_VARIABLE compile_result
  OUTPUT_VARIABLE compile_stdout
  ERROR_VARIABLE compile_stderr)
set(compile_log "${compile_stdout}\n${compile_stderr}")
if(NOT compile_result EQUAL 0)
  message(FATAL_ERROR "expected compilation to succeed (warnings only):\n${compile_log}")
endif()
get_filename_component(_src_stem "${SRC}" NAME_WE)
string(REGEX MATCHALL "${_src_stem}\\.zan:[0-9]+:[0-9]+: ${EXPECT_REGEX}" _hits "${compile_log}")
set(_got "")
foreach(_h IN LISTS _hits)
  string(REGEX REPLACE "^${_src_stem}\\.zan:([0-9]+):.*" "\\1" _l "${_h}")
  list(APPEND _got "${_l}")
endforeach()
if(NOT "${_got}" STREQUAL "${EXPECT_WARN_LINES}")
  message(FATAL_ERROR "expected '${EXPECT_REGEX}' at lines [${EXPECT_WARN_LINES}], got [${_got}]:\n${compile_log}")
endif()
