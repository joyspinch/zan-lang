# Compile one program with the pure-Zan compiler (zanc2), run it, and compare
# its stdout (LF-normalized) with a committed golden.
#
# For cases that only the pure-Zan compiler can build (e.g. pointer syntax the
# Stage0 C host does not parse), so they cannot live in tests/conformance/,
# which every Stage0 run globs.
#
#   -DZANC2=<zanc2>  -DSRC=<case.zan>  -DEXPECTED=<case.out>  -DOUT_EXE=<exe>
#   [-DZANC2_RT=<zanc2_zanrt_core object>]  [-DEXTRA_FLAGS=<;-list of extra zanc2 flags>]
#   [-DEXPECT_INTERNAL_IR_SYMBOL=<function defined with internal linkage in the executable IR>]
if(NOT DEFINED ZANC2 OR NOT DEFINED SRC OR NOT DEFINED EXPECTED OR NOT DEFINED OUT_EXE)
  message(FATAL_ERROR "ZANC2, SRC, EXPECTED and OUT_EXE are required")
endif()

get_filename_component(_out_dir "${OUT_EXE}" DIRECTORY)
file(MAKE_DIRECTORY "${_out_dir}")

set(_cmd "${ZANC2}" "${SRC}" --auto-stdlib -O1 -o "${OUT_EXE}")
if(DEFINED ZANC2_RT AND EXISTS "${ZANC2_RT}")
  list(APPEND _cmd --runtime-obj "${ZANC2_RT}")
endif()
if(DEFINED EXTRA_FLAGS)
  list(APPEND _cmd ${EXTRA_FLAGS})
endif()
# Generic codegen cases opt out of the production null/sendable/throws gates;
# dedicated diagnostic tests own those gates. Explicit --strict-* in EXTRA_FLAGS wins.
if(DEFINED EXTRA_FLAGS AND ";${EXTRA_FLAGS};" MATCHES ";(--publish|--release);")
  if(NOT ";${EXTRA_FLAGS};" MATCHES ";(--strict-null|--no-strict-null);")
    list(APPEND _cmd --no-strict-null)
  endif()
  if(NOT ";${EXTRA_FLAGS};" MATCHES ";(--strict-sendable|--no-strict-sendable);")
    list(APPEND _cmd --no-strict-sendable)
  endif()
  if(NOT ";${EXTRA_FLAGS};" MATCHES ";(--strict-throws|--no-strict-throws);")
    list(APPEND _cmd --no-strict-throws)
  endif()
endif()
if(DEFINED EXPECT_INTERNAL_IR_SYMBOL)
  set(_ir "${OUT_EXE}.ll")
  file(REMOVE "${_ir}")
  list(APPEND _cmd --emit-ir "${_ir}")
endif()
execute_process(COMMAND ${_cmd}
  WORKING_DIRECTORY "${_out_dir}"
  RESULT_VARIABLE rc OUTPUT_VARIABLE outp ERROR_VARIABLE errp TIMEOUT 300)
if(NOT rc EQUAL 0)
  message(FATAL_ERROR "zanc2 failed to compile ${SRC} (rc=${rc}):\n${outp}\n${errp}")
endif()
if(DEFINED EXPECT_INTERNAL_IR_SYMBOL)
  file(STRINGS "${_ir}" _definitions REGEX "^define internal .*@${EXPECT_INTERNAL_IR_SYMBOL}\\("
    LIMIT_COUNT 1)
  if(NOT _definitions)
    message(FATAL_ERROR "${_ir} has no internal definition of ${EXPECT_INTERNAL_IR_SYMBOL}:\n${outp}\n${errp}")
  endif()
  file(REMOVE "${_ir}")
endif()

execute_process(COMMAND "${OUT_EXE}"
  WORKING_DIRECTORY "${_out_dir}"
  # Zan emits UTF-8. AUTO can decode it using the Windows console code page.
  RESULT_VARIABLE rc OUTPUT_VARIABLE actual ERROR_VARIABLE errp TIMEOUT 120 ENCODING UTF-8)
# Optional -DEXPECT_RC=<n>: the program must exit with <n>, and stderr is
# appended to stdout before comparing (unhandled-exception reports).
if(DEFINED EXPECT_RC)
  if(NOT rc EQUAL EXPECT_RC)
    message(FATAL_ERROR "${OUT_EXE} exited with ${rc}, expected ${EXPECT_RC}:\n${actual}\n${errp}")
  endif()
  set(actual "${actual}${errp}")
elseif(NOT rc EQUAL 0)
  message(FATAL_ERROR "${OUT_EXE} exited with ${rc}:\n${actual}\n${errp}")
endif()

file(READ "${EXPECTED}" expected)
string(REPLACE "\r\n" "\n" expected "${expected}")
string(REPLACE "\r\n" "\n" actual "${actual}")
if(NOT actual STREQUAL expected)
  message(FATAL_ERROR "stdout mismatch for ${SRC}\n--- expected\n${expected}--- actual\n${actual}")
endif()
message(STATUS "zanc2 case OK: ${SRC}")
