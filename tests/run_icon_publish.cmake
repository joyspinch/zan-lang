# Windows publish icon check.
#
# Invoked as:
#   cmake -DZANC=<zanc> -DSIZE_TOOL=<llvm-size> -DICON_PNG=<assets/zan_ios_icon.png>
#         -DWORKDIR=<dir> -P run_icon_publish.cmake
#
# A console program published without --icon must still carry the icon that
# its debug build had. No --icon flag is passed: the project-local
# assets/icon.png must be discovered by the compiler and converted to ICO.

cmake_policy(SET CMP0012 NEW)

if(NOT ZANC OR NOT SIZE_TOOL OR NOT ICON_PNG OR NOT WORKDIR)
  message(FATAL_ERROR "run_icon_publish.cmake: ZANC, SIZE_TOOL, ICON_PNG and WORKDIR are required")
endif()

file(REMOVE_RECURSE "${WORKDIR}")
file(MAKE_DIRECTORY "${WORKDIR}/src" "${WORKDIR}/assets")
file(COPY_FILE "${ICON_PNG}" "${WORKDIR}/assets/icon.png")
file(WRITE "${WORKDIR}/zan.proj"
  "name = IconPublish\n"
  "type = console\n"
  "entry = Main.zan\n"
  "target = exe\n"
  "capabilities = [\"File\"]\n")
file(WRITE "${WORKDIR}/Main.zan"
  "using System;\n"
  "class IconPublish {\n"
  "    static void Main() { Console.WriteLine(\"hi\"); }\n"
  "}\n")

set(OUT "${WORKDIR}/icon_publish.exe")
execute_process(
  COMMAND "${ZANC}" "${WORKDIR}/Main.zan" --auto-stdlib --publish
          --no-strict-null --no-strict-sendable -o "${OUT}"
  WORKING_DIRECTORY "${WORKDIR}"
  RESULT_VARIABLE _rc
  OUTPUT_VARIABLE _out
  ERROR_VARIABLE _err)
if(NOT _rc EQUAL 0)
  message(FATAL_ERROR "icon_publish: compile failed (rc=${_rc})\n${_out}${_err}")
endif()

execute_process(COMMAND "${SIZE_TOOL}" -A "${OUT}" OUTPUT_VARIABLE _sz)
set(_rsrc "")
string(REPLACE "\n" ";" _lines "${_sz}")
foreach(_line ${_lines})
  if(_line MATCHES "^\\.rsrc[ \t]+([0-9]+)")
    set(_rsrc ${CMAKE_MATCH_1})
  endif()
endforeach()
if(_rsrc STREQUAL "" OR _rsrc EQUAL 0)
  message(FATAL_ERROR "icon_publish: published exe has no .rsrc icon section:\n${_sz}")
endif()
message(STATUS "icon_publish ok: .rsrc=${_rsrc} file=${_rsrc}")

file(WRITE "${WORKDIR}/not-an-icon.txt" "not an icon\n")
set(BAD "${WORKDIR}/icon_publish_bad.exe")
execute_process(
  COMMAND "${ZANC}" "${WORKDIR}/Main.zan" --auto-stdlib --publish
          --no-strict-null --no-strict-sendable
          --icon "${WORKDIR}/not-an-icon.txt" -o "${BAD}"
  WORKING_DIRECTORY "${WORKDIR}"
  RESULT_VARIABLE _bad_rc
  OUTPUT_VARIABLE _bad_out
  ERROR_VARIABLE _bad_err)
if(_bad_rc EQUAL 0 OR NOT "${_bad_out}${_bad_err}" MATCHES "K0005")
  message(FATAL_ERROR "icon_publish: invalid explicit icon must fail with K0005 (rc=${_bad_rc})\n${_bad_out}${_bad_err}")
endif()
