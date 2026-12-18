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
# The sole driver is a resolved .so path, so no -l flag can trigger PIE by accident.
set(_root "${OUT_DIR}/android_exe_link_driver")
file(MAKE_DIRECTORY "${_root}/lib" "${_root}/bin")
set(_map "${_root}/exports.ver")
set(_so "${_root}/lib/libzan_link_probe.so")
set(_exe "${_root}/bin/probe")
file(WRITE "${_map}" "{ global: zan_link_value; local: *; };\n")
set(_args --auto-stdlib --target android-arm64)
execute_process(COMMAND "${ZANC2}" "${SRC_DIR}/exe_link_driver.zan" ${_args}
  --export-map "${_map}" -o "${_exe}" RESULT_VARIABLE _rc ERROR_VARIABLE _err)
if(_rc EQUAL 0 OR NOT _err MATCHES "requires a standalone native shared library")
  message(FATAL_ERROR "android_exe_link: export map accepted for an executable or unexpected diagnostic\n${_err}")
endif()
execute_process(COMMAND "${ZANC2}" "${SRC_DIR}/exe_link_library.zan" ${_args} --emit-lib
  --export-map "${_map}" -o "${_so}" COMMAND_ERROR_IS_FATAL ANY)
execute_process(COMMAND "${READELF}" --dyn-syms --wide -d "${_so}" OUTPUT_VARIABLE _elf COMMAND_ERROR_IS_FATAL ANY)
if(NOT _elf MATCHES "SONAME.*\\[libzan_link_probe\\.so\\]" OR NOT _elf MATCHES "zan_link_value"
   OR _elf MATCHES "AndroidDriverLibrary_Helper")
  message(FATAL_ERROR "android_exe_link: unexpected driver exports or SONAME\n${_elf}")
endif()
execute_process(COMMAND "${ZANC2}" "${SRC_DIR}/exe_link_driver.zan" ${_args}
  --driver-dir "${_root}/lib" -o "${_exe}" COMMAND_ERROR_IS_FATAL ANY)
execute_process(COMMAND "${READELF}" -h -l -d "${_exe}" OUTPUT_VARIABLE _elf COMMAND_ERROR_IS_FATAL ANY)
if(NOT _elf MATCHES "Type: +DYN" OR NOT _elf MATCHES "/system/bin/linker64"
   OR NOT _elf MATCHES "\\[libzan_link_probe\\.so\\]" OR NOT EXISTS "${_root}/bin/libzan_link_probe.so")
  message(FATAL_ERROR "android_exe_link: expected a dynamic PIE with a bundled driver\n${_elf}")
endif()
file(REMOVE "${_exe}" "${_map}" "${_so}" "${_root}/bin/libzan_link_probe.so")
file(MAKE_DIRECTORY "${_root}/lib/static")
set(_archive "${_root}/lib/static/libzan_link_probe.a")
execute_process(COMMAND "${ZANC2}" "${SRC_DIR}/exe_link_library.zan" ${_args} --emit-lib
  --runtime-from-source --no-fast-alloc -o "${_archive}" COMMAND_ERROR_IS_FATAL ANY)
execute_process(COMMAND "${ZANC2}" "${SRC_DIR}/exe_link_driver.zan" ${_args} --link-mode static
  --driver-dir "${_root}/lib" -o "${_exe}" COMMAND_ERROR_IS_FATAL ANY)
execute_process(COMMAND "${READELF}" -d "${_exe}" OUTPUT_VARIABLE _elf COMMAND_ERROR_IS_FATAL ANY)
if(_elf MATCHES "libzan_link_probe" OR EXISTS "${_root}/bin/libzan_link_probe.so")
  message(FATAL_ERROR "android_exe_link: archive consumer requires a shared driver\n${_elf}")
endif()
file(REMOVE "${_exe}" "${_archive}")
message(STATUS "android_exe_link: static console, GUI PIE, shared and static drivers")
