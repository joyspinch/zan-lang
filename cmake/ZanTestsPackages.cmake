# ---- Library output: static archive + shared libraries (.dll/.so/.dylib) ----
# A library has no entry point, so these bypass the compile-run-compare GLOB:
# the artifact is validated by format magic (and, on Windows, a consumer that
# links the DLL via [DllImport] and runs, proving the public method is exported
# and the generated import library resolves). .so/.dylib are cross-produced;
# they cannot execute on the host, so format + successful link is the gate.
option(ZAN_REQUIRE_CROSS_RUNTIME "Require cross-runtime library tests to execute successfully" OFF)
set(_emitlib_src ${CMAKE_SOURCE_DIR}/tests/emit_lib/lib.zan)
set(_emitlib_consumer ${CMAKE_SOURCE_DIR}/tests/emit_lib/consumer.zan)
set(_emitlib_expected ${CMAKE_SOURCE_DIR}/tests/emit_lib/expected.out)

add_test(NAME emit_lib_static
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${_emitlib_src}
    -DOUT=${CMAKE_BINARY_DIR}/emitlib_test.a
    -DMODE=static
    -DSTDLIB_STAMP=${_stdlib_stamp}
    -DZAN_REQUIRE_CROSS_RUNTIME=${ZAN_REQUIRE_CROSS_RUNTIME}
    -P ${CMAKE_SOURCE_DIR}/tests/run_emit_lib.cmake)
set_tests_properties(emit_lib_static PROPERTIES TIMEOUT 120)

if(WIN32)
  add_test(NAME emit_lib_windows_dll
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler}
      -DSRC=${_emitlib_src}
      -DOUT=${CMAKE_BINARY_DIR}/emitlib_test.dll
      -DMODE=dll
      -DCONSUMER=${_emitlib_consumer}
      -DEXPECTED=${_emitlib_expected}
      -DSTDLIB_STAMP=${_stdlib_stamp}
      -DZAN_REQUIRE_CROSS_RUNTIME=${ZAN_REQUIRE_CROSS_RUNTIME}
      -P ${CMAKE_SOURCE_DIR}/tests/run_emit_lib.cmake)
  set_tests_properties(emit_lib_windows_dll PROPERTIES TIMEOUT 120)
if(ZAN_BUILD_SDK)
  add_test(NAME emit_lib_windows_reflect_compact
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/emit_lib/reflect_compact_lib.zan
      -DOUT=${CMAKE_BINARY_DIR}/cases/emitlib_reflect_compact.dll
      -DMODE=dll
      -DCONSUMER=${CMAKE_SOURCE_DIR}/tests/emit_lib/reflect_compact_consumer.zan
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/emit_lib/reflect_compact.out
      -DSTDLIB_STAMP=${_stdlib_stamp}
      -P ${CMAKE_SOURCE_DIR}/tests/run_emit_lib.cmake)
  set_tests_properties(emit_lib_windows_reflect_compact PROPERTIES TIMEOUT 120)
endif()
endif()

add_test(NAME emit_lib_linux_so
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${_emitlib_src}
    -DOUT=${CMAKE_BINARY_DIR}/emitlib_test.so
    -DMODE=so
    -DTARGET=linux-musl
    -DSTDLIB_STAMP=${_stdlib_stamp}
    -DZAN_REQUIRE_CROSS_RUNTIME=${ZAN_REQUIRE_CROSS_RUNTIME}
    -P ${CMAKE_SOURCE_DIR}/tests/run_emit_lib.cmake)
set_tests_properties(emit_lib_linux_so PROPERTIES TIMEOUT 120)

add_test(NAME emit_lib_macos_dylib
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${_emitlib_src}
    -DOUT=${CMAKE_BINARY_DIR}/emitlib_test.dylib
    -DMODE=dylib
    -DTARGET=macos-x64
    -DSTDLIB_STAMP=${_stdlib_stamp}
    -DZAN_REQUIRE_CROSS_RUNTIME=${ZAN_REQUIRE_CROSS_RUNTIME}
    -P ${CMAKE_SOURCE_DIR}/tests/run_emit_lib.cmake)
set_tests_properties(emit_lib_macos_dylib PROPERTIES TIMEOUT 120)

# zanc2 --emit-lib on the host: the shared library links its split runtime archives and
# exports the user's public static methods as Type_Method (EmitLib_Add), not the private ones.
if((APPLE OR CMAKE_SYSTEM_NAME STREQUAL "Linux") AND CMAKE_NM)
  if(APPLE)
    set(_emitlib_host_ext dylib)
  else()
    set(_emitlib_host_ext so)
  endif()
  add_test(NAME emit_lib_zanc2_host_exports
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
      -DSRC=${_emitlib_src}
      -DOUT=${CMAKE_BINARY_DIR}/cases/emitlib_zanc2.${_emitlib_host_ext}
      -DMODE=${_emitlib_host_ext}
      -DZANC_ARGS=--emit-lib
      -DNM=${CMAKE_NM}
      -DEXPORTS=EmitLib_Add
      -DNOT_EXPORTS=EmitLib_Mul
      -DSTDLIB_STAMP=${_stdlib_stamp}
      -P ${CMAKE_SOURCE_DIR}/tests/run_emit_lib.cmake)
  set_tests_properties(emit_lib_zanc2_host_exports PROPERTIES TIMEOUT 300
    LABELS "full;standard")
endif()


# Publish liveness exercises both unsharded and sharded package builds.
add_test(NAME compiler_driver_liveness
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DMODE=unsharded
    -DWORK=${CMAKE_SOURCE_DIR}/_scratch/driver_liveness
    -P ${CMAKE_SOURCE_DIR}/tests/run_driver_liveness.cmake)
set_tests_properties(compiler_driver_liveness PROPERTIES TIMEOUT 180)


# Exercise the solver with local manifests and both supported encodings.
file(GLOB_RECURSE _solver_common CONFIGURE_DEPENDS "${CMAKE_SOURCE_DIR}/src/common/*.zan")
file(GLOB _solver_packaging CONFIGURE_DEPENDS "${CMAKE_SOURCE_DIR}/src/packaging/*.zan")
list(SORT _solver_packaging)
add_test(NAME unit_package_dep_solver
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/packaging/package_dep_solver.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/packaging/package_dep_solver.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/package_dep_solver${_exe_ext}
    -DSTDLIB_STAMP=${_stdlib_stamp}
    "-DZANC_ARGS=${_solver_packaging};${_solver_common};--auto-stdlib;--no-packages"
    -DWORKDIR=${CMAKE_SOURCE_DIR}
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
set_tests_properties(unit_package_dep_solver PROPERTIES TIMEOUT 180)

if(APPLE)
    add_test(NAME case_abi_struct_sysv
      COMMAND ${CMAKE_COMMAND}
        -DZANC=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
        -DSRC=${CMAKE_SOURCE_DIR}/tests/abi/abi_struct_sysv.zan
        "-DZANC_ARGS=--auto-stdlib"
        -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/abi/abi_struct_sysv.out
        -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/case_abi_struct_sysv${_exe_ext}
        -DWORKDIR=${CMAKE_SOURCE_DIR}
        -P ${CMAKE_SOURCE_DIR}/tests/abi/run_zanc2_abi_case.cmake)
    set_tests_properties(case_abi_struct_sysv PROPERTIES TIMEOUT 120)
    execute_process(COMMAND arch -x86_64 /usr/bin/true RESULT_VARIABLE _zan_rosetta_rc OUTPUT_QUIET ERROR_QUIET)
    if(_zan_rosetta_rc EQUAL 0)
      add_test(NAME case_abi_struct_sysv_x64
        COMMAND ${CMAKE_COMMAND}
          -DZANC=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
          -DSRC=${CMAKE_SOURCE_DIR}/tests/abi/abi_struct_sysv.zan
          "-DZANC_ARGS=--auto-stdlib;--target;macos-x64;--runtime-from-source"
          "-DRUN_PREFIX=arch;-x86_64"
          -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/abi/abi_struct_sysv.out
          -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/case_abi_struct_sysv_x64
          -DWORKDIR=${CMAKE_SOURCE_DIR}
          -P ${CMAKE_SOURCE_DIR}/tests/abi/run_zanc2_abi_case.cmake)
      set_tests_properties(case_abi_struct_sysv_x64 PROPERTIES TIMEOUT 180)
    endif()
endif()

if(ZAN_BUILD_SDK)
  if(WIN32)
  add_test(NAME conformance_trap_cat_sprite_cache
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/templates/trap-cat/sprite_cache_test.zan
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/templates/game/trap-cat/src/TrapCatSprite.zan;${CMAKE_SOURCE_DIR}/templates/game/trap-cat/src/TrapCatBoard.zan;--auto-stdlib"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/trap_cat_sprite_cache.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_trap_cat_sprite_cache${_exe_ext}
      -DSTDLIB_STAMP=${_stdlib_stamp}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(conformance_trap_cat_sprite_cache PROPERTIES
    TIMEOUT 120 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}")

  add_test(NAME conformance_trap_cat_single_tap
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/templates/trap-cat/single_tap_test.zan
      "-DZANC_ARGS=--embed;templates/game/trap-cat/src/TrapCat.html;${CMAKE_SOURCE_DIR}/templates/game/trap-cat/src/TrapCatSprite.zan;${CMAKE_SOURCE_DIR}/templates/game/trap-cat/src/TrapCatBoard.zan;--auto-stdlib;--subsystem;console"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/trap_cat_single_tap.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_trap_cat_single_tap${_exe_ext}
      -DSTDLIB_STAMP=${_stdlib_stamp}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(conformance_trap_cat_single_tap PROPERTIES
    TIMEOUT 240 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}"
    ENVIRONMENT "ZAN_UI_TEST=;ZAN_UI_SCRIPT=")
  endif()

  # Compile freshly scaffolded templates to catch API and packaging regressions.
  add_test(NAME templates_build
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler}
      -DTEMPLATES=${CMAKE_SOURCE_DIR}/templates
      -DSTDLIB=${CMAKE_SOURCE_DIR}/stdlib
      -DWORK=${CMAKE_BINARY_DIR}/templates_build
      -DEXE_EXT=${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_templates.cmake)
  set_tests_properties(templates_build PROPERTIES TIMEOUT 3000)
endif()

if(WIN32)
    add_test(NAME uidriver_results
      COMMAND ${CMAKE_COMMAND}
        -DBINARY_DIR=${CMAKE_BINARY_DIR}/test-out/uidriver-results
        -P ${CMAKE_SOURCE_DIR}/tests/cmake/UiDriverResultsTest.cmake)
    set_tests_properties(uidriver_results PROPERTIES TIMEOUT 30)
endif()
