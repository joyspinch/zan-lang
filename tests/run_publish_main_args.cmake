if(NOT ZANC OR NOT SRC OR NOT EXPECTED OR NOT OUT_EXE)
  message(FATAL_ERROR "ZANC, SRC, EXPECTED and OUT_EXE are required")
endif()

# Verify converged Build Modes help surface and --help-internal escape hatch.
execute_process(
  COMMAND "${ZANC}" --help
  RESULT_VARIABLE help_rc
  OUTPUT_VARIABLE help_out
  ERROR_VARIABLE help_err)
set(_help_text "${help_out}${help_err}")
if(NOT help_rc EQUAL 0)
  message(FATAL_ERROR "zanc --help failed (${help_rc}):\n${_help_text}")
endif()
foreach(_needle "Build Modes" "--publish" "--help-internal" "--diagnostics-format=jsonl" "--semantic-refs")
  string(FIND "${_help_text}" "${_needle}" _pos)
  if(_pos EQUAL -1)
    message(FATAL_ERROR "zanc --help missing '${_needle}':\n${_help_text}")
  endif()
endforeach()

execute_process(
  COMMAND "${ZANC}" --help-internal
  RESULT_VARIABLE hi_rc
  OUTPUT_VARIABLE hi_out
  ERROR_VARIABLE hi_err)
set(_hi_text "${hi_out}${hi_err}")
if(NOT hi_rc EQUAL 0)
  message(FATAL_ERROR "zanc --help-internal failed (${hi_rc}):\n${_hi_text}")
endif()
foreach(_needle "--opt-pipeline" "--check-leaks" "--arc-guard")
  string(FIND "${_hi_text}" "${_needle}" _pos)
  if(_pos EQUAL -1)
    message(FATAL_ERROR "zanc --help-internal missing '${_needle}':\n${_hi_text}")
  endif()
endforeach()

# Verify --publish defaults to -Os (optsize + unnamed_addr on internal fns).
execute_process(
  COMMAND "${ZANC}" "${SRC}" --publish --no-strict-null --no-strict-sendable --emit-ir
  RESULT_VARIABLE ir_rc
  OUTPUT_VARIABLE ir_out
  ERROR_VARIABLE ir_err)
if(NOT ir_rc EQUAL 0)
  message(FATAL_ERROR "publish --emit-ir failed (${ir_rc}):\n${ir_err}")
endif()
string(FIND "${ir_out}" "optsize" _optsize_pos)
if(_optsize_pos EQUAL -1)
  message(FATAL_ERROR "publish --emit-ir missing default optsize attribute")
endif()
string(FIND "${ir_out}" "unnamed_addr" _uaddr_pos)
if(_uaddr_pos EQUAL -1)
  message(FATAL_ERROR "publish --emit-ir missing unnamed_addr on internal functions")
endif()
string(FIND "${ir_out}" "align 2" _align2_pos)
if(_align2_pos EQUAL -1)
  message(FATAL_ERROR "publish --emit-ir missing align 2 closure-tag ABI invariant")
endif()

execute_process(
  COMMAND "${ZANC}" "${SRC}" --publish --no-strict-null --no-strict-sendable -o "${OUT_EXE}"
  RESULT_VARIABLE compile_rc
  OUTPUT_VARIABLE compile_out
  ERROR_VARIABLE compile_err)
if(NOT compile_rc EQUAL 0)
  message(FATAL_ERROR "publish link failed (${compile_rc}):\n${compile_out}${compile_err}")
endif()

if(CMAKE_HOST_SYSTEM_NAME STREQUAL "Linux")
  # Linux native glibc releases must be ET_DYN even if clang defaults to ET_EXEC.
  file(READ "${OUT_EXE}" elf_type OFFSET 16 LIMIT 2 HEX)
  if(NOT elf_type STREQUAL "0300" AND NOT elf_type STREQUAL "0003")
    message(FATAL_ERROR "expected a position-independent Linux release, e_type=${elf_type}")
  endif()
endif()

execute_process(
  COMMAND "${OUT_EXE}" alpha "beta gamma"
  RESULT_VARIABLE run_rc
  OUTPUT_VARIABLE run_out
  ERROR_VARIABLE run_err)
if(NOT run_rc EQUAL 0)
  message(FATAL_ERROR "published program failed (${run_rc}):\n${run_out}${run_err}")
endif()
file(READ "${EXPECTED}" expected)
string(REPLACE "\r\n" "\n" expected "${expected}")
string(REPLACE "\r\n" "\n" run_out "${run_out}")
string(STRIP "${expected}" expected)
string(STRIP "${run_out}" run_out)
if(NOT run_out STREQUAL expected)
  message(FATAL_ERROR "published argv output mismatch:\nexpected: ${expected}\nactual: ${run_out}")
endif()
