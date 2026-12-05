# zanc2 links plain Android executables (no --emit-apk) against the bundled bionic subset
# (toolchain/android-*) with ld.lld, like Stage0's linker_cross.c: a static executable when
# nothing imports a native library, otherwise a dynamic PIE with /system/bin/linker64.
file(MAKE_DIRECTORY "${OUT_DIR}")
foreach(_case console gui)
  set(_exe "${OUT_DIR}/android_exe_link_${_case}")
  file(REMOVE "${_exe}")
  execute_process(
    COMMAND "${ZANC2}" "${SRC_DIR}/exe_link_${_case}.zan" --auto-stdlib --target android-arm64 -o "${_exe}"
    RESULT_VARIABLE _rc OUTPUT_VARIABLE _out ERROR_VARIABLE _err)
  if(NOT _rc EQUAL 0 OR NOT EXISTS "${_exe}")
    message(FATAL_ERROR "android_exe_link: ${_case} link failed (${_rc})\n${_out}\n${_err}")
  endif()
  execute_process(COMMAND "${READELF}" -h -l -d "${_exe}" OUTPUT_VARIABLE _elf RESULT_VARIABLE _rc)
  if(NOT _rc EQUAL 0 OR NOT _elf MATCHES "Machine: +AArch64")
    message(FATAL_ERROR "android_exe_link: ${_case} is not an AArch64 ELF\n${_elf}")
  endif()
  if(_case STREQUAL "console")
    if(_elf MATCHES "INTERP" OR _elf MATCHES "NEEDED")
      message(FATAL_ERROR "android_exe_link: console probe must link statically\n${_elf}")
    endif()
  else()
    if(NOT _elf MATCHES "Type: +DYN" OR NOT _elf MATCHES "/system/bin/linker64" OR NOT _elf MATCHES "\\[libandroid\\.so\\]")
      message(FATAL_ERROR "android_exe_link: GUI probe must be a dynamic PIE needing libandroid.so\n${_elf}")
    endif()
  endif()
  file(REMOVE "${_exe}")
endforeach()
message(STATUS "android_exe_link: console static, GUI dynamic PIE")
