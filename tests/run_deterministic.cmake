# S25 [Deterministic] effect check (S0132) & pure-Zan DetMath contract.
if(NOT DEFINED ZANC2 OR NOT DEFINED ERR_SRC OR NOT DEFINED OK_SRC OR NOT DEFINED OUT_DIR)
  message(FATAL_ERROR "ZANC2, ERR_SRC, OK_SRC and OUT_DIR are required")
endif()

file(MAKE_DIRECTORY "${OUT_DIR}")

function(zanc2_det_compile src out_exe extra rc_var log_var)
  if("${extra}" STREQUAL "")
    execute_process(
      COMMAND "${ZANC2}" "${src}" --auto-stdlib -O2 -o "${out_exe}"
      WORKING_DIRECTORY "${OUT_DIR}"
      RESULT_VARIABLE rc OUTPUT_VARIABLE outp ERROR_VARIABLE errp TIMEOUT 300)
  else()
    execute_process(
      COMMAND "${ZANC2}" "${src}" --auto-stdlib "${extra}" -O2 -o "${out_exe}"
      WORKING_DIRECTORY "${OUT_DIR}"
      RESULT_VARIABLE rc OUTPUT_VARIABLE outp ERROR_VARIABLE errp TIMEOUT 300)
  endif()
  set(${rc_var} "${rc}" PARENT_SCOPE)
  set(${log_var} "${outp}\n${errp}" PARENT_SCOPE)
endfunction()

# 1. Forbidden non-deterministic constructs must fail with S0132.
zanc2_det_compile("${ERR_SRC}" "${OUT_DIR}/deterministic_err.exe" "" rc log)
if("${rc}" STREQUAL "0")
  message(FATAL_ERROR "[Deterministic] invalid code must fail compilation:\n${log}")
endif()
foreach(_pat
    "S0132"
    "Math\\.Sin"
    "Math\\.Pow"
    "Math\\.FusedMultiplyAdd"
    "MathF\\.Cos"
    "DetMath\\."
    "DateTime\\.Now"
    "DateTime\\.UtcNow"
    "Stopwatch\\.NowTicks"
    "new Random\\(\\)"
    "System\\.IO\\.File"
    "System\\.Console"
    "'lock' statement is not allowed"
    "must be marked \\[Deterministic\\]")
  if(NOT "${log}" MATCHES "${_pat}")
    message(FATAL_ERROR "missing expected S0132 pattern '${_pat}':\n${log}")
  endif()
endforeach()

# 2. Clean deterministic namespace + DetMath + seeded Random + strict FP (--fp-contract disabled inside [Deterministic]).
set(_ok_exe "${OUT_DIR}/deterministic_ok.exe")
zanc2_det_compile("${OK_SRC}" "${_ok_exe}" "--fp-contract" rc log)
if(NOT "${rc}" STREQUAL "0")
  message(FATAL_ERROR "[Deterministic] clean case must compile (rc=${rc}):\n${log}")
endif()
if("${log}" MATCHES "S0132")
  message(FATAL_ERROR "[Deterministic] clean case must not emit S0132:\n${log}")
endif()

execute_process(
  COMMAND "${_ok_exe}"
  RESULT_VARIABLE run_rc OUTPUT_VARIABLE run_out ERROR_VARIABLE run_err TIMEOUT 60)
if(NOT "${run_rc}" STREQUAL "0")
  message(FATAL_ERROR "[Deterministic] clean runtime failed (rc=${run_rc}):\n${run_out}\n${run_err}")
endif()
if(NOT "${run_out}" MATCHES "DET_OK ")
  message(FATAL_ERROR "[Deterministic] unexpected output from deterministic_ok:\n${run_out}\n${run_err}")
endif()

message(STATUS "S25 [Deterministic] & DetMath contract verified: ${run_out}")
