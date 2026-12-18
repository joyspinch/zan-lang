# ---- Conformance suite: compile each program, run it, diff stdout vs golden ----
if(WIN32)
  set(_exe_ext ".exe")
else()
  set(_exe_ext "")
endif()

file(GLOB _conf_srcs CONFIGURE_DEPENDS ${CMAKE_SOURCE_DIR}/tests/conformance/*.zan)

# Every test program is a pure function of its source, zanc, the stdlib/packages
# and any explicit Zan source arguments, so the suite reuses the binary it built
# last time unless one of those changed.
# This stamp carries library source mtimes into that comparison; the test scripts
# do the rest. Only the suite needs both sets. Compiler bootstrap below uses
# the stdlib list alone and disables package discovery in every generation.
set(_stdlib_stamp ${CMAKE_BINARY_DIR}/stdlib.stamp)
file(GLOB_RECURSE _stdlib_srcs CONFIGURE_DEPENDS "${CMAKE_SOURCE_DIR}/stdlib/*.zan")
file(GLOB_RECURSE _package_srcs CONFIGURE_DEPENDS "${CMAKE_SOURCE_DIR}/packages/*.zan")
add_custom_command(OUTPUT ${_stdlib_stamp}
  COMMAND ${CMAKE_COMMAND} -E touch ${_stdlib_stamp}
  DEPENDS ${_stdlib_srcs} ${_package_srcs}
  COMMENT "Stamping stdlib and package sources for the test suite")
add_custom_target(stdlib_stamp ALL DEPENDS ${_stdlib_stamp})

set(_mvc_tool ${CMAKE_BINARY_DIR}/zan-mvc${_exe_ext})
file(GLOB _mvc_tools CONFIGURE_DEPENDS ${CMAKE_SOURCE_DIR}/packages/Zan.Mvc/tools/*.zan)
add_custom_command(OUTPUT ${_mvc_tool}
  COMMAND "${_zanc2_tool_compiler}" ${_mvc_tools} --stdlib-path "${CMAKE_SOURCE_DIR}/stdlib"
    ${_zanc2_tool_rt_flags} --no-pkg-gen -O0 -o ${_mvc_tool}
  DEPENDS ${_zanc2_tool_rt_deps} ${_mvc_tools} ${_stdlib_stamp}
  WORKING_DIRECTORY ${CMAKE_SOURCE_DIR}
  VERBATIM)
add_custom_target(zan_mvc_tool ALL DEPENDS ${_mvc_tool})
if(_zanc2_tool_target_deps)
  add_dependencies(zan_mvc_tool ${_zanc2_tool_target_deps})
endif()

set(_gui_aot_tool ${CMAKE_BINARY_DIR}/zan-gui-aot${_exe_ext})
file(GLOB _gui_aot_tools CONFIGURE_DEPENDS ${CMAKE_SOURCE_DIR}/packages/Zan.Gui.Markup/tools/*.zan)
add_custom_command(OUTPUT ${_gui_aot_tool}
  COMMAND "${_zanc2_tool_compiler}" ${_gui_aot_tools} --auto-stdlib --package-project "${CMAKE_SOURCE_DIR}"
    ${_zanc2_tool_rt_flags} --no-pkg-gen -D ZAN_GUI_CPU_ONLY -D ZAN_GUI_LEAN -O2 -o ${_gui_aot_tool}
  DEPENDS ${_zanc2_tool_rt_deps} ${_gui_aot_tools} ${_stdlib_stamp}
  WORKING_DIRECTORY ${CMAKE_SOURCE_DIR}
  VERBATIM)
add_custom_target(zan_gui_aot_tool ALL DEPENDS ${_gui_aot_tool})
if(_zanc2_tool_target_deps)
  add_dependencies(zan_gui_aot_tool ${_zanc2_tool_target_deps})
endif()

# AI outbound targets are an exact allowlist, not an arbitrary URL setting.
# Keep this policy test independent of GUI availability and real providers.
add_test(NAME policy_server_mvc_ai_endpoint
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/server_mvc/ai_endpoint_allowlist.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/server_mvc/ai_endpoint_allowlist.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/policy_server_mvc_ai_endpoint${_exe_ext}
    -DSTDLIB_STAMP=${_stdlib_stamp}
    "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Mvc/src/Zan/Mvc/Ai/AiEndpointPolicy.zan"
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
set_tests_properties(policy_server_mvc_ai_endpoint PROPERTIES TIMEOUT 120)

# Exercise the complete release diagnostics, including shared ORM sources.
foreach(_server IN ITEMS iot collab)
  add_test(NAME server_${_server}_publish_check
    COMMAND "${_zanc2_tool_compiler}" "${CMAKE_SOURCE_DIR}/templates/server/server-${_server}/src"
      --auto-stdlib --publish --check-only -ferror-limit=0)
  set_tests_properties(server_${_server}_publish_check PROPERTIES
    FAIL_REGULAR_EXPRESSION "W2203"
    WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}" TIMEOUT 180 LABELS "full;standard;stage2")
endforeach()

# Read-only action intent must select and release exactly one replica lease,
# while a plain GET or [Tx] remains on the primary. Compile with the MVC package.
file(GLOB_RECURSE _mvc_readonly_sources CONFIGURE_DEPENDS
  ${CMAKE_SOURCE_DIR}/packages/Zan.Mvc/src/*.zan)
add_test(NAME server_mvc_readonly_action_lease
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/server_mvc/readonly_action_lease.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/server_mvc/readonly_action_lease.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/server_mvc_readonly_action_lease${_exe_ext}
    -DSTDLIB_STAMP=${_stdlib_stamp}
    "-DZANC_ARGS=${_mvc_readonly_sources};--auto-stdlib"
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
set_tests_properties(server_mvc_readonly_action_lease PROPERTIES TIMEOUT 180
  LABELS "full;standard;smoke")

foreach(_mvc_case security_bootstrap security_verify_code security_routes
                  security_http_policy verify_code_issuance permission_branches security_csp
                  admin_gate admin_ui_shell geo_sources data_grant startup_hooks route_verbs extensibility_hooks)
  set(_mvc_args "")
  if(_mvc_case MATCHES "^(admin_gate|admin_ui_shell|security_routes|extensibility_hooks)$")
    set(_mvc_args -DMVC_TOOL=${_mvc_tool} -DMVC_MODE=framework)
  elseif(_mvc_case MATCHES "^(permission_branches|route_verbs)$")
    set(_mvc_args -DMVC_TOOL=${_mvc_tool} -DMVC_MODE=app)
  endif()
  add_test(NAME server_mvc_${_mvc_case}
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/server_mvc/${_mvc_case}.zan
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/server_mvc/${_mvc_case}.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/server_mvc_${_mvc_case}${_exe_ext}
      ${_mvc_args}
      -DSTDLIB_STAMP=${_stdlib_stamp}
      "-DZANC_ARGS=${_mvc_readonly_sources};--auto-stdlib"
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set(_mvc_timeout 180)
  if(_mvc_args)
    # Route generation adds a metadata pass before the executable build.
    set(_mvc_timeout 360)
  endif()
  set_tests_properties(server_mvc_${_mvc_case} PROPERTIES TIMEOUT ${_mvc_timeout}
    LABELS "full;standard;smoke")
endforeach()

add_test(NAME server_mvc_generator_sources
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/server_mvc/generator_sources.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/server_mvc/generator_sources.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/server_mvc_generator_sources${_exe_ext}
    -DSTDLIB_STAMP=${_stdlib_stamp}
    "-DZANC_ARGS=${_mvc_readonly_sources};--auto-stdlib"
    -DRUN_ARGS=${CMAKE_BINARY_DIR}
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
set_tests_properties(server_mvc_generator_sources PROPERTIES TIMEOUT 180
  LABELS "full;standard;smoke")

add_test(NAME server_mvc_metrics_flush_retry
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/server_mvc/metrics_flush_retry.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/server_mvc/metrics_flush_retry.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/server_mvc_metrics_flush_retry${_exe_ext}
    -DSTDLIB_STAMP=${_stdlib_stamp}
    "-DZANC_ARGS=${_mvc_readonly_sources};--auto-stdlib"
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
set_tests_properties(server_mvc_metrics_flush_retry PROPERTIES TIMEOUT 180
  LABELS "full;standard;smoke")

# The web AI chat parses SSE lines in Zan.Web.Ai.Ai.Delta. Three defects
# lived there: a malformed frame threw (killing the whole stream), a
# mid-stream error frame was skipped (caller saw a half answer and no
# error), and the trailing half-line was dropped.
add_test(NAME server_mvc_ai_stream_parse
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/server_mvc/ai_stream_parse.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/server_mvc/ai_stream_parse.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/server_mvc_ai_stream_parse${_exe_ext}
    -DSTDLIB_STAMP=${_stdlib_stamp}
    "-DZANC_ARGS=${_mvc_readonly_sources};--auto-stdlib"
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
set_tests_properties(server_mvc_ai_stream_parse PROPERTIES TIMEOUT 180
  LABELS "full;standard;smoke")

add_test(NAME compiler_missing_namespace
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSTDLIB=${CMAKE_SOURCE_DIR}/stdlib
    -DWORK=${CMAKE_BINARY_DIR}/cases/compiler_missing_namespace
    -P ${CMAKE_SOURCE_DIR}/tests/run_missing_namespace.cmake)
set_tests_properties(compiler_missing_namespace PROPERTIES TIMEOUT 150
  LABELS "full;standard;smoke")

add_test(NAME compiler_exact_namespace_import
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSTDLIB=${CMAKE_SOURCE_DIR}/stdlib
    -DWORK=${CMAKE_BINARY_DIR}/cases/compiler_exact_namespace_import
    -P ${CMAKE_SOURCE_DIR}/tests/run_exact_namespace_import.cmake)
set_tests_properties(compiler_exact_namespace_import PROPERTIES TIMEOUT 150
  LABELS "full;standard;smoke")

add_test(NAME compiler_conditional_using_prune
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
    -DZANC2_RT=${CMAKE_BINARY_DIR}/zanc2_zanrt_core${CMAKE_C_OUTPUT_EXTENSION}
    -DEXE_EXT=${_exe_ext}
    -DSTDLIB=${CMAKE_SOURCE_DIR}/stdlib
    -DWORK=${CMAKE_BINARY_DIR}/cases/compiler_conditional_using_prune
    -P ${CMAKE_SOURCE_DIR}/tests/run_conditional_using_prune.cmake)
set_tests_properties(compiler_conditional_using_prune PROPERTIES TIMEOUT 150
  LABELS "full;standard;smoke")

# Compile-time static array bounds diagnostic of the pure-Zan compiler:
# a provably out-of-range constant index is a warning (S0204) by default and a
# hard error (S0205) under --strict-bounds.  The legal near-miss case in the
# same test guards the false-positive side: narrowing-cast indices, non-constant
# indices, arrays handed to a call and multi-dimensional arrays must stay quiet.
add_test(NAME compiler_static_bounds
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
    -DOOB_SRC=${CMAKE_SOURCE_DIR}/tests/diag/static_bounds_oob.zan
    -DOK_SRC=${CMAKE_SOURCE_DIR}/tests/diag/static_bounds_ok.zan
    -DOUT_DIR=${CMAKE_BINARY_DIR}/cases
    -P ${CMAKE_SOURCE_DIR}/tests/run_static_bounds.cmake)
set_tests_properties(compiler_static_bounds PROPERTIES TIMEOUT 600
  LABELS "full;standard")

# S29 [FrameHot] (W2204) & [ZeroAlloc] (E3100) hot-path allocation budget contract.
add_test(NAME compiler_frame_hot
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2_stage2${_exe_ext}
    -DWARN_SRC=${CMAKE_SOURCE_DIR}/tests/diag/frame_hot_warn.zan
    -DOK_SRC=${CMAKE_SOURCE_DIR}/tests/diag/frame_hot_ok.zan
    -DZERO_ERR_SRC=${CMAKE_SOURCE_DIR}/tests/diag/zero_alloc_err.zan
    -DOUT_DIR=${CMAKE_BINARY_DIR}/cases
    -P ${CMAKE_SOURCE_DIR}/tests/run_frame_hot.cmake)
set_tests_properties(compiler_frame_hot PROPERTIES TIMEOUT 600
  LABELS "full;standard")

# S15 IDisposable resource-leak static warning (W2203 + fix-it) contract.
add_test(NAME compiler_disposable_leak
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2_stage2${_exe_ext}
    -DWARN_SRC=${CMAKE_SOURCE_DIR}/tests/diag/disposable_leak_warn.zan
    -DOK_SRC=${CMAKE_SOURCE_DIR}/tests/diag/disposable_leak_ok.zan
    -DOUT_DIR=${CMAKE_BINARY_DIR}/cases
    -P ${CMAKE_SOURCE_DIR}/tests/run_disposable_leak.cmake)
set_tests_properties(compiler_disposable_leak PROPERTIES TIMEOUT 600
  LABELS "full;standard")

# S28 exhaustive switch static warning (W2205 + fix-it) contract.
add_test(NAME compiler_switch_exhaustive
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2_stage2${_exe_ext}
    -DWARN_SRC=${CMAKE_SOURCE_DIR}/tests/diag/switch_exhaustive_warn.zan
    -DOK_SRC=${CMAKE_SOURCE_DIR}/tests/diag/switch_exhaustive_ok.zan
    -DOUT_DIR=${CMAKE_BINARY_DIR}/cases
    -P ${CMAKE_SOURCE_DIR}/tests/run_switch_exhaustive.cmake)
set_tests_properties(compiler_switch_exhaustive PROPERTIES TIMEOUT 600
  LABELS "full;standard")

# S25 [Deterministic] effect check (S0132) & pure-Zan DetMath contract.
add_test(NAME compiler_deterministic
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2_stage2${_exe_ext}
    -DERR_SRC=${CMAKE_SOURCE_DIR}/tests/diag/deterministic_err.zan
    -DOK_SRC=${CMAKE_SOURCE_DIR}/tests/diag/deterministic_ok.zan
    -DOUT_DIR=${CMAKE_BINARY_DIR}/cases
    -P ${CMAKE_SOURCE_DIR}/tests/run_deterministic.cmake)
set_tests_properties(compiler_deterministic PROPERTIES TIMEOUT 600
  LABELS "full;standard")

# S7 Package/project capability manifest inference & --publish / --check-capabilities gate (S0133).
add_test(NAME compiler_capabilities
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2_stage2${_exe_ext}
    -DCAP_DIR=${CMAKE_SOURCE_DIR}/tests/diag/capabilities
    -DOUT_DIR=${CMAKE_BINARY_DIR}/cases
    -P ${CMAKE_SOURCE_DIR}/tests/run_capabilities.cmake)
set_tests_properties(compiler_capabilities PROPERTIES TIMEOUT 600
  LABELS "full;standard")

# S6 Context-aware safe interpolation (SqlInterpolation / HtmlInterpolation / ArgvInterpolation, S0134/S0135).
add_test(NAME compiler_safe_interpolation
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2_stage2${_exe_ext}
    -DERR_SRC=${CMAKE_SOURCE_DIR}/tests/diag/safe_interp_err.zan
    -DOK_SRC=${CMAKE_SOURCE_DIR}/tests/diag/safe_interp_ok.zan
    -DOUT_DIR=${CMAKE_BINARY_DIR}/cases
    -P ${CMAKE_SOURCE_DIR}/tests/run_safe_interp.cmake)
set_tests_properties(compiler_safe_interpolation PROPERTIES TIMEOUT 600
  LABELS "full;standard")

# `*p` as a place in the pure-Zan compiler: `(*p).F = v` must write through
# the pointer (it used to write a temporary copy).  Pointer syntax is not
# parsed by Stage0, so this runs on zanc2 only and lives in tests/codegen/.
add_test(NAME case_ptr_deref_field_place
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
    -DZANC2_RT=${CMAKE_BINARY_DIR}/zanc2_zanrt_core${CMAKE_C_OUTPUT_EXTENSION}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/codegen/ptr_deref_field_place.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/codegen/ptr_deref_field_place.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/ptr_deref_field_place${_exe_ext}
    -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_case.cmake)
set_tests_properties(case_ptr_deref_field_place PROPERTIES TIMEOUT 600
  LABELS "full;standard")

# zanc2 mobile packaging library (src/compiler/Packaging): CRC-32, SHA-256/HMAC, RFC 6979
# P-256 vectors, DEFLATE round trip, zip alignment, binary AndroidManifest patch, unsigned
# APK layout, APK Signature Scheme v2 block re-verify, Info.plist and ICO->PNG for IPA.
add_test(NAME case_zanc2_mobile_packaging
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
    -DZANC2_RT=${CMAKE_BINARY_DIR}/zanc2_zanrt_core${CMAKE_C_OUTPUT_EXTENSION}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/packaging/zanc2_mobile_packaging.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/packaging/zanc2_mobile_packaging.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/zanc2_mobile_packaging${_exe_ext}
    "-DEXTRA_FLAGS=${CMAKE_SOURCE_DIR}/src/compiler/Packaging/ApkBuilder.zan;${CMAKE_SOURCE_DIR}/src/compiler/Packaging/ApkSigner.zan;${CMAKE_SOURCE_DIR}/src/compiler/Packaging/AxmlPatcher.zan;${CMAKE_SOURCE_DIR}/src/compiler/Packaging/ByteBuf.zan;${CMAKE_SOURCE_DIR}/src/compiler/Packaging/Crc32.zan;${CMAKE_SOURCE_DIR}/src/compiler/Packaging/DeflateEncoder.zan;${CMAKE_SOURCE_DIR}/src/compiler/Packaging/Der.zan;${CMAKE_SOURCE_DIR}/src/compiler/Packaging/IpaBuilder.zan;${CMAKE_SOURCE_DIR}/src/compiler/Packaging/P256.zan;${CMAKE_SOURCE_DIR}/src/compiler/Packaging/PkgFile.zan;${CMAKE_SOURCE_DIR}/src/compiler/Packaging/Sha256.zan;${CMAKE_SOURCE_DIR}/src/compiler/Packaging/ZipWriter.zan;--embed;${CMAKE_SOURCE_DIR}/toolchain/apk-shell=shell"
    -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_case.cmake)
set_tests_properties(case_zanc2_mobile_packaging PROPERTIES TIMEOUT 600
  LABELS "full;standard")

# --publish compiles the pure-Zan runtime into the executable by default. Check its
# internal ARC definition in IR as well as the program's output.
add_test(NAME case_runtime_from_source
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/codegen/runtime_from_source.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/codegen/runtime_from_source.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/runtime_from_source${_exe_ext}
    -DEXPECT_INTERNAL_IR_SYMBOL=zan_arc_release
    "-DEXTRA_FLAGS=--publish;-Os"
    -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_case.cmake)
set_tests_properties(case_runtime_from_source PROPERTIES TIMEOUT 600
  LABELS "full;standard")

if(ZAN_PYTHON_EXE)
  add_test(NAME compiler_runtime_bundle
    COMMAND "${ZAN_PYTHON_EXE}" -I -B "${CMAKE_SOURCE_DIR}/tests/driver_platform/runtime_bundle.py"
            --zanc "${_zanc2_tool_compiler}" --work "${CMAKE_BINARY_DIR}/cases/compiler_runtime_bundle")
  set_tests_properties(compiler_runtime_bundle PROPERTIES TIMEOUT 300 LABELS "full;standard")
endif()

# A fresh object consumes MIR during lowering. A cache hit links from intact MIR.
add_test(NAME compiler_runtime_link_cache
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DWORK=${CMAKE_BINARY_DIR}/cases/compiler_runtime_link_cache
    -DEXE_EXT=${_exe_ext}
    -P ${CMAKE_SOURCE_DIR}/tests/run_runtime_link_cache.cmake)
set_tests_properties(compiler_runtime_link_cache PROPERTIES TIMEOUT 420 LABELS "full;standard")

# The Windows CRT can initialize allocator wrappers before the Zan entry point.
if(WIN32)
  add_test(NAME case_runtime_from_source_fast_alloc
    COMMAND ${CMAKE_COMMAND}
      -DZANC2=${_zanc2_stage2_exe}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/codegen/runtime_from_source.zan
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/codegen/runtime_from_source.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/runtime_from_source_fast_alloc${_exe_ext}
      "-DEXTRA_FLAGS=--publish;--fast-alloc"
      -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_case.cmake)
  set_tests_properties(case_runtime_from_source_fast_alloc PROPERTIES TIMEOUT 600 LABELS stage2)
endif()

# Constant scalar static initializers skipped at @main entry must never clobber pre-main CRT
# fast-alloc state, and must still hold exact values across integers, enums, floats, and generics.
add_test(NAME case_const_static_init_fast_alloc
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${_zanc2_stage2_exe}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/codegen/const_static_init_fast_alloc.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/codegen/const_static_init_fast_alloc.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/const_static_init_fast_alloc${_exe_ext}
    "-DEXTRA_FLAGS=--publish;--fast-alloc"
    -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_case.cmake)
set_tests_properties(case_const_static_init_fast_alloc PROPERTIES TIMEOUT 600 LABELS "full;standard;stage2")

add_test(NAME case_const_static_init_release
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${_zanc2_stage2_exe}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/codegen/const_static_init_fast_alloc.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/codegen/const_static_init_fast_alloc.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/const_static_init_release${_exe_ext}
    "-DEXTRA_FLAGS=--release;--check-leaks"
    -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_case.cmake)
set_tests_properties(case_const_static_init_release PROPERTIES TIMEOUT 600 LABELS "full;standard;stage2")

# Multi-threaded slab allocations, cross-thread frees, and short-lived thread EH teardown.
add_test(NAME case_mt_slab_eh_stress
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${_zanc2_stage2_exe}
    -DZANC2_RT=${CMAKE_BINARY_DIR}/zanc2_zanrt_core${CMAKE_C_OUTPUT_EXTENSION}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/codegen/mt_slab_eh_stress.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/codegen/mt_slab_eh_stress.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/mt_slab_eh_stress${_exe_ext}
    "-DEXTRA_FLAGS=-O2;--check-leaks;--arc-guard"
    -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_case.cmake)
set_tests_properties(case_mt_slab_eh_stress PROPERTIES TIMEOUT 600 LABELS "full;standard")

add_test(NAME case_mt_slab_eh_release
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${_zanc2_stage2_exe}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/codegen/mt_slab_eh_stress.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/codegen/mt_slab_eh_stress.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/mt_slab_eh_release${_exe_ext}
    "-DEXTRA_FLAGS=--release"
    -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_case.cmake)
set_tests_properties(case_mt_slab_eh_release PROPERTIES TIMEOUT 600 LABELS "full;standard;stage2")

# `(Interface)null` casts in argument / ctor-initializer / return / lambda positions. The
# frozen Stage0 parser rejects the argument form (E0032), so this is a zanc2-only case.
add_test(NAME case_zanc2_cast_null_interface
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
    -DZANC2_RT=${CMAKE_BINARY_DIR}/zanc2_zanrt_core${CMAKE_C_OUTPUT_EXTENSION}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/codegen/cast_null_interface.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/codegen/cast_null_interface.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/cast_null_interface${_exe_ext}
    -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_case.cmake)
set_tests_properties(case_zanc2_cast_null_interface PROPERTIES TIMEOUT 300)

# [DllImport(EntryPoint = "main")] must not suppress the generated entry wrapper (the link
# failed with "undefined symbol: main"); the binding resolves to the wrapper.
add_test(NAME case_zanc2_dllimport_main_entry
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
    -DZANC2_RT=${CMAKE_BINARY_DIR}/zanc2_zanrt_core${CMAKE_C_OUTPUT_EXTENSION}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/codegen/dllimport_main_entry.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/codegen/dllimport_main_entry.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/dllimport_main_entry${_exe_ext}
    -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_case.cmake)
set_tests_properties(case_zanc2_dllimport_main_entry PROPERTIES TIMEOUT 300)

# [NoAlloc] (E3100): zanc2 enforces the same transitive contract as Stage0 -- identical
# messages on identical lines (negative), and the [NoAlloc] conformance programs still
# build and run under zanc2 (positive).
add_test(NAME case_zanc2_noalloc_diag_parity
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/noalloc_violations.zan
    -DOUT_DIR=${CMAKE_BINARY_DIR}/cases
    -DEXPECT_COUNT=9
    -P ${CMAKE_SOURCE_DIR}/tests/run_noalloc_diag_parity.cmake)
set_tests_properties(case_zanc2_noalloc_diag_parity PROPERTIES TIMEOUT 300)
add_test(NAME case_zanc2_noalloc_library_calls
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
    -DZANC_ARGS=--auto-stdlib
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/noalloc_library_calls.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/noalloc_library_calls${_exe_ext}
    "-DEXPECT_REGEX=allocating stdlib method 'Add'(.|\n)*allocating stdlib method 'ToString'"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(case_zanc2_noalloc_library_calls PROPERTIES TIMEOUT 300)
foreach(_na noalloc_transitive noalloc_guard)
  add_test(NAME case_zanc2_${_na}
    COMMAND ${CMAKE_COMMAND}
      -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
      -DZANC2_RT=${CMAKE_BINARY_DIR}/zanc2_zanrt_core${CMAKE_C_OUTPUT_EXTENSION}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/conformance/${_na}.zan
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/${_na}.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/zanc2_${_na}${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_case.cmake)
  set_tests_properties(case_zanc2_${_na} PROPERTIES TIMEOUT 300)
endforeach()

# iOS UIKit host handoff: with zan_ios_host_main exported (Gui.Platform.Ios), the iOS main
# calls the host with the user-main thunk; other targets keep the direct Main call.
add_test(NAME case_ios_host_entry
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/codegen/ios_host_entry.zan
    -DOUT_DIR=${CMAKE_BINARY_DIR}/test-out
    -P ${CMAKE_SOURCE_DIR}/tests/run_ios_host_entry.cmake)
set_tests_properties(case_ios_host_entry PROPERTIES TIMEOUT 120
  LABELS "full;standard")

# zanc2 --gen-meta (zan-mvc's metadata pass): declarations.json written, no codegen/link.
add_test(NAME case_zanc2_gen_meta
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/codegen/zanc2_gen_meta.zan
    -DOUT_DIR=${CMAKE_BINARY_DIR}/test-out
    -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_gen_meta.cmake)
set_tests_properties(case_zanc2_gen_meta PROPERTIES TIMEOUT 300
  LABELS "full;standard")

# Console/Environment surface of the console template on zanc2: Environment.ExeDir() links the
# sync runtime (zan_exe_dir_into) and Console.ReadKey(bool) resolves.
add_test(NAME case_zanc2_console_env
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/codegen/zanc2_console_env.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/codegen/zanc2_console_env.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/zanc2_console_env${_exe_ext}
    -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_case.cmake)
set_tests_properties(case_zanc2_console_env PROPERTIES TIMEOUT 300
  LABELS "full;standard")

# [UnmanagedCallersOnly(EntryPoint = "x")] names a native export with no call site (android_main
# for the NDK glue): the binder takes the link name and MirPrunePass keeps it as a root.
add_test(NAME case_uco_entry_root
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/codegen/uco_entry_root.zan
    -DOUT_DIR=${CMAKE_BINARY_DIR}/test-out
    -P ${CMAKE_SOURCE_DIR}/tests/run_uco_entry_root.cmake)
set_tests_properties(case_uco_entry_root PROPERTIES TIMEOUT 120
  LABELS "full;standard")

# MIR constant folding wraps 32-bit and narrower results to the result type (uint products,
# ~0U, int overflow), so later folds see the run-time value.
add_test(NAME case_constfold_int_wrap
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
    -DZANC2_RT=${CMAKE_BINARY_DIR}/zanc2_zanrt_core${CMAKE_C_OUTPUT_EXTENSION}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/codegen/constfold_int_wrap.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/codegen/constfold_int_wrap.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/constfold_int_wrap${_exe_ext}
    "-DEXTRA_FLAGS=-O2"
    -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_case.cmake)
set_tests_properties(case_constfold_int_wrap PROPERTIES TIMEOUT 600
  LABELS "full;standard")

# uint 运算结果拓宽到 64 位（cast / 隐式 / 实参 / 复合赋值 / double）必须零扩展；冻结 Stage0 在此符号扩展，
# 本例锁住 zanc2 的运行时与常量折叠两条路径。
add_test(NAME case_uint_widen_zext
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
    -DZANC2_RT=${CMAKE_BINARY_DIR}/zanc2_zanrt_core${CMAKE_C_OUTPUT_EXTENSION}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/codegen/uint_widen_zext.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/codegen/uint_widen_zext.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/uint_widen_zext${_exe_ext}
    "-DEXTRA_FLAGS=-O2"
    -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_case.cmake)
set_tests_properties(case_uint_widen_zext PROPERTIES TIMEOUT 600
  LABELS "full;standard")

# Android thread-locals lower to emutls before emission (ELF TLS needs API 29+ and, on x86-64,
# __tls_get_addr); other targets keep native TLS.
add_test(NAME case_android_emutls
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/codegen/android_emutls.zan
    -DOUT_DIR=${CMAKE_BINARY_DIR}/test-out
    -P ${CMAKE_SOURCE_DIR}/tests/run_android_emutls.cmake)
set_tests_properties(case_android_emutls PROPERTIES TIMEOUT 300
  LABELS "full;standard")

# Plain Android executables (no --emit-apk) link against the bundled bionic subset with
# ld.lld: static without native imports, dynamic PIE (linker64) for a GUI program.
find_program(ZAN_LLVM_READELF_EXECUTABLE NAMES llvm-readelf
  HINTS "${LLVM_TOOLS_BINARY_DIR}" "$ENV{ZAN_LLVM_ROOT}/bin")
if(ZAN_LLVM_READELF_EXECUTABLE AND EXISTS "${CMAKE_SOURCE_DIR}/toolchain/android-arm64/libc.so")
  add_test(NAME case_android_exe_link
    COMMAND ${CMAKE_COMMAND}
      -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
      -DREADELF=${ZAN_LLVM_READELF_EXECUTABLE}
      -DSRC_DIR=${CMAKE_SOURCE_DIR}/tests/android
      -DOUT_DIR=${CMAKE_BINARY_DIR}/test-out
      -P ${CMAKE_SOURCE_DIR}/tests/run_android_exe_link.cmake)
  set_tests_properties(case_android_exe_link PROPERTIES TIMEOUT 600
    LABELS "full;standard")
endif()

# [Init]/[Fini] on ELF targets go straight into .init_array/.fini_array (lld never runs
# .ctors and the cross/shared links carry no crtbegin); Apple keeps llvm.global_ctors.
add_test(NAME case_elf_init_array
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/codegen/elf_init_array.zan
    -DOUT_DIR=${CMAKE_BINARY_DIR}/test-out
    -P ${CMAKE_SOURCE_DIR}/tests/run_elf_init_array.cmake)
set_tests_properties(case_elf_init_array PROPERTIES TIMEOUT 120
  LABELS "full;standard")

add_test(NAME case_zanc2_emit_zmod
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2_stage2${_exe_ext}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/conformance/abstract_dispatch.zan
    -DOUT_DIR=${CMAKE_BINARY_DIR}/test-out
    -P ${CMAKE_SOURCE_DIR}/tests/run_emit_zmod.cmake)
set_tests_properties(case_zanc2_emit_zmod PROPERTIES TIMEOUT 180
  LABELS "full;standard")

# --emit-hap: OHOS shared link (ld.lld + toolchain/ohos-*, NEEDED-only libc.so stub), HAP shell
# (module.json / pack.info / resources.index / icons / main_pages), libentry.so NAPI
# self-registration through .init_array -> OhosHost.Boot, K0003 for unsigned / no modules.abc.
find_program(ZAN_LLVM_NM_EXECUTABLE NAMES llvm-nm
  HINTS "${LLVM_TOOLS_BINARY_DIR}" "$ENV{ZAN_LLVM_ROOT}/bin")
if(ZAN_LLVM_READELF_EXECUTABLE AND ZAN_LLVM_NM_EXECUTABLE AND EXISTS "${CMAKE_SOURCE_DIR}/toolchain/ohos-arm64/libc.a")
  add_test(NAME case_zanc2_emit_hap
    COMMAND ${CMAKE_COMMAND}
      -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
      -DREADELF=${ZAN_LLVM_READELF_EXECUTABLE}
      -DNM=${ZAN_LLVM_NM_EXECUTABLE}
      -DSRC_DIR=${CMAKE_SOURCE_DIR}/tests/ohos
      -DOUT_DIR=${CMAKE_BINARY_DIR}/test-out
      -P ${CMAKE_SOURCE_DIR}/tests/run_emit_hap.cmake)
  set_tests_properties(case_zanc2_emit_hap PROPERTIES TIMEOUT 600
    WORKING_DIRECTORY ${CMAKE_SOURCE_DIR}
    LABELS "full;standard")
endif()

# Borrowed (+0) ARC arguments read from a field must be pinned by the caller:
# the callee may overwrite that field and free the object mid-call.  Stage0
# also gets the static-field form wrong, so this is a zanc2-only case.
add_test(NAME case_arc_borrowed_field_arg_pin
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
    -DZANC2_RT=${CMAKE_BINARY_DIR}/zanc2_zanrt_core${CMAKE_C_OUTPUT_EXTENSION}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/codegen/arc_borrowed_field_arg_pin.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/codegen/arc_borrowed_field_arg_pin.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/arc_borrowed_field_arg_pin${_exe_ext}
    -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_case.cmake)
set_tests_properties(case_arc_borrowed_field_arg_pin PROPERTIES TIMEOUT 600
  LABELS "full;standard")

# yield iterators: zanc2's IteratorDesugarer must keep IEnumerable<T> methods lazy
# (producer/consumer interleave, early break skips the rest) and List<T> ones eager.
add_test(NAME case_iterator_lazy_order
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
    -DZANC2_RT=${CMAKE_BINARY_DIR}/zanc2_zanrt_core${CMAKE_C_OUTPUT_EXTENSION}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/codegen/iterator_lazy_order.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/codegen/iterator_lazy_order.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/iterator_lazy_order${_exe_ext}
    -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_case.cmake)
set_tests_properties(case_iterator_lazy_order PROPERTIES TIMEOUT 600
  LABELS "full;standard")

# Parallel codegen units: forcing 4 units splits even this small program, so
# cross-unit calls, vtables, statics, closures, EH and string constants must all
# link up and behave exactly as the single-unit build.
add_test(NAME case_codegen_units_split
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
    -DZANC2_RT=${CMAKE_BINARY_DIR}/zanc2_zanrt_core${CMAKE_C_OUTPUT_EXTENSION}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/codegen/codegen_units_split.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/codegen/codegen_units_split.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/codegen_units_split${_exe_ext}
    "-DEXTRA_FLAGS=--codegen-units;4"
    -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_case.cmake)
set_tests_properties(case_codegen_units_split PROPERTIES TIMEOUT 600
  LABELS "full;standard")

# Null receivers: field read/write/address and direct/virtual/interface calls
# throw NullReferenceException inside a try (guard) and soft-fail outside one
# (soft: continue against the per-thread scratch object) at every -O level.
# guard builds with -g so a leaked builtin exception shows up as a leak report.
add_test(NAME case_null_receiver_guard
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
    -DZANC2_RT=${CMAKE_BINARY_DIR}/zanc2_zanrt_core${CMAKE_C_OUTPUT_EXTENSION}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/codegen/null_receiver_guard.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/codegen/null_receiver_guard.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/null_receiver_guard${_exe_ext}
    "-DEXTRA_FLAGS=-g"
    -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_case.cmake)
set_tests_properties(case_null_receiver_guard PROPERTIES TIMEOUT 600
  LABELS "full;standard")

add_test(NAME case_null_receiver_soft
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
    -DZANC2_RT=${CMAKE_BINARY_DIR}/zanc2_zanrt_core${CMAKE_C_OUTPUT_EXTENSION}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/codegen/null_receiver_soft.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/codegen/null_receiver_soft.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/null_receiver_soft${_exe_ext}
    "-DEXTRA_FLAGS=-O2"
    -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_case.cmake)
set_tests_properties(case_null_receiver_soft PROPERTIES TIMEOUT 600
  LABELS "full;standard")

# Struct element places (`arr[i].X = v`, `ref arr[i]`) lower to index_addr:
# null array / out-of-range index throw inside a try and soft-fail (write to
# the per-thread scratch) outside one. -g so a leaked builtin exception shows.
add_test(NAME case_index_addr_guard
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
    -DZANC2_RT=${CMAKE_BINARY_DIR}/zanc2_zanrt_core${CMAKE_C_OUTPUT_EXTENSION}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/codegen/index_addr_guard.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/codegen/index_addr_guard.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/index_addr_guard${_exe_ext}
    "-DEXTRA_FLAGS=-O2;-g"
    -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_case.cmake)
set_tests_properties(case_index_addr_guard PROPERTIES TIMEOUT 600
  LABELS "full;standard")

# `?.` short-circuits the whole member chain (C# semantics, docs/SPEC.md §2.6):
# a null receiver skips every later access/call, arguments included.
add_test(NAME case_null_cond_chain
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
    -DZANC2_RT=${CMAKE_BINARY_DIR}/zanc2_zanrt_core${CMAKE_C_OUTPUT_EXTENSION}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/codegen/null_cond_chain.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/codegen/null_cond_chain.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/null_cond_chain${_exe_ext}
    "-DEXTRA_FLAGS=-O2"
    -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_case.cmake)
set_tests_properties(case_null_cond_chain PROPERTIES TIMEOUT 600
  LABELS "full;standard")

# Stack-promoted objects release their ARC fields when their last reference
# goes away (-g: a leaked field object fails the case via the leak report).
add_test(NAME case_stack_obj_field_release
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
    -DZANC2_RT=${CMAKE_BINARY_DIR}/zanc2_zanrt_core${CMAKE_C_OUTPUT_EXTENSION}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/codegen/stack_obj_field_release.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/codegen/stack_obj_field_release.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/stack_obj_field_release${_exe_ext}
    "-DEXTRA_FLAGS=-O2;-g"
    -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_case.cmake)
set_tests_properties(case_stack_obj_field_release PROPERTIES TIMEOUT 600
  LABELS "full;standard")

# The runner compiles from build/cases, where a relative "../stdlib" exists only
# relative to the executable: stdlib discovery must still find the real stdlib,
# and unused [DllImport] libraries (-lodbc) must not be linked.
add_test(NAME case_package_discovery_cwd
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
    -DZANC2_RT=${CMAKE_BINARY_DIR}/zanc2_zanrt_core${CMAKE_C_OUTPUT_EXTENSION}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/codegen/package_discovery_cwd.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/codegen/package_discovery_cwd.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/package_discovery_cwd${_exe_ext}
    "-DEXTRA_FLAGS=-O2"
    -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_case.cmake)
set_tests_properties(case_package_discovery_cwd PROPERTIES TIMEOUT 600
  LABELS "full;standard")

# `extern string` returns a raw char*: ARC on an unaligned foreign pointer must be a
# no-op (atomic header read straddling a granule used to SIGBUS in dlerror paths).
add_test(NAME case_extern_cstr_return
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
    -DZANC2_RT=${CMAKE_BINARY_DIR}/zanc2_zanrt_core${CMAKE_C_OUTPUT_EXTENSION}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/codegen/extern_cstr_return.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/codegen/extern_cstr_return.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/extern_cstr_return${_exe_ext}
    "-DEXTRA_FLAGS=-O2"
    -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_case.cmake)
set_tests_properties(case_extern_cstr_return PROPERTIES TIMEOUT 600
  LABELS "full;standard")

# Unhandled-exception report prints Message from the right field (vptr at [+0]).
add_test(NAME case_unhandled_exception_message
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
    -DZANC2_RT=${CMAKE_BINARY_DIR}/zanc2_zanrt_core${CMAKE_C_OUTPUT_EXTENSION}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/codegen/unhandled_exception_message.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/codegen/unhandled_exception_message.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/unhandled_exception_message${_exe_ext}
    -DEXPECT_RC=1
    "-DEXTRA_FLAGS=-O1"
    -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_case.cmake)
set_tests_properties(case_unhandled_exception_message PROPERTIES TIMEOUT 600
  LABELS "full;standard")

# Variadic libc externs (open/fcntl) must use the variadic call ABI (Apple arm64).
add_test(NAME case_variadic_libc_extern
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
    -DZANC2_RT=${CMAKE_BINARY_DIR}/zanc2_zanrt_core${CMAKE_C_OUTPUT_EXTENSION}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/codegen/variadic_libc_extern.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/codegen/variadic_libc_extern.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/variadic_libc_extern${_exe_ext}
    "-DEXTRA_FLAGS=-O1"
    -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_case.cmake)
set_tests_properties(case_variadic_libc_extern PROPERTIES TIMEOUT 600
  LABELS "full;standard")

# Initializer Binding/collection lowering, reassigned-param ownership, type-param overload rank.
add_test(NAME case_init_ownership_overload_parity
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
    -DZANC2_RT=${CMAKE_BINARY_DIR}/zanc2_zanrt_core${CMAKE_C_OUTPUT_EXTENSION}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/codegen/init_ownership_overload_parity.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/codegen/init_ownership_overload_parity.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/init_ownership_overload_parity${_exe_ext}
    "-DEXTRA_FLAGS=-O1;--check-leaks;--arc-guard"
    -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_case.cmake)
set_tests_properties(case_init_ownership_overload_parity PROPERTIES TIMEOUT 600
  LABELS "full;standard")

# Extern string results borrowed (+0), typeof/explicit Dict<,> args, short reflection field
# type names, checked casts to uninstantiated closed generic classes.
add_test(NAME case_extern_borrow_typeof_cast_parity
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
    -DZANC2_RT=${CMAKE_BINARY_DIR}/zanc2_zanrt_core${CMAKE_C_OUTPUT_EXTENSION}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/codegen/extern_borrow_typeof_cast_parity.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/codegen/extern_borrow_typeof_cast_parity.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/extern_borrow_typeof_cast_parity${_exe_ext}
    "-DEXTRA_FLAGS=-O1;--check-leaks;--arc-guard"
    -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_case.cmake)
set_tests_properties(case_extern_borrow_typeof_cast_parity PROPERTIES TIMEOUT 600
  LABELS "full;standard")

# `$"{...}"` holes over `ref T` returns / ref locals: the hole is typed by its loaded local,
# so a borrowed `ref string` load is not wrapped in an owned cast and over-released.
# EXPECT_RC=0 folds stderr into the comparison so an arc-guard report fails the case.
add_test(NAME case_interp_ref_return_hole
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
    -DZANC2_RT=${CMAKE_BINARY_DIR}/zanc2_zanrt_core${CMAKE_C_OUTPUT_EXTENSION}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/codegen/interp_ref_return_hole.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/codegen/interp_ref_return_hole.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/interp_ref_return_hole${_exe_ext}
    "-DEXTRA_FLAGS=-O1;--check-leaks;--arc-guard"
    -DEXPECT_RC=0
    -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_case.cmake)
set_tests_properties(case_interp_ref_return_hole PROPERTIES TIMEOUT 600
  LABELS "full;standard")

# Foreign char* at a page start (previous page PROT_NONE): runtime must not read [p-16, p).
add_test(NAME case_zanc2_extern_string_page_start
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
    -DZANC2_RT=${CMAKE_BINARY_DIR}/zanc2_zanrt_core${CMAKE_C_OUTPUT_EXTENSION}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/conformance/extern_string_page_start.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/extern_string_page_start.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/zanc2_extern_string_page_start${_exe_ext}
    "-DEXTRA_FLAGS=-O1"
    -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_case.cmake)
set_tests_properties(case_zanc2_extern_string_page_start PROPERTIES TIMEOUT 600
  LABELS "full;standard")

# Anonymous-object composite keys, `using` over interface/base-typed resources (dynamic
# Dispose + null guard), static abstract members and associated types through T (value-type
# receivers devirtualized), single-evaluation `a[i()]++`, printf/Console stdout ordering.
add_test(NAME case_selfhost_parity_orm_group
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
    -DZANC2_RT=${CMAKE_BINARY_DIR}/zanc2_zanrt_core${CMAKE_C_OUTPUT_EXTENSION}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/codegen/selfhost_parity_orm_group.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/codegen/selfhost_parity_orm_group.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/selfhost_parity_orm_group${_exe_ext}
    "-DEXTRA_FLAGS=-O1;--check-leaks;--arc-guard"
    -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_case.cmake)
set_tests_properties(case_selfhost_parity_orm_group PROPERTIES TIMEOUT 600
  LABELS "full;standard")

# Implicit ctor arguments, delegates pinned while their slot is replaced mid-call, structural
# delegate inference/overload ranking, Binding target/setter ownership, and owned locals/temps
# released on a call's exceptional exit.
add_test(NAME case_call_unwind_delegate_parity
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
    -DZANC2_RT=${CMAKE_BINARY_DIR}/zanc2_zanrt_core${CMAKE_C_OUTPUT_EXTENSION}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/codegen/call_unwind_delegate_parity.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/codegen/call_unwind_delegate_parity.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/call_unwind_delegate_parity${_exe_ext}
    "-DEXTRA_FLAGS=-O1;--check-leaks;--arc-guard"
    -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_case.cmake)
set_tests_properties(case_call_unwind_delegate_parity PROPERTIES TIMEOUT 600
  LABELS "full;standard")

# zanc2 GUI parity group: package zan.pkg [embed] resources baked in when their `if Sym_`
# class is live, object-initializer value members beating a same-named hiding method, and
# GetFieldString reading only string-kind fields.
add_test(NAME case_gui_parity_embed_init_reflect
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
    -DZANC2_RT=${CMAKE_BINARY_DIR}/zanc2_zanrt_core${CMAKE_C_OUTPUT_EXTENSION}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/codegen/gui_parity_embed_init_reflect.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/codegen/gui_parity_embed_init_reflect.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/gui_parity_embed_init_reflect${_exe_ext}
    "-DEXTRA_FLAGS=-O1;--check-leaks;--arc-guard"
    -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_case.cmake)
set_tests_properties(case_gui_parity_embed_init_reflect PROPERTIES TIMEOUT 600
  LABELS "full;standard")

# `~Copyable` structs: by-value pass/assign/return move the value (drop flags), the
# destructor runs once in the final owner (scope exit, overwrite, consuming callee,
# statement-end temporaries, exceptional exits), fields drop in reverse, `in`/`ref` borrow.
add_test(NAME case_noncopyable_ownership
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
    -DZANC2_RT=${CMAKE_BINARY_DIR}/zanc2_zanrt_core${CMAKE_C_OUTPUT_EXTENSION}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/codegen/noncopyable_ownership.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/codegen/noncopyable_ownership.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/noncopyable_ownership${_exe_ext}
    "-DEXTRA_FLAGS=-O1;--check-leaks;--arc-guard"
    -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_case.cmake)
set_tests_properties(case_noncopyable_ownership PROPERTIES TIMEOUT 600
  LABELS "full;standard")

# Tuples own their ARC slots: construction retains, a per-shape destructor releases; `.ItemN`,
# tuple params/returns, deconstruction into new/existing targets (swaps, nested), tuples in
# fields/lists/dictionaries, and `var t = nested.ItemN` keeping the inner tuple's slot types.
add_test(NAME case_tuple_arc_ownership
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
    -DZANC2_RT=${CMAKE_BINARY_DIR}/zanc2_zanrt_core${CMAKE_C_OUTPUT_EXTENSION}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/codegen/tuple_arc_ownership.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/codegen/tuple_arc_ownership.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/tuple_arc_ownership${_exe_ext}
    "-DEXTRA_FLAGS=-O1;--check-leaks;--arc-guard"
    -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_case.cmake)
set_tests_properties(case_tuple_arc_ownership PROPERTIES TIMEOUT 600
  LABELS "full;standard")

# Factory-call object initializers, per-label switch guards, enum numeric formatting and
# enum->integer arguments, indexer overloads chosen by index argument types.
add_test(NAME case_selfhost_parity_r7
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
    -DZANC2_RT=${CMAKE_BINARY_DIR}/zanc2_zanrt_core${CMAKE_C_OUTPUT_EXTENSION}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/codegen/selfhost_parity_r7.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/codegen/selfhost_parity_r7.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/selfhost_parity_r7${_exe_ext}
    "-DEXTRA_FLAGS=-O1;--check-leaks;--arc-guard"
    -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_case.cmake)
set_tests_properties(case_selfhost_parity_r7 PROPERTIES TIMEOUT 600
  LABELS "full;standard")

# object.Equals/GetHashCode vtable dispatch, duck foreach in generic classes, TryGetValue miss
# default, out-param definite assignment, deconstruction onto existing targets, nullable
# reference printing, `is <primitive>` on boxes, List range checks, generic field initializers.
add_test(NAME case_selfhost_parity_r8
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
    -DZANC2_RT=${CMAKE_BINARY_DIR}/zanc2_zanrt_core${CMAKE_C_OUTPUT_EXTENSION}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/codegen/selfhost_parity_r8.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/codegen/selfhost_parity_r8.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/selfhost_parity_r8${_exe_ext}
    "-DEXTRA_FLAGS=-O1;--check-leaks;--arc-guard"
    -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_case.cmake)
set_tests_properties(case_selfhost_parity_r8 PROPERTIES TIMEOUT 600
  LABELS "full;standard")
add_test(NAME case_selfhost_parity_r9
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
    -DZANC2_RT=${CMAKE_BINARY_DIR}/zanc2_zanrt_core${CMAKE_C_OUTPUT_EXTENSION}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/codegen/selfhost_parity_r9.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/codegen/selfhost_parity_r9.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/selfhost_parity_r9${_exe_ext}
    "-DEXTRA_FLAGS=-O1;--check-leaks;--arc-guard"
    -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_case.cmake)
set_tests_properties(case_selfhost_parity_r9 PROPERTIES TIMEOUT 600
  LABELS "full;standard")
add_test(NAME case_selfhost_parity_r10
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
    -DZANC2_RT=${CMAKE_BINARY_DIR}/zanc2_zanrt_core${CMAKE_C_OUTPUT_EXTENSION}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/codegen/selfhost_parity_r10.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/codegen/selfhost_parity_r10.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/selfhost_parity_r10${_exe_ext}
    "-DEXTRA_FLAGS=-O1;--check-leaks;--arc-guard"
    -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_case.cmake)
set_tests_properties(case_selfhost_parity_r10 PROPERTIES TIMEOUT 600
  LABELS "full;standard")
add_test(NAME case_selfhost_parity_r11
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
    -DZANC2_RT=${CMAKE_BINARY_DIR}/zanc2_zanrt_core${CMAKE_C_OUTPUT_EXTENSION}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/codegen/selfhost_parity_r11.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/codegen/selfhost_parity_r11.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/selfhost_parity_r11${_exe_ext}
    "-DEXTRA_FLAGS=-O1;--check-leaks;--arc-guard"
    -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_case.cmake)
set_tests_properties(case_selfhost_parity_r11 PROPERTIES TIMEOUT 600
  LABELS "full;standard")
add_test(NAME case_selfhost_parity_r12
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
    -DZANC2_RT=${CMAKE_BINARY_DIR}/zanc2_zanrt_core${CMAKE_C_OUTPUT_EXTENSION}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/codegen/selfhost_parity_r12.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/codegen/selfhost_parity_r12.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/selfhost_parity_r12${_exe_ext}
    "-DEXTRA_FLAGS=-O1;--check-leaks;--arc-guard"
    -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_case.cmake)
set_tests_properties(case_selfhost_parity_r12 PROPERTIES TIMEOUT 600
  LABELS "full;standard")
add_test(NAME case_selfhost_parity_r13
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
    -DZANC2_RT=${CMAKE_BINARY_DIR}/zanc2_zanrt_core${CMAKE_C_OUTPUT_EXTENSION}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/codegen/selfhost_parity_r13.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/codegen/selfhost_parity_r13.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/selfhost_parity_r13${_exe_ext}
    "-DEXTRA_FLAGS=-O1;--check-leaks;--arc-guard"
    -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_case.cmake)
set_tests_properties(case_selfhost_parity_r13 PROPERTIES TIMEOUT 600
  LABELS "full;standard")
add_test(NAME case_arc_neutral_call_parity
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
    -DZANC2_RT=${CMAKE_BINARY_DIR}/zanc2_zanrt_core${CMAKE_C_OUTPUT_EXTENSION}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/codegen/arc_neutral_call_parity.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/codegen/arc_neutral_call_parity.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/arc_neutral_call_parity${_exe_ext}
    "-DEXTRA_FLAGS=-O1;--check-leaks;--arc-guard"
    -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_case.cmake)
set_tests_properties(case_arc_neutral_call_parity PROPERTIES TIMEOUT 600
  LABELS "full;standard")
add_test(NAME case_arc_neutral_region
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
    -DZANC2_RT=${CMAKE_BINARY_DIR}/zanc2_zanrt_core${CMAKE_C_OUTPUT_EXTENSION}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/codegen/arc_neutral_region.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/codegen/arc_neutral_region.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/arc_neutral_region${_exe_ext}
    "-DEXTRA_FLAGS=-O1;--check-leaks;--arc-guard"
    -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_case.cmake)
set_tests_properties(case_arc_neutral_region PROPERTIES TIMEOUT 600
  LABELS "full;standard")
add_test(NAME case_arc_thread_confined_nonatomic
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
    -DZANC2_RT=${CMAKE_BINARY_DIR}/zanc2_zanrt_core${CMAKE_C_OUTPUT_EXTENSION}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/codegen/arc_thread_confined_nonatomic.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/codegen/arc_thread_confined_nonatomic.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/arc_thread_confined_nonatomic${_exe_ext}
    "-DEXTRA_FLAGS=-O1;--check-leaks;--arc-guard"
    -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_case.cmake)
set_tests_properties(case_arc_thread_confined_nonatomic PROPERTIES TIMEOUT 600
  LABELS "full;standard")
add_test(NAME case_arc_borrowed_collection_parity
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
    -DZANC2_RT=${CMAKE_BINARY_DIR}/zanc2_zanrt_core${CMAKE_C_OUTPUT_EXTENSION}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/codegen/arc_borrowed_collection_parity.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/codegen/arc_borrowed_collection_parity.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/arc_borrowed_collection_parity${_exe_ext}
    "-DEXTRA_FLAGS=-O1;--check-leaks;--arc-guard"
    -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_case.cmake)
set_tests_properties(case_arc_borrowed_collection_parity PROPERTIES TIMEOUT 600
  LABELS "full;standard")
add_test(NAME case_arc_borrowed_collection_release
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${_zanc2_stage2_exe}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/codegen/arc_borrowed_collection_parity.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/codegen/arc_borrowed_collection_parity.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/arc_borrowed_collection_release${_exe_ext}
    "-DEXTRA_FLAGS=--release"
    -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_case.cmake)
set_tests_properties(case_arc_borrowed_collection_release PROPERTIES TIMEOUT 600
  LABELS "full;standard;stage2")
add_test(NAME case_foreach_list_lowering
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
    -DZANC2_RT=${CMAKE_BINARY_DIR}/zanc2_zanrt_core${CMAKE_C_OUTPUT_EXTENSION}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/codegen/foreach_list_lowering.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/codegen/foreach_list_lowering.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/foreach_list_lowering${_exe_ext}
    "-DEXTRA_FLAGS=-O1;--check-leaks;--arc-guard"
    -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_case.cmake)
set_tests_properties(case_foreach_list_lowering PROPERTIES TIMEOUT 600
  LABELS "full;standard")
add_test(NAME case_list_growth_parity
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
    -DZANC2_RT=${CMAKE_BINARY_DIR}/zanc2_zanrt_core${CMAKE_C_OUTPUT_EXTENSION}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/codegen/list_growth_parity.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/codegen/list_growth_parity.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/list_growth_parity${_exe_ext}
    "-DEXTRA_FLAGS=-O1;--check-leaks;--arc-guard"
    -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_case.cmake)
set_tests_properties(case_list_growth_parity PROPERTIES TIMEOUT 600
  LABELS "full;standard")
add_test(NAME case_arc_neutral_recursion_parity
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
    -DZANC2_RT=${CMAKE_BINARY_DIR}/zanc2_zanrt_core${CMAKE_C_OUTPUT_EXTENSION}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/codegen/arc_neutral_recursion_parity.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/codegen/arc_neutral_recursion_parity.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/arc_neutral_recursion_parity${_exe_ext}
    "-DEXTRA_FLAGS=-O1;--check-leaks;--arc-guard"
    -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_case.cmake)
set_tests_properties(case_arc_neutral_recursion_parity PROPERTIES TIMEOUT 600
  LABELS "full;standard")
add_test(NAME case_common_paths_parity
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
    -DZANC2_RT=${CMAKE_BINARY_DIR}/zanc2_zanrt_core${CMAKE_C_OUTPUT_EXTENSION}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/codegen/common_paths_parity.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/codegen/common_paths_parity.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/common_paths_parity${_exe_ext}
    "-DEXTRA_FLAGS=-O1;--check-leaks;--arc-guard"
    -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_case.cmake)
set_tests_properties(case_common_paths_parity PROPERTIES TIMEOUT 600
  LABELS "full;standard")
add_test(NAME case_arc_eh_fast_paths
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
    -DZANC2_RT=${CMAKE_BINARY_DIR}/zanc2_zanrt_core${CMAKE_C_OUTPUT_EXTENSION}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/codegen/arc_eh_fast_paths.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/codegen/arc_eh_fast_paths.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/arc_eh_fast_paths${_exe_ext}
    "-DEXTRA_FLAGS=-O1;--check-leaks;--arc-guard"
    -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_case.cmake)
set_tests_properties(case_arc_eh_fast_paths PROPERTIES TIMEOUT 600
  LABELS "full;standard")
add_test(NAME case_atomic_release_free
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
    -DZANC2_RT=${CMAKE_BINARY_DIR}/zanc2_zanrt_core${CMAKE_C_OUTPUT_EXTENSION}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/codegen/atomic_release_free.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/codegen/atomic_release_free.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/atomic_release_free${_exe_ext}
    "-DEXTRA_FLAGS=-O1;--check-leaks;--arc-guard"
    -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_case.cmake)
set_tests_properties(case_atomic_release_free PROPERTIES TIMEOUT 600
  LABELS "full;standard")
add_test(NAME case_string_array_rc_fast
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
    -DZANC2_RT=${CMAKE_BINARY_DIR}/zanc2_zanrt_core${CMAKE_C_OUTPUT_EXTENSION}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/codegen/string_array_rc_fast.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/codegen/string_array_rc_fast.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/string_array_rc_fast${_exe_ext}
    "-DEXTRA_FLAGS=-O1;--check-leaks;--arc-guard"
    -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_case.cmake)
set_tests_properties(case_string_array_rc_fast PROPERTIES TIMEOUT 600
  LABELS "full;standard")
add_test(NAME case_selfhost_parity_r14
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
    -DZANC2_RT=${CMAKE_BINARY_DIR}/zanc2_zanrt_core${CMAKE_C_OUTPUT_EXTENSION}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/codegen/selfhost_parity_r14.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/codegen/selfhost_parity_r14.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/selfhost_parity_r14${_exe_ext}
    "-DEXTRA_FLAGS=-O1;--check-leaks;--arc-guard"
    -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_case.cmake)
set_tests_properties(case_selfhost_parity_r14 PROPERTIES TIMEOUT 600
  LABELS "full;standard")

# zanc2 round-15 parity: AsSpan temps, switch-guard temps/scrutinee/bindings, async delegate
# results, async Main draining spawned tasks, task-tree retire under the arc-guard quarantine.
add_test(NAME case_selfhost_parity_r15
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
    -DZANC2_RT=${CMAKE_BINARY_DIR}/zanc2_zanrt_core${CMAKE_C_OUTPUT_EXTENSION}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/codegen/selfhost_parity_r15.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/codegen/selfhost_parity_r15.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/selfhost_parity_r15${_exe_ext}
    "-DEXTRA_FLAGS=-O1;--check-leaks;--arc-guard"
    -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_case.cmake)
set_tests_properties(case_selfhost_parity_r15 PROPERTIES TIMEOUT 600
  LABELS "full;standard")

# Async exception paths: owned locals/temps/cells released when a call or a faulted await
# throws in an async body, pending return values discarded by finally transfers, receiver
# evaluated before arguments, async iterators + await foreach, Result `?` propagation.
add_test(NAME case_async_eh_cleanup_parity
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
    -DZANC2_RT=${CMAKE_BINARY_DIR}/zanc2_zanrt_core${CMAKE_C_OUTPUT_EXTENSION}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/codegen/async_eh_cleanup_parity.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/codegen/async_eh_cleanup_parity.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/async_eh_cleanup_parity${_exe_ext}
    "-DEXTRA_FLAGS=-O1;--check-leaks;--arc-guard"
    -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_case.cmake)
set_tests_properties(case_async_eh_cleanup_parity PROPERTIES TIMEOUT 600
  LABELS "full;standard")

# Native C++ exceptions crossing Zan frames (Itanium ABI targets): every [DllImport] call
# outside the C runtime is an invoke whose landing pad turns the foreign exception into a
# pending Zan exception — finally runs, typed catch skips it, bare catch takes it.
if(NOT WIN32)
add_test(NAME case_zanc2_eh_native_foreign_frames
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
    -DZANC2_RT=${CMAKE_BINARY_DIR}/zanc2_zanrt_core${CMAKE_C_OUTPUT_EXTENSION}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/conformance/eh_native_foreign_frames.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/eh_native_foreign_frames.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/zanc2_eh_native_foreign_frames${_exe_ext}
    "-DEXTRA_FLAGS=-O1;--check-leaks"
    -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_case.cmake)
set_tests_properties(case_zanc2_eh_native_foreign_frames PROPERTIES TIMEOUT 600
  LABELS "full;standard")
endif()

# String ==/!= null-as-empty parity with Stage0 (ops_binary.c emit_str_nonnull):
# two string values compare null as ""; a `null` literal operand stays an identity test.
add_test(NAME case_str_value_eq_null
  COMMAND ${CMAKE_COMMAND}
    -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
    -DZANC2_RT=${CMAKE_BINARY_DIR}/zanc2_zanrt_core${CMAKE_C_OUTPUT_EXTENSION}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/codegen/str_value_eq_null.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/codegen/str_value_eq_null.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/str_value_eq_null${_exe_ext}
    -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_case.cmake)
set_tests_properties(case_str_value_eq_null PROPERTIES TIMEOUT 600
  LABELS "full;standard")

add_test(NAME package_install_mvc
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/packages/Zan.Mvc
    -DWORK=${CMAKE_BINARY_DIR}/package_install_mvc
    -P ${CMAKE_SOURCE_DIR}/tests/run_package_install_mvc.cmake)
set_tests_properties(package_install_mvc PROPERTIES TIMEOUT 360
  LABELS "full;standard;smoke")

add_test(NAME policy_external_target
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/server_mvc/external_policy.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/server_mvc/external_policy.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/policy_external_target${_exe_ext}
    -DSTDLIB_STAMP=${_stdlib_stamp}
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
set_tests_properties(policy_external_target PROPERTIES TIMEOUT 120)

add_test(NAME policy_http_client
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/server_mvc/http_client_policy.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/server_mvc/http_client_policy.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/policy_http_client${_exe_ext}
    -DSTDLIB_STAMP=${_stdlib_stamp}
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
set_tests_properties(policy_http_client PROPERTIES TIMEOUT 120)

add_test(NAME policy_sse_sink
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/server_mvc/sse_sink_policy.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/server_mvc/sse_sink_policy.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/policy_sse_sink${_exe_ext}
    -DSTDLIB_STAMP=${_stdlib_stamp}
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
set_tests_properties(policy_sse_sink PROPERTIES TIMEOUT 120)

add_test(NAME policy_http_media
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/server_mvc/http_media_policy.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/server_mvc/http_media_policy.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/policy_http_media${_exe_ext}
    -DSTDLIB_STAMP=${_stdlib_stamp}
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
set_tests_properties(policy_http_media PROPERTIES TIMEOUT 120)

# SDK clients must expose one policy injection surface across MP, Work, V2,
# and legacy media/payment paths; this smoke stays offline and avoids generated
# API network calls.
add_test(NAME policy_sdk_wechat
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/sdk/wechat_policy.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/sdk/wechat_policy.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/policy_sdk_wechat${_exe_ext}
    -DSTDLIB_STAMP=${_stdlib_stamp}
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
set_tests_properties(policy_sdk_wechat PROPERTIES TIMEOUT 120)


# Gui cases used to pass --driver-dir at the C zan_gui build output; the GUI
# runtime is pure Zan now, so both spellings stay empty (kept so call sites
# that append them need no change).
set(_gui_driver_args "")
set(_gui_driver_tail "")

# GPU 后端文字回归：macOS CoreText 文字曾绕过后端直写 CPU 像素，Auto(GL)
# 下整片空白。文字后再做一次 GPU 绘制并回读，CPU/GPU 两种后端都要见字。
add_test(NAME conformance_gui_text_gpu_backend
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_conformance_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/text_gpu_backend_test.zan
    "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_text_gpu_backend.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_text_gpu_backend${_conformance_suffix}${_exe_ext}
    -DSTDLIB_STAMP=${_stdlib_stamp}
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
set_tests_properties(conformance_gui_text_gpu_backend PROPERTIES
    TIMEOUT 240 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}")

# GPU 嵌入换设备：macOS arm64 默认 Metal，嵌入方要裸 GL 函数表时宿主整体换到 GL 设备，
# 换前所画随表面同步保住、换后继续绘制照常（此前 Metal 上 TryGpuBegin 直接失败）。
add_test(NAME conformance_gui_gpu_embed_switch
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_conformance_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/gpu_embed_switch_test.zan
    "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_gpu_embed_switch.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_gpu_embed_switch${_exe_ext}
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
set_tests_properties(conformance_gui_gpu_embed_switch PROPERTIES
    TIMEOUT 240 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}")

# CSS filter：颜色矩阵类函数与 drop-shadow 经 Canvas 图层生效（CPU 为参考），GPU（Metal / GL）
# 与 CPU 整幅对比在容差内；样式表 filter 经 Control 图层落到像素。
add_test(NAME conformance_gui_css_filter
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_conformance_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/css_filter_test.zan
    "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_css_filter.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_css_filter${_exe_ext}
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
set_tests_properties(conformance_gui_css_filter PROPERTIES
    TIMEOUT 240 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}")

# GSUB 最小整形：emoji ZWJ/旗帜/肤色连字、扩展查找、阿拉伯连写形与 lam-alef 连字。
add_test(NAME conformance_gui_gsub_shaping
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_conformance_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/gsub_shaping_test.zan
    "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_gsub_shaping.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_gsub_shaping${_exe_ext}
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
set_tests_properties(conformance_gui_gsub_shaping PROPERTIES
    TIMEOUT 240 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}")

# UAX #9 行内双向子集：类别、W/N/I/L1 层级、视觉序与行内 X 重排。
add_test(NAME conformance_gui_bidi
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_conformance_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/bidi_test.zan
    "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_bidi.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_bidi${_exe_ext}
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
set_tests_properties(conformance_gui_bidi PROPERTIES
    TIMEOUT 240 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}")

# 文字质量：4 档水平亚像素定位、覆盖率伽马/对比度查表、小字号 x 高度微调、CPU/GPU 文字像素 ±1。
add_test(NAME conformance_gui_text_quality
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_conformance_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/text_quality_test.zan
    "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_text_quality.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_text_quality${_exe_ext}
    -DSTDLIB_STAMP=${_stdlib_stamp}
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
set_tests_properties(conformance_gui_text_quality PROPERTIES
    TIMEOUT 240 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}")

# 渲染性能缓存回归：局部重绘默认开、文字串/字形 LRU/缩放图/模糊缓存只省时不改像素，
# CPU 内层整数优化逐位不变，GPU 局部回读与整幅回读一致、半透明目标与 CPU 一致。
add_test(NAME conformance_gui_render_perf_caches
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_conformance_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/render_perf_caches_test.zan
    "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_render_perf_caches.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_render_perf_caches${_exe_ext}
    -DSTDLIB_STAMP=${_stdlib_stamp}
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
set_tests_properties(conformance_gui_render_perf_caches PROPERTIES
    TIMEOUT 240 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}")
# 矢量绘图回归：浮点几何/仿射变换/贝塞尔/非零奇偶/描边端帽连接虚线/多色标线性、径向、锥形渐变/
# 四角圆角/路径裁剪/九宫格 + GPOS 字距 + 真粗体；GPU 后端整幅与 CPU 逐像素一致。
add_test(NAME conformance_gui_vector_draw
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_conformance_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/vector_draw_test.zan
    "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_vector_draw.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_vector_draw${_conformance_suffix}${_exe_ext}
    -DSTDLIB_STAMP=${_stdlib_stamp}
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
set_tests_properties(conformance_gui_vector_draw PROPERTIES
    TIMEOUT 240 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}")
# 旧整数图元随 Canvas 变换：无变换逐像素不变；整数平移 = 偏移绘制；缩放/旋转经暂存表面按图像画刷合成，
# 旋转下的矩形裁剪走路径裁剪。
add_test(NAME conformance_gui_canvas_legacy_transform
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_conformance_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/canvas_legacy_transform_test.zan
    "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_canvas_legacy_transform.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_canvas_legacy_transform${_exe_ext}
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
set_tests_properties(conformance_gui_canvas_legacy_transform PROPERTIES
    TIMEOUT 240 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}")
# 高 DPI 渲染热点回归：阴影内部常量段/常量色混合复用与逐像素求值逐位一致；大半径模糊降采样
# 后纯色区保值、阶跃边缘对称单调；GL A8 字形图集写满就地扩到 4096² 后字形不变。
add_test(NAME conformance_gui_hidpi_render
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_conformance_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/hidpi_render_test.zan
    "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_hidpi_render.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_hidpi_render${_exe_ext}
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
set_tests_properties(conformance_gui_hidpi_render PROPERTIES
    TIMEOUT 240 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}")
# 帧剖析器：GuiFrameProfiler 经 App 开帧/上屏/收帧时间戳记录每帧渲染与上屏微秒耗时、刷新率预算、日志汇总。
add_test(NAME conformance_gui_frame_profiler
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_conformance_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/frame_profiler_test.zan
    "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_frame_profiler.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_frame_profiler${_exe_ext}
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
set_tests_properties(conformance_gui_frame_profiler PROPERTIES
    TIMEOUT 240 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}")
# 1,000+ 控件帧耗与增量布局缓存门禁（B-ID244 ⑤）：稳态宿主复用 + 单控件更新命中节点缓存。
add_test(NAME conformance_gui_frame_budget_1000
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_conformance_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/frame_budget_1000_test.zan
    "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_frame_budget_1000.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_frame_budget_1000${_exe_ext}
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
set_tests_properties(conformance_gui_frame_budget_1000 PROPERTIES
    TIMEOUT 240 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}")
# ListView 未定高时按画布裁剪只画可见行；Canvas.IsRectInClip 同时按画布边界判可见。
add_test(NAME conformance_gui_listview_clip_cull
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_conformance_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/listview_clip_cull_test.zan
    "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_listview_clip_cull.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_listview_clip_cull${_exe_ext}
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
set_tests_properties(conformance_gui_listview_clip_cull PROPERTIES
    TIMEOUT 240 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}")
# 纯滚动/悬停输入沿用上一帧布局（离屏连续会话 Form.KeepOffscreenHost）与滚动容器绘制裁剪：逐步像素与整树重排对照一致。
add_test(NAME conformance_gui_scroll_layout_reuse
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_conformance_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/scroll_layout_reuse_test.zan
    "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_scroll_layout_reuse.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_scroll_layout_reuse${_exe_ext}
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
set_tests_properties(conformance_gui_scroll_layout_reuse PROPERTIES
    TIMEOUT 240 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}")
# 大数据 2D 组件逐帧开销：10 万行 DataTable（兼容源）帧耗时与 1 千行同量级、表头全选状态随选择即时正确；
# 10 万点折线 sampling/progressive 像素列抽稀与逐点画像素一致、带标签时只处理保留点（计时同进程两两对比）。
add_test(NAME conformance_gui_large_data_render
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_conformance_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/large_data_render_test.zan
    "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_large_data_render.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_large_data_render${_exe_ext}
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
set_tests_properties(conformance_gui_large_data_render PROPERTIES
    TIMEOUT 240 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}")
# Gui.Keymap：按键串解析、上下文谓词、优先级（深度/后加/解绑）、Zed 格式 JSON、焦点链捕获/冒泡、和弦超时、
# 文本控件标准编辑快捷键经键位表派发（离屏 App）。
add_test(NAME conformance_gui_keymap
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_conformance_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/keymap_test.zan
    "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_keymap.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_keymap${_exe_ext}
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
set_tests_properties(conformance_gui_keymap PROPERTIES
    TIMEOUT 240 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}")
# Gui.Accessibility：控件树 → 无障碍树（角色/名称/值/状态/边界/动作），动作回写控件（离屏 App）。
add_test(NAME conformance_gui_accessibility_tree
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_conformance_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/accessibility_tree_test.zan
    "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_accessibility_tree.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_accessibility_tree${_exe_ext}
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
set_tests_properties(conformance_gui_accessibility_tree PROPERTIES
    TIMEOUT 240 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}")
# Windows UI Automation 提供者逻辑（替身 IUiaNative，任意平台）：WM_GETOBJECT、QueryInterface、导航、属性、
# Invoke/Toggle/Value/SelectionItem/Selection/RangeValue 模式、命中测试与焦点、作废与引用计数、事件。
add_test(NAME conformance_gui_uia_provider
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_conformance_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/uia_provider_test.zan
    "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_uia_provider.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_uia_provider${_exe_ext}
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
set_tests_properties(conformance_gui_uia_provider PROPERTIES
    TIMEOUT 240 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}")

# 标记 p/h1–h6（Typography）正文在 items：须经 AddDocumentText 接上，
# 否则标题/段落整段空白；label/button 正文不得重复。
add_test(NAME conformance_gui_markup_typography_text
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_conformance_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/markup_typography_text_test.zan
    "-DZANC_ARGS=--auto-stdlib"
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_markup_typography_text.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_markup_typography_text${_exe_ext}
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
set_tests_properties(conformance_gui_markup_typography_text PROPERTIES
    TIMEOUT 240 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}")

# CSS color: inherit/unset = 未声明（沿用父级）；曾解析成全透明且记为已声明，
# `button label { color: inherit }` 让游戏 HUD 按钮文字整片隐形。
add_test(NAME conformance_gui_css_color_inherit
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_conformance_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/css_color_inherit_test.zan
    "-DZANC_ARGS=--auto-stdlib"
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_css_color_inherit.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_css_color_inherit${_exe_ext}
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
set_tests_properties(conformance_gui_css_color_inherit PROPERTIES
    TIMEOUT 240 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}")

# 圆形/大圆角定宽按钮：圆角安全内边距（3/4 半径）曾把内容区挤到 1/4 宽，
# 单字图标与两位数字被裁成空白；留白必须让位给内容的首选宽度。
add_test(NAME conformance_gui_button_round_caption
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_conformance_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/button_round_caption_test.zan
    "-DZANC_ARGS=--auto-stdlib"
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_button_round_caption.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_button_round_caption${_exe_ext}
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
set_tests_properties(conformance_gui_button_round_caption PROPERTIES
    TIMEOUT 240 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}")

# Render3D GPU 路径上下方向：视线上方的方块必须落在画面上半部。3D 顶点着色器
# 曾对 clip.y 取反（误把画布 FBO 当顶朝下），整幅 3D 世界上下颠倒而 HUD 正常。
# 无 GPU 后端时测试自身记 SKIP（stderr），golden 不变。
add_test(NAME conformance_gui_render3d_orientation
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_conformance_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/render3d_orientation_test.zan
    "-DZANC_ARGS=--auto-stdlib;--package-project;${CMAKE_SOURCE_DIR};--subsystem;console${_gui_driver_tail}"
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_render3d_orientation.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_render3d_orientation${_exe_ext}
    -DWORKDIR=${CMAKE_SOURCE_DIR}
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
set_tests_properties(conformance_gui_render3d_orientation PROPERTIES
    TIMEOUT 240 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}")

set(_cw_publish_doc "${CMAKE_SOURCE_DIR}/tests/gui/cwpublish")
set(_cw_publish_cwd "${CMAKE_BINARY_DIR}/cases/cwpublish_cwd")
file(MAKE_DIRECTORY "${_cw_publish_cwd}")
add_test(NAME conformance_gui_cw_publish_handlers
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_conformance_compiler}
    -DSRC=${_cw_publish_doc}/cwpublish_test.zan
    "-DZANC_ARGS=--auto-stdlib;--publish;--subsystem;console;--embed;${_cw_publish_doc}/src/PubCw.html=publish-fixture/child/PubCw.html${_gui_driver_tail}"
    -DEXPECTED=${_cw_publish_doc}/cwpublish.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_cw_publish_handlers${_exe_ext}
    -DWORKDIR=${_cw_publish_cwd}
    -DSTDLIB_STAMP=${_stdlib_stamp}
    -DINPUT_DEPENDS=${_cw_publish_doc}/src/PubCw.html
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
set_tests_properties(conformance_gui_cw_publish_handlers PROPERTIES
    TIMEOUT 240 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}")

set(_explicit_gui_doc "${CMAKE_SOURCE_DIR}/tests/gui/form_explicit_publish")
set(_explicit_gui_cwd "${CMAKE_BINARY_DIR}/cases/form_explicit_publish_cwd")
file(MAKE_DIRECTORY "${_explicit_gui_cwd}")
add_test(NAME conformance_gui_form_explicit_publish
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_conformance_compiler}
    -DSRC=${_explicit_gui_doc}/Program.zan
    "-DZANC_ARGS=--auto-stdlib;--publish;--subsystem;console;--embed;${_explicit_gui_doc}/main.html=publish-fixture/views/editor.html;--embed;${_explicit_gui_doc}/actions.html=publish-fixture/fragments/actions.html${_gui_driver_tail}"
    -DEXPECTED=${_explicit_gui_doc}/publish.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_form_explicit_publish${_exe_ext}
    -DWORKDIR=${_explicit_gui_cwd}
    -DSTDLIB_STAMP=${_stdlib_stamp}
    "-DINPUT_DEPENDS=${_explicit_gui_doc}/main.html;${_explicit_gui_doc}/actions.html"
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
set_tests_properties(conformance_gui_form_explicit_publish PROPERTIES
    TIMEOUT 240 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}")

set(_static_gui_doc "${CMAKE_SOURCE_DIR}/tests/gui/form_static_publish")
set(_static_gui_cwd "${CMAKE_BINARY_DIR}/cases/form_static_publish_cwd")
file(MAKE_DIRECTORY "${_static_gui_cwd}")
add_test(NAME conformance_gui_form_static_publish
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_conformance_compiler}
    -DSRC=${_static_gui_doc}/Program.zan
    "-DZANC_ARGS=--auto-stdlib;--publish;--subsystem;console;--embed;${_static_gui_doc}/window.html=static-fixture/views/window.html;--embed;${_static_gui_doc}/actions.html=static-fixture/fragments/actions.html;--embed;${_static_gui_doc}/bound.html=static-fixture/bound.html${_gui_driver_tail}"
    -DEXPECTED=${_static_gui_doc}/publish.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_form_static_publish${_exe_ext}
    -DWORKDIR=${_static_gui_cwd}
    -DSTDLIB_STAMP=${_stdlib_stamp}
    "-DINPUT_DEPENDS=${_static_gui_doc}/window.html;${_static_gui_doc}/actions.html;${_static_gui_doc}/bound.html"
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
set_tests_properties(conformance_gui_form_static_publish PROPERTIES
    TIMEOUT 240 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}")

# --driver-dir redirects the lookup of *every* driver the case links, so a case
# that also needs another module's driver (Gui.Component.CefBrowser ships its
# own) stays on the bundled directories.
function(zan_uses_gui_driver _src _out)
  file(READ ${_src} _text)
  if(_text MATCHES "using (Zan\\.)?Gui[.;]"
     AND NOT _text MATCHES "using (Zan\\.)?Gui\\.(Cef|Component\\.CefBrowser)")
    set(${_out} TRUE PARENT_SCOPE)
  else()
    set(${_out} FALSE PARENT_SCOPE)
  endif()
endfunction()

# 用例不走通用 glob 的名字（各自有专属 harness）。这份名单是 glob 跳过逻辑
# 与"基准文件存在性"守卫的共同真相源：少一处同步，守卫就会误报或漏报。
set(_conf_skip_cases arc_net_publish embed_compress embed_rodata publish_design_embed shard_deep_refl shard_struct_field
  # B-ID98 OOM 注入直钉：必须带 ZAN_OOM_INJECT_SITE 环境变量才有意义，
  # 走 run_oom_case.cmake 单独注册（无注入裸跑会让 monitor fatal 用例
  # 正常结束而 golden 期待的是 fatal 空输出）。
  oom_monitor_fatal oom_timer_delay oom_co_queue_grow
  # B-ID113 stdout 二进制模式钉子：通用 harness 做 CRLF 归一化，恰是本钉
  # 要抓的东西——走 run_stdout_binary.cmake 字节级比对单独注册。
  stdio_binary_mode
  # B-ID76 --checked 全局开关钉：同一源注册两条（默认面走 glob 会撞名），
  # flag 面必须带 --checked 编译——下方手动 add_test。
  checked_arith_global
  # The dedicated wrapper preserves a 45-second watchdog around compile/run.
  process_capture_timeout)

# The witness uses class destructors, which are supported by the pure Zan compiler.
list(APPEND _conf_skip_cases generic_base_storage_arc)
add_test(NAME case_generic_base_storage_arc
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_stage2_exe}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/conformance/generic_base_storage_arc.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/generic_base_storage_arc.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/generic_base_storage_arc${_exe_ext}
    -DSTDLIB_STAMP=${_stdlib_stamp}
    -DZANC_ARGS=--auto-stdlib
    -P ${CMAKE_SOURCE_DIR}/tests/run_case_modes.cmake)
set_tests_properties(case_generic_base_storage_arc PROPERTIES TIMEOUT 180 LABELS stage2)

add_test(NAME case_process_capture_timeout
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DBUILD_DIR=${CMAKE_BINARY_DIR}
    -DSTDLIB_STAMP=${_stdlib_stamp}
    -P ${CMAKE_SOURCE_DIR}/tests/run_process_capture_timeout.cmake)
set_tests_properties(case_process_capture_timeout PROPERTIES
  RESOURCE_LOCK src_process_capture_timeout TIMEOUT 60)

# 已知会漏的用例：泄漏是**既有的**（stdlib 层的 ARC 欠账，见 TASKS.md A495），
# 旧世界里它们只红在 full 档的 leakcheck 孪生档上——那条档是发布门控，没人
# 常规跑，于是泄漏一直藏着没人看见。合并成一条后泄漏结论进了 standard 档，
# 所以按仓库既有机制（孪生档的 WILL_FAIL）登记成"预期泄漏"：泄漏报告必须
# 出现，修好了就翻红提醒把它从名单里拿掉。
set(_known_leaky
  closure_cycle_warning
)
# golden 必须取未插桩普通版的用例：泄漏报告打在 stdout 上，插桩版多一行报告
# 就比不过 golden（已知会漏的那八条 + arc_leak_site_label），另有插桩自己会改
# 输出的（它量的是进程内存，插桩的记账把它测的东西搅了——A495 的
# array_local_free；atomicint_arc_cell / index_temp_container_release 数 fast-alloc
# slab，--arc-guard 把释放块永久隔离，slab 必然增长——macOS 现在也链 rt_mem）。
set(_plain_golden ${_known_leaky} array_local_free arc_leak_site_label
  atomicint_arc_cell index_temp_container_release)

# Native ABI fixture deliberately supplies its own descriptors/headers, outside
# leak-site registration. Keep one uninstrumented binary and a precise verdict.
list(APPEND _conf_skip_cases arc_deferred_stack)
if(WIN32)
  # Foreign C++ __cxa_throw invoke pads require Itanium EH (disabled on Windows targets).
  list(APPEND _conf_skip_cases eh_native_foreign_frames)
endif()

set(_stage2_smoke_cases case_async_cancel case_generic_constraints)
# These GUI cases also use the conformance compiler selection above.
list(APPEND _stage2_conformance_tests
  conformance_gui_vector_draw conformance_gui_text_gpu_backend
  conformance_gui_chart_calendar conformance_gui_strongfor)
foreach(_src ${_conf_srcs})
  get_filename_component(_name ${_src} NAME_WE)
  # arc_net_publish has a hand-written harness (run_arcnet.cmake: --publish
  # plus the net-silence contract) and embed_compress its own
  # (run_embed_compress.cmake: --embed baking plus a clean-directory run).
  # Both are registered further down, and a glob entry would collide with
  # them.
  if(_name IN_LIST _conf_skip_cases)
    continue()
  endif()
  zan_uses_gui_driver(${_src} _needs_gui_driver)
  set(_expected ${CMAKE_SOURCE_DIR}/tests/conformance/${_name}.out)
  # A case that keeps an object alive on purpose needs the leak report to
  # name its site -- and the report goes to stdout, so such a case takes its
  # golden from an uninstrumented build (PLAIN_OUT_EXE) and the instrumented
  # run only supplies the leak verdict.
  set(_expect_leak_site "")
  set(_expect_leak "")
  set(_plain_out_exe "")
  set(_plain_args "")
  set(_plain_args_set FALSE)
  # 泄漏报告打在 stdout 上：这几条用例的 golden 只能取未插桩的普通版。
  if(_name IN_LIST _plain_golden)
    set(_plain_out_exe ${CMAKE_BINARY_DIR}/cases/case_plain_${_name}${_conformance_suffix}${_exe_ext})
  endif()
  # 已知会漏的用例：泄漏结论反过来判（必须有报告）。
  if(_name IN_LIST _known_leaky)
    set(_expect_leak TRUE)
  endif()
  if(_name STREQUAL "web_app_dispatch_identity")
    set(_extra_args
      "${CMAKE_SOURCE_DIR}/tests/conformance/web_app_dispatch_identity/site.zan;${CMAKE_SOURCE_DIR}/tests/conformance/web_app_dispatch_identity/api.zan;${CMAKE_SOURCE_DIR}/tests/conformance/web_app_dispatch_identity/before.zan;--auto-stdlib")
  elseif(_name STREQUAL "zip_crc32_checked")
    set(_extra_args "--auto-stdlib;--checked;--strict-runtime")
  elseif(_name STREQUAL "task_handle_recovery")
    set(_extra_args "--auto-stdlib;--runtime-from-source;--checked;--strict-runtime")
  elseif(_name STREQUAL "object_throw_recovery")
    set(_extra_args "--auto-stdlib;--strict-throws;--strict-parse;--deny-warnings")
  elseif(_name STREQUAL "arithmetic_handler_recovery")
    set(_extra_args "--auto-stdlib;--strict-arithmetic;--strict-runtime")
  elseif(_name STREQUAL "callback_input_recovery")
    set(_extra_args "--auto-stdlib;--strict-parse;--strict-throws;--strict-runtime;--deny-warnings")
  elseif(_name STREQUAL "task_background_recovery")
    set(_extra_args "--auto-stdlib;--publish;--check-leaks;--arc-guard;--strict-runtime")
  elseif(_name STREQUAL "task_callback_recovery")
    set(_extra_args "--auto-stdlib;--strict-tasks;--strict-parse;--strict-throws;--strict-runtime;--deny-warnings")
  elseif(_name STREQUAL "server_collab_db")
    set(_collab "${CMAKE_SOURCE_DIR}/templates/server/server-collab/src/Modules")
    set(_extra_args "--auto-stdlib" "--publish" "--strict-runtime"
      "${_collab}/Crm/Dao/Crm/CrmCustomerDao.zan" "${_collab}/Crm/Model/Crm/CrmCustomer.zan"
      "${_collab}/Oa/Dao/Oa/OaAttachUsageDao.zan" "${_collab}/Oa/Model/Oa/OaAttachUsage.zan")
  elseif(_name STREQUAL "server_mvc_timezone")
    set(_extra_args
      "${CMAKE_SOURCE_DIR}/packages/Zan.Mvc/src/Zan/Mvc/Fmt.zan")
  elseif(_name STREQUAL "security_cryptography_suite")
    file(GLOB _sec_crypto_srcs "${CMAKE_SOURCE_DIR}/packages/Zan.Security/src/Zan/Security/Cryptography/*.zan")
    set(_extra_args "${_sec_crypto_srcs};--auto-stdlib")
  elseif(_name STREQUAL "web3_foundation_suite")
    file(GLOB_RECURSE _web3_srcs "${CMAKE_SOURCE_DIR}/packages/Zan.Web3/src/*.zan")
    file(GLOB _sec_crypto_srcs "${CMAKE_SOURCE_DIR}/packages/Zan.Security/src/Zan/Security/Cryptography/*.zan")
    set(_extra_args "${_web3_srcs};${_sec_crypto_srcs};--auto-stdlib")
  elseif(_name STREQUAL "crypto_sm4_kat")
    # B-ID85 钉子：GB/T 32907 KAT 压两轨——EncryptBlock 走纯 Zan 恒定时间
    # S 盒，EncryptCbc 走运行时原生路径；Zan.Security 源显式参编。
    file(GLOB _sec_crypto_srcs "${CMAKE_SOURCE_DIR}/packages/Zan.Security/src/Zan/Security/Cryptography/*.zan")
    set(_extra_args "${_sec_crypto_srcs};--auto-stdlib")
  elseif(_name STREQUAL "ns_conflict_generic_arity")
    # The case needs a same-simple-name delegate in a second namespace so
    # nsresolve sees the cross-namespace collision it locks in.
    set(_extra_args
      "${CMAKE_SOURCE_DIR}/tests/conformance/helpers/ns_conflict_other_action.zan")
  elseif(_name STREQUAL "overload_lambda_target")
    # The target delegate overload lives in another file (partial class
    # merged across files) while the call site declares the other overload
    # itself -- the shape where a lambda argument used to tie every
    # candidate and the resolution degraded to "first same-name method".
    set(_extra_args
      "${CMAKE_SOURCE_DIR}/tests/conformance/helpers/overload_lambda_target_other.zan")
  elseif(_name STREQUAL "file_embed_bytes")
    # The case reads its fixtures back through the embedded-resource API;
    # they are registered under "assets/..." via --embed.
    set(_extra_args
      "--embed;${CMAKE_SOURCE_DIR}/tests/conformance/embed_assets=assets")
  elseif(_name STREQUAL "file_embed_subdir")
    # Same shape as file_embed_bytes, but the embedded tree holds ONLY a
    # subdirectory (no loose files at the spec root): with the skin-pack
    # filter wrongly applied to every spec this spec walked to zero files
    # and the build failed with a false "matched no readable file".
    # The embed root is "embedfx", not "assets": the case runs with the
    # repo root as CWD, where a real assets/ (brand assets) exists, and
    # Directory enumeration merges disk dirs with embedded ones on
    # purpose -- "assets" would count both and fail the case.
    set(_extra_args
      "--embed;${CMAKE_SOURCE_DIR}/tests/conformance/embed_subdir_assets=embedfx")
  elseif(_name STREQUAL "game_cdraw_blit_src")
    # 夹具是一张 4x4 PNG（四象限各一色），内嵌为 "cdrawfx/src.png"：
    # 盘上没有这个路径，用例走 File.ReadAllBytes 的内嵌兜底。用独立前缀
    # （不是 "assets"），免得与仓库根下真实的 assets/ 目录撞名。
    # 这个分支必须排在 _needs_gui_driver 前面——elseif 链互斥，--embed 与
    # GUI 驱动参数要一起给（tail 形式：空 list 元素会被 zanc 当成空参数）。
    set(_extra_args
      "--embed;${CMAKE_SOURCE_DIR}/tests/conformance/game_cdraw_blit_src_assets=cdrawfx${_gui_driver_tail}")
  elseif(_name STREQUAL "game_ckit_backdrop")
    # 夹具是一张 4x4 PNG（四象限各一色），内嵌为 "ckitfx/src.png"：
    # 盘上没有这个路径，用例走 File.ReadAllBytes 的内嵌兜底——File.Exists
    # 也带内嵌兜底，所以"素材缺失就跳过"那条守卫不会误伤内嵌夹具。
    # 同样必须排在 _needs_gui_driver 前面（elseif 链互斥，--embed 与 GUI
    # 驱动参数要一起给）。
    set(_extra_args
      "--embed;${CMAKE_SOURCE_DIR}/tests/conformance/game_ckit_backdrop_assets=ckitfx${_gui_driver_tail}")
  elseif(_name STREQUAL "game_ckit_slice")
    # 九宫格夹具是 20x20 PNG（四角 2x2 异色 + 中央 12x12 青 + 边条紫），
    # 内嵌为 "ckitslicefx/src.png"：盘上没有这个路径，用例走 File.ReadAllBytes
    # 的内嵌兜底。必须排在 _needs_gui_driver 前面——elseif 链互斥，--embed 与
    # GUI 驱动参数要一起给（tail 形式：空 list 元素会被 zanc 当成空参数）。
    set(_extra_args
      "--embed;${CMAKE_SOURCE_DIR}/tests/conformance/game_ckit_slice_assets=ckitslicefx${_gui_driver_tail}")
  elseif(_name STREQUAL "arc_leak_site_label")
    # Pins leak-report site attribution (A64b): the case keeps one object
    # alive on purpose and asserts the report names THAT site's own
    # file:line. -g gives sites their (file, line) key; without it sites
    # would alias by shape onto the last same-shape allocation again.
    set(_extra_args "-g")
    # 站点是那个被有意保活的 Box 的分配点（`Box keep = new Box("keep")`），
    # 不是保活它的 Task.Spawn 调用点。5cba3586 删掉了用例顶部的模板注释，
    # 分配点从 20 行挪到 15 行——期望串跟着行号走，别写死成别的行。
    set(_expect_leak_site "arc_leak_site_label.zan:15:")
    # The leak report lands on stdout, so the golden has to come from a build
    # without the instruments -- see _plain_golden above. That build must also
    # drop -g: the golden was produced without it, and -g changes the report
    # shape (the site attribution is what -g buys).
    set(_plain_args "")
    set(_plain_args_set TRUE)
  elseif(_name STREQUAL "static_publish_tls_stub")
    # The case pins the Windows static-publish stub: DllImport libraries
    # (here ssl/crypto) that resolve to no archive and no shared DLL are
    # stubbed and dropped from the link line instead of failing the link.
    set(_extra_args
      "--publish;--link-mode;static;--driver-dir;${CMAKE_SOURCE_DIR}/tests/conformance/empty_driver_dir")
  elseif(_name STREQUAL "publish_reflect_ctor_demand_indirect_throw")
    set(_extra_args "--publish")
  elseif(_name MATCHES "^publish_reflect_(object_metadata|ctor_demand_(metadata|dynamic|transitive)|invoke_demand_(literal|dynamic)|signature_demand_(names|late)|compact_(members|ctor|sharing))$")
    # Exercise reflection metadata and callable demand under publish pruning.
    set(_extra_args "--publish;--no-check-leaks;--no-arc-guard")
  elseif(_name MATCHES "^publish_(reflect_(metadata_hook|field_hook)|interface_candidates)$")
    set(_extra_args "--publish;--no-check-leaks;--no-arc-guard")
  elseif(_name MATCHES "^gui_optional_features(_base)?$")
    set(_extra_args "--publish;--no-check-leaks;--no-arc-guard")
  elseif(_name MATCHES "^publish_static_init_demand(_reflect)?$")
    set(_extra_args "--publish")
  elseif(_name MATCHES "^publish_(dead_hook|shared_vtable|virtual_slot_demand|escape_tail_release)$")
    set(_extra_args "--publish;--no-check-leaks;--no-arc-guard")
  elseif(_name STREQUAL "reflect_publish_hook")
    # B-ID160/S1: On* lifecycle hook thunks are part of the publish contract;
    # pin this case to --publish so the hook baseline is verified for real.
    set(_extra_args "--publish;--no-check-leaks;--no-arc-guard")
  elseif(_name STREQUAL "publish_tls_bundle")
    # A --publish build of a Tls program verifies that the published exe starts
    # and hands back a usable TlsContext under native TLS without external dependencies.
    set(_extra_args "--publish")
  elseif(_name STREQUAL "common_json_ownership")
    file(GLOB _common_json_files "${CMAKE_SOURCE_DIR}/src/common/*.zan")
    set(_extra_args "${_common_json_files};--auto-stdlib;--no-packages;--check-leaks")
  elseif(_name STREQUAL "dap_mi_values")
    set(_mi_dir "${CMAKE_SOURCE_DIR}/src/dap")
    set(_extra_args "--auto-stdlib;--no-packages;--check-leaks")
    foreach(_mi_file MiParser MiRecord MiRecordKind MiValue MiField MiValueKind)
      list(APPEND _extra_args "${_mi_dir}/${_mi_file}.zan")
    endforeach()
  elseif(_name STREQUAL "runtime_generic_collection_identity")
    set(_extra_args "${CMAKE_SOURCE_DIR}/tests/conformance/helpers/runtime_generic_collection_identity_item.zan")
  elseif(_name STREQUAL "task_action_selected_public")
    set(_extra_args "${CMAKE_SOURCE_DIR}/tests/conformance/helpers/task_action_selected_public.zan")
  elseif(_name MATCHES "^(qualified_receiver_ns_tail|qualified_receiver_field_shadow|nested_type_shadows_import|ctor_initializer_collision)$")
    # The qualified receivers name a type declared in a second namespace
    # (one namespace per file), so the helper file carries it.
    set(_extra_args "${CMAKE_SOURCE_DIR}/tests/conformance/helpers/${_name}.zan")
  elseif(_name MATCHES "^(binding_custom_property_ir|binding_property_dispatch_ir|binding_property_generic_ir|debug_info_returnaddress)$")
    # Exercise property helpers and their caller debug-location isolation;
    # debug_info_returnaddress pins -g + ARC instruments past the verifier
    # (llvm.returnaddress must carry its overload suffix on LLVM >= 23).
    set(_extra_args "-g")
  elseif(_name STREQUAL "gc_cycle_detector")
    # The host runtime appends the source table. The runtime differential
    # runner still exercises the shared snapshot format without this define.
    set(_extra_args "-DHEAP_SNAPSHOT_SOURCES")
  elseif(_name STREQUAL "eh_native_exception_reclaim")
    # Measures steady-state RSS across exception iterations; --arc-guard quarantines freed slabs permanently.
    set(_extra_args "--no-arc-guard")
  elseif(_name STREQUAL "opt_arc_field_reload")
    set(_extra_args "--publish;-O1")
  elseif(_name STREQUAL "opt_constfold_branch_phi")
    # A595: the O1+ pass pipeline used to be silently skipped because constfold
    # left stale PHI incoming entries when folding a constant branch (invalid
    # module). Plain conformance runs at -O0 and never reaches that code, so
    # the folded-branch + string-length-probe shape must be pinned at -O1.
    set(_extra_args "-O1")
  elseif(_name MATCHES "^(input_number_(lifecycle|step_bounds)|collapse_lifecycle|child_window_callback_lifecycle)$")
    set(_extra_args "--auto-stdlib;--subsystem;console${_gui_driver_tail}")
  elseif(_needs_gui_driver)
    set(_extra_args "${_gui_driver_args}")
  else()
    set(_extra_args "")
  endif()
  if(_name STREQUAL "web_app_dispatch_identity")
    set(_run_args "${CMAKE_SOURCE_DIR}/tests/conformance/web_app_dispatch_identity/views")
  elseif(_name STREQUAL "environment_unicode_args")
    set(_run_args "中文;参数")
  elseif(_name STREQUAL "main_args")
    set(_run_args "alpha;beta gamma")
  else()
    set(_run_args "")
  endif()
  # The uninstrumented build that supplies the golden uses the same compile
  # arguments -- only the instruments are dropped. A case that needs different
  # ones says so (see arc_leak_site_label above).
  if(_plain_out_exe AND NOT _plain_args_set)
    set(_plain_args "${_extra_args}")
  endif()
  # One entry, one binary, three verdicts.
  #
  # The case used to be registered four times over -- conformance,
  # determinism, leakcheck, arcguard -- which meant three compiles (plain,
  # --check-leaks, --arc-guard) and three runs of the same program, and left
  # three executables behind for every case. The four lenses all read the
  # same program, so they now share one instrumented build and one run: the
  # instruments print nothing extra while the program is clean, so the
  # instrumented stdout is at once the golden comparison, the leak verdict
  # and the ARC verdict.
  #
  # --check-leaks tracks every rc-managed allocation and reports any object
  # still reachable at exit; --arc-guard stamps a freed object's refcount slot
  # with a marker instead of letting the block be recycled, and traps any
  # later retain/release that reaches it. The guard catches the one bug
  # class refcounting cannot notice on its own: a *missing* retain, where the
  # counts balance but a reference outlives its object -- the mirror image of
  # the leak checker's retain-without-release. This is why the pair earns its
  # runtime: the A53 heap corruption (an RC-managed parameter reassigned in
  # the callee released the caller's object) ran the plain conformance suite
  # to a bare STATUS_HEAP_CORRUPTION exit with no output, and in the field
  # showed up only as misordered `orderby` results. Under the guard the same
  # program names the fault: "retain through a stale reference (object was
  # freed: missing retain when stored)", with the object address and the
  # releasing site.
  #
  # A program and its siblings are built from the same source, so any
  # hardcoded listen port (e.g. the async networking conformance tests) is
  # shared between them. Serialize the runnable variants of one source via a
  # per-source resource lock so parallel ctest can't collide on that port.
  # TIMEOUT: a single case compiles in well under a second and runs in
  # milliseconds, so anything past two minutes is a hang (a coroutine parked on
  # a dead socket, a server that never stops). Without it ctest waits out its
  # 1500s default and one hung case alone costs 25 minutes.
  set(_case_strict_args "")
  set(_case_workdir_arg "")
  if(_name STREQUAL "gui_model_host" OR
     _name STREQUAL "child_window_callback_lifecycle" OR
     _name STREQUAL "delegate_argument_exception_owner" OR
     _name STREQUAL "conditional_delegate_argument_owner" OR
     _name STREQUAL "reflect_object_getter_ownership" OR
     _name STREQUAL "async_delegate_argument_owner" OR
     _name STREQUAL "call_receiver_method_group" OR
     _name STREQUAL "tabs_named_events" OR
     _name STREQUAL "pivot_source_lifetime" OR
     _name STREQUAL "list_removeat_owned_receiver" OR
     _name STREQUAL "retained_property_contract" OR
     _name STREQUAL "arc_implicit_property_receiver" OR
     _name STREQUAL "arc_callback_receiver_lifetime" OR
     _name STREQUAL "reflect_typeinfo" OR
     _name STREQUAL "reflect_members" OR
     _name STREQUAL "delegate_callee_exception_owner" OR
     _name STREQUAL "lambda_local_exception_cleanup" OR
     _name STREQUAL "closure_arg_throw_release" OR
     _name STREQUAL "substring_empty_exception_owner" OR
     _name STREQUAL "async_handler_slots" OR
     _name STREQUAL "async_handler_exit_depth" OR
     _name STREQUAL "async_catch_ownership_route" OR
     _name STREQUAL "generic_canon_gctx")
    set(_case_strict_args ";-g;--strict-runtime;--check-leaks;--arc-guard")
    set(_case_workdir_arg "-DWORKDIR=${CMAKE_SOURCE_DIR}")
  endif()
  set(_mvc_args "")
  if(_name STREQUAL "web_framework_dispatch")
    set(_mvc_args -DMVC_TOOL=${_mvc_tool} -DMVC_MODE=framework)
  elseif(_name MATCHES "^web_(api_docs|app_dispatch_identity|config_extensibility|controller_origin|list_protocol|menu_attrs|mvc_base_routes|typed_binding)$")
    set(_mvc_args -DMVC_TOOL=${_mvc_tool} -DMVC_MODE=app)
  endif()
  list(APPEND _stage2_conformance_tests case_${_name})
  add_test(NAME case_${_name}
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${_src}
      -DEXPECTED=${_expected}
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/case_${_name}${_conformance_suffix}${_exe_ext}
      ${_mvc_args}
      -DSTDLIB_STAMP=${_stdlib_stamp}
      "-DZANC_ARGS=${_extra_args}${_case_strict_args}"
      ${_case_workdir_arg}
      "-DRUN_ARGS=${_run_args}"
      "-DEXPECT_LEAK_SITE=${_expect_leak_site}"
      "-DEXPECT_LEAK=${_expect_leak}"
      "-DPLAIN_OUT_EXE=${_plain_out_exe}"
      "-DPLAIN_ZANC_ARGS=${_plain_args}"
      -P ${CMAKE_SOURCE_DIR}/tests/run_case_modes.cmake)
  set(_case_timeout 180)
  if(_name MATCHES "security_x509_ec" OR
     _name STREQUAL "web_framework_dispatch")
    # Framework dispatch emits the explicitly enabled MVC controller allowlist.
    set(_case_timeout 600)
  elseif(_name STREQUAL "gui_optional_features")
    set(_case_timeout 360)
  endif()
  set_tests_properties(case_${_name} PROPERTIES
    RESOURCE_LOCK src_${_name} TIMEOUT ${_case_timeout})
  if(_name STREQUAL "gui_model_host" OR
     _name STREQUAL "child_window_callback_lifecycle" OR
     _name STREQUAL "delegate_argument_exception_owner" OR
     _name STREQUAL "conditional_delegate_argument_owner" OR
     _name STREQUAL "reflect_object_getter_ownership" OR
     _name STREQUAL "async_delegate_argument_owner" OR
     _name STREQUAL "call_receiver_method_group" OR
     _name STREQUAL "tabs_named_events" OR
     _name STREQUAL "pivot_source_lifetime" OR
     _name STREQUAL "list_removeat_owned_receiver" OR
     _name STREQUAL "retained_property_contract" OR
     _name STREQUAL "arc_implicit_property_receiver" OR
     _name STREQUAL "arc_callback_receiver_lifetime" OR
     _name STREQUAL "reflect_typeinfo" OR
     _name STREQUAL "reflect_members" OR
     _name STREQUAL "delegate_callee_exception_owner" OR
     _name STREQUAL "lambda_local_exception_cleanup" OR
     _name STREQUAL "closure_arg_throw_release" OR
     _name STREQUAL "substring_empty_exception_owner" OR
     _name STREQUAL "async_handler_slots" OR
     _name STREQUAL "async_handler_exit_depth" OR
     _name STREQUAL "async_catch_ownership_route" OR
     _name STREQUAL "generic_canon_gctx")
    set_tests_properties(case_${_name} PROPERTIES
      WORKING_DIRECTORY ${CMAKE_SOURCE_DIR} ENVIRONMENT "ZAN_RT_HARD=1")
  endif()
  if(_name STREQUAL "opt_arc_field_reload")
    set_tests_properties(case_${_name} PROPERTIES
      ENVIRONMENT "ZAN_NO_SHARD=1;ZAN_RT_HARD=1")
  endif()
  # The determinism lens needs a *second* codegen to compare against, so it
  # cannot share the run above -- but it shares the source, the arguments and
  # the stamp directory, and it produces no executable: the verdict is
  # memoised in a small stamp, so an unchanged (source, compiler, stdlib,
  # args) tuple is verified once and never again. It stays in the full tier
  # because verifying it costs two compiles.
  list(APPEND _stage2_conformance_tests case_det_${_name})
  add_test(NAME case_det_${_name}
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${_src}
      -DSTDLIB_STAMP=${_stdlib_stamp}
      -DDET_STAMP=${CMAKE_BINARY_DIR}/cases/det/${_name}${_conformance_suffix}.stamp
      ${_mvc_args}
      "-DZANC_ARGS=${_extra_args}"
      -P ${CMAKE_SOURCE_DIR}/tests/run_case_modes.cmake)
  set(_det_timeout 180)
  if(_mvc_args)
    # MVC runs a metadata pass before each of the two IR builds.
    set(_det_timeout 600)
  endif()
  set_tests_properties(case_det_${_name} PROPERTIES TIMEOUT ${_det_timeout})
endforeach()

# B-ID85 钉子的标量强制变体：ZAN_NO_HWACCEL=1 关掉全部硬件加速，SM4 走
# 标量恒定时间路径，与 case_crypto_sm4_kat（硬件路径）必须逐字节同输出。
add_test(NAME case_crypto_sm4_scalar_kat
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_conformance_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/conformance/crypto_sm4_kat.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/crypto_sm4_kat.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/crypto_sm4_scalar_kat${_conformance_suffix}${_exe_ext}
    -DSTDLIB_STAMP=${_stdlib_stamp}
    "-DZANC_ARGS=${_sec_crypto_srcs};--auto-stdlib"
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
set_tests_properties(case_crypto_sm4_scalar_kat PROPERTIES
  ENVIRONMENT "ZAN_NO_HWACCEL=1" TIMEOUT 300)
list(APPEND _stage2_conformance_tests case_crypto_sm4_scalar_kat)

# B-ID98 OOM 注入直钉：三路运行时 fail-fast/恢复口径的确定性验证。
foreach(_oom_case monitor_fatal timer_delay co_queue_grow)
  if(_oom_case STREQUAL "monitor_fatal")
    set(_oom_env "sync.monitor_block")
    set(_oom_rc "nonzero")
    set(_oom_marker "fatal (oom): sync: monitor block alloc failed")
  elseif(_oom_case STREQUAL "timer_delay")
    set(_oom_env "timer.delay_entry:2")
    set(_oom_rc "")
    set(_oom_marker "")
  else()
    set(_oom_env "co.queue_grow:1")
    set(_oom_rc "")
    set(_oom_marker "")
  endif()
  add_test(NAME case_oom_${_oom_case}
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/conformance/oom_${_oom_case}.zan
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/oom_${_oom_case}.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/oom_${_oom_case}${_exe_ext}
      -DSTDLIB_STAMP=${_stdlib_stamp}
      -DOOM_ENV=${_oom_env}
      -DEXPECT_RC=${_oom_rc}
      "-DERR_MARKER=${_oom_marker}"
      -P ${CMAKE_SOURCE_DIR}/tests/run_oom_case.cmake)
  set_tests_properties(case_oom_${_oom_case} PROPERTIES TIMEOUT 300)
endforeach()

# B-ID113：重定向 stdout 二进制模式字节钉（详见 tests/run_stdout_binary.cmake 头注）
add_test(NAME case_stdio_binary_mode
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/conformance/stdio_binary_mode.zan
    -DOUT_EXE=${CMAKE_CURRENT_BINARY_DIR}/cases/stdio_binary_mode
    -P ${CMAKE_SOURCE_DIR}/tests/run_stdout_binary.cmake)

# B-ID76：--checked 全局算术开关，同一源双面注册——
# 默认面环绕（glob 跳过此处补注册），flag 面溢出抛 OverflowException。
add_test(NAME case_checked_arith_default
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/conformance/checked_arith_global.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/checked_arith_global.out
    -DOUT_EXE=${CMAKE_CURRENT_BINARY_DIR}/cases/checked_arith_default${_exe_ext}
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
add_test(NAME case_checked_arith_flag
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/conformance/checked_arith_global.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/checked_arith_flag.out
    -DOUT_EXE=${CMAKE_CURRENT_BINARY_DIR}/cases/checked_arith_flag${_exe_ext}
    "-DZANC_ARGS=--checked"
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
add_test(NAME case_checked_arith_debug
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/conformance/checked_arith_global.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/checked_arith_flag.out
    -DOUT_EXE=${CMAKE_CURRENT_BINARY_DIR}/cases/checked_arith_debug${_exe_ext}
    "-DZANC_ARGS=-g"
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
add_test(NAME case_checked_arith_debug_override
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/conformance/checked_arith_global.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/checked_arith_global.out
    -DOUT_EXE=${CMAKE_CURRENT_BINARY_DIR}/cases/checked_arith_debug_override${_exe_ext}
    "-DZANC_ARGS=-g;--no-checked"
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

add_test(NAME case_s14_crash_json
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/codegen/s14_crash_json.zan
    -DOUT_EXE=${CMAKE_CURRENT_BINARY_DIR}/cases/s14_crash_json${_exe_ext}
    -P ${CMAKE_SOURCE_DIR}/tests/s14_crash_json.cmake)

# --fp-contract fuses a*b+c within one expression into llvm.fmuladd; the
# rounded results must match the default build.
add_test(NAME case_fp_contract_flag
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/conformance/fp_contract.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/fp_contract.out
    -DOUT_EXE=${CMAKE_CURRENT_BINARY_DIR}/cases/fp_contract_flag${_exe_ext}
    "-DZANC_ARGS=--fp-contract"
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

# datetime_now pins the local wall-clock semantics with a fixed POSIX timezone:
# EST/EDT with the US 2007+ transition rules, so winter/summer offsets and both
# DST boundaries are deterministic on every machine. Without TZ the case would
# only be able to assert season-dependent invariants.
set_tests_properties(case_datetime_now PROPERTIES
  ENVIRONMENT "TZ=EST5EDT,M3.2.0,M11.1.0")

# Every globbed conformance case needs its golden <name>.out committed. A
# missing golden used to fail the case inside run_case.cmake with "file failed
# to open for reading", which reads like a program bug instead of "the golden
# was never added" -- 12 cases shipped that way and every one of them was a
# red light in the standard tier. Guard the invariant directly.
add_test(NAME policy_conformance_goldens_present
  COMMAND ${CMAKE_COMMAND}
    -DSRC_DIR=${CMAKE_SOURCE_DIR}/tests/conformance
    "-DSKIP_CASES=${_conf_skip_cases}"
    -P ${CMAKE_SOURCE_DIR}/tests/run_golden_guard.cmake)
set_tests_properties(policy_conformance_goldens_present PROPERTIES TIMEOUT 60)

# The compiler must not crash on this input -- and the defect was intermittent
# (it only fired when the garbage pointer it dereferenced happened to be
# readable), so one compile proves nothing: repeat it. The case exercises an
# async call through an interface dispatch, which is the shape that used to
# reach the bad LLVM C API call.
add_test(NAME conformance_task_spawn_indirect_stability
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_conformance_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/conformance/task_spawn_indirect.zan
    -DREPEATS=8
    -P ${CMAKE_SOURCE_DIR}/tests/run_repeat_compile.cmake)
set_tests_properties(conformance_task_spawn_indirect_stability PROPERTIES
  RESOURCE_LOCK src_task_spawn_indirect TIMEOUT 300)

# Doubling both live slots and waitpoints must not quadruple async IR.
add_test(NAME conformance_async_ir_scaling
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_conformance_compiler}
    -DWORKDIR=${CMAKE_SOURCE_DIR}
    -DSCRATCH=${CMAKE_SOURCE_DIR}/_scratch/async_ir_scaling
    -DMAX_GROWTH_PERCENT=250
    -P ${CMAKE_SOURCE_DIR}/tests/run_async_ir_scaling.cmake)
set_tests_properties(conformance_async_ir_scaling PROPERTIES TIMEOUT 360)

# Return-site count and finally-body size must not multiply async IR.
add_test(NAME conformance_async_finally_ir_scaling
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_conformance_compiler}
    -DWORKDIR=${CMAKE_SOURCE_DIR}
    -DSCRATCH=${CMAKE_SOURCE_DIR}/_scratch/async_finally_ir_scaling
    -DMAX_GROWTH_PERCENT=250
    -P ${CMAKE_SOURCE_DIR}/tests/run_async_finally_ir_scaling.cmake)
set_tests_properties(conformance_async_finally_ir_scaling PROPERTIES TIMEOUT 360)

# Throw-site count and async frame locals must stay near linear (O(N), not O(N^2)).
add_test(NAME conformance_async_throw_ir_scaling
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_conformance_compiler}
    -DWORKDIR=${CMAKE_SOURCE_DIR}
    -DSCRATCH=${CMAKE_SOURCE_DIR}/_scratch/async_throw_ir_scaling
    -DMAX_GROWTH_PERCENT=250
    -P ${CMAKE_SOURCE_DIR}/tests/run_async_throw_ir_scaling.cmake)
set_tests_properties(conformance_async_throw_ir_scaling PROPERTIES TIMEOUT 360)

# Back-edge preemption (B-ID44) is only observable when the hot frame and its
# Delay sibling share ONE worker: with the default pool the sibling runs on
# another worker regardless. Pin the pool down for this one case; every other
# case keeps the machine-default pool.
set_tests_properties(case_async_preempt_hotloop PROPERTIES
  ENVIRONMENT "ZAN_CO_WORKERS=1")

# A470: a synchronous `await Task.Delay` inside an async coroutine occupies
# the worker thread it runs on. With ONE worker the other coroutine's timer
# cannot be dispatched until the sync wait ends -- so the case is only
# observable with a single worker. Pin the pool down for this one case.
set_tests_properties(case_async_sync_delay_timer PROPERTIES
  ENVIRONMENT "ZAN_CO_WORKERS=1")

# A470 follow-up: the sync wait runs ready tasks from inside the coroutine,
# so co_run nests. The nested run must not clobber the outer worker's `cur`
# -- zan_co_ready reads it to tell "woken myself" (CO_SELFQ = yield, goes to
# the ring tail) from "woken by someone else" (LIFO cell = run me next).
# Clobbering it turns Task.Yield into a no-op: the yielder grabs the LIFO
# cell and queued coroutines stay stuck. The nested run only happens on a
# worker thread, so pin the pool down to make the case observable.
set_tests_properties(case_async_nested_yield PROPERTIES
  ENVIRONMENT "ZAN_CO_WORKERS=1")

# ---- wasm32 try/catch: cross-compile to a linked module --------------------
# try/catch on wasm32 lowers to WebAssembly exception handling (catchswitch /
# invoke / __cxa_throw + zanrt_ehtag.o). The suite cannot RUN a wasm module, so
# this case compiles AND links the program with --target wasm32 and asserts
# zanc succeeds; runtime semantics are covered by case_try_catch running
# natively (identical lowering contract, different unwind engine). Guarded on
# the sysroot being present (fresh clones ship it under toolchain/wasm32).
if(EXISTS "${CMAKE_SOURCE_DIR}/toolchain/wasm32/libc.a"
   AND EXISTS "${CMAKE_SOURCE_DIR}/toolchain/wasm32/crt1.o")
  add_test(NAME conformance_try_catch_wasm32
    COMMAND ${_conformance_compiler} --auto-stdlib --target wasm32
            -o ${CMAKE_BINARY_DIR}/conf_try_catch_wasm32.wasm
            ${CMAKE_SOURCE_DIR}/tests/conformance/try_catch.zan)
  set_tests_properties(conformance_try_catch_wasm32 PROPERTIES TIMEOUT 120)
  # File IO inside try/catch: the extern calls lower to `invoke`, which the
  # w32 signature-adaptation pass must rewrite like plain `call` (the invoke
  # used to keep the 64-bit Zan signature and the module trapped at runtime).
  # Lives in tests/wasm32/, not tests/conformance/: the conformance glob
  # registers every .zan there as a native run case, which would collide with
  # this same-name registration.
  add_test(NAME conformance_wasm32_file_io_in_try
    COMMAND ${_conformance_compiler} --auto-stdlib --target wasm32
            -o ${CMAKE_BINARY_DIR}/conf_wasm32_file_io_in_try.wasm
            ${CMAKE_SOURCE_DIR}/tests/wasm32/file_io_in_try.zan)
  set_tests_properties(conformance_wasm32_file_io_in_try PROPERTIES TIMEOUT 120)
  # Async on wasm32: the CPS driver + Task.Yield must COMPILE AND LINK. The
  # suite cannot run a wasm module (runtime semantics are exercised natively
  # by conformance_task_yield; a node WASI run of this binary is the manual
  # check). This locks in the wasm setjmp stub contract: the async guard arms
  # lower to the always-calm `setjmp` stub in zanrt_wasm.o (see rt_wasm.c) --
  # before B-ID47 every async program failed the wasm link on _setjmp.
  add_test(NAME conformance_wasm32_async_yield
    COMMAND ${_conformance_compiler} --auto-stdlib --target wasm32
            -o ${CMAKE_BINARY_DIR}/conf_wasm32_async_yield.wasm
            ${CMAKE_SOURCE_DIR}/tests/conformance/task_yield.zan)
  set_tests_properties(conformance_wasm32_async_yield PROPERTIES TIMEOUT 120)
endif()

# ---- wasm32 under the self-hosted compiler: build with zanc2, RUN under node --------
# zanc2 compiles the pure-Zan runtime into every wasm32 executable and links a WASI
# command module against toolchain/wasm32 (wasi-libc). cast_rtti reads the 32-bit object
# layouts (VTable header fields, interface slots, CoreEhTls, libc size_t ABI, AddressOf)
# through casts / is / RTTI names / EH; the GUI smoke drives the browser GUI host
# (toolchain/wasm32/web) headless. Guarded on node and the WASI sysroot.
find_program(ZAN_NODE_EXECUTABLE node)
if(ZAN_NODE_EXECUTABLE AND EXISTS "${CMAKE_SOURCE_DIR}/toolchain/wasm32/libc.a"
   AND EXISTS "${CMAKE_SOURCE_DIR}/toolchain/wasm32/crt1.o")
  if(ZAN_PYTHON_EXE)
    add_test(NAME compiler_wasm32_runtime_bundle
      COMMAND "${ZAN_PYTHON_EXE}" -I -B "${CMAKE_SOURCE_DIR}/tests/driver_platform/runtime_bundle.py"
              --zanc "${_zanc2_tool_compiler}" --work "${CMAKE_BINARY_DIR}/cases/compiler_wasm32_runtime_bundle"
              --wasm-node "${ZAN_NODE_EXECUTABLE}")
    set_tests_properties(compiler_wasm32_runtime_bundle PROPERTIES TIMEOUT 300 LABELS "full;standard")
  endif()
  add_test(NAME case_zanc2_web_dom
    COMMAND "${ZAN_NODE_EXECUTABLE}" "${CMAKE_SOURCE_DIR}/tests/wasm32/web_dom.mjs"
      "${_zanc2_tool_compiler}" "${CMAKE_BINARY_DIR}/cases/case_zanc2_web_dom")
  set_tests_properties(case_zanc2_web_dom PROPERTIES TIMEOUT 300)
  add_test(NAME case_zanc2_wasm32_cast_rtti
    COMMAND ${CMAKE_COMMAND}
      -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
      -DNODE=${ZAN_NODE_EXECUTABLE}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/wasm32/cast_rtti.zan
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/wasm32/cast_rtti.out
      -DOUT_WASM=${CMAKE_BINARY_DIR}/cases/case_zanc2_wasm32_cast_rtti.wasm
      -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_wasm_case.cmake)
  set_tests_properties(case_zanc2_wasm32_cast_rtti PROPERTIES TIMEOUT 300)
  add_test(NAME case_zanc2_wasm32_gui_present_smoke
    COMMAND ${CMAKE_COMMAND}
      -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
      -DNODE=${ZAN_NODE_EXECUTABLE}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/wasm32/gui_present_smoke.zan
      -DRUNNER=${CMAKE_SOURCE_DIR}/tests/wasm32/gui_present_smoke.mjs
      -DOUT_WASM=${CMAKE_BINARY_DIR}/cases/case_zanc2_wasm32_gui_present_smoke.wasm
      -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_wasm_case.cmake)
  set_tests_properties(case_zanc2_wasm32_gui_present_smoke PROPERTIES TIMEOUT 600)
  # WebGL2 backend (Gui.Platform.Wasm.WebGl*: GL command stream over /dev/zan-gui -> the worker's
  # ZanWebGl on an OffscreenCanvas) against a WebGL2 mock: GPU present path, batch boundaries per
  # frame, CPU fallback without webgl2 and with ?webgl=0. Real pixels need a browser.
  add_test(NAME case_zanc2_wasm32_gui_webgl_smoke
    COMMAND ${CMAKE_COMMAND}
      -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
      -DNODE=${ZAN_NODE_EXECUTABLE}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/wasm32/gui_present_smoke.zan
      -DSRC2=${CMAKE_SOURCE_DIR}/tests/wasm32/gui_webgl_scene.zan
      -DRUNNER=${CMAKE_SOURCE_DIR}/tests/wasm32/gui_webgl_smoke.mjs
      -DOUT_WASM=${CMAKE_BINARY_DIR}/cases/case_zanc2_wasm32_gui_webgl_smoke.wasm
      -DOUT_WASM2=${CMAKE_BINARY_DIR}/cases/case_zanc2_wasm32_gui_webgl_smoke_scene.wasm
      -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_wasm_case.cmake)
  set_tests_properties(case_zanc2_wasm32_gui_webgl_smoke PROPERTIES TIMEOUT 900)
  # wasm32 delegate ABI: function pointers are table indices (odd or even), closures are tagged
  # with bit31 -- static method groups, NativeMemory.FunctionPointer casts, closures, equality.
  add_test(NAME case_zanc2_wasm32_delegate_fnptr
    COMMAND ${CMAKE_COMMAND}
      -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
      -DNODE=${ZAN_NODE_EXECUTABLE}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/wasm32/delegate_fnptr.zan
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/wasm32/delegate_fnptr.out
      -DOUT_WASM=${CMAKE_BINARY_DIR}/cases/case_zanc2_wasm32_delegate_fnptr.wasm
      -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_wasm_case.cmake)
  set_tests_properties(case_zanc2_wasm32_delegate_fnptr PROPERTIES TIMEOUT 300)
  # WebAudio backend (AudioDevice.Wasm.zan) through the worker's /dev/zan-audio device and the
  # real worklet pull loop: frame format, ramp continuity, start/stop/close.
  add_test(NAME case_zanc2_wasm32_audio_webaudio_smoke
    COMMAND ${CMAKE_COMMAND}
      -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
      -DNODE=${ZAN_NODE_EXECUTABLE}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/wasm32/audio_webaudio_smoke.zan
      -DRUNNER=${CMAKE_SOURCE_DIR}/tests/wasm32/audio_webaudio_smoke.mjs
      -DOUT_WASM=${CMAKE_BINARY_DIR}/cases/case_zanc2_wasm32_audio_webaudio_smoke.wasm
      -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_wasm_case.cmake)
  set_tests_properties(case_zanc2_wasm32_audio_webaudio_smoke PROPERTIES TIMEOUT 600)
  # A GUI app that never calls Pump: WaitHooks inside the GUI event wait must keep audio fed.
  add_test(NAME case_zanc2_wasm32_audio_gui_autopump
    COMMAND ${CMAKE_COMMAND}
      -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
      -DNODE=${ZAN_NODE_EXECUTABLE}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/wasm32/audio_gui_autopump.zan
      -DRUNNER=${CMAKE_SOURCE_DIR}/tests/wasm32/audio_gui_autopump.mjs
      -DOUT_WASM=${CMAKE_BINARY_DIR}/cases/case_zanc2_wasm32_audio_gui_autopump.wasm
      -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_wasm_case.cmake)
  set_tests_properties(case_zanc2_wasm32_audio_gui_autopump PROPERTIES TIMEOUT 600)
endif()

# Host record stream of the wasm32 GUI page/worker scripts, as a pure Node unit test (no wasm
# build): payload cap to the program's read buffer, seed splitting, oversized-record skip,
# held Ctrl+V key ordering.
if(ZAN_NODE_EXECUTABLE)
  add_test(NAME case_wasm32_gui_record_cap
    COMMAND ${ZAN_NODE_EXECUTABLE} ${CMAKE_SOURCE_DIR}/tests/wasm32/gui_record_cap.mjs)
  set_tests_properties(case_wasm32_gui_record_cap PROPERTIES TIMEOUT 60)
endif()

# ---- Android: cross-compile + static bionic link ---------------------------
# Same pattern as the wasm32 case above: the suite cannot RUN an Android
# executable, so the assertion is "compiles AND statically links against the
# committed NDK sysroot subset" (ld.lld runs from PATH). Runtime semantics are
# covered by conformance_try_catch natively; the emulator run of this exact
# binary is documented in docs/platform-targets.md. Guarded on the android
# sysroot subset being present, and on the linker the NDK libc.a needs
# (bionic's libc.a must not be zstd-compressed; committed copies are
# decompressed). API 28 objects.
if(EXISTS "${CMAKE_SOURCE_DIR}/toolchain/android-x64/libc.a")
  add_test(NAME conformance_try_catch_android
    COMMAND ${_conformance_compiler} --auto-stdlib --target android-x64
            -o ${CMAKE_BINARY_DIR}/conf_try_catch_android
            ${CMAKE_SOURCE_DIR}/tests/conformance/try_catch.zan)
  set_tests_properties(conformance_try_catch_android PROPERTIES TIMEOUT 120)
endif()

find_program(ZAN_LLVM_OBJDUMP NAMES llvm-objdump
  HINTS "${LLVM_TOOLS_BINARY_DIR}" "${LLVM_DIR}/../../../bin")
if(ZAN_LLVM_OBJDUMP)
  if(WIN32)
    if(ZAN_CTEST_STAGE2_RUNTIME)
      set(_nds_rt "${_stage2_rt_test_dir}/zanrt_io${CMAKE_C_OUTPUT_EXTENSION}")
      set(_nds_mem "${_stage2_rt_test_dir}/zanrt_mem${CMAKE_C_OUTPUT_EXTENSION}")
    else()
      set(_nds_rt "${ZAN_RT_IO_OBJ}")
      set(_nds_mem "${ZAN_RT_MEM_OBJ}")
    endif()
    add_test(NAME native_driver_sections
      COMMAND ${CMAKE_COMMAND}
        -DRUNTIME_OBJECT=${_nds_rt}
        -DMEMORY_OBJECT=${_nds_mem}
        -DTARGET=win-x64
        -DOBJDUMP=${ZAN_LLVM_OBJDUMP}
        -P ${CMAKE_SOURCE_DIR}/tests/run_native_driver_sections.cmake)
    set_tests_properties(native_driver_sections PROPERTIES TIMEOUT 30)
  endif()
  add_test(NAME codegen_android_x64_baseline
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/codegen/android_x64_baseline.zan
      -DOUT=${CMAKE_BINARY_DIR}/android_x64_baseline.a
      -DOBJDUMP=${ZAN_LLVM_OBJDUMP}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
      -P ${CMAKE_SOURCE_DIR}/tests/run_android_x64_baseline.cmake)
  set_tests_properties(codegen_android_x64_baseline PROPERTIES TIMEOUT 120)
endif()


# Capture the actual Linux cross-link invocation without linking stale target
# runtimes. Windows always takes the cross branch for linux-musl.
if(WIN32 AND EXISTS "${CMAKE_SOURCE_DIR}/toolchain/linux-musl/libc.a")
  add_executable(compiler_linux_link_capture
    tests/compiler_link_capture.c)
  set_target_properties(compiler_linux_link_capture PROPERTIES
    OUTPUT_NAME "ld.lld"
    RUNTIME_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}/cases/linux_link_capture")
  add_test(NAME compiler_linux_link_inputs
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler}
      -DCAPTURE=$<TARGET_FILE:compiler_linux_link_capture>
      -DWORK=${CMAKE_BINARY_DIR}/test-out/linux_link_inputs
      -P ${CMAKE_SOURCE_DIR}/tests/run_linux_link_inputs.cmake)
  set_tests_properties(compiler_linux_link_inputs PROPERTIES TIMEOUT 90
    LABELS "full;standard;smoke")
endif()

# ---- Generator suite: drive the Zan-scripted generators through zanc and
#      assert on the reply (rewrite directives + generated sources) ----
# Each case is a tiny program that must (a) compile with the generator reply
# captured, (b) produce the expected rewrite directives / generated classes,
# (c) run to a golden output. This pins the generator contract the way the
# deleted C unit tests did, from outside the compiler process.
add_test(NAME compiler_dead_method_pre_ir
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/conformance/dead_method_pre_ir.zan
    -DWORKDIR=${CMAKE_SOURCE_DIR}
    -P ${CMAKE_SOURCE_DIR}/tests/run_dead_method_pre_ir.cmake)
set_tests_properties(compiler_dead_method_pre_ir PROPERTIES
  TIMEOUT 120
  LABELS "full;standard;smoke")



# ---- Multi-file compilation: compile several .zan files into one program ----
# Sources live in a subdirectory so the single-file glob above ignores them.
add_test(NAME conformance_multifile
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_conformance_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/conformance/multifile/main.zan
    "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/tests/conformance/multifile/box.zan;${CMAKE_SOURCE_DIR}/tests/conformance/multifile/util.zan"
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/multifile/expected.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_multifile${_exe_ext}
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

# ---- Cross-file struct field layout: a class field whose type is a struct
#      declared in another compilation unit must keep the by-value layout.
#      The compiler used to fall back to an i8* for such a field (the struct
#      type was not registered yet), which shifted every following field --
#      silent memory corruption, no diagnostic. The struct lives in a file
#      compiled AFTER the user, which is the order that used to break. ----
add_test(NAME conformance_struct_field_layout
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_conformance_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/conformance/struct_field_layout/main.zan
    "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/tests/conformance/struct_field_layout/types.zan"
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/struct_field_layout/expected.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_struct_field_layout${_exe_ext}
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

# ---- nsresolve enclosing-namespace resolution: a bare name in Gui.Sub
#      binds to Gui.App by the ancestor walk and KEEPS that binding when a
#      global-scope App joins the compile and both Apps get collision-
#      mangled (the design-generated global `partial class App` shape that
#      broke Zan.Gui.DataTable's bare-App files). ----
add_test(NAME conformance_nsresolve_ancestor
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_conformance_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/conformance/nsresolve_ancestor/main.zan
    "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/tests/conformance/nsresolve_ancestor/lib.zan;${CMAKE_SOURCE_DIR}/tests/conformance/nsresolve_ancestor/sub.zan;--auto-stdlib"
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/nsresolve_ancestor/expected.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_nsresolve_ancestor${_exe_ext}
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
set_tests_properties(conformance_nsresolve_ancestor PROPERTIES TIMEOUT 120)

# ---- Generator-child package isolation: the nested --no-gen generator
#      build runs with --no-packages, because package files skip the
#      pull-in live-name gate and a package carrying generator-magic calls
#      (Json.Serialize) cannot resolve there. The case's own unreferenced
#      JsonBoom package keeps parent-side non-interference covered; the
#      child-isolation behavior stays pinned by the repo's own packages
#      (Zan.Mvc/Zan.Gui/Zan.Sdk.Jd all carry Json.Serialize calls), which
#      poisoned every such compile pre-fix. ----
add_test(NAME conformance_gen_pkg_isolation
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_conformance_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/conformance/gen_pkg_isolation/main.zan
    -DZANC_ARGS=--auto-stdlib
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gen_pkg_isolation/expected.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gen_pkg_isolation${_exe_ext}
    -DWORKDIR=${CMAKE_SOURCE_DIR}/tests/conformance/gen_pkg_isolation
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
set_tests_properties(conformance_gen_pkg_isolation PROPERTIES TIMEOUT 120)

# ---- Response file: `zanc @file` takes its arguments from a file, so a
#      whole-project build is not capped by the shell's command-line limit
#      (cmd.exe truncates at 8191 characters). ----
add_test(NAME conformance_argfile
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_conformance_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/conformance/multifile/main.zan
    "-DEXTRA=${CMAKE_SOURCE_DIR}/tests/conformance/multifile/box.zan;${CMAKE_SOURCE_DIR}/tests/conformance/multifile/util.zan"
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/multifile/expected.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_argfile_输出${_exe_ext}
    -DRSP=${CMAKE_BINARY_DIR}/conf_argfile.rsp
    -P ${CMAKE_SOURCE_DIR}/tests/run_argfile.cmake)
set_tests_properties(conformance_argfile PROPERTIES TIMEOUT 120)

# ---- Directory input: `zanc <dir>` compiles every .zan under the tree.
# A project with thousands of source files cannot be passed on the command
# line (Windows caps it at ~32K characters and the process then never starts,
# silently -- the failure text carries no compiler diagnostic). Letting the
# compiler walk the tree keeps the command line constant-length and leaves the
# enumeration rule in exactly one place instead of one copy per caller. ----
add_test(NAME conformance_dir_input
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_conformance_compiler}
    -DDIR=${CMAKE_SOURCE_DIR}/tests/conformance/multifile
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/multifile/expected.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_dir_input${_exe_ext}
    -DEMPTYDIR=${CMAKE_BINARY_DIR}/conf_dir_input_empty
    -P ${CMAKE_SOURCE_DIR}/tests/run_dir_input.cmake)
set_tests_properties(conformance_dir_input PROPERTIES TIMEOUT 120)

# ---- Namespace collisions: two namespaces declaring the same simple names,
#      including static calls through them (see nsresolve.c). ----
add_test(NAME conformance_nsdup
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_conformance_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/conformance/nsdup/main.zan
    "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/tests/conformance/nsdup/alpha.zan;${CMAKE_SOURCE_DIR}/tests/conformance/nsdup/beta.zan"
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/nsdup/expected.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_nsdup${_exe_ext}
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

# ---- Per-declaration namespace context: a `partial class` split across files
#      must resolve each member against its own file's imports, and a global
#      declaration must beat a same-named type pulled in by `using` (see
#      nsresolve.c, nr_walk / resolve_ref / resolve_static_receiver). ----
add_test(NAME conformance_nsctx
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_conformance_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/conformance/nsctx/main.zan
    "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/tests/conformance/nsctx/alpha.zan;${CMAKE_SOURCE_DIR}/tests/conformance/nsctx/beta.zan;${CMAKE_SOURCE_DIR}/tests/conformance/nsctx/split1.zan;${CMAKE_SOURCE_DIR}/tests/conformance/nsctx/split2.zan"
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/nsctx/expected.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_nsctx${_exe_ext}
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

# ---- 导入作用域按文件隔离：同名类分处两个命名空间时，裸名只认**本文件**
#      导入的那个（A438）。驱动层把各文件的 using 合并进同一个 compilation
#      unit，修复前本文件的声明会继承别的文件的导入，裸名因此绑到别的包的
#      同名类（Zan.DataFrame 的 System.Data.Window 抢走 Gui.Backend.Window）。
#      歧义面的回归用例见 diag_ns_using_scope_leak。 ----
add_test(NAME conformance_nsusing
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_conformance_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/conformance/nsusing/main.zan
    "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/tests/conformance/nsusing/alpha.zan;${CMAKE_SOURCE_DIR}/tests/conformance/nsusing/beta.zan"
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/nsusing/expected.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_nsusing${_exe_ext}
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

# 导入作用域不能互相泄漏：同一次编译里别的文件导入了某个命名空间，
# 不等于本文件也导入了它。本文件没有导入任何含 Badge 的命名空间，
# 裸名 Badge 落在歧义上必须报错，而不是被别的文件的 using 悄悄解析掉
# （A438：修复前本文件会继承全工程的 using，裸名绑到别的包的同名类）。
add_test(NAME diag_ns_using_scope_leak
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/ns_using_scope_leak.zan
    "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/tests/diag/ns_using_scope_leak_one.zan;${CMAKE_SOURCE_DIR}/tests/diag/ns_using_scope_leak_two.zan"
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_ns_using_scope_leak${_exe_ext}
    "-DEXPECT_REGEX=\\[S0101\\] undeclared identifier .Badge."
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_ns_using_scope_leak PROPERTIES TIMEOUT 60)

foreach(_ctor_kind instance static)
  if(_ctor_kind STREQUAL "instance")
    set(_ctor_type DuplicateInstanceConstructor)
  else()
    set(_ctor_type DuplicateStaticConstructor)
  endif()
  add_test(NAME diag_duplicate_${_ctor_kind}_constructor
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/duplicate_${_ctor_kind}_constructor.zan
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_duplicate_${_ctor_kind}_constructor${_exe_ext}
      "-DEXPECT_REGEX=duplicate constructor in .${_ctor_type}."
      -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
  set_tests_properties(diag_duplicate_${_ctor_kind}_constructor PROPERTIES TIMEOUT 60)
endforeach()

