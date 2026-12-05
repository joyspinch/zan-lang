# [NoAlloc] (E3100) diagnostic parity: Stage0 zanc and zanc2 must both reject SRC
# with the same E3100 messages on the same lines (columns follow each compiler's own
# span convention and are not compared), and exactly EXPECT_COUNT of them.
#   -DZANC=<zanc> -DZANC2=<zanc2> -DSRC=<case.zan> -DOUT_DIR=<dir> -DEXPECT_COUNT=<n>
if(NOT DEFINED ZANC OR NOT DEFINED ZANC2 OR NOT DEFINED SRC OR NOT DEFINED OUT_DIR OR NOT DEFINED EXPECT_COUNT)
  message(FATAL_ERROR "ZANC, ZANC2, SRC, OUT_DIR and EXPECT_COUNT are required")
endif()
file(MAKE_DIRECTORY "${OUT_DIR}")

function(_collect_e3100 compiler out_var)
  execute_process(COMMAND "${compiler}" "${SRC}" --auto-stdlib -o "${OUT_DIR}/noalloc_parity_out"
    RESULT_VARIABLE rc OUTPUT_VARIABLE outp ERROR_VARIABLE errp TIMEOUT 120)
  if(rc EQUAL 0)
    message(FATAL_ERROR "${compiler} accepted ${SRC}; expected E3100 errors")
  endif()
  string(ASCII 27 esc)
  string(REGEX REPLACE "${esc}\\[[0-9;]*m" "" log "${outp}\n${errp}")
  string(REPLACE "\r\n" "\n" log "${log}")
  string(REPLACE "\n" ";" lines "${log}")
  set(found "")
  foreach(line IN LISTS lines)
    # Stage0: file:L:C: error: [E3100] msg    zanc2: file:L:C: error[E3100]: msg
    if(line MATCHES "\\.zan:([0-9]+):[0-9]+: error(\\[E3100\\]:|: \\[E3100\\]) (.*)$")
      list(APPEND found "${CMAKE_MATCH_1}: ${CMAKE_MATCH_3}")
    endif()
  endforeach()
  list(SORT found)
  set(${out_var} "${found}" PARENT_SCOPE)
endfunction()

_collect_e3100("${ZANC}" stage0)
_collect_e3100("${ZANC2}" zanc2)
list(LENGTH stage0 n0)
list(LENGTH zanc2 n2)
string(REPLACE ";" "\n" s0 "${stage0}")
string(REPLACE ";" "\n" s2 "${zanc2}")
if(NOT n0 EQUAL EXPECT_COUNT OR NOT n2 EQUAL EXPECT_COUNT OR NOT stage0 STREQUAL zanc2)
  message(FATAL_ERROR "E3100 parity mismatch (expected ${EXPECT_COUNT})\n--- Stage0 (${n0})\n${s0}\n--- zanc2 (${n2})\n${s2}")
endif()
message(STATUS "E3100 parity OK: ${n2} diagnostics")
