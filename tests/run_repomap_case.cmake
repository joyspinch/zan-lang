# Builds tools/repomap, indexes a fixture project and checks .zanmap/callgraph.jsonl.
#
# Invoked as:
#   cmake -DZANC=<zanc> -DTOOL_DIR=<tools/repomap> -DFIXTURE=<fixture dir> \
#         -DOUT_EXE=<repomap exe> -DWORKDIR=<scratch dir> \
#         -DEXPECT_FILE=<one substring per line> -P run_repomap_case.cmake
#
# The test owns its .zanmap: it is generated fresh under WORKDIR on every run,
# never read from the (git-ignored) repo-root index a developer may or may not
# have built by hand.

if(NOT ZANC OR NOT TOOL_DIR OR NOT FIXTURE OR NOT OUT_EXE OR NOT WORKDIR OR NOT EXPECT_FILE)
  message(FATAL_ERROR "run_repomap_case.cmake: ZANC, TOOL_DIR, FIXTURE, OUT_EXE, WORKDIR and EXPECT_FILE are required")
endif()

file(GLOB_RECURSE _srcs "${TOOL_DIR}/*.zan")
list(SORT _srcs)
if(NOT _srcs)
  message(FATAL_ERROR "run_repomap_case: no .zan sources under ${TOOL_DIR}")
endif()

get_filename_component(_exe_dir "${OUT_EXE}" DIRECTORY)
file(MAKE_DIRECTORY "${_exe_dir}")
execute_process(
  COMMAND ${ZANC} ${_srcs} --auto-stdlib -o ${OUT_EXE}
  RESULT_VARIABLE _rc OUTPUT_VARIABLE _out ERROR_VARIABLE _err)
if(NOT _rc EQUAL 0)
  message(FATAL_ERROR "run_repomap_case: building repomap failed (${_rc})\n${_out}\n${_err}")
endif()

file(REMOVE_RECURSE "${WORKDIR}")
file(MAKE_DIRECTORY "${WORKDIR}")
execute_process(
  COMMAND ${OUT_EXE} ${FIXTURE}
  WORKING_DIRECTORY ${WORKDIR}
  RESULT_VARIABLE _rc OUTPUT_VARIABLE _out ERROR_VARIABLE _err)
if(NOT _rc EQUAL 0)
  message(FATAL_ERROR "run_repomap_case: repomap exited with ${_rc}\n${_out}\n${_err}")
endif()

set(_cg "${WORKDIR}/.zanmap/callgraph.jsonl")
if(NOT EXISTS "${_cg}")
  message(FATAL_ERROR "run_repomap_case: ${_cg} was not generated\n${_out}")
endif()
file(READ "${_cg}" _text)
file(STRINGS "${EXPECT_FILE}" _needles)
foreach(_needle IN LISTS _needles)
  string(FIND "${_text}" "${_needle}" _pos)
  if(_pos EQUAL -1)
    message(FATAL_ERROR "run_repomap_case: callgraph.jsonl lacks ${_needle}\n--- callgraph.jsonl ---\n${_text}")
  endif()
endforeach()
message(STATUS "repomap-owner-member-ok: 1")
