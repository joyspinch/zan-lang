# ABI case: compile SRC with zanc2 or Stage0 zanc (optionally cross, e.g. macos-x64), run it through an
# optional launcher (RUN_PREFIX, e.g. "arch;-x86_64" for Rosetta) and compare stdout with EXPECTED.
#   cmake -DZANC=<zanc2> -DSRC=<.zan> -DEXPECTED=<.out> -DOUT_EXE=<exe>
#         [-DZANC_ARGS=<args;...>] [-DRUN_PREFIX=<launcher;args>] -DWORKDIR=<dir> -P run_zanc2_abi_case.cmake
foreach(_v ZANC SRC EXPECTED OUT_EXE WORKDIR)
  if(NOT DEFINED ${_v})
    message(FATAL_ERROR "run_zanc2_abi_case: ${_v} is required")
  endif()
endforeach()
execute_process(
  COMMAND ${ZANC} ${SRC} -o ${OUT_EXE} ${ZANC_ARGS}
  WORKING_DIRECTORY ${WORKDIR}
  RESULT_VARIABLE _crc
  OUTPUT_VARIABLE _cout
  ERROR_VARIABLE _cerr)
if(NOT _crc EQUAL 0)
  message(FATAL_ERROR "compile failed (rc=${_crc})\n${_cout}${_cerr}")
endif()
execute_process(
  COMMAND ${RUN_PREFIX} ${OUT_EXE}
  WORKING_DIRECTORY ${WORKDIR}
  RESULT_VARIABLE _rrc
  OUTPUT_VARIABLE _actual
  ERROR_VARIABLE _rerr)
file(READ ${EXPECTED} _expected)
string(REPLACE "\r\n" "\n" _actual "${_actual}")
string(REPLACE "\r\n" "\n" _expected "${_expected}")
if(NOT _rrc EQUAL 0 OR NOT _actual STREQUAL _expected)
  message(FATAL_ERROR "run rc=${_rrc}\n--- expected\n${_expected}--- actual\n${_actual}--- stderr\n${_rerr}")
endif()
