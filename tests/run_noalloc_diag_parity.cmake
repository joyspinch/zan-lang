# [NoAlloc] (E3100) diagnostic contract: zanc2 must reject all allocating constructs
# inside [NoAlloc] methods and transitively across overrides/interface implementations.
#
#   -DZANC2=<zanc2> -DSRC=<case.zan> -DOUT_DIR=<dir> -DEXPECT_COUNT=<n>
if(NOT DEFINED ZANC2 OR NOT DEFINED SRC OR NOT DEFINED OUT_DIR OR NOT DEFINED EXPECT_COUNT)
  message(FATAL_ERROR "ZANC2, SRC, OUT_DIR and EXPECT_COUNT are required")
endif()

file(MAKE_DIRECTORY "${OUT_DIR}")

execute_process(
  COMMAND "${ZANC2}" "${SRC}" --auto-stdlib --check-only
  RESULT_VARIABLE rc
  OUTPUT_VARIABLE stdout_txt
  ERROR_VARIABLE stderr_txt)
if(rc EQUAL 0)
  message(FATAL_ERROR "${ZANC2} accepted ${SRC}; expected E3100 errors\n${stdout_txt}\n${stderr_txt}")
endif()

set(combined "${stdout_txt}\n${stderr_txt}")
string(REPLACE "\r\n" "\n" combined "${combined}")
string(REPLACE "\r" "\n" combined "${combined}")
string(REPLACE ";" "\\;" combined_esc "${combined}")
string(REPLACE "\n" ";" lines "${combined_esc}")

set(found "")
foreach(line IN LISTS lines)
  if(line MATCHES "\\.zan:([0-9]+):[0-9]+: error(\\[E3100\\]:|: \\[E3100\\]) (.*)$")
    list(APPEND found "${CMAKE_MATCH_1}|${CMAKE_MATCH_3}")
  endif()
endforeach()

list(LENGTH found n_found)
if(NOT n_found EQUAL EXPECT_COUNT)
  string(REPLACE ";" "\n" formatted "${found}")
  message(FATAL_ERROR "E3100 count mismatch (expected ${EXPECT_COUNT}, got ${n_found}):\n${formatted}\n--- raw output ---\n${combined}")
endif()

# Verify expected diagnostic patterns when EXPECT_COUNT == 9 (noalloc_violations.zan contract).
if(EXPECT_COUNT EQUAL 9)
  set(expected_patterns
    "override 'Run' of \\[NoAlloc\\] method must also be marked \\[NoAlloc\\]"
    "implementation 'Step' of \\[NoAlloc\\] interface method must also be marked \\[NoAlloc\\]"
    "heap object allocation"
    "heap array allocation"
    "string concatenation is not allowed"
    "string interpolation is not allowed"
    "an escaping lambda closure is not allowed"
    "cannot call Console\\.WriteLine"
    "cannot call non-\\[NoAlloc\\] method 'Helper'")
  string(REPLACE ";" "\n" joined "${found}")
  foreach(pat IN LISTS expected_patterns)
    if(NOT joined MATCHES "${pat}")
      message(FATAL_ERROR "Missing expected E3100 diagnostic matching '${pat}':\n${joined}")
    endif()
  endforeach()
endif()

message(STATUS "E3100 contract OK: ${n_found} diagnostics")
