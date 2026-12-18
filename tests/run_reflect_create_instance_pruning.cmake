# B-ID233 ① regression gate:
#   1. Exact typeof(TargetDto).CreateInstance() must NOT poison UnrelatedService's unused ctor.
#   2. Blanket On[A-Z]* method-thunk keepalive is removed (OnUnusedSecretHook / OnNotReflectedHook pruned).
#   3. Explicit [Reflectable] on class/method preserves metadata, ctor, and computed-name Invoke.
cmake_policy(SET CMP0012 NEW)
if(NOT ZANC OR NOT SRC OR NOT OUT_EXE OR NOT WORKDIR)
  message(FATAL_ERROR "run_reflect_create_instance_pruning.cmake: ZANC, SRC, OUT_EXE and WORKDIR are required")
endif()

set(stage_dir ${WORKDIR}/reflect_pruning_stage)
file(REMOVE_RECURSE ${stage_dir})
file(MAKE_DIRECTORY ${stage_dir})

set(out_ll ${stage_dir}/reflect_pruning.ll)
execute_process(
  COMMAND ${ZANC} ${SRC} --auto-stdlib --publish --no-strict-null --no-strict-sendable -Oz --emit ll -o ${out_ll}
  RESULT_VARIABLE ll_rc
  OUTPUT_VARIABLE ll_out
  ERROR_VARIABLE  ll_err)
if(NOT ll_rc EQUAL 0)
  message(FATAL_ERROR "IR emit failed (rc=${ll_rc})\n${ll_out}${ll_err}")
endif()

file(READ ${out_ll} ir_text)
string(FIND "${ir_text}" "UNREACHABLE_ON_HOOK" hit_unused_on)
string(FIND "${ir_text}" "UNREACHABLE_PLUGIN_ON_HOOK" hit_plugin_on)
if(NOT hit_unused_on EQUAL -1 OR NOT hit_plugin_on EQUAL -1)
  message(FATAL_ERROR "On[A-Z]* blanket keepalive leaked dead On* method body into --publish IR")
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
if(NOT actual STREQUAL "REFLECT_PRUNING_OK")
  message(FATAL_ERROR "unexpected output: '${actual}'")
endif()

file(REMOVE_RECURSE ${stage_dir})
message(STATUS "reflect_create_instance_pruning: scoped CreateInstance + [Reflectable] + no On* keepalive verified")
