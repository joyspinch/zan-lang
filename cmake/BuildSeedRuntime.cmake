# Build a verified host RuntimeBundle directory via `${ZANC_SEED} -c` when
# bootstrapping from a pre-rename ZAN_BOOTSTRAP_SEED binary whose internal
# RuntimeBuilder still expects the retired `rt_timer_abi.zan` path.
if(NOT ZANC_SEED OR NOT SOURCE_DIR OR NOT OUT_DIR OR NOT AR_TOOL)
  message(FATAL_ERROR "BuildSeedRuntime.cmake requires ZANC_SEED, SOURCE_DIR, OUT_DIR, and AR_TOOL")
endif()

file(MAKE_DIRECTORY "${OUT_DIR}")
set(_probe_src "${OUT_DIR}/_triple_probe.zan")
set(_probe_ll "${OUT_DIR}/_triple_probe.ll")
file(WRITE "${_probe_src}" "class Probe {}
")
execute_process(
  COMMAND "${ZANC_SEED}" "${_probe_src}" --no-stdlib --no-packages --emit ll -o "${_probe_ll}"
  RESULT_VARIABLE _rc)
if(NOT _rc EQUAL 0 OR NOT EXISTS "${_probe_ll}")
  message(FATAL_ERROR "Seed compiler failed to probe host LLVM triple (${_rc})")
endif()
file(STRINGS "${_probe_ll}" _triple_line REGEX [=[target triple = "]=] LIMIT_COUNT 1)
file(REMOVE "${_probe_src}" "${_probe_ll}")
string(REGEX REPLACE [=[.*target triple = "([^"]+)".*]=] [=[\1]=] _triple "${_triple_line}")
if(NOT _triple)
  message(FATAL_ERROR "Could not extract target triple from seed LLVM output")
endif()

if(_triple MATCHES "^arm64-apple-macosx")
  set(_cpu "apple-m1")
elseif(_triple MATCHES "^arm64-apple-ios")
  set(_cpu "apple-a12")
elseif(_triple MATCHES "^x86_64")
  set(_cpu "x86-64")
else()
  set(_cpu "generic")
endif()

if(_triple MATCHES "windows")
  set(_ext ".obj")
else()
  set(_ext ".o")
endif()

function(_seed_compile out_obj opt_flag no_checks)
  set(_cmd "${ZANC_SEED}" -c "${opt_flag}" --no-stdlib --no-packages)
  if(no_checks)
    list(APPEND _cmd --no-runtime-checks)
  endif()
  list(APPEND _cmd ${ARGN} -o "${out_obj}")
  execute_process(COMMAND ${_cmd} RESULT_VARIABLE _c_rc)
  if(NOT _c_rc EQUAL 0 OR NOT EXISTS "${out_obj}")
    message(FATAL_ERROR "Seed runtime compile failed for ${out_obj} (${_c_rc})")
  endif()
endfunction()

function(_seed_archive out_a)
  file(REMOVE "${out_a}")
  execute_process(COMMAND "${AR_TOOL}" rcsD "${out_a}" ${ARGN} RESULT_VARIABLE _a_rc)
  if(NOT _a_rc EQUAL 0 OR NOT EXISTS "${out_a}")
    message(FATAL_ERROR "Seed runtime archive failed for ${out_a} (${_a_rc})")
  endif()
endfunction()

file(GLOB _core_srcs "${SOURCE_DIR}/src/runtime/Core/*.zan")
list(SORT _core_srcs)
_seed_compile("${OUT_DIR}/zanc2_zanrt_core${_ext}" -O2 FALSE ${_core_srcs})

_seed_compile("${OUT_DIR}/zanrt_file${_ext}" -Os TRUE
  "${SOURCE_DIR}/src/runtime/file/ZanFileRuntime.Plat.zan"
  "${SOURCE_DIR}/src/runtime/file/ZanFileRuntime.zan")
_seed_compile("${OUT_DIR}/zanrt_decimal${_ext}" -Os TRUE
  "${SOURCE_DIR}/src/runtime/ZanDecimalRuntime.zan")
_seed_compile("${OUT_DIR}/zan_embed_api${_ext}" -O2 TRUE
  "${SOURCE_DIR}/src/runtime/ZanEmbedRuntime.zan")
_seed_compile("${OUT_DIR}/zan_inflate${_ext}" -O2 TRUE
  "${SOURCE_DIR}/src/runtime/ZanInflate.zan")
_seed_compile("${OUT_DIR}/zanrt_co${_ext}" -O2 TRUE
  "${SOURCE_DIR}/src/runtime/CoRuntime.zan")

set(_t_abi
  "${SOURCE_DIR}/src/runtime/timer/RtAbi.zan"
  "${SOURCE_DIR}/src/runtime/timer/RtPlat.Extern.zan")
set(_t_br "${SOURCE_DIR}/src/runtime/timer/RtPlat.Bridge.zan")
set(_d_br "${SOURCE_DIR}/src/runtime/diag/RtTimerDiag.Bridge.zan")
_seed_compile("${OUT_DIR}/_seed_timer_base${_ext}" -Os TRUE
  ${_t_abi}
  "${SOURCE_DIR}/src/runtime/timer/RtPlat.zan"
  "${SOURCE_DIR}/src/runtime/timer/RtTimerDefer.zan"
  "${SOURCE_DIR}/src/runtime/timer/RtTimerMisc.zan")
_seed_compile("${OUT_DIR}/_seed_timer_diag${_ext}" -Os TRUE
  ${_t_abi} "${_t_br}" "${SOURCE_DIR}/src/runtime/diag/RtTimerDiag.zan")
_seed_compile("${OUT_DIR}/_seed_timer_sched${_ext}" -Os TRUE
  ${_t_abi} "${_t_br}" "${_d_br}"
  "${SOURCE_DIR}/src/runtime/sched/RtTimerCore.zan"
  "${SOURCE_DIR}/src/runtime/sched/RtTimerCo.zan"
  "${SOURCE_DIR}/src/runtime/sched/RtTimerTask.zan")
_seed_compile("${OUT_DIR}/_seed_timer_gc${_ext}" -Os TRUE
  ${_t_abi} "${_t_br}" "${_d_br}"
  "${SOURCE_DIR}/src/runtime/diag/RtTimerGc.zan"
  "${SOURCE_DIR}/src/runtime/diag/RtTimerGc.Collect.zan"
  "${SOURCE_DIR}/src/runtime/diag/RtTimerLeak.zan")
_seed_compile("${OUT_DIR}/_seed_timer_dbl${_ext}" -Os TRUE
  "${SOURCE_DIR}/src/runtime/timer/RtTimerDbl.zan")
_seed_archive("${OUT_DIR}/libzantimer.a"
  "${OUT_DIR}/_seed_timer_gc${_ext}"
  "${OUT_DIR}/_seed_timer_sched${_ext}"
  "${OUT_DIR}/_seed_timer_diag${_ext}"
  "${OUT_DIR}/_seed_timer_base${_ext}"
  "${OUT_DIR}/_seed_timer_dbl${_ext}")
file(REMOVE
  "${OUT_DIR}/_seed_timer_gc${_ext}"
  "${OUT_DIR}/_seed_timer_sched${_ext}"
  "${OUT_DIR}/_seed_timer_diag${_ext}"
  "${OUT_DIR}/_seed_timer_base${_ext}"
  "${OUT_DIR}/_seed_timer_dbl${_ext}")

_seed_compile("${OUT_DIR}/_seed_crash${_ext}" -Os TRUE
  "${SOURCE_DIR}/src/runtime/crash/CrashRt.WinIo.zan"
  "${SOURCE_DIR}/src/runtime/crash/CrashRt.WinGuard.zan"
  "${SOURCE_DIR}/src/runtime/crash/CrashRt.Posix.zan")
_seed_archive("${OUT_DIR}/libzancrash.a" "${OUT_DIR}/_seed_crash${_ext}")
file(REMOVE "${OUT_DIR}/_seed_crash${_ext}")

file(GLOB _accel_srcs "${SOURCE_DIR}/src/accel/*.zan")
list(SORT _accel_srcs)
set(_crypto_objs)
foreach(_acc IN LISTS _accel_srcs)
  get_filename_component(_stem "${_acc}" NAME_WE)
  set(_cobj "${OUT_DIR}/_seed_crypto_${_stem}${_ext}")
  _seed_compile("${_cobj}" -O2 TRUE "${_acc}")
  list(APPEND _crypto_objs "${_cobj}")
endforeach()
_seed_archive("${OUT_DIR}/libzancrypto.a" ${_crypto_objs})
file(REMOVE ${_crypto_objs})

set(_io_srcs
  "${SOURCE_DIR}/src/runtime/io/IoConst.zan"
  "${SOURCE_DIR}/src/runtime/io/IoPlat.zan"
  "${SOURCE_DIR}/src/runtime/io/IoAddr.zan"
  "${SOURCE_DIR}/src/runtime/io/IoGate.zan"
  "${SOURCE_DIR}/src/runtime/io/IoDns.zan"
  "${SOURCE_DIR}/src/runtime/io/IoReactor.zan"
  "${SOURCE_DIR}/src/runtime/io/IoReactor.Posix.zan"
  "${SOURCE_DIR}/src/runtime/io/IoSched.zan"
  "${SOURCE_DIR}/src/runtime/io/IoSched.Worker.zan")
_seed_compile("${OUT_DIR}/zanrt_io${_ext}" -O2 TRUE ${_io_srcs})
_seed_compile("${OUT_DIR}/zanrt_io_mt${_ext}" -O2 TRUE -D ZAN_CO_DRIVER ${_io_srcs})

_seed_compile("${OUT_DIR}/zanrt_sync${_ext}" -Os TRUE
  "${SOURCE_DIR}/src/runtime/sync/SyncAbi.zan"
  "${SOURCE_DIR}/src/runtime/sync/SyncPlat.zan"
  "${SOURCE_DIR}/src/runtime/sync/RtSyncTime.zan"
  "${SOURCE_DIR}/src/runtime/sync/RtSyncShm.zan"
  "${SOURCE_DIR}/src/runtime/sync/RtSyncThread.zan"
  "${SOURCE_DIR}/src/runtime/sync/RtSyncTable.zan"
  "${SOURCE_DIR}/src/runtime/sync/RtSyncTable.Life.zan"
  "${SOURCE_DIR}/src/runtime/sync/RtSyncTableOps.zan"
  "${SOURCE_DIR}/src/runtime/sync/RtSyncNet.zan"
  "${SOURCE_DIR}/src/runtime/sync/RtSyncProc.Sandbox.zan"
  "${SOURCE_DIR}/src/runtime/sync/RtSyncProc.zan")

_seed_compile("${OUT_DIR}/zanrt_mem${_ext}" -O2 TRUE
  "${SOURCE_DIR}/src/runtime/mem/ZanMemRuntime.Slab.zan"
  "${SOURCE_DIR}/src/runtime/mem/ZanMemRuntime.zan")

set(_manifest "# zan-runtime-v1 ${_triple} cpu=${_cpu} features=
")
foreach(_unit IN ITEMS
    "zanc2_zanrt_core${_ext}"
    "zanrt_file${_ext}"
    "zanrt_decimal${_ext}"
    "zan_embed_api${_ext}"
    "zan_inflate${_ext}"
    "zanrt_co${_ext}"
    "libzantimer.a"
    "libzancrash.a"
    "libzancrypto.a"
    "zanrt_io${_ext}"
    "zanrt_io_mt${_ext}"
    "zanrt_sync${_ext}"
    "zanrt_mem${_ext}")
  file(SHA256 "${OUT_DIR}/${_unit}" _sha)
  string(TOLOWER "${_sha}" _sha)
  string(APPEND _manifest "${_sha}  ${_unit}
")
endforeach()
# Use NEWLINE_STYLE LF so Windows CMake does not emit CRLF (RuntimeBundle.Verify compares exact LF bytes).
file(CONFIGURE OUTPUT "${OUT_DIR}/zan-runtime.sha256" CONTENT "${_manifest}" @ONLY NEWLINE_STYLE LF)
