# B-ID232 ③ regression gate:
# Generic [ReflectClosedDispatch] + [ReflectMethodName(paramIdx, arity)] keeps registered
# reflection targets callable under --publish while pruning unregistered same-arity methods.
cmake_policy(SET CMP0012 NEW)
if(NOT ZANC OR NOT SRC OR NOT OUT_EXE OR NOT WORKDIR)
  message(FATAL_ERROR "run_reflect_closed_dispatch_attr.cmake: ZANC, SRC, OUT_EXE and WORKDIR are required")
endif()

set(stage_dir ${WORKDIR}/reflect_closed_dispatch_stage)
file(REMOVE_RECURSE ${stage_dir})
file(MAKE_DIRECTORY ${stage_dir})

set(out_ll ${stage_dir}/reflect_closed_dispatch.ll)
execute_process(
  COMMAND ${ZANC} ${SRC} --auto-stdlib --publish --no-strict-null --no-strict-sendable -Oz --emit ll -o ${out_ll}
  RESULT_VARIABLE ll_rc
  OUTPUT_VARIABLE ll_out
  ERROR_VARIABLE  ll_err)
if(NOT ll_rc EQUAL 0)
  message(FATAL_ERROR "IR emit failed (rc=${ll_rc})\n${ll_out}${ll_err}")
endif()

file(READ ${out_ll} ir_text)
string(FIND "${ir_text}" "PRUNED_UNREGISTERED_MARKER" hit_pruned)
if(NOT hit_pruned EQUAL -1)
  message(FATAL_ERROR "[ReflectClosedDispatch] leaked unregistered method body into --publish IR")
endif()

execute_process(
  COMMAND ${ZANC} ${SRC} --auto-stdlib --publish --no-strict-null --no-strict-sendable -Oz -o ${OUT_EXE}
  RESULT_VARIABLE build_rc
  OUTPUT_VARIABLE build_out
  ERROR_VARIABLE  build_err)
if(NOT build_rc EQUAL 0)
  message(FATAL_ERROR "compile failed (rc=${build_rc})\n${build_out}${build_err}")
endif()

execute_process(
  COMMAND ${OUT_EXE}
  RESULT_VARIABLE run_rc
  OUTPUT_VARIABLE run_out
  ERROR_VARIABLE  run_err)
if(NOT run_rc EQUAL 0)
  message(FATAL_ERROR "run failed (rc=${run_rc})\nstdout:\n${run_out}\nstderr:\n${run_err}")
endif()
string(STRIP "${run_out}" actual)
if(NOT actual STREQUAL "CLOSED_DISPATCH_ATTR_OK")
  message(FATAL_ERROR "unexpected output: '${actual}'")
endif()

file(REMOVE_RECURSE ${stage_dir})
message(STATUS "reflect_closed_dispatch_attr: [ReflectClosedDispatch] + [ReflectMethodName] verified")
