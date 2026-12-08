# zanc2 --emit-hap (MobilePostLink.BuildHap + HapBuilder + NativeLinker.LinkOhos):
#  1. a Gui program with a stub hap shell (ZAN_HAP_SHELL) -> HAP entries, compiled module.json /
#     pack.info / resources.index content, libentry.so = AArch64 DSO with SONAME libentry.so,
#     NEEDED libc.so, the zan_gui_ohos_* NAPI exports, and an .init_array slot relocated to
#     Gui.Platform.Ohos.OhosHost.Boot (the napi_module_register self-registration);
#  2. a console program without any shell -> HAP still written, K0003 for the missing
#     ets/modules.abc and for the missing signature, no ets/ entry.
# Signing is not native (hap-sign-tool via ZAN_OHOS_HAP_SIGN_TOOL), so nothing to verify here.
set(_dir "${OUT_DIR}/emit_hap")
file(REMOVE_RECURSE "${_dir}")
file(MAKE_DIRECTORY "${_dir}/shell/ets" "${_dir}/x")
file(WRITE "${_dir}/shell/ets/modules.abc" "PANDA-stub-for-case_zanc2_emit_hap\n")
set(ENV{ZAN_HAP_SHELL} "${_dir}/shell")
unset(ENV{ZAN_OHOS_HAP_SIGN_TOOL})

set(_hap "${_dir}/gui.hap")
execute_process(
  COMMAND "${ZANC2}" "${SRC_DIR}/hap_gui.zan" --auto-stdlib --target ohos-arm64 --emit-hap "${_hap}"
    --hap-bundle-name com.example.zanhap --hap-label ZanHap --ohos-permission INTERNET
  RESULT_VARIABLE _rc OUTPUT_VARIABLE _out ERROR_VARIABLE _err)
if(NOT _rc EQUAL 0 OR NOT EXISTS "${_hap}")
  message(FATAL_ERROR "emit_hap: gui build failed (${_rc})\n${_out}\n${_err}")
endif()
string(REGEX REPLACE "[\r\n ]+" " " _diag_flat "${_out}${_err}")
if(NOT _diag_flat MATCHES "warning: \\[K0003\\] HAP '[^']*gui\\.hap' is unsigned")
  message(FATAL_ERROR "emit_hap: missing K0003 unsigned warning\n${_out}\n${_err}")
endif()
if(_diag_flat MATCHES "no ArkTS entry ability bytecode")
  message(FATAL_ERROR "emit_hap: ZAN_HAP_SHELL modules.abc was not picked up\n${_out}\n${_err}")
endif()
if(EXISTS "${_hap}.libentry.so" OR EXISTS "${_hap}.libentry.so.libc-stub.so")
  message(FATAL_ERROR "emit_hap: staging files left next to the HAP")
endif()

execute_process(COMMAND "${CMAKE_COMMAND}" -E tar tf "${_hap}" OUTPUT_VARIABLE _list RESULT_VARIABLE _rc)
if(NOT _rc EQUAL 0)
  message(FATAL_ERROR "emit_hap: HAP is not a readable zip")
endif()
foreach(_e ets/modules.abc libs/arm64-v8a/libentry.so module.json pack.info resources.index
           resources/base/media/icon.png resources/base/media/app_icon.png resources/base/media/startIcon.png
           resources/base/profile/main_pages.json)
  string(FIND "${_list}" "${_e}" _at)
  if(_at LESS 0)
    message(FATAL_ERROR "emit_hap: entry ${_e} missing\n${_list}")
  endif()
endforeach()
execute_process(COMMAND "${CMAKE_COMMAND}" -E tar xf "${_hap}" WORKING_DIRECTORY "${_dir}/x" RESULT_VARIABLE _rc)
if(NOT _rc EQUAL 0)
  message(FATAL_ERROR "emit_hap: extraction failed")
endif()

file(READ "${_dir}/x/module.json" _mj)
foreach(_m "\"bundleName\": \"com.example.zanhap\"" "\"type\": \"entry\"" "\"mainElement\": \"EntryAbility\""
           "\"srcEntry\": \"./ets/entryability/EntryAbility.ets\"" "\"pages\": \"\\$profile:main_pages\""
           "\"compressNativeLibs\": false" "\"name\": \"ohos.permission.INTERNET\"" "\"labelId\": 16777218"
           "\"entities\": \\[\"entity.system.home\"\\]")
  if(NOT _mj MATCHES "${_m}")
    message(FATAL_ERROR "emit_hap: module.json lacks ${_m}\n${_mj}")
  endif()
endforeach()
file(READ "${_dir}/x/pack.info" _pi)
if(NOT _pi MATCHES "\"bundleName\": \"com.example.zanhap\"" OR NOT _pi MATCHES "\"moduleName\": \"entry\""
   OR NOT _pi MATCHES "\"name\": \"entry-default\"")
  message(FATAL_ERROR "emit_hap: pack.info content\n${_pi}")
endif()
file(READ "${_dir}/x/resources/base/profile/main_pages.json" _pages)
if(NOT _pages MATCHES "\"pages/Index\"")
  message(FATAL_ERROR "emit_hap: main_pages.json\n${_pages}")
endif()
# resources.index: "Restool" header, fileSize field == file size, one KEYS + IDSS block,
# and record app_name (id 0x01000002 = labelId above) whose value is the label.
file(READ "${_dir}/x/resources.index" _ri HEX)
file(SIZE "${_dir}/x/resources.index" _risz)
string(SUBSTRING "${_ri}" 0 14 _magic)
string(SUBSTRING "${_ri}" 256 8 _fsz)
string(REGEX REPLACE "^(..)(..)(..)(..)$" "\\4\\3\\2\\1" _fsz "${_fsz}")
math(EXPR _fsz "0x${_fsz}")
if(NOT _magic STREQUAL "526573746f6f6c" OR NOT _fsz EQUAL _risz)
  message(FATAL_ERROR "emit_hap: resources.index header (magic ${_magic}, size ${_fsz} vs ${_risz})")
endif()
# 4b455953 = KEYS, 49445353 = IDSS; record: type 9 (string), id 0x01000002, "ZanHap\0", "app_name\0"
if(NOT _ri MATCHES "4b455953" OR NOT _ri MATCHES "49445353"
   OR NOT _ri MATCHES "090000000200000107005a616e4861700009006170705f6e616d6500")
  message(FATAL_ERROR "emit_hap: resources.index records")
endif()

set(_so "${_dir}/x/libs/arm64-v8a/libentry.so")
execute_process(COMMAND "${READELF}" -h -S -d -r --dyn-syms "${_so}" OUTPUT_VARIABLE _elf RESULT_VARIABLE _rc)
if(NOT _rc EQUAL 0 OR NOT _elf MATCHES "Machine: +AArch64" OR NOT _elf MATCHES "Type: +DYN")
  message(FATAL_ERROR "emit_hap: libentry.so is not an AArch64 shared object\n${_elf}")
endif()
if(NOT _elf MATCHES "\\(SONAME\\) +Library soname: \\[libentry\\.so\\]" OR NOT _elf MATCHES "\\(NEEDED\\) +Shared library: \\[libc\\.so\\]")
  message(FATAL_ERROR "emit_hap: libentry.so SONAME/NEEDED")
endif()
foreach(_sym zan_gui_ohos_xcomponent_init zan_gui_ohos_start zan_gui_ohos_attach)
  if(NOT _elf MATCHES "FUNC +GLOBAL +DEFAULT +[0-9]+ ${_sym}")
    message(FATAL_ERROR "emit_hap: libentry.so does not export ${_sym}")
  endif()
endforeach()
string(REGEX MATCH "\\.init_array +INIT_ARRAY +([0-9a-f]+) +[0-9a-f]+ +([0-9a-f]+)" _ia "${_elf}")
if(NOT _ia)
  message(FATAL_ERROR "emit_hap: libentry.so has no .init_array")
endif()
set(_iaaddr "${CMAKE_MATCH_1}")
set(_iasize_hex "${CMAKE_MATCH_2}")
math(EXPR _iasize "0x${_iasize_hex}")
math(EXPR _ia_dec "0x${_iaaddr}")
execute_process(COMMAND "${NM}" "${_so}" OUTPUT_VARIABLE _nm RESULT_VARIABLE _rc)
if(NOT _nm MATCHES "([0-9a-f]+) [tT] [A-Za-z0-9_]*Gui_Platform_Ohos_OhosHost_Boot")
  message(FATAL_ERROR "emit_hap: libentry.so lacks OhosHost.Boot symbol")
endif()
string(REGEX REPLACE "^0+" "" _boot_target "${CMAKE_MATCH_1}")
set(_found_boot FALSE)
set(_off 0)
while(_off LESS _iasize)
  math(EXPR _slot_dec "${_ia_dec} + ${_off}")
  math(EXPR _slot_hex "${_slot_dec}" OUTPUT_FORMAT HEXADECIMAL)
  string(REGEX REPLACE "^0x" "" _slot_short "${_slot_hex}")
  if(_elf MATCHES "\n0*${_slot_short} +[0-9a-f]+ +R_AARCH64_RELATIVE +0*${_boot_target}([^0-9a-f]|$)")
    set(_found_boot TRUE)
    break()
  endif()
  math(EXPR _off "${_off} + 8")
endwhile()
if(NOT _found_boot)
  message(FATAL_ERROR "emit_hap: no .init_array RELATIVE relocation points to OhosHost.Boot (0x${_boot_target})")
endif()
file(STRINGS "${_so}" _napi REGEX "napi_module_register")
if(NOT _napi)
  message(FATAL_ERROR "emit_hap: libentry.so never names napi_module_register")
endif()

# No shell at all: still a HAP (no ets/), two K0003 warnings.
set(ENV{ZAN_HAP_SHELL} "${_dir}/no-shell")
set(_hap2 "${_dir}/console.hap")
execute_process(
  COMMAND "${ZANC2}" "${SRC_DIR}/hap_console.zan" --auto-stdlib --target ohos-arm64 -o "${_hap2}"
  RESULT_VARIABLE _rc OUTPUT_VARIABLE _out ERROR_VARIABLE _err WORKING_DIRECTORY "${_dir}")
if(NOT _rc EQUAL 0 OR NOT EXISTS "${_hap2}")
  message(FATAL_ERROR "emit_hap: console build (-o x.hap) failed (${_rc})\n${_out}\n${_err}")
endif()
string(REGEX REPLACE "[\r\n ]+" " " _diag2 "${_out}${_err}")
if(NOT _diag2 MATCHES "\\[K0003\\] HAP has no ArkTS entry ability bytecode" OR NOT _diag2 MATCHES "\\[K0003\\] HAP '[^']*' is unsigned")
  message(FATAL_ERROR "emit_hap: console build lacks the K0003 warnings\n${_out}\n${_err}")
endif()
execute_process(COMMAND "${CMAKE_COMMAND}" -E tar tf "${_hap2}" OUTPUT_VARIABLE _list2)
if(_list2 MATCHES "ets/" OR NOT _list2 MATCHES "libs/arm64-v8a/libentry\\.so" OR NOT _list2 MATCHES "module\\.json")
  message(FATAL_ERROR "emit_hap: console HAP entries\n${_list2}")
endif()
# Wrong target is rejected up front.
execute_process(
  COMMAND "${ZANC2}" "${SRC_DIR}/hap_console.zan" --auto-stdlib --target android-arm64 --emit-hap "${_dir}/bad.hap"
  RESULT_VARIABLE _rc OUTPUT_VARIABLE _out ERROR_VARIABLE _err)
if(_rc EQUAL 0 OR NOT "${_out}${_err}" MATCHES "--emit-hap requires --target ohos-arm64")
  message(FATAL_ERROR "emit_hap: --emit-hap with a non-OHOS target must fail\n${_out}\n${_err}")
endif()
file(REMOVE_RECURSE "${_dir}")
message(STATUS "emit_hap: HAP layout, module.json/pack.info/resources.index, libentry.so NAPI self-registration OK")
