# Compile one program with the pure-Zan compiler (zanc2) for wasm32 (WASI) and run it
# under node.
#
#   -DZANC2=<zanc2>  -DNODE=<node>  -DSRC=<case.zan>  -DOUT_WASM=<case.wasm>
#   [-DEXPECTED=<case.out>]   compare the program's stdout (LF-normalized) with a golden;
#                             the module runs under tests/wasm32/wasi_run.mjs
#   [-DRUNNER=<script.mjs>]   run `node <RUNNER> <OUT_WASM>` instead and require exit 0
#                             (a host harness with its own checks, e.g. the GUI smoke)
#   [-DEXTRA_FLAGS=<;-list of extra zanc2 flags>]
#   [-DSRC2=<second.zan> -DOUT_WASM2=<second.wasm>]   compile a second program too and pass
#                             it to the RUNNER after OUT_WASM (`node <RUNNER> <OUT_WASM> <OUT_WASM2>`)
if(NOT DEFINED ZANC2 OR NOT DEFINED NODE OR NOT DEFINED SRC OR NOT DEFINED OUT_WASM)
  message(FATAL_ERROR "ZANC2, NODE, SRC and OUT_WASM are required")
endif()

get_filename_component(_out_dir "${OUT_WASM}" DIRECTORY)
file(MAKE_DIRECTORY "${_out_dir}")

set(_cmd "${ZANC2}" "${SRC}" --auto-stdlib --target wasm32 -o "${OUT_WASM}")
if(DEFINED EXTRA_FLAGS)
  list(APPEND _cmd ${EXTRA_FLAGS})
endif()
foreach(_gate IN ITEMS null sendable throws tasks parse string-throws arithmetic bounds catch disposable cycles numeric switch float-eq secrets reflect publish-debug)
  if(NOT ";${EXTRA_FLAGS};" MATCHES ";(--strict-${_gate}|--no-strict-${_gate});")
    list(APPEND _cmd --no-strict-${_gate})
  endif()
endforeach()
execute_process(COMMAND ${_cmd}
  RESULT_VARIABLE rc OUTPUT_VARIABLE outp ERROR_VARIABLE errp TIMEOUT 300)
if(NOT rc EQUAL 0)
  message(FATAL_ERROR "zanc2 failed to compile ${SRC} for wasm32 (rc=${rc}):\n${outp}\n${errp}")
endif()
# A libc call whose Zan declaration disagrees with the C prototype links to a trapping stub.
if(errp MATCHES "signature mismatch")
  message(FATAL_ERROR "wasm-ld reported a signature mismatch for ${SRC}:\n${errp}")
endif()

set(_run_args "${OUT_WASM}")
if(DEFINED SRC2 AND DEFINED OUT_WASM2)
  set(_cmd2 "${ZANC2}" "${SRC2}" --auto-stdlib --target wasm32 -o "${OUT_WASM2}")
  if(DEFINED EXTRA_FLAGS)
    list(APPEND _cmd2 ${EXTRA_FLAGS})
  endif()
  execute_process(COMMAND ${_cmd2}
    RESULT_VARIABLE rc OUTPUT_VARIABLE outp ERROR_VARIABLE errp TIMEOUT 300)
  if(NOT rc EQUAL 0)
    message(FATAL_ERROR "zanc2 failed to compile ${SRC2} for wasm32 (rc=${rc}):\n${outp}\n${errp}")
  endif()
  if(errp MATCHES "signature mismatch")
    message(FATAL_ERROR "wasm-ld reported a signature mismatch for ${SRC2}:\n${errp}")
  endif()
  list(APPEND _run_args "${OUT_WASM2}")
endif()

if(DEFINED RUNNER)
  set(_runner "${RUNNER}")
else()
  get_filename_component(_here "${CMAKE_CURRENT_LIST_DIR}" ABSOLUTE)
  set(_runner "${_here}/wasm32/wasi_run.mjs")
endif()
execute_process(COMMAND "${NODE}" "${_runner}" ${_run_args}
  RESULT_VARIABLE rc OUTPUT_VARIABLE actual ERROR_VARIABLE errp TIMEOUT 120)
if(NOT rc EQUAL 0)
  message(FATAL_ERROR "node ${_runner} ${_run_args} exited with ${rc}:\n${actual}\n${errp}")
endif()

if(DEFINED EXPECTED)
  file(READ "${EXPECTED}" expected)
  string(REPLACE "\r\n" "\n" expected "${expected}")
  string(REPLACE "\r\n" "\n" actual "${actual}")
  if(NOT actual STREQUAL expected)
    message(FATAL_ERROR "stdout mismatch for ${SRC}\n--- expected\n${expected}--- actual\n${actual}")
  endif()
endif()
message(STATUS "zanc2 wasm32 case OK: ${SRC}")
