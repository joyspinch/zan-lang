# Nested value structs + EH under pure-Zan codegen & sharding (when host supports fork).
if(NOT ZANC OR NOT SRC OR NOT EXPECTED OR NOT OUT_EXE OR NOT WORKDIR)
  message(FATAL_ERROR "run_shard_struct_field.cmake: ZANC, SRC, EXPECTED, OUT_EXE and WORKDIR are required")
endif()

file(MAKE_DIRECTORY "${WORKDIR}")
get_filename_component(_exe_dir "${OUT_EXE}" DIRECTORY)
file(MAKE_DIRECTORY "${_exe_dir}")
set(_opt_ir "${WORKDIR}/shard-struct-field.ll")
set(_rt_cache "${WORKDIR}/rt-cache")
file(MAKE_DIRECTORY "${_rt_cache}")
file(REMOVE "${_opt_ir}")

set(ENV{ZAN_RUNTIME_CACHE_DIR} "${_rt_cache}")

set(_extra_flags "")
if(NOT WIN32)
  set(_extra_flags "--codegen-units=2")
endif()

execute_process(
  COMMAND "${ZANC}" "${SRC}" --auto-stdlib -O2 ${_extra_flags} -o "${OUT_EXE}"
  RESULT_VARIABLE compile_rc
  OUTPUT_VARIABLE compile_out
  ERROR_VARIABLE compile_err)
unset(ENV{ZAN_RUNTIME_CACHE_DIR})
if(NOT compile_rc EQUAL 0)
  message(FATAL_ERROR "compile failed (${compile_rc}):\n${compile_out}\n${compile_err}")
endif()

set(_obj_probe "${WORKDIR}/shard-struct-field.o")
set(ENV{ZAN_DUMP_OPT_IR} "${_opt_ir}")
execute_process(
  COMMAND "${ZANC}" "${SRC}" --auto-stdlib -c -O2 ${_extra_flags} -o "${_obj_probe}"
  RESULT_VARIABLE ir_rc
  OUTPUT_VARIABLE ir_out
  ERROR_VARIABLE ir_err)
unset(ENV{ZAN_DUMP_OPT_IR})
file(REMOVE "${_obj_probe}")
if(NOT ir_rc EQUAL 0)
  message(FATAL_ERROR "object IR probe failed (${ir_rc}):\n${ir_out}\n${ir_err}")
endif()

if(NOT EXISTS "${_opt_ir}")
  message(FATAL_ERROR "missing ZAN_DUMP_OPT_IR output: ${_opt_ir}")
endif()

file(READ "${_opt_ir}" _ir_txt)
foreach(_marker ShardFieldPoint ShardFieldPose ShardFieldController personality CatchScore)
  if(NOT _ir_txt MATCHES "${_marker}")
    message(FATAL_ERROR "IR dump did not contain expected marker '${_marker}'")
  endif()
endforeach()

execute_process(
  COMMAND "${OUT_EXE}"
  RESULT_VARIABLE run_rc
  OUTPUT_VARIABLE run_out
  ERROR_VARIABLE run_err)
if(NOT run_rc EQUAL 0)
  message(FATAL_ERROR "execution failed (${run_rc}):\n${run_out}\n${run_err}")
endif()

file(READ "${EXPECTED}" _expected_txt)
string(REPLACE "\r\n" "\n" _expected_norm "${_expected_txt}")
string(REPLACE "\r\n" "\n" _actual_norm "${run_out}")
if(NOT _actual_norm STREQUAL _expected_norm)
  message(FATAL_ERROR "output mismatch:\n--- expected ---\n${_expected_norm}\n--- actual ---\n${_actual_norm}")
endif()
