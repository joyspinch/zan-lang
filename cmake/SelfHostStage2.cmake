# ---- Pure-Zan Stage-2 Compiler (zanc2) & Self-Host Verification ----
# Source list single source of truth: scripts/compiler_sources.txt (the SDK
# staging and the byte-level fixed-point gate read the SAME file).  This used
# to be a glob + list(SORT), while the gate read the file -- and the two
# orders disagree from the first "X.zan" / "X.Y.zan" name pair on (the
# suffix-stripped sort puts "X" first, the suffixed sort puts "X.Y" first).
# A different source order shifts symbol IDs and literal indices, so the
# comparison would have compared different inputs instead of the compiler.
set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS
  "${CMAKE_SOURCE_DIR}/scripts/compiler_sources.txt")
file(STRINGS "${CMAKE_SOURCE_DIR}/scripts/compiler_sources.txt" _zanc2_src_lines)
set(_zanc2_srcs)
foreach(_zanc2_line IN LISTS _zanc2_src_lines)
  string(STRIP "${_zanc2_line}" _zanc2_line)
  if(_zanc2_line STREQUAL "" OR _zanc2_line MATCHES "^#")
    continue()
  endif()
  list(APPEND _zanc2_srcs "${CMAKE_SOURCE_DIR}/src/${_zanc2_line}.zan")
endforeach()
list(LENGTH _zanc2_srcs _zanc2_src_count)
if(_zanc2_src_count EQUAL 0)
  message(FATAL_ERROR "scripts/compiler_sources.txt yielded no sources")
endif()

set(_zanc2_exe "${CMAKE_BINARY_DIR}/zanc2${CMAKE_EXECUTABLE_SUFFIX}")
# Where executables have no suffix (macOS/Linux) the output file is literally
# build/zanc2, and Ninja rejects a custom target of the same name ("multiple
# rules generate zanc2"), which breaks the whole build tree.  Keep the
# historical target names on Windows and use *_bin elsewhere.
if(CMAKE_EXECUTABLE_SUFFIX STREQUAL "")
  set(_zanc2_tgt zanc2_bin)
  set(_zanc2_s2_tgt zanc2_stage2_bin)
else()
  set(_zanc2_tgt zanc2)
  set(_zanc2_s2_tgt zanc2_stage2)
endif()
file(GLOB _zanc2_rt_core_srcs CONFIGURE_DEPENDS
  "${CMAKE_SOURCE_DIR}/src/runtime/Core/*.zan"
)
list(SORT _zanc2_rt_core_srcs)

if(ZAN_BOOTSTRAP_SEED)
  if(NOT EXISTS "${ZAN_BOOTSTRAP_SEED}" OR IS_DIRECTORY "${ZAN_BOOTSTRAP_SEED}")
    message(FATAL_ERROR "ZAN_BOOTSTRAP_SEED must name an existing host compiler: ${ZAN_BOOTSTRAP_SEED}")
  endif()
  file(REAL_PATH "${ZAN_BOOTSTRAP_SEED}" _zanc2_seed)
  foreach(_name IN ITEMS zanc zanc2 zanc2_stage2)
    file(REAL_PATH "${CMAKE_BINARY_DIR}/${_name}${CMAKE_EXECUTABLE_SUFFIX}" _output)
    if(_zanc2_seed STREQUAL _output)
      message(FATAL_ERROR "Use a bootstrap seed outside the current build's compiler outputs")
    endif()
  endforeach()
  file(STRINGS "${_zanc2_seed}" _legacy_seed_rt REGEX "rt_timer_abi\.zan" LIMIT_COUNT 1)
  if(_legacy_seed_rt)
    set(_seed_rt_dir "${CMAKE_BINARY_DIR}/zanc2_seed_rt")
    set(_seed_rt_manifest "${_seed_rt_dir}/zan-runtime.sha256")
    file(GLOB_RECURSE _seed_all_rt_srcs CONFIGURE_DEPENDS
      "${CMAKE_SOURCE_DIR}/src/runtime/*.zan"
      "${CMAKE_SOURCE_DIR}/src/accel/*.zan")
    find_program(_seed_llvm_ar NAMES llvm-ar HINTS "${LLVM_TOOLS_BINARY_DIR}")
    if(NOT _seed_llvm_ar)
      set(_seed_llvm_ar "${CMAKE_AR}")
    endif()
    add_custom_command(OUTPUT "${_seed_rt_manifest}"
      COMMAND ${CMAKE_COMMAND}
              "-DZANC_SEED=${_zanc2_seed}"
              "-DSOURCE_DIR=${CMAKE_SOURCE_DIR}"
              "-DOUT_DIR=${_seed_rt_dir}"
              "-DAR_TOOL=${_seed_llvm_ar}"
              -P "${CMAKE_SOURCE_DIR}/cmake/BuildSeedRuntime.cmake"
      DEPENDS "${_zanc2_seed}" "${CMAKE_SOURCE_DIR}/cmake/BuildSeedRuntime.cmake" ${_seed_all_rt_srcs}
      COMMENT "Building verified Stage-0 seed runtime bundle (zanc2_seed_rt)"
      VERBATIM)
    set(_bootstrap_compiler "${_zanc2_seed}")
    set(_bootstrap_flags --runtime-dir "${_seed_rt_dir}")
    set(_bootstrap_deps "${_zanc2_seed}" "${_seed_rt_manifest}")
  else()
    set(_seed_core "${CMAKE_BINARY_DIR}/zanc2_seed_core${CMAKE_C_OUTPUT_EXTENSION}")
    add_custom_command(OUTPUT "${_seed_core}"
      COMMAND "${_zanc2_seed}" ${_zanc2_rt_core_srcs} -c -O2 -o "${_seed_core}"
      DEPENDS "${_zanc2_seed}" ${_zanc2_rt_core_srcs}
      VERBATIM)
    set(_bootstrap_compiler "${_zanc2_seed}")
    set(_bootstrap_flags --runtime-obj "${_seed_core}")
    set(_bootstrap_deps "${_zanc2_seed}" "${_seed_core}")
  endif()
endif()
set(_zanc2_stdlib --auto-stdlib --stdlib-path "${CMAKE_SOURCE_DIR}/stdlib" --no-packages)
set(ZAN_BOOTSTRAP_STDLIB_PATH "" CACHE PATH
  "Optional alternate stdlib directory used ONLY for Stage-1 zanc2 bootstrap when refreshing an older seed")
if(ZAN_BOOTSTRAP_STDLIB_PATH)
  set(_zanc2_stage1_stdlib --auto-stdlib --stdlib-path "${ZAN_BOOTSTRAP_STDLIB_PATH}" --no-packages)
else()
  set(_zanc2_stage1_stdlib ${_zanc2_stdlib})
endif()
# Never link over an executable an application build might be running.
# The shared build lock serializes writers. Readers need no build lease.
set(_zanc_promoted_exe "${CMAKE_BINARY_DIR}/zanc${CMAKE_EXECUTABLE_SUFFIX}")
set(_stage1_link "${CMAKE_BINARY_DIR}/zanc2.next${CMAKE_EXECUTABLE_SUFFIX}")
set(_stage2_link "${CMAKE_BINARY_DIR}/zanc2_stage2.next${CMAKE_EXECUTABLE_SUFFIX}")
set(_promote_compiler ${_promote_file} "${_zanc2_stage2_exe}" "${_zanc_promoted_exe}")
add_custom_command(OUTPUT "${_zanc2_exe}"
  COMMAND "${_bootstrap_compiler}" ${_zanc2_srcs} ${_zanc2_stage1_stdlib} --strict-null ${_bootstrap_flags} -O2 --codegen-units=0 -o "${_stage1_link}"
  COMMAND ${_install_compiler} "${_stage1_link}" "${_zanc2_exe}"
  DEPENDS zanc_host_toolchain ${_publisher_dep} ${_bootstrap_deps} ${_zanc2_srcs} ${_stdlib_srcs}
  COMMENT "Building pure-Zan compiler (zanc2)"
  VERBATIM)
add_custom_target(${_zanc2_tgt} ALL DEPENDS "${_zanc2_exe}")
set(_zanc2_rt_core_obj "${CMAKE_BINARY_DIR}/zanc2_zanrt_core${CMAKE_C_OUTPUT_EXTENSION}")
set(_core_candidate "${CMAKE_BINARY_DIR}/zanc2_zanrt_core.next${CMAKE_C_OUTPUT_EXTENSION}")
# Concurrent links must see a complete Core object while the compiler rebuilds.
add_custom_command(OUTPUT "${_zanc2_rt_core_obj}"
  COMMAND "${_zanc2_exe}"
          ${_zanc2_rt_core_srcs}
          -c -O2 -o "${_core_candidate}"
  COMMAND ${_install_compiler} "${_core_candidate}" "${_zanc2_rt_core_obj}"
  DEPENDS ${_zanc2_tgt} "${_zanc2_exe}" ${_publisher_dep} ${_zanc2_rt_core_srcs}
  COMMENT "Building pure-Zan Core micro-runtime (zanc2_zanrt_core) via zanc2"
  VERBATIM)

if(WIN32)
  set(_selfhost_icon "${CMAKE_SOURCE_DIR}/assets/zan.ico")
  set(_selfhost_icon_args --icon "${_selfhost_icon}")
endif()
add_custom_command(OUTPUT "${_zanc2_stage2_exe}"
  COMMAND "${_zanc2_exe}"
          ${_zanc2_srcs}
          ${_zanc2_stdlib} --strict-null --runtime-obj "${_zanc2_rt_core_obj}" ${_selfhost_icon_args}
          -O2 --codegen-units=0 -o "${_stage2_link}"
  COMMAND ${_install_compiler} "${_stage2_link}" "${_zanc2_stage2_exe}"
  DEPENDS zanc_host_toolchain ${_publisher_dep} ${_zanc2_tgt} "${_zanc2_exe}" "${_zanc2_rt_core_obj}" ${_zanc2_srcs} ${_stdlib_srcs} ${_selfhost_icon}
  COMMENT "Self-hosting zanc2 -> zanc2_stage2"
  VERBATIM)

set(_zanc2_stage2_check "${CMAKE_BINARY_DIR}/zanc2_stage2.checked")
# The promoted file is deliberately not a declared OUTPUT: with an empty
# executable suffix (macOS/Linux) "build/zanc" would collide with the phony
# custom target "zanc" ("ninja: multiple rules generate zanc").  The stamp
# rule copies whenever Stage2 changes; the zanc target re-copies (no-op when
# identical) so a deleted build/zanc is restored on the next build.
add_custom_command(OUTPUT "${_zanc2_stage2_check}"
  COMMAND "${_zanc2_stage2_exe}" --check-only ${_zanc2_stdlib} --strict-null ${_zanc2_srcs}
  COMMAND ${_promote_compiler}
  COMMAND ${CMAKE_COMMAND} -E touch "${_zanc2_stage2_check}"
  DEPENDS "${_zanc2_stage2_exe}" ${_zanc2_srcs} ${_stdlib_srcs}
  COMMENT "Checking compiler sources and promoting pure-Zan Stage2 as zanc"
  VERBATIM)
add_custom_target(${_zanc2_s2_tgt} ALL DEPENDS "${_zanc2_stage2_check}")
add_custom_target(zanc ALL
  COMMAND ${_promote_compiler}
  DEPENDS ${_zanc2_s2_tgt} zanc_host_toolchain
  VERBATIM)

# Optional prebuilt kits use the same pure-Zan units as ordinary application links.
# Always refresh the whole kit on request, including removed or corrupted members.
set_property(GLOBAL APPEND PROPERTY JOB_POOLS zan_runtime_pool=3)
add_custom_target(pure_zan_runtime)
foreach(rid win-x64 win-arm64 linux-x64 linux-arm64 linux-x64-musl linux-arm64-musl
            macos-x64 macos-arm64 ios-arm64 android-x64 android-arm64 ohos-x64 ohos-arm64 wasm32)
  add_custom_target(pure_zan_runtime_${rid}
    COMMAND ${CMAKE_COMMAND} -E env "ZAN_RUNTIME_SRC=${CMAKE_SOURCE_DIR}/src/runtime"
            "ZAN_ACCEL_SRC=${CMAKE_SOURCE_DIR}/src/accel"
            "${_zanc2_stage2_exe}" --target ${rid} --precompile-runtime "${CMAKE_BINARY_DIR}/pure-zan-rt/${rid}"
    DEPENDS zanc
    JOB_POOL zan_runtime_pool VERBATIM)
  add_dependencies(pure_zan_runtime pure_zan_runtime_${rid})
endforeach()

# ---- Self-host gates: stdout differential + byte-level fixed point ----
# The full tier includes both gates. Release CI also runs them explicitly
# on other tiers. The fixed point uses one identical runtime input throughout.
if(ZAN_CTEST_STAGE2_RUNTIME AND NOT ZAN_PYTHON_EXE)
  message(FATAL_ERROR "Python is required for the Stage2 verification gates")
endif()
if(ZAN_PYTHON_EXE)
  # NOTE: zanc / zanc2 / zanc2_stage2 are custom targets, not executable targets.
  if(CMAKE_GENERATOR STREQUAL "Ninja")
    add_test(NAME compiler_bootstrap_dependencies
      COMMAND ${ZAN_PYTHON_EXE} -I -B "${CMAKE_SOURCE_DIR}/tests/test_bootstrap_dependencies.py"
              "${CMAKE_MAKE_PROGRAM}" "zanc2${CMAKE_EXECUTABLE_SUFFIX}" "zanc2_stage2${CMAKE_EXECUTABLE_SUFFIX}"
              ${_bundled_llvm_tools})
    set_tests_properties(compiler_bootstrap_dependencies PROPERTIES TIMEOUT 60 LABELS "standard;full;stage2")
  endif()

  # Byte-level fixed point: gen2 (zanc2_stage2) must reproduce itself
  # byte-for-byte once the build stamps (PE timestamp) are normalized away.
  add_test(NAME selfhost_fixed_point
    COMMAND ${ZAN_PYTHON_EXE} -I -B ${CMAKE_SOURCE_DIR}/scripts/zanc2_fixedpoint.py
            --gen2 "${_zanc2_stage2_exe}"
            --gen1 "${_zanc2_exe}"
            --runtime-obj "${_zanc2_rt_core_obj}"
            --sources ${CMAKE_SOURCE_DIR}/scripts/compiler_sources.txt
            --work ${CMAKE_BINARY_DIR}/test-out/zanc2_fixedpoint
            --json ${CMAKE_BINARY_DIR}/test-out/zanc2_fixedpoint/report.json)
  set_tests_properties(selfhost_fixed_point PROPERTIES TIMEOUT 1800 LABELS "full;stage2")
endif()

add_test(NAME case_accel_return_contract
  COMMAND ${CMAKE_COMMAND}
    "-DZANC2=${_zanc2_stage2_exe}"
    "-DOUT_EXE=${CMAKE_BINARY_DIR}/cases/case_accel_return_contract${CMAKE_EXECUTABLE_SUFFIX}"
    -P "${CMAKE_SOURCE_DIR}/tests/run_accel_return_contract.cmake")
set_tests_properties(case_accel_return_contract PROPERTIES TIMEOUT 120 LABELS "smoke;standard;full;stage2")

# ---- Pure-Zan Self-Hosted Runtime Bundle (built by zanc2_stage2 into build/stage2_rt_test/) ----
# Isolated from Stage-0 zanc's runtime objects so Stage-0 -> zanc2 -> zanc2_stage2 -> zanc2_runtime
# stays strictly acyclic and RuntimeLocator automatically prefers build/stage2_rt_test/ for zanc2 builds.
if(ZAN_CTEST_STAGE2_RUNTIME AND ZAN_PURE_ZAN_CTEST_LINK)
  set(_zanc2_rt_dir "${_stage2_rt_test_dir}")
  set(_zanc2_rt_ext "${CMAKE_C_OUTPUT_EXTENSION}")

  set(_zanc2_rt_s2_core "${_zanc2_rt_dir}/zanc2_zanrt_core${_zanc2_rt_ext}")
  set(_zanc2_rt_io "${_zanc2_rt_dir}/zanrt_io${_zanc2_rt_ext}")
  set(_zanc2_rt_io_mt "${_zanc2_rt_dir}/zanrt_io_mt${_zanc2_rt_ext}")
  set(_zanc2_rt_timer_base "${_zanc2_rt_dir}/zanrt_timer_base${_zanc2_rt_ext}")
  set(_zanc2_rt_timer_diag "${_zanc2_rt_dir}/zanrt_timer_diag${_zanc2_rt_ext}")
  set(_zanc2_rt_timer_sched "${_zanc2_rt_dir}/zanrt_timer_sched${_zanc2_rt_ext}")
  set(_zanc2_rt_timer_gc "${_zanc2_rt_dir}/zanrt_timer_gc${_zanc2_rt_ext}")
  set(_zanc2_rt_timer_dbl "${_zanc2_rt_dir}/zanrt_timer_dbl${_zanc2_rt_ext}")
  set(_zanc2_rt_timer_a "${_zanc2_rt_dir}/libzantimer.a")
  set(_zanc2_rt_crash "${_zanc2_rt_dir}/zanrt_crash${_zanc2_rt_ext}")
  set(_zanc2_rt_crash_a "${_zanc2_rt_dir}/libzancrash.a")
  set(_zanc2_rt_mem "${_zanc2_rt_dir}/zanrt_mem${_zanc2_rt_ext}")
  set(_zanc2_rt_sync "${_zanc2_rt_dir}/zanrt_sync${_zanc2_rt_ext}")
  set(_zanc2_rt_file "${_zanc2_rt_dir}/zanrt_file${_zanc2_rt_ext}")
  set(_zanc2_rt_decimal "${_zanc2_rt_dir}/zanrt_decimal${_zanc2_rt_ext}")
  set(_zanc2_rt_embed "${_zanc2_rt_dir}/zan_embed_api${_zanc2_rt_ext}")
  set(_zanc2_rt_inflate "${_zanc2_rt_dir}/zan_inflate${_zanc2_rt_ext}")
  set(_zanc2_rt_co "${_zanc2_rt_dir}/zanrt_co${_zanc2_rt_ext}")

  add_custom_command(OUTPUT "${_zanc2_rt_s2_core}"
    COMMAND ${CMAKE_COMMAND} -E make_directory "${_zanc2_rt_dir}"
    COMMAND "${_zanc2_stage2_exe}" ${_zanc2_rt_core_srcs} -c -O2 -o "${_zanc2_rt_s2_core}"
    DEPENDS ${_zanc2_s2_tgt} "${_zanc2_stage2_exe}" ${_zanc2_rt_core_srcs}
    COMMENT "Building Stage-2 pure-Zan Core runtime (stage2_rt_test/zanc2_zanrt_core)")

  add_custom_command(OUTPUT "${_zanc2_rt_io}"
    COMMAND ${CMAKE_COMMAND} -E make_directory "${_zanc2_rt_dir}"
    COMMAND "${_zanc2_stage2_exe}" -c -O2 --no-runtime-checks ${ZAN_RT_IO_ZAN_SRCS} -o "${_zanc2_rt_io}"
    DEPENDS ${_zanc2_s2_tgt} "${_zanc2_stage2_exe}" ${ZAN_RT_IO_ZAN_SRCS}
    COMMENT "Building Stage-2 pure-Zan IO reactor (stage2_rt_test/zanrt_io)")

  add_custom_command(OUTPUT "${_zanc2_rt_io_mt}"
    COMMAND ${CMAKE_COMMAND} -E make_directory "${_zanc2_rt_dir}"
    COMMAND "${_zanc2_stage2_exe}" -c -O2 --no-runtime-checks -DZAN_CO_DRIVER ${ZAN_RT_IO_ZAN_SRCS} -o "${_zanc2_rt_io_mt}"
    DEPENDS ${_zanc2_s2_tgt} "${_zanc2_stage2_exe}" ${ZAN_RT_IO_ZAN_SRCS}
    COMMENT "Building Stage-2 pure-Zan M:N scheduler/IO reactor (stage2_rt_test/zanrt_io_mt)")

  add_custom_command(
    OUTPUT "${_zanc2_rt_timer_base}" "${_zanc2_rt_timer_diag}" "${_zanc2_rt_timer_sched}"
           "${_zanc2_rt_timer_gc}" "${_zanc2_rt_timer_dbl}" "${_zanc2_rt_timer_a}"
    COMMAND ${CMAKE_COMMAND} -E make_directory "${_zanc2_rt_dir}"
    COMMAND "${_zanc2_stage2_exe}" -c -Os --no-runtime-checks ${ZAN_RT_TIMER_BASE_ZAN_SRCS} -o "${_zanc2_rt_timer_base}"
    COMMAND "${_zanc2_stage2_exe}" -c -Os --no-runtime-checks ${ZAN_RT_TIMER_DIAG_ZAN_SRCS} -o "${_zanc2_rt_timer_diag}"
    COMMAND "${_zanc2_stage2_exe}" -c -Os --no-runtime-checks ${ZAN_RT_TIMER_SCHED_ZAN_SRCS} -o "${_zanc2_rt_timer_sched}"
    COMMAND "${_zanc2_stage2_exe}" -c -Os --no-runtime-checks ${ZAN_RT_TIMER_GC_ZAN_SRCS} -o "${_zanc2_rt_timer_gc}"
    COMMAND "${_zanc2_stage2_exe}" -c -Os --no-runtime-checks ${ZAN_RT_TIMER_DBL_ZAN_SRC} -o "${_zanc2_rt_timer_dbl}"
    COMMAND ${CMAKE_COMMAND} -E rm -f "${_zanc2_rt_timer_a}"
    COMMAND ${CMAKE_AR} rc "${_zanc2_rt_timer_a}"
            "${_zanc2_rt_timer_gc}" "${_zanc2_rt_timer_sched}" "${_zanc2_rt_timer_diag}"
            "${_zanc2_rt_timer_base}" "${_zanc2_rt_timer_dbl}"
    COMMAND ${CMAKE_RANLIB} "${_zanc2_rt_timer_a}"
    DEPENDS ${_zanc2_s2_tgt} "${_zanc2_stage2_exe}"
            ${ZAN_RT_TIMER_BASE_ZAN_SRCS}
            ${ZAN_RT_TIMER_DIAG_ZAN_SRCS}
            ${ZAN_RT_TIMER_SCHED_ZAN_SRCS}
            ${ZAN_RT_TIMER_GC_ZAN_SRCS}
            ${ZAN_RT_TIMER_DBL_ZAN_SRC}
    COMMENT "Building Stage-2 pure-Zan 5-way timer archive (stage2_rt_test/libzantimer.a)")

  add_custom_command(OUTPUT "${_zanc2_rt_crash}" "${_zanc2_rt_crash_a}"
    COMMAND ${CMAKE_COMMAND} -E make_directory "${_zanc2_rt_dir}"
    COMMAND "${_zanc2_stage2_exe}" -c -Os --no-runtime-checks ${ZAN_RT_CRASH_ZAN_SRCS} -o "${_zanc2_rt_crash}"
    COMMAND ${CMAKE_COMMAND} -E rm -f "${_zanc2_rt_crash_a}"
    COMMAND ${CMAKE_AR} rc "${_zanc2_rt_crash_a}" "${_zanc2_rt_crash}"
    COMMAND ${CMAKE_RANLIB} "${_zanc2_rt_crash_a}"
    DEPENDS ${_zanc2_s2_tgt} "${_zanc2_stage2_exe}" ${ZAN_RT_CRASH_ZAN_SRCS}
    COMMENT "Building Stage-2 pure-Zan crash runtime archive (stage2_rt_test/libzancrash.a)")

  add_custom_command(OUTPUT "${_zanc2_rt_mem}"
    COMMAND ${CMAKE_COMMAND} -E make_directory "${_zanc2_rt_dir}"
    COMMAND "${_zanc2_stage2_exe}" -c -O2 --no-runtime-checks ${ZAN_RT_MEM_ZAN_SRCS} -o "${_zanc2_rt_mem}"
    DEPENDS ${_zanc2_s2_tgt} "${_zanc2_stage2_exe}" ${ZAN_RT_MEM_ZAN_SRCS}
    COMMENT "Building Stage-2 pure-Zan slab allocator (stage2_rt_test/zanrt_mem)")

  add_custom_command(OUTPUT "${_zanc2_rt_sync}"
    COMMAND ${CMAKE_COMMAND} -E make_directory "${_zanc2_rt_dir}"
    COMMAND "${_zanc2_stage2_exe}" -c -Os --no-runtime-checks ${ZAN_RT_SYNC_ZAN_SRCS} -o "${_zanc2_rt_sync}"
    DEPENDS ${_zanc2_s2_tgt} "${_zanc2_stage2_exe}" ${ZAN_RT_SYNC_ZAN_SRCS}
    COMMENT "Building Stage-2 pure-Zan sync/shm runtime (stage2_rt_test/zanrt_sync)")

  add_custom_command(OUTPUT "${_zanc2_rt_file}"
    COMMAND ${CMAKE_COMMAND} -E make_directory "${_zanc2_rt_dir}"
    COMMAND "${_zanc2_stage2_exe}" -c -Os --no-runtime-checks ${ZAN_RT_FILE_ZAN_SRCS} -o "${_zanc2_rt_file}"
    DEPENDS ${_zanc2_s2_tgt} "${_zanc2_stage2_exe}" ${ZAN_RT_FILE_ZAN_SRCS}
    COMMENT "Building Stage-2 pure-Zan file runtime (stage2_rt_test/zanrt_file)")

  add_custom_command(OUTPUT "${_zanc2_rt_decimal}"
    COMMAND ${CMAKE_COMMAND} -E make_directory "${_zanc2_rt_dir}"
    COMMAND "${_zanc2_stage2_exe}" -c -Os --no-runtime-checks "${CMAKE_SOURCE_DIR}/src/runtime/ZanDecimalRuntime.zan" -o "${_zanc2_rt_decimal}"
    DEPENDS ${_zanc2_s2_tgt} "${_zanc2_stage2_exe}" "${CMAKE_SOURCE_DIR}/src/runtime/ZanDecimalRuntime.zan"
    COMMENT "Building Stage-2 pure-Zan decimal runtime (stage2_rt_test/zanrt_decimal)")

  add_custom_command(OUTPUT "${_zanc2_rt_embed}"
    COMMAND ${CMAKE_COMMAND} -E make_directory "${_zanc2_rt_dir}"
    COMMAND "${_zanc2_stage2_exe}" -c -O2 --no-runtime-checks "${CMAKE_SOURCE_DIR}/src/runtime/ZanEmbedRuntime.zan" -o "${_zanc2_rt_embed}"
    DEPENDS ${_zanc2_s2_tgt} "${_zanc2_stage2_exe}" "${CMAKE_SOURCE_DIR}/src/runtime/ZanEmbedRuntime.zan"
    COMMENT "Building Stage-2 pure-Zan embed API runtime (stage2_rt_test/zan_embed_api)")

  add_custom_command(OUTPUT "${_zanc2_rt_inflate}"
    COMMAND ${CMAKE_COMMAND} -E make_directory "${_zanc2_rt_dir}"
    COMMAND "${_zanc2_stage2_exe}" -c -O2 --no-runtime-checks "${CMAKE_SOURCE_DIR}/src/runtime/ZanInflate.zan" -o "${_zanc2_rt_inflate}"
    DEPENDS ${_zanc2_s2_tgt} "${_zanc2_stage2_exe}" "${CMAKE_SOURCE_DIR}/src/runtime/ZanInflate.zan"
    COMMENT "Building Stage-2 pure-Zan inflate runtime (stage2_rt_test/zan_inflate)")

  add_custom_command(OUTPUT "${_zanc2_rt_co}"
    COMMAND ${CMAKE_COMMAND} -E make_directory "${_zanc2_rt_dir}"
    COMMAND "${_zanc2_stage2_exe}" -c -O2 --no-runtime-checks "${CMAKE_SOURCE_DIR}/src/runtime/CoRuntime.zan" -o "${_zanc2_rt_co}"
    DEPENDS ${_zanc2_s2_tgt} "${_zanc2_stage2_exe}" "${CMAKE_SOURCE_DIR}/src/runtime/CoRuntime.zan"
    COMMENT "Building Stage-2 pure-Zan stackless coroutine driver (stage2_rt_test/zanrt_co)")

  file(GLOB _zanc2_rt_crypto_srcs CONFIGURE_DEPENDS "${CMAKE_SOURCE_DIR}/src/accel/*.zan")
  list(SORT _zanc2_rt_crypto_srcs)
  set(_zanc2_rt_crypto_objs)
  foreach(_accel_src IN LISTS _zanc2_rt_crypto_srcs)
    get_filename_component(_accel_stem "${_accel_src}" NAME_WE)
    set(_accel_obj "${_zanc2_rt_dir}/zanc2_crypto_${_accel_stem}${_zanc2_rt_ext}")
    add_custom_command(OUTPUT "${_accel_obj}"
      COMMAND ${CMAKE_COMMAND} -E make_directory "${_zanc2_rt_dir}"
      COMMAND "${_zanc2_stage2_exe}" -c -O2 --no-runtime-checks "${_accel_src}" -o "${_accel_obj}"
      DEPENDS ${_zanc2_s2_tgt} "${_zanc2_stage2_exe}" "${_accel_src}"
      COMMENT "Building Stage-2 pure-Zan crypto/accel member (${_accel_stem})"
      VERBATIM)
    list(APPEND _zanc2_rt_crypto_objs "${_accel_obj}")
  endforeach()
  set(_zanc2_rt_crypto "${_zanc2_rt_dir}/libzancrypto.a")
  add_custom_command(OUTPUT "${_zanc2_rt_crypto}"
    COMMAND ${CMAKE_COMMAND} -E rm -f "${_zanc2_rt_crypto}"
    COMMAND ${CMAKE_AR} rc "${_zanc2_rt_crypto}" ${_zanc2_rt_crypto_objs}
    COMMAND ${CMAKE_RANLIB} "${_zanc2_rt_crypto}"
    DEPENDS ${_zanc2_rt_crypto_objs}
    COMMENT "Archiving Stage-2 pure-Zan crypto/accel runtime (stage2_rt_test/libzancrypto.a)"
    VERBATIM)
  add_custom_target(zan_stage2_rt_crypto DEPENDS "${_zanc2_rt_crypto}")

  # Opt-in legacy target ONLY for C/C++ runtime unit harnesses (ZAN_CTEST_STAGE2_RUNTIME).
  # Normal builds, --publish, and companion tools compile pure-Zan kernel sources directly
  # (--runtime-from-source) or cache individual kernel units lazily via RuntimeBuilder.
  add_custom_target(zan_stage2_rt_tests DEPENDS
    "${_zanc2_rt_s2_core}"
    "${_zanc2_rt_io}"
    "${_zanc2_rt_io_mt}"
    "${_zanc2_rt_timer_a}"
    "${_zanc2_rt_crash_a}"
    "${_zanc2_rt_mem}"
    "${_zanc2_rt_sync}"
    "${_zanc2_rt_file}"
    "${_zanc2_rt_decimal}"
    "${_zanc2_rt_embed}"
    "${_zanc2_rt_inflate}"
    "${_zanc2_rt_co}")
  if(TARGET zanc2_crypto)
    add_dependencies(zan_stage2_rt_tests zan_stage2_rt_crypto)
  endif()
  foreach(_tool_tgt IN ITEMS zan_lsp_tool zan_dap_tool zan_pm_tool
                              dap_debug_target dap_debug_burn_target
                              zanfmt_tool zandoc_tool zancheck_tool)
    if(TARGET ${_tool_tgt})
      add_dependencies(${_tool_tgt} ${_zanc2_s2_tgt})
    endif()
  endforeach()
endif()
