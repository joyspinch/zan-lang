cmake_minimum_required(VERSION 3.16)

# ---- Guard against in-source builds (AGENTS.md rule 3 & WORKSPACE_CONVENTIONS.md §3) ----
if(CMAKE_SOURCE_DIR STREQUAL CMAKE_BINARY_DIR)
    message(FATAL_ERROR
        "In-source builds are strictly forbidden.\n"
        "Please create a separate build directory, e.g. 'cmake -B build -G Ninja ...'\n"
        "Remove CMakeCache.txt and CMakeFiles/ from the source tree if created.")
endif()
# CXX is enabled so that targets linking LLVM's C++ static libraries can be
# driven by the C++ linker where needed (see the MinGW case below).
project(zan-lang C CXX)
find_program(ZAN_PYTHON_EXE NAMES python3 python)
if(NOT ZAN_PYTHON_EXE)
    message(FATAL_ERROR "Python 3 is required to restore locked SDK packages")
endif()
set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS
    "${CMAKE_SOURCE_DIR}/tools/sdk_packages/zan.pkg"
    "${CMAKE_SOURCE_DIR}/tools/sdk_packages/zan.lock"
    "${CMAKE_SOURCE_DIR}/scripts/restore_sdk_packages.py")
execute_process(
    COMMAND "${ZAN_PYTHON_EXE}" -I -B "${CMAKE_SOURCE_DIR}/scripts/restore_sdk_packages.py" --dev
    WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}" RESULT_VARIABLE _zan_pkg_rc)
if(NOT _zan_pkg_rc EQUAL 0)
    message(FATAL_ERROR "Locked SDK package restore failed. See docs/PACKAGE_MIGRATION.md")
endif()
include("${CMAKE_SOURCE_DIR}/cmake/ZanToolchain.cmake")

# ---- Git gate hooks (docs/WORKSPACE_CONVENTIONS.md §0) ----
# Point core.hooksPath at the in-repo hooks so every clone/worktree gets the
# conflict-marker and blob-size gates without a manual setup step. Repo-local
# config only (never --global); failures must not break configure. GIT_EXECUTABLE
# is not guaranteed at project() time, so find it on the fly.
find_package(Git QUIET)
if(Git_FOUND)
    execute_process(
        COMMAND "${GIT_EXECUTABLE}" config core.hooksPath scripts/hooks
        WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}"
        RESULT_VARIABLE _zan_hooks_result
        ERROR_QUIET OUTPUT_QUIET)
    if(NOT _zan_hooks_result EQUAL 0)
        message(STATUS "git gate hooks not enabled (git config failed; enable with: git config core.hooksPath scripts/hooks)")
    endif()
endif()

set(CMAKE_C_STANDARD 11)
set(CMAKE_C_STANDARD_REQUIRED ON)

# Compiler warnings
if(CMAKE_C_COMPILER_ID MATCHES "GNU|Clang")
    add_compile_options(-Wall -Wextra -Wpedantic)
endif()

# POSIX/GNU declarations under the strict -std=c11 above: glibc's feature
# tiers are all off in that mode, so sigaltstack/SS_DISABLE (rt_crash.h),
# accept4 (rt_io.c), dladdr etc. are invisible and gcc14+/clang16+ turn the
# implicit declarations into hard errors. Every custom command that compiles
# runtime sources used to carry the same macro; this
# covers the plain targets (tests, lsp, dap) so new ones cannot rot the same
# way. Windows/MinGW takes no definitions (the glibc feature tiers do not
# exist there); the macOS/iOS/musl cross recipes set their own flags.
if(NOT WIN32)
    add_compile_definitions(_GNU_SOURCE)
endif()

# The CRT's _s-function deprecation warnings fire on deliberately-audited
# getenv/fopen/strncpy call sites across the tree. Opt out once, globally:
# the historical per-target if(MSVC) definitions never fired under the clang
# toolchain mandated by docs/BUILD_TOOLCHAIN.md (CMAKE_C_COMPILER_ID is Clang
# there, so the MSVC variable is false). Windows-only: a no-op elsewhere.
if(WIN32)
    add_compile_definitions(_CRT_SECURE_NO_WARNINGS)
endif()

# ---- Version (single source of truth: the root VERSION file) ----
# Every binary reports this string (zanc --version, LSP serverInfo, About box).
# Edit VERSION only; the generated zan_version.h propagates it into the build.
file(READ "${CMAKE_SOURCE_DIR}/VERSION" ZAN_VERSION)
string(STRIP "${ZAN_VERSION}" ZAN_VERSION)
configure_file(
    "${CMAKE_SOURCE_DIR}/cmake/zan_version.h.in"
    "${CMAKE_BINARY_DIR}/generated/zan_version.h" @ONLY)
include_directories("${CMAKE_BINARY_DIR}/generated")
# The standard library ships as source, so its copy of the version lives in the
# source tree (System.ZanVersion; printed by the server start-up banner).
configure_file(
    "${CMAKE_SOURCE_DIR}/stdlib/System/ZanVersion.zan.in"
    "${CMAKE_SOURCE_DIR}/stdlib/System/ZanVersion.zan" @ONLY)
message(STATUS "Zan version: ${ZAN_VERSION}")

# ---- Default Windows executable icon ----
# assets/zan.ico is compiled into zanc as a byte array, so every Windows
# executable it produces carries an icon even when no --icon is passed.
# Embedding the icon keeps the toolchain redistributable without loose assets.
set(ZAN_DEFAULT_ICON "${CMAKE_SOURCE_DIR}/assets/zan.ico")
set(ZAN_DEFAULT_IOS_ICON "${CMAKE_SOURCE_DIR}/assets/zan_ios_icon.png")
set(ZAN_DEFAULT_ICON_H "${CMAKE_BINARY_DIR}/generated/zan_default_icon.h")
if(EXISTS "${ZAN_DEFAULT_ICON}")
    file(READ "${ZAN_DEFAULT_ICON}" ZAN_DEFAULT_ICON_HEX HEX)
    string(REGEX REPLACE "(..)" "0x\\1," ZAN_DEFAULT_ICON_BYTES "${ZAN_DEFAULT_ICON_HEX}")
else()
    message(WARNING "assets/zan.ico missing; produced .exe files get no default icon")
    set(ZAN_DEFAULT_ICON_BYTES "")
endif()
if(EXISTS "${ZAN_DEFAULT_IOS_ICON}")
    file(READ "${ZAN_DEFAULT_IOS_ICON}" ZAN_DEFAULT_IOS_ICON_HEX HEX)
    string(REGEX REPLACE "(..)" "0x\\1," ZAN_DEFAULT_IOS_ICON_BYTES "${ZAN_DEFAULT_IOS_ICON_HEX}")
else()
    set(ZAN_DEFAULT_IOS_ICON_BYTES "")
endif()
file(WRITE "${ZAN_DEFAULT_ICON_H}"
"/* Generated from assets/zan.ico and assets/zan_ios_icon.png by CMake -- do not edit. */\n"
"#ifndef ZAN_DEFAULT_ICON_H\n"
"#define ZAN_DEFAULT_ICON_H\n"
"static const unsigned char zan_default_icon[] = { ${ZAN_DEFAULT_ICON_BYTES} 0 };\n"
"#define ZAN_DEFAULT_ICON_LEN (sizeof(zan_default_icon) - 1)\n"
"static const unsigned char zan_default_ios_icon[] = { ${ZAN_DEFAULT_IOS_ICON_BYTES} 0 };\n"
"#define ZAN_DEFAULT_IOS_ICON_LEN (sizeof(zan_default_ios_icon) - 1)\n"
"#endif\n")


# ---- Find LLVM ----
find_package(LLVM REQUIRED CONFIG)
message(STATUS "Found LLVM ${LLVM_PACKAGE_VERSION}")
# irgen emits IR for opaque pointers; typed-pointer LLVM (<= 14) rejects nearly
# every generic/closure/field store in the verifier, so fail loudly at configure
# time instead of at the first compile.
if(LLVM_PACKAGE_VERSION VERSION_LESS 15.0)
    message(FATAL_ERROR
        "LLVM ${LLVM_PACKAGE_VERSION} is too old: zanc requires LLVM >= 15 "
        "(opaque pointers). Point -DLLVM_DIR at a newer LLVM, e.g. "
        "-DLLVM_DIR=/usr/lib/llvm-15/cmake -- see docs/BUILD_TOOLCHAIN.md.")
endif()
message(STATUS "Using LLVMConfig.cmake in: ${LLVM_DIR}")

# Cross-compile backends beyond x86/aarch64 are optional: not every LLVM
# distribution builds them (e.g. mozbuild clang omits RISCV). Link �� and
# initialize, via HAVE_LLVM_* defines �� only the ones this LLVM provides.
set(ZAN_LLVM_COMPONENTS
    core support analysis bitwriter bitreader transformutils target
    x86codegen x86asmparser x86desc x86info
    aarch64codegen aarch64asmparser aarch64desc aarch64info
    passes
)
foreach(_opt_target ARM WebAssembly RISCV)
    if("${_opt_target}" IN_LIST LLVM_TARGETS_TO_BUILD)
        string(TOLOWER "${_opt_target}" _t)
        list(APPEND ZAN_LLVM_COMPONENTS
            ${_t}codegen ${_t}asmparser ${_t}desc ${_t}info)
        string(TOUPPER "${_opt_target}" _T)
        add_compile_definitions(ZAN_HAVE_LLVM_${_T}=1)
    else()
        message(STATUS "LLVM target ${_opt_target} not available; cross-compilation to it is disabled")
    endif()
endforeach()
# LLVM 23 split the C-API br opcode (LLVMBr) into LLVMCondBr/LLVMUncondBr;
# sources pick the right symbol by this major (optimizer.c).
add_compile_definitions(ZAN_LLVM_MAJOR=${LLVM_VERSION_MAJOR})
if(WIN32)
    add_compile_definitions(_ALLOW_COMPILER_AND_STL_VERSION_MISMATCH)
endif()
llvm_map_components_to_libnames(LLVM_LIBS ${ZAN_LLVM_COMPONENTS})

set(ZAN_BOOTSTRAP_SEED "" CACHE FILEPATH "Host pure-Zan compiler from a previous SDK, used to build zanc2")
# The frozen Stage0 C compiler is retired: zanc2 is always built by a
# pure-Zan seed (a previous build/zanc or SDK compiler). CI downloads the
# per-platform seed from the `bootstrap-seed` GitHub release; locally pass
# -DZAN_BOOTSTRAP_SEED=<path> or set the ZAN_BOOTSTRAP_SEED environment
# variable. See docs/BUILD_TOOLCHAIN.md.
if(NOT ZAN_BOOTSTRAP_SEED AND DEFINED ENV{ZAN_BOOTSTRAP_SEED})
  set(ZAN_BOOTSTRAP_SEED "$ENV{ZAN_BOOTSTRAP_SEED}" CACHE FILEPATH
    "Host pure-Zan compiler from a previous SDK, used to build zanc2" FORCE)
endif()
# An existing build tree keeps working without new flags: its previous
# build/zanc is copied out of the compiler outputs and used as the seed.
if(NOT ZAN_BOOTSTRAP_SEED AND EXISTS "${CMAKE_BINARY_DIR}/zanc${CMAKE_EXECUTABLE_SUFFIX}")
  file(COPY "${CMAKE_BINARY_DIR}/zanc${CMAKE_EXECUTABLE_SUFFIX}"
    DESTINATION "${CMAKE_BINARY_DIR}/bootstrap-seed")
  set(ZAN_BOOTSTRAP_SEED "${CMAKE_BINARY_DIR}/bootstrap-seed/zanc${CMAKE_EXECUTABLE_SUFFIX}" CACHE FILEPATH
    "Host pure-Zan compiler from a previous SDK, used to build zanc2" FORCE)
  message(STATUS "ZAN_BOOTSTRAP_SEED: reusing the previous build/zanc (${ZAN_BOOTSTRAP_SEED})")
endif()
if(NOT ZAN_BOOTSTRAP_SEED)
  message(FATAL_ERROR
    "ZAN_BOOTSTRAP_SEED is required: the Stage0 C compiler is retired, so zanc2 "
    "must be built by an existing pure-Zan compiler. Download one with "
    "`gh release download bootstrap-seed -p 'zanc-<os>-<arch>*'` or reuse a "
    "previous build/zanc copied outside the build tree, then reconfigure with "
    "-DZAN_BOOTSTRAP_SEED=<path>.")
endif()

# ---- Socket-async reactor object (S4b-2) ----
# Programs that use socket await (await Socket.ReadReady/WriteReady) link a
# small readiness reactor built from src/runtime/io/*.zan (epoll/kqueue/IOCP).
# It is compiled here as a standalone object (stackless IO depends only
# on zan_co_ready, which the produced program provides inline). zanc injects
# this object into the link only when a program actually uses socket await (see src/compiler/Driver/RuntimeLocator.zan). The object must
# match the ABI of zanc's produced objects: on Windows zanc emits
# x86_64-w64-windows-gnu (MinGW) objects and links them with the bundled GNU ld,
# so compile the reactor with a MinGW gcc (NOT clang-cl/MSVC); elsewhere the
# system C compiler already matches.
if(WIN32)
    # The MinGW root is resolved once and reused by the runtime-object recipe
    # and the POST_BUILD bundle. Empty cache value = auto-detect (environment,
    # PATH, then standard install roots); pinning it stays an explicit opt-in.
    set(ZAN_MINGW_ROOT "" CACHE PATH
        "MinGW-w64 root used to assemble the bundled linking toolchain (empty = auto-detect)")
    if(ZAN_MINGW_ROOT AND EXISTS "${ZAN_MINGW_ROOT}/bin/ld.exe")
        set(_zan_mingw_root "${ZAN_MINGW_ROOT}")
    else()
        if(ZAN_MINGW_ROOT)
            message(WARNING
                "ZAN_MINGW_ROOT=${ZAN_MINGW_ROOT} has no bin/ld.exe; "
                "ignoring the stale cache value and probing again.")
        endif()
        zan_mingw_roots(_zan_mingw_roots)
        zan_resolve_root(_zan_mingw_probe
            NAME "MinGW-w64 runtime compiler"
            SENTINEL "bin/ld.exe"
            ENV ZAN_MINGW_ROOT MINGW_ROOT MINGW_HOME
            PATH_TOOLS x86_64-w64-mingw32-gcc gcc
            ROOTS ${_zan_mingw_roots})
        set(_zan_mingw_root "${_zan_mingw_probe}")
        if(NOT _zan_mingw_root)
            zan_probe_failure_message(_zan_mingw_probe _zan_mingw_msg)
            message(WARNING "${_zan_mingw_msg}\n"
                "The zanrt_io/timer/... objects will be built with "
                "${CMAKE_C_COMPILER}; cross-target builds keep using the "
                "committed toolchain/<target> objects.")
        endif()
    endif()
    find_program(ZAN_RT_IO_CC NAMES gcc x86_64-w64-mingw32-gcc
                 HINTS "${_zan_mingw_root}/bin")
    if(NOT ZAN_RT_IO_CC)
        set(ZAN_RT_IO_CC ${CMAKE_C_COMPILER})
    endif()
else()
    set(ZAN_RT_IO_CC ${CMAKE_C_COMPILER})
endif()
# Pure-Zan runtime objects compiled directly by `zanc -c -O2 --no-runtime-checks`
# (zero C compiler needed for migrated runtime modules; falls back to C when
# cross-compiling or explicitly disabled).
option(ZAN_PURE_ZAN_RUNTIME "Build migrated runtime objects in pure Zan via zanc -c" ON)

set(ZAN_RT_IO_ZAN_SRCS
    ${CMAKE_SOURCE_DIR}/src/runtime/io/rt_io_plat.zan
    ${CMAKE_SOURCE_DIR}/src/runtime/io/rt_io_addr.zan
    ${CMAKE_SOURCE_DIR}/src/runtime/io/rt_io_gate.zan
    ${CMAKE_SOURCE_DIR}/src/runtime/io/rt_io_dns.zan
    ${CMAKE_SOURCE_DIR}/src/runtime/io/rt_io_reactor.zan
    ${CMAKE_SOURCE_DIR}/src/runtime/io/rt_io_reactor_posix.zan
    ${CMAKE_SOURCE_DIR}/src/runtime/io/rt_io_sched.zan
    ${CMAKE_SOURCE_DIR}/src/runtime/io/rt_io_sched_worker.zan)

set(ZAN_RT_TIMER_ABI_SRC
    ${CMAKE_SOURCE_DIR}/src/runtime/timer/rt_timer_abi.zan)
set(ZAN_RT_TIMER_BRIDGE_SRC
    ${CMAKE_SOURCE_DIR}/src/runtime/timer/rt_timer_plat_bridge.zan)
set(ZAN_RT_TIMER_DIAG_BRIDGE_SRC
    ${CMAKE_SOURCE_DIR}/src/runtime/timer/rt_timer_diag_bridge.zan)
set(ZAN_RT_TIMER_BASE_ZAN_SRCS
    ${ZAN_RT_TIMER_ABI_SRC}
    ${CMAKE_SOURCE_DIR}/src/runtime/timer/rt_timer_plat.zan
    ${CMAKE_SOURCE_DIR}/src/runtime/timer/rt_timer_defer.zan
    ${CMAKE_SOURCE_DIR}/src/runtime/timer/rt_timer_misc.zan)
set(ZAN_RT_TIMER_DIAG_ZAN_SRCS
    ${ZAN_RT_TIMER_ABI_SRC}
    ${ZAN_RT_TIMER_BRIDGE_SRC}
    ${CMAKE_SOURCE_DIR}/src/runtime/timer/rt_timer_diag.zan)
set(ZAN_RT_TIMER_SCHED_ZAN_SRCS
    ${ZAN_RT_TIMER_ABI_SRC}
    ${ZAN_RT_TIMER_BRIDGE_SRC}
    ${ZAN_RT_TIMER_DIAG_BRIDGE_SRC}
    ${CMAKE_SOURCE_DIR}/src/runtime/timer/rt_timer_core.zan
    ${CMAKE_SOURCE_DIR}/src/runtime/timer/rt_timer_co.zan
    ${CMAKE_SOURCE_DIR}/src/runtime/timer/rt_timer_task.zan)
set(ZAN_RT_TIMER_GC_ZAN_SRCS
    ${ZAN_RT_TIMER_ABI_SRC}
    ${ZAN_RT_TIMER_BRIDGE_SRC}
    ${ZAN_RT_TIMER_DIAG_BRIDGE_SRC}
    ${CMAKE_SOURCE_DIR}/src/runtime/timer/rt_timer_gc.zan
    ${CMAKE_SOURCE_DIR}/src/runtime/timer/rt_timer_gc_collect.zan
    ${CMAKE_SOURCE_DIR}/src/runtime/timer/rt_timer_leak.zan)
set(ZAN_RT_TIMER_DBL_ZAN_SRC
    ${CMAKE_SOURCE_DIR}/src/runtime/timer/rt_timer_dbl.zan)
set(ZAN_RT_CRASH_ZAN_SRCS
    ${CMAKE_SOURCE_DIR}/src/runtime/crash/rt_crash_win_io.zan
    ${CMAKE_SOURCE_DIR}/src/runtime/crash/rt_crash_win_guard.zan
    ${CMAKE_SOURCE_DIR}/src/runtime/crash/rt_crash_posix.zan)
set(ZAN_RT_MEM_ZAN_SRCS
    ${CMAKE_SOURCE_DIR}/src/runtime/mem/rt_mem_slab.zan
    ${CMAKE_SOURCE_DIR}/src/runtime/mem/rt_mem_alloc.zan)
set(ZAN_RT_SYNC_ZAN_SRCS
    ${CMAKE_SOURCE_DIR}/src/runtime/sync/rt_sync_plat.zan
    ${CMAKE_SOURCE_DIR}/src/runtime/sync/rt_sync_time.zan
    ${CMAKE_SOURCE_DIR}/src/runtime/sync/rt_sync_shm.zan
    ${CMAKE_SOURCE_DIR}/src/runtime/sync/rt_sync_thread.zan
    ${CMAKE_SOURCE_DIR}/src/runtime/sync/rt_sync_table.zan
    ${CMAKE_SOURCE_DIR}/src/runtime/sync/rt_sync_table_life.zan
    ${CMAKE_SOURCE_DIR}/src/runtime/sync/rt_sync_table_ops.zan
    ${CMAKE_SOURCE_DIR}/src/runtime/sync/rt_sync_net_sandbox.zan
    ${CMAKE_SOURCE_DIR}/src/runtime/sync/rt_sync_proc.zan)
set(ZAN_RT_FILE_ZAN_SRCS
    ${CMAKE_SOURCE_DIR}/src/runtime/file/rt_file_plat.zan
    ${CMAKE_SOURCE_DIR}/src/runtime/file/rt_file_api.zan)

set(ZAN_RT_IO_OBJ "${CMAKE_BINARY_DIR}/zanrt_io${CMAKE_C_OUTPUT_EXTENSION}")
set(ZAN_RT_TIMER_OBJ "${CMAKE_BINARY_DIR}/zanrt_timer${CMAKE_C_OUTPUT_EXTENSION}")
set(ZAN_RT_TIMER_BASE_OBJ "${CMAKE_BINARY_DIR}/zanrt_timer_base${CMAKE_C_OUTPUT_EXTENSION}")
set(ZAN_RT_TIMER_DIAG_OBJ "${CMAKE_BINARY_DIR}/zanrt_timer_diag${CMAKE_C_OUTPUT_EXTENSION}")
set(ZAN_RT_TIMER_SCHED_OBJ "${CMAKE_BINARY_DIR}/zanrt_timer_sched${CMAKE_C_OUTPUT_EXTENSION}")
set(ZAN_RT_TIMER_GC_OBJ "${CMAKE_BINARY_DIR}/zanrt_timer_gc${CMAKE_C_OUTPUT_EXTENSION}")
set(ZAN_RT_TIMER_DBL_OBJ "${CMAKE_BINARY_DIR}/zanrt_timer_dbl${CMAKE_C_OUTPUT_EXTENSION}")
set(ZAN_RT_TIMER_ARCHIVE "${CMAKE_BINARY_DIR}/libzantimer.a")
set(ZAN_RT_CRASH_OBJ "${CMAKE_BINARY_DIR}/zanrt_crash${CMAKE_C_OUTPUT_EXTENSION}")
set(ZAN_RT_CRASH_ARCHIVE "${CMAKE_BINARY_DIR}/libzancrash.a")
set(ZAN_RT_CRYPTO_ARCHIVE "${CMAKE_BINARY_DIR}/libzancrypto${CMAKE_C_STATIC_LIBRARY_SUFFIX}")
set(ZAN_EMBED_OBJ "${CMAKE_BINARY_DIR}/zan_embed_api${CMAKE_C_OUTPUT_EXTENSION}")
set(ZAN_INFLATE_OBJ "${CMAKE_BINARY_DIR}/zan_inflate${CMAKE_C_OUTPUT_EXTENSION}")
set(ZAN_RT_IO_MT_OBJ "${CMAKE_BINARY_DIR}/zanrt_io_mt${CMAKE_C_OUTPUT_EXTENSION}")
set(ZAN_RT_MEM_OBJ "${CMAKE_BINARY_DIR}/zanrt_mem${CMAKE_C_OUTPUT_EXTENSION}")
set(ZAN_RT_SYNC_OBJ "${CMAKE_BINARY_DIR}/zanrt_sync${CMAKE_C_OUTPUT_EXTENSION}")
set(ZAN_RT_FILE_OBJ "${CMAKE_BINARY_DIR}/zanrt_file${CMAKE_C_OUTPUT_EXTENSION}")
set(ZAN_RT_DECIMAL_OBJ "${CMAKE_BINARY_DIR}/zanrt_decimal${CMAKE_C_OUTPUT_EXTENSION}")
set(ZAN_RT_CO_OBJ "${CMAKE_BINARY_DIR}/zanrt_co${CMAKE_C_OUTPUT_EXTENSION}")


# Install consumes a completed candidate. Promote keeps the source available.
if(ZAN_PYTHON_EXE)
  set(_publisher_dep "${CMAKE_SOURCE_DIR}/scripts/publish_compiler.py")
  set(_publisher "${ZAN_PYTHON_EXE}" -I -B "${_publisher_dep}")
  set(_install_compiler ${_publisher} install)
  set(_promote_file ${_publisher} promote)
else()
  set(_install_compiler ${CMAKE_COMMAND} -E rename)
  set(_promote_file ${CMAKE_COMMAND} -E copy_if_different)
endif()

include("${CMAKE_SOURCE_DIR}/cmake/CrossToolchains.cmake")

# ---- Pure-Zan companion tool compiler selection ----
# Native host builds compile companion Zan CLIs with zanc2_stage2 directly against
# pure-Zan kernel sources (--runtime-from-source, no prebuilt zanc2_runtime bundle).
set(_zanc2_stage2_exe "${CMAKE_BINARY_DIR}/zanc2_stage2${CMAKE_EXECUTABLE_SUFFIX}")
if(ZAN_PURE_ZAN_RUNTIME AND NOT CMAKE_CROSSCOMPILING AND (WIN32 OR CMAKE_SYSTEM_NAME STREQUAL "Linux" OR APPLE))
  set(_zanc2_tool_compiler "${_zanc2_stage2_exe}")
  set(_zanc2_tool_rt_flags --runtime-from-source)
  file(GLOB_RECURSE _zanc2_tool_rt_srcs CONFIGURE_DEPENDS "${CMAKE_SOURCE_DIR}/src/runtime/*.zan")
  set(_zanc2_tool_rt_deps "${_zanc2_stage2_exe}" ${_zanc2_tool_rt_srcs})
  set(_zanc2_tool_target_deps)
else()
  set(_zanc2_tool_compiler "${ZAN_BOOTSTRAP_SEED}")
  set(_zanc2_tool_rt_flags --runtime-from-source)
  set(_zanc2_tool_rt_deps "${ZAN_BOOTSTRAP_SEED}")
  set(_zanc2_tool_target_deps)
endif()

# ---- Language Server (pure-Zan zan-lsp) ----
# Pure-Zan LSP server reusing src/compiler/{Base,Frontend,Sema} + src/common.
file(GLOB _zan_lsp_srcs CONFIGURE_DEPENDS
    "${CMAKE_SOURCE_DIR}/src/lsp/*.zan"
    "${CMAKE_SOURCE_DIR}/src/common/*.zan"
    "${CMAKE_SOURCE_DIR}/src/compiler/Base/*.zan"
    "${CMAKE_SOURCE_DIR}/src/compiler/Frontend/*.zan"
    "${CMAKE_SOURCE_DIR}/src/compiler/Sema/*.zan"
)
list(SORT _zan_lsp_srcs)
set(_zan_lsp_exe "${CMAKE_BINARY_DIR}/zan-lsp${CMAKE_EXECUTABLE_SUFFIX}")
add_custom_command(OUTPUT "${_zan_lsp_exe}"
    COMMAND "${_zanc2_tool_compiler}"
            ${_zan_lsp_srcs}
            --auto-stdlib --stdlib-path "${CMAKE_SOURCE_DIR}/stdlib" ${_zanc2_tool_rt_flags} -O2 -o "${_zan_lsp_exe}"
    DEPENDS ${_zanc2_tool_rt_deps} ${_zan_lsp_srcs}
    COMMENT "Building pure-Zan zan-lsp")
add_custom_target(zan_lsp_tool ALL DEPENDS "${_zan_lsp_exe}")
if(_zanc2_tool_target_deps)
  add_dependencies(zan_lsp_tool ${_zanc2_tool_target_deps})
endif()

# ---- Debug Adapter (pure-Zan zan-dap) ----
# Pure-Zan DAP server exposing GDB/MI debugging over stdio and TCP (--port),
# reusing src/compiler/{Base,Frontend} as the single source of truth.
file(GLOB _zan_dap_srcs CONFIGURE_DEPENDS
    "${CMAKE_SOURCE_DIR}/src/dap/*.zan"
    "${CMAKE_SOURCE_DIR}/src/common/*.zan"
    "${CMAKE_SOURCE_DIR}/src/compiler/Base/*.zan"
    "${CMAKE_SOURCE_DIR}/src/compiler/Frontend/*.zan"
)
list(SORT _zan_dap_srcs)
set(_zan_dap_exe "${CMAKE_BINARY_DIR}/zan-dap${CMAKE_EXECUTABLE_SUFFIX}")
add_custom_command(OUTPUT "${_zan_dap_exe}"
    COMMAND "${_zanc2_tool_compiler}"
            ${_zan_dap_srcs}
            --auto-stdlib --stdlib-path "${CMAKE_SOURCE_DIR}/stdlib" ${_zanc2_tool_rt_flags} -O2 -o "${_zan_dap_exe}"
    DEPENDS ${_zanc2_tool_rt_deps} ${_zan_dap_srcs}
    COMMENT "Building pure-Zan zan-dap")
add_custom_target(zan_dap_tool ALL DEPENDS "${_zan_dap_exe}")
if(_zanc2_tool_target_deps)
  add_dependencies(zan_dap_tool ${_zanc2_tool_target_deps})
endif()

# ---- Package Manager (pure-Zan zan-pm) ----
# Standalone pure-Zan CLI package manager for the Zan language ecosystem.
file(GLOB _zan_pm_srcs CONFIGURE_DEPENDS
    "${CMAKE_SOURCE_DIR}/src/pm/*.zan"
    "${CMAKE_SOURCE_DIR}/src/common/*.zan"
    "${CMAKE_SOURCE_DIR}/src/compiler/Base/*.zan"
)
list(APPEND _zan_pm_srcs "${CMAKE_SOURCE_DIR}/src/compiler/Packaging/Sha256.zan")
list(APPEND _zan_pm_srcs "${CMAKE_SOURCE_DIR}/src/compiler/Packaging/ByteBuf.zan")
list(APPEND _zan_pm_srcs "${CMAKE_SOURCE_DIR}/src/compiler/Packaging/Der.zan")
list(APPEND _zan_pm_srcs "${CMAKE_SOURCE_DIR}/src/compiler/Packaging/P256.zan")
list(SORT _zan_pm_srcs)
set(_zan_pm_exe "${CMAKE_BINARY_DIR}/zan-pm${CMAKE_EXECUTABLE_SUFFIX}")
add_custom_command(OUTPUT "${_zan_pm_exe}"
    COMMAND "${_zanc2_tool_compiler}"
            ${_zan_pm_srcs}
            --auto-stdlib --stdlib-path "${CMAKE_SOURCE_DIR}/stdlib" ${_zanc2_tool_rt_flags} -O2 -o "${_zan_pm_exe}"
    DEPENDS ${_zanc2_tool_rt_deps} ${_zan_pm_srcs}
    COMMENT "Building pure-Zan zan-pm")
add_custom_target(zan_pm_tool ALL DEPENDS "${_zan_pm_exe}")
if(_zanc2_tool_target_deps)
  add_dependencies(zan_pm_tool ${_zanc2_tool_target_deps})
endif()


# ---- GUI / image / audio / video / game drivers ----
# All self-developed drivers are pure Zan (packages/Zan.Gui, src/drivers, ...)
# and compile into each program; the retired C driver sources are gone and
# nothing builds a zan_gui/zan_image/zan_audio/zan_video/
# zan_game library. ZAN_GUI_AVAILABLE only gates the Gui conformance tests on
# hosts that have a windowing system.
if(WIN32 OR APPLE)
    set(ZAN_GUI_AVAILABLE TRUE)
else()
    find_package(X11)
    set(ZAN_GUI_AVAILABLE ${X11_FOUND})
endif()

# CEF (Zan.Gui.Cef) uses a pure-Zan C-API engine built directly into the package
# (packages/Zan.Gui.Cef/src/Zan/Gui/Cef/CefEngine.zan) and needs no
# C driver build target.

include("${CMAKE_SOURCE_DIR}/cmake/ZanTestsCore.cmake")
include("${CMAKE_SOURCE_DIR}/cmake/ZanTestsConformance.cmake")
include("${CMAKE_SOURCE_DIR}/cmake/ZanTestsPackages.cmake")
include("${CMAKE_SOURCE_DIR}/cmake/ZanTestsPolicyAndTools.cmake")
include("${CMAKE_SOURCE_DIR}/cmake/SelfHostStage2.cmake")
