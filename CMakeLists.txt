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
# runtime sources carries ${ZAN_RT_OBJ_DEFS} (below) for the same reason; this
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
set(ZAN_BUILD_STAGE0 OFF)
if(NOT ZAN_BOOTSTRAP_SEED AND EXISTS "${CMAKE_SOURCE_DIR}/src/compiler_c/main.c")
    set(ZAN_BUILD_STAGE0 ON)
endif()

# ---- Bootstrap Stage0 C Compiler (fallback when ZAN_BOOTSTRAP_SEED is absent) ----
if(ZAN_BUILD_STAGE0)
add_executable(zanc_stage0
    src/compiler_c/main.c
    src/compiler_c/main_options_parse.c
    src/compiler_c/arena.c
    src/compiler_c/diag.c
    src/compiler_c/lexer.c
    src/compiler_c/ast.c
    src/compiler_c/parser.c
    src/compiler_c/genmeta.c
    src/common_c/json.c
    src/compiler_c/nsresolve.c
    src/compiler_c/binder.c
    src/compiler_c/checker.c
    src/compiler_c/definite.c
    src/compiler_c/irgen.c
    src/compiler_c/irgen_abi.c
    src/compiler_c/irgen_arc.c
    src/compiler_c/irgen_async.c
    src/compiler_c/irgen_builtins.c
    src/compiler_c/irgen_call.c
    src/compiler_c/irgen_call_async.c
    src/compiler_c/irgen_call_builtins.c
    src/compiler_c/irgen_call_spec.c
    src/compiler_c/irgen_emit.c
    src/compiler_c/irgen_expr.c
    src/compiler_c/irgen_expr_access.c
    src/compiler_c/irgen_expr_construct.c
    src/compiler_c/irgen_expr_core.c
    src/compiler_c/irgen_expr_dispatch.c
    src/compiler_c/irgen_expr_lambda.c
    src/compiler_c/irgen_expr_ops.c
    src/compiler_c/irgen_generics.c
    src/compiler_c/irgen_manifest.c
    src/compiler_c/irgen_reflect.c
    src/compiler_c/irgen_shard.c
    src/compiler_c/irgen_stmt.c
    src/compiler_c/irgen_weak.c
    src/compiler_c/irgen_compact.cpp
    src/compiler_c/codegen_split.cpp
    src/compiler_c/build_cache.cpp
    src/compiler_c/build_partition.cpp
    src/compiler_c/list_width_hoist.cpp
    src/compiler_c/guard_version.cpp
    src/compiler_c/optimizer.c
    src/compiler_c/opt_tbaa.c
    src/compiler_c/package.c
    src/compiler_c/crosscomp.c
    src/compiler_c/winres.c
    src/compiler_c/embedres.c
    src/packaging/apk.c
    src/packaging/ipa.c
    src/packaging/mobile_postlink.c
    src/compiler_c/builtin_api.c
    src/compiler_c/symbols.c
    src/compiler_c/query.c
    src/compiler_c/markup_check.c
    src/compiler_c/suggest.c
    src/runtime_c/rt_decimal.c
    # compressor side of embedded resources (embedres.c embed_maybe_compress)
    src/common_c/miniz.c
    src/common_c/miniz_tinfl.c
    src/common_c/miniz_tdef.c
)
target_include_directories(zanc_stage0 PRIVATE src/compiler_c src/common_c ${LLVM_INCLUDE_DIRS})
target_compile_features(zanc_stage0 PRIVATE cxx_std_17)
if(MSVC)
    target_link_libraries(zanc_stage0 PRIVATE ${LLVM_LIBS} winhttp)
elseif(WIN32)
    # MinGW: LLVM's static libs are C++ and pull in system libraries. Link with
    # the C++ driver so libstdc++ is resolved correctly, and add the LLVM system
    # libraries explicitly.
    target_link_libraries(zanc_stage0 PRIVATE ${LLVM_LIBS} ${LLVM_SYSTEM_LIBS} winhttp)
    set_target_properties(zanc_stage0 PROPERTIES LINKER_LANGUAGE CXX)
elseif(APPLE)
    # The C++ linker driver provides libc++ on macOS.
    target_link_libraries(zanc_stage0 PRIVATE ${LLVM_LIBS} ${LLVM_SYSTEM_LIBS})
else()
    target_link_libraries(zanc_stage0 PRIVATE ${LLVM_LIBS} ${LLVM_SYSTEM_LIBS} stdc++ m pthread)
endif()
# LLVM_DEFINITIONS is a single STRING ("-DFOO=1 -DBAR=2"); handed to
# target_compile_definitions unsplit it becomes ONE macro whose value is the
# rest of the line — on MSYS2's LLVM 23 that macro is _GLIBCXX_USE_CXX11_ABI,
# and the C++ TU (irgen_compact.cpp) then fails "#if _GLIBCXX_USE_CXX11_ABI"
# with "token '=' is not valid in preprocessor expressions". Split on spaces.
separate_arguments(_llvm_defs_list NATIVE_COMMAND "${LLVM_DEFINITIONS}")
target_compile_definitions(zanc_stage0 PRIVATE ${_llvm_defs_list})
if(WIN32)
    # MSYS2 的 mingw-w64 头（crt 14.0.0.r536+）：裸 <windows.h> 走
    # winscard.h → wtypes.h → rpcndr.h → rpcnsip.h 支路，而 rpcnsip.h 在
    # RPC_NS_HANDLE 有 typedef 之前就使用它，直接编译失败（runner 镜像
    # 升头文件后引爆）。LEAN_AND_MEAN 掐断 winscard/rpc/shell/winsock 支路；
    # zanc 的 Windows 调用面只有 kernel32（CreateProcess 族）与 shell32 的
    # GetProcAddress 动态加载，不依赖任何被排除的头。只对 zanc 生效，
    # lsp/dap 等保持完整 windows.h。
    target_compile_definitions(zanc_stage0 PRIVATE WIN32_LEAN_AND_MEAN)
endif()
if(WIN32)
    # emit_stmt keeps every AST case in one function, so its frame is ~6KB
    # (Release) / far larger in Debug; the stdlib carries else-if chains
    # hundreds of levels deep (Theme.SetToken, IconVector.Draw), and
    # emit_stmt recurses once per chain level. The default 1MB reserve
    # overflows mid-compile (c00000fd/c0000005 after the exe is written, in
    # the next allocation or teardown). The flag depends on the linker clang
    # drives: MSVC-targeting clang uses lld-link (/STACK:N); mingw clang
    # uses GNU ld (--stack N).
    execute_process(COMMAND ${CMAKE_C_COMPILER} -print-target-triple
                    OUTPUT_VARIABLE _zanc_triple
                    OUTPUT_STRIP_TRAILING_WHITESPACE ERROR_QUIET)
    if(_zanc_triple MATCHES "msvc")
        target_link_options(zanc_stage0 PRIVATE -Xlinker;/STACK:33554432)
    else()
        target_link_options(zanc_stage0 PRIVATE -Wl,--stack,33554432)
    endif()
endif()
set_target_properties(zanc_stage0 PROPERTIES RUNTIME_OUTPUT_NAME zanc_stage0)
endif()

# ---- Socket-async reactor object (S4b-2) ----
# Programs that use socket await (await Socket.ReadReady/WriteReady) link a
# small readiness reactor built from src/runtime_c/rt_io.c (epoll/kqueue/IOCP).
# It is compiled here as a standalone object (stackless IO depends only
# on zan_co_ready, which the produced program provides inline). zanc injects
# this object into the link only when a program actually uses socket await (see src/compiler_c/main.c). The object must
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
# rt_crash.h's POSIX surface is documented to run with _GNU_SOURCE ("the
# runtime builds define it"): SA_ONSTACK lives on glibc's __USE_GNU tier (a
# plain -std=c11 object does not see it), dladdr crash symbolization and
# gmtime_r likewise. These objects are built with explicit strict flags, so
# carry the feature macro here. Windows/MinGW takes no definitions (the
# glibc feature tiers do not exist there).
if(NOT WIN32)
    set(ZAN_RT_OBJ_DEFS -D_GNU_SOURCE)
else()
    set(ZAN_RT_OBJ_DEFS)
endif()
# Use Clang targeting the MinGW GNU COFF ABI for runtime objects on Windows when
# available so every function and data item gets IMAGE_SCN_LNK_COMDAT and
# associative .pdata/.xdata; TDM-GCC emits non-COMDAT .text$ sections and keeps
# dead runtime code/tables alive even under --gc-sections.
set(ZAN_RT_OBJ_OPT -Os)
set(ZAN_RT_OBJ_FLAGS)
if(WIN32)
    if(CMAKE_C_COMPILER_ID MATCHES "Clang")
        set(ZAN_RT_OBJ_CC ${CMAKE_C_COMPILER})
        if(CMAKE_SYSTEM_PROCESSOR MATCHES "^(ARM64|aarch64|arm64)$")
            set(_zan_rt_win_arch "aarch64")
        else()
            set(_zan_rt_win_arch "x86_64")
        endif()
        list(APPEND ZAN_RT_OBJ_FLAGS "--target=${_zan_rt_win_arch}-w64-windows-gnu")
        if(_zan_mingw_root)
            list(APPEND ZAN_RT_OBJ_FLAGS
                 "--sysroot=${_zan_mingw_root}"
                 "-isystem" "${_zan_mingw_root}/${_zan_rt_win_arch}-w64-mingw32/include")
        endif()
        set(ZAN_RT_OBJ_SECTIONS -ffunction-sections -fdata-sections)
    else()
        set(ZAN_RT_OBJ_CC ${ZAN_RT_IO_CC})
        get_filename_component(_zan_rt_cc_name "${ZAN_RT_OBJ_CC}" NAME)
        string(TOLOWER "${_zan_rt_cc_name}" _zan_rt_cc_name)
        if(_zan_rt_cc_name MATCHES "^(cl|clang-cl)([.]exe)?$")
            set(ZAN_RT_OBJ_SECTIONS)
        else()
            set(ZAN_RT_OBJ_SECTIONS -ffunction-sections -fno-data-sections)
        endif()
    endif()
elseif(MSVC)
    set(ZAN_RT_OBJ_CC ${ZAN_RT_IO_CC})
    set(ZAN_RT_OBJ_SECTIONS)
else()
    set(ZAN_RT_OBJ_CC ${ZAN_RT_IO_CC})
    set(ZAN_RT_OBJ_SECTIONS -ffunction-sections -fdata-sections)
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

if(ZAN_BUILD_STAGE0)
set(ZAN_RT_IO_OBJ "${CMAKE_BINARY_DIR}/zanrt_io${CMAKE_C_OUTPUT_EXTENSION}")
if(ZAN_PURE_ZAN_RUNTIME AND NOT CMAKE_CROSSCOMPILING AND (WIN32 OR CMAKE_SYSTEM_NAME STREQUAL "Linux" OR APPLE))
    add_custom_command(
        OUTPUT ${ZAN_RT_IO_OBJ}
        COMMAND $<TARGET_FILE:zanc_stage0> -c -O2 --no-runtime-checks
                ${ZAN_RT_IO_ZAN_SRCS}
                -o ${ZAN_RT_IO_OBJ}
        COMMAND ${CMAKE_COMMAND} -E copy_if_different
                ${ZAN_RT_IO_OBJ} $<TARGET_FILE_DIR:zanc_stage0>/zanrt_io${CMAKE_C_OUTPUT_EXTENSION}
        DEPENDS zanc_stage0 ${ZAN_RT_IO_ZAN_SRCS}
        COMMENT "Building socket-async reactor object in pure Zan (zanrt_io)"
        VERBATIM)
    add_custom_target(zanrt_io ALL DEPENDS ${ZAN_RT_IO_OBJ})
    target_compile_definitions(zanc_stage0 PRIVATE ZAN_RT_IO_OBJ="${ZAN_RT_IO_OBJ}")
else()
    add_custom_command(
        OUTPUT ${ZAN_RT_IO_OBJ}
        COMMAND ${ZAN_RT_OBJ_CC} ${ZAN_RT_OBJ_FLAGS} ${ZAN_RT_OBJ_DEFS} -DZAN_IO_STACKLESS_ONLY
                -I ${CMAKE_SOURCE_DIR}/src/runtime_c ${ZAN_RT_OBJ_OPT} ${ZAN_RT_OBJ_SECTIONS}
                -c ${CMAKE_SOURCE_DIR}/src/runtime_c/rt_io.c -o ${ZAN_RT_IO_OBJ}
        DEPENDS ${CMAKE_SOURCE_DIR}/src/runtime_c/rt_io.c
                ${CMAKE_SOURCE_DIR}/src/runtime_c/rt_io.h
                ${CMAKE_SOURCE_DIR}/src/runtime_c/rt_co.h
                ${CMAKE_SOURCE_DIR}/src/runtime_c/rt_timer.h
                ${CMAKE_SOURCE_DIR}/src/common_c/host_oom.h
                ${CMAKE_SOURCE_DIR}/src/runtime_c/rt_crash.h
                ${CMAKE_SOURCE_DIR}/src/runtime_c/io/rt_io_addr.c
                ${CMAKE_SOURCE_DIR}/src/runtime_c/io/rt_io_dns.c
                ${CMAKE_SOURCE_DIR}/src/runtime_c/io/rt_io_co_pool.c
                ${CMAKE_SOURCE_DIR}/src/runtime_c/io/rt_io_co_sched.c
                ${CMAKE_SOURCE_DIR}/src/runtime_c/io/rt_io_gate.c
                ${CMAKE_SOURCE_DIR}/src/runtime_c/io/rt_io_epoll.c
                ${CMAKE_SOURCE_DIR}/src/runtime_c/io/rt_io_kqueue.c
                ${CMAKE_SOURCE_DIR}/src/runtime_c/io/rt_io_iocp.c
                ${CMAKE_SOURCE_DIR}/src/runtime_c/io/rt_io_select.c
        COMMENT "Building socket-async reactor object (zanrt_io)"
        VERBATIM)
    add_custom_target(zanrt_io ALL DEPENDS ${ZAN_RT_IO_OBJ})
    add_dependencies(zanc_stage0 zanrt_io)
    target_compile_definitions(zanc_stage0 PRIVATE ZAN_RT_IO_OBJ="${ZAN_RT_IO_OBJ}")
    add_custom_command(TARGET zanc_stage0 POST_BUILD
        COMMAND ${CMAKE_COMMAND} -E copy_if_different
                ${ZAN_RT_IO_OBJ} $<TARGET_FILE_DIR:zanc_stage0>/zanrt_io${CMAKE_C_OUTPUT_EXTENSION}
        VERBATIM)
endif()

# ---- Unified timer runtime (S4b-2: Task.Delay / Timer min-heap) ----
# irgen emits zan_timer_* calls from every program's inline coroutine driver
# (and rt_io.c calls them too), so every native-linked program needs this
# object; zanc injects it unconditionally on native builds (see main.c).
# Compiled with the same compiler as the reactor so the object matches the
# ABI of zanc's emitted objects.
set(ZAN_RT_TIMER_OBJ "${CMAKE_BINARY_DIR}/zanrt_timer${CMAKE_C_OUTPUT_EXTENSION}")
set(ZAN_RT_TIMER_BASE_OBJ "${CMAKE_BINARY_DIR}/zanrt_timer_base${CMAKE_C_OUTPUT_EXTENSION}")
set(ZAN_RT_TIMER_DIAG_OBJ "${CMAKE_BINARY_DIR}/zanrt_timer_diag${CMAKE_C_OUTPUT_EXTENSION}")
set(ZAN_RT_TIMER_SCHED_OBJ "${CMAKE_BINARY_DIR}/zanrt_timer_sched${CMAKE_C_OUTPUT_EXTENSION}")
set(ZAN_RT_TIMER_GC_OBJ "${CMAKE_BINARY_DIR}/zanrt_timer_gc${CMAKE_C_OUTPUT_EXTENSION}")
set(ZAN_RT_TIMER_DBL_OBJ "${CMAKE_BINARY_DIR}/zanrt_timer_dbl${CMAKE_C_OUTPUT_EXTENSION}")
set(ZAN_RT_TIMER_ARCHIVE "${CMAKE_BINARY_DIR}/libzantimer.a")
if(ZAN_PURE_ZAN_RUNTIME AND NOT CMAKE_CROSSCOMPILING AND (WIN32 OR CMAKE_SYSTEM_NAME STREQUAL "Linux" OR APPLE))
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
    set(ZAN_RT_TIMER_ZAN_SRCS
        ${ZAN_RT_TIMER_ABI_SRC}
        ${CMAKE_SOURCE_DIR}/src/runtime/timer/rt_timer_plat.zan
        ${CMAKE_SOURCE_DIR}/src/runtime/timer/rt_timer_defer.zan
        ${CMAKE_SOURCE_DIR}/src/runtime/timer/rt_timer_diag.zan
        ${CMAKE_SOURCE_DIR}/src/runtime/timer/rt_timer_core.zan
        ${CMAKE_SOURCE_DIR}/src/runtime/timer/rt_timer_co.zan
        ${CMAKE_SOURCE_DIR}/src/runtime/timer/rt_timer_misc.zan
        ${CMAKE_SOURCE_DIR}/src/runtime/timer/rt_timer_task.zan
        ${CMAKE_SOURCE_DIR}/src/runtime/timer/rt_timer_gc.zan
        ${CMAKE_SOURCE_DIR}/src/runtime/timer/rt_timer_gc_collect.zan
        ${CMAKE_SOURCE_DIR}/src/runtime/timer/rt_timer_leak.zan
        ${ZAN_RT_TIMER_DBL_ZAN_SRC})
    add_custom_command(
        OUTPUT ${ZAN_RT_TIMER_OBJ}
               ${ZAN_RT_TIMER_BASE_OBJ}
               ${ZAN_RT_TIMER_DIAG_OBJ}
               ${ZAN_RT_TIMER_SCHED_OBJ}
               ${ZAN_RT_TIMER_GC_OBJ}
               ${ZAN_RT_TIMER_DBL_OBJ}
               ${ZAN_RT_TIMER_ARCHIVE}
        COMMAND $<TARGET_FILE:zanc_stage0> -c -Os --no-runtime-checks
                ${ZAN_RT_TIMER_ZAN_SRCS}
                -o ${ZAN_RT_TIMER_OBJ}
        COMMAND $<TARGET_FILE:zanc_stage0> -c -Os --no-runtime-checks
                ${ZAN_RT_TIMER_BASE_ZAN_SRCS}
                -o ${ZAN_RT_TIMER_BASE_OBJ}
        COMMAND $<TARGET_FILE:zanc_stage0> -c -Os --no-runtime-checks
                ${ZAN_RT_TIMER_DIAG_ZAN_SRCS}
                -o ${ZAN_RT_TIMER_DIAG_OBJ}
        COMMAND $<TARGET_FILE:zanc_stage0> -c -Os --no-runtime-checks
                ${ZAN_RT_TIMER_SCHED_ZAN_SRCS}
                -o ${ZAN_RT_TIMER_SCHED_OBJ}
        COMMAND $<TARGET_FILE:zanc_stage0> -c -Os --no-runtime-checks
                ${ZAN_RT_TIMER_GC_ZAN_SRCS}
                -o ${ZAN_RT_TIMER_GC_OBJ}
        COMMAND $<TARGET_FILE:zanc_stage0> -c -Os --no-runtime-checks
                ${ZAN_RT_TIMER_DBL_ZAN_SRC}
                -o ${ZAN_RT_TIMER_DBL_OBJ}
        COMMAND ${CMAKE_COMMAND} -E rm -f ${ZAN_RT_TIMER_ARCHIVE}
        COMMAND ${CMAKE_AR} rc ${ZAN_RT_TIMER_ARCHIVE}
                ${ZAN_RT_TIMER_GC_OBJ}
                ${ZAN_RT_TIMER_SCHED_OBJ}
                ${ZAN_RT_TIMER_DIAG_OBJ}
                ${ZAN_RT_TIMER_BASE_OBJ}
                ${ZAN_RT_TIMER_DBL_OBJ}
        COMMAND ${CMAKE_RANLIB} ${ZAN_RT_TIMER_ARCHIVE}
        COMMAND ${CMAKE_COMMAND} -E copy_if_different
                ${ZAN_RT_TIMER_OBJ} $<TARGET_FILE_DIR:zanc_stage0>/zanrt_timer${CMAKE_C_OUTPUT_EXTENSION}
        COMMAND ${CMAKE_COMMAND} -E copy_if_different
                ${ZAN_RT_TIMER_ARCHIVE} $<TARGET_FILE_DIR:zanc_stage0>/libzantimer.a
        DEPENDS zanc_stage0 ${ZAN_RT_TIMER_ZAN_SRCS} ${ZAN_RT_TIMER_BRIDGE_SRC} ${ZAN_RT_TIMER_DIAG_BRIDGE_SRC}
        COMMENT "Building 5-way split timer runtime object/archive in pure Zan (zanrt_timer)"
        VERBATIM)
    add_custom_target(zanrt_timer ALL DEPENDS ${ZAN_RT_TIMER_OBJ} ${ZAN_RT_TIMER_ARCHIVE})
    target_compile_definitions(zanc_stage0 PRIVATE
        ZAN_RT_TIMER_OBJ="${ZAN_RT_TIMER_OBJ}"
        ZAN_RT_TIMER_ARCHIVE="${ZAN_RT_TIMER_ARCHIVE}")
else()
    add_custom_command(
        OUTPUT ${ZAN_RT_TIMER_OBJ} ${ZAN_RT_TIMER_ARCHIVE}
        COMMAND ${ZAN_RT_OBJ_CC} ${ZAN_RT_OBJ_FLAGS} ${ZAN_RT_OBJ_DEFS} -std=c11
                -I ${CMAKE_SOURCE_DIR}/src/runtime_c ${ZAN_RT_OBJ_OPT} ${ZAN_RT_OBJ_SECTIONS}
                -c ${CMAKE_SOURCE_DIR}/src/runtime_c/rt_timer.c -o ${ZAN_RT_TIMER_OBJ}
        COMMAND ${CMAKE_COMMAND} -E rm -f ${ZAN_RT_TIMER_ARCHIVE}
        COMMAND ${CMAKE_AR} rc ${ZAN_RT_TIMER_ARCHIVE} ${ZAN_RT_TIMER_OBJ}
        COMMAND ${CMAKE_RANLIB} ${ZAN_RT_TIMER_ARCHIVE}
        DEPENDS ${CMAKE_SOURCE_DIR}/src/runtime_c/rt_timer.c
                ${CMAKE_SOURCE_DIR}/src/runtime_c/rt_timer.h
                ${CMAKE_SOURCE_DIR}/src/common_c/host_oom.h
                ${CMAKE_SOURCE_DIR}/src/runtime_c/rt_crash.h
                ${CMAKE_SOURCE_DIR}/src/runtime_c/timer/rt_timer_diag.c
                ${CMAKE_SOURCE_DIR}/src/runtime_c/timer/rt_timer_core.c
                ${CMAKE_SOURCE_DIR}/src/runtime_c/timer/rt_timer_co.c
                ${CMAKE_SOURCE_DIR}/src/runtime_c/timer/rt_timer_task.c
                ${CMAKE_SOURCE_DIR}/src/runtime_c/timer/rt_timer_misc.c
                ${CMAKE_SOURCE_DIR}/src/runtime_c/timer/rt_timer_gc.c
                ${CMAKE_SOURCE_DIR}/src/runtime_c/timer/rt_timer_leak.c
                ${CMAKE_SOURCE_DIR}/src/runtime_c/timer/rt_timer_defer.c
                ${CMAKE_SOURCE_DIR}/src/runtime_c/rt_siphash.h
        COMMENT "Building unified timer runtime object/archive (zanrt_timer)"
        VERBATIM)
    add_custom_target(zanrt_timer ALL DEPENDS ${ZAN_RT_TIMER_OBJ} ${ZAN_RT_TIMER_ARCHIVE})
    add_dependencies(zanc_stage0 zanrt_timer)
    target_compile_definitions(zanc_stage0 PRIVATE
        ZAN_RT_TIMER_OBJ="${ZAN_RT_TIMER_OBJ}"
        ZAN_RT_TIMER_ARCHIVE="${ZAN_RT_TIMER_ARCHIVE}")
    add_custom_command(TARGET zanc_stage0 POST_BUILD
        COMMAND ${CMAKE_COMMAND} -E copy_if_different
                ${ZAN_RT_TIMER_OBJ} $<TARGET_FILE_DIR:zanc_stage0>/zanrt_timer${CMAKE_C_OUTPUT_EXTENSION}
        COMMAND ${CMAKE_COMMAND} -E copy_if_different
                ${ZAN_RT_TIMER_ARCHIVE} $<TARGET_FILE_DIR:zanc_stage0>/libzantimer.a
        VERBATIM)
endif()

# ---- Crash reporter / guard-recovery runtime (B-ID106: rt_crash.h 拆出) ----
# rt_io.c calls zan__crash_install and gui_runtime.c calls zan__guard_call /
# zan__guard_recovered_count, so every program linking zanrt_io.o (all native
# builds) and every zan_gui consumer needs this object next to zanrt_timer.o.
# Compiled with the same compiler/flags as the reactor for ABI match.
set(ZAN_RT_CRASH_OBJ "${CMAKE_BINARY_DIR}/zanrt_crash${CMAKE_C_OUTPUT_EXTENSION}")
set(ZAN_RT_CRASH_ARCHIVE "${CMAKE_BINARY_DIR}/libzancrash.a")
if(ZAN_PURE_ZAN_RUNTIME AND NOT CMAKE_CROSSCOMPILING AND (WIN32 OR CMAKE_SYSTEM_NAME STREQUAL "Linux" OR APPLE))
    set(ZAN_RT_CRASH_ZAN_SRCS
        ${CMAKE_SOURCE_DIR}/src/runtime/crash/rt_crash_win_io.zan
        ${CMAKE_SOURCE_DIR}/src/runtime/crash/rt_crash_win_guard.zan
        ${CMAKE_SOURCE_DIR}/src/runtime/crash/rt_crash_posix.zan)
    add_custom_command(
        OUTPUT ${ZAN_RT_CRASH_OBJ} ${ZAN_RT_CRASH_ARCHIVE}
        COMMAND $<TARGET_FILE:zanc_stage0> -c -Os --no-runtime-checks
                ${ZAN_RT_CRASH_ZAN_SRCS}
                -o ${ZAN_RT_CRASH_OBJ}
        COMMAND ${CMAKE_COMMAND} -E rm -f ${ZAN_RT_CRASH_ARCHIVE}
        COMMAND ${CMAKE_AR} rc ${ZAN_RT_CRASH_ARCHIVE} ${ZAN_RT_CRASH_OBJ}
        COMMAND ${CMAKE_RANLIB} ${ZAN_RT_CRASH_ARCHIVE}
        COMMAND ${CMAKE_COMMAND} -E copy_if_different
                ${ZAN_RT_CRASH_OBJ} $<TARGET_FILE_DIR:zanc_stage0>/zanrt_crash${CMAKE_C_OUTPUT_EXTENSION}
        COMMAND ${CMAKE_COMMAND} -E copy_if_different
                ${ZAN_RT_CRASH_ARCHIVE} $<TARGET_FILE_DIR:zanc_stage0>/libzancrash.a
        DEPENDS zanc_stage0 ${ZAN_RT_CRASH_ZAN_SRCS}
        COMMENT "Building crash reporter runtime object/archive in pure Zan (zanrt_crash)"
        VERBATIM)
    add_custom_target(zanrt_crash ALL DEPENDS ${ZAN_RT_CRASH_OBJ} ${ZAN_RT_CRASH_ARCHIVE})
    target_compile_definitions(zanc_stage0 PRIVATE
        ZAN_RT_CRASH_OBJ="${ZAN_RT_CRASH_OBJ}"
        ZAN_RT_CRASH_ARCHIVE="${ZAN_RT_CRASH_ARCHIVE}")
else()
    add_custom_command(
        OUTPUT ${ZAN_RT_CRASH_OBJ} ${ZAN_RT_CRASH_ARCHIVE}
        COMMAND ${ZAN_RT_OBJ_CC} ${ZAN_RT_OBJ_FLAGS} ${ZAN_RT_OBJ_DEFS} -std=c11
                -I ${CMAKE_SOURCE_DIR}/src/runtime_c ${ZAN_RT_OBJ_OPT} ${ZAN_RT_OBJ_SECTIONS}
                -c ${CMAKE_SOURCE_DIR}/src/runtime_c/rt_crash.c -o ${ZAN_RT_CRASH_OBJ}
        COMMAND ${CMAKE_COMMAND} -E rm -f ${ZAN_RT_CRASH_ARCHIVE}
        COMMAND ${CMAKE_AR} rc ${ZAN_RT_CRASH_ARCHIVE} ${ZAN_RT_CRASH_OBJ}
        COMMAND ${CMAKE_RANLIB} ${ZAN_RT_CRASH_ARCHIVE}
        DEPENDS ${CMAKE_SOURCE_DIR}/src/runtime_c/rt_crash.c
                ${CMAKE_SOURCE_DIR}/src/runtime_c/rt_crash.h
                ${CMAKE_SOURCE_DIR}/src/runtime_c/crash/rt_crash_win_io.c
                ${CMAKE_SOURCE_DIR}/src/runtime_c/crash/rt_crash_win_sym.c
                ${CMAKE_SOURCE_DIR}/src/runtime_c/crash/rt_crash_win_guard.c
                ${CMAKE_SOURCE_DIR}/src/runtime_c/crash/rt_crash_posix.c
        COMMENT "Building crash reporter runtime object/archive (zanrt_crash)"
        VERBATIM)
    add_custom_target(zanrt_crash ALL DEPENDS ${ZAN_RT_CRASH_OBJ} ${ZAN_RT_CRASH_ARCHIVE})
    add_dependencies(zanc_stage0 zanrt_crash)
    target_compile_definitions(zanc_stage0 PRIVATE
        ZAN_RT_CRASH_OBJ="${ZAN_RT_CRASH_OBJ}"
        ZAN_RT_CRASH_ARCHIVE="${ZAN_RT_CRASH_ARCHIVE}")
    add_custom_command(TARGET zanc_stage0 POST_BUILD
        COMMAND ${CMAKE_COMMAND} -E copy_if_different
                ${ZAN_RT_CRASH_OBJ} $<TARGET_FILE_DIR:zanc_stage0>/zanrt_crash${CMAKE_C_OUTPUT_EXTENSION}
        COMMAND ${CMAKE_COMMAND} -E copy_if_different
                ${ZAN_RT_CRASH_ARCHIVE} $<TARGET_FILE_DIR:zanc_stage0>/libzancrash.a
        VERBATIM)
endif()

# ---- Hardware/SIMD runtime: one archive member per feature family ----
# JSON scanning must not load SHA/AES/SM4 just because all exports once lived
# in zan_crypto.obj. The compatibility aggregate remains a native-test input;
# every production toolchain compiles the hw sources independently.
file(GLOB ZAN_RT_CRYPTO_TUS CONFIGURE_DEPENDS
    "${CMAKE_SOURCE_DIR}/src/accel_c/hw/rt_hw_*.c")
file(GLOB ZAN_RT_CRYPTO_HEADERS CONFIGURE_DEPENDS
    "${CMAKE_SOURCE_DIR}/src/accel_c/hw/*.h")
list(APPEND ZAN_RT_CRYPTO_HEADERS ${CMAKE_SOURCE_DIR}/src/accel_c/zan_hw_accel.h)
set(ZAN_RT_CRYPTO_SOURCES
    ${CMAKE_SOURCE_DIR}/src/accel_c/zan_hw_accel.c
    ${ZAN_RT_CRYPTO_HEADERS} ${ZAN_RT_CRYPTO_TUS})

# Bundled runtime archives use the same member boundaries with their own compiler/ABI.
function(zan_add_crypto_archive archive compiler object_prefix pure_asym)
    set(_crypto_extra_flags ${ARGN})
    get_filename_component(_crypto_archive_dir "${archive}" DIRECTORY)
    set(_crypto_objects)
    foreach(_crypto_src IN LISTS ZAN_RT_CRYPTO_TUS)
        get_filename_component(_crypto_stem "${_crypto_src}" NAME_WE)
        set(_crypto_obj "${CMAKE_BINARY_DIR}/${object_prefix}_${_crypto_stem}${CMAKE_C_OUTPUT_EXTENSION}")
        if(pure_asym AND _crypto_stem STREQUAL "rt_hw_asym")
            add_custom_command(
                OUTPUT ${_crypto_obj}
                COMMAND $<TARGET_FILE:zanc_stage0> -c -O2 --no-runtime-checks
                        ${CMAKE_SOURCE_DIR}/src/runtime/rt_hw_asym.zan
                        -o ${_crypto_obj}
                DEPENDS zanc_stage0 ${CMAKE_SOURCE_DIR}/src/runtime/rt_hw_asym.zan
                COMMENT "Building ${_crypto_stem} in pure Zan for ${object_prefix}"
                VERBATIM)
        else()
            add_custom_command(
                OUTPUT ${_crypto_obj}
                COMMAND ${compiler} ${ZAN_RT_OBJ_DEFS} -std=c11
                        -I ${CMAKE_SOURCE_DIR}/src/accel_c -I ${CMAKE_SOURCE_DIR}/src/runtime_c
                        ${_crypto_extra_flags} -c ${_crypto_src}
                        -MMD -MF "${_crypto_obj}.d" -MT "${_crypto_obj}" -o ${_crypto_obj}
                DEPENDS ${_crypto_src} ${ZAN_RT_CRYPTO_HEADERS}
                DEPFILE "${_crypto_obj}.d"
                COMMENT "Building ${_crypto_stem} for ${object_prefix}"
                VERBATIM)
        endif()
        list(APPEND _crypto_objects ${_crypto_obj})
    endforeach()
    if(pure_asym)
        add_custom_command(
            OUTPUT ${archive}
            COMMAND ${CMAKE_COMMAND} -E rm -f ${archive}
            COMMAND ${CMAKE_AR} rc ${archive} ${_crypto_objects}
            COMMAND ${CMAKE_RANLIB} ${archive}
            COMMAND ${CMAKE_COMMAND} -E copy_if_different
                    ${archive}
                    $<TARGET_FILE_DIR:zanc_stage0>/libzancrypto${CMAKE_C_STATIC_LIBRARY_SUFFIX}
            DEPENDS ${_crypto_objects}
            COMMENT "Archiving hardware/SIMD + pure-Zan asym members (${object_prefix})"
            VERBATIM)
    else()
        add_custom_command(
            OUTPUT ${archive}
            COMMAND ${CMAKE_COMMAND} -E make_directory ${_crypto_archive_dir}
            COMMAND ${CMAKE_COMMAND} -E rm -f ${archive}
            COMMAND ${CMAKE_AR} rc ${archive} ${_crypto_objects}
            COMMAND ${CMAKE_RANLIB} ${archive}
            DEPENDS ${_crypto_objects}
            COMMENT "Archiving hardware/SIMD feature members (${object_prefix})"
            VERBATIM)
    endif()
endfunction()

set(ZAN_RT_CRYPTO_ARCHIVE "${CMAKE_BINARY_DIR}/libzancrypto.a")
set(_host_crypto_pure_asym FALSE)
if(ZAN_PURE_ZAN_RUNTIME AND NOT CMAKE_CROSSCOMPILING)
    set(_host_crypto_pure_asym TRUE)
endif()
zan_add_crypto_archive("${ZAN_RT_CRYPTO_ARCHIVE}" "${ZAN_RT_OBJ_CC}"
    libzancrypto ${_host_crypto_pure_asym}
    ${ZAN_RT_OBJ_FLAGS} ${ZAN_RT_OBJ_OPT} ${ZAN_RT_OBJ_SECTIONS})
add_custom_target(zanrt_crypto ALL DEPENDS ${ZAN_RT_CRYPTO_ARCHIVE})
target_compile_definitions(zanc_stage0 PRIVATE ZAN_RT_CRYPTO_ARCHIVE="${ZAN_RT_CRYPTO_ARCHIVE}")
if(NOT _host_crypto_pure_asym)
    add_dependencies(zanc_stage0 zanrt_crypto)
    add_custom_command(TARGET zanc_stage0 POST_BUILD
        COMMAND ${CMAKE_COMMAND} -E copy_if_different
                ${ZAN_RT_CRYPTO_ARCHIVE}
                $<TARGET_FILE_DIR:zanc_stage0>/libzancrypto${CMAKE_C_STATIC_LIBRARY_SUFFIX}
        VERBATIM)
endif()

# Generic embedded-resource read API (src/runtime/zan_embed_api.zan). The data
# table is registered by a generated object (scripts/gen_embed.ps1) when a
# program embeds resources; the API object itself is injected whenever a
# program *references* the zan_embed_* functions (e.g. any GUI program calling
# Skin.EmbedRead), so linking succeeds even with nothing embedded (reads return
# empty).
set(ZAN_EMBED_OBJ "${CMAKE_BINARY_DIR}/zan_embed_api${CMAKE_C_OUTPUT_EXTENSION}")
if(ZAN_PURE_ZAN_RUNTIME AND NOT CMAKE_CROSSCOMPILING)
    add_custom_command(
        OUTPUT ${ZAN_EMBED_OBJ}
        COMMAND $<TARGET_FILE:zanc_stage0> -c -O2 --no-runtime-checks
                ${CMAKE_SOURCE_DIR}/src/runtime/zan_embed_api.zan
                -o ${ZAN_EMBED_OBJ}
        COMMAND ${CMAKE_COMMAND} -E copy_if_different
                ${ZAN_EMBED_OBJ} $<TARGET_FILE_DIR:zanc_stage0>/zan_embed_api${CMAKE_C_OUTPUT_EXTENSION}
        DEPENDS zanc_stage0
                ${CMAKE_SOURCE_DIR}/src/runtime/zan_embed_api.zan
        COMMENT "Building embedded-resource API object in pure Zan (zan_embed_api)"
        VERBATIM)
    add_custom_target(zan_embed_api ALL DEPENDS ${ZAN_EMBED_OBJ})
else()
    add_custom_command(
        OUTPUT ${ZAN_EMBED_OBJ}
        COMMAND ${ZAN_RT_OBJ_CC} ${ZAN_RT_OBJ_FLAGS} ${ZAN_RT_OBJ_OPT} ${ZAN_RT_OBJ_SECTIONS}
                -I ${CMAKE_SOURCE_DIR}/src/embed_c -I ${CMAKE_SOURCE_DIR}/src/runtime_c
                -c ${CMAKE_SOURCE_DIR}/src/embed_c/zan_embed_api.c
                -o ${ZAN_EMBED_OBJ}
        DEPENDS ${CMAKE_SOURCE_DIR}/src/embed_c/zan_embed_api.c
                ${CMAKE_SOURCE_DIR}/src/embed_c/zan_embed_string.h
                ${CMAKE_SOURCE_DIR}/src/common_c/zan_abi.h
                ${CMAKE_SOURCE_DIR}/src/common_c/host_oom.h
        COMMENT "Building embedded-resource API object (zan_embed_api)"
        VERBATIM)
    add_custom_target(zan_embed_api ALL DEPENDS ${ZAN_EMBED_OBJ})
    add_dependencies(zanc_stage0 zan_embed_api)
endif()
target_compile_definitions(zanc_stage0 PRIVATE ZAN_EMBED_OBJ="${ZAN_EMBED_OBJ}")

# Compressed-resource decoder (src/runtime/zan_inflate.zan; C fallback in
# src/embed_c/zan_inflate.c + vendored miniz).
# zanc's --embed bakes deflate-compressed payloads and the inline read API it
# emits calls zan_embed_decode/rawlen/uncrypt here; the object is linked next to
# zanc like ZAN_EMBED_OBJ and injected whenever a program embeds resources
# (irgen.uses_inflate).
set(ZAN_INFLATE_OBJ "${CMAKE_BINARY_DIR}/zan_inflate${CMAKE_C_OUTPUT_EXTENSION}")
if(ZAN_PURE_ZAN_RUNTIME AND NOT CMAKE_CROSSCOMPILING)
    add_custom_command(
        OUTPUT ${ZAN_INFLATE_OBJ}
        COMMAND $<TARGET_FILE:zanc_stage0> -c -O2 --no-runtime-checks
                ${CMAKE_SOURCE_DIR}/src/runtime/zan_inflate.zan
                -o ${ZAN_INFLATE_OBJ}
        COMMAND ${CMAKE_COMMAND} -E copy_if_different
                ${ZAN_INFLATE_OBJ} $<TARGET_FILE_DIR:zanc_stage0>/zan_inflate${CMAKE_C_OUTPUT_EXTENSION}
        DEPENDS zanc_stage0
                ${CMAKE_SOURCE_DIR}/src/runtime/zan_inflate.zan
        COMMENT "Building embedded-resource inflate object in pure Zan (zan_inflate)"
        VERBATIM)
    add_custom_target(zan_inflate ALL DEPENDS ${ZAN_INFLATE_OBJ})
else()
    add_custom_command(
        OUTPUT ${ZAN_INFLATE_OBJ}
        COMMAND ${ZAN_RT_OBJ_CC} ${ZAN_RT_OBJ_FLAGS} ${ZAN_RT_OBJ_OPT} ${ZAN_RT_OBJ_SECTIONS}
                -DMINIZ_NO_ARCHIVE_APIS -DMINIZ_NO_ZIP_APIS -DMINIZ_NO_STDIO
                -DMINIZ_NO_TIME -DMINIZ_NO_ARCHIVE_WRITERS
                -I ${CMAKE_SOURCE_DIR}/src/common_c
                -c ${CMAKE_SOURCE_DIR}/src/embed_c/zan_inflate.c
                -o ${ZAN_INFLATE_OBJ}
        DEPENDS ${CMAKE_SOURCE_DIR}/src/embed_c/zan_inflate.c
                ${CMAKE_SOURCE_DIR}/src/embed_c/zan_embed_string.h
                ${CMAKE_SOURCE_DIR}/src/common_c/zan_abi.h
                ${CMAKE_SOURCE_DIR}/src/common_c/miniz.c
                ${CMAKE_SOURCE_DIR}/src/common_c/miniz_tinfl.c
                ${CMAKE_SOURCE_DIR}/src/common_c/miniz_tdef.c
                ${CMAKE_SOURCE_DIR}/src/common_c/miniz.h
        COMMENT "Building embedded-resource inflate object (zan_inflate)"
        VERBATIM)
    add_custom_target(zan_inflate ALL DEPENDS ${ZAN_INFLATE_OBJ})
    add_dependencies(zanc_stage0 zan_inflate)
endif()
target_compile_definitions(zanc_stage0 PRIVATE ZAN_INFLATE_OBJ="${ZAN_INFLATE_OBJ}")

# zanc itself hosts the compressor side (embed_maybe_compress in embedres.c):
# full miniz, still no zip (miniz_zip.c is not compiled).
target_sources(zanc_stage0 PRIVATE
    ${CMAKE_SOURCE_DIR}/src/common_c/miniz.c
    ${CMAKE_SOURCE_DIR}/src/common_c/miniz_tinfl.c
    ${CMAKE_SOURCE_DIR}/src/common_c/miniz_tdef.c)

# Multi-worker variant of the reactor: same source compiled with -DZAN_CO_DRIVER
# so it also supplies the thread-pool cooperative coroutine driver. zanc links
# this object (instead of the single-thread zanrt_io) when a program is built
# with --async-workers; the emitted program then omits its inline driver.
set(ZAN_RT_IO_MT_OBJ "${CMAKE_BINARY_DIR}/zanrt_io_mt${CMAKE_C_OUTPUT_EXTENSION}")
if(ZAN_PURE_ZAN_RUNTIME AND NOT CMAKE_CROSSCOMPILING AND (WIN32 OR CMAKE_SYSTEM_NAME STREQUAL "Linux" OR APPLE))
    add_custom_command(
        OUTPUT ${ZAN_RT_IO_MT_OBJ}
        COMMAND $<TARGET_FILE:zanc_stage0> -c -O2 --no-runtime-checks -DZAN_CO_DRIVER
                ${ZAN_RT_IO_ZAN_SRCS}
                -o ${ZAN_RT_IO_MT_OBJ}
        COMMAND ${CMAKE_COMMAND} -E copy_if_different
                ${ZAN_RT_IO_MT_OBJ} $<TARGET_FILE_DIR:zanc_stage0>/zanrt_io_mt${CMAKE_C_OUTPUT_EXTENSION}
        DEPENDS zanc_stage0 ${ZAN_RT_IO_ZAN_SRCS}
        COMMENT "Building multi-worker reactor object in pure Zan (zanrt_io_mt)"
        VERBATIM)
    add_custom_target(zanrt_io_mt ALL DEPENDS ${ZAN_RT_IO_MT_OBJ})
    target_compile_definitions(zanc_stage0 PRIVATE ZAN_RT_IO_MT_OBJ="${ZAN_RT_IO_MT_OBJ}")
else()
    add_custom_command(
        OUTPUT ${ZAN_RT_IO_MT_OBJ}
        COMMAND ${ZAN_RT_OBJ_CC} ${ZAN_RT_OBJ_FLAGS} ${ZAN_RT_OBJ_DEFS} -DZAN_IO_STACKLESS_ONLY -DZAN_CO_DRIVER
                -I ${CMAKE_SOURCE_DIR}/src/runtime_c ${ZAN_RT_OBJ_OPT} ${ZAN_RT_OBJ_SECTIONS}
                -c ${CMAKE_SOURCE_DIR}/src/runtime_c/rt_io.c -o ${ZAN_RT_IO_MT_OBJ}
        DEPENDS ${CMAKE_SOURCE_DIR}/src/runtime_c/rt_io.c
                ${CMAKE_SOURCE_DIR}/src/runtime_c/rt_io.h
                ${CMAKE_SOURCE_DIR}/src/runtime_c/rt_co.h
                ${CMAKE_SOURCE_DIR}/src/runtime_c/rt_timer.h
                ${CMAKE_SOURCE_DIR}/src/common_c/host_oom.h
                ${CMAKE_SOURCE_DIR}/src/runtime_c/rt_crash.h
                ${CMAKE_SOURCE_DIR}/src/runtime_c/io/rt_io_addr.c
                ${CMAKE_SOURCE_DIR}/src/runtime_c/io/rt_io_dns.c
                ${CMAKE_SOURCE_DIR}/src/runtime_c/io/rt_io_co_pool.c
                ${CMAKE_SOURCE_DIR}/src/runtime_c/io/rt_io_co_sched.c
                ${CMAKE_SOURCE_DIR}/src/runtime_c/io/rt_io_gate.c
                ${CMAKE_SOURCE_DIR}/src/runtime_c/io/rt_io_epoll.c
                ${CMAKE_SOURCE_DIR}/src/runtime_c/io/rt_io_kqueue.c
                ${CMAKE_SOURCE_DIR}/src/runtime_c/io/rt_io_iocp.c
                ${CMAKE_SOURCE_DIR}/src/runtime_c/io/rt_io_select.c
        COMMENT "Building multi-worker reactor object (zanrt_io_mt)"
        VERBATIM)
    add_custom_target(zanrt_io_mt ALL DEPENDS ${ZAN_RT_IO_MT_OBJ})
    add_dependencies(zanc_stage0 zanrt_io_mt)
    target_compile_definitions(zanc_stage0 PRIVATE ZAN_RT_IO_MT_OBJ="${ZAN_RT_IO_MT_OBJ}")
    add_custom_command(TARGET zanc_stage0 POST_BUILD
        COMMAND ${CMAKE_COMMAND} -E copy_if_different
                ${ZAN_RT_IO_MT_OBJ} $<TARGET_FILE_DIR:zanc_stage0>/zanrt_io_mt${CMAKE_C_OUTPUT_EXTENSION}
        VERBATIM)
endif()

# ---- Small-object allocator (--fast-alloc) ----
# Per-thread caches, size-class free lists and owner-directed cross-thread
# frees in front of the CRT's malloc (src/runtime_c/rt_mem.c). zanc links this
# object -- with --wrap=malloc/free/calloc/realloc -- only for a program built
# with --fast-alloc, because the wrap applies to the whole image.
set(ZAN_RT_MEM_OBJ "${CMAKE_BINARY_DIR}/zanrt_mem${CMAKE_C_OUTPUT_EXTENSION}")
if(ZAN_PURE_ZAN_RUNTIME AND NOT CMAKE_CROSSCOMPILING AND (WIN32 OR CMAKE_SYSTEM_NAME STREQUAL "Linux" OR APPLE))
    set(ZAN_RT_MEM_ZAN_SRCS
        ${CMAKE_SOURCE_DIR}/src/runtime/mem/rt_mem_slab.zan
        ${CMAKE_SOURCE_DIR}/src/runtime/mem/rt_mem_alloc.zan)
    add_custom_command(
        OUTPUT ${ZAN_RT_MEM_OBJ}
        COMMAND $<TARGET_FILE:zanc_stage0> -c -O2 --no-runtime-checks
                ${ZAN_RT_MEM_ZAN_SRCS}
                -o ${ZAN_RT_MEM_OBJ}
        COMMAND ${CMAKE_COMMAND} -E copy_if_different
                ${ZAN_RT_MEM_OBJ} $<TARGET_FILE_DIR:zanc_stage0>/zanrt_mem${CMAKE_C_OUTPUT_EXTENSION}
        DEPENDS zanc_stage0 ${ZAN_RT_MEM_ZAN_SRCS}
        COMMENT "Building small-object allocator object in pure Zan (zanrt_mem)"
        VERBATIM)
    add_custom_target(zanrt_mem ALL DEPENDS ${ZAN_RT_MEM_OBJ})
    target_compile_definitions(zanc_stage0 PRIVATE ZAN_RT_MEM_OBJ="${ZAN_RT_MEM_OBJ}")
else()
    add_custom_command(
        OUTPUT ${ZAN_RT_MEM_OBJ}
        COMMAND ${ZAN_RT_OBJ_CC} ${ZAN_RT_OBJ_FLAGS} ${ZAN_RT_OBJ_DEFS} -std=c11
                -I ${CMAKE_SOURCE_DIR}/src/runtime_c ${ZAN_RT_OBJ_OPT} ${ZAN_RT_OBJ_SECTIONS}
                -c ${CMAKE_SOURCE_DIR}/src/runtime_c/rt_mem.c -o ${ZAN_RT_MEM_OBJ}
        DEPENDS ${CMAKE_SOURCE_DIR}/src/runtime_c/rt_mem.c
        COMMENT "Building small-object allocator object (zanrt_mem)"
        VERBATIM)
    add_custom_target(zanrt_mem ALL DEPENDS ${ZAN_RT_MEM_OBJ})
    add_dependencies(zanc_stage0 zanrt_mem)
    target_compile_definitions(zanc_stage0 PRIVATE ZAN_RT_MEM_OBJ="${ZAN_RT_MEM_OBJ}")
    add_custom_command(TARGET zanc_stage0 POST_BUILD
        COMMAND ${CMAKE_COMMAND} -E copy_if_different
                ${ZAN_RT_MEM_OBJ} $<TARGET_FILE_DIR:zanc_stage0>/zanrt_mem${CMAKE_C_OUTPUT_EXTENSION}
        VERBATIM)
endif()

# ---- Atomics and cross-process shared-memory table runtime ----
set(ZAN_RT_SYNC_OBJ "${CMAKE_BINARY_DIR}/zanrt_sync${CMAKE_C_OUTPUT_EXTENSION}")
if(ZAN_PURE_ZAN_RUNTIME AND NOT CMAKE_CROSSCOMPILING AND (WIN32 OR CMAKE_SYSTEM_NAME STREQUAL "Linux" OR APPLE))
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
    add_custom_command(
        OUTPUT ${ZAN_RT_SYNC_OBJ}
        COMMAND $<TARGET_FILE:zanc_stage0> -c -Os --no-runtime-checks
                ${ZAN_RT_SYNC_ZAN_SRCS}
                -o ${ZAN_RT_SYNC_OBJ}
        COMMAND ${CMAKE_COMMAND} -E copy_if_different
                ${ZAN_RT_SYNC_OBJ} $<TARGET_FILE_DIR:zanc_stage0>/zanrt_sync${CMAKE_C_OUTPUT_EXTENSION}
        DEPENDS zanc_stage0 ${ZAN_RT_SYNC_ZAN_SRCS}
        COMMENT "Building atomic/shared-memory runtime object in pure Zan (zanrt_sync)"
        VERBATIM)
    add_custom_target(zanrt_sync ALL DEPENDS ${ZAN_RT_SYNC_OBJ})
    target_compile_definitions(zanc_stage0 PRIVATE ZAN_RT_SYNC_OBJ="${ZAN_RT_SYNC_OBJ}")
else()
    add_custom_command(
        OUTPUT ${ZAN_RT_SYNC_OBJ}
        COMMAND ${ZAN_RT_OBJ_CC} ${ZAN_RT_OBJ_FLAGS} -std=c11
                -I ${CMAKE_SOURCE_DIR}/src/runtime_c ${ZAN_RT_OBJ_OPT} ${ZAN_RT_OBJ_SECTIONS}
                -c ${CMAKE_SOURCE_DIR}/src/runtime_c/rt_sync.c -o ${ZAN_RT_SYNC_OBJ}
        DEPENDS ${CMAKE_SOURCE_DIR}/src/runtime_c/rt_sync.c
                ${CMAKE_SOURCE_DIR}/src/runtime_c/rt_sync.h
                ${CMAKE_SOURCE_DIR}/src/runtime_c/sync/rt_sync_time.c
                ${CMAKE_SOURCE_DIR}/src/runtime_c/sync/rt_sync_shm.c
                ${CMAKE_SOURCE_DIR}/src/runtime_c/sync/rt_sync_thread.c
                ${CMAKE_SOURCE_DIR}/src/runtime_c/sync/rt_sync_table.c
                ${CMAKE_SOURCE_DIR}/src/runtime_c/sync/rt_sync_table_life.c
                ${CMAKE_SOURCE_DIR}/src/runtime_c/sync/rt_sync_table_compat.c
                ${CMAKE_SOURCE_DIR}/src/runtime_c/sync/rt_sync_table_edit.h
                ${CMAKE_SOURCE_DIR}/src/runtime_c/sync/rt_sync_table_ops.c
                ${CMAKE_SOURCE_DIR}/src/runtime_c/sync/rt_sync_net.c
                ${CMAKE_SOURCE_DIR}/src/runtime_c/sync/rt_sync_proc.c
                ${CMAKE_SOURCE_DIR}/src/runtime_c/sync/rt_sync_proc_sandbox.c
        COMMENT "Building atomic/shared-memory runtime object (zanrt_sync)"
        VERBATIM)
    add_custom_target(zanrt_sync ALL DEPENDS ${ZAN_RT_SYNC_OBJ})
    add_dependencies(zanc_stage0 zanrt_sync)
    target_compile_definitions(zanc_stage0 PRIVATE ZAN_RT_SYNC_OBJ="${ZAN_RT_SYNC_OBJ}")
    add_custom_command(TARGET zanc_stage0 POST_BUILD
        COMMAND ${CMAKE_COMMAND} -E copy_if_different
                ${ZAN_RT_SYNC_OBJ} $<TARGET_FILE_DIR:zanc_stage0>/zanrt_sync${CMAKE_C_OUTPUT_EXTENSION}
        VERBATIM)
endif()

# ---- File metadata + stream-IO runtime (System.IO.FileInfo/FileStream) ----
# Split out of rt_sync.c so a file-IO program links this small object instead
# of dragging in the atomics/threads/shared-table runtime. The split is what
# lets a wasm32 (WASI) cross-build link file-IO programs at all: this file is
# pure libc + a mutex (see toolchain/wasm32/zanrt_file.o), while rt_sync.c
# cannot be built for wasm (no pthread/shm).
set(ZAN_RT_FILE_OBJ "${CMAKE_BINARY_DIR}/zanrt_file${CMAKE_C_OUTPUT_EXTENSION}")
if(ZAN_PURE_ZAN_RUNTIME AND NOT CMAKE_CROSSCOMPILING AND (WIN32 OR CMAKE_SYSTEM_NAME STREQUAL "Linux" OR APPLE))
    set(ZAN_RT_FILE_ZAN_SRCS
        ${CMAKE_SOURCE_DIR}/src/runtime/file/rt_file_plat.zan
        ${CMAKE_SOURCE_DIR}/src/runtime/file/rt_file_api.zan)
    add_custom_command(
        OUTPUT ${ZAN_RT_FILE_OBJ}
        COMMAND $<TARGET_FILE:zanc_stage0> -c -Os --no-runtime-checks
                ${ZAN_RT_FILE_ZAN_SRCS}
                -o ${ZAN_RT_FILE_OBJ}
        COMMAND ${CMAKE_COMMAND} -E copy_if_different
                ${ZAN_RT_FILE_OBJ} $<TARGET_FILE_DIR:zanc_stage0>/zanrt_file${CMAKE_C_OUTPUT_EXTENSION}
        DEPENDS zanc_stage0 ${ZAN_RT_FILE_ZAN_SRCS}
        COMMENT "Building file IO runtime object in pure Zan (zanrt_file)"
        VERBATIM)
    add_custom_target(zanrt_file ALL DEPENDS ${ZAN_RT_FILE_OBJ})
    target_compile_definitions(zanc_stage0 PRIVATE ZAN_RT_FILE_OBJ="${ZAN_RT_FILE_OBJ}")
else()
    add_custom_command(
        OUTPUT ${ZAN_RT_FILE_OBJ}
        COMMAND ${ZAN_RT_OBJ_CC} ${ZAN_RT_OBJ_FLAGS} -std=c11
                -I ${CMAKE_SOURCE_DIR}/src/runtime_c ${ZAN_RT_OBJ_OPT} ${ZAN_RT_OBJ_SECTIONS}
                -c ${CMAKE_SOURCE_DIR}/src/runtime_c/rt_file.c -o ${ZAN_RT_FILE_OBJ}
        DEPENDS ${CMAKE_SOURCE_DIR}/src/runtime_c/rt_file.c
                ${CMAKE_SOURCE_DIR}/src/runtime_c/file/rt_file_win.c
                ${CMAKE_SOURCE_DIR}/src/runtime_c/file/rt_file_posix.c
        COMMENT "Building file IO runtime object (zanrt_file)"
        VERBATIM)
    add_custom_target(zanrt_file ALL DEPENDS ${ZAN_RT_FILE_OBJ})
    add_dependencies(zanc_stage0 zanrt_file)
    target_compile_definitions(zanc_stage0 PRIVATE ZAN_RT_FILE_OBJ="${ZAN_RT_FILE_OBJ}")
    add_custom_command(TARGET zanc_stage0 POST_BUILD
        COMMAND ${CMAKE_COMMAND} -E copy_if_different
                ${ZAN_RT_FILE_OBJ} $<TARGET_FILE_DIR:zanc_stage0>/zanrt_file${CMAKE_C_OUTPUT_EXTENSION}
        VERBATIM)
endif()

# ---- 128-bit Decimal runtime (System.Decimal) ----
set(ZAN_RT_DECIMAL_OBJ "${CMAKE_BINARY_DIR}/zanrt_decimal${CMAKE_C_OUTPUT_EXTENSION}")
if(ZAN_PURE_ZAN_RUNTIME AND NOT CMAKE_CROSSCOMPILING)
    add_custom_command(
        OUTPUT ${ZAN_RT_DECIMAL_OBJ}
        COMMAND $<TARGET_FILE:zanc_stage0> -c -Os --no-runtime-checks
                ${CMAKE_SOURCE_DIR}/src/runtime/rt_decimal.zan
                -o ${ZAN_RT_DECIMAL_OBJ}
        COMMAND ${CMAKE_COMMAND} -E copy_if_different
                ${ZAN_RT_DECIMAL_OBJ} $<TARGET_FILE_DIR:zanc_stage0>/zanrt_decimal${CMAKE_C_OUTPUT_EXTENSION}
        DEPENDS zanc_stage0
                ${CMAKE_SOURCE_DIR}/src/runtime/rt_decimal.zan
        COMMENT "Building 128-bit decimal runtime object in pure Zan (zanrt_decimal)"
        VERBATIM)
    add_custom_target(zanrt_decimal ALL DEPENDS ${ZAN_RT_DECIMAL_OBJ})
    target_compile_definitions(zanc_stage0 PRIVATE ZAN_RT_DECIMAL_OBJ="${ZAN_RT_DECIMAL_OBJ}")
else()
    add_custom_command(
        OUTPUT ${ZAN_RT_DECIMAL_OBJ}
        COMMAND ${ZAN_RT_OBJ_CC} ${ZAN_RT_OBJ_FLAGS} -std=c11
                -I ${CMAKE_SOURCE_DIR}/src/runtime_c ${ZAN_RT_OBJ_OPT} ${ZAN_RT_OBJ_SECTIONS}
                -c ${CMAKE_SOURCE_DIR}/src/runtime_c/rt_decimal.c -o ${ZAN_RT_DECIMAL_OBJ}
        DEPENDS ${CMAKE_SOURCE_DIR}/src/runtime_c/rt_decimal.c
                ${CMAKE_SOURCE_DIR}/src/runtime_c/rt_decimal.h
        COMMENT "Building 128-bit decimal runtime object (zanrt_decimal)"
        VERBATIM)
    add_custom_target(zanrt_decimal ALL DEPENDS ${ZAN_RT_DECIMAL_OBJ})
    add_dependencies(zanc_stage0 zanrt_decimal)
    target_compile_definitions(zanc_stage0 PRIVATE ZAN_RT_DECIMAL_OBJ="${ZAN_RT_DECIMAL_OBJ}")
    add_custom_command(TARGET zanc_stage0 POST_BUILD
        COMMAND ${CMAKE_COMMAND} -E copy_if_different
                ${ZAN_RT_DECIMAL_OBJ} $<TARGET_FILE_DIR:zanc_stage0>/zanrt_decimal${CMAKE_C_OUTPUT_EXTENSION}
        VERBATIM)
endif()

# ---- Stackless coroutine ready-queue driver (src/runtime/rt_co.zan) ----
# Pure-Zan replacement for src/runtime_c/rt_co.c used by single-threaded runtime
# tests (zanrt_io_addr_test, zanrt_sigpipe_test) and standalone coroutine drivers.
set(ZAN_RT_CO_OBJ "${CMAKE_BINARY_DIR}/zanrt_co${CMAKE_C_OUTPUT_EXTENSION}")
if(ZAN_PURE_ZAN_RUNTIME AND NOT CMAKE_CROSSCOMPILING)
    add_custom_command(
        OUTPUT ${ZAN_RT_CO_OBJ}
        COMMAND $<TARGET_FILE:zanc_stage0> -c -O2 --no-runtime-checks
                ${CMAKE_SOURCE_DIR}/src/runtime/rt_co.zan
                -o ${ZAN_RT_CO_OBJ}
        DEPENDS zanc_stage0
                ${CMAKE_SOURCE_DIR}/src/runtime/rt_co.zan
        COMMENT "Building stackless coroutine driver object in pure Zan (zanrt_co)"
        VERBATIM)
    add_custom_target(zanrt_co ALL DEPENDS ${ZAN_RT_CO_OBJ})
endif()

# ---- Runtime-object ordering gate (link-time consumption of runtime objects) ----
# zanc bakes the runtime object names into the link line of every program it
# generates (the ZAN_RT_*_OBJ defines reach src/compiler_c/driver/linker_setup.c),
# so the generated program reads e.g. build/zanrt_file.obj at link time. Those
# objects are regenerated IN PLACE by the custom commands above, and ld.lld
# mmaps its input objects. On Windows, overwriting a file that still has a
# user-mapped section fails with ERROR_USER_MAPPED_FILE, and the failed write
# takes the object down as well -- so every link running concurrently reports
# "no such file or directory" and the whole build dies.
# Fix: every build target that links an executable through zanc is ordered
# AFTER the runtime objects (add_dependencies), instead of being left to
# ninja's parallel scheduling.
add_custom_target(zan_runtime_objs DEPENDS
    ${ZAN_RT_IO_OBJ} ${ZAN_RT_IO_MT_OBJ} ${ZAN_RT_SYNC_OBJ} ${ZAN_RT_FILE_OBJ}
    ${ZAN_RT_DECIMAL_OBJ} ${ZAN_EMBED_OBJ} ${ZAN_INFLATE_OBJ} ${ZAN_RT_MEM_OBJ}
    ${ZAN_RT_TIMER_OBJ} ${ZAN_RT_TIMER_ARCHIVE}
    ${ZAN_RT_CRASH_OBJ} ${ZAN_RT_CRASH_ARCHIVE}
    ${ZAN_RT_CRYPTO_ARCHIVE})

endif()

# ---- Self-contained linking toolchain (Windows) ----
# Bundle a small GNU ld + the redistributable MinGW-w64 runtime next to zanc so
# that `zanc app.zan -o app.exe` needs only zan: no external clang / gcc / MSVC /
# Windows SDK. Objects are emitted with the x86_64-w64-windows-gnu ABI and linked
# in-process against this bundle (see src/compiler_c/main.c). If the bundle is
# absent at runtime, zanc falls back to a system clang targeting the same ABI.
if(WIN32)
    option(ZAN_BUNDLE_TOOLCHAIN "Bundle GNU ld + MinGW runtime next to zanc" ON)
    if(ZAN_BUNDLE_TOOLCHAIN)
        find_program(ZAN_LLD_EXECUTABLE NAMES ld.lld.exe ld.lld lld.exe lld
            HINTS "${LLVM_TOOLS_BINARY_DIR}" "${LLVM_DIR}/../../../bin")
        find_program(ZAN_LLVM_NM_EXECUTABLE NAMES llvm-nm.exe llvm-nm
            HINTS "${LLVM_TOOLS_BINARY_DIR}" "${LLVM_DIR}/../../../bin")
        find_program(ZAN_LLVM_OPT_EXECUTABLE NAMES opt.exe opt
            HINTS "${LLVM_TOOLS_BINARY_DIR}" "${LLVM_DIR}/../../../bin")
        find_program(ZAN_LLVM_LLC_EXECUTABLE NAMES llc.exe llc
            HINTS "${LLVM_TOOLS_BINARY_DIR}" "${LLVM_DIR}/../../../bin")
        find_program(ZAN_LLVM_AR_EXECUTABLE NAMES llvm-ar.exe llvm-ar
            HINTS "${LLVM_TOOLS_BINARY_DIR}" "${LLVM_DIR}/../../../bin")
        set(_bundled_llvm_tools)
        foreach(_llvm_tool llvm-nm opt llc llvm-ar)
            if(_llvm_tool STREQUAL "llvm-nm")
                set(_llvm_key NM)
            elseif(_llvm_tool STREQUAL "llvm-ar")
                set(_llvm_key AR)
            else()
                string(TOUPPER "${_llvm_tool}" _llvm_key)
            endif()
            set(_llvm_source "${ZAN_LLVM_${_llvm_key}_EXECUTABLE}")
            if(_llvm_source)
                set(_llvm_output "${CMAKE_BINARY_DIR}/${_llvm_tool}.exe")
                add_custom_command(OUTPUT "${_llvm_output}"
                    COMMAND ${CMAKE_COMMAND} -E copy "${_llvm_source}" "${_llvm_output}"
                    DEPENDS "${_llvm_source}"
                    VERBATIM)
                list(APPEND _bundled_llvm_tools "${_llvm_output}")
            endif()
        endforeach()
        if(_bundled_llvm_tools)
            add_custom_target(bundled_llvm_tools DEPENDS ${_bundled_llvm_tools})
        endif()
        add_custom_target(zanc_host_toolchain ALL
            COMMAND ${CMAKE_COMMAND}
                    -DMINGW_ROOT=${_zan_mingw_root}
                    -DDEST=${CMAKE_BINARY_DIR}
                    -DLLD_EXECUTABLE=${ZAN_LLD_EXECUTABLE}
                    -P ${CMAKE_SOURCE_DIR}/cmake/bundle_toolchain.cmake
            COMMENT "Assembling self-contained MinGW linking toolchain"
            VERBATIM)
        if(_bundled_llvm_tools)
            add_dependencies(zanc_host_toolchain bundled_llvm_tools)
        endif()
    endif()
endif()
if(NOT TARGET zanc_host_toolchain)
    add_custom_target(zanc_host_toolchain ALL)
endif()
if(ZAN_BUILD_STAGE0)
    add_dependencies(zanc_stage0 zanc_host_toolchain)
endif()

# ---- Linux cross-compilation sysroots ----
# Copy the bundled musl sysroots (committed at toolchain/linux-musl/ for
# x86_64 and toolchain/linux-arm64/ for aarch64) next to zanc so that
# --target linux-musl / linux-x64 / linux-arm64 can static-link ELF binaries
# without any external toolchain.  Each sysroot contains crt*.o, libc.a, a
# pre-built zanrt_io.o for socket-async programs, zanrt_sync.o for
# atomics/shared-memory programs, and zanrt_timer.o, which every program needs
# (its inline coroutine driver calls zan_timer_*).
#
# These copies are collected into one ALL target instead of zanc POST_BUILD
# commands: POST_BUILD runs only when zanc itself relinks, so rebuilding a
# runtime object (scripts/build_linux_rt.sh, scripts/build_cross_rt.cmd) left
# the stale copy next to zanc and cross-links kept failing on symbols the
# rebuilt object had (e.g. "undefined symbol: zan_co_live_add"). An ALL target
# re-checks copy_if_different on every build.
set(_cross_sysroot_cmds "")
foreach(_linux_sub linux-musl linux-arm64 linux-riscv64)
    set(_linux_sys "${CMAKE_SOURCE_DIR}/toolchain/${_linux_sub}")
    if(EXISTS "${_linux_sys}/libc.a")
        list(APPEND _cross_sysroot_cmds
            COMMAND ${CMAKE_COMMAND} -E make_directory ${CMAKE_BINARY_DIR}/${_linux_sub}
            COMMAND ${CMAKE_COMMAND} -E copy_if_different
                    "${_linux_sys}/crt1.o" "${_linux_sys}/libc.a"
                    "${_linux_sys}/zanrt_io.o" "${_linux_sys}/zanrt_sync.o"
                    "${_linux_sys}/zanrt_timer.o"
                    ${CMAKE_BINARY_DIR}/${_linux_sub}/)
        if(NOT _linux_sub STREQUAL "linux-riscv64")
            list(APPEND _cross_sysroot_cmds
                COMMAND ${CMAKE_COMMAND} -E copy_if_different
                        "${_linux_sys}/crti.o" "${_linux_sys}/crtn.o"
                        ${CMAKE_BINARY_DIR}/${_linux_sub}/)
        endif()
        if(EXISTS "${_linux_sys}/zanrt_crash.o")
            list(APPEND _cross_sysroot_cmds
                COMMAND ${CMAKE_COMMAND} -E copy_if_different
                        "${_linux_sys}/zanrt_crash.o"
                        ${CMAKE_BINARY_DIR}/${_linux_sub}/)
        endif()
        foreach(_linux_opt zanrt_file.o zanrt_io_mt.o zanrt_mem.o
                zanrt_decimal.o zan_embed_api.o zan_inflate.o
                libc++.a libc++abi.a libunwind.a libcompiler_rt.a libgcc.a
                libfreetype.a libfontconfig.a libexpat.a
                libzancrypto.a)
            if(EXISTS "${_linux_sys}/${_linux_opt}")
                list(APPEND _cross_sysroot_cmds
                    COMMAND ${CMAKE_COMMAND} -E copy_if_different
                            "${_linux_sys}/${_linux_opt}"
                            ${CMAKE_BINARY_DIR}/${_linux_sub}/)
            endif()
        endforeach()
    endif()
endforeach()

# ---- Windows cross-compilation runtimes ----
# Copy the bundled mingw-w64 runtimes (committed at toolchain/win-x64/ and
# toolchain/win-arm64/) next to zanc so that --target win-x64 / win-arm64 can
# link PE executables from any host with ld.lld.
foreach(_win_sub win-x64 win-arm64)
    set(_win_sys "${CMAKE_SOURCE_DIR}/toolchain/${_win_sub}")
    if(EXISTS "${_win_sys}/mingw/lib/crt2.o")
        list(APPEND _cross_sysroot_cmds
            COMMAND ${CMAKE_COMMAND} -E copy_directory
                    "${_win_sys}" ${CMAKE_BINARY_DIR}/${_win_sub})
    endif()
endforeach()

# ---- macOS libSystem stub (macos-x64/macos-arm64 cross-compilation) ----
if(EXISTS "${CMAKE_SOURCE_DIR}/toolchain/macos/libSystem.tbd")
    list(APPEND _cross_sysroot_cmds
        COMMAND ${CMAKE_COMMAND} -E copy_directory
                "${CMAKE_SOURCE_DIR}/toolchain/macos"
                ${CMAKE_BINARY_DIR}/macos)
endif()

# ---- iOS libSystem stub (ios-arm64 cross-compilation) ----
if(EXISTS "${CMAKE_SOURCE_DIR}/toolchain/ios/libSystem.tbd")
    list(APPEND _cross_sysroot_cmds
        COMMAND ${CMAKE_COMMAND} -E copy_directory
                "${CMAKE_SOURCE_DIR}/toolchain/ios"
                ${CMAKE_BINARY_DIR}/ios)
endif()

# ---- WASI sysroot (wasm32 cross-compilation) ----
if(EXISTS "${CMAKE_SOURCE_DIR}/toolchain/wasm32/libc.a")
    list(APPEND _cross_sysroot_cmds
        COMMAND ${CMAKE_COMMAND} -E copy_directory
                "${CMAKE_SOURCE_DIR}/toolchain/wasm32"
                ${CMAKE_BINARY_DIR}/wasm32)
endif()

# ---- Android bionic sysroot subset (android-x64/arm64 cross-compilation) ----
if(EXISTS "${CMAKE_SOURCE_DIR}/toolchain/android-x64/libc.a")
    list(APPEND _cross_sysroot_cmds
        COMMAND ${CMAKE_COMMAND} -E copy_directory
                "${CMAKE_SOURCE_DIR}/toolchain/android-x64"
                ${CMAKE_BINARY_DIR}/android-x64)
endif()
if(EXISTS "${CMAKE_SOURCE_DIR}/toolchain/android-arm64/libc.a")
    list(APPEND _cross_sysroot_cmds
        COMMAND ${CMAKE_COMMAND} -E copy_directory
                "${CMAKE_SOURCE_DIR}/toolchain/android-arm64"
                ${CMAKE_BINARY_DIR}/android-arm64)
endif()

# ---- HarmonyOS sysroot subset (ohos-x64/arm64 cross-compilation) ----
# Same layout as the android subsets: crt1.o + musl libc.a + zanrt_*.o for
# static exe links, plus zap_main.o, which a --emit-lib HAP shell library
# links instead of a shell main (it exports zan_hap_main() -> module main).
if(EXISTS "${CMAKE_SOURCE_DIR}/toolchain/ohos-x64/libc.a")
    list(APPEND _cross_sysroot_cmds
        COMMAND ${CMAKE_COMMAND} -E copy_directory
                "${CMAKE_SOURCE_DIR}/toolchain/ohos-x64"
                ${CMAKE_BINARY_DIR}/ohos-x64)
endif()
if(EXISTS "${CMAKE_SOURCE_DIR}/toolchain/ohos-arm64/libc.a")
    list(APPEND _cross_sysroot_cmds
        COMMAND ${CMAKE_COMMAND} -E copy_directory
                "${CMAKE_SOURCE_DIR}/toolchain/ohos-arm64"
                ${CMAKE_BINARY_DIR}/ohos-arm64)
endif()

# ---- NativeActivity APK shell (--emit-apk packaging assets) ----
if(EXISTS "${CMAKE_SOURCE_DIR}/toolchain/apk-shell/classes.dex")
    list(APPEND _cross_sysroot_cmds
        COMMAND ${CMAKE_COMMAND} -E copy_directory
                "${CMAKE_SOURCE_DIR}/toolchain/apk-shell"
                ${CMAKE_BINARY_DIR}/apk-shell)
endif()

# Stage every cross sysroot on each build, so a rebuilt runtime object reaches
# the copy zanc actually links against (see the Linux sysroot note above).
# Destinations use CMAKE_BINARY_DIR, not $<TARGET_FILE_DIR:zanc>: a target
# genex in a custom target's COMMAND makes CMake infer a strong
# cross_sysroots -> zanc edge, which cycles with the explicit
# zanc -> cross_sysroots edge below. Ninja single-config: zanc's dir IS
# ${CMAKE_BINARY_DIR}.
if(_cross_sysroot_cmds)
    add_custom_target(cross_sysroots ALL ${_cross_sysroot_cmds}
        COMMENT "Staging cross-compilation sysroots next to zanc"
        VERBATIM)
    add_dependencies(zanc_host_toolchain cross_sysroots)
endif()

# ---- Native database drivers (publish-time bundling) ----
# Each native driver now lives inside the package module that owns it
# (e.g. packages/Zan.Data/src/System/Data/Sqlite/drivers/<target>/), so it
# travels with the package and needs no separate staging next to zanc: zanc
# resolves it from <source_root>/<module>/drivers/<target>/ for both the
# stdlib root and package roots. Driver binaries are gitignored and
# dropped in per target by the developer / release-assembly step; only the
# layout + manifests are tracked.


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
elseif(ZAN_BUILD_STAGE0)
  set(_zanc2_tool_compiler $<TARGET_FILE:zanc_stage0>)
  set(_zanc2_tool_rt_flags)
  set(_zanc2_tool_rt_deps zanc_stage0)
  set(_zanc2_tool_target_deps zan_runtime_objs)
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
# Pure-Zan DAP server exposing GDB/MI debugging over stdio and TCP (--port).
file(GLOB _zan_dap_srcs CONFIGURE_DEPENDS
    "${CMAKE_SOURCE_DIR}/src/dap/*.zan"
    "${CMAKE_SOURCE_DIR}/src/common/*.zan"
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
)
list(APPEND _zan_pm_srcs "${CMAKE_SOURCE_DIR}/src/compiler/Packaging/Sha256.zan")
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
# and compile into each program; the frozen C sources under src/drivers_c are
# reference only and no longer build a zan_gui/zan_image/zan_audio/zan_video/
# zan_game library. ZAN_GUI_AVAILABLE only gates the Gui conformance tests on
# hosts that have a windowing system.
if(WIN32 OR APPLE)
    set(ZAN_GUI_AVAILABLE TRUE)
else()
    find_package(X11)
    set(ZAN_GUI_AVAILABLE ${X11_FOUND})
endif()

# CEF (Zan.Gui.Cef) uses a pure-Zan C-API engine built directly into the package
# (packages/Zan.Gui.Cef/src/Gui/Component/CefBrowser/CefEngine.zan) and needs no
# C driver build target.

# ---- Tests ----
enable_testing()
# ---- 用例产物统一落在 build\cases\ ------------------------------------
# 每个 conformance / leak / arc 用例都把自己的可执行文件编到 build\ 根下，
# 一轮测试几百个用例，几百轮之后根目录就被一次性的 exe 淹了（实测 1884 个 /
# 6 GB），真正的产物只剩 4 个。用例产物从此只有一个去处：build\cases\；
# 根目录留给真产物与工具链。缓存的保质期与体积上限由 scripts\clean_build.ps1 管。
file(MAKE_DIRECTORY ${CMAKE_BINARY_DIR}/cases)
# ---- 任何 ctest 调用都先拿共享构建锁 --------------------------------------
# 裸跑 `ctest -R foo` 绕过了 scripts\test.ps1 的闸：一个会话在测，另一个
# 会话重编编译器，测试便成片假红，而两边都以为自己没错。这里把约束挂到
# ctest 自己身上——谁跑都一样，绕不过去；拿不到锁就在原地排队，不另开一棵
# 构建树。钩子实现见 scripts\ctest_gate.ps1，锁的实现见 scripts\sched.ps1。
find_program(_zan_pwsh pwsh)
if(_zan_pwsh)
  set(ZAN_PWSH "${_zan_pwsh}")
  configure_file(${CMAKE_SOURCE_DIR}/scripts/CTestCustom.cmake.in
                 ${CMAKE_BINARY_DIR}/CTestCustom.cmake @ONLY)
else()
  message(STATUS "zan: 未找到 pwsh——ctest 自动排队钩子未启用")
endif()

# 调度器自测：锁的互斥/排队/崩溃自愈、任务准入（同题重复、并发上限）、
# 副本回收（过期租约、仓库外 worktree）。跑它要先有 pwsh。
if(_zan_pwsh)
  add_test(NAME tool_sched_selftest
    COMMAND ${_zan_pwsh} -NoProfile -ExecutionPolicy Bypass
            -File ${CMAKE_SOURCE_DIR}/tests/sched_selftest.ps1)
  set_tests_properties(tool_sched_selftest PROPERTIES TIMEOUT 300)
endif()

# When ZAN_PURE_ZAN_RUNTIME is enabled on a host linker that accepts zanc's
# emitted objects (Clang+lld-link on Windows, or native Linux/macOS), link the
# runtime contract/stress CTest executables directly against the pure-Zan
# zanrt_*.obj artifacts so ctest guards the production pure-Zan runtime rather
# than legacy src/runtime_c/rt_*.c. Note: these test targets depend on zanrt_*
# (which depend on zanc), so they are built as part of ALL rather than added
# as dependencies of zanc (preventing a zanc -> test -> zanrt_* -> zanc cycle).
set(ZAN_PURE_ZAN_CTEST_LINK FALSE)
if(ZAN_PURE_ZAN_RUNTIME AND NOT CMAKE_CROSSCOMPILING AND
   ((WIN32 AND CMAKE_C_COMPILER_ID MATCHES "Clang") OR
    CMAKE_SYSTEM_NAME STREQUAL "Linux" OR APPLE))
    set(ZAN_PURE_ZAN_CTEST_LINK TRUE)
endif()

option(ZAN_CTEST_STAGE2_RUNTIME "Link runtime CTest harnesses to Stage2 runtime artifacts" OFF)
if(ZAN_CTEST_STAGE2_RUNTIME AND NOT ZAN_PURE_ZAN_CTEST_LINK)
    message(FATAL_ERROR "Stage2 runtime tests require a native pure-Zan runtime build and Clang on Windows")
endif()
if(NOT ZAN_BUILD_STAGE0 AND ZAN_PURE_ZAN_CTEST_LINK)
    set(ZAN_CTEST_STAGE2_RUNTIME ON)
endif()
set(_stage2_rt_test_dir "${CMAKE_BINARY_DIR}/stage2_rt_test")

set(_zanc2_stage2_exe "${CMAKE_BINARY_DIR}/zanc2_stage2${CMAKE_EXECUTABLE_SUFFIX}")

option(ZAN_CTEST_STAGE2_CONFORMANCE "Compile positive CTest conformance cases with Stage2" ON)
set(_stage2_conformance ON)
set(_conformance_compiler "${_zanc2_stage2_exe}")
set(_conformance_suffix "_stage2")

add_custom_target(runtime_test_bins)
function(zan_add_runtime_test name target)
    add_test(NAME ${name} COMMAND ${target} ${ARGN})
    add_dependencies(runtime_test_bins ${target})
endfunction()

function(zan_attach_pure_zan_rt target)
    cmake_parse_arguments(ARG "" "" "TARGETS;OBJS;WIN_LIBS" ${ARGN})
    if(ZAN_CTEST_STAGE2_RUNTIME)
        set(_objects)
        set(_archives)
        foreach(_obj IN LISTS ARG_OBJS)
            if(_obj STREQUAL ZAN_RT_TIMER_OBJ)
                list(APPEND _archives "${_stage2_rt_test_dir}/libzantimer.a")
            else()
                get_filename_component(_name "${_obj}" NAME)
                list(APPEND _objects "${_stage2_rt_test_dir}/${_name}")
            endif()
        endforeach()
        if(_archives)
            # Stage2 runtime modules with EH use the Core TLS state.
            list(APPEND _objects "${_stage2_rt_test_dir}/zanc2_zanrt_core${CMAKE_C_OUTPUT_EXTENSION}")
        endif()
        add_dependencies(${target} zan_stage2_rt_tests)
        target_link_libraries(${target} PRIVATE ${_objects} ${_archives})
        if(UNIX)
            # Stage2 runtime objects can reference the native C++ exception ABI.
            set_target_properties(${target} PROPERTIES LINKER_LANGUAGE CXX)
        endif()
    else()
        add_dependencies(${target} ${ARG_TARGETS})
        target_link_libraries(${target} PRIVATE ${ARG_OBJS})
    endif()
    if(WIN32)
        if(_zanc_triple MATCHES "msvc")
            target_link_options(${target} PRIVATE -fuse-ld=lld-link)
            if(NOT CMAKE_SYSTEM_PROCESSOR MATCHES "^(ARM64|aarch64|arm64)$")
                target_link_options(${target} PRIVATE -Wl,/alternatename:___chkstk_ms=__chkstk)
            endif()
        elseif(ZAN_CTEST_STAGE2_RUNTIME AND _zanc_triple MATCHES "^x86_64-.*-gnu$")
            # Match the Stage2 native linker's COFF compatibility aliases.
            target_link_options(${target} PRIVATE -fuse-ld=lld
                -Wl,--Xlink=/alternatename:__chkstk=___chkstk_ms
                -Wl,--Xlink=/alternatename:_fltused=mainCRTStartup)
        endif()
        if(ARG_WIN_LIBS)
            target_link_libraries(${target} PRIVATE ${ARG_WIN_LIBS})
        endif()
    endif()
endfunction()

if(ZAN_PURE_ZAN_CTEST_LINK)
    add_executable(zanrt_sync_test tests/runtime/rt_sync_test.c)
    zan_attach_pure_zan_rt(zanrt_sync_test
        TARGETS zanrt_sync zanrt_file zanrt_timer zanrt_crash
        OBJS ${ZAN_RT_SYNC_OBJ} ${ZAN_RT_FILE_OBJ} ${ZAN_RT_TIMER_OBJ} ${ZAN_RT_CRASH_OBJ}
        WIN_LIBS ws2_32 advapi32 shell32)
else()
    add_executable(zanrt_sync_test
        tests/runtime/rt_sync_test.c
        src/runtime_c/rt_sync.c
        src/runtime_c/rt_file.c
        src/runtime_c/rt_timer.c # zan_rt_fatal: rt_sync's OOM funnel
    )
endif()
target_include_directories(zanrt_sync_test PRIVATE ${CMAKE_SOURCE_DIR})
set_target_properties(zanrt_sync_test PROPERTIES
    C_STANDARD 11
    C_STANDARD_REQUIRED YES
)
if(NOT WIN32)
    # rt_sync/rt_file exercise the POSIX surface (pthreads, sigaction);
    # strict -std=c11 alone hides it on glibc.
    target_compile_definitions(zanrt_sync_test PRIVATE _GNU_SOURCE)
endif()
if(WIN32)
    target_link_libraries(zanrt_sync_test PRIVATE)
else()
    find_package(Threads REQUIRED)
    target_link_libraries(zanrt_sync_test PRIVATE Threads::Threads)
    if(NOT APPLE)
        target_link_libraries(zanrt_sync_test PRIVATE rt)
    endif()
endif()
zan_add_runtime_test(runtime_sync zanrt_sync_test)

# Crash-log size cap: zan_crash.log grows a line per process start/exit, so a
# full gate run writes megabytes into it and buries the real crash record.
# zan__crash_open_log() rotates the file to <name>.1 once it passes the cap,
# keeping exactly one generation. The logic is a static function inside
# rt_crash.h, so the test includes that header directly.
add_executable(zanrt_crash_log_test
    tests/runtime/rt_crash_log_test.c
)
target_include_directories(zanrt_crash_log_test PRIVATE ${CMAKE_SOURCE_DIR}/src/runtime_c)
set_target_properties(zanrt_crash_log_test PROPERTIES
    C_STANDARD 11
    C_STANDARD_REQUIRED YES
)
if(MSVC)
    target_compile_options(zanrt_crash_log_test PRIVATE /W0)
else()
    target_compile_options(zanrt_crash_log_test PRIVATE -Wno-unused-function)
endif()
zan_add_runtime_test(runtime_crash_log_rotation zanrt_crash_log_test)
set_tests_properties(runtime_crash_log_rotation PROPERTIES TIMEOUT 60)

# DNS all-address resolution + binary CIDR classification for the
# external-call transport: literals and localhost only, no public net.
if(ZAN_PURE_ZAN_CTEST_LINK)
    add_executable(zanrt_io_addr_test tests/runtime/rt_io_addr_test.c)
    zan_attach_pure_zan_rt(zanrt_io_addr_test
        TARGETS zanrt_io zanrt_co zanrt_crash zanrt_timer
        OBJS ${ZAN_RT_IO_OBJ} ${ZAN_RT_CO_OBJ} ${ZAN_RT_CRASH_OBJ} ${ZAN_RT_TIMER_OBJ}
        WIN_LIBS ws2_32 mswsock advapi32 shell32)
else()
    add_executable(zanrt_io_addr_test
        tests/runtime/rt_io_addr_test.c
        src/runtime_c/rt_io.c
        src/runtime_c/rt_co.c
        src/runtime_c/rt_crash.c
        src/runtime_c/rt_timer.c
    )
endif()
target_compile_definitions(zanrt_io_addr_test PRIVATE ZAN_IO_STACKLESS_ONLY)
target_include_directories(zanrt_io_addr_test PRIVATE ${CMAKE_SOURCE_DIR})
set_target_properties(zanrt_io_addr_test PROPERTIES
    C_STANDARD 11
    C_STANDARD_REQUIRED YES
)
if(NOT WIN32)
    target_compile_definitions(zanrt_io_addr_test PRIVATE _GNU_SOURCE)
endif()
if(WIN32)
    target_link_libraries(zanrt_io_addr_test PRIVATE ws2_32)
else()
    find_package(Threads REQUIRED)
    target_link_libraries(zanrt_io_addr_test PRIVATE Threads::Threads)
    if(NOT APPLE)
        target_link_libraries(zanrt_io_addr_test PRIVATE rt)
    endif()
endif()
zan_add_runtime_test(runtime_io_addr zanrt_io_addr_test)
set_tests_properties(runtime_io_addr PROPERTIES TIMEOUT 30)

# A hung-up peer (a closed SSE tab) must not kill the process with SIGPIPE.
# POSIX only: Windows has no such signal.
if(NOT WIN32)
    if(ZAN_PURE_ZAN_CTEST_LINK)
        add_executable(zanrt_sigpipe_test tests/runtime/rt_sigpipe_test.c)
        zan_attach_pure_zan_rt(zanrt_sigpipe_test
            TARGETS zanrt_io zanrt_co zanrt_crash zanrt_timer
            OBJS ${ZAN_RT_IO_OBJ} ${ZAN_RT_CO_OBJ} ${ZAN_RT_CRASH_OBJ} ${ZAN_RT_TIMER_OBJ})
    else()
        add_executable(zanrt_sigpipe_test
            tests/runtime/rt_sigpipe_test.c
            src/runtime_c/rt_io.c
            src/runtime_c/rt_co.c
            src/runtime_c/rt_crash.c
            src/runtime_c/rt_timer.c
        )
    endif()
    target_compile_definitions(zanrt_sigpipe_test PRIVATE ZAN_IO_STACKLESS_ONLY)
    target_include_directories(zanrt_sigpipe_test PRIVATE ${CMAKE_SOURCE_DIR})
    set_target_properties(zanrt_sigpipe_test PROPERTIES
        C_STANDARD 11
        C_STANDARD_REQUIRED YES
    )
    # The test body itself uses sigaction/struct sigaction; strict
    # -std=c11 alone hides them on glibc.
    target_compile_definitions(zanrt_sigpipe_test PRIVATE _GNU_SOURCE)
    find_package(Threads REQUIRED)
    target_link_libraries(zanrt_sigpipe_test PRIVATE Threads::Threads)
    zan_add_runtime_test(runtime_sigpipe zanrt_sigpipe_test)
    set_tests_properties(runtime_sigpipe PROPERTIES TIMEOUT 30)
endif()

# B-ID30: a ready() during a foreground multi-worker run must not start a
# second, detached worker pool. Needs the ZAN_CO_DRIVER flavor of the reactor
# (the pool machinery lives there), so it cannot share the targets above.
# The thread-count assertion reads /proc (Linux); elsewhere it degrades to
# proving the frames still run to completion under the single-pool gate.
if(NOT WIN32)
    if(ZAN_PURE_ZAN_CTEST_LINK)
        add_executable(zanrt_fg_pool_test tests/runtime/rt_fg_pool_test.c)
        zan_attach_pure_zan_rt(zanrt_fg_pool_test
            TARGETS zanrt_io_mt zanrt_crash zanrt_timer
            OBJS ${ZAN_RT_IO_MT_OBJ} ${ZAN_RT_CRASH_OBJ} ${ZAN_RT_TIMER_OBJ})
    else()
        add_executable(zanrt_fg_pool_test
            tests/runtime/rt_fg_pool_test.c
            src/runtime_c/rt_io.c
            src/runtime_c/rt_crash.c
            src/runtime_c/rt_timer.c
        )
    endif()
    target_compile_definitions(zanrt_fg_pool_test PRIVATE
        ZAN_IO_STACKLESS_ONLY ZAN_CO_DRIVER)
    target_include_directories(zanrt_fg_pool_test PRIVATE ${CMAKE_SOURCE_DIR})
    set_target_properties(zanrt_fg_pool_test PROPERTIES
        C_STANDARD 11
        C_STANDARD_REQUIRED YES
    )
    # The driver half is documented to run with _GNU_SOURCE (rt_crash.h).
    target_compile_definitions(zanrt_fg_pool_test PRIVATE _GNU_SOURCE)
    find_package(Threads REQUIRED)
    target_link_libraries(zanrt_fg_pool_test PRIVATE Threads::Threads)
    if(NOT APPLE)
        target_link_libraries(zanrt_fg_pool_test PRIVATE rt)
    endif()
    zan_add_runtime_test(runtime_fg_pool zanrt_fg_pool_test)
    set_tests_properties(runtime_fg_pool PROPERTIES TIMEOUT 60)
endif()

if(ZAN_PURE_ZAN_CTEST_LINK)
    add_executable(zanrt_worker_eh_test tests/runtime/rt_worker_eh_test.c)
    zan_attach_pure_zan_rt(zanrt_worker_eh_test
        TARGETS zanrt_io_mt zanrt_crash zanrt_timer
        OBJS ${ZAN_RT_IO_MT_OBJ} ${ZAN_RT_CRASH_OBJ} ${ZAN_RT_TIMER_OBJ}
        WIN_LIBS ws2_32 mswsock advapi32 shell32)
else()
    add_executable(zanrt_worker_eh_test
      tests/runtime/rt_worker_eh_test.c src/runtime_c/rt_io.c
      src/runtime_c/rt_crash.c src/runtime_c/rt_timer.c)
endif()
target_compile_definitions(zanrt_worker_eh_test PRIVATE
  ZAN_IO_STACKLESS_ONLY ZAN_CO_DRIVER _GNU_SOURCE)
set_target_properties(zanrt_worker_eh_test PROPERTIES C_STANDARD 11 C_STANDARD_REQUIRED YES)
if(WIN32)
  target_link_libraries(zanrt_worker_eh_test PRIVATE ws2_32 mswsock)
else()
  find_package(Threads REQUIRED)
  target_link_libraries(zanrt_worker_eh_test PRIVATE Threads::Threads)
  if(NOT APPLE)
    target_link_libraries(zanrt_worker_eh_test PRIVATE rt)
  endif()
endif()
zan_add_runtime_test(runtime_worker_eh zanrt_worker_eh_test)
set_tests_properties(runtime_worker_eh PROPERTIES TIMEOUT 60)

if(ZAN_PURE_ZAN_CTEST_LINK)
    add_executable(zan_embed_string_abi_test tests/runtime/embed_string_abi.c)
    zan_attach_pure_zan_rt(zan_embed_string_abi_test
        TARGETS zan_embed_api
        OBJS ${ZAN_EMBED_OBJ})
else()
    add_executable(zan_embed_string_abi_test
      tests/runtime/embed_string_abi.c src/embed_c/zan_embed_api.c)
endif()
set_target_properties(zan_embed_string_abi_test PROPERTIES
  C_STANDARD 11 C_STANDARD_REQUIRED YES
  RUNTIME_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}/cases")
zan_add_runtime_test(runtime_embed_string_abi zan_embed_string_abi_test)
set_tests_properties(runtime_embed_string_abi PROPERTIES TIMEOUT 30)

add_executable(zanrt_task_handle_registry_test tests/runtime/task_handle_registry.c)
set_target_properties(zanrt_task_handle_registry_test PROPERTIES
  C_STANDARD 11 C_STANDARD_REQUIRED YES
  RUNTIME_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}/cases")
if(NOT WIN32)
  find_package(Threads REQUIRED)
  target_link_libraries(zanrt_task_handle_registry_test PRIVATE Threads::Threads)
endif()
zan_add_runtime_test(runtime_task_handle_registry zanrt_task_handle_registry_test)
set_tests_properties(runtime_task_handle_registry PROPERTIES TIMEOUT 60)

# `lock (obj)` monitor: recursion, contention, distinct objects, address reuse,
# bounded block recycling (TSan recipe in the test's header comment).
if(ZAN_PURE_ZAN_CTEST_LINK)
    add_executable(zanrt_monitor_lock_test tests/runtime/monitor_lock.c)
    zan_attach_pure_zan_rt(zanrt_monitor_lock_test
        TARGETS zanrt_sync zanrt_file zanrt_timer zanrt_crash
        OBJS ${ZAN_RT_SYNC_OBJ} ${ZAN_RT_FILE_OBJ} ${ZAN_RT_TIMER_OBJ} ${ZAN_RT_CRASH_OBJ}
        WIN_LIBS ws2_32 advapi32 shell32)
else()
    add_executable(zanrt_monitor_lock_test
      tests/runtime/monitor_lock.c
      src/runtime_c/rt_sync.c
      src/runtime_c/rt_file.c
      src/runtime_c/rt_timer.c)
endif()
target_include_directories(zanrt_monitor_lock_test PRIVATE ${CMAKE_SOURCE_DIR}/src/runtime_c)
set_target_properties(zanrt_monitor_lock_test PROPERTIES
  C_STANDARD 11 C_STANDARD_REQUIRED YES
  RUNTIME_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}/cases")
if(NOT WIN32)
  target_compile_definitions(zanrt_monitor_lock_test PRIVATE _GNU_SOURCE)
  find_package(Threads REQUIRED)
  target_link_libraries(zanrt_monitor_lock_test PRIVATE Threads::Threads)
  if(NOT APPLE)
    target_link_libraries(zanrt_monitor_lock_test PRIVATE rt)
  endif()
endif()
zan_add_runtime_test(runtime_monitor_lock zanrt_monitor_lock_test)
set_tests_properties(runtime_monitor_lock PROPERTIES TIMEOUT 120)

add_executable(zanrt_timer_delay_cancel_index_test tests/runtime/timer_delay_cancel_index.c)
set_target_properties(zanrt_timer_delay_cancel_index_test PROPERTIES
  C_STANDARD 11 C_STANDARD_REQUIRED YES
  RUNTIME_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}/cases")
if(NOT WIN32)
  target_link_libraries(zanrt_timer_delay_cancel_index_test PRIVATE Threads::Threads)
endif()
zan_add_runtime_test(runtime_timer_delay_cancel_index zanrt_timer_delay_cancel_index_test)
set_tests_properties(runtime_timer_delay_cancel_index PROPERTIES TIMEOUT 60)

if(ZAN_PURE_ZAN_CTEST_LINK)
    add_executable(zanrt_task_frame_allocator_test tests/runtime/task_frame_allocator.c)
    zan_attach_pure_zan_rt(zanrt_task_frame_allocator_test
        TARGETS zanrt_io_mt zanrt_crash zanrt_timer
        OBJS ${ZAN_RT_IO_MT_OBJ} ${ZAN_RT_CRASH_OBJ} ${ZAN_RT_TIMER_OBJ}
        WIN_LIBS ws2_32 mswsock advapi32 shell32)
else()
    add_executable(zanrt_task_frame_allocator_test
      tests/runtime/task_frame_allocator.c src/runtime_c/rt_io.c
      src/runtime_c/rt_crash.c src/runtime_c/rt_timer.c)
endif()
target_compile_definitions(zanrt_task_frame_allocator_test PRIVATE
  ZAN_IO_STACKLESS_ONLY ZAN_CO_DRIVER _GNU_SOURCE)
set_target_properties(zanrt_task_frame_allocator_test PROPERTIES
  C_STANDARD 11 C_STANDARD_REQUIRED YES
  RUNTIME_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}/cases")
if(WIN32)
  target_link_libraries(zanrt_task_frame_allocator_test PRIVATE ws2_32 mswsock)
else()
  find_package(Threads REQUIRED)
  target_link_libraries(zanrt_task_frame_allocator_test PRIVATE Threads::Threads)
  if(NOT APPLE)
    target_link_libraries(zanrt_task_frame_allocator_test PRIVATE rt)
  endif()
endif()
zan_add_runtime_test(runtime_task_frame_allocator zanrt_task_frame_allocator_test)
set_tests_properties(runtime_task_frame_allocator PROPERTIES TIMEOUT 60)

# Source-include/stub scheduler makes timer-before-park races deterministic.
add_executable(zanrt_gate_timeout_test tests/runtime/rt_gate_timeout_test.c)
set_target_properties(zanrt_gate_timeout_test PROPERTIES
  C_STANDARD 11 C_STANDARD_REQUIRED YES
  RUNTIME_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}/cases")
if(NOT WIN32)
  find_package(Threads REQUIRED)
  target_link_libraries(zanrt_gate_timeout_test PRIVATE Threads::Threads)
endif()
zan_add_runtime_test(runtime_gate_timeout zanrt_gate_timeout_test)
set_tests_properties(runtime_gate_timeout PROPERTIES TIMEOUT 30)

add_executable(zanrt_blocking_dispatch_test tests/runtime/rt_blocking_dispatch_test.c)
set_target_properties(zanrt_blocking_dispatch_test PROPERTIES
  C_STANDARD 11 C_STANDARD_REQUIRED YES
  RUNTIME_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}/cases")
if(MSVC)
  target_compile_options(zanrt_blocking_dispatch_test PRIVATE /UNDEBUG)
else()
  target_compile_options(zanrt_blocking_dispatch_test PRIVATE -UNDEBUG)
endif()
if(WIN32)
  target_link_libraries(zanrt_blocking_dispatch_test PRIVATE ws2_32)
else()
  target_link_libraries(zanrt_blocking_dispatch_test PRIVATE Threads::Threads)
endif()
zan_add_runtime_test(runtime_blocking_dispatch zanrt_blocking_dispatch_test)
set_tests_properties(runtime_blocking_dispatch PROPERTIES TIMEOUT 30)

# Standalone POSIX fixture includes rt_sync_proc.c and supplies its clock stub.
if(NOT WIN32)
  add_executable(zanrt_proc_contract_test tests/runtime/rt_proc_contract_test.c)
  set_target_properties(zanrt_proc_contract_test PROPERTIES
    C_STANDARD 11 C_STANDARD_REQUIRED YES
    RUNTIME_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}/cases")
  find_package(Threads REQUIRED)
  target_link_libraries(zanrt_proc_contract_test PRIVATE Threads::Threads)
  zan_add_runtime_test(runtime_proc_contract zanrt_proc_contract_test)
  set_tests_properties(runtime_proc_contract PROPERTIES TIMEOUT 30)
endif()

if(WIN32)
  if(ZAN_PURE_ZAN_CTEST_LINK)
    add_executable(zanrt_iocp_timeout_test tests/runtime/rt_iocp_timeout_test.c)
    zan_attach_pure_zan_rt(zanrt_iocp_timeout_test
      TARGETS zanrt_crash zanrt_timer
      OBJS ${ZAN_RT_CRASH_OBJ} ${ZAN_RT_TIMER_OBJ}
      WIN_LIBS ws2_32 mswsock advapi32 shell32)
  else()
    add_executable(zanrt_iocp_timeout_test
      tests/runtime/rt_iocp_timeout_test.c src/runtime_c/rt_crash.c src/runtime_c/rt_timer.c)
  endif()
  target_link_libraries(zanrt_iocp_timeout_test PRIVATE ws2_32 mswsock)
  zan_add_runtime_test(runtime_iocp_timeout zanrt_iocp_timeout_test)
  set_tests_properties(runtime_iocp_timeout PROPERTIES TIMEOUT 60)
  add_executable(zanrt_mem_recommit_test tests/runtime/rt_mem_recommit_test.c)
  zan_add_runtime_test(runtime_mem_recommit zanrt_mem_recommit_test)
  set_tests_properties(runtime_mem_recommit PROPERTIES TIMEOUT 60)
endif()

if(CMAKE_SYSTEM_NAME STREQUAL "Linux")
  # Test includes rt_timer.c to exercise separate salt output slots directly.
  add_executable(zanrt_hash_salt_test tests/runtime/rt_hash_salt_test.c)
  target_compile_definitions(zanrt_hash_salt_test PRIVATE _GNU_SOURCE)
  target_include_directories(zanrt_hash_salt_test PRIVATE
    ${CMAKE_SOURCE_DIR}/src/runtime_c)
  set_target_properties(zanrt_hash_salt_test PROPERTIES
    C_STANDARD 11 C_STANDARD_REQUIRED YES)
  target_link_libraries(zanrt_hash_salt_test PRIVATE Threads::Threads rt)
  zan_add_runtime_test(runtime_hash_salt zanrt_hash_salt_test)
  set_tests_properties(runtime_hash_salt PROPERTIES TIMEOUT 15)

  if(ZAN_PURE_ZAN_CTEST_LINK)
    add_executable(zanrt_io_handoff_test tests/runtime/rt_io_handoff_test.c)
    zan_attach_pure_zan_rt(zanrt_io_handoff_test
      TARGETS zanrt_timer zanrt_crash
      OBJS ${ZAN_RT_TIMER_OBJ} ${ZAN_RT_CRASH_OBJ})
  else()
    add_executable(zanrt_io_handoff_test
      tests/runtime/rt_io_handoff_test.c src/runtime_c/rt_timer.c src/runtime_c/rt_crash.c)
  endif()
  target_compile_definitions(zanrt_io_handoff_test PRIVATE _GNU_SOURCE)
  target_include_directories(zanrt_io_handoff_test PRIVATE ${CMAKE_SOURCE_DIR}/src/runtime_c)
  target_link_libraries(zanrt_io_handoff_test PRIVATE Threads::Threads rt)
  zan_add_runtime_test(runtime_io_handoff zanrt_io_handoff_test)
  set_tests_properties(runtime_io_handoff PROPERTIES TIMEOUT 15)

  if(ZAN_PURE_ZAN_CTEST_LINK)
    add_executable(zanrt_multiworker_soak_test tests/runtime/rt_multiworker_soak_test.c)
    zan_attach_pure_zan_rt(zanrt_multiworker_soak_test
      TARGETS zanrt_io_mt zanrt_timer zanrt_crash
      OBJS ${ZAN_RT_IO_MT_OBJ} ${ZAN_RT_TIMER_OBJ} ${ZAN_RT_CRASH_OBJ})
  else()
    add_executable(zanrt_multiworker_soak_test
      tests/runtime/rt_multiworker_soak_test.c src/runtime_c/rt_io.c
      src/runtime_c/rt_timer.c src/runtime_c/rt_crash.c)
  endif()
  target_compile_definitions(zanrt_multiworker_soak_test PRIVATE
    _GNU_SOURCE ZAN_IO_STACKLESS_ONLY ZAN_CO_DRIVER)
  target_include_directories(zanrt_multiworker_soak_test PRIVATE
    ${CMAKE_SOURCE_DIR}/src/runtime_c)
  set_target_properties(zanrt_multiworker_soak_test PROPERTIES
    C_STANDARD 11 C_STANDARD_REQUIRED YES)
  target_link_libraries(zanrt_multiworker_soak_test PRIVATE Threads::Threads rt)
  zan_add_runtime_test(runtime_multiworker_soak zanrt_multiworker_soak_test)
  set_tests_properties(runtime_multiworker_soak PROPERTIES TIMEOUT 60
    ENVIRONMENT "ZAN_CO_WORKERS=4;ZAN_SOAK_ROUNDS=8;ZAN_SOAK_BURST=128;ZAN_SOAK_DEADLINE=45")
endif()

# Build the native CPU feature / hw accel gate regression against pure-Zan src/accel/*.zan.
set(ZAN_NATIVE_CPU_GATE_EXE
    "${CMAKE_BINARY_DIR}/cases/native_cpu_feature_gates${CMAKE_EXECUTABLE_SUFFIX}")
file(GLOB _zan_accel_zan_srcs CONFIGURE_DEPENDS "${CMAKE_SOURCE_DIR}/src/accel/*.zan")
add_custom_command(OUTPUT ${ZAN_NATIVE_CPU_GATE_EXE}
    COMMAND ${CMAKE_COMMAND} -E make_directory "${CMAKE_BINARY_DIR}/cases"
    COMMAND "${_zanc2_tool_compiler}"
        "${CMAKE_SOURCE_DIR}/tests/native_cpu_feature_gates.zan"
        --auto-stdlib --stdlib-path "${CMAKE_SOURCE_DIR}/stdlib" ${_zanc2_tool_rt_flags}
        -O2 -o ${ZAN_NATIVE_CPU_GATE_EXE}
    DEPENDS "${CMAKE_SOURCE_DIR}/tests/native_cpu_feature_gates.zan"
        ${_zanc2_tool_rt_deps} ${_zan_accel_zan_srcs}
    COMMENT "Building native CPU feature gate regression (pure Zan)"
    VERBATIM)
add_custom_target(native_cpu_feature_gates ALL DEPENDS ${ZAN_NATIVE_CPU_GATE_EXE})
if(_zanc2_tool_target_deps)
    add_dependencies(native_cpu_feature_gates ${_zanc2_tool_target_deps})
endif()
add_test(NAME native_cpu_feature_gates COMMAND ${ZAN_NATIVE_CPU_GATE_EXE})
set_tests_properties(native_cpu_feature_gates PROPERTIES TIMEOUT 60)

if(CMAKE_SYSTEM_PROCESSOR MATCHES "^(AMD64|amd64|x86_64|x64)$")
  add_test(NAME compiler_cpu_profile
    COMMAND ${CMAKE_COMMAND} -DZANC=${_zanc2_tool_compiler}
      -DROOT=${CMAKE_SOURCE_DIR}
      -DWORK=${CMAKE_BINARY_DIR}/cases/compiler_cpu_profile
      -P ${CMAKE_SOURCE_DIR}/tests/run_cpu_profile.cmake)
  set_tests_properties(compiler_cpu_profile PROPERTIES TIMEOUT 300)
endif()

# ---- json OOM recovery test (A1) ----
# json.c is built with -DZAN_ALLOC_INJECT so its abort-on-OOM policy is replaced
# by NULL-return and the Nth allocation can be forced to fail; the test then
# verifies json_obj_set/json_free stay consistent and leak-free across a failed
# mid-grow realloc (the dangling keys-pointer / leaked-val scenario).
add_executable(zan_json_oom_test
    tests/unit/json_oom_test.c
    src/common_c/json.c
)
target_include_directories(zan_json_oom_test PRIVATE ${CMAKE_SOURCE_DIR})
target_compile_definitions(zan_json_oom_test PRIVATE ZAN_ALLOC_INJECT)
set_target_properties(zan_json_oom_test PROPERTIES
    C_STANDARD 11
    C_STANDARD_REQUIRED YES
)
if(NOT WIN32)
    target_link_libraries(zan_json_oom_test PRIVATE m)
endif()
add_test(NAME unit_json_oom COMMAND zan_json_oom_test)

# ---- json trailing-data rejection test (A2) ----
add_executable(zan_json_trailing_test
    tests/unit/json_trailing_test.c
    src/common_c/json.c
)
target_include_directories(zan_json_trailing_test PRIVATE ${CMAKE_SOURCE_DIR})
set_target_properties(zan_json_trailing_test PROPERTIES
    C_STANDARD 11
    C_STANDARD_REQUIRED YES
)
if(NOT WIN32)
    target_link_libraries(zan_json_trailing_test PRIVATE m)
endif()
add_test(NAME unit_json_trailing COMMAND zan_json_trailing_test)

# ---- json \u0000 rejection test (NUL truncation) ----
add_executable(zan_json_nul_test
    tests/unit/json_nul_test.c
    src/common_c/json.c
)
target_include_directories(zan_json_nul_test PRIVATE ${CMAKE_SOURCE_DIR})
set_target_properties(zan_json_nul_test PROPERTIES
    C_STANDARD 11
    C_STANDARD_REQUIRED YES
)
if(NOT WIN32)
    target_link_libraries(zan_json_nul_test PRIVATE m)
endif()
add_test(NAME unit_json_nul COMMAND zan_json_nul_test)

if(ZAN_BUILD_STAGE0)
# ---- package lock read/write unit test (H-003) ----
add_executable(zan_package_lock_test
    tests/unit/package_lock_test.c
    src/compiler_c/package.c
    src/compiler_c/arena.c
    src/common_c/json.c
)
target_include_directories(zan_package_lock_test PRIVATE
    ${CMAKE_SOURCE_DIR}
    ${CMAKE_SOURCE_DIR}/src/compiler_c
    ${CMAKE_SOURCE_DIR}/src/common_c
)
set_target_properties(zan_package_lock_test PROPERTIES
    C_STANDARD 11
    C_STANDARD_REQUIRED YES
)
if(NOT WIN32)
    target_link_libraries(zan_package_lock_test PRIVATE m)
endif()
add_test(NAME unit_package_lock COMMAND zan_package_lock_test)

# ---- package diamond dependency solver unit test (B-ID82) ----
add_executable(zan_package_diamond_solver_test
    tests/unit/package_diamond_solver_test.c
    src/compiler_c/package.c
    src/compiler_c/arena.c
    src/common_c/json.c
)
target_include_directories(zan_package_diamond_solver_test PRIVATE
    ${CMAKE_SOURCE_DIR}
    ${CMAKE_SOURCE_DIR}/src/compiler_c
    ${CMAKE_SOURCE_DIR}/src/common_c
)
set_target_properties(zan_package_diamond_solver_test PROPERTIES
    C_STANDARD 11
    C_STANDARD_REQUIRED YES
)
if(NOT WIN32)
    target_link_libraries(zan_package_diamond_solver_test PRIVATE m)
endif()
add_test(NAME unit_package_diamond_solver COMMAND zan_package_diamond_solver_test)

# ---- AST visitor & child iteration unit test (B-ID102) ----
add_executable(zan_ast_visitor_test
    tests/unit/ast_visitor_test.c
    src/compiler_c/ast.c
    src/compiler_c/lexer.c
    src/compiler_c/arena.c
    src/compiler_c/diag.c
)
target_include_directories(zan_ast_visitor_test PRIVATE
    ${CMAKE_SOURCE_DIR}
    ${CMAKE_SOURCE_DIR}/src/compiler_c
    ${CMAKE_SOURCE_DIR}/src/common_c
)
set_target_properties(zan_ast_visitor_test PROPERTIES
    C_STANDARD 11
    C_STANDARD_REQUIRED YES
)
if(NOT WIN32)
    target_link_libraries(zan_ast_visitor_test PRIVATE m)
endif()
add_test(NAME unit_ast_visitor COMMAND zan_ast_visitor_test)

# ---- Diag deduplication & UAF protection unit test (B-ID106) ----
add_executable(zan_diag_dedup_test
    tests/unit/diag_dedup_test.c
    src/compiler_c/diag.c
    src/compiler_c/arena.c
)
target_include_directories(zan_diag_dedup_test PRIVATE
    ${CMAKE_SOURCE_DIR}
    ${CMAKE_SOURCE_DIR}/src/compiler_c
    ${CMAKE_SOURCE_DIR}/src/common_c
)
set_target_properties(zan_diag_dedup_test PROPERTIES
    C_STANDARD 11
    C_STANDARD_REQUIRED YES
)
if(NOT WIN32)
    target_link_libraries(zan_diag_dedup_test PRIVATE m)
endif()
add_test(NAME unit_diag_dedup COMMAND zan_diag_dedup_test)

# ---- package source-tree checksum unit test (B-ID90) ----
add_executable(zan_package_tree_checksum_test
    tests/unit/package_tree_checksum_test.c
    src/compiler_c/package.c
    src/compiler_c/arena.c
    src/common_c/json.c
)
target_include_directories(zan_package_tree_checksum_test PRIVATE
    ${CMAKE_SOURCE_DIR}
    ${CMAKE_SOURCE_DIR}/src/compiler_c
    ${CMAKE_SOURCE_DIR}/src/common_c
)
set_target_properties(zan_package_tree_checksum_test PROPERTIES
    C_STANDARD 11
    C_STANDARD_REQUIRED YES
)
if(NOT WIN32)
    target_link_libraries(zan_package_tree_checksum_test PRIVATE m)
endif()
add_test(NAME unit_package_tree_checksum COMMAND zan_package_tree_checksum_test
         WORKING_DIRECTORY "${CMAKE_BINARY_DIR}/cases")

add_executable(zan_package_namespace_test
    tests/unit/package_namespace_test.c
    src/compiler_c/package.c
    src/compiler_c/arena.c
    src/common_c/json.c
)
target_include_directories(zan_package_namespace_test PRIVATE
    ${CMAKE_SOURCE_DIR}
    ${CMAKE_SOURCE_DIR}/src/compiler_c
    ${CMAKE_SOURCE_DIR}/src/common_c
)
set_target_properties(zan_package_namespace_test PROPERTIES
    C_STANDARD 11
    C_STANDARD_REQUIRED YES
)
if(WIN32)
    # These tests compile the same package.c as zanc with the Windows SDK headers.
    foreach(_package_test IN ITEMS zan_package_lock_test zan_package_diamond_solver_test
                                   zan_package_tree_checksum_test zan_package_namespace_test)
        target_compile_definitions(${_package_test} PRIVATE WIN32_LEAN_AND_MEAN)
    endforeach()
else()
    target_link_libraries(zan_package_namespace_test PRIVATE m)
endif()
file(MAKE_DIRECTORY "${CMAKE_SOURCE_DIR}/_scratch")
add_test(NAME unit_package_namespace
    COMMAND zan_package_namespace_test "${CMAKE_SOURCE_DIR}/_scratch")
# 夹具要在源码树的 _scratch 下真建 96 个文件 + 256 个目录（Windows 上还要
# 过一遍杀软扫描），单跑就要 ~20s；30s 在并行档里必然超时——那不是功能回归，
# 是资源争用。给足余量，失败才是真信号。
set_tests_properties(unit_package_namespace PROPERTIES TIMEOUT 180)
endif()

add_test(NAME unit_zan_pm_cli
    COMMAND ${CMAKE_COMMAND}
      -DZAN_PM=${_zan_pm_exe}
      -DWORK_DIR=${CMAKE_SOURCE_DIR}/_scratch/test_pm_cli
      -P ${CMAKE_SOURCE_DIR}/tests/run_pm_cli.cmake)
set_tests_properties(unit_zan_pm_cli PROPERTIES TIMEOUT 30)

# C# 对照语料接进门禁（tests/csharp_compat/）：.expected 就是 C# 程序的实测
# 输出，所以门禁只跑 Zan 一侧、不需要 .NET SDK。pass 用例必须逐字节吻合；
# xfail 用例必须仍然不吻合——否则 xfail 标记过期，run_oracle.py 会报 XPASS，
# 防止"已知红灯"变成永久豁免。这套语料此前没有任何门禁在跑。
find_program(ZAN_PYTHON_EXE NAMES python3 python)
if(ZAN_PYTHON_EXE)
  add_test(NAME csharp_compat_oracle
    COMMAND ${ZAN_PYTHON_EXE} ${CMAKE_SOURCE_DIR}/tests/csharp_compat/run_oracle.py
      --zanc ${_zanc2_tool_compiler}
      --skip-csharp)
  set_tests_properties(csharp_compat_oracle PROPERTIES TIMEOUT 300)
endif()

# Feeding an .html design doc to the compiler is rejected outright: the
# compile-time HTML channel is gone — windows are built with Gui widgets
# and load markup at runtime via Gui.App.LoadHtml.
add_test(NAME diag_html_input_rejected
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/html_input_rejected.html
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_html_input_rejected${_exe_ext}
    "-DEXPECT_REGEX=html_input_rejected\.html.: the compile-time HTML channel has been removed"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_html_input_rejected PROPERTIES TIMEOUT 60)

# B-ID147：窗口引导的两条边界。type=gui 工程里用户写了 static Main 时
# type=gui 工程显式 Main 回归（B-ID222：合成入口废除，入口只有用户
# Main 一种来源）。既有 Main 又无 gui 工程门的程序维持现行缺入口链接错误。
add_test(NAME conformance_gui_docapp_user_main
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_conformance_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/docapp_user_main/UserMainWins.zan
    "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_docapp_user_main.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_docapp_user_main${_exe_ext}
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
set_tests_properties(conformance_gui_docapp_user_main PROPERTIES
    TIMEOUT 120 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}")

# 分区后端下类型名驻留串必须唯一：is/强转按指针比较，单元各复制一份即
# 跨单元强转失败（GUI 程序在 Form.Create 抛 InvalidCastException）。
# --check-leaks 与 -O0（conf_gui_ 默认）都会掩盖此缺陷：本例关泄漏门并钉 -O2。
add_test(NAME conformance_gui_partition_form_cast
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_conformance_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/partition_cast/FormCreateCast.zan
    "-DZANC_ARGS=--auto-stdlib;--no-check-leaks;-O2${_gui_driver_tail}"
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_partition_form_cast.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_partition_form_cast${_exe_ext}
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
set_tests_properties(conformance_gui_partition_form_cast PROPERTIES
    TIMEOUT 300 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}")

# HeavyControls 查表大小写不敏感（HTML 标签规范小写化 vs PascalCase
# 注册键）：精确 miss 后必须走不敏感兜底，否则自定义控件静默回落
# Element——kind 串还在、无任何诊断，事件/布局整体失效。
add_test(NAME conformance_gui_heavy_caseless_lookup
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_conformance_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/heavy_caseless_lookup_test.zan
    "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/heavy_caseless_lookup.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_heavy_caseless${_exe_ext}
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
set_tests_properties(conformance_gui_heavy_caseless_lookup PROPERTIES
    TIMEOUT 120 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}")

# ChildWindow 装配全在框架（窗代码零装载语句，EnsureDesign 为 private）：
# OpenHost 自动装载（DesignName 覆写优先，否则类名同名 html）→ OnCreate
# 钩子 → ViewModel() 换挂 → z-mount 挂载 → 声明式接线；:options 绑
# List<string>、:disabled 绑 bool。Directory.GetDirectories 裸名口径下递归
# 必须拼回父路径，否则 Forms/** 嵌套设计稿在 plain 构建下永远 MISS。
add_test(NAME conformance_gui_cw_docscan
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_conformance_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/cwdocscan/cwdocscan_test.zan
    "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/gui/cwdocscan/cwdocscan.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_cw_docscan${_exe_ext}
    -DWORKDIR=${CMAKE_SOURCE_DIR}/tests/gui/cwdocscan
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
set_tests_properties(conformance_gui_cw_docscan PROPERTIES
    TIMEOUT 120 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}")

# 运行期诊断：子窗 html 声明了窗上不存在的处理器 → OpenHost 装配期
# fail-fast exit 1 并列出缺失名（DocWire.AutoWire，与 Form 同语义）。
add_test(NAME diag_cw_missing_handler
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/cwdocscan/rt/diag_missing_handler.zan
    "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/gui/cwdocscan/diag_missing_handler.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_cw_missing_handler${_exe_ext}
    -DWORKDIR=${CMAKE_SOURCE_DIR}/tests/gui/cwdocscan
    -DEXPECT_RC=1
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
set_tests_properties(diag_cw_missing_handler PROPERTIES
    TIMEOUT 120 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}")

# 运行期诊断：z-mount 槽位的窗字段缺失或 OnCreate 后仍为 null → 装配期
# fail-fast exit 1，一次性列出坏槽位（DocWire.MountSlots）。
add_test(NAME diag_cw_bad_mount
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/cwdocscan/rt/diag_bad_mount.zan
    "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/gui/cwdocscan/diag_bad_mount.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_cw_bad_mount${_exe_ext}
    -DWORKDIR=${CMAKE_SOURCE_DIR}/tests/gui/cwdocscan
    -DEXPECT_RC=1
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
set_tests_properties(diag_cw_bad_mount PROPERTIES
    TIMEOUT 120 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}")

# 运行期诊断：:prop="field" 引用不存在的字段 → 启动期 bind 对账 exit 1
# （DocWire.CheckBinds）。静态值写普通属性（data-tip="literal"）——:属性 只收
# 模型路径，表达式/字面量由 S20 编译期 E2115 拒绝、运行期建树抛异常。
add_test(NAME diag_cw_bad_bindprop
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/cwdocscan/rt/diag_bad_bindprop.zan
    "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/gui/cwdocscan/diag_bad_bindprop.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_cw_bad_bindprop${_exe_ext}
    -DWORKDIR=${CMAKE_SOURCE_DIR}/tests/gui/cwdocscan
    -DEXPECT_RC=1
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
set_tests_properties(diag_cw_bad_bindprop PROPERTIES
    TIMEOUT 120 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}")

add_test(NAME diag_docapp_no_entry
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/docapp_no_entry.zan
    "-DZANC_ARGS=--auto-stdlib"
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_docapp_no_entry${_exe_ext}
    [=[-DEXPECT_REGEX=undefined (reference to [`'](WinMain|main)'|symbol: (WinMain|main)([^a-zA-Z0-9_]|$))|"_main", referenced from:]=]
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_docapp_no_entry PROPERTIES TIMEOUT 120)


# A class that declares constructors has no implicit parameterless one, so
# `new T()` on it has nothing to run and irgen would hand back a zero-filled
# object that faults on its first use (the Help page's designed Card).
add_test(NAME diag_ctor_missing_parameterless
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/ctor_missing_parameterless.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_ctor_missing_parameterless${_exe_ext}
    "-DEXPECT_REGEX=no constructor of .Box. takes 0 argument"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_ctor_missing_parameterless PROPERTIES TIMEOUT 60)

# A method group converted to a delegate must match the delegate's signature.
# The old path accepted any method name for any delegate slot, so
# `On(name, Handle)` could silently bind a zero-arg overload and the handler
# received register garbage as its sender (B-ID48).
add_test(NAME diag_method_group_signature_mismatch
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/method_group_signature_mismatch.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_method_group_signature_mismatch${_exe_ext}
    "-DEXPECT_REGEX=\\[S0110\\] cannot assign value of type .* to variable .a. of type .Diag.Act."
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_method_group_signature_mismatch PROPERTIES TIMEOUT 60)

# S1（docs/ZAN_STANDARD.md §1）：--diag=json 契约——纯 JSON Lines、E0032 位置、
# 缺分号 fix-it 坐标，且把补丁按 offset 应用回源码后必须能编译通过。
add_test(NAME diag_json_fixit
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/diag_json_missing_semicolon.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_json_fixit${_exe_ext}
    -DFIXED_SRC=${CMAKE_BINARY_DIR}/test-out/diag_json_fixit/fixed.zan
    -DEXPECT_CODE=E0032 -DEXPECT_LINE=9 -DEXPECT_COL=9
    -DEXPECT_FIX_LINE=8 -DEXPECT_FIX_COL=18 -DEXPECT_FIX_TEXT_ASCII=59
    -P ${CMAKE_SOURCE_DIR}/tests/run_diag_json.cmake)
set_tests_properties(diag_json_fixit PROPERTIES TIMEOUT 120)

# S11（docs/ZAN_STANDARD.md §3）：类型图强环 W2111——--deny-warnings 下报错，
# fix-it 在回指针 TreeNode.Owner 的类型前插入 "weak "，应用后告警消失、编译通过。
add_test(NAME diag_json_class_cycle
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/diag_json_class_cycle.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_json_class_cycle${_exe_ext}
    -DFIXED_SRC=${CMAKE_BINARY_DIR}/test-out/diag_json_class_cycle/fixed.zan
    "-DZANC_EXTRA=--auto-stdlib;--deny-warnings"
    -DEXPECT_CODE=W2209 -DEXPECT_LINE=12 -DEXPECT_COL=5
    -DEXPECT_FIX_LINE=12 -DEXPECT_FIX_COL=12
    "-DEXPECT_FIX_TEXT_ASCII=119;101;97;107;32"
    -P ${CMAKE_SOURCE_DIR}/tests/run_diag_json.cmake)
set_tests_properties(diag_json_class_cycle PROPERTIES TIMEOUT 180)

# S4（docs/ZAN_STANDARD.md §1）：zanc --summary 公开接口摘要金样——只列公开面、
# 文档取注释块第一句、属性访问器不重复、方法类型参数与基类型保留。
add_test(NAME summary_surface
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/summary/summary_surface.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/summary/summary_surface.out
    -P ${CMAKE_SOURCE_DIR}/tests/run_summary.cmake)
set_tests_properties(summary_surface PROPERTIES TIMEOUT 120)

# S13（docs/ZAN_STANDARD.md §3）：--check-leaks 退出报告——孤儿环逐条打印路径；
# Environment.Exit 时栈帧/静态字段持有的对象是根，不误报。
foreach(_leak_case leak_cycle_report leak_exit_roots)
  add_test(NAME ${_leak_case}
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/leak/${_leak_case}.zan
      -DEXPECT=${CMAKE_SOURCE_DIR}/tests/leak/${_leak_case}.expect
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/${_leak_case}${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_leak_report.cmake)
  set_tests_properties(${_leak_case} PROPERTIES TIMEOUT 120)
endforeach()

# Target-typed overload selection rejects invalid receiver forms and signatures.
foreach(_selected_case receiver signature)
  set(_selected_error_count 3)
  if(_selected_case STREQUAL "signature")
    set(_selected_error_count 4)
  endif()
  add_test(NAME diag_method_group_selected_${_selected_case}
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/method_group_selected_${_selected_case}.zan
      "-DZANC_ARGS=--auto-stdlib"
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_method_group_selected_${_selected_case}${_exe_ext}
      "-DEXPECT_REGEX=\\[(S0105|E2088|S0110)\\] (cannot call instance method .SelectedReceiver.Read.|.StaticOnly. is a static method|cannot assign value of type)"
      -DEXPECT_ERROR_COUNT=${_selected_error_count}
      -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
  set_tests_properties(diag_method_group_selected_${_selected_case} PROPERTIES TIMEOUT 60)
endforeach()

add_test(NAME diag_method_group_array_signature
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/method_group_array_signature.zan
    "-DZANC_ARGS=--auto-stdlib"
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_method_group_array_signature${_exe_ext}
    "-DEXPECT_REGEX=\\[S0110\\] cannot assign value of type .* to variable .(wrongParameter|wrongReturn)."
    -DEXPECT_ERROR_COUNT=2
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_method_group_array_signature PROPERTIES TIMEOUT 60)

# B-ID151: Method groups cannot be used as values without calling or converting to a delegate.
# Overload resolution must not fall back to passing function pointers as values.
add_test(NAME diag_method_group_as_value_rejected
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/method_group_as_value_rejected.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_method_group_as_value_rejected${_exe_ext}
    "-DEXPECT_REGEX=\\[S0110\\] cannot assign value of type .* to variable .v. of type .int."
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_method_group_as_value_rejected PROPERTIES TIMEOUT 60)

# B-ID163①: A sync lambda silently landing on an async delegate used to pass
# the checker and return the type default ("" for strings) at call time.
# A lambda is not a coroutine (in-body await is already E3032).
add_test(NAME diag_lambda_to_async_delegate
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/lambda_to_async_delegate.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_lambda_to_async_delegate${_exe_ext}
    "-DEXPECT_REGEX=\\[S0110\\] cannot assign value of type .* to variable .f. of type .Fetch."
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_lambda_to_async_delegate PROPERTIES TIMEOUT 60)

add_test(NAME diag_method_group_binary_rejected
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/method_group_binary_rejected.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_method_group_binary_rejected${_exe_ext}
    "-DEXPECT_REGEX=\\[S0116\\] arithmetic operator cannot be applied to .int. and"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_method_group_binary_rejected PROPERTIES TIMEOUT 60)

add_test(NAME diag_method_group_call_arg_rejected
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/method_group_call_arg_rejected.zan
    "-DZANC_ARGS=--auto-stdlib"
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_method_group_call_arg_rejected${_exe_ext}
    "-DEXPECT_REGEX=\\[E2039\\] .Value. is a method, not a value; call it as .Value\\(\\)."
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_method_group_call_arg_rejected PROPERTIES TIMEOUT 60)

# A unary operator applied to a class/struct without a matching overload must
# fail with a readable diagnostic. The old path fell into the built-in integer
# arithmetic and subtracted two struct pointers, which the LLVM verifier
# rejected with "Integer arithmetic operators only work with integral types".
add_test(NAME diag_unary_operator_no_overload
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/unary_operator_no_overload.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_unary_operator_no_overload${_exe_ext}
    "-DEXPECT_REGEX=\\[S0116\\] unary numeric operator requires numeric operand"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_unary_operator_no_overload PROPERTIES TIMEOUT 60)

# The same rule for the unary plus sign: the parser used to reject `+a`
# outright ("unexpected token '+'"), so a one-argument `operator +` overload
# could be declared but never used. The parser now accepts the prefix, and a
# class without a unary '+' overload must fail with the same readable wording
# instead of falling into the built-in integer arithmetic.
#
# The sign is spelled .[+]. on purpose: a backslash-escaped \+ does not survive
# the trip through the test command line (the backslash is eaten, leaving a
# bare '+' that the regex engine reads as a quantifier, and the case then fails
# with a diagnostic that is visibly right there in the log).
add_test(NAME diag_unary_plus_no_overload
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/unary_plus_no_overload.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_unary_plus_no_overload${_exe_ext}
    "-DEXPECT_REGEX=\\[S0116\\] unary numeric operator requires numeric operand"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_unary_plus_no_overload PROPERTIES TIMEOUT 60)

# A543: comparing a Binding<T> against the bound type falls through to the
# object==object reference comparison and is silently always false (a live
# binding re-reads the model each frame, so the refs never match). The
# checker must reject it and point at .Get(); Binding == null (testing the
# binding object itself) stays legal.
add_test(NAME diag_binding_equality_read
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/binding_equality_read.zan
    "-DZANC_ARGS=--auto-stdlib"
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_binding_equality_read${_exe_ext}
    "-DEXPECT_REGEX=\\[S0116\\] cannot compare .System[.]Binding<string>. and .string."
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_binding_equality_read PROPERTIES TIMEOUT 60)

# Generic delegate fields must use the receiver's substituted signature.
add_test(NAME diag_generic_delegate_field_assignment_mismatch
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/generic_delegate_field_assignment_mismatch.zan
    "-DZANC_ARGS=--auto-stdlib"
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/case_diag_generic_delegate_field_assignment_mismatch${_exe_ext}
    "-DEXPECT_REGEX=error: \\[S0110\\] cannot assign value of type"
    "-DEXPECT_ERROR_LINES=8;9"
    -DEXPECT_ERROR_COUNT=2
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_generic_delegate_field_assignment_mismatch PROPERTIES TIMEOUT 60)

# Binding.target borrows its owner; three owned RHS forms must be rejected.
add_test(NAME diag_binding_target_owned_temporary
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/binding_target_owned_temporary.zan
    "-DZANC_ARGS=--auto-stdlib"
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/case_diag_binding_target_owned_temporary${_exe_ext}
    "-DEXPECT_REGEX=error: \\[E3105\\] Binding[.]target is non-owning"
    "-DEXPECT_ERROR_LINES=8;9;10"
    -DEXPECT_ERROR_COUNT=3
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_binding_target_owned_temporary PROPERTIES TIMEOUT 60)

# 9.e+ is a malformed exponent, not a numeric-literal member access.
# Existing duplicate E0012 reports and the E0045 parser cascade remain allowed.
add_test(NAME diag_number_dot_exponent_missing_digits
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/number_dot_exponent_missing_digits.zan
    "-DZANC_ARGS=--auto-stdlib"
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/case_diag_number_dot_exponent_missing_digits${_exe_ext}
    "-DEXPECT_REGEX=error: \\[L0004\\] invalid exponent in numeric literal"
    "-DEXPECT_ERROR_LINES=4"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_number_dot_exponent_missing_digits PROPERTIES TIMEOUT 60)

# A unary '-' / '~' on a string: the operand is neither numeric nor a type
# with a matching overload. The checker used to return a bare `type_error`
# sentinel -- which emits no diagnostic of its own -- so the error leaked
# into irgen: `-s` built an integer subtraction on a string pointer (LLVM
# verifier error) and `~s` took the compiler down with it (0xC0000005).
add_test(NAME diag_unary_minus_string
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/unary_minus_string.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_unary_minus_string${_exe_ext}
    "-DEXPECT_REGEX=\\[S0116\\] unary numeric operator requires numeric operand"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_unary_minus_string PROPERTIES TIMEOUT 60)

# A551: a user type named after a built-in (Dict/List/Span/Task/primitives are
# hard-short-circuited in resolve_type) used to be silently shadowed -- member
# lookups fell through to the built-in and reported a misleading "has no
# member". Both the class and the delegate declaration paths must reject it
# at the declaration site.
add_test(NAME diag_builtin_name_shadow_class
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/builtin_name_shadow_class.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_builtin_name_shadow_class${_exe_ext}
    "-DEXPECT_REGEX=type declaration 'Dict' collides with a built-in type name"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_builtin_name_shadow_class PROPERTIES TIMEOUT 60)

add_test(NAME diag_builtin_name_shadow_delegate
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/builtin_name_shadow_delegate.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_builtin_name_shadow_delegate${_exe_ext}
    "-DEXPECT_REGEX=type declaration 'Task' collides with a built-in type name"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_builtin_name_shadow_delegate PROPERTIES TIMEOUT 60)

# E1007 边界：只有 Action/Func（内建可遮蔽名字）在被同名非泛型 delegate
# 遮蔽时才放行到内建泛型合成；普通名字（如 MyAction）必须照旧报 E1007。
add_test(NAME diag_delegate_nongeneric_typeargs
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/delegate_nongeneric_typeargs.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_delegate_nongeneric_typeargs${_exe_ext}
    "-DEXPECT_REGEX=E1007.*the non-generic type .MyAction. cannot be used with type arguments"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_delegate_nongeneric_typeargs PROPERTIES TIMEOUT 60)

# E1006 边界：同理，普通名字的泛型 delegate 传错 arity 必须照旧报 E1006，
# 内建 Action/Func 在 arity 不匹配时才路由到内建合成。
add_test(NAME diag_delegate_generic_wrong_arity
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/delegate_generic_wrong_arity.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_delegate_generic_wrong_arity${_exe_ext}
    "-DEXPECT_REGEX=E1006.*using the generic type .GenAct. requires 1 type arguments .got 2"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_delegate_generic_wrong_arity PROPERTIES TIMEOUT 60)

add_test(NAME diag_generic_new_missing_type_args
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/generic_new_missing_type_args.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_generic_new_missing_type_args${_exe_ext}
    "-DEXPECT_REGEX=E1006.*using the generic type .Box. requires 1 type arguments .got 0"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_generic_new_missing_type_args PROPERTIES TIMEOUT 60)

# A382②: --warn-level=error must upgrade #warning to a fatal error (the
# compile fails and the diagnostic keeps its original W-letter prefix).
add_test(NAME diag_warn_level_error
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/warn_level_error.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_warn_level_error${_exe_ext}
    -DZANC_ARGS=--warn-level=error
    "-DEXPECT_REGEX=W0003. #warning hello"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_warn_level_error PROPERTIES TIMEOUT 60)

# A382④: sizeof(T) is the managed-size primitive of the interop surface.
# Reference-shaped types (string/class/delegate/array) have no fixed
# unmanaged size and must be rejected at check time, like C#'s
# ArgumentException for Marshal.SizeOf of a reference type.
add_test(NAME diag_sizeof_reference_type
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/sizeof_reference_type.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_sizeof_reference_type${_exe_ext}
    "-DEXPECT_REGEX=E4002. sizeof: type 'string' has no fixed unmanaged layout"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_sizeof_reference_type PROPERTIES TIMEOUT 60)


# A382③: #pragma warning disable/restore scopes by source line. The silenced
# #warning must not appear in the log; the restored one must, and the trailing
# syntax error fails the compile so the harness can assert on both.
add_test(NAME diag_pragma_warning_disable
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/pragma_warning_disable.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_pragma_warning_disable${_exe_ext}
    "-DEXPECT_REGEX=#warning this one must show up"
    "-DEXPECT_REGEX_NOT=this one is silenced"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_pragma_warning_disable PROPERTIES TIMEOUT 60)

add_test(NAME diag_unary_tilde_string
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/unary_tilde_string.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_unary_tilde_string${_exe_ext}
    "-DEXPECT_REGEX=\\[S0116\\] operator .~. requires integer operand"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_unary_tilde_string PROPERTIES TIMEOUT 60)

# A unary `!` on a non-bool operand: the binary `&&` / `||` already require
# bool ("both operands must be bool"), the unary one did not -- so `!s` on a
# string silently became "compare the pointer with 0".
add_test(NAME diag_unary_bang_string
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/unary_bang_string.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_unary_bang_string${_exe_ext}
    "-DEXPECT_REGEX=\\[S0116\\] operator .!. requires operand of type .bool."
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_unary_bang_string PROPERTIES TIMEOUT 60)

# `!` has no operator-overload path (there is no `operator !`), so a class
# instance is as wrong as a string -- the lowering was "compare the reference
# with 0".
add_test(NAME diag_unary_bang_class
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/unary_bang_class.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_unary_bang_class${_exe_ext}
    "-DEXPECT_REGEX=\\[S0116\\] operator .!. requires operand of type .bool."
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_unary_bang_class PROPERTIES TIMEOUT 60)

# A nullable bool is not a bool: the binary `&&` / `||` reject it too
# ("both operands must be bool"), so the unary one must as well.
add_test(NAME diag_unary_bang_nullable
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/unary_bang_nullable.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_unary_bang_nullable${_exe_ext}
    "-DEXPECT_REGEX=\\[S0116\\] operator .!. requires operand of type .bool."
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_unary_bang_nullable PROPERTIES TIMEOUT 60)

# A463: the type named in a diagnostic must be the type the user wrote.
# The host used to answer with the type's bare name -- for a nullable that
# name is the *element* type (`bool?` -> "bool"), for an array it is the
# element type too (`int[]` -> "int"). The reader was then sent to the wrong
# line. Every diagnostic now renders the type's shape (`T?` / `T[]` /
# `List<T>`) from one shared source (binder.c: zan_type_display).
add_test(NAME diag_type_shape_nullable
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/type_shape_nullable.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_type_shape_nullable${_exe_ext}
    "-DEXPECT_REGEX=\\[S0110\\] cannot assign value of type .int\\?. to variable .x. of type .int."
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_type_shape_nullable PROPERTIES TIMEOUT 60)

add_test(NAME diag_type_shape_array
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/type_shape_array.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_type_shape_array${_exe_ext}
    "-DEXPECT_REGEX=\\[S0110\\] cannot assign value of type .int. to target of type .int\\[\\]."
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_type_shape_array PROPERTIES TIMEOUT 60)

# The nullable member diagnostic spells the nullable out on purpose ("this
# is `bool?`, not `bool`") -- losing the '?' makes it a statement about a
# type the user never wrote.
add_test(NAME diag_type_shape_nullable_member
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/type_shape_nullable_member.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_type_shape_nullable_member${_exe_ext}
    "-DEXPECT_REGEX=\\[S0202\\] calling method .\.ToString. on possibly null value"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_type_shape_nullable_member PROPERTIES TIMEOUT 60)

# A type parameter cannot be instantiated: `new T()` had no constructor
# entry, so the compiler handed out a null reference and the first member
# access crashed the process.
add_test(NAME diag_new_type_param
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/new_type_param.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_new_type_param${_exe_ext}
    "-DEXPECT_REGEX=\\[E2057\\] cannot instantiate a type parameter"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_new_type_param PROPERTIES TIMEOUT 60)

# `await` 落在 async 方法的 lambda 体内：lambda 不是协程，没有自己的帧可挂。
# 改前宿主把 await 挂到外层协程的块上（跨函数的 br），LLVM 校验直接失败，
# 只吐一句 "code generation failed"；现在给编译期诊断（同步方法里的同样
# 写法合法：没有外层协程，根驱动等得到）。
add_test(NAME diag_await_in_lambda
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/await_in_lambda.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_await_in_lambda${_exe_ext}
    "-DEXPECT_REGEX=.await. inside a lambda is not supported: a lambda is not a coroutine"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_await_in_lambda PROPERTIES TIMEOUT 60)

add_test(NAME diag_await_in_lock
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/await_in_lock.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_await_in_lock${_exe_ext}
    "-DEXPECT_REGEX=\\[S0131\\] cannot 'await' inside the body of a 'lock' statement; use AsyncLock instead"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_await_in_lock PROPERTIES TIMEOUT 60)

# `await` 能不能放在非 async 方法里，判据是"**这个 await 目标需不需要真挂起**"，
# 不是"外层方法是不是 async"。能同步降级的几类（普通值原样求值、async 调用
# 走根驱动、Task.Delay 同步休眠、Task.JoinWait 事件汇合）语义都正确，不该报错
# ——那一半由 conformance 的 async_sync_await_in_co / async_sync_delay 钉住。
# 必须真挂起的那一族（Gate.Park / Socket.*）要把恢复函数挂到协程帧的状态槽上，
# 没有帧就无路可走 → 必须报错。诊断由 irgen 在降级处发出，判据与名单都在那边。
add_test(NAME diag_await_gate_park_outside_async
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/await_gate_park_outside_async.zan
    "-DZANC_ARGS=--auto-stdlib"
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_await_gate_park_outside_async${_exe_ext}
    "-DEXPECT_REGEX=\\[E3033\\] await Gate.Park is only supported inside an async method"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_await_gate_park_outside_async PROPERTIES TIMEOUT 60)

add_test(NAME diag_await_socket_ready_outside_async
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/await_socket_ready_outside_async.zan
    "-DZANC_ARGS=--auto-stdlib"
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_await_socket_ready_outside_async${_exe_ext}
    "-DEXPECT_REGEX=\\[E3034\\] await Socket.ReadReady is only supported inside an async method"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_await_socket_ready_outside_async PROPERTIES TIMEOUT 60)

# lambda 体里的类型错误必须被类型检查抓到：改前 `AST_LAMBDA` 分支把体当
# 表达式交给 check_expr，而块体 lambda 的体是语句块 → 整块体从来没进过类型
# 检查，`int x = "hello"` 编译期一个字都不说，运行期把字符串指针当 int 读。
add_test(NAME diag_lambda_body_type_error
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/lambda_body_type_error.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_lambda_body_type_error${_exe_ext}
    "-DEXPECT_REGEX=\\[S0110\\] cannot assign value of type .string. to variable .x. of type .int."
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_lambda_body_type_error PROPERTIES TIMEOUT 60)


# Convert.ToString 的实参必须有字符串形态。类实例不是 C 字符串：此前编译器
# 拿 strlen 去量对象指针，越界读进程内存（打印出进程映像里的符号名并把程序
# 带崩）；结构体则落进整数格式化分支，生成 %struct.T 传给 i64 形参的非法 IR
# （LLVM 校验失败）。
add_test(NAME diag_convert_tostring_object
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/convert_tostring_object.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_convert_tostring_object${_exe_ext}
    "-DEXPECT_REGEX=cannot convert 'Box' to a string"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_convert_tostring_object PROPERTIES TIMEOUT 60)

add_test(NAME diag_convert_tostring_struct
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/convert_tostring_struct.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_convert_tostring_struct${_exe_ext}
    "-DEXPECT_REGEX=cannot convert 'Pt' to a string"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_convert_tostring_struct PROPERTIES TIMEOUT 60)

# 泛型容器的**类型实参**必须真的被检查。
#
# 此前 `List<T>.Add(T item)` / `Box<T>.Set(T v)` / `Dict.Add(K,V)` 的形参
# 类型是类型参数 T/K/V，checker 对"含类型参数的形参"一般放行。
# 与是 `List<int>.Add("字符串")` 编译通过，运行时把字符串指针存进 int 列表，
# 读出来是垃转指针——静默损捉，不是崩。
#
# 根因两条：
#  - 内建泛型：List/Dict 没有 sym（成员签名在 builtin_api.c 的表里），
#    call_arg_signature 拿不到签名 → 整条实参类型检查今过没被赏过。
#  - 用户泛型类：call_arg_signature 看到 type_arg_count 非零就返回 NULL
#    （恐泛型形参 T 匹配不上），实参检查被整段跳过。
#
# 修法：把形参类型按接收者的类型实参曲换（T → int）后，走同一套
# checker_arg_type_mismatch。
add_test(NAME diag_generic_list_add_wrong_type
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/generic_list_add_wrong_type.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_generic_list_add_wrong_type${_exe_ext}
    "-DEXPECT_REGEX=\\[S0114\\] no matching overload for .(Add|Insert|Contains|Set)."
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_generic_list_add_wrong_type PROPERTIES TIMEOUT 60)

add_test(NAME diag_generic_list_insert_wrong_type
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/generic_list_insert_wrong_type.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_generic_list_insert_wrong_type${_exe_ext}
    "-DEXPECT_REGEX=\\[S0114\\] no matching overload for .(Add|Insert|Contains|Set)."
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_generic_list_insert_wrong_type PROPERTIES TIMEOUT 60)

add_test(NAME diag_generic_user_class_wrong_type
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/generic_user_class_wrong_type.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_generic_user_class_wrong_type${_exe_ext}
    "-DEXPECT_REGEX=\\[S0114\\] no matching overload for .(Add|Insert|Contains|Set)."
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_generic_user_class_wrong_type PROPERTIES TIMEOUT 60)

add_test(NAME diag_generic_dict_wrong_value_type
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/generic_dict_wrong_value_type.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_generic_dict_wrong_value_type${_exe_ext}
    "-DEXPECT_REGEX=\\[S0114\\] no matching overload for .(Add|Insert|Contains|Set)."
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_generic_dict_wrong_value_type PROPERTIES TIMEOUT 60)

# Math.* 的实参必须是数值。类实例此前被直接喂给 sitofp（指针转 double），
# 生成 LLVM 校验失败的非法 IR，诊断信息对用户毫无意义。
add_test(NAME diag_math_object
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/math_object.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_math_object${_exe_ext}
    "-DEXPECT_REGEX=\\[S0114\\] no matching overload for .Sqrt."
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_math_object PROPERTIES TIMEOUT 60)

# Math.Max/Min 是双参特判：必须逐个参数判类型，一个类实例 + 一个整数
# 此前会一路混过去。
add_test(NAME diag_math_max_object
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/math_max_object.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_math_max_object${_exe_ext}
    "-DEXPECT_REGEX=\\[S0114\\] no matching overload for .Max."
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_math_max_object PROPERTIES TIMEOUT 60)

# Convert.ToInt32/ToInt64/ToInt 的实参必须有字符串或数值形态；类实例此前
# 被当成 C 字符串文本去解析（strtoll 读对象首字节），静默返回 0。
add_test(NAME diag_convert_tonumber_object
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/convert_tonumber_object.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_convert_tonumber_object${_exe_ext}
    "-DEXPECT_REGEX=cannot convert 'Box' to a number"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_convert_tonumber_object PROPERTIES TIMEOUT 60)

# Convert.ToDouble 是另一条诊断分支（zan_rt_dbl_parse）。
add_test(NAME diag_convert_todouble_object
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/convert_todouble_object.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_convert_todouble_object${_exe_ext}
    "-DEXPECT_REGEX=Convert.ToDouble: cannot convert 'Box' to a number"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_convert_todouble_object PROPERTIES TIMEOUT 60)

# 文本解析型内建（int.Parse / double.Parse ...）只接受字符串。
add_test(NAME diag_parse_object
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/parse_object.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_parse_object${_exe_ext}
    "-DEXPECT_REGEX=\\[S0114\\] no matching overload for .Parse."
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_parse_object PROPERTIES TIMEOUT 60)

add_test(NAME diag_tryparse_object
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/tryparse_object.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_tryparse_object${_exe_ext}
    "-DEXPECT_REGEX=\\[S0114\\] no matching overload for .TryParse."
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_tryparse_object PROPERTIES TIMEOUT 60)

# Mixed signed/unsigned comparison: the ulong-wins promotion would silently
# reinterpret the signed operand (a negative long becomes a huge ulong), so
# the operator is an error unless the signed side is a non-negative constant
# (B-ID32). Legal shapes live in conformance mixed_sign_compare.
add_test(NAME diag_mixed_sign_compare
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/mixed_sign_compare.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_mixed_sign_compare${_exe_ext}
    "-DEXPECT_REGEX=mixed signed/unsigned comparison needs an explicit cast"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_mixed_sign_compare PROPERTIES TIMEOUT 60)

# A void call has no result, so using one as an argument or an initializer
# is a type error. The checker used to let both slip through and irgen then
# emitted invalid IR (verifier: "Incorrect number of arguments" / "storing
# unsized types") instead of a diagnostic.
add_test(NAME diag_void_value
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/void_value.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_void_value${_exe_ext}
    "-DEXPECT_REGEX=\\[S0114\\] no matching overload for .WriteLine."
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_void_value PROPERTIES TIMEOUT 60)

# `virtual` on a derived method opens a NEW slot (it hides the base body):
# dispatch through a base-typed reference keeps running the base
# implementation, so a framework hook declared `virtual` instead of
# `override` silently never runs (the never-released-pool-lease site-wide
# hang shape). The checker warns; --deny-warnings turns the warning into
# this case's compile failure.
add_test(NAME diag_virtual_hides_inherited_virtual
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/virtual_hides_inherited_virtual.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_virtual_hides_inherited_virtual${_exe_ext}
    "-DZANC_ARGS=--deny-warnings"
    "-DEXPECT_REGEX=hides an inherited virtual"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_virtual_hides_inherited_virtual PROPERTIES TIMEOUT 60)

# The positive face of the same rule: `override` fills the base slot and a
# same-name different-arity method is a plain overload -- neither may trip
# the hidden-virtual warning, so this compiles and runs even under
# --deny-warnings.
add_test(NAME diag_virtual_override_overload_clean
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/virtual_override_overload_clean.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/diag/virtual_override_overload_clean.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_virtual_override_overload_clean${_exe_ext}
    "-DZANC_ARGS=--deny-warnings"
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
set_tests_properties(diag_virtual_override_overload_clean PROPERTIES TIMEOUT 60)

# A complete object initializer builds the object itself, so it may stand in
# for the parameterless constructor the class does not have; a partial one
# leaves the members it skips zero-filled and must still be rejected.
add_test(NAME diag_ctor_initializer_partial
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/ctor_initializer_partial.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_ctor_initializer_partial${_exe_ext}
    "-DEXPECT_REGEX=no constructor of .Box. takes 0 argument"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_ctor_initializer_partial PROPERTIES TIMEOUT 60)

# `string + <class reference>` must be a checker error: irgen's concat
# lowering formats only strings/numerics/char/enum/bool and would otherwise
# strlen the object's raw bytes as text (mojibake on screen, see the snake
# over screen regression).
add_test(NAME diag_concat_reference
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/concat_reference.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_concat_reference${_exe_ext}
    "-DEXPECT_REGEX=cannot concatenate 'string' and 'Score'"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_concat_reference PROPERTIES TIMEOUT 60)

# `delegate += lambda` slipped past the checker (an untyped lambda types as
# error, suppressing the operator rejection) and died at codegen as
# `add ptr, @lambda` -- an internal LLVM verification failure instead of a
# diagnostic. Delegates are single-cast; multicast lives on UiEvent.op_add.
add_test(NAME diag_delegate_combine
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/delegate_combine.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_delegate_combine${_exe_ext}
    "-DEXPECT_REGEX=delegates are single-cast"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_delegate_combine PROPERTIES TIMEOUT 60)


# A hex/binary/octal literal above ulong.MaxValue used to be clamped by
# strtoull with no diagnostic -- a 65-bit literal silently became a DIFFERENT
# number (-1). All three radix paths now reject it like the decimal path does.
add_test(NAME diag_int_literal_radix_overflow
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/int_literal_radix_overflow.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_int_literal_radix_overflow${_exe_ext}
    "-DEXPECT_REGEX=integer literal is too large for 'ulong'"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_int_literal_radix_overflow PROPERTIES TIMEOUT 60)

# An explicit L suffix pins the literal to long; a value above long.MaxValue
# cannot fit and is rejected instead of silently wrapping to -1.
add_test(NAME diag_int_literal_long_suffix_overflow
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/int_literal_long_suffix_overflow.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_int_literal_long_suffix_overflow${_exe_ext}
    "-DEXPECT_REGEX=integer literal is too large for 'long'"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_int_literal_long_suffix_overflow PROPERTIES TIMEOUT 60)

# wasm32 has no C ABI classification for aggregates crossing an extern
# boundary. Declaring one must stay legal (stdlib SIMD headers get pulled
# into compiles that never call them -- the declaration used to hard-error
# and broke conformance_wasm32_file_io_in_try); only a real CALL is the
# reportable offense (abi_pending_report in irgen_abi.c).
add_test(NAME diag_wasm32_struct_extern_call
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/wasm32_struct_extern_call.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_wasm32_struct_extern_call
    "-DZANC_ARGS=--target;wasm32"
    "-DEXPECT_REGEX=\\[E4000\\] call to extern 'Load' passes a struct by value"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_wasm32_struct_extern_call PROPERTIES TIMEOUT 120)

# Regression (A276): a class with no constructor silently discarded the
# arguments of `new C(args)` instead of reporting the arity mismatch.
add_test(NAME diag_ctor_arg_count
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/ctor_arg_count.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_ctor_arg_count${_exe_ext}
    "-DEXPECT_REGEX=\\[E2018\\] no constructor of .Pair. takes 2 argument\\(s\\)"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_ctor_arg_count PROPERTIES TIMEOUT 60)

# A null literal cannot be bound to a value-type parameter: the checker used
# to let it through (or silently pick the value-type overload), and the null
# then travelled to the callee as 0 -- the call site looked fine while every
# assertion downstream disagreed.
add_test(NAME diag_null_to_value_type
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/null_to_value_type.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_null_to_value_type${_exe_ext}
    "-DEXPECT_REGEX=\\[S0114\\] no matching overload for .Take. with 1 argument\\(s\\)"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_null_to_value_type PROPERTIES TIMEOUT 60)

# Regression (A277): the bare-name extern call path overflowed a 16-entry
# parameter-type array with 17+ parameters, surfacing as a bogus LLVM
# verification error. It must now reach the linker (which reports the missing
# C symbol) instead, whether GNU ld or LLD supplies the diagnostic.
add_test(NAME diag_extern_many_params
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/extern_many_params.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_extern_many_params${_exe_ext}
    [=[-DEXPECT_REGEX=undefined (reference to [`']big17'|symbol: big17([^a-zA-Z0-9_]|$))|"_big17", referenced from:]=]
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_extern_many_params PROPERTIES TIMEOUT 60)

# Regression (A283): a 17-dimension array type dropped the rank silently and
# the checker then reported a meaningless "array initializer has 1 element but
# the dimensions describe 65536". The rank is rejected where it is written.
add_test(NAME diag_mdarray_rank
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/mdarray_rank.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_mdarray_rank${_exe_ext}
    "-DEXPECT_REGEX=array rank specifier is too deep"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_mdarray_rank PROPERTIES TIMEOUT 60)

# Regression (A275): a decimal literal above 2^63-1 silently became a negative
# long instead of being diagnosed as out of range.
add_test(NAME diag_ulong_literal_narrowing
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/ulong_literal_narrowing.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_ulong_literal_narrowing${_exe_ext}
    "-DEXPECT_REGEX=\\[S0110\\] cannot assign value of type .ulong. to variable .x. of type .long."
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_ulong_literal_narrowing PROPERTIES TIMEOUT 60)

# A float literal with an exponent but no exponent digits (`1e`, `1e+`) used
# to lex as the mantissa's value (strtod prefix parse): `double a = 1e;`
# compiled and ran as 1.0.
add_test(NAME diag_number_exponent_missing_digits
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/number_exponent_missing_digits.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_number_exponent_missing_digits${_exe_ext}
    "-DEXPECT_REGEX=\\[L0004\\] invalid exponent in numeric literal"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_number_exponent_missing_digits PROPERTIES TIMEOUT 60)

# A hex/binary/octal prefix with no digits (`0x`, `0b`, `0x_`) used to lex as
# INT_LIT 0: `int a = 0x;` compiled and ran as 0.
add_test(NAME diag_number_prefix_missing_digits
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/number_prefix_missing_digits.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_number_prefix_missing_digits${_exe_ext}
    "-DEXPECT_REGEX=\\[L0005\\] expected digits after numeric radix prefix"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_number_prefix_missing_digits PROPERTIES TIMEOUT 60)

# `0o8` used to lex as octal `0` plus decimal `8`, so the parser reported a
# meaningless "expected ';', got 'INT_LIT'" instead of an octal diagnostic.
add_test(NAME diag_number_octal_invalid_digit
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/number_octal_invalid_digit.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_number_octal_invalid_digit${_exe_ext}
    "-DEXPECT_REGEX=\\[L0005\\] expected digits after numeric radix prefix"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_number_octal_invalid_digit PROPERTIES TIMEOUT 60)

# Regression (A280): the nesting guard missed the right-recursive assignment
# and conditional forms and repeated the message per level. 300 parens must be
# reported once, with the source echo windowed.
add_test(NAME diag_expr_nesting_depth
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/expr_nesting_depth.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_expr_nesting_depth${_exe_ext}
    "-DEXPECT_REGEX=\\[P0046\\] expression nesting depth limit exceeded"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_expr_nesting_depth PROPERTIES TIMEOUT 60)

# Regression (A282): an over-deep conditional-compilation frame wrote past
# cond_stack/cond_seen_true (cond_stack[32] aliases cond_depth). The frame is
# counted, not pushed, and the guard still fires.
add_test(NAME diag_pp_nesting_depth
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/pp_nesting_depth.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_pp_nesting_depth${_exe_ext}
    "-DEXPECT_REGEX=conditional-compilation nesting too deep"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_pp_nesting_depth PROPERTIES TIMEOUT 60)

# `new string(bytes)` used to pass the checker (the ctor availability check
# only looked at classes) and irgen's fall-through returned literal 0 -- the
# variable silently became null and failed far from the cause. Scalar
# primitives have no constructors; reject at the source.
add_test(NAME diag_ctor_builtin_scalar
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/ctor_builtin_scalar.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_ctor_builtin_scalar${_exe_ext}
    "-DEXPECT_REGEX=the builtin type 'string' has no constructor"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_ctor_builtin_scalar PROPERTIES TIMEOUT 60)

# A43-A16: a duplicate method (same name, same parameter types) used to
# compile with first-wins semantics -- zero diagnostics for a silent
# semantics swap. Same-signature duplicates must be a hard error while
# legal overloads stay untouched.
add_test(NAME diag_duplicate_member
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/duplicate_member.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_duplicate_member${_exe_ext}
    "-DEXPECT_REGEX=duplicate method .Val. in .Dup."
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_duplicate_member PROPERTIES TIMEOUT 60)

# A43-A15: an unqualified call to a member that exists nowhere in the class
# chain used to lower silently to an empty/zero result instead of erroring.
add_test(NAME diag_implicit_ghost_call
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/implicit_ghost_call.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_implicit_ghost_call${_exe_ext}
    "-DEXPECT_REGEX=\\[S0114\\] no matching overload for .MissingHelper. with 2 argument\\(s\\)"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_implicit_ghost_call PROPERTIES TIMEOUT 60)

# An instance method reached through the type name used to fall through to
# the static call path and drop its receiver argument, failing LLVM
# verification far from the call site; the static path must reject it.
add_test(NAME diag_static_path_instance_call
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/static_path_instance_call.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_static_path_instance_call${_exe_ext}
    "-DEXPECT_REGEX=cannot call instance method .Widget.Draw. via the type name"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_static_path_instance_call PROPERTIES TIMEOUT 60)

add_test(NAME diag_module_initializer_invalid
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/module_initializer_invalid.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_module_initializer_invalid${_exe_ext}
    "-DEXPECT_REGEX=\\[(E2151|S0110|S0104)\\].*module initializer"
    -DEXPECT_ERROR_COUNT=5
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_module_initializer_invalid PROPERTIES TIMEOUT 60)

# Regression (audit H4): a named argument bound past a defaulted parameter
# used to write a NULL into the call's argument list and crash zanc with no
# diagnostic. The rebinder must reject the shape up front.
add_test(NAME diag_named_args_gap
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/named_args_gap.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_named_args_gap${_exe_ext}
    "-DEXPECT_REGEX=\\[S0114\\] no matching overload for .Mix."
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_named_args_gap PROPERTIES TIMEOUT 60)

# Regression (audit H8): an array initializer whose element count does not
# match the dimension product used to overflow the allocation in the built
# program; it must be a compile error.
add_test(NAME diag_array_init_count_mismatch
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/array_init_count_mismatch.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_array_init_count_mismatch${_exe_ext}
    "-DEXPECT_REGEX=array initializer has"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_array_init_count_mismatch PROPERTIES TIMEOUT 60)

# Regression (gallery funnel_pair 闪退): checker_arg_type_mismatch skipped
# every call with a type argument, so a concrete generic container reaching a
# value parameter (List<Cat> into Cat) -- and the mirror direction -- compiled
# silently and the runtime stored the wrong carrier in the slot, faulting on
# first use. Both directions must be a hard error; same-container variance
# (List<int> -> List<Box>) stays with irgen, and Binding<T>/generic-instantiation
# sites stay deferred (checked at the use site after substitution).
add_test(NAME diag_arg_list_to_class
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/arg_list_to_class.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_arg_list_to_class${_exe_ext}
    "-DEXPECT_REGEX=\\[S0114\\] no matching overload for .Count. with 1 argument\\(s\\)"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_arg_list_to_class PROPERTIES TIMEOUT 60)

add_test(NAME diag_ref_out_width_mismatch
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/ref_out_width_mismatch.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_ref_out_width_mismatch${_exe_ext}
    "-DEXPECT_REGEX=ref/out argument 1 of 'TakeRef' must be of type 'long', got 'int'"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_ref_out_width_mismatch PROPERTIES TIMEOUT 60)

add_test(NAME diag_arg_class_to_list
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/arg_class_to_list.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_arg_class_to_list${_exe_ext}
    "-DEXPECT_REGEX=\\[S0114\\] no matching overload for .TakeList. with 1 argument\\(s\\)"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_arg_class_to_list PROPERTIES TIMEOUT 60)

# A call on a built-in receiver (string/List/Dictionary/StringBuilder) has no
# symbol, so the checker typed the call TYPE_ERROR -- which every assignability
# rule accepts. `string[] ks = "a,b,c".Split(",")` therefore compiled, and irgen
# stored a List pointer into an array slot: `.Length` read the List's own
# allocation header (1) and element reads dereferenced a List struct as a
# buffer. The built-in result table (builtin_api.c) now types those calls, so
# the array target is rejected at the source.
add_test(NAME diag_split_into_array
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/split_into_array.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_split_into_array${_exe_ext}
    "-DEXPECT_REGEX=\\[S0110\\] cannot assign value of type .*List<string>. to variable"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_split_into_array PROPERTIES TIMEOUT 60)


# ---- Declared access control ----
# public/private/internal/protected were parsed into metadata but the checker
# never enforced them. Unmarked members stay public; an explicit modifier now
# rejects out-of-scope uses.

add_test(NAME diag_access_private_field
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/access_private_field.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_access_private_field${_exe_ext}
    "-DEXPECT_REGEX=.Vault.secret. is private"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_access_private_field PROPERTIES TIMEOUT 60)

add_test(NAME diag_access_protected_unrelated
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/access_protected_unrelated.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_access_protected_unrelated${_exe_ext}
    "-DEXPECT_REGEX=.Base.shield. is protected"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_access_protected_unrelated PROPERTIES TIMEOUT 60)

add_test(NAME diag_access_private_ctor
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/access_private_ctor.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_access_private_ctor${_exe_ext}
    "-DEXPECT_REGEX=.Safe.Safe. is private"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_access_private_ctor PROPERTIES TIMEOUT 60)

# internal is module-scoped (first two namespace segments); the case needs
# the declaring file on the command line next to the abuser.
add_test(NAME diag_access_internal_module
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/access_internal_module.zan
    "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/tests/diag/access_internal_module_helper.zan"
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_access_internal_module${_exe_ext}
    "-DEXPECT_REGEX=.Core.Tag. is internal to .Acc.Inner."
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_access_internal_module PROPERTIES TIMEOUT 60)

function(zan_add_stage2_access_diag _case _lines _message)
  list(LENGTH _lines _error_count)
  add_test(NAME diag_zanc2_access_${_case}
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_stage2_exe}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/access_${_case}.zan
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_zanc2_access_${_case}${_exe_ext}
      "-DZANC_ARGS=--auto-stdlib;--check-only;${ARGN}"
      "-DEXPECT_REGEX=error: ${_message}"
      "-DEXPECT_ERROR_LINES=${_lines}"
      "-DEXPECT_ERROR_COUNT=${_error_count}"
      -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
  set_tests_properties(diag_zanc2_access_${_case} PROPERTIES TIMEOUT 60 LABELS stage2)
endfunction()

zan_add_stage2_access_diag(private_field 12 "\\[E2002\\] 'Vault[.]secret' is private")
zan_add_stage2_access_diag(protected_unrelated 12 "\\[E2003\\] 'Base[.]shield' is protected")
zan_add_stage2_access_diag(private_ctor 10 "\\[E2002\\] 'Safe[.]Safe' is private")
zan_add_stage2_access_diag(internal_module 7 "\\[E2004\\] 'Core[.]Tag' is internal to 'Acc[.]Inner'"
  ${CMAKE_SOURCE_DIR}/tests/diag/access_internal_module_helper.zan)
zan_add_stage2_access_diag(selected_member "14;19;20;21;22;23;24;31" "\\[E2002\\] '(Vault[.](Pick|Vault|hidden)|Table[.]op_index)' is private")
zan_add_stage2_access_diag(extra_ctor "7;10" "\\[E2002\\] 'Base[.]Base' is private")

# goto into a try/catch/finally/lock region is illegal in C# and the lowering
# cannot honor it either (the handler is not armed on the jump path).
add_test(NAME diag_goto_into_try
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/goto_into_try.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_goto_into_try${_exe_ext}
    "-DEXPECT_REGEX=jumps into a try/catch/finally or lock block"
    -DEXPECT_ERROR_COUNT=7
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_goto_into_try PROPERTIES TIMEOUT 60)


# A cast is the one expression whose operand and target the checker used to
# skip entirely, so an impossible conversion reinterpreted the operand's bits
# instead of failing: `(int)"abc"` handed back the string pointer.
add_test(NAME diag_cast_no_conversion
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/cast_no_conversion.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_cast_no_conversion${_exe_ext}
    "-DEXPECT_REGEX=\\[S0124\\] cannot cast from .string. to .int."
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_cast_no_conversion PROPERTIES TIMEOUT 60)

# The builtin collections lower every member they have by name, so one they
# do not have used to reach the string fallback and answer the strlen of the
# List's own storage -- a plausible-looking number from a member that does
# not exist.
add_test(NAME diag_collection_unknown_member
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/collection_unknown_member.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_collection_unknown_member${_exe_ext}
    "-DEXPECT_REGEX=\\[S0108\\] type .*List<int>. has no member .Length."
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_collection_unknown_member PROPERTIES TIMEOUT 60)

add_test(NAME diag_coll_member_init_standalone
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/coll_member_init_standalone.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_coll_member_init_standalone${_exe_ext}
    "-DEXPECT_REGEX=collection member initializer is only allowed inside an object initializer"
    "-DEXPECT_ERROR_COUNT=1"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_coll_member_init_standalone PROPERTIES TIMEOUT 60)

# An unresolved method call whose result is then read (`t.Describe().Name`) never
# emitted the inner call, so the chain answered the member fallback's 0 instead
# of reporting the missing method -- the unchained `var g = t.Describe();` was
# diagnosed all along.
add_test(NAME diag_unresolved_call_member_chain
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/unresolved_call_member_chain.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_unresolved_call_member_chain${_exe_ext}
    "-DEXPECT_REGEX=\\[S0114\\] no matching overload for .Describe."
    "-DEXPECT_ERROR_COUNT=1"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_unresolved_call_member_chain PROPERTIES TIMEOUT 60)

# 调用一个不存在的成员方法：必须在类型检查阶段就点名报出来。
# 以前 checker 在调用上下文整段跳过成员存在性检查，错误拖到发码阶段，
# 只剩一句 "code generation failed"——既看不到方法名，也看不出是哪个类型。
add_test(NAME diag_call_unknown_method
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/call_unknown_method.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_call_unknown_method${_exe_ext}
    "-DEXPECT_REGEX=\\[S0114\\] no matching overload for .NoSuchMethod."
    "-DEXPECT_ERROR_COUNT=1"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_call_unknown_method PROPERTIES TIMEOUT 60)

# 同名类型被命名空间解析改写成内部 mangle 名（"DupNsA_Widget"）时，
# 诊断里要显示原始名 "DupNsA.Widget"，不能把内部符号名漏给用户。
add_test(NAME diag_call_unknown_method_name
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/call_unknown_method_name.zan
    "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/tests/diag/call_unknown_method_name_lib_a.zan;${CMAKE_SOURCE_DIR}/tests/diag/call_unknown_method_name_lib_b.zan"
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_call_unknown_method_name${_exe_ext}
    "-DEXPECT_REGEX=\\[S0114\\] no matching overload for .NoSuchMethod."
    "-DEXPECT_ERROR_COUNT=1"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_call_unknown_method_name PROPERTIES TIMEOUT 60)

add_test(NAME diag_method_group_as_receiver
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/method_group_as_receiver.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_method_group_as_receiver${_exe_ext}
    "-DEXPECT_REGEX=\\[S0108\\] type .\\(\\) -> Diag.Worker. has no member .Name."
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_method_group_as_receiver PROPERTIES TIMEOUT 60)

add_test(NAME diag_nonexistent_member_access
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/nonexistent_member_access.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_nonexistent_member_access${_exe_ext}
    "-DEXPECT_REGEX=.Thing. has no member .NonExistent."
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_nonexistent_member_access PROPERTIES TIMEOUT 60)

# The bare-identifier receiver trap: with no local/field of that name the
# binder falls through to a unique imported type, and the member error used
# to print the simple name only -- "'Menu' has no member 'visible'" read as
# "my field broke" when the receiver really resolved to the imported class
# (the wuwei sweep misdiagnosed a missing design doc this way). The message
# qualifies the type so the resolution is visible in the error itself.
add_test(NAME diag_member_access_qualifies_type
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/member_access_qualifies_type.zan
    "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/tests/diag/member_access_qualifies_type_lib.zan"
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_member_access_qualifies_type${_exe_ext}
    "-DEXPECT_REGEX=type .Shapes\\.Menu. has no member .visible."
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_member_access_qualifies_type PROPERTIES TIMEOUT 60)

# Call-position face of the same trap: the checker stays silent for a member
# access used as a call callee, so irgen diagnoses it -- it now prints the
# qualified type for the same reason as diag_member_access_qualifies_type.
add_test(NAME diag_member_call_qualifies_type
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/member_call_qualifies_type.zan
    "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/tests/diag/member_access_qualifies_type_lib.zan"
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_member_call_qualifies_type${_exe_ext}
    "-DEXPECT_REGEX=\\[S0114\\] no matching overload for .Show."
    "-DEXPECT_ERROR_COUNT=1"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_member_call_qualifies_type PROPERTIES TIMEOUT 60)

# A generic class body used to be exempted from the call-position member
# existence check as a whole ("the enclosing class has type params -> let it
# pass"). That turned the exemption into a blanket: calling a method nobody
# has inside a generic class compiled fine and only blew up at run time.
# The exemption is now scoped to what actually needs it -- a call that still
# carries a type parameter (ORM's `db.Select<T>()`, whose member set GenDb
# can only resolve once the entity type is concrete). Everything else is
# judged as usual, so all three known receivers here must be diagnosed.
add_test(NAME diag_generic_class_unknown_method
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/generic_class_unknown_method.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_generic_class_unknown_method${_exe_ext}
    "-DEXPECT_REGEX=\\[S0114\\] no matching overload for .NoSuchMethod."
    "-DEXPECT_ERROR_COUNT=3"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_generic_class_unknown_method PROPERTIES TIMEOUT 60)

# B-ID24 (user-adjudicated): a decimal literal in [2^31, 2^32] written into an
# int slot used to wrap two's-complement (the uint32-bit-pattern exemption);
# it now narrows with a CS0031-style error. Hex keeps the ARGB bit-pattern
# wrap, and the explicit cast is the opt-in (conformance_int_literal_range).
add_test(NAME diag_decimal_literal_narrowing
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/decimal_literal_narrowing.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_decimal_literal_narrowing${_exe_ext}
    "-DEXPECT_REGEX=\\[S0110\\] cannot assign value of type .long. to variable .b. of type .int."
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_decimal_literal_narrowing PROPERTIES TIMEOUT 60)

# A member name denotes storage (field/property) or code (method), never both:
# `Class.Name` in a value context reads the slot, so a same-named method is
# unreachable and a delegate built from it calls a data pointer.
add_test(NAME diag_member_name_clash
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/member_name_clash.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_member_name_clash${_exe_ext}
    "-DEXPECT_REGEX=.Row. is declared both as a field and as a method in .Design."
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_member_name_clash PROPERTIES TIMEOUT 60)

# A static field is reachable only through its type name: through a value
# receiver the access used to fold to the constant 0 (crashing irgen on the
# resulting int-vs-pointer compare).
add_test(NAME diag_static_field_via_instance
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/static_field_via_instance.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_static_field_via_instance${_exe_ext}
    "-DEXPECT_REGEX=.other. is a static field of .Holder."
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_static_field_via_instance PROPERTIES TIMEOUT 60)

# Definite assignment: a local read on a path that never assigned it is a
# garbage stack slot at runtime (a null control field, a count nobody set), so
# the checker rejects the read instead of emitting the load.
add_test(NAME diag_unassigned_local
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/unassigned_local.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_unassigned_local${_exe_ext}
    "-DEXPECT_REGEX=use of unassigned local variable .total."
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_unassigned_local PROPERTIES TIMEOUT 60)

# An `out` parameter is a promise that the slot is written before the method
# returns; an early return that skips the write hands the caller an
# uninitialised value.
add_test(NAME diag_unassigned_out_param
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/unassigned_out_param.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_unassigned_out_param${_exe_ext}
    "-DEXPECT_REGEX=out parameter .v. must be assigned before control leaves"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_unassigned_out_param PROPERTIES TIMEOUT 60)
add_test(NAME diag_zanc2_unassigned_out_param
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_stage2_exe}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/unassigned_out_param.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_zanc2_unassigned_out_param${_exe_ext}
    "-DEXPECT_REGEX=out parameter .v. must be assigned before control leaves"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_zanc2_unassigned_out_param PROPERTIES TIMEOUT 60 LABELS stage2)

# Atomic/Volatile intrinsics only take integer (Volatile: also bool/char/float/
# double) targets; a class-typed target would be stored without a retain.
foreach(_zc zanc zanc2)
  if(_zc STREQUAL "zanc")
    set(_atomic_diag_compiler ${_zanc2_tool_compiler})
    set(_atomic_diag_name diag_atomic_arc_target)
  else()
    set(_atomic_diag_compiler ${_zanc2_stage2_exe})
    set(_atomic_diag_name diag_zanc2_atomic_arc_target)
  endif()
  add_test(NAME ${_atomic_diag_name}
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_atomic_diag_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/atomic_arc_target.zan
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/${_atomic_diag_name}${_exe_ext}
      "-DEXPECT_REGEX=E2040.*Atomic.Exchange does not support target type .(Diag.)?Node."
      -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
  set_tests_properties(${_atomic_diag_name} PROPERTIES TIMEOUT 60)
endforeach()
set_property(TEST diag_zanc2_atomic_arc_target APPEND PROPERTY LABELS stage2)

# Capturing a ref/out parameter is illegal in C#: the closure cannot extend a
# caller-owned alias whose lifetime ends when the call returns.
foreach(_mode ref out)
  add_test(NAME diag_closure_${_mode}_capture
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/closure_${_mode}_capture.zan
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_closure_${_mode}_capture${_exe_ext}
      "-DEXPECT_REGEX=\\[S0110\\] cannot capture by-ref variable"
      -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
  set_tests_properties(diag_closure_${_mode}_capture PROPERTIES TIMEOUT 60)
endforeach()

foreach(_math_case signed_unsigned mixed_to_int)
  if(_math_case STREQUAL "signed_unsigned")
    set(_math_expect "\\[S0110\\] cannot assign value of type .float. to variable .result.")
  else()
    set(_math_expect "\\[S0111\\] cannot return value of type .double. from method returning .int.")
  endif()
  add_test(NAME diag_math_minmax_${_math_case}
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/math_minmax_${_math_case}.zan
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_math_minmax_${_math_case}${_exe_ext}
      "-DEXPECT_REGEX=${_math_expect}"
      -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
  set_tests_properties(diag_math_minmax_${_math_case} PROPERTIES TIMEOUT 60)
endforeach()

# Ref/out aliases cannot escape through closures, including async methods and
# constructors that do not pass through the synchronous parameter-boxing path.
foreach(_capture_case async_closure_ref_capture async_closure_out_capture closure_constructor_ref_capture
        async_closure_ref_capture_after_for_shadow async_closure_ref_capture_after_foreach_shadow
        closure_base_initializer_ref_capture closure_this_initializer_ref_capture)
  add_test(NAME diag_${_capture_case}
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/${_capture_case}.zan
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_${_capture_case}${_exe_ext}
      "-DEXPECT_REGEX=\\[S0110\\] cannot capture by-ref variable"
      -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
  set_tests_properties(diag_${_capture_case} PROPERTIES TIMEOUT 60)
endforeach()

# Instance method groups retain this just as capturing lambdas do. Promote the
# warnings to errors so these cases pin the diagnostic rather than leak at run time.
foreach(_cycle_case cycle return)
  add_test(NAME diag_method_group_this_${_cycle_case}
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/method_group_this_${_cycle_case}.zan
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_method_group_this_${_cycle_case}${_exe_ext}
      "-DZANC_ARGS=--auto-stdlib;--deny-warnings"
      "-DEXPECT_REGEX=captures 'this'"
      -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
  set_tests_properties(diag_method_group_this_${_cycle_case} PROPERTIES TIMEOUT 60)
endforeach()
add_test(NAME diag_method_group_this_clean
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/conformance/method_group_this_clean.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/method_group_this_clean.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_method_group_this_clean${_exe_ext}
    "-DZANC_ARGS=--auto-stdlib;--deny-warnings"
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
set_tests_properties(diag_method_group_this_clean PROPERTIES TIMEOUT 60)

# `object` capture in closures is legal since B-ID117: an object is an
# rc-managed i8* and takes the same box+ARC path as CLASS captures (the
# closure dtor releases it by type). The old rejection pins
# (diag_closure_object_capture / diag_closure_object_local_capture) were
# removed with that change; the live coverage is the positive conformance
# case `closure_capture_object` (escape, pattern capture, reassignment,
# capture across an await) plus its leak-checked det twin. The open
# type-parameter capture stays fail-closed (erased slot carries no runtime
# type info, so an escaping closure could not hold it).

# The same rule for a string local, which irgen still starts empty so a stray
# read cannot dereference null: the default is a backstop, not a licence to
# read a variable no path has written.
add_test(NAME diag_unassigned_local_string
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/unassigned_local_string.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_unassigned_local_string${_exe_ext}
    "-DEXPECT_REGEX=use of unassigned local variable .plain."
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_unassigned_local_string PROPERTIES TIMEOUT 60)

# ---- RPC framing test (A3) ----
add_executable(zan_rpc_framing_test
    tests/unit/rpc_framing_test.c
    src/common_c/rpc.c
)
target_include_directories(zan_rpc_framing_test PRIVATE ${CMAKE_SOURCE_DIR})
set_target_properties(zan_rpc_framing_test PROPERTIES
    C_STANDARD 11
    C_STANDARD_REQUIRED YES
)
add_test(NAME unit_rpc_framing COMMAND zan_rpc_framing_test)

add_executable(zanrt_heap_diagnostics_test tests/runtime/rt_heap_diagnostics_test.c)
set_target_properties(zanrt_heap_diagnostics_test PROPERTIES C_STANDARD 11 C_STANDARD_REQUIRED YES)
if(NOT WIN32)
  find_package(Threads REQUIRED)
  target_link_libraries(zanrt_heap_diagnostics_test PRIVATE Threads::Threads)
endif()
zan_add_runtime_test(runtime_heap_diagnostics zanrt_heap_diagnostics_test
  "${CMAKE_BINARY_DIR}/rt_heap_diagnostics_snapshot.txt")
set_tests_properties(runtime_heap_diagnostics PROPERTIES TIMEOUT 30)

# ---- Runtime: allocator double-free detection (rt_mem.c) ----
# Produced programs link the size-class allocator with
# `ld --wrap=malloc,free,calloc,realloc`; a second free of a live block is an
# ARC aliasing bug the allocator turns into an immediate abort. The slab path
# is mmap-based and therefore POSIX-only (Windows falls through to the libc
# heap, where the guard never runs), and ld64 has no --wrap, so the Linux CI
# job is where this runs.
if(NOT WIN32 AND NOT APPLE)
  if(ZAN_PURE_ZAN_CTEST_LINK)
    add_executable(zan_rt_mem_dblfree_test tests/runtime/rt_mem_dblfree_test.c)
    zan_attach_pure_zan_rt(zan_rt_mem_dblfree_test
      TARGETS zanrt_mem zanrt_timer zanrt_crash
      OBJS ${ZAN_RT_MEM_OBJ} ${ZAN_RT_TIMER_OBJ} ${ZAN_RT_CRASH_OBJ})
  else()
    add_executable(zan_rt_mem_dblfree_test
      tests/runtime/rt_mem_dblfree_test.c
      src/runtime_c/rt_mem.c
      src/runtime_c/rt_timer.c # zan_rt_fatal: the slab guards funnel through it
    )
  endif()
  target_include_directories(zan_rt_mem_dblfree_test PRIVATE ${CMAKE_SOURCE_DIR})
  set_target_properties(zan_rt_mem_dblfree_test PROPERTIES
    C_STANDARD 11
    C_STANDARD_REQUIRED YES
  )
  find_package(Threads REQUIRED)
  target_link_libraries(zan_rt_mem_dblfree_test PRIVATE Threads::Threads)
  target_link_options(zan_rt_mem_dblfree_test PRIVATE
    -Wl,--wrap=malloc -Wl,--wrap=free -Wl,--wrap=calloc -Wl,--wrap=realloc
  )
  zan_add_runtime_test(runtime_mem_dblfree zan_rt_mem_dblfree_test)
  set_tests_properties(runtime_mem_dblfree PROPERTIES TIMEOUT 30)

  # Cross-thread frees: a block freed by a thread that did not allocate it must
  # go back to the owning cache, or a server's allocate-here/free-there traffic
  # drifts every block one way and the allocating thread maps slabs forever.
  if(ZAN_PURE_ZAN_CTEST_LINK)
    add_executable(zan_rt_mem_remote_test tests/runtime/rt_mem_remote_test.c)
    zan_attach_pure_zan_rt(zan_rt_mem_remote_test
      TARGETS zanrt_mem zanrt_timer zanrt_crash
      OBJS ${ZAN_RT_MEM_OBJ} ${ZAN_RT_TIMER_OBJ} ${ZAN_RT_CRASH_OBJ})
  else()
    add_executable(zan_rt_mem_remote_test
      tests/runtime/rt_mem_remote_test.c
      src/runtime_c/rt_mem.c
      src/runtime_c/rt_timer.c # zan_rt_fatal: the slab guards funnel through it
    )
  endif()
  target_include_directories(zan_rt_mem_remote_test PRIVATE ${CMAKE_SOURCE_DIR})
  set_target_properties(zan_rt_mem_remote_test PROPERTIES
    C_STANDARD 11
    C_STANDARD_REQUIRED YES
  )
  find_package(Threads REQUIRED)
  target_link_libraries(zan_rt_mem_remote_test PRIVATE Threads::Threads)
  target_link_options(zan_rt_mem_remote_test PRIVATE
    -Wl,--wrap=malloc -Wl,--wrap=free -Wl,--wrap=calloc -Wl,--wrap=realloc
  )
  zan_add_runtime_test(runtime_mem_remote zan_rt_mem_remote_test)
  set_tests_properties(runtime_mem_remote PROPERTIES TIMEOUT 60)

  if(ZAN_PURE_ZAN_CTEST_LINK)
    add_executable(zan_rt_mem_musl_calloc_test tests/runtime/rt_mem_musl_calloc_test.c)
    zan_attach_pure_zan_rt(zan_rt_mem_musl_calloc_test
      TARGETS zanrt_mem zanrt_timer zanrt_crash
      OBJS ${ZAN_RT_MEM_OBJ} ${ZAN_RT_TIMER_OBJ} ${ZAN_RT_CRASH_OBJ})
  else()
    add_executable(zan_rt_mem_musl_calloc_test
      tests/runtime/rt_mem_musl_calloc_test.c
      src/runtime_c/rt_mem.c src/runtime_c/rt_timer.c src/runtime_c/rt_crash.c)
  endif()
  target_include_directories(zan_rt_mem_musl_calloc_test PRIVATE ${CMAKE_SOURCE_DIR})
  set_target_properties(zan_rt_mem_musl_calloc_test PROPERTIES
    C_STANDARD 11 C_STANDARD_REQUIRED YES)
  target_link_libraries(zan_rt_mem_musl_calloc_test PRIVATE Threads::Threads ${CMAKE_DL_LIBS})
  target_link_options(zan_rt_mem_musl_calloc_test PRIVATE
    -Wl,--wrap=malloc -Wl,--wrap=free -Wl,--wrap=calloc -Wl,--wrap=realloc
    -Wl,--wrap=__malloc_allzerop)
  zan_add_runtime_test(runtime_mem_musl_calloc zan_rt_mem_musl_calloc_test)
  set_tests_properties(runtime_mem_musl_calloc PROPERTIES TIMEOUT 30 SKIP_RETURN_CODE 77)
endif()

# Apple has no --wrap: Zan code calls zan_mem_* by name and a registered
# malloc zone hands libc free/realloc of Zan blocks back to rt_mem.c.
if(APPLE)
  if(ZAN_PURE_ZAN_CTEST_LINK)
    add_executable(zan_rt_mem_apple_zone_test tests/runtime/rt_mem_apple_zone_test.c)
    zan_attach_pure_zan_rt(zan_rt_mem_apple_zone_test
      TARGETS zanrt_mem zanrt_timer zanrt_crash
      OBJS ${ZAN_RT_MEM_OBJ} ${ZAN_RT_TIMER_OBJ} ${ZAN_RT_CRASH_OBJ})
  else()
    add_executable(zan_rt_mem_apple_zone_test
      tests/runtime/rt_mem_apple_zone_test.c
      src/runtime_c/rt_mem.c src/runtime_c/rt_timer.c src/runtime_c/rt_crash.c)
  endif()
  target_include_directories(zan_rt_mem_apple_zone_test PRIVATE ${CMAKE_SOURCE_DIR})
  set_target_properties(zan_rt_mem_apple_zone_test PROPERTIES
    C_STANDARD 11 C_STANDARD_REQUIRED YES)
  zan_add_runtime_test(runtime_mem_apple_zone zan_rt_mem_apple_zone_test)
  set_tests_properties(runtime_mem_apple_zone PROPERTIES TIMEOUT 30)
endif()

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
# do the rest. Package-owned sources participate in the same compile as stdlib.
set(_stdlib_stamp ${CMAKE_BINARY_DIR}/stdlib.stamp)
file(GLOB_RECURSE _stdlib_srcs CONFIGURE_DEPENDS
  ${CMAKE_SOURCE_DIR}/stdlib/*.zan
  ${CMAKE_SOURCE_DIR}/packages/*.zan)
add_custom_command(OUTPUT ${_stdlib_stamp}
  COMMAND ${CMAKE_COMMAND} -E touch ${_stdlib_stamp}
  DEPENDS ${_stdlib_srcs}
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
  if(_text MATCHES "using Gui[.;]"
     AND NOT _text MATCHES "using Gui\\.Component\\.CefBrowser")
    set(${_out} TRUE PARENT_SCOPE)
  else()
    set(${_out} FALSE PARENT_SCOPE)
  endif()
endfunction()

# 用例不走通用 glob 的名字（各自有专属 harness）。这份名单是 glob 跳过逻辑
# 与"基准文件存在性"守卫的共同真相源：少一处同步，守卫就会误报或漏报。
set(_conf_skip_cases arc_net_publish embed_compress publish_design_embed shard_deep_refl shard_struct_field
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
  http_table_source_delivery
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
# The pending/drain assertions need the real queue, which lives in zanrt_timer
# (linked on every hosted target, Apple included).
if(TARGET zanrt_timer)
  set(_arc_fixture_cc "${CMAKE_C_COMPILER}")
  if(WIN32)
    set(_arc_fixture_cc "${ZAN_RT_IO_CC}")
  endif()
  add_test(NAME case_arc_deferred_stack COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DCC=${_arc_fixture_cc}
    -DROOT=${CMAKE_SOURCE_DIR}
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/case_arc_deferred_stack${CMAKE_EXECUTABLE_SUFFIX}
    -P ${CMAKE_SOURCE_DIR}/tests/run_arc_deferred_stack.cmake)
  set_tests_properties(case_arc_deferred_stack PROPERTIES TIMEOUT 90 LABELS "standard;arc")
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
if(WIN32 AND EXISTS "${CMAKE_BINARY_DIR}/linux-musl/zanrt_timer.o")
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
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_argfile${_exe_ext}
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

option(ZAN_BUILD_GUI_TESTS "Run the Gui conformance tests" ON)
if(ZAN_BUILD_GUI_TESTS AND ZAN_GUI_AVAILABLE)
  if(APPLE)
    add_test(NAME conformance_gui_capi_platform
      COMMAND ${CMAKE_COMMAND}
        -DZANC=${_conformance_compiler}
        -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/capi_platform_test.zan
        "-DZANC_ARGS=--auto-stdlib;--stdlib-path;${CMAKE_SOURCE_DIR}/stdlib${_gui_driver_tail}"
        -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/gui/capi_platform_test.out
        -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_capi_platform${_exe_ext}
        -DSTDLIB_STAMP=${_stdlib_stamp}
        -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
    set_tests_properties(conformance_gui_capi_platform PROPERTIES TIMEOUT 180)
    # 纯 Zan macOS 平台层：真实 NSEvent → 跨平台事件 ABI（kind/按钮/修饰键/滚轮/字符码点）。
    add_test(NAME case_gui_mac_event_abi
      COMMAND ${CMAKE_COMMAND}
        -DZANC=${_conformance_compiler}
        -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/mac_event_abi_test.zan
        "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
        -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/gui/mac_event_abi_test.out
        -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/case_gui_mac_event_abi${_exe_ext}
        -DSTDLIB_STAMP=${_stdlib_stamp}
        -DWORKDIR=${CMAKE_SOURCE_DIR}
        -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
    set_tests_properties(case_gui_mac_event_abi PROPERTIES TIMEOUT 120)
    # 纯 Zan macOS 无障碍桥：真实窗口经 NSAccessibility 协议读角色/标签/值/帧/父子，按下/聚焦/设值/页签/行选中/命中测试。
    add_test(NAME case_gui_mac_accessibility
      COMMAND ${CMAKE_COMMAND}
        -DZANC=${_conformance_compiler}
        -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/mac_accessibility_test.zan
        "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
        -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/gui/mac_accessibility_test.out
        -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/case_gui_mac_accessibility${_exe_ext}
        -DSTDLIB_STAMP=${_stdlib_stamp}
        -DWORKDIR=${CMAKE_SOURCE_DIR}
        -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
    set_tests_properties(case_gui_mac_accessibility PROPERTIES TIMEOUT 120)
    # 默认开启的无障碍从进程外核对：子进程 osascript 经 System Events 列出标准控件表单的角色/名称/值并执行动作
    # （需要运行 ctest 的终端有“辅助功能”与“自动化 → System Events”权限）。
    add_test(NAME case_gui_mac_accessibility_external
      COMMAND ${CMAKE_COMMAND}
        -DZANC=${_conformance_compiler}
        -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/mac_accessibility_external_test.zan
        "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
        -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/gui/mac_accessibility_external_test.out
        -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/case_gui_mac_accessibility_external${_exe_ext}
        -DSTDLIB_STAMP=${_stdlib_stamp}
        -DWORKDIR=${CMAKE_SOURCE_DIR}
        -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
    set_tests_properties(case_gui_mac_accessibility_external PROPERTIES TIMEOUT 180)
    # macOS 默认字体缺中日韩字形时经 TrueType 回退链补齐。
    add_test(NAME case_gui_mac_cjk_fallback
      COMMAND ${CMAKE_COMMAND}
        -DZANC=${_conformance_compiler}
        -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/mac_cjk_fallback_test.zan
        "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
        -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/gui/mac_cjk_fallback_test.out
        -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/case_gui_mac_cjk_fallback${_exe_ext}
        -DSTDLIB_STAMP=${_stdlib_stamp}
        -DWORKDIR=${CMAKE_SOURCE_DIR}
        -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
    set_tests_properties(case_gui_mac_cjk_fallback PROPERTIES TIMEOUT 120)
    # 纯 Zan 文字栈：CFF/CFF2 轮廓、多字体回退链（PingFang SC 优先）、sbix 彩色 emoji 瓦片、字族选择。
    add_test(NAME case_gui_mac_font_stack
      COMMAND ${CMAKE_COMMAND}
        -DZANC=${_conformance_compiler}
        -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/mac_font_stack_test.zan
        "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
        -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/gui/mac_font_stack_test.out
        -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/case_gui_mac_font_stack${_exe_ext}
        -DSTDLIB_STAMP=${_stdlib_stamp}
        -DWORKDIR=${CMAKE_SOURCE_DIR}
        -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
    set_tests_properties(case_gui_mac_font_stack PROPERTIES TIMEOUT 120)
    # AAT morx 整形：Apple Color Emoji ZWJ/肤色/旗帜连字、Geeza Pro 阿拉伯连写形与 lam-alef。
    add_test(NAME case_gui_mac_morx_shaping
      COMMAND ${CMAKE_COMMAND}
        -DZANC=${_conformance_compiler}
        -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/mac_morx_shaping_test.zan
        "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
        -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/gui/mac_morx_shaping_test.out
        -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/case_gui_mac_morx_shaping${_exe_ext}
        -DSTDLIB_STAMP=${_stdlib_stamp}
        -DWORKDIR=${CMAKE_SOURCE_DIR}
        -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
    set_tests_properties(case_gui_mac_morx_shaping PROPERTIES TIMEOUT 120)
    # 纯 Zan macOS 平台层：IOSurface 直接上屏（CPU 双缓冲/局部上屏、GPU 零回读与行序翻转）。
    add_test(NAME case_gui_mac_present
      COMMAND ${CMAKE_COMMAND}
        -DZANC=${_conformance_compiler}
        -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/mac_present_test.zan
        "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
        -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/gui/mac_present_test.out
        -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/case_gui_mac_present${_exe_ext}
        -DSTDLIB_STAMP=${_stdlib_stamp}
        -DWORKDIR=${CMAKE_SOURCE_DIR}
        -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
    set_tests_properties(case_gui_mac_present PROPERTIES TIMEOUT 120)
    # C ABI 结构传递（zanc2：InvokeWithCC sret/byval/八字节、[UnmanagedCallersOnly] 返回 NSRect）：本机 arm64 与 x86_64（Rosetta）双跑。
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
    # 同一用例走 Stage0 zanc（游戏与 tools/release 实际用的编译器）：NativeMemory.Invoke* 与 UCO 函数指针的结构 C ABI。
    # 曾缺失：x86_64 上 NSRect 按值参数落进 xmm0-3，NSWindow/CALayer 拿到垃圾矩形，--target macos-x64 的 GUI 程序窗口全白。
    if(ZAN_BUILD_STAGE0)
      add_test(NAME case_abi_struct_sysv_gen0
        COMMAND ${CMAKE_COMMAND}
          -DZANC=$<TARGET_FILE:zanc_stage0>
          -DSRC=${CMAKE_SOURCE_DIR}/tests/abi/abi_struct_sysv.zan
          "-DZANC_ARGS=--auto-stdlib"
          -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/abi/abi_struct_sysv.out
          -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/case_abi_struct_sysv_gen0${_exe_ext}
          -DWORKDIR=${CMAKE_SOURCE_DIR}
          -P ${CMAKE_SOURCE_DIR}/tests/abi/run_zanc2_abi_case.cmake)
      set_tests_properties(case_abi_struct_sysv_gen0 PROPERTIES TIMEOUT 120)
      if(_zan_rosetta_rc EQUAL 0)
        add_test(NAME case_abi_struct_sysv_gen0_x64
          COMMAND ${CMAKE_COMMAND}
            -DZANC=$<TARGET_FILE:zanc_stage0>
            -DSRC=${CMAKE_SOURCE_DIR}/tests/abi/abi_struct_sysv.zan
            "-DZANC_ARGS=--auto-stdlib;--target;macos-x64"
            "-DRUN_PREFIX=arch;-x86_64"
            -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/abi/abi_struct_sysv.out
            -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/case_abi_struct_sysv_gen0_x64
            -DWORKDIR=${CMAKE_SOURCE_DIR}
            -P ${CMAKE_SOURCE_DIR}/tests/abi/run_zanc2_abi_case.cmake)
        set_tests_properties(case_abi_struct_sysv_gen0_x64 PROPERTIES TIMEOUT 180)
      endif()
    endif()
    # 纯 Zan macOS 平台层：触控板精细滚动跟手 1:1、突发移动/滚轮合并。
    add_test(NAME case_gui_mac_scroll_coalesce
      COMMAND ${CMAKE_COMMAND}
        -DZANC=${_conformance_compiler}
        -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/mac_scroll_coalesce_test.zan
        "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
        -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/gui/mac_scroll_coalesce_test.out
        -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/case_gui_mac_scroll_coalesce${_exe_ext}
        -DSTDLIB_STAMP=${_stdlib_stamp}
        -DWORKDIR=${CMAKE_SOURCE_DIR}
        -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
    set_tests_properties(case_gui_mac_scroll_coalesce PROPERTIES TIMEOUT 120)
    # App 事件泵：重绘待办时突发输入不丢不重（逻辑跨平台，此处在 macOS 上验证）。
    add_test(NAME case_gui_app_event_burst
      COMMAND ${CMAKE_COMMAND}
        -DZANC=${_conformance_compiler}
        -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/app_event_burst_test.zan
        "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
        -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/gui/app_event_burst_test.out
        -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/case_gui_app_event_burst${_exe_ext}
        -DSTDLIB_STAMP=${_stdlib_stamp}
        -DWORKDIR=${CMAKE_SOURCE_DIR}
        -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
    set_tests_properties(case_gui_app_event_burst PROPERTIES TIMEOUT 120)
    # 纯 Zan macOS 平台层：Form.Every 定时唤醒空闲事件循环；最小化不被误判为关窗。
    add_test(NAME case_gui_mac_form_timer
      COMMAND ${CMAKE_COMMAND}
        -DZANC=${_conformance_compiler}
        -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/mac_form_timer_test.zan
        "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
        -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/gui/mac_form_timer_test.out
        -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/case_gui_mac_form_timer${_exe_ext}
        -DSTDLIB_STAMP=${_stdlib_stamp}
        -DWORKDIR=${CMAKE_SOURCE_DIR}
        -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
    set_tests_properties(case_gui_mac_form_timer PROPERTIES TIMEOUT 120)
    # 纯 Zan macOS 平台层：窗口/应用委托（关窗拦截、⌘Q、实时缩放、backing 变化）、显示链路 vsync、空闲阻塞等待、毛玻璃与圆角。
    add_test(NAME case_gui_mac_window_delegate
      COMMAND ${CMAKE_COMMAND}
        -DZANC=${_conformance_compiler}
        -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/mac_window_delegate_test.zan
        "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
        -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/gui/mac_window_delegate_test.out
        -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/case_gui_mac_window_delegate${_exe_ext}
        -DSTDLIB_STAMP=${_stdlib_stamp}
        -DWORKDIR=${CMAKE_SOURCE_DIR}
        -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
    set_tests_properties(case_gui_mac_window_delegate PROPERTIES TIMEOUT 120)
    # 纯 Zan macOS 平台层：鼠标离开、文件拖放、NSTextInputClient 组字/提交/候选窗定位。
    add_test(NAME case_gui_mac_input
      COMMAND ${CMAKE_COMMAND}
        -DZANC=${_conformance_compiler}
        -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/mac_input_test.zan
        "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
        -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/gui/mac_input_test.out
        -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/case_gui_mac_input${_exe_ext}
        -DSTDLIB_STAMP=${_stdlib_stamp}
        -DWORKDIR=${CMAKE_SOURCE_DIR}
        -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
    set_tests_properties(case_gui_mac_input PROPERTIES TIMEOUT 120)
  endif()

  if(UNIX AND NOT APPLE)
    find_program(XVFB_RUN_EXECUTABLE xvfb-run)
    if(XVFB_RUN_EXECUTABLE)
      add_test(NAME conformance_gui_capi_platform
        COMMAND ${XVFB_RUN_EXECUTABLE} -a ${CMAKE_COMMAND}
          -DZANC=${_conformance_compiler}
          -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/capi_platform_test.zan
          "-DZANC_ARGS=--auto-stdlib;--stdlib-path;${CMAKE_SOURCE_DIR}/stdlib${_gui_driver_tail}"
          -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/gui/capi_platform_test.out
          -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_capi_platform${_exe_ext}
          -DSTDLIB_STAMP=${_stdlib_stamp}
          -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
      set_tests_properties(conformance_gui_capi_platform PROPERTIES TIMEOUT 180)
    endif()
  endif()

  # Closing a tab removes it from the list the strip is iterating; the widget
  # must not be left pointing at an entry that is gone.
  add_test(NAME conformance_gui_tabs
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/tabs_test.zan
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui/src/Gui/Widgets/Tabs.zan;--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_tabs.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_tabs${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  # Dynamic tags model bookkeeping: add/remove raise exactly one Change each,
  # Max gates the interactive trigger only, and the `|`-joined options text
  # round-trips through GetExtra/SetExtra for the designer.

  add_test(NAME conformance_gui_tag_close
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/tag_close_test.zan
      "-DZANC_ARGS=--auto-stdlib;--package-project;${CMAKE_SOURCE_DIR};--subsystem;console;-g;--check-leaks;--arc-guard;--strict-runtime${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/gui/tag_close_test.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_tag_close${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(conformance_gui_tag_close PROPERTIES
    TIMEOUT 360 WORKING_DIRECTORY ${CMAKE_SOURCE_DIR} ENVIRONMENT "ZAN_RT_HARD=1")

  # Switch 增强回归：SizeClsFor 四档映射（tiny 是 Switch 独有的真实
  # 档位）、圆/方轨道几何、内嵌内容的轨道加宽、spinner 相位、新属性
  # （checkedText/Icon/Color、unchecked*、checkedValue/uncheckedValue）
  # 的 GetProp/SetProp 往返，bool 轴 toggle，以及 int 轴（BindValue）
  # 「值==选中值」语义与 value 键的值语义拦截。
  add_test(NAME conformance_gui_switch
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/switch_test.zan
      "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_switch.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_switch${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  # 滚轮路由回归（用户报告“窗口有滚动条时滚轮跳跃”）：逐格线性不重
  # 放不丢格；指针瞬移进滚动区时泵期 cap 判据过期仍兜底出整帧（旧代
  # 码静默吞格→步幅忽大忽小）；嵌套声明者独占一格、外层冻结（修复
  # 前图表 hover 消费与外层翻页双触发）。
  add_test(NAME conformance_gui_wheel_route
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/wheel_route_test.zan
      "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_wheel_route.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_wheel_route${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  # 弹层“按外部关闭”点击穿透回归（用户报告“抽屉/弹出层/下拉/菜单/
  # layer 都会点击穿透到后面”）：释放解析时序根因——按外部关闭的浮层
  # 在按下帧把自己关掉，释放帧快照里弹层已不存在，同一次手势的释放
  # 被解析成其下控件的点击。防线：pressOnBlocker（按下落阻挡区/空白）
  # 时释放不发布点击目标、ClickAvailable 拒绝（弹层仍开时的释放关闭
  # 除外——下拉需要它）；悬停在开启弹层下方被 PointerCaptured 收走；
  # ContextMenu 菜单外释放只返回 -2 且不触发其下控件。
  add_test(NAME conformance_gui_overlay_penetrate
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/overlay_penetrate_test.zan
      "-DZANC_ARGS=--auto-stdlib;-g;--strict-runtime;--check-leaks;--arc-guard${_gui_driver_tail}"
      -DHARD=1
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_overlay_penetrate.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_overlay_penetrate${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  # 弹层关闭手势不得穿透下层，Modal/Drawer 遮罩在连续输入、未重绘时同样生效。
  add_test(NAME conformance_gui_overlay_penetration_core
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/overlay_penetration_core_test.zan
      "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_overlay_penetration_core.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_overlay_penetration_core${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  # ScrollView 拖拽重锚定回归（用户报告“滚动条滚动时界面卡死/页面自
  # 己跑”）：拖拽期间内容高度变化（自动量高、图片加载）时旧锚点公式
  # off = dragOffset0 + dyPix*mo/travel 用新 mo 配旧锚点 —— 按住不动
  # 也会自己滚，mo 越大正反馈越强。修复后 mo 变化即以当前位置重锚。
  add_test(NAME conformance_gui_scroll_drag_reanchor
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/scroll_drag_reanchor_test.zan
      "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_scroll_drag_reanchor.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_scroll_drag_reanchor${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  # ListView 自带滚动条按住拖动回归：行热区让位（rowW=bw-barW）后
  # 滑块/轨道仍可按住拖动——滚动条命中区比行后注册（顶层）且向行
  # 内侧多伸 grab=Scale(5)；拖滚动条全程行不得被选中（松手点行）。
  add_test(NAME conformance_gui_listview_scrollbar_drag
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/listview_scrollbar_drag_test.zan
      "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_listview_scrollbar_drag.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_listview_scrollbar_drag${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  # UiDriver `clickid @语义名` 回归：命中区注册时带的语义标签在点击
  # 时刻当场解析（后注册者=顶层优先），脚本不再持有逐帧漂移的数字
  # id——前方控件增减（顶漂）后按名点击仍然命中，未知名字被拒绝且
  # 不注入。数字 id 漂移曾是 ListView 拖动停摆/菜单滚动条跳跃的冲突
  # 源，这是它的脚本侧根治通道。
  add_test(NAME conformance_gui_uidriver_label_click
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/uidriver_label_click_test.zan
      -DSTDLIB_STAMP=${_stdlib_stamp}
      "-DZANC_ARGS=--auto-stdlib;--subsystem;console;-g;--check-leaks;--arc-guard;--strict-runtime${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_uidriver_label_click.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_uidriver_label_click${_exe_ext}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(conformance_gui_uidriver_label_click PROPERTIES
    TIMEOUT 360 WORKING_DIRECTORY ${CMAKE_SOURCE_DIR} ENVIRONMENT "ZAN_RT_HARD=1")

  # Ribbon 溢出菜单回归：条带放不下时右端出现「»」，放不下的命令收进
  # 菜单。断言“画出来的 + 进菜单的 = 命令总数”，可见命令完整落在
  # 可用宽度内，宽条带没有溢出，点「»」返回 OverflowRequest。
  add_test(NAME conformance_gui_ribbon_overflow
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/ribbon_overflow_test.zan
      "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_ribbon_overflow.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_ribbon_overflow${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  # ChatView 气泡模式回归（桌面 IM 客户端实机反馈“消息乱码、滚动条方向
  # 反了、已读标记看不见”）：(1) bscr 的语义是“离底部多少像素”，滚轮
  # 向上=看更旧=离底部更远=加；写成减号时向上滚被钳在 0，界面纹丝
  # 不动而向下滚直接到底。(2) 已送达/已读小字复用名字行那截高度，
  # 而名字行高度只在群聊 showNames 时非零——一对一里标签没有高度可
  # 占，服务端 acked/readed 全对却一个像素都看不见；名字行高度必须
  # 独立于 showNames 计算。(3) 重排缓存签名要带每条 message 的 kind，
  # 否则非末条的回执从已送达变已读时签名不变，冻在缓存里永不重画。
  add_test(NAME conformance_gui_chatview_bubble
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/chatview_bubble_test.zan
      "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_chatview_bubble.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_chatview_bubble${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  # ListView 禁用行（不可选选项）回归：WithSelectable 的门与模板行
  # 控件自带 Disabled 都必须关死行的全部选择途径——点选、Ctrl+点选、
  # Shift+范围（内部禁用行跳过）、右键、程序化 SelectIndex、悬停。
  add_test(NAME conformance_gui_listview_disabled
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/listview_disabled_test.zan
      "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_listview_disabled.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_listview_disabled${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  # VirtualList template rows: rows are built lazily (never at SetRows, only
  # when a frame needs them in the viewport) and the string-mode bookkeeping
  # stays intact across the mode switch.
  add_test(NAME conformance_gui_virtuallist
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/virtuallist_test.zan
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui/src/Gui/Widgets/VirtualList.zan;--auto-stdlib;-g;--strict-runtime;--check-leaks;--arc-guard${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_virtuallist.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_virtuallist${_exe_ext}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(conformance_gui_virtuallist PROPERTIES
    WORKING_DIRECTORY ${CMAKE_SOURCE_DIR} ENVIRONMENT "ZAN_RT_HARD=1")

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


  add_test(NAME conformance_gui_icon
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/icon_test.zan
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui/src/Gui/Graphics/Icons/Icon.zan;--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_icon.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_icon${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  add_test(NAME conformance_gui_image
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/image_test.zan
      "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_image.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_image${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)


  # 上传组件：模型往返（Kind/15 Props/Events/工厂）、门与状态机
  # （Accept/Max/BeforeUpload/Disabled、CustomRequest、Submit、
  #  SetItem* 与 Finish/Error/Remove/Clear 计数、LastItem、Upload
  # 别名路由），以及无头渲染一帧后的触发/行/链接/下载命中区、
  # 拖放落区与 ::trigger 主题色非回退断言。进度全部显式驱动。
  # 共享富文本：Gui.RichTextParser 解析语义（快捷色/#c 十六进制与
  # 十进制/## 转义/未知标签字面保留/换行断行/#md #rt #lf 对齐/链接
  # 标记/#item #z）、Game.Arpg 薄适配层转发与颜色互换，以及
  # Gui.Widget.RichText 无头渲染一帧后的排版契约（折行跨行同色段
  # 延续、行对齐快照、底端锚定 maxScroll 写出与滚动钳制）。
  add_test(NAME conformance_gui_richtext
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/richtext_test.zan
      "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_richtext.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_richtext${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  add_test(NAME conformance_gui_upload
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/upload_test.zan
      "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_upload.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_upload${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  # 分页组件：Element Plus 页码窗口算法（省略号 = 0 占位，领起/
  # 居中/收尾三态与 slots 边界）、item-count 计页与钳制、SetPage
  # 的 Change 恰好一次、sizes/段顺序/自定义文案往返，以及组件
  # 模型（Props/GetProp/SetProp/SetExtra/Events/ControlFactory）。
  # Binding 在准备期生成按钮；连续 Paint 不读取绑定或重建控件树。
  add_test(NAME conformance_gui_pagination
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/pagination_test.zan
      -DSTDLIB_STAMP=${_stdlib_stamp}
      "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_pagination.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_pagination${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  # 数值滚动动画（countup.js 风格）：ValueAt 插值与 Format 千分位/
  # 国际化纯函数，tick 注入驱动的走动/暂停恢复无跳变/重摆/Finish
  # 单次触发，以及组件模型（Kind/Props/Events/ControlFactory）。

  # 步骤指示器（Naive UI n-steps）：StatusNorm 白名单、StateClass
  # 位置→状态类、items 串往返（"A|B=desc"）、GetProp/SetProp 往返
  # （placement/status/finishIcon/errorIcon/clickable + class/name
  # 走基类）、GetExtra/SetExtra("items")、Change 事件接线。

  # 时间线强化：TimelineItem 构造重载（icon/pending 字段）、SizeClass
  # 映射、horizontal/right 形态判定（token 匹配）、items 串往返
  # （`;` 分段——时间自带冒号；pending 尾段）、Of/AddItemIcon、
  # Props 键序（size/class）与 Size→SizeCls 联动。

  # DatePicker 十一种形式的文本往返（起止颠倒交换、week 周一起始、
  # 季度小写归一、非法文本保留原值），以及弹层指针捕获：弹层展开后
  # 压住邻居的触发按钮，鼠标在弹层里滑动不得让邻居抢走 current 把
  # 正开着的日历关掉（归属判定必须走 Ui.Over/PointerCaptured）。
  add_test(NAME conformance_gui_datepicker
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/datepicker_test.zan
      "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_datepicker.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_datepicker${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)


  # ListItem 两行列表行：测量契约（副标题行/对称留白计入高度、
  # 重复测量稳定）与 selected 状态的配色解析——状态规则断掉时
  # 选中行是主色带上的白字白底（charts 导航事故的病根）。
  add_test(NAME conformance_gui_listitem
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/listitem_test.zan
      "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_listitem.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_listitem${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  add_test(NAME conformance_gui_chart_frame_model_reuse
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/chart_frame_model_reuse_test.zan
      -DSTDLIB_STAMP=${_stdlib_stamp}
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui.Charts/src/Gui/Component/Chart/Chart.zan;--auto-stdlib;--package-project;${CMAKE_SOURCE_DIR};--subsystem;console;-g;--check-leaks;--arc-guard;--strict-runtime${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/gui/chart_frame_model_reuse_test.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_chart_frame_model_reuse${_exe_ext}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(conformance_gui_chart_frame_model_reuse PROPERTIES
    TIMEOUT 360 WORKING_DIRECTORY ${CMAKE_SOURCE_DIR} ENVIRONMENT "ZAN_RT_HARD=1")

  add_test(NAME conformance_gui_chart_symbol
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/chart_symbol_test.zan
      "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_chart_symbol.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_chart_symbol${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  # 图表填充光栅化亚像素 AA 回归（用户报告图表斜线/曲线大量毛刺）：
  # 雷达 FillPolyAlpha / 弦图 FillPolyWinding 此前整数交点配整列
  # FillRect，斜边成阶梯；现采样行中心并以 1/256 定点求交，段首末
  # 列按小数覆盖率混合（新增 FillSpanAlpha）。用例直测四入口的
  # 逐像素覆盖（水平段端点/三角斜边/五角星非零环绕/面积列顶边），
  # 统计"纯色直贴纯背景"硬相接数（旧实现三角 56、五角星 152 →
  # 新实现 0、4）。
  add_test(NAME conformance_gui_chart_fillaa
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/chart_fillaa_test.zan
      "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_chart_fillaa.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_chart_fillaa${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  # ChildWindow 保留树 × 宿主阴影带坐标回归：带 SetWindowShadow 的
  # 异形宿主把内容轮廓推离画布原点 (ShapeOffX, ShapeOffY)，Render
  # 此前把树 Arrange 在画布 (0, top)，整树压进阴影带一圈带宽。修复
  # 后树从内容原点起摆；用例同时断言普通宿主（off=0）行为不变
  # （修复前树原点 x=0 压带 → 修复后 == ShapeOffX）。
  add_test(NAME conformance_gui_childwindow_shape
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/childwindow_shape_test.zan
      "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_childwindow_shape.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_childwindow_shape${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  # 关闭最大化按钮的窗口：双击标题栏与 SC_MAXIMIZE 必须断路（App
  # 把按钮状态登记给外壳 SetMaximizable）。NC 消息与系统命令是
  # Win32 概念，用例投递真实消息后同步泵掉，仅 Windows 注册。
  if(WIN32)
    add_test(NAME conformance_gui_maxbtn_dblclick
      COMMAND ${CMAKE_COMMAND}
        -DZANC=${_conformance_compiler}
        -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/maxbtn_dblclick_test.zan
        "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
        -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_maxbtn_dblclick.out
        -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_maxbtn_dblclick${_exe_ext}
        -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  endif()

  # 图表主题包（Gui.Component.Chart/themes，图表自己的皮肤层）：
  # UseChartTheme 叠加 chart::series-N/axis/grid 规则，"default" 卸载
  # 后恢复跟随 Gui 皮肤；未知包名被拒且当前主题不变。
  add_test(NAME conformance_gui_chart_theme
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/chart_theme_test.zan
      "-DZANC_ARGS=--auto-stdlib;-g;--strict-runtime;--check-leaks;--arc-guard${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_chart_theme.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_chart_theme${_exe_ext}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(conformance_gui_chart_theme PROPERTIES
    WORKING_DIRECTORY ${CMAKE_SOURCE_DIR} ENVIRONMENT "ZAN_RT_HARD=1")

  # 无限画布工作流引擎回归（Zan.Gui.Workflow）：端口兼容矩阵、DAG 防成环、
  # 指针锚点缩放不变量、Kahn 拓扑排版、ZanWorkflowGraph v1 JSON IR 往返、
  # 撤销/重做与默认中文/英文切换、workflow::* 皮肤令牌解析与无窗口矢量绘制。
  add_test(NAME conformance_gui_workflow_canvas
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/workflow_canvas_test.zan
      "-DZANC_ARGS=--auto-stdlib;-g;--strict-runtime;--check-leaks;--arc-guard${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_workflow_canvas.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_workflow_canvas${_exe_ext}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(conformance_gui_workflow_canvas PROPERTIES
    WORKING_DIRECTORY ${CMAKE_SOURCE_DIR} ENVIRONMENT "ZAN_RT_HARD=1")

  # 纯无头 Zan.Workflow 执行引擎回归（零 GUI 依赖：拓扑调度、确定性哈希缓存断点续跑、
  # 上游失败隔离与标准 SSE 帧序列化）。
  add_test(NAME conformance_workflow_runtime
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/conformance/workflow_runtime_test.zan
      "-DZANC_ARGS=--auto-stdlib;-g;--strict-runtime;--check-leaks;--arc-guard"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/workflow_runtime.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_workflow_runtime${_exe_ext}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(conformance_workflow_runtime PROPERTIES
    WORKING_DIRECTORY ${CMAKE_SOURCE_DIR} ENVIRONMENT "ZAN_RT_HARD=1")

  # calendar 坐标系回归（此前"整类零实现"：10 个官方 calendar 示例在
  # 注册表里挂着但渲染全空）。覆盖分发（option.calendar[] -> kind
  # "calendar"）、range 归一化（整年/整月/单日/数组）、orient/cellSize/
  # firstDay、子系列（heatmap/scatter/effectScatter/graph/pie/custom）
  # 的日期落格与上色。读到 examples/gui_charts/options/ 的官方 option，
  # 故 WORKDIR 给源树根、argv[0] 给 options 目录（用例内支持两种调用）。
  add_test(NAME conformance_gui_chart_calendar
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/chart_calendar_test.zan
      "-DZANC_ARGS=--auto-stdlib;-g;--strict-runtime;--check-leaks;--arc-guard${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_chart_calendar.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_chart_calendar${_conformance_suffix}${_exe_ext}
      -DSTDLIB_STAMP=${_stdlib_stamp}
      -DRUN_ARGS=${CMAKE_SOURCE_DIR}/examples/gui_charts/options
      -DWORKDIR=${CMAKE_SOURCE_DIR}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(conformance_gui_chart_calendar PROPERTIES
    WORKING_DIRECTORY ${CMAKE_SOURCE_DIR} ENVIRONMENT "ZAN_RT_HARD=1")

  # 堆叠面积带边界亚像素 AA 回归（用户报告 Line4 条带边缘毛刺）：
  # 带边界此前用整数 YOf 计算并被量化到整行，FillBandFx 的亚像素
  # 光栅化拿不到 1/256 精度，缓坡每列硬跳一行成阶梯锯齿。修复后
  # 边界走 YOfFx 16.8 定点直进光栅化器；用例统计纯彩带硬相接数
  # （修复前 1065 → 修复后 4）。
  add_test(NAME conformance_gui_chart_stackedarea_aa
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/chart_stackedarea_aa_test.zan
      "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_chart_stackedarea_aa.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_chart_stackedarea_aa${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  # option 级 backgroundColor 整卡底色回归（账本 A13）：官方
  # option.backgroundColor 是整卡底色，pie-custom 的 #2c343c 深底配
  # label.color:rgba(255,255,255,.3) 白字、gauge-car 的 #000 都是配套
  # 设计。此前 ChartView.Render 先铺了它，紧接着 DrawPanelI/PanelHead
  # 用主题面板色把整卡盖回去，底色永远不可见（白底渲染时白字直接消失）。
  # 用例离屏渲染真图后采样卡片四角/右中像素（Canvas.GetPixel，与
  # chart_fillaa 同一套无窗口装置）：声明 #2c343c/#000 的图卡片必须
  # 是该色，未声明的图必须仍是主题面板色（不回归）。
  add_test(NAME conformance_gui_chart_background
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/chart_background_test.zan
      "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_chart_background.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_chart_background${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  # barMinHeight 最小柱高回归（账本 A5）：ECharts layout/barGrid.ts:456-472
  # 把 |height| < barMinHeight 的柱条按符号补足（竖向分支的判定是
  # height<=0，零值柱因此归"向上"），值轴横向时补的是宽度。此前该选项
  # 从不解析也不应用，几乎为零的柱条取整成 0px 整根消失。
  # 用例离屏渲染真图后逐像素数出柱条包围盒（Canvas.GetPixel，与
  # chart_fillaa / chart_background 同一套无窗口装置）：声明 min 的
  # 柱条必须达到该像素数，未声明的必须仍是原样（不回归）。
  add_test(NAME conformance_gui_chart_barminheight
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/chart_barminheight_test.zan
      "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_chart_barminheight.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_chart_barminheight${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  # C5 回归：geo 组件形态（geo-choropleth-scatter / geo-map-scatter /
  # scatter-map-brush）的地图底图与按经纬度投影的散点必须绘制。
  # 四处缺陷同源：DispatchKind 按首个可见系列分发（geo 底图是面板骨架，
  # 与 calendar/polar 同级）、DrawMap 用 LeadSeries 取几何载体（取到的是
  # 没有 regions 的 scatter）、ResolvedChart.DrawOption 漏拷 geos（渲染期
  # 读的是 drawOption，geos.Count 恒 0）、map 系列的 map 名不继承宿主 geo
  # （ECharts getMapType()）。用例按真实示例的系列形态构造
  # （s0 = coordinateSystem:"geo" 的 scatter、s1 = {type:'map',geoIndex:0}），
  # 离屏渲染后逐像素数投影点与绘图区墨迹（Canvas.GetPixel，与
  # chart_barminheight / chart_background 同一套无窗口装置）。
  add_test(NAME conformance_gui_chart_geodispatch
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/chart_geodispatch_test.zan
      "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_chart_geodispatch.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_chart_geodispatch${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  add_test(NAME conformance_gui_chart_breaks
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/chart_breaks_test.zan
      "-DZANC_ARGS=--auto-stdlib;-g;--strict-runtime;--check-leaks;--arc-guard${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_chart_breaks.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_chart_breaks${_exe_ext}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(conformance_gui_chart_breaks PROPERTIES
    TIMEOUT 360 WORKING_DIRECTORY ${CMAKE_SOURCE_DIR} ENVIRONMENT "ZAN_RT_HARD=1")

  add_test(NAME conformance_gui_text
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/text_test.zan
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui/src/Gui/Graphics/Text/Text.zan${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_text.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_text${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)


  # 签名提示的重载切换（VS 的参数信息「◀ 2/3 ▶」）：全部重载由外部
  # 提供者给出，编辑器按当前实参自动挑一条，手动切换后保持选择，
  # 浮层画出重载计数且箭头可点。

  # 补全候选分层回归（弹窗顶部只剩 for/if/class/try，工程符号被挤出
  # 前 80 条）：按 VS 口径分层——局部变量/参数 > 属性 > 字段 > 方法 >
  # 枚举 > 类型 > 关键字 > 代码片段，裸词沉底；工程符号必须排在片段与
  # 关键字之前，语义(LSP)候选同样按种类分层。

  # 语言服务推送的语义诊断（打字即报）回归：诊断按文档路径存放，
  # 换文档不串诊断；同一行多条诊断可逐条取到；空诊断清空该文档；
  # 区间与严重级原样带出（编辑器靠它们画波浪线）。

  # 代码片段（snippet）回归：模板解析（$1 / ${1:默认值} / ${1|选项|} /
  # $0 / 转义）、插入后光标落在第一个洞、洞里打字后 Tab 仍能跳到下一个洞、
  # 最后一个洞之后 Tab 把光标放到模板末尾。





  # 代码编辑器右键菜单的点击穿透回归：右键菜单是模态浮层，菜单外的
  # 那一下点击只用来「关菜单」，不该再落回下层控件。此前菜单只注册
  # 了自身矩形的命中阻挡区，菜单外的按下照常解析成下层按钮的点击
  # 目标（关菜单的同时把下层也点了一下）。菜单须铺全窗拦截区，且
  # 登记为 hit-only（只吞点击、不把原生浮层裁掉）。



  add_test(NAME conformance_gui_datatable
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/datatable_test.zan
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui.DataTable/src/Gui/Component/DataTable/DataTable.zan;--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_datatable.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_datatable${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  add_test(NAME conformance_gui_datatable_identity
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/datatable_identity_test.zan
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui.DataTable/src/Gui/Component/DataTable/DataTable.zan;--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_datatable_identity.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_datatable_identity${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  add_test(NAME conformance_gui_datatable_query
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/datatable_query_test.zan
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui.DataTable/src/Gui/Component/DataTable/DataTable.zan;--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_datatable_query.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_datatable_query${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  add_test(NAME conformance_gui_datatable_topn
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/datatable_topn_test.zan
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui.DataTable/src/Gui/Component/DataTable/DataTable.zan;--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_datatable_topn.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_datatable_topn${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  add_test(NAME conformance_gui_datatable_multisort
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/datatable_multisort_test.zan
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui.DataTable/src/Gui/Component/DataTable/DataTable.zan;--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_datatable_multisort.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_datatable_multisort${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  add_test(NAME conformance_gui_datatable_sparse_page
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/datatable_sparse_page_test.zan
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui.DataTable/src/Gui/Component/DataTable/DataTable.zan;--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_datatable_sparse_page.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_datatable_sparse_page${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  add_test(NAME conformance_gui_datatable_query_source
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/datatable_query_source_test.zan
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui.DataTable/src/Gui/Component/DataTable/DataTable.zan;--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_datatable_query_source.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_datatable_query_source${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  add_test(NAME conformance_gui_datatable_local_source
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/datatable_local_source_test.zan
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui.DataTable/src/Gui/Component/DataTable/DataTable.zan;--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_datatable_local_source.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_datatable_local_source${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  add_test(NAME conformance_gui_datatable_query_plan_contract
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/datatable_query_plan_contract_test.zan
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui.DataTable/src/Gui/Component/DataTable/DataTable.zan;--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_datatable_query_plan_contract.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_datatable_query_plan_contract${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  add_test(NAME conformance_gui_datatable_transaction
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/datatable_transaction_test.zan
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui.DataTable/src/Gui/Component/DataTable/DataTable.zan;--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_datatable_transaction.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_datatable_transaction${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  add_test(NAME conformance_gui_datatable_query_transaction
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/datatable_query_transaction_test.zan
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui.DataTable/src/Gui/Component/DataTable/DataTable.zan;--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_datatable_query_transaction.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_datatable_query_transaction${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  add_test(NAME conformance_gui_datatable_selection_model
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/datatable_selection_model_test.zan
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui.DataTable/src/Gui/Component/DataTable/DataTable.zan;--auto-stdlib;-g;--strict-runtime;--check-leaks;--arc-guard${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_datatable_selection_model.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_datatable_selection_model${_exe_ext}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(conformance_gui_datatable_selection_model PROPERTIES
    WORKING_DIRECTORY ${CMAKE_SOURCE_DIR} ENVIRONMENT "ZAN_RT_HARD=1")

  add_test(NAME conformance_gui_datatable_selection_summary_shared
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/datatable_selection_summary_shared_test.zan
      -DSTDLIB_STAMP=${_stdlib_stamp}
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui.DataTable/src/Gui/Component/DataTable/DataTable.zan;--auto-stdlib;--package-project;${CMAKE_SOURCE_DIR};--subsystem;console;-g;--check-leaks;--arc-guard;--strict-runtime${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/gui/datatable_selection_summary_shared_test.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_datatable_selection_summary_shared${_exe_ext}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(conformance_gui_datatable_selection_summary_shared PROPERTIES
    TIMEOUT 360 WORKING_DIRECTORY ${CMAKE_SOURCE_DIR} ENVIRONMENT "ZAN_RT_HARD=1")

  add_test(NAME conformance_gui_datatable_realtime
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/datatable_realtime_test.zan
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui.DataTable/src/Gui/Component/DataTable/DataTable.zan;--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_datatable_realtime.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_datatable_realtime${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  add_test(NAME conformance_gui_datatable_tree
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/datatable_tree_test.zan
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui.DataTable/src/Gui/Component/DataTable/DataTable.zan;--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_datatable_tree.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_datatable_tree${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  add_test(NAME conformance_gui_datatable_filtertree
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/datatable_filtertree_test.zan
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui.DataTable/src/Gui/Component/DataTable/DataTable.zan;--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_datatable_filtertree.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_datatable_filtertree${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  add_test(NAME conformance_gui_datatable_formula
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/datatable_formula_test.zan
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui.DataTable/src/Gui/Component/DataTable/DataTable.zan;--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_datatable_formula.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_datatable_formula${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  add_test(NAME conformance_gui_datatable_colchooser
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/datatable_colchooser_test.zan
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui.DataTable/src/Gui/Component/DataTable/DataTable.zan;--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_datatable_colchooser.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_datatable_colchooser${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  add_test(NAME conformance_gui_datatable_masterdetail
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/datatable_masterdetail_test.zan
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui.DataTable/src/Gui/Component/DataTable/DataTable.zan;--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_datatable_masterdetail.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_datatable_masterdetail${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  add_test(NAME conformance_gui_datatable_filterbar
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/datatable_filterbar_test.zan
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui.DataTable/src/Gui/Component/DataTable/DataTable.zan;--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_datatable_filterbar.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_datatable_filterbar${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  # i18n: UI strings resolve through Lang (System.Globalization) keyed on the
  # English source; the pack covers a subset so the miss path stays exercised.
  add_test(NAME conformance_gui_datatable_i18n
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/datatable_i18n_test.zan
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui.DataTable/src/Gui/Component/DataTable/DataTable.zan;--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_datatable_i18n.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_datatable_i18n${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  add_test(NAME conformance_gui_datatable_multirange
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/datatable_multirange_test.zan
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui.DataTable/src/Gui/Component/DataTable/DataTable.zan;--auto-stdlib;-g;--strict-runtime;--check-leaks;--arc-guard${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_datatable_multirange.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_datatable_multirange${_exe_ext}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(conformance_gui_datatable_multirange PROPERTIES
    WORKING_DIRECTORY ${CMAKE_SOURCE_DIR} ENVIRONMENT "ZAN_RT_HARD=1")

  # Right-click opening the row menu must never narrow an existing
  # selection (checkbox multi, ctrl-click multi, drag range, GetRowKey
  # identity): injected-event scenarios through a real App window.
  add_test(NAME conformance_gui_datatable_ctxmenu_selection
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/datatable_ctxmenu_selection_test.zan
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui.DataTable/src/Gui/Component/DataTable/DataTable.zan;--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_datatable_ctxmenu_selection.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_datatable_ctxmenu_selection${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  # Opening a row/header menu suppresses pending and active table tips.
  add_test(NAME conformance_gui_datatable_tip_suppress
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/datatable_tip_suppress_test.zan
      -DSTDLIB_STAMP=${_stdlib_stamp}
      "-DZANC_ARGS=--auto-stdlib;--package-project;${CMAKE_SOURCE_DIR};--subsystem;console${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/gui/datatable_tip_suppress_test.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_datatable_tip_suppress${_exe_ext}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(conformance_gui_datatable_tip_suppress PROPERTIES
    TIMEOUT 360 WORKING_DIRECTORY ${CMAKE_SOURCE_DIR})

  # Column filter popup must not let mouse input fall through to the
  # grid: the popup is a modal overlay (ModalEvt), so clicks inside or
  # outside it leave the selection untouched, while the popup's own
  # controls and the header filter button keep working.
  add_test(NAME conformance_gui_datatable_filter_penetration
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/datatable_filter_penetration_test.zan
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui.DataTable/src/Gui/Component/DataTable/DataTable.zan;--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_datatable_filter_penetration.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_datatable_filter_penetration${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  # Row context menu (RichMenu overlay) must not let the closing click
  # fall through to the grid: pressing outside the open menu closes it
  # only (the release is suppressed by pressOnBlocker), clicking a menu
  # item dispatches the action without re-selecting the row beneath,
  # and plain row/checkbox clicks work again once the menu is closed.
  add_test(NAME conformance_gui_datatable_ctxmenu_penetration
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/datatable_ctxmenu_penetration_test.zan
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui.DataTable/src/Gui/Component/DataTable/DataTable.zan;--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_datatable_ctxmenu_penetration.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_datatable_ctxmenu_penetration${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  # Hit-region semantic labels (a11y projection): DataTable registers
  # select-all/select-row boxes and header titles with readable names via
  # RegisterRectL; a real frame must expose them to dump hitregions.
  add_test(NAME conformance_gui_datatable_a11y
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/datatable_a11y_test.zan
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui.DataTable/src/Gui/Component/DataTable/DataTable.zan;--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_datatable_a11y.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_datatable_a11y${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  # Chart column (cellType 8): sparkKind bar/line/area forms, sparkColor /
  # sparkNegColor overrides, lenient real-number series parsing, and the
  # zero-baseline split geometry shared by bars and polylines; each form
  # must also survive a real frame with a negative series.
  add_test(NAME conformance_gui_datatable_spark
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/datatable_spark_test.zan
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui.DataTable/src/Gui/Component/DataTable/DataTable.zan;--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_datatable_spark.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_datatable_spark${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  # Export progress modal (ExportUi): the *AsyncUi wrappers surface a centered
  # modal card; the worker only writes static staging and the render loop
  # pulls it via SyncUi. Asserts card geometry, viewport clamping, the cancel
  # channel, the nothing-to-export state, and a real small-table export
  # reaching a file on disk.
  add_test(NAME conformance_gui_datatable_exportui
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/datatable_exportui_test.zan
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui.DataTable/src/Gui/Component/DataTable/DataTable.zan;--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_datatable_exportui.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_datatable_exportui${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  # Exercise declarative controls from an embedded HTML fixture.
  add_test(NAME conformance_gui_form_control
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/form_control_test.zan
      "-DZANC_ARGS=--embed;tests/gui/form_control.html;--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_form_control.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_form_control${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(conformance_gui_form_control PROPERTIES
    TIMEOUT 120 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}")

  # Parse embedded HTML and verify mixed text, slots, anchor metadata,
  # bindings, and event handlers wired to the host by name.
  add_test(NAME conformance_gui_genform_contract
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/genform_contract_test.zan
      "-DZANC_ARGS=--embed;tests/gui/genform_contract.html;--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_genform_contract.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_genform_contract${_exe_ext}
      -DSTDLIB_STAMP=${_stdlib_stamp}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(conformance_gui_genform_contract PROPERTIES
    TIMEOUT 120 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}")

  # Vue-style binding directives (z-model/z-show/z-hide/@event) survive the
  # runtime design-doc projection and wire to a host window by handler name:
  # input Change, panel RightClick/DoubleClick/RightDoubleClick, Tabs
  # TabChanged and DataGrid row/header clicks all dispatch (fixture baked
  # in with --embed).
  add_test(NAME conformance_gui_vue_binding_contract
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/vue_binding_contract_test.zan
      "-DZANC_ARGS=--embed;tests/gui/vue_binding_contract.html;--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_vue_binding_contract.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_vue_binding_contract${_exe_ext}
      -DSTDLIB_STAMP=${_stdlib_stamp}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(conformance_gui_vue_binding_contract PROPERTIES
    TIMEOUT 120 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}")

  add_test(NAME conformance_gui_strongfor
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/strongfor_test.zan
      "-DZANC_ARGS=--embed;tests/gui/strongfor_test.html;--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_strongfor.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_strongfor${_conformance_suffix}${_exe_ext}
      -DSTDLIB_STAMP=${_stdlib_stamp}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(conformance_gui_strongfor PROPERTIES
    TIMEOUT 120 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}")

  # S23 / S24（docs/ZAN_STANDARD.md §5）：Gui.Testing.UiTest 脱窗 UI 测试——不起窗口、
  # 不建 App，按类型名取 --embed 的标记建树绑定，操作/断言/语义树快照对账。
  add_test(NAME conformance_gui_uitest_login
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/uitest_login_test.zan
      "-DZANC_ARGS=--embed;tests/gui/uitest/LoginForm.html;--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_uitest_login.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_uitest_login${_exe_ext}
      -DSTDLIB_STAMP=${_stdlib_stamp}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(conformance_gui_uitest_login PROPERTIES
    TIMEOUT 120 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}")

  add_test(NAME conformance_gui_window_shape_mask
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/window_shape_mask_test.zan
      "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_window_shape_mask.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_window_shape_mask${_exe_ext}
      -DSTDLIB_STAMP=${_stdlib_stamp}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(conformance_gui_window_shape_mask PROPERTIES
    TIMEOUT 120 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}")

  foreach(_shape_case layered_bulk shape_background_cache static_glass_cache initial_shape_fill treeview_rowheight_style)
    add_test(NAME conformance_gui_${_shape_case}
      COMMAND ${CMAKE_COMMAND}
        -DZANC=${_conformance_compiler}
        -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/${_shape_case}_test.zan
        "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
        -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/gui/${_shape_case}_test.out
        -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_${_shape_case}${_exe_ext}
        -DSTDLIB_STAMP=${_stdlib_stamp}
        -DWORKDIR=${CMAKE_SOURCE_DIR}
        -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
    set_tests_properties(conformance_gui_${_shape_case} PROPERTIES
      TIMEOUT 180 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}")
  endforeach()

  add_test(NAME conformance_gui_window_shape_description
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/window_shape_description_test.zan
      "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_window_shape_description.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_window_shape_description${_exe_ext}
      -DSTDLIB_STAMP=${_stdlib_stamp}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(conformance_gui_window_shape_description PROPERTIES
    TIMEOUT 120 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}")

  if(WIN32)
    add_test(NAME conformance_gui_window_round_restore
      COMMAND ${CMAKE_COMMAND}
        -DZANC=${_conformance_compiler}
        -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/window_round_restore_test.zan
        "-DZANC_ARGS=--auto-stdlib;--package-project;${CMAKE_SOURCE_DIR};--subsystem;console;-g;--check-leaks;--arc-guard;--strict-runtime${_gui_driver_tail}"
        -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/gui/window_round_restore_test.out
        -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_window_round_restore${_exe_ext}
        -DSTDLIB_STAMP=${_stdlib_stamp}
        -DWORKDIR=${CMAKE_SOURCE_DIR}
        -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
    set_tests_properties(conformance_gui_window_round_restore PROPERTIES
      TIMEOUT 360 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}" ENVIRONMENT "ZAN_RT_HARD=1")
    add_test(NAME conformance_gui_win32_multiwindow_shape_isolation
      COMMAND ${CMAKE_COMMAND}
        -DZANC=${_conformance_compiler}
        -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/win32_multiwindow_shape_isolation_test.zan
        "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
        -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_win32_multiwindow_shape_isolation.out
        -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_win32_multiwindow_shape_isolation${_exe_ext}
        -DSTDLIB_STAMP=${_stdlib_stamp}
        -DWORKDIR=${CMAKE_SOURCE_DIR}
        -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
    set_tests_properties(conformance_gui_win32_multiwindow_shape_isolation PROPERTIES
      TIMEOUT 120 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}")
    add_test(NAME conformance_gui_uidriver_client_dev
      COMMAND ${CMAKE_COMMAND}
        -DZANC=${_conformance_compiler}
        -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/uidriver_client_dev_test.zan
        "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
        -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_uidriver_client_dev.out
        -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_uidriver_client_dev${_exe_ext}
        -DSTDLIB_STAMP=${_stdlib_stamp}
        -DWORKDIR=${CMAKE_SOURCE_DIR}
        -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
    set_tests_properties(conformance_gui_uidriver_client_dev PROPERTIES
      TIMEOUT 240 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}")
    add_test(NAME conformance_gui_uidriver_command_errors
      COMMAND ${CMAKE_COMMAND}
        -DZANC=${_conformance_compiler}
        -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/uidriver_command_errors_test.zan
        "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
        -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_uidriver_command_errors.out
        -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_uidriver_command_errors${_exe_ext}
        -DSTDLIB_STAMP=${_stdlib_stamp}
        -DWORKDIR=${CMAKE_SOURCE_DIR}
        -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
    set_tests_properties(conformance_gui_uidriver_command_errors PROPERTIES
      TIMEOUT 240 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}")
    add_test(NAME uidriver_results
      COMMAND ${CMAKE_COMMAND}
        -DBINARY_DIR=${CMAKE_BINARY_DIR}/test-out/uidriver-results
        -P ${CMAKE_SOURCE_DIR}/tests/cmake/UiDriverResultsTest.cmake)
    set_tests_properties(uidriver_results PROPERTIES TIMEOUT 30)
    add_test(NAME conformance_gui_native_window_size
      COMMAND ${CMAKE_COMMAND}
        -DZANC=${_conformance_compiler}
        -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/native_window_size_test.zan
        "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
        -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_native_window_size.out
        -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_native_window_size${_exe_ext}
        -DSTDLIB_STAMP=${_stdlib_stamp}
        -DWORKDIR=${CMAKE_SOURCE_DIR}
        -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
    set_tests_properties(conformance_gui_native_window_size PROPERTIES
      TIMEOUT 120 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}")
    add_test(NAME conformance_gui_native_window_lifecycle
      COMMAND ${CMAKE_COMMAND}
        -DZANC=${_conformance_compiler}
        -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/native_window_lifecycle_test.zan
        "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
        -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_native_window_lifecycle.out
        -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_native_window_lifecycle${_exe_ext}
        -DSTDLIB_STAMP=${_stdlib_stamp}
        -DWORKDIR=${CMAKE_SOURCE_DIR}
        -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
    set_tests_properties(conformance_gui_native_window_lifecycle PROPERTIES
      TIMEOUT 180 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}"
      ENVIRONMENT "ZAN_NATIVE_LIFECYCLE_CASE=all;ZAN_TILE_DIFF=1")
  endif()

  # A form-level size is the default for every generated control, including
  # nested children; an explicit per-control size class still wins.
  add_test(NAME conformance_gui_design_form_size
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/design_form_size_test.zan
      "-DZANC_ARGS=--embed;tests/gui/design_form_size_large.html;--embed;tests/gui/design_form_size_default.html;--embed;tests/gui/design_form_size_small.html;--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_design_form_size.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_design_form_size${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(conformance_gui_design_form_size PROPERTIES
    TIMEOUT 120 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}")

  # The alert-banner family: the palette's serialized kind "Alert"
  # (FormField ftype 28) and the real control kind "AlertBox" must both
  # project to Gui.Widget.AlertBox — legacy designs carry "Alert", and
  # before AlertBox existed that field generated a nonexistent class.
  # The host also drives the type prop channel (word ↔ enum index).
  # The fixture is parsed at runtime with Html.Parse.
  add_test(NAME conformance_gui_design_alert
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/design_alert_test.zan
      "-DZANC_ARGS=--embed;tests/gui/design_alert.html;--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_design_alert.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_design_alert${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(conformance_gui_design_alert PROPERTIES
    TIMEOUT 120 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}")

  # A design label's control name must stay the element id even when the
  # label carries caption text (text used to swallow the name, breaking
  # Find/probes). Runtime projection, fixture baked in with --embed.
  add_test(NAME conformance_gui_design_label_name
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/design_label_name_test.zan
      "-DZANC_ARGS=--embed;tests/gui/design_label_name.html;--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_design_label_name.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_design_label_name${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(conformance_gui_design_label_name PROPERTIES
    TIMEOUT 120 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}")

  # Dynamic document primitives (P8): a design doc with <template
  # data-for> / data-if lands data-for on the template Element and
  # data-if on bindIf through the runtime projection; the host attaches
  # a JsonValue model and the headless sync channel expands rows,
  # toggles visibility and writes edits back through item scopes.
  add_test(NAME conformance_gui_form_dynamic
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/form_dynamic_test.zan
      "-DZANC_ARGS=--embed;tests/gui/form_dynamic.html;--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_form_dynamic.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_form_dynamic${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(conformance_gui_form_dynamic PROPERTIES
    TIMEOUT 120 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}")

  # Runtime HTML document load (--embed fixture + LoadHtmlWith): data-if
  # lands on bindIf and data-for lands in the Element attribute table, so
  # model sync / handler wiring behave identically to Html.Parse.
  add_test(NAME conformance_gui_html_runtime
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/html_runtime_test.zan
      "-DZANC_ARGS=--embed;tests/gui/html_runtime.html;--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_html_runtime.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_html_runtime${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(conformance_gui_html_runtime PROPERTIES
    TIMEOUT 120 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}")

  # DocApp 框架化引导（B-ID147）：类 ↔ 文档同目录同名自动发现 + 按名
  # 构造 code-behind + AutoWire 接线 + POCO 双向绑定泵 + data-for 展开
  # + OnLoad 钩子，全部框架层（测试体无任何 Install/Register 胶水）。
  add_test(NAME conformance_gui_docapp
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/docapp_test.zan
      "-DZANC_ARGS=--embed;tests/gui/docapp_test.html;--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_docapp.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_docapp${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(conformance_gui_docapp PROPERTIES
    TIMEOUT 120 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}")

  # <include> 组合（B-ID149②）：装载期片段展开 + 片段内事件/绑定照常
  # 对宿主窗口按名接线。
  add_test(NAME conformance_gui_include
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/include_test.zan
      "-DZANC_ARGS=--embed;tests/gui/include_test.html;--embed;tests/gui/include_frag.html;--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_include.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_include${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(conformance_gui_include PROPERTIES
    TIMEOUT 120 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}")

  # <label> 的 UA 归类契约（A546）：普通 HTML 的 <label> 经 Html.Build
  # 建成 Label 控件（文本自测自绘），块流容器里照常排版；而 UA 表不给
  # label 声明 display——加了 display:block 反而把块流容器里的 Label
  # 控件压成 0 高（控件内绘文本被空块测量），此塌陷被钉成契约，谁让
  # 规则不再塌陷谁就连同 UA 表一起重新评估。
  add_test(NAME conformance_gui_ua_label
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/ua_label_test.zan
      "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_ua_label.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_ua_label${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  # Runtime-HTML channel with Chinese text and non-Zan bytes (@@) in the
  # Runtime HTML load with CJK + junk-ASCII literals: the fixture is baked in
  # with --embed and loaded via LoadHtmlWith, so raw text reaches only the
  # HTML parser — the tree and event args stay byte-exact (labels,
  # placeholder, data-arg).
  add_test(NAME conformance_gui_html_runtime_cjk
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/html_runtime_cjk_test.zan
      "-DZANC_ARGS=--embed;tests/gui/html_runtime_cjk.html;--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_html_runtime_cjk.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_html_runtime_cjk${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(conformance_gui_html_runtime_cjk PROPERTIES
    TIMEOUT 120 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}")

  # GenHtml 编译期样式 scoping（Vue <style scoped> 同语义）：两份文档
  # 同名类合装一张 appCss 后各自身份——同名 .card 宽度互不覆盖，
  # A 的 body:flex 不泄漏进 B 的块流 body；scope 类落在元素与
  # 改写后的 Css 两头。
  add_test(NAME conformance_gui_html_scope
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/html_scope_test.zan
      "-DZANC_ARGS=--embed;tests/gui/html_scope.html;--embed;tests/gui/html_scope_b.html;--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_html_scope.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_html_scope${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(conformance_gui_html_scope PROPERTIES
    TIMEOUT 120 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}")

  # <a> 链接导航语义（P5）：运行时 LoadHtmlWith 装载扫描与无宿主建树
  # （Html.Parse + AutoLinkTree 补线）两条建树路都给 <a href> 接上缺省
  # 导航（http/https 进内嵌 WebView，target="_blank" 弹系统浏览器），
  # # 锚/javascript: 不路由，宿主 data-on-click 接管不叠加，UA 给 a
  # accent 色 + pointer 光标。夹具经 --embed 烤进 exe。
  add_test(NAME conformance_gui_html_link
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/html_link_test.zan
      "-DZANC_ARGS=--embed;tests/gui/html_link.html;--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_html_link.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_html_link${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(conformance_gui_html_link PROPERTIES
    TIMEOUT 120 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}")

  # Declarative typed grid: a DataGrid field with "of" + "columns" projects
  # typed accessor lambdas onto the generic column API, binds the caller's
  # List<T> directly (no DataRow), and "props"/"rowFactory" reach the state.
  add_test(NAME conformance_gui_form_grid
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/form_grid_test.zan
      "-DZANC_ARGS=--embed;tests/gui/form_grid.html;--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_form_grid.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_form_grid${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(conformance_gui_form_grid PROPERTIES
    TIMEOUT 120 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}")

  # Navigation layer: route table + Tabs-as-outlet (lazy build, keepAlive,
  # ephemeral destroy-on-leave) + window back-stack bookkeeping, headless.
  add_test(NAME conformance_gui_nav
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/nav_test.zan
      "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_nav.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_nav${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)


  # HttpTableSource: loopback HTTP server with a hit counter against the
  # cache-first block source. Pins the wire protocol, disk-cache serving
  # (second instance = zero extra hits) and the offline failure path.
  add_test(NAME conformance_gui_httpsource
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/httpsource_test.zan
      "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_httpsource.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_httpsource${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(conformance_gui_httpsource PROPERTIES TIMEOUT 120)

  # Event sender parallel channel (S = Sender): dual-channel raising order,
  # sender identity, Any()/gate counting, and old-channel compatibility.
  add_test(NAME conformance_gui_sender_channel
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/sender_channel_test.zan
      "-DZANC_ARGS=--auto-stdlib;-g;--strict-runtime;--check-leaks;--arc-guard${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_sender_channel.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_sender_channel${_exe_ext}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(conformance_gui_sender_channel PROPERTIES TIMEOUT 120 ENVIRONMENT "ZAN_RT_HARD=1" WORKING_DIRECTORY ${CMAKE_SOURCE_DIR})




  # The runtime HTML scene adapter: loads tests/gui/scene_adapter.html via
  # SceneDoc.Parse, exposes IGameScene Enter/Exit hooks through the code-behind
  # OnScene* callbacks, Doc() for handler registration, and PendingScene() for
  # OpenScene transitions headlessly through a SceneStack.

  add_test(NAME conformance_gui_props
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/prop_test.zan
      "-DZANC_ARGS=--auto-stdlib;-g;--strict-runtime;--check-leaks;--arc-guard${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_props.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_props${_exe_ext}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(conformance_gui_props PROPERTIES
    WORKING_DIRECTORY ${CMAKE_SOURCE_DIR} ENVIRONMENT "ZAN_RT_HARD=1")

  # FormGroup/FormRule: caption+control+error-line rows, rule evaluation
  # (required/length/email/range/checked/equals-field) and the dependent-form
  # semantics -- hidden/disabled rows skip validation.

  # Calendar: the pure-logic surface without a window -- strict YYYY-MM-DD
  # parsing, the 7x6 grid's cell->date mapping (leading/trailing
  # adjacent-month cells), the prop protocol (text/mode), the
  # is-date-disabled filter, mark normalization to midnight, and how
  # change / panel-change fire on picks within and across months.
  add_test(NAME conformance_gui_calendar
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/calendar_test.zan
      "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_calendar.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_calendar${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  # The tree invariant every container shares: one place per control, so a
  # re-parent moves it, and a control never becomes its own descendant (a cycle
  # makes every recursive walk overflow the stack).
  add_test(NAME conformance_gui_tree
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/tree_test.zan
      "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_tree.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_tree${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  # CSS flex wrapping and the equal-column Grid are pure geometry: the case
  # feeds computed style boxes straight in and diffs the resolved rectangles,
  # so line breaking, align-content, flex-shrink/basis, align-self,
  # aspect-ratio and the grid's non-accumulating column edges are all pinned
  # without a window.
  add_test(NAME conformance_gui_flex
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/flex_test.zan
      "-DZANC_ARGS=--auto-stdlib;-g;--strict-runtime;--check-leaks;--arc-guard${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_flex.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_flex${_exe_ext}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(conformance_gui_flex PROPERTIES
    WORKING_DIRECTORY ${CMAKE_SOURCE_DIR} ENVIRONMENT "ZAN_RT_HARD=1")

  # Flex 收缩的 min-content 下限（A545）：溢出行的比例收缩不把内容
  # 测得的叶子压扁，缺口转摊给可重排的子项；作者声明尺寸（Prefer）
  # 与 `flex-shrink: 0` 的老行为不变。纯几何，无窗口对拍矩形。
  add_test(NAME conformance_gui_flex_shrink_floor
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/flex_shrink_floor_test.zan
      "-DZANC_ARGS=--auto-stdlib;-g;--strict-runtime;--check-leaks;--arc-guard${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_flex_shrink_floor.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_flex_shrink_floor${_exe_ext}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(conformance_gui_flex_shrink_floor PROPERTIES
    WORKING_DIRECTORY ${CMAKE_SOURCE_DIR} ENVIRONMENT "ZAN_RT_HARD=1")

  # Panel.Column/Row 工厂件是 flex 容器（A542②）：Add() 的子项沿主轴
  # 流动（不再全部叠在容器原点），With()/Add() 同形，gap/grow 与
  # "容器按子控件测量自身"的契约保持；设计器面板（无工厂旗标）维持
  # 停靠流，手摆 mx/my 不受影响。全部关系式断言，钉死无窗口跑。
  add_test(NAME conformance_gui_panel_flex
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/panel_flex_test.zan
      "-DZANC_ARGS=--auto-stdlib;-g;--strict-runtime;--check-leaks;--arc-guard${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_panel_flex.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_panel_flex${_exe_ext}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(conformance_gui_panel_flex PROPERTIES
    WORKING_DIRECTORY ${CMAKE_SOURCE_DIR} ENVIRONMENT "ZAN_RT_HARD=1")

  add_test(NAME conformance_gui_app_chrome_tree_layout
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/app_chrome_tree_layout_test.zan
      "-DZANC_ARGS=--auto-stdlib;--subsystem;console;-g;-O0;--strict-runtime;--check-leaks;--arc-guard${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/gui/app_chrome_tree_layout_test.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_app_chrome_tree_layout${_exe_ext}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(conformance_gui_app_chrome_tree_layout PROPERTIES
    WORKING_DIRECTORY ${CMAKE_SOURCE_DIR} ENVIRONMENT "ZAN_RT_HARD=1")

  add_test(NAME conformance_gui_window_chrome_mode
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/window_chrome_mode_test.zan
      "-DZANC_ARGS=--auto-stdlib;--subsystem;console;-g;-O0;--strict-runtime;--check-leaks;--arc-guard${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/gui/window_chrome_mode_test.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_window_chrome_mode${_exe_ext}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(conformance_gui_window_chrome_mode PROPERTIES
    WORKING_DIRECTORY ${CMAKE_SOURCE_DIR} ENVIRONMENT "ZAN_RT_HARD=1")

  # The Carousel's slide placement is pure geometry: horizontal slides along
  # x, vertical along y (Direction("vertical")); the chrome overlay must stay
  # the LAST child -- lazily mounted on first Arrange and re-appended when a
  # slide view is added later -- so RenderTree paints it above image slides.
  # Pinned headlessly, no window needed.

  # Rate reserves 2x its star count of hit-test ids: allowHalf paints a
  # left/right rect pair per star (baseId+i and baseId+maxStars+i), and
  # allowHalf is set after construction, so the reservation can't depend on
  # the flag. A plain Block(stars) lets the right-half ids run into the next
  # control's id space -- two Rates then hijack each other's hover/click
  # (hover row A previews on row B; a click on row B rewrites row A's value).
  # Pinned headlessly, no window needed.

  # The Slider's value math is pure computation: step / step="mark"
  # quantization and keyboard steps, the orientation x reverse geometry
  # mapping (ValAt/PxAt are inverses), range-thumb read/write with two-way
  # bindings, the tooltip format template, and the designer marks
  # round-trip string. Pinned headlessly, no window needed.
  add_test(NAME conformance_gui_slider
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/slider_test.zan
      "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_slider.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_slider${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  # 穿梭框的无窗口回归：Bind 实时视图与勾选集合、MoveRight/MoveLeft 的
  # 行序搬移（倒序删不漂移、目标侧追加、移过去默认不勾）、过滤只搬命中
  # 行（Order 缓存按 计数+关键词 失效，SetQuery 驱动）、外部改列表 +
  # Refresh 后缓存重建、ClearChecked 全量/过滤两态、oneWay，及组件模型
  # （Kind/StyleType/Props 经 Binding 活写入往返/Events/ControlFactory）。

  # ColorPicker 的无窗口回归：32 位负打包色的通道提取/构造/比较（
  # 0xAARRGGBB 回绕成负 int），HSV/HSL 纯色与灰阶边界，HEX/函数串
  # 解析（parseOk 成功标志——高 alpha 打包色回绕成负数后 -1 不能再
  # 当失败哨兵），modes 缩小后的取值格式跟随，designer Extra 往返，
  # 以及弹层帧推演：blocker 登记、透明度条 id 在色相条与输入行之间
  # 命中可见（rowY 双扣曾让输入行压住透明度条）、弹层外点击关闭、
  # 触发条重开、Change 事件与双向绑定。

  add_test(NAME conformance_gui_input_offscreen_sequence
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/input_offscreen_sequence_test.zan
      "-DZANC_ARGS=--auto-stdlib;--subsystem;console${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_input_offscreen_sequence.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_input_offscreen_sequence${_exe_ext}
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(conformance_gui_input_offscreen_sequence PROPERTIES TIMEOUT 240)

  foreach(_routing_case window_input_routing overlay_host_routing html_props_equivalence
      control_host_lifecycle app_post_lifecycle text_routed_input form_lifecycle
      treeview_filter_input
      drag_routed_input scroll_routed_input scrollcolumn_input_lifecycle input_root_composition
      control_factory_equivalence control_catalog model_binding_equivalence scroll_widgets_input_lifecycle form_local_animation
      control_children_lifecycle contextmenu_routed_lifecycle popup_factory_mount
      overlay_anchor_retirement retained_longpress_input retained_focus_lifecycle hover_callback_lifetime
      treeview_retained_input_lifecycle listview_retained_input_lifecycle virtuallist_string_input
      graphview_scroll_input_lifecycle carousel_retained_input colorpicker_input_lifecycle transfer_scroll_input_lifecycle
      selectbox_routed_input component_app_encapsulation
      preparation_default_hosts preparation_v2_fences preparation_v3_claim_tails_snapshot
      preparation_v4_mutable_tails preparation_root_install_input preparation_nested_input
      events_lazy_allocation property_protocol_equivalence html_event_equivalence gui_clean_api hmi_retained_input model_host_app_scope
      style_relation_invalidation layout_plan_order
 model_host_template_reentry view_scope
      tabs_layout_input toolstrip_layout_input menu_layout_input avatar_measurement
      datatable_nested_visual_tree filepicker_preparation input_paint_purity
      chart_retained_input textarea_preparation_input styledtext_preparation_input
      flow_allocation_regression
      scrollcolumn_cull_measure
      control_input_host_reentry browser_hosted_lifecycle
      app_loop_participant browser_native_lifecycle overlay_escape_input
      routed_click_doubleclick scroll_geometry_input caption_feedback_and_events
      gui_overlay_layout_encapsulation visual_transitions overlay_motion blur_tolerance form_every_phase shadow_gaussian
      interaction_feedback_input)
    add_test(NAME conformance_gui_${_routing_case}
      COMMAND ${CMAKE_COMMAND}
        -DZANC=${_conformance_compiler}
        -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/${_routing_case}_test.zan
        -DSTDLIB_STAMP=${_stdlib_stamp}
        "-DZANC_ARGS=--auto-stdlib;--package-project;${CMAKE_SOURCE_DIR};--subsystem;console;-g;--check-leaks;--arc-guard;--strict-runtime${_gui_driver_tail}"
        -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/gui/${_routing_case}_test.out
        -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_${_routing_case}${_exe_ext}
        -DWORKDIR=${CMAKE_SOURCE_DIR}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
    set_tests_properties(conformance_gui_${_routing_case} PROPERTIES
      TIMEOUT 360 WORKING_DIRECTORY ${CMAKE_SOURCE_DIR} ENVIRONMENT "ZAN_RT_HARD=1")
  endforeach()

  # 纯 Zan Linux/X11 平台层的解码/映射纯函数（滚轮 6/7、LeaveNotify、XIM 字符、Xft.dpi、XDND uri-list）；任意宿主可跑。
  add_test(NAME case_gui_x11_input_decode
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/x11_input_decode_test.zan
      -DSTDLIB_STAMP=${_stdlib_stamp}
      "-DZANC_ARGS=--auto-stdlib;--package-project;${CMAKE_SOURCE_DIR};--subsystem;console"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/gui/x11_input_decode_test.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/case_gui_x11_input_decode${_exe_ext}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(case_gui_x11_input_decode PROPERTIES TIMEOUT 180 WORKING_DIRECTORY ${CMAKE_SOURCE_DIR})

  # 纯 Zan X11 剪贴板选区纯逻辑（目标协商、STRING/UTF8_STRING 编解码、INCR 分块）；任意宿主可跑。
  add_test(NAME case_gui_x11_selection
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/x11_selection_test.zan
      -DSTDLIB_STAMP=${_stdlib_stamp}
      "-DZANC_ARGS=--auto-stdlib;--package-project;${CMAKE_SOURCE_DIR};--subsystem;console"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/gui/x11_selection_test.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/case_gui_x11_selection${_exe_ext}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(case_gui_x11_selection PROPERTIES TIMEOUT 180 WORKING_DIRECTORY ${CMAKE_SOURCE_DIR})

  # X11 帧时钟（_NET_WM_FRAME_DRAWN 同步计数器 / 预测 vblank）与 XRandR 分数刷新率、CRTC 选择；纯逻辑，任意宿主可跑。
  add_test(NAME case_gui_x11_frame_clock
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/x11_frame_clock_test.zan
      -DSTDLIB_STAMP=${_stdlib_stamp}
      "-DZANC_ARGS=--auto-stdlib;--package-project;${CMAKE_SOURCE_DIR};--subsystem;console"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/gui/x11_frame_clock_test.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/case_gui_x11_frame_clock${_exe_ext}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(case_gui_x11_frame_clock PROPERTIES TIMEOUT 180 WORKING_DIRECTORY ${CMAKE_SOURCE_DIR})

  # 原生文件对话框（Gui.Dialogs）的纯文本部分：筛选器 / zenity·kdialog 参数 / file:// URI / 门户请求路径与 glob；任意宿主可跑。
  add_test(NAME case_gui_file_dialog_text
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/file_dialog_text_test.zan
      -DSTDLIB_STAMP=${_stdlib_stamp}
      "-DZANC_ARGS=--auto-stdlib;--package-project;${CMAKE_SOURCE_DIR};--subsystem;console"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/gui/file_dialog_text_test.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/case_gui_file_dialog_text${_exe_ext}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(case_gui_file_dialog_text PROPERTIES TIMEOUT 180 WORKING_DIRECTORY ${CMAKE_SOURCE_DIR})

  # Wayland 后端纯逻辑（签名实参 / toplevel 状态 / configure 尺寸 / 缩放 / 滚轮 / 按钮 / 修饰键 / 按键重复 / evdev 键位 / 后端选择）；任意宿主可跑。
  add_test(NAME case_gui_wayland_logic
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/wayland_logic_test.zan
      -DSTDLIB_STAMP=${_stdlib_stamp}
      "-DZANC_ARGS=--auto-stdlib;--package-project;${CMAKE_SOURCE_DIR};--subsystem;console"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/gui/wayland_logic_test.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/case_gui_wayland_logic${_exe_ext}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(case_gui_wayland_logic PROPERTIES TIMEOUT 180 WORKING_DIRECTORY ${CMAKE_SOURCE_DIR})

  # Windows DwmFlush vsync 健康状态机（故障退避重试，不再永久关 vsync）；纯逻辑，任意宿主可跑。
  add_test(NAME case_gui_win32_vsync_health
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/win32_vsync_health_test.zan
      -DSTDLIB_STAMP=${_stdlib_stamp}
      "-DZANC_ARGS=--auto-stdlib;--package-project;${CMAKE_SOURCE_DIR};--subsystem;console"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/gui/win32_vsync_health_test.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/case_gui_win32_vsync_health${_exe_ext}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(case_gui_win32_vsync_health PROPERTIES TIMEOUT 180 WORKING_DIRECTORY ${CMAKE_SOURCE_DIR})

  # iOS 后台 GPU 闸门状态机（失活/后台时宿主 GL 段与主线程握手）；纯逻辑，任意宿主可跑。
  add_test(NAME case_gui_ios_gpu_gate
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/ios_gpu_gate_test.zan
      -DSTDLIB_STAMP=${_stdlib_stamp}
      "-DZANC_ARGS=--auto-stdlib;--package-project;${CMAKE_SOURCE_DIR};--subsystem;console"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/gui/ios_gpu_gate_test.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/case_gui_ios_gpu_gate${_exe_ext}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(case_gui_ios_gpu_gate PROPERTIES TIMEOUT 180 WORKING_DIRECTORY ${CMAKE_SOURCE_DIR})


  # macOS 原生剪贴板（NSPasteboard 经 ObjC 运行时）文本往返；会读写真实系统剪贴板（用例自行保存/恢复），仅 macOS 主机。
  if(APPLE)
    add_test(NAME case_gui_mac_clipboard_roundtrip
      COMMAND ${CMAKE_COMMAND}
        -DZANC=${_conformance_compiler}
        -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/mac_clipboard_roundtrip_test.zan
        -DSTDLIB_STAMP=${_stdlib_stamp}
        "-DZANC_ARGS=--auto-stdlib;--package-project;${CMAKE_SOURCE_DIR};--subsystem;console"
        -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/gui/mac_clipboard_roundtrip_test.out
        -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/case_gui_mac_clipboard_roundtrip${_exe_ext}
        -DWORKDIR=${CMAKE_SOURCE_DIR}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
    set_tests_properties(case_gui_mac_clipboard_roundtrip PROPERTIES TIMEOUT 180 WORKING_DIRECTORY ${CMAKE_SOURCE_DIR}
      RUN_SERIAL TRUE)
  endif()

  # Zan.Gui 常用控件（3f7ec50fd 拆包时误删后恢复）：控件单测，基准在 tests/conformance/gui_<name>.out。
  foreach(_widget_case carousel childwindow_budget colorpicker countdown dynamictags formgroup
      numberanimation rate steps timeline transfer watermark)
    add_test(NAME conformance_gui_${_widget_case}
      COMMAND ${CMAKE_COMMAND}
        -DZANC=${_conformance_compiler}
        -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/${_widget_case}_test.zan
        -DSTDLIB_STAMP=${_stdlib_stamp}
        "-DZANC_ARGS=--auto-stdlib;--package-project;${CMAKE_SOURCE_DIR};--subsystem;console;-g;--check-leaks;--arc-guard;--strict-runtime${_gui_driver_tail}"
        -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_${_widget_case}.out
        -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_${_widget_case}${_exe_ext}
        -DWORKDIR=${CMAKE_SOURCE_DIR}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
    set_tests_properties(conformance_gui_${_widget_case} PROPERTIES
      TIMEOUT 360 WORKING_DIRECTORY ${CMAKE_SOURCE_DIR} ENVIRONMENT "ZAN_RT_HARD=1")
  endforeach()

  # The control catalog under the pure-Zan compiler (docs/GUI_CONTROL_CATALOG.md):
  # ControlCatalogSynth generates __ZanControlCatalog and ModuleLoader honours the
  # zan.pkg `catalog` pull-in; same programs and goldens as the Stage0 GUI cases.
  # (No --check-leaks yet: zanc2-built GUI programs still report leaks generally.)
  foreach(_catalog_case control_catalog html_props_equivalence)
    add_test(NAME case_zanc2_gui_${_catalog_case}
      COMMAND ${CMAKE_COMMAND}
        -DZANC2=${CMAKE_BINARY_DIR}/zanc2${_exe_ext}
        -DZANC2_RT=${CMAKE_BINARY_DIR}/zanc2_zanrt_core${CMAKE_C_OUTPUT_EXTENSION}
        -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/${_catalog_case}_test.zan
        -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/gui/${_catalog_case}_test.out
        -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/zanc2_gui_${_catalog_case}${_exe_ext}
        "-DEXTRA_FLAGS=--package-project;${CMAKE_SOURCE_DIR};--subsystem;console${_gui_driver_tail}"
      -P ${CMAKE_SOURCE_DIR}/tests/run_zanc2_case.cmake)
    set_tests_properties(case_zanc2_gui_${_catalog_case} PROPERTIES
      TIMEOUT 600 LABELS "full;standard")
  endforeach()

  add_test(NAME conformance_gui_visible_row_host_reuse
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/visible_row_host_reuse_test.zan
      -DSTDLIB_STAMP=${_stdlib_stamp}
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui/src/Gui/Widgets/VisibleRowHost.zan;--auto-stdlib;--package-project;${CMAKE_SOURCE_DIR};--subsystem;console;-g;--check-leaks;--arc-guard;--strict-runtime${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/gui/visible_row_host_reuse_test.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_visible_row_host_reuse${_exe_ext}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(conformance_gui_visible_row_host_reuse PROPERTIES
    TIMEOUT 360 WORKING_DIRECTORY ${CMAKE_SOURCE_DIR} ENVIRONMENT "ZAN_RT_HARD=1")

  add_test(NAME conformance_gui_adapter_lifecycle_base
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/adapter_lifecycle_base_test.zan
      -DSTDLIB_STAMP=${_stdlib_stamp}
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/tests/gui/models/AdapterLifecycleProbe.zan;${CMAKE_SOURCE_DIR}/tests/gui/models/AdapterLifecycleHooks.zan;${CMAKE_SOURCE_DIR}/tests/gui/models/App.AdapterLifecycleTest.zan;--auto-stdlib;--subsystem;console;-g;--check-leaks;--arc-guard;--strict-runtime${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/gui/adapter_lifecycle_base_test.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/case_adapter_lifecycle_base_test${_exe_ext}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(conformance_gui_adapter_lifecycle_base PROPERTIES
    TIMEOUT 360 WORKING_DIRECTORY ${CMAKE_SOURCE_DIR} ENVIRONMENT "ZAN_RT_HARD=1")

  add_test(NAME conformance_gui_control_input_host_rebind
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/control_input_host_rebind_test.zan
      -DSTDLIB_STAMP=${_stdlib_stamp}
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/tests/gui/models/HostRebindHooks.zan;${CMAKE_SOURCE_DIR}/tests/gui/models/AdapterLifecycleProbe.zan;${CMAKE_SOURCE_DIR}/tests/gui/models/AdapterLifecycleHooks.zan;${CMAKE_SOURCE_DIR}/tests/gui/models/App.AdapterLifecycleTest.zan;--auto-stdlib;--subsystem;console;-g;--check-leaks;--arc-guard;--strict-runtime${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/gui/control_input_host_rebind_test.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/case_control_input_host_rebind_test${_exe_ext}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(conformance_gui_control_input_host_rebind PROPERTIES
    TIMEOUT 360 WORKING_DIRECTORY ${CMAKE_SOURCE_DIR} ENVIRONMENT "ZAN_RT_HARD=1")

  add_test(NAME conformance_gui_ribbon_retained_component
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/ribbon_retained_component_test.zan
      -DSTDLIB_STAMP=${_stdlib_stamp}
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/tests/gui/models/RibbonComponentWitness.zan;${CMAKE_SOURCE_DIR}/tests/gui/models/RibbonComponentHooks.zan;--auto-stdlib;--subsystem;console;-g;--check-leaks;--arc-guard;--strict-runtime${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/gui/ribbon_retained_component_test.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/case_ribbon_retained_component_test${_exe_ext}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(conformance_gui_ribbon_retained_component PROPERTIES
    TIMEOUT 360 WORKING_DIRECTORY ${CMAKE_SOURCE_DIR} ENVIRONMENT "ZAN_RT_HARD=1")

  add_test(NAME conformance_gui_browser_root_turn_work
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/browser_root_turn_work_test.zan
      -DSTDLIB_STAMP=${_stdlib_stamp}
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/tests/gui/models/BrowserWorkCounter.zan;${CMAKE_SOURCE_DIR}/tests/gui/models/BrowserInputRegistration.zan;--auto-stdlib;--package-project;${CMAKE_SOURCE_DIR};--subsystem;console;-g;--check-leaks;--arc-guard;--strict-runtime${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/gui/browser_root_turn_work_test.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_browser_root_turn_work${_exe_ext}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(conformance_gui_browser_root_turn_work PROPERTIES
    TIMEOUT 360 WORKING_DIRECTORY ${CMAKE_SOURCE_DIR} ENVIRONMENT "ZAN_RT_HARD=1")

  add_test(NAME conformance_gui_browser_control_host_lifecycle
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/browser_control_host_lifecycle_test.zan
      -DSTDLIB_STAMP=${_stdlib_stamp}
      "-DZANC_ARGS=--auto-stdlib;--subsystem;console;-g;--check-leaks;--arc-guard;--strict-runtime${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/gui/browser_control_host_lifecycle_test.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/case_browser_control_host_lifecycle_test${_exe_ext}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(conformance_gui_browser_control_host_lifecycle PROPERTIES
    TIMEOUT 360 WORKING_DIRECTORY ${CMAKE_SOURCE_DIR} ENVIRONMENT "ZAN_RT_HARD=1")

  set(_gui_match3_hud_sources
    templates/game/match3/src/Match3Fx.zan
    templates/game/match3/src/Match3Game.zan
    templates/game/match3/src/Match3Hud.zan
    templates/game/match3/src/Match3Levels.zan
    templates/game/match3/src/Match3Painter.zan
    templates/game/match3/src/Match3Scenes.zan
    templates/game/match3/src/Match3Sim.zan
    templates/game/match3/src/Match3Skin.zan
    tests/gui/models/Match3PreparationProbe.zan)
  list(TRANSFORM _gui_match3_hud_sources PREPEND "${CMAKE_SOURCE_DIR}/")
  add_test(NAME conformance_gui_match3_retained_hud
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/match3_retained_hud_test.zan
      -DSTDLIB_STAMP=${_stdlib_stamp}
      "-DZANC_ARGS=${_gui_match3_hud_sources};--auto-stdlib;--package-project;${CMAKE_SOURCE_DIR};--subsystem;console;-g;--check-leaks;--arc-guard;--strict-runtime${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/gui/match3_retained_hud_test.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_match3_retained_hud${_exe_ext}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(conformance_gui_match3_retained_hud PROPERTIES
    TIMEOUT 360 WORKING_DIRECTORY ${CMAKE_SOURCE_DIR} ENVIRONMENT "ZAN_RT_HARD=1")



  add_test(NAME conformance_gui_wechat_contextmenu_callers
    COMMAND ${CMAKE_COMMAND}
      -DROOT=${CMAKE_SOURCE_DIR}
      -DZANC=${_conformance_compiler}
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_wechat_contextmenu_callers${_exe_ext}
      "-DZANC_ARGS=${_gui_driver_tail}"
    -P ${CMAKE_SOURCE_DIR}/tests/run_wechat_contextmenu_callers.cmake)
  set_tests_properties(conformance_gui_wechat_contextmenu_callers PROPERTIES TIMEOUT 720)

  add_test(NAME conformance_gui_richtext_codeblock_input
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/richtext_codeblock_input_test.zan
      -DSTDLIB_STAMP=${_stdlib_stamp}
      "-DZANC_ARGS=--auto-stdlib;--package-project;${CMAKE_SOURCE_DIR};--subsystem;console;--check-leaks;--arc-guard${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/gui/richtext_codeblock_input_test.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_richtext_codeblock_input${_exe_ext}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(conformance_gui_richtext_codeblock_input PROPERTIES
    TIMEOUT 360 WORKING_DIRECTORY ${CMAKE_SOURCE_DIR})

  add_test(NAME conformance_scene_router_input
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/scene_router_input_test.zan
      -DSTDLIB_STAMP=${_stdlib_stamp}
      "-DZANC_ARGS=--auto-stdlib;--subsystem;console;--check-leaks;--arc-guard${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/gui/scene_router_input_test.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_scene_router_input${_exe_ext}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(conformance_scene_router_input PROPERTIES
    TIMEOUT 360 WORKING_DIRECTORY ${CMAKE_SOURCE_DIR})

  # 编译实际调用方源码：皮肤面板必须登记到共同输入树。

  # SelectBox 级联增强：父子指针链（单选路径/重开自动展开/联动关闭
  # 选分支）、多选勾选模型（联动带动、祖链回推、半勾）、勾选策略
  # 取值（all/parent/child）、级联过滤平铺，以及弹层 blocker、悬停
  # 行到平铺下标的映射和列滚动钳制。
  add_test(NAME conformance_gui_selectbox_cascade
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/selectbox_cascade_test.zan
      "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_selectbox_cascade.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_selectbox_cascade${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  # Menu v2 (tree menu): pure-model flatten/default-expand asserts plus a
  # headless-frame pass over hit registration and the three batch render hooks.
  add_test(NAME conformance_gui_menu
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/menu_test.zan
      "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_menu.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_menu${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  # InputNumber's value math is pure computation too: the fixed-point
  # display/parse pair (NumberText / ParseScaled incl. half-up rounding and
  # comma-grouping), the Naive-UI format/parse hooks, the validator's error
  # flag + Invalid event, step/clamp, and the designer Extra round-trip
  # (precision / group / loading / prefix / suffix / placement).
  # Pinned headlessly, no window needed.
  add_test(NAME conformance_gui_inputnumber
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/inputnumber_test.zan
      "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_inputnumber.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_inputnumber${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  # The CSS skin pipeline (Css parser -> StyleSheet -> StyleBox) is pure
  # computation, so it is verified headlessly against a golden dump.
  add_test(NAME conformance_gui_css
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/css_test.zan
      "-DZANC_ARGS=--auto-stdlib;--package-project;${CMAKE_SOURCE_DIR}${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_css.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_css${_exe_ext}
      -DSTDLIB_STAMP=${_stdlib_stamp}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  add_test(NAME conformance_gui_css_dpi
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/css_dpi_test.zan
      "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_css_dpi.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_css_dpi${_exe_ext}
      -DSTDLIB_STAMP=${_stdlib_stamp}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(conformance_gui_css_dpi PROPERTIES
    TIMEOUT 120 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}")

  foreach(_gui_frame_case IN ITEMS frame_cadence style_context_cache native_wait_wake window_wait animation_phase)
    set(_gui_frame_strict_args "")
    if(_gui_frame_case STREQUAL "style_context_cache")
      set(_gui_frame_strict_args ";-g;--strict-runtime;--check-leaks;--arc-guard")
    endif()
    add_test(NAME conformance_gui_${_gui_frame_case}
      COMMAND ${CMAKE_COMMAND}
        -DZANC=${_conformance_compiler}
        -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/${_gui_frame_case}_test.zan
        "-DZANC_ARGS=--auto-stdlib;--package-project;${CMAKE_SOURCE_DIR};--subsystem;console${_gui_frame_strict_args}${_gui_driver_tail}"
        -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_${_gui_frame_case}.out
        -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_${_gui_frame_case}${_exe_ext}
        -DSTDLIB_STAMP=${_stdlib_stamp}
        -DWORKDIR=${CMAKE_SOURCE_DIR}
        -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
    set_tests_properties(conformance_gui_${_gui_frame_case} PROPERTIES
      TIMEOUT 120 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}")
    if(_gui_frame_case STREQUAL "style_context_cache")
      set_property(TEST conformance_gui_${_gui_frame_case} APPEND PROPERTY ENVIRONMENT "ZAN_RT_HARD=1")
    endif()
  endforeach()

  set(_gui_remaining_hud_sources
    templates/game/survivor/src/SurvivorCards.zan
    templates/game/survivor/src/SurvivorCombat.zan
    templates/game/survivor/src/SurvivorData.zan
    templates/game/survivor/src/SurvivorGame.zan
    templates/game/survivor/src/SurvivorHud.zan
    templates/game/survivor/src/SurvivorIcons.zan
    templates/game/survivor/src/SurvivorMenu.zan
    templates/game/survivor/src/SurvivorRender.zan
    templates/game/survivor/src/SurvivorSim.zan
    templates/game/fps-3d/src/FpsGame.zan
    templates/game/fps-3d/src/FpsHud.zan
    templates/game/fps-3d/src/FpsMenu.zan
    templates/game/fps-3d/src/FpsScene.zan
    templates/game/fps-3d/src/FpsSim.zan
    templates/game/fps-3d/src/FpsSkin.zan
    templates/game/fps-3d/src/FpsStages.zan
    templates/game/fps-3d/src/FpsWidgets.zan)
  list(TRANSFORM _gui_remaining_hud_sources PREPEND "${CMAKE_SOURCE_DIR}/")
  add_test(NAME conformance_gui_remaining_game_retained_hud
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/remaining_game_retained_hud_test.zan
      -DSTDLIB_STAMP=${_stdlib_stamp}
      "-DZANC_ARGS=${_gui_remaining_hud_sources};--auto-stdlib;--package-project;${CMAKE_SOURCE_DIR};--subsystem;console;-g;--check-leaks;--arc-guard;--strict-runtime${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/gui/remaining_game_retained_hud_test.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_remaining_game_retained_hud${_exe_ext}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(conformance_gui_remaining_game_retained_hud PROPERTIES
    TIMEOUT 360 WORKING_DIRECTORY ${CMAKE_SOURCE_DIR} ENVIRONMENT "ZAN_RT_HARD=1")

  set(_gui_casual_hud_sources
    templates/game/snake/src/Entities/FeedItem.zan
    templates/game/snake/src/Entities/Orb.zan
    templates/game/snake/src/Entities/Particle.zan
    templates/game/snake/src/Entities/Popup.zan
    templates/game/snake/src/Entities/Profile.zan
    templates/game/snake/src/Entities/Ring.zan
    templates/game/snake/src/Entities/SegmentPoint.zan
    templates/game/snake/src/Entities/TrailPoint.zan
    templates/game/snake/src/Entities/Worm.zan
    templates/game/snake/src/Scenes/SnMenuScene.zan
    templates/game/snake/src/Scenes/SnOverScene.zan
    templates/game/snake/src/Scenes/SnPauseScene.zan
    templates/game/snake/src/Scenes/SnPlayScene.zan
    templates/game/snake/src/SnAi.zan
    templates/game/snake/src/SnArt.zan
    templates/game/snake/src/SnGame.zan
    templates/game/snake/src/SnHud.zan
    templates/game/snake/src/SnHudRoot.zan
    templates/game/snake/src/SnMinimap.zan
    templates/game/snake/src/SnShell.zan
    templates/game/snake/src/SnSkins.zan
    templates/game/snake/src/SnakeSim.zan
    templates/game/pin-circle/src/Entities/Pin.zan
    templates/game/pin-circle/src/Entities/RoundState.zan
    templates/game/pin-circle/src/PinFx.zan
    templates/game/pin-circle/src/PinHud.zan
    templates/game/pin-circle/src/PinLevels.zan
    templates/game/pin-circle/src/PinShell.zan
    templates/game/pin-circle/src/PinSim.zan
    templates/game/pin-circle/src/PinView.zan
    templates/game/pin-circle/src/PinWorld.zan
    templates/game/pin-circle/src/Scenes/PinMenuScene.zan
    templates/game/pin-circle/src/Scenes/PinOverScene.zan
    templates/game/pin-circle/src/Scenes/PinPlayScene.zan
    templates/game/pin-circle/src/Scenes/PinSelectScene.zan)
  list(TRANSFORM _gui_casual_hud_sources PREPEND "${CMAKE_SOURCE_DIR}/")
  add_test(NAME conformance_gui_casual_game_retained_hud
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/casual_game_retained_hud_test.zan
      -DSTDLIB_STAMP=${_stdlib_stamp}
      "-DZANC_ARGS=${_gui_casual_hud_sources};--auto-stdlib;--package-project;${CMAKE_SOURCE_DIR};--subsystem;console;-g;--check-leaks;--arc-guard;--strict-runtime${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/gui/casual_game_retained_hud_test.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_casual_game_retained_hud${_exe_ext}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(conformance_gui_casual_game_retained_hud PROPERTIES
    TIMEOUT 360 WORKING_DIRECTORY ${CMAKE_SOURCE_DIR} ENVIRONMENT "ZAN_RT_HARD=1")

  set(_gui_asset_tool_sources
    GameAssetModel GameAssetPreview GameAssetToolAction GameAssetToolBinding
    GameAssetToolLoop GameAssetToolView GameAssetViewport PaperdollPart ToolUtil)
  list(TRANSFORM _gui_asset_tool_sources PREPEND "${CMAKE_SOURCE_DIR}/tools/game_asset_tool/")
  list(TRANSFORM _gui_asset_tool_sources APPEND ".zan")
  add_test(NAME conformance_gui_game_asset_tool_retained_input
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/game_asset_tool_retained_input_test.zan
      -DSTDLIB_STAMP=${_stdlib_stamp}
      "-DZANC_ARGS=${_gui_asset_tool_sources};--auto-stdlib;--package-project;${CMAKE_SOURCE_DIR};--subsystem;console;-g;--check-leaks;--arc-guard;--strict-runtime${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/gui/game_asset_tool_retained_input_test.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_game_asset_tool_retained_input${_exe_ext}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(conformance_gui_game_asset_tool_retained_input PROPERTIES
    TIMEOUT 360 WORKING_DIRECTORY ${CMAKE_SOURCE_DIR} ENVIRONMENT "ZAN_RT_HARD=1")

  set(_gui_mge_sources
    MgeEditor MgeRootView MgeSheetView Str Models/FieldSpec Models/MapDoc Models/Sheet)
  list(TRANSFORM _gui_mge_sources PREPEND "${CMAKE_SOURCE_DIR}/tools/mge/")
  list(TRANSFORM _gui_mge_sources APPEND ".zan")
  add_test(NAME conformance_gui_mge_retained_input
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/mge_retained_input_test.zan
      -DSTDLIB_STAMP=${_stdlib_stamp}
      "-DZANC_ARGS=${_gui_mge_sources};--auto-stdlib;--package-project;${CMAKE_SOURCE_DIR};--subsystem;console;-g;--check-leaks;--arc-guard;--strict-runtime${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/gui/mge_retained_input_test.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_mge_retained_input${_exe_ext}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(conformance_gui_mge_retained_input PROPERTIES
    TIMEOUT 360 WORKING_DIRECTORY ${CMAKE_SOURCE_DIR} ENVIRONMENT "ZAN_RT_HARD=1")


  add_test(NAME conformance_gui_native_layer_occlusion
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/native_layer_occlusion_test.zan
      -DSTDLIB_STAMP=${_stdlib_stamp}
      "-DZANC_ARGS=--auto-stdlib;--package-project;${CMAKE_SOURCE_DIR};--subsystem;console;-g;--check-leaks;--arc-guard;--strict-runtime${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/gui/native_layer_occlusion_test.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_native_layer_occlusion${_exe_ext}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(conformance_gui_native_layer_occlusion PROPERTIES
    TIMEOUT 360 WORKING_DIRECTORY ${CMAKE_SOURCE_DIR} ENVIRONMENT "ZAN_RT_HARD=1")

  add_test(NAME conformance_guihost_loop
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/guihost_loop_test.zan
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/tests/gui/models/HudPreparationProbe.zan;--auto-stdlib;--package-project;${CMAKE_SOURCE_DIR};--subsystem;console;-g;--strict-runtime;--check-leaks;--arc-guard${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/guihost_loop.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_guihost_loop${_exe_ext}
      -DSTDLIB_STAMP=${_stdlib_stamp}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(conformance_guihost_loop PROPERTIES
    TIMEOUT 240 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}")

  add_test(NAME conformance_gui_unified_layout_motion
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/gui_unified_layout_motion_test.zan
      "-DZANC_ARGS=--auto-stdlib;--subsystem;console${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_unified_layout_motion.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_unified_layout_motion${_exe_ext}
      -DSTDLIB_STAMP=${_stdlib_stamp}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(conformance_gui_unified_layout_motion PROPERTIES
    TIMEOUT 120 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}")

  if(WIN32)
    add_test(NAME conformance_gui_button_hidpi_valign
      COMMAND ${CMAKE_COMMAND}
        -DZANC=${_conformance_compiler}
        -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/button_hidpi_valign_test.zan
        "-DZANC_ARGS=--auto-stdlib;--subsystem;console${_gui_driver_tail}"
        -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_button_hidpi_valign.out
        -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_button_hidpi_valign${_exe_ext}
        -DSTDLIB_STAMP=${_stdlib_stamp}
        -DWORKDIR=${CMAKE_SOURCE_DIR}
        -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
    set_tests_properties(conformance_gui_button_hidpi_valign PROPERTIES
      TIMEOUT 120 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}")
  endif()

  add_test(NAME conformance_trap_cat_sprite_cache
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/templates/trap-cat/sprite_cache_test.zan
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/templates/game/trap-cat/src/TrapCatSprite.zan;${CMAKE_SOURCE_DIR}/templates/game/trap-cat/src/TrapCatBoard.zan;--auto-stdlib${_gui_driver_tail}"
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
      "-DZANC_ARGS=--embed;templates/game/trap-cat/src/TrapCat.html;${CMAKE_SOURCE_DIR}/templates/game/trap-cat/src/TrapCatSprite.zan;${CMAKE_SOURCE_DIR}/templates/game/trap-cat/src/TrapCatBoard.zan;--auto-stdlib;--subsystem;console${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/trap_cat_single_tap.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_trap_cat_single_tap${_exe_ext}
      -DSTDLIB_STAMP=${_stdlib_stamp}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
  set_tests_properties(conformance_trap_cat_single_tap PROPERTIES
    TIMEOUT 240 WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}"
    ENVIRONMENT "ZAN_UI_TEST=;ZAN_UI_SCRIPT=")

  # The Zan-side COM interop the WebView2 backend is built from (GUID
  # marshalling, vtable objects, slot dispatch, URL/profile helpers) is pure
  # computation; embedding a live browser is covered by the smoke test.
  # WebView.zan joins the list so the case can also pin the WebView2_2 slot
  # numbers and the "cookie queued until the native view exists" contract.
  add_test(NAME conformance_gui_webview_interop
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/webview_interop_test.zan
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui.WebView/src/Gui/Component/WebView/WebView.zan;${CMAKE_SOURCE_DIR}/packages/Zan.Gui.WebView/src/Gui/Component/WebView/WebView2.zan;--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_webview_interop.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_webview_interop${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  # Button.Color's CSS injection must be idempotent per color per sheet,
  # keyed on the rule's presence in the sheet. The old guard keyed on
  # bgThemeGen (which the injection itself bumps) and per-widget fields
  # (which immediate-mode UIs reset every frame by rebuilding their
  # widgets), so any frame that rendered a Color button bumped the
  # generation again: the whole style cache and baseSheets were dropped
  # and base.css re-parsed several times per frame until the app froze.
  # Also pins that the selector engine matches [class*="frag"] rules.
  add_test(NAME conformance_gui_colorinject
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/colorinject_test.zan
      "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_colorinject.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_colorinject${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

endif()

# ---- Policy: components own their drawing, examples only use them ----
# A gauge drawn a second time inside a demo drifts from the component the moment
# the component is fixed -- so the arc/sector primitives a dial is made of are
# banned outside stdlib (games excepted; they render their own scene).
add_test(NAME policy_no_widget_drawing
  COMMAND ${CMAKE_COMMAND} -DROOT=${CMAKE_SOURCE_DIR}
    -P ${CMAKE_SOURCE_DIR}/tests/run_no_widget_drawing.cmake)

# ---- Policy: composite-include (unity) splices keep order and markers ----
# Order-bearing splices are stated with UNITY-ORDER: markers and checked by
# scripts/unity_order_check.py (same gate the pre-commit hook runs when
# compiler/runtime .c changes). Registered only when a python interpreter was
# found at configure time, mirroring csharp_compat_oracle above.
if(ZAN_PYTHON_EXE)
  add_test(NAME policy_unity_order
    COMMAND ${ZAN_PYTHON_EXE} ${CMAKE_SOURCE_DIR}/scripts/unity_order_check.py
      --root ${CMAKE_SOURCE_DIR})
endif()

add_test(NAME policy_gallery_coverage
  COMMAND ${CMAKE_COMMAND} -DROOT=${CMAKE_SOURCE_DIR}
    -P ${CMAKE_SOURCE_DIR}/tests/run_gallery_coverage.cmake)

add_test(NAME policy_control_factory
  COMMAND ${CMAKE_COMMAND} -DROOT=${CMAKE_SOURCE_DIR}
    -P ${CMAKE_SOURCE_DIR}/tests/run_control_factory.cmake)

# ---- Policy: packages/ dependency graph (WC §14) ----
# zan.pkg declares no dependencies, so the graph is rebuilt from `using`
# (type-level resolution for shared namespaces): no cycles between packages,
# and the foundation layer (IO/Text/Json/Security/Diagnostics/Linq/Testing)
# may only depend on itself. The pre-commit hook runs the same script.
if(ZAN_PYTHON_EXE)
  add_test(NAME policy_package_deps
    COMMAND ${ZAN_PYTHON_EXE} -I -B ${CMAKE_SOURCE_DIR}/scripts/package_deps_check.py
      --root ${CMAKE_SOURCE_DIR})
endif()

# ---- Policy: widget draw paths must not gain direct semantic-color reads ----
# Colors belong to the style layer (base.css + Style/StyleBox/Fx); each direct
# `t.<color>` read in a draw path is frozen CSS debt with a per-file budget
# that may only go down.
add_test(NAME policy_theme_color_budget
  COMMAND ${CMAKE_COMMAND} -DROOT=${CMAKE_SOURCE_DIR}
    -P ${CMAKE_SOURCE_DIR}/tests/run_theme_color_budget.cmake)

# ---- Policy: a CSS comment body must not contain `*/` ----
# Comments do not nest, so a `*/` inside one ends it early and the remaining
# prose glues itself onto the next rule's first selector -- which is how the
# `input` base rule silently vanished (no border, no field background) while
# `textarea`/`select` in the same selector list kept theirs.
add_test(NAME policy_css_comment_hygiene
  COMMAND ${CMAKE_COMMAND} -DROOT=${CMAKE_SOURCE_DIR}
    -P ${CMAKE_SOURCE_DIR}/tests/run_css_comment_hygiene.cmake)
set_tests_properties(policy_css_comment_hygiene PROPERTIES
  LABELS "full;standard;smoke;gui")

# ---- Policy: widget draw paths must not gain direct Theme font-size reads ----
add_test(NAME gui_theme_font_budget
  COMMAND ${CMAKE_COMMAND} -DROOT=${CMAKE_SOURCE_DIR}
    -P ${CMAKE_SOURCE_DIR}/tests/run_theme_font_budget.cmake)
set_tests_properties(gui_theme_font_budget PROPERTIES
  LABELS "full;standard;smoke;gui;perf")

# ---- Policy: widget draw paths must not gain raw 0xAARRGGBB literals ----
# The semantic-color budget above cannot see a color spelled as a hex literal;
# this one can. Native-interop flag files are skipped outright, and every
# frozen budget line documents why its literal is not a skin color.
add_test(NAME policy_raw_color_budget
  COMMAND ${CMAKE_COMMAND} -DROOT=${CMAKE_SOURCE_DIR}
    -P ${CMAKE_SOURCE_DIR}/tests/run_raw_color_budget.cmake)
set_tests_properties(policy_raw_color_budget PROPERTIES
  LABELS "full;standard;smoke;gui;perf")

# ---- Runtime diagnostics: parser must not hang/OOM on malformed input ----
add_test(NAME diag_no_runaway
  COMMAND ${_zanc2_tool_compiler} ${CMAKE_SOURCE_DIR}/tests/diag/bad_member.zan --dump-ast)
set_tests_properties(diag_no_runaway PROPERTIES TIMEOUT 20)

# A property called as a method (`list.Count()`) must be a compile error, not a
# silent constant 0.
add_test(NAME diag_property_call
  COMMAND ${_zanc2_tool_compiler} ${CMAKE_SOURCE_DIR}/tests/diag/property_call.zan
    -o ${CMAKE_BINARY_DIR}/cases/diag_property_call${_exe_ext})
set_tests_properties(diag_property_call PROPERTIES
  WILL_FAIL TRUE TIMEOUT 60)

# A fully-qualified call whose whole name path is unknown (`Foo.Bar.Baz.Quux`)
# must be a compile error, not a silent no-op. The single-segment check that
# catches `X.Method()` used to miss the deeper path.
add_test(NAME diag_fully_qualified_unresolved
  COMMAND ${_zanc2_tool_compiler} ${CMAKE_SOURCE_DIR}/tests/diag/fully_qualified_unresolved.zan
    -o ${CMAKE_BINARY_DIR}/cases/diag_fully_qualified_unresolved${_exe_ext})
set_tests_properties(diag_fully_qualified_unresolved PROPERTIES
  WILL_FAIL TRUE TIMEOUT 60)

# A fully-qualified call whose *namespace prefix* is wrong
# (`System.Whatever.Encoding`, while Encoding lives in System.Text) must be a
# compile error. The resolver used to fall back to the last path segment and
# bind the `using`-imported class of the same name: no diagnostic, a mismatched
# return type, and a 0xC0000005 access violation at run time.
add_test(NAME diag_qualified_name_wrong_namespace
  COMMAND ${_zanc2_tool_compiler} ${CMAKE_SOURCE_DIR}/tests/diag/qualified_name_wrong_namespace.zan
    --auto-stdlib
    -o ${CMAKE_BINARY_DIR}/cases/diag_qualified_name_wrong_namespace${_exe_ext})
set_tests_properties(diag_qualified_name_wrong_namespace PROPERTIES
  WILL_FAIL TRUE TIMEOUT 60)

# A write to a getter-only property (no setter) -- plain `=`, `+=`, `++`, or an
# object-initializer entry -- must be a compile error, not a silent store into
# the backing slot that a custom getter never reads back.
add_test(NAME diag_readonly_property_write
  COMMAND ${_zanc2_tool_compiler} ${CMAKE_SOURCE_DIR}/tests/diag/readonly_property_write.zan
    -o ${CMAKE_BINARY_DIR}/cases/diag_readonly_property_write${_exe_ext})
set_tests_properties(diag_readonly_property_write PROPERTIES
  WILL_FAIL TRUE TIMEOUT 60)

# The same initializer check must cover the factory-continuation shape
# (`Maker.New() { ... }`), whose members are named without a receiver scope:
# the unknown member and the getter-only write both used to pass silently.
add_test(NAME diag_factory_initializer_member
  COMMAND ${_zanc2_tool_compiler} ${CMAKE_SOURCE_DIR}/tests/diag/factory_initializer_member.zan
    -o ${CMAKE_BINARY_DIR}/cases/diag_factory_initializer_member${_exe_ext})
set_tests_properties(diag_factory_initializer_member PROPERTIES
  WILL_FAIL TRUE TIMEOUT 60)

add_test(NAME diag_factory_initializer_readonly
  COMMAND ${_zanc2_tool_compiler} ${CMAKE_SOURCE_DIR}/tests/diag/factory_initializer_readonly.zan
    -o ${CMAKE_BINARY_DIR}/cases/diag_factory_initializer_readonly${_exe_ext})
set_tests_properties(diag_factory_initializer_readonly PROPERTIES
  WILL_FAIL TRUE TIMEOUT 60)

# An `init` accessor is a setter restricted to object initialization; a plain
# `obj.Prop = v` after construction must be a compile error.
# An instance `extern` method (missing `static`) must be a compile error at
# the declaration, not an LLVM verification failure ("Invalid bitcast" /
# wrong argument count) with no usable diagnostic.
add_test(NAME diag_extern_instance_method
  COMMAND ${_zanc2_tool_compiler} ${CMAKE_SOURCE_DIR}/tests/diag/extern_instance_method.zan
    -o ${CMAKE_BINARY_DIR}/cases/diag_extern_instance_method${_exe_ext})
set_tests_properties(diag_extern_instance_method PROPERTIES
  WILL_FAIL TRUE TIMEOUT 60)

add_test(NAME diag_init_only_write
  COMMAND ${_zanc2_tool_compiler} ${CMAKE_SOURCE_DIR}/tests/diag/init_only_write.zan
    -o ${CMAKE_BINARY_DIR}/cases/diag_init_only_write${_exe_ext})
set_tests_properties(diag_init_only_write PROPERTIES
  WILL_FAIL TRUE TIMEOUT 60)


# A shared table column wider than the runtime's ceiling is refused where it is
# declared: at run time Create() would merely answer false and the program would
# carry on without the table.
add_test(NAME diag_shared_table_column_width
  COMMAND ${_zanc2_tool_compiler} ${CMAKE_SOURCE_DIR}/tests/diag/shared_table_column_width.zan
    --auto-stdlib
    -o ${CMAKE_BINARY_DIR}/cases/diag_shared_table_column_width${_exe_ext})
set_tests_properties(diag_shared_table_column_width PROPERTIES
  WILL_FAIL TRUE TIMEOUT 60)

# A [NoRuntime] method may not use anything that calls into the managed
# runtime; allocation is the headline case.
add_test(NAME diag_no_runtime_alloc
  COMMAND ${_zanc2_tool_compiler} ${CMAKE_SOURCE_DIR}/tests/diag/no_runtime_alloc.zan
    -o ${CMAKE_BINARY_DIR}/cases/diag_no_runtime_alloc${_exe_ext})
set_tests_properties(diag_no_runtime_alloc PROPERTIES
  WILL_FAIL TRUE TIMEOUT 60)

# ...and irgen must not slip ARC calls into its body either.
add_test(NAME diag_no_runtime_arc COMMAND ${CMAKE_COMMAND}
  -DZANC=${_zanc2_tool_compiler}
  -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/no_runtime_arc.zan
  -DWORKDIR=${CMAKE_BINARY_DIR}
  -P ${CMAKE_SOURCE_DIR}/tests/run_no_runtime_ir.cmake)
set_tests_properties(diag_no_runtime_arc PROPERTIES TIMEOUT 60)

# Readonly `in` borrow parameters must forbid mutation, mutating methods,
# forwarding to `ref`/`out`, and `return ref` escape.
add_test(NAME diag_borrow_in_readonly_mut
  COMMAND ${_zanc2_tool_compiler} ${CMAKE_SOURCE_DIR}/tests/diag/borrow_in_readonly_mut.zan
    --auto-stdlib
    -o ${CMAKE_BINARY_DIR}/cases/diag_borrow_in_readonly_mut${_exe_ext})
set_tests_properties(diag_borrow_in_readonly_mut PROPERTIES
  WILL_FAIL TRUE TIMEOUT 60)

# Readonly `in` borrow parameters must forbid moving ~Copyable out, use-after-move,
# async methods, and lambda capture.
add_test(NAME diag_borrow_in_ownership
  COMMAND ${_zanc2_tool_compiler} ${CMAKE_SOURCE_DIR}/tests/diag/borrow_in_ownership.zan
    --auto-stdlib
    -o ${CMAKE_BINARY_DIR}/cases/diag_borrow_in_ownership${_exe_ext})
set_tests_properties(diag_borrow_in_ownership PROPERTIES
  WILL_FAIL TRUE TIMEOUT 60)

# Readonly `in` call sites must enforce modifier compatibility, definite
# assignment, and non-conflicting overloads.
add_test(NAME diag_borrow_in_call
  COMMAND ${_zanc2_tool_compiler} ${CMAKE_SOURCE_DIR}/tests/diag/borrow_in_call.zan
    --auto-stdlib
    -o ${CMAKE_BINARY_DIR}/cases/diag_borrow_in_call${_exe_ext})
set_tests_properties(diag_borrow_in_call PROPERTIES
  WILL_FAIL TRUE TIMEOUT 60)

# Readonly struct instance methods and `ref readonly` returns/locals must
# enforce non-mutation, readonly receiver calls, no mutable ref escape, and
# no ~Copyable move or lambda capture.
add_test(NAME diag_borrow_readonly_method_ref
  COMMAND ${_zanc2_tool_compiler} ${CMAKE_SOURCE_DIR}/tests/diag/borrow_readonly_method_ref_diag.zan
    --auto-stdlib
    -o ${CMAKE_BINARY_DIR}/cases/diag_borrow_readonly_method_ref${_exe_ext})
set_tests_properties(diag_borrow_readonly_method_ref PROPERTIES
  WILL_FAIL TRUE TIMEOUT 60)

# Exercise the pure Zan frontend and require an error for each operation in the fixtures.
set(_borrow_in_readonly_mut_lines 16 17 18 19 20 21 22 23 26 27)
set(_borrow_in_ownership_lines 14 15 17 23 30 33)
set(_borrow_in_call_lines 7 11 12 13 16 18)
set(_borrow_readonly_method_ref_diag_lines
  8 11 14 17 20 22 36 37 64 69 74 78 90 91 92 93 94 95
  99 100 101 102 103 104 107 108 112 113 114 117)
foreach(_borrow_case IN ITEMS borrow_in_readonly_mut borrow_in_ownership
    borrow_in_call borrow_readonly_method_ref_diag)
  add_test(NAME diag_zanc2_${_borrow_case}
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_stage2_exe}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/${_borrow_case}.zan
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_zanc2_${_borrow_case}${_exe_ext}
      "-DZANC_ARGS=--auto-stdlib;--check-only"
      "-DEXPECT_REGEX=error: \\[(S011[04]|E310[0-9])\\]"
      "-DEXPECT_ERROR_LINES=${_${_borrow_case}_lines}"
      -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
  set_tests_properties(diag_zanc2_${_borrow_case} PROPERTIES TIMEOUT 60 LABELS stage2)
endforeach()

# Constructor arguments must reject `null` for value types (primitive/struct/enum).
add_test(NAME diag_ctor_null_value_arg
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/ctor_null_value_arg.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_ctor_null_value_arg${_exe_ext}
    "-DEXPECT_REGEX=\\[(E2018|S0110)\\]"
    -DEXPECT_ERROR_COUNT=3
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_ctor_null_value_arg PROPERTIES TIMEOUT 60)

# List<T> element access in plain loops avoids dynamic slot-width tag checks.
add_test(NAME codegen_list_width_hoist
  COMMAND ${CMAKE_COMMAND}
  -DZANC=${_zanc2_tool_compiler}
  -DSRC=${CMAKE_SOURCE_DIR}/tests/conformance/list_width_hoist.zan
  -DWORKDIR=${CMAKE_BINARY_DIR}
  -P ${CMAKE_SOURCE_DIR}/tests/run_list_width_hoist_ir.cmake)
set_tests_properties(codegen_list_width_hoist PROPERTIES TIMEOUT 120)

# A pointer-width native handle must never be implicitly truncated into a
# fixed 32-bit int. Exercise every conversion boundary independently so a new
# lowering path cannot bypass the source-language diagnostic.
foreach(_nint_boundary initializer assignment argument return expr_return async_return lambda_return generic_return)
  if(_nint_boundary STREQUAL "initializer")
    set(_nint_expect "\\[S0110\\] cannot assign value of type .nint. to variable")
  elseif(_nint_boundary STREQUAL "assignment")
    set(_nint_expect "\\[S0110\\] cannot assign value of type .nint. to target of type .int.")
  elseif(_nint_boundary STREQUAL "argument")
    set(_nint_expect "\\[S0114\\] no matching overload for .Take.")
  elseif(_nint_boundary STREQUAL "lambda_return")
    set(_nint_expect "\\[S0110\\] cannot assign value of type .\\(nint\\) -> nint.")
  else()
    set(_nint_expect "\\[S0111\\] cannot return value of type .nint. from method returning .int.")
  endif()
  add_test(NAME diag_nint_to_int_${_nint_boundary}
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/nint_to_int_${_nint_boundary}.zan
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_nint_to_int_${_nint_boundary}${_exe_ext}
      "-DEXPECT_REGEX=${_nint_expect}"
      -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
  set_tests_properties(diag_nint_to_int_${_nint_boundary} PROPERTIES TIMEOUT 60)
endforeach()

foreach(_field_init_kind static instance generic)
  add_test(NAME diag_field_initializer_narrowing_${_field_init_kind}
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/field_initializer_narrowing_${_field_init_kind}.zan
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_field_initializer_narrowing_${_field_init_kind}${_exe_ext}
      "-DEXPECT_REGEX=\\[S0110\\] cannot initialize field .bad. of type .* with value of type .nint."
      -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
  set_tests_properties(diag_field_initializer_narrowing_${_field_init_kind}
    PROPERTIES TIMEOUT 60)
endforeach()

# A readonly field is writable only from a constructor of its declaring type.
# It used to parse and then be assignable from anywhere.
foreach(_ro_case method outside)
  add_test(NAME diag_readonly_assign_${_ro_case}
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/readonly_assign_${_ro_case}.zan
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_readonly_assign_${_ro_case}${_exe_ext}
      "-DEXPECT_REGEX=cannot assign to readonly field"
      -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
  set_tests_properties(diag_readonly_assign_${_ro_case} PROPERTIES TIMEOUT 60)
endforeach()

# Typed-ORM queries must reject literal/column type mismatches at compile
# time. dbgen used to lower `p.num == "abc"` / `p.name == 123` to a bound
# parameter of the wrong shape, silently running a type-coerced comparison;
# after GenDb's removal the checker misses these inside open-generic lambda
# bodies (member types only exist after specialization), so irgen emits
# E2045 instead of letting a mismatched ICmp reach LLVM verify.
foreach(_mismatch int_string string_int)
  add_test(NAME diag_orm_where_${_mismatch}
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/orm_where_${_mismatch}.zan
      "-DZANC_ARGS=--auto-stdlib"
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_orm_where_${_mismatch}${_exe_ext}
      "-DEXPECT_REGEX=\\[S0116\\] cannot compare"
      -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
  set_tests_properties(diag_orm_where_${_mismatch} PROPERTIES TIMEOUT 60)
endforeach()

add_test(NAME diag_orm_set_string_int
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/orm_set_string_int.zan
    "-DZANC_ARGS=--auto-stdlib"
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_orm_set_string_int${_exe_ext}
    "-DEXPECT_REGEX=\\[S0114\\] no matching overload for .Set."
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_orm_set_string_int PROPERTIES TIMEOUT 60)

# An enum member access naming a member that does not exist must be a compile
# error: irgen used to fold it to the constant 0, hiding stale references.
add_test(NAME diag_enum_unknown_member
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/enum_unknown_member.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_enum_unknown_member${_exe_ext}
    "-DEXPECT_REGEX=\\[S0108\\] type .DiagEnumMember.Kind. has no member .NoSuchMember."
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_enum_unknown_member PROPERTIES TIMEOUT 60)

# A conditional's branches must share a common type (identical, implicitly
# convertible, or a common base class). The checker used to type it as the
# then branch alone, so `cond ? new A() : 123` only failed as a sourceless
# LLVM verification error when the ternary PHI mixed a pointer and an integer.
add_test(NAME diag_conditional_branch_mismatch
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/conditional_branch_mismatch.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_conditional_branch_mismatch${_exe_ext}
    "-DEXPECT_REGEX=\\[S0117\\] incompatible ternary branch types"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_conditional_branch_mismatch PROPERTIES TIMEOUT 60)

# A return value / assignment RHS must be implicitly convertible to the
# declared target type: the checker used to compare nothing, so
# `string F() { return 123; }` compiled and then dereferenced 123 as a string
# pointer at runtime. The check runs where the checker can resolve the target
# (declared return type, this.field / static field assignments).
add_test(NAME diag_return_type_mismatch
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/return_type_mismatch.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_return_type_mismatch${_exe_ext}
    "-DEXPECT_REGEX=\\[S0111\\] cannot return value of type .int. from method returning .string."
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_return_type_mismatch PROPERTIES TIMEOUT 60)

# Task.Run(lambda/Action) produces a task WITHOUT a result: the action frame is
# released by the completion path. Declaring that handle as Task<T> and reading
# .Result/.Wait() made the same frame be released twice (completion path + user
# side) -- a runtime double free that aborted the process. The checker now types
# Task.Run/Spawn by argument shape, so the misuse is a compile-time error.
add_test(NAME diag_task_run_action_result_type
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/task_run_action_result_type.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_task_run_action_result_type${_exe_ext}
    "-DEXPECT_REGEX=\\[S0110\\] cannot assign value of type .Task. to variable .t. of type .Task<int>."
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_task_run_action_result_type PROPERTIES TIMEOUT 60)
foreach(_task_method_case IN ITEMS params result)
  add_test(NAME diag_task_run_method_group_${_task_method_case}
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/task_run_method_group_${_task_method_case}.zan
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_task_run_method_group_${_task_method_case}${_exe_ext}
      "-DEXPECT_REGEX=\\[(E2023|S0114|S0110)\\].*(Task.Run delegate must|no matching overload for .Run.|cannot assign value)"
      -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
  set_tests_properties(diag_task_run_method_group_${_task_method_case} PROPERTIES TIMEOUT 60)
endforeach()

foreach(_task_binding_case IN ITEMS no_this type_instance value_static spawn_signature hidden_result)
  add_test(NAME diag_task_method_group_${_task_binding_case}
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/task_method_group_${_task_binding_case}.zan
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_task_method_group_${_task_binding_case}${_exe_ext}
      "-DEXPECT_REGEX=\\[(E2023|E2088|S0105|S0114|S0110)\\].*(Task.(Run|Spawn) delegate must|static method|instance member|instance method|no matching overload|cannot assign)"
      -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
  set_tests_properties(diag_task_method_group_${_task_binding_case} PROPERTIES TIMEOUT 60)
endforeach()

# An unknown type named in a `where` constraint used to be silently ignored,
# so the generic instantiation proceeded as if the constraint did not exist.
add_test(NAME diag_generic_constraint_unknown
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/generic_constraint_unknown.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_generic_constraint_unknown${_exe_ext}
    "-DEXPECT_REGEX=\\[S0010\\] unknown type .NoSuchConstraint."
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_generic_constraint_unknown PROPERTIES TIMEOUT 60)

add_test(NAME diag_generic_new_constraint_no_default_ctor
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/generic_new_constraint_no_default_ctor.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_generic_new_constraint_no_default_ctor${_exe_ext}
    "-DEXPECT_REGEX=must have a public parameterless constructor to satisfy 'new\\(\\)' constraint"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_generic_new_constraint_no_default_ctor PROPERTIES TIMEOUT 60)

# sealed used to parse and vanish: deriving from a `sealed class` compiled
# with zero diagnostics. C# makes sealed a hard derivation barrier (CS0709).
add_test(NAME diag_sealed_derive
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/sealed_derive.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_sealed_derive${_exe_ext}
    "-DEXPECT_REGEX=\\[S0005\\] cannot inherit from sealed class .Base."
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_sealed_derive PROPERTIES TIMEOUT 60)

# The null-receiver guard used to be order-blind: a `x == null` test AFTER
# the offending member access counted as a guard. Only preceding tests do.
add_test(NAME diag_null_guard_after_use
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/null_guard_after_use.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_null_guard_after_use${_exe_ext}
    "-DEXPECT_REGEX=can return null; accessing 'Name' on its result"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_null_guard_after_use PROPERTIES TIMEOUT 60)

# Lock traversal preserves both preceding-guard order and nullable returns.
foreach(_lock_null_case unguarded after_use later_body later_header locked_result locked_direct)
  add_test(NAME diag_null_guard_lock_${_lock_null_case}
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/null_guard_lock.zan
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_null_guard_lock_${_lock_null_case}${_exe_ext}
      "-DZANC_ARGS=--no-packages;-D${_lock_null_case}"
      "-DEXPECT_REGEX=can return null; accessing 'Name' on its result"
      -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
  set_tests_properties(diag_null_guard_lock_${_lock_null_case} PROPERTIES TIMEOUT 60)
endforeach()

# Generic type arguments are invariant: List<int> is not a List<Box>, even
# though both erase to the same object pointer in IR. Passing a mismatched
# container used to compile and then dereference the elements as the wrong
# type at runtime (the A45 crash), so both the call-argument and the
# assignment/initializer paths must reject it.
foreach(_invariant_case arg assign)
  add_test(NAME diag_generic_invariant_${_invariant_case}
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/generic_invariant_${_invariant_case}.zan
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_generic_invariant_${_invariant_case}${_exe_ext}
      "-DEXPECT_REGEX=\\[(S0114|S0110)\\] (no matching overload for .Take.|cannot assign value)"
      -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
  set_tests_properties(diag_generic_invariant_${_invariant_case} PROPERTIES TIMEOUT 60)
endforeach()

add_test(NAME diag_host_generic_invariant_return
  COMMAND ${CMAKE_COMMAND} -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/host_generic_invariant_return.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_host_generic_invariant_return${_exe_ext}
    "-DEXPECT_REGEX=\\[S0111\\] cannot return value of type .HostInvariantBox<int>. from method returning .HostInvariantBox<string>."
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_host_generic_invariant_return PROPERTIES TIMEOUT 60)

# Member access on a builtin scalar type must fail at compile time.
# Lowering the invalid access to zero can cause a runtime null dereference.
add_test(NAME diag_scalar_member_access
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/scalar_member_access.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_scalar_member_access${_exe_ext}
    "-DEXPECT_REGEX=type 'string' has no member 'path'"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_scalar_member_access PROPERTIES TIMEOUT 60)

add_test(NAME diag_string_join_wrong_arg_type
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/string_join_wrong_arg_type.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_string_join_wrong_arg_type${_exe_ext}
    "-DEXPECT_REGEX=error: \\[S0114\\] no matching overload for .Join. with 2 argument\\(s\\)"
    "-DEXPECT_ERROR_LINES=11;12"
    -DEXPECT_ERROR_COUNT=2
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_string_join_wrong_arg_type PROPERTIES TIMEOUT 60)

# Reading `obj.name` where the class (or its base chain) declares no such
# member must be a compile error: irgen used to fold the read to the constant
# 0, so a renamed or deleted field kept compiling and produced a wrong number
# or a null-pointer crash at runtime. Only the assignment side was diagnosed.
foreach(_member_read_case class_member_read class_member_read_inherited)
  add_test(NAME diag_${_member_read_case}
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/${_member_read_case}.zan
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_${_member_read_case}${_exe_ext}
      "-DEXPECT_REGEX=has no member"
      -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
  set_tests_properties(diag_${_member_read_case} PROPERTIES TIMEOUT 60)
endforeach()

# Assigning through a name nothing declares (`app.field = v` left behind when a
# static factory became a constructor) dropped the store without a diagnostic,
# while the same name read in a value position was already an error.
set(_undeclared_member_compiler ${_zanc2_tool_compiler})
if(ZAN_BOOTSTRAP_SEED)
  set(_undeclared_member_compiler "${_zanc2_stage2_exe}")
endif()
add_test(NAME diag_undeclared_member_target
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_undeclared_member_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/undeclared_member_target.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_undeclared_member_target${_exe_ext}
    "-DEXPECT_REGEX=undeclared identifier"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_undeclared_member_target PROPERTIES TIMEOUT 60)
if(ZAN_BOOTSTRAP_SEED)
  set_property(TEST diag_undeclared_member_target APPEND PROPERTY LABELS stage2)
endif()

# An unresolved static factory at the head of a method chain must be a compile
# error: the unclaimed outer call never emitted its receiver, so the missing
# method went unreported and the chain crashed at runtime.
add_test(NAME diag_unresolved_static_chain
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/unresolved_static_chain.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_unresolved_static_chain${_exe_ext}
    "-DEXPECT_REGEX=\\[S0114\\] no matching overload for .Create. with 0 argument\\(s\\)"
    "-DEXPECT_ERROR_COUNT=1"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_unresolved_static_chain PROPERTIES TIMEOUT 60)

# 索引器下标类型不匹配：读路径曾放行到 irgen，把 string 指针当下标送进
# 边界检查，LLVM 校验拒绝（"GEP indexes must be integers"），编译崩溃且
# 无可用诊断；写路径曾静默 fallback 到读重载继续降调用。
add_test(NAME diag_index_wrong_type
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/index_wrong_type.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_index_wrong_type${_exe_ext}
    "-DEXPECT_REGEX=\\[S0118\\] cannot apply indexing to type .([^.']*\.)?Bag."
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_index_wrong_type PROPERTIES TIMEOUT 60)

# 保留字不能当名字用。旧路径只报 "expected variable name" / "expected
# member name after '.'" 这类通用消息，还跟着一串级联报错，把真正的原因
# 盖住了；现在应直接点名是哪个保留字。
add_test(NAME diag_reserved_word_as_local_name
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/reserved_word_as_local_name.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_reserved_word_as_local_name${_exe_ext}
    "-DEXPECT_REGEX=\\[E0032\\] expected .;. after expression statement, found base"
    -DEXPECT_ERROR_COUNT=1
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_reserved_word_as_local_name PROPERTIES TIMEOUT 60)

add_test(NAME diag_reserved_word_as_member_name
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/reserved_word_as_member_name.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_reserved_word_as_member_name${_exe_ext}
    "-DEXPECT_REGEX=\\[P0002\\] expected identifier after .\.."
    -DEXPECT_ERROR_COUNT=1
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_reserved_word_as_member_name PROPERTIES TIMEOUT 60)

add_test(NAME diag_reserved_word_as_field_name
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/reserved_word_as_field_name.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_reserved_word_as_field_name${_exe_ext}
    "-DEXPECT_REGEX=\\[P0002\\] expected identifier for member declaration"
    -DEXPECT_ERROR_COUNT=1
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_reserved_word_as_field_name PROPERTIES TIMEOUT 60)
add_test(NAME diag_index_write_wrong_type
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/index_write_wrong_type.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_index_write_wrong_type${_exe_ext}
    "-DEXPECT_REGEX=\\[S0118\\] cannot apply indexing to type .([^.']*\.)?Bag."
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_index_write_wrong_type PROPERTIES TIMEOUT 60)

foreach(_case index_wrong_type index_write_wrong_type)
  add_test(NAME diag_zanc2_${_case}
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_stage2_exe}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/${_case}.zan
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_zanc2_${_case}${_exe_ext}
      -DZANC_ARGS=--check-only
      "-DEXPECT_REGEX=S0118.*cannot apply indexing to type '([^']*\\.)?Bag'"
      -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
  set_tests_properties(diag_zanc2_${_case} PROPERTIES TIMEOUT 60 LABELS stage2)
endforeach()



# B-ID91：表达式位置的语法错误只许一条诊断——parser 错误节点是 AST_ERROR_EXPR
# 毒化节点（不再伪造 int 常量 0），收尾符留给外层消费，checker 对其静默。
add_test(NAME diag_syntax_error_no_cascade
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/syntax_error_no_cascade.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_syntax_error_no_cascade${_exe_ext}
    "-DEXPECT_REGEX=\\[P0020\\] unexpected token ; in expression"
    "-DEXPECT_REGEX_NOT=expected ';'|cannot access member|has no member"
    "-DEXPECT_ERROR_COUNT=1"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_syntax_error_no_cascade PROPERTIES TIMEOUT 60)

# S16 cross-thread sharing (SendableChecker): under --strict-sendable every non-Sendable
# hand-off is E3107 at exactly these lines; the Sendable hand-offs in between stay silent.
add_test(NAME diag_sendable_cross_thread
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/sendable_cross_thread.zan
    "-DZANC_ARGS=--auto-stdlib;--strict-sendable"
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_sendable_cross_thread${_exe_ext}
    "-DEXPECT_REGEX=error: \\[E3107\\]"
    "-DEXPECT_ERROR_LINES=19;29;33;35;46;49;55;57;60;63"
    "-DEXPECT_ERROR_COUNT=10"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_sendable_cross_thread PROPERTIES TIMEOUT 60)

# Source-level type and interface regressions: reject malformed inheritance,
# mixed comparisons, invalid reference/delegate assignments, local mismatches,
# narrowing conversions, and incomplete interface contracts before IR emission.
set(_new_diag_cases
  cyclic_inheritance
  mixed_comparison
  unrelated_reference_assignment
  delegate_invalid_assignment
  local_assignment_type_mismatch
  float_to_int_narrowing
  integer_narrowing
  interface_missing_method
  interface_bad_signature
  unrelated_argument_type
  call_not_callable
  expression_nesting_depth
  return_call_type_mismatch
  await_type_conversion
  ctor_interface_arg_mismatch
  call_interface_arg_mismatch
  abstract_not_implemented
  abstract_instantiation
  expr_tree_untranslatable
  async_call_without_await)
foreach(_case ${_new_diag_cases})
  set(_diag_extra_args "")
  if(_case STREQUAL cyclic_inheritance)
    set(_diag_regex "\\[S0002\\] circular inheritance detected involving 'B'")
  elseif(_case STREQUAL expr_tree_untranslatable)
    set(_diag_extra_args "-DZANC_ARGS=--auto-stdlib")
    set(_diag_regex "\\[E3103\\] expression tree lambda: outer variables cannot be captured")
  elseif(_case STREQUAL ctor_interface_arg_mismatch)
    set(_diag_regex "\\[E2018\\] no constructor of 'CategoryDao' takes 1 argument\\(s\\)")
  elseif(_case STREQUAL call_interface_arg_mismatch)
    set(_diag_regex "\\[S0114\\] no matching overload for 'Take' with 1 argument\\(s\\)")
  elseif(_case STREQUAL mixed_comparison)
    set(_diag_regex "\\[S0116\\] relational comparison requires numeric or pointer operands")
  elseif(_case STREQUAL unrelated_reference_assignment)
    set(_diag_regex "\\[S0110\\] cannot assign value of type 'B' to variable 'a' of type 'A'")
  elseif(_case STREQUAL delegate_invalid_assignment)
    set(_diag_regex "\\[S0110\\] cannot assign value of type 'int' to variable 'h' of type 'Handler'")
  elseif(_case STREQUAL local_assignment_type_mismatch)
    set(_diag_regex "\\[S0110\\] cannot assign value of type 'string' to target of type 'int'")
  elseif(_case STREQUAL return_call_type_mismatch)
    set(_diag_regex "\\[S0111\\] cannot return value of type 'string' from method returning 'int'")
  elseif(_case STREQUAL await_type_conversion)
    set(_diag_regex "\\[S0110\\] cannot assign value of type 'long' to variable 's' of type 'Box'")
  elseif(_case STREQUAL unrelated_argument_type)
    set(_diag_regex "\\[S0114\\] no matching overload for 'Paint' with 1 argument\\(s\\)")
  elseif(_case STREQUAL call_not_callable)
    set(_diag_regex "\\[S0115\\] value of type 'int' is not callable")
  elseif(_case STREQUAL expression_nesting_depth)
    set(_diag_regex "\\[P0046\\] expression nesting depth limit exceeded")
  elseif(_case STREQUAL interface_missing_method OR
         _case STREQUAL interface_bad_signature)
    set(_diag_regex "does not implement interface method")
  elseif(_case STREQUAL abstract_not_implemented)
    set(_diag_regex "does not implement abstract method")
  elseif(_case STREQUAL abstract_instantiation)
    set(_diag_regex "\\[S0119\\] cannot instantiate abstract type or interface 'Shape'")
  elseif(_case STREQUAL async_call_without_await)
    set(_diag_regex "\\[E2116\\] async call returns 'Task<int>' but 'int' was expected; missing 'await'")
  else()
    set(_diag_regex "\\[S0110\\] cannot assign value of type '(double|int)' to variable")
  endif()
  add_test(NAME diag_${_case}
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/${_case}.zan
      ${_diag_extra_args}
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_${_case}${_exe_ext}
      "-DEXPECT_REGEX=${_diag_regex}"
      -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
  set_tests_properties(diag_${_case} PROPERTIES TIMEOUT 60)
endforeach()

set(_stage2_runtime_error_cases
    cast_invalid_downcast checked_overflow div_zero
    list_removeat_oob list_insert_oob member_list_field_oob
    substring_start_oob substring_window_oob span_window_oob span_negative_length)
foreach(_runtime_case IN ITEMS
    array_oob
    checked_overflow
    div_zero
    negative_array_length
    list_removeat_oob
    list_insert_oob
    member_list_field_oob
    substring_start_oob
    substring_window_oob
    span_window_oob
    span_negative_length
    member_array_field_oob
    cast_invalid_downcast)
  set(_runtime_exit 70)
  if(_runtime_case STREQUAL list_removeat_oob OR
     _runtime_case STREQUAL list_insert_oob OR
     _runtime_case STREQUAL member_list_field_oob)
    set(_runtime_regex "list index out of bounds")
  elseif(_runtime_case STREQUAL checked_overflow)
    set(_runtime_regex "integer overflow in checked operation")
  elseif(_runtime_case STREQUAL div_zero)
    set(_runtime_regex "division by zero")
  elseif(_runtime_case STREQUAL negative_array_length)
    set(_runtime_regex "negative array length")
  elseif(_runtime_case STREQUAL span_window_oob)
    set(_runtime_regex "span range out of bounds")
  elseif(_runtime_case STREQUAL span_negative_length)
    set(_runtime_regex "negative span length")
  elseif(_runtime_case STREQUAL substring_start_oob)
    set(_runtime_regex "substring index out of bounds")
  elseif(_runtime_case STREQUAL substring_window_oob)
    set(_runtime_regex "substring range out of bounds")
  elseif(_runtime_case STREQUAL cast_invalid_downcast)
    # B-ID163③: out-of-try invalid downcast throws InvalidCastException and
    # terminates as an unhandled exception (exit 1, not the guard-hard 70).
    set(_runtime_regex "InvalidCastException")
    set(_runtime_exit 1)
  else()
    set(_runtime_regex "array index out of bounds")
  endif()
  set(_runtime_error_args
    "-DSRC=${CMAKE_SOURCE_DIR}/tests/runtime/${_runtime_case}.zan"
    "-DEXPECT_REGEX=${_runtime_regex}"
    "-DEXPECT_EXIT=${_runtime_exit}"
    -P "${CMAKE_SOURCE_DIR}/tests/run_runtime_error.cmake")
  add_test(NAME runtime_${_runtime_case}
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler}
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/runtime_${_runtime_case}${_exe_ext}
      ${_runtime_error_args})
  set_tests_properties(runtime_${_runtime_case} PROPERTIES TIMEOUT 60)
  if(_stage2_conformance AND _runtime_case IN_LIST _stage2_runtime_error_cases)
    add_test(NAME runtime_${_runtime_case}_stage2
      COMMAND ${CMAKE_COMMAND}
        "-DZANC=${_zanc2_stage2_exe}"
        "-DOUT_EXE=${CMAKE_BINARY_DIR}/cases/runtime_${_runtime_case}_stage2${_exe_ext}"
        ${_runtime_error_args})
    set_tests_properties(runtime_${_runtime_case}_stage2 PROPERTIES TIMEOUT 60 LABELS stage2)
  endif()
endforeach()

# --strict-runtime (audit D7-family): the flag must bake fail-fast into the
# binary itself — the same div-zero program exits 70 with NO ZAN_RT_HARD env
# var when compiled with the flag (STRICT=1 runs the harness without setting
# it), while the plain runtime_div_zero case above keeps pinning the env-var
# contract on the default (soft) build.
if(EXISTS "${CMAKE_SOURCE_DIR}/tests/runtime/strict_div_zero.zan")
  set(_strict_div_zero_args
    "-DSRC=${CMAKE_SOURCE_DIR}/tests/runtime/strict_div_zero.zan"
    "-DEXPECT_REGEX=division by zero"
    -DSTRICT=1
    -P "${CMAKE_SOURCE_DIR}/tests/run_runtime_error.cmake")
  add_test(NAME runtime_strict_div_zero
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler}
      "-DOUT_EXE=${CMAKE_BINARY_DIR}/cases/runtime_strict_div_zero${_exe_ext}"
      ${_strict_div_zero_args})
  set_tests_properties(runtime_strict_div_zero PROPERTIES TIMEOUT 60)
  if(_stage2_conformance)
    add_test(NAME runtime_strict_div_zero_stage2
      COMMAND ${CMAKE_COMMAND}
        "-DZANC=${_zanc2_stage2_exe}"
        "-DOUT_EXE=${CMAKE_BINARY_DIR}/cases/runtime_strict_div_zero_stage2${_exe_ext}"
        ${_strict_div_zero_args})
    set_tests_properties(runtime_strict_div_zero_stage2 PROPERTIES TIMEOUT 60 LABELS stage2)
  endif()
endif()

# ---- Golden compiler regression tests ----
# Freeze the lexer token stream and parse tree for a set of hermetic (stdlib-free)
# .zan inputs so any lexer/parser/AST regression is caught in CI on every
# platform. IR is verified structurally (required @symbol defines present)
# rather than by exact text, to stay robust across LLVM versions/targets.
# Regenerate goldens with: cmake -DZANC=<zanc> -P tests/golden/update_golden.cmake
set(_golden_dir ${CMAKE_SOURCE_DIR}/tests/golden)
file(GLOB _golden_cases RELATIVE ${_golden_dir}/cases ${_golden_dir}/cases/*.zan)
foreach(_case ${_golden_cases})
  string(REGEX REPLACE "\\.zan$" "" _gname ${_case})
  add_test(NAME golden_${_gname}_tokens COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler} -DMODE=tokens
    -DSRC=${_golden_dir}/cases/${_case}
    -DEXPECTED=${_golden_dir}/expected/${_gname}.tokens
    -DWORKDIR=${CMAKE_BINARY_DIR}
    -P ${_golden_dir}/run_golden.cmake)
  add_test(NAME golden_${_gname}_ast COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler} -DMODE=ast
    -DSRC=${_golden_dir}/cases/${_case}
    -DEXPECTED=${_golden_dir}/expected/${_gname}.ast
    -DWORKDIR=${CMAKE_BINARY_DIR}
    -P ${_golden_dir}/run_golden.cmake)
  if(EXISTS ${_golden_dir}/expected/${_gname}.ir-contains)
    add_test(NAME golden_${_gname}_ir COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler} -DMODE=ir
      -DSRC=${_golden_dir}/cases/${_case}
      -DEXPECTED=${_golden_dir}/expected/${_gname}.ir-contains
      -DWORKDIR=${CMAKE_BINARY_DIR}
      -P ${_golden_dir}/run_golden.cmake)
  endif()
endforeach()

if(ZAN_BUILD_STAGE0)
  add_executable(irgen_abi_test
    tests/abi/irgen_abi_test.c
    src/compiler_c/irgen_abi.c
    src/compiler_c/diag.c
    src/compiler_c/arena.c)
  target_include_directories(irgen_abi_test PRIVATE src/compiler_c src/common_c ${LLVM_INCLUDE_DIRS})
  target_compile_definitions(irgen_abi_test PRIVATE ${_llvm_defs_list})
  llvm_map_components_to_libnames(_abi_test_llvm_libs core analysis)
  target_link_libraries(irgen_abi_test PRIVATE ${_abi_test_llvm_libs} ${LLVM_SYSTEM_LIBS})
  set_target_properties(irgen_abi_test PROPERTIES LINKER_LANGUAGE CXX
    RUNTIME_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}/cases")
  add_test(NAME abi_irgen_thunk COMMAND irgen_abi_test)
endif()

# ---- Struct-by-value FFI ABI: the C signature per target ----
# Cross targets only need the LLVM backends zanc already registers; nothing is
# linked, so these run everywhere the compiler builds.
foreach(_abi_target win-x64 linux-x64 linux-arm64 macos-arm64)
  add_test(NAME abi_signatures_${_abi_target} COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/abi/struct_abi.zan
    -DTARGET=${_abi_target}
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/abi/expected/${_abi_target}.decls
    -DWORKDIR=${CMAKE_BINARY_DIR}
    -P ${CMAKE_SOURCE_DIR}/tests/run_abi_case.cmake)
  set_tests_properties(abi_signatures_${_abi_target} PROPERTIES TIMEOUT 120)
endforeach()

# ---- Sub-`int` FFI promotion: signext / zeroext per target ----
# C promotes anything narrower than `int` at the boundary and leaves the work
# to the caller, so the shapes are pinned per target like the struct cases.
foreach(_abi_target win-x64 linux-x64 linux-arm64 macos-arm64)
  add_test(NAME abi_int_ext_${_abi_target} COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/abi/int_ext.zan
    -DTARGET=${_abi_target}
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/abi/expected/int-ext.decls
    -DWORKDIR=${CMAKE_BINARY_DIR}
    -P ${CMAKE_SOURCE_DIR}/tests/run_abi_case.cmake)
  set_tests_properties(abi_int_ext_${_abi_target} PROPERTIES TIMEOUT 120)
endforeach()

# ---- Bare-metal riscv32 (ESP32-C3): object emission ----
# Registered only when the linked LLVM carries the RISCV backend (same
# criterion as ZAN_HAVE_LLVM_RISCV above): mozbuild-style distributions omit
# it, so there the target errors cleanly and the test simply does not exist.
# Nothing is linked -- the check is the ELF32/RISC-V header of the object.
if("RISCV" IN_LIST LLVM_TARGETS_TO_BUILD)
  add_test(NAME cross_riscv32_object COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/riscv32/bare.zan
    -DOUT=${CMAKE_BINARY_DIR}/riscv32_bare.o
    -DWORKDIR=${CMAKE_BINARY_DIR}
    -P ${CMAKE_SOURCE_DIR}/tests/run_riscv32_object.cmake)
  set_tests_properties(cross_riscv32_object PROPERTIES TIMEOUT 120)
endif()

# ---- --publish string de-obfuscation: startup constructor registration ----
# The constructor that un-scrambles string literals must be registered the way
# the target's startup path actually walks, or a published binary prints pure
# garbage (ELF needs .init_array; llvm.global_ctors lowers to a dead legacy
# .ctors there). Nothing is linked, so these run wherever the compiler builds.
foreach(_obf_case linux-x64:init_array linux-arm64:init_array
                  win-x64:global_ctors macos-arm64:global_ctors)
  string(REPLACE ":" ";" _obf_parts ${_obf_case})
  list(GET _obf_parts 0 _obf_target)
  list(GET _obf_parts 1 _obf_kind)
  add_test(NAME publish_obf_ctor_${_obf_target} COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/publish/obf_ctor.zan
    -DTARGET=${_obf_target}
    -DKIND=${_obf_kind}
    -DWORKDIR=${CMAKE_BINARY_DIR}
    -P ${CMAKE_SOURCE_DIR}/tests/run_publish_obf_ctor.cmake)
  set_tests_properties(publish_obf_ctor_${_obf_target} PROPERTIES TIMEOUT 180)
endforeach()

if(WIN32)
  add_test(NAME conformance_publish_main_args COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/conformance/main_args.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/main_args.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_publish_main_args${_exe_ext}
    -P ${CMAKE_SOURCE_DIR}/tests/run_publish_main_args.cmake)
  set_tests_properties(conformance_publish_main_args PROPERTIES TIMEOUT 120
    LABELS "smoke;standard;full")
endif()

# ---- --publish over-release net (A52-5) ----
# --publish keeps the rc<=0 check of the ARC guard as a fail-soft net: the
# report prints once and execution continues (an over-release only leaks).
# This case pins the net's silence contract on a correct program -- including
# borrowed-extern traffic, where a release would read a non-refcount slot:
# exit 0, golden output intact, and no net report anywhere. Firing behavior
# (report + continue) is pinned by the hand-run injection probe in TASKS.md.
add_test(NAME conformance_arc_net_publish COMMAND ${CMAKE_COMMAND}
  -DZANC=${_zanc2_tool_compiler}
  -DSRC=${CMAKE_SOURCE_DIR}/tests/conformance/arc_net_publish.zan
  -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/arc_net_publish.out
  -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_arc_net_publish${_exe_ext}
  -P ${CMAKE_SOURCE_DIR}/tests/run_arcnet.cmake)
set_tests_properties(conformance_arc_net_publish PROPERTIES TIMEOUT 120)

# ---- publish shard closure completeness (B-ID49) ----
# A Gui design-doc program compiles with auto-stdlib and ZAN_SHARD=1 (SHARD=1),
# so --publish takes the SHARDED main path: its reflection metadata graph nests ~90 globals deep and
# the old 32-level closure-walk cap silently truncated nested travel globals'
# dependency walks, leaving a fragment referencing an undefined
# @__zan.refl.str.N (LLVM parse reject). Requires --auto-stdlib: without it
# the module stays below the shard threshold and the defect is not exercised.
add_test(NAME conformance_shard_deep_refl COMMAND ${CMAKE_COMMAND}
  -DZANC=${_zanc2_tool_compiler}
  -DSRC=${CMAKE_SOURCE_DIR}/tests/conformance/shard_deep_refl.zan
  -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/shard_deep_refl.out
  -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_shard_deep_refl${_exe_ext}
  -DWORKDIR=${CMAKE_BINARY_DIR}/test-out
  -DEXTRA_FLAGS=--auto-stdlib
  -DSHARD=1
  -P ${CMAKE_SOURCE_DIR}/tests/run_arcnet.cmake)
set_tests_properties(conformance_shard_deep_refl PROPERTIES TIMEOUT 240)

# A named structure field must reference its type, without nesting its definition.
add_test(NAME conformance_shard_struct_field COMMAND ${CMAKE_COMMAND}
  -DZANC=${_zanc2_tool_compiler}
  -DSRC=${CMAKE_SOURCE_DIR}/tests/conformance/shard_struct_field.zan
  -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/shard_struct_field.out
  -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_shard_struct_field${_exe_ext}
  -DWORKDIR=${CMAKE_BINARY_DIR}/test-out/shard-struct-field
  -P ${CMAKE_SOURCE_DIR}/tests/run_shard_struct_field.cmake)
set_tests_properties(conformance_shard_struct_field PROPERTIES TIMEOUT 180)

# ---- --embed deflate compression ----
# A 1200-byte repetitive asset bakes raw-deflate (embedres.c embed_maybe_compress)
# with the len sign bit set and decodes lazily on first read; a 96-byte one
# stays raw. The runner also fails the test if the asset's plaintext survives
# in the image, and runs the program from a directory without the assets so
# the reads exercise the embedded copies, not the disk fallback.
add_test(NAME conformance_embed_compress COMMAND ${CMAKE_COMMAND}
  -DZANC=${_zanc2_tool_compiler}
  -DSRC=${CMAKE_SOURCE_DIR}/tests/conformance/embed_compress.zan
  -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/embed_compress.out
  -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_embed_compress${_exe_ext}
  -DWORKDIR=${CMAKE_BINARY_DIR}
  -P ${CMAKE_SOURCE_DIR}/tests/run_embed_compress.cmake)
set_tests_properties(conformance_embed_compress PROPERTIES TIMEOUT 180)

add_test(NAME conformance_embed_rodata COMMAND ${CMAKE_COMMAND}
  -DZANC=${_zanc2_tool_compiler}
  -DSRC=${CMAKE_SOURCE_DIR}/tests/conformance/embed_rodata.zan
  -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_embed_rodata${_exe_ext}
  -DWORKDIR=${CMAKE_BINARY_DIR}/test-out
  -P ${CMAKE_SOURCE_DIR}/tests/run_embed_rodata.cmake)
set_tests_properties(conformance_embed_rodata PROPERTIES TIMEOUT 180)

add_test(NAME conformance_reflect_create_instance_pruning COMMAND ${CMAKE_COMMAND}
  -DZANC=${_zanc2_tool_compiler}
  -DSRC=${CMAKE_SOURCE_DIR}/tests/conformance/reflect_create_instance_pruning.zan
  -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_reflect_create_instance_pruning${_exe_ext}
  -DWORKDIR=${CMAKE_BINARY_DIR}/test-out
  -P ${CMAKE_SOURCE_DIR}/tests/run_reflect_create_instance_pruning.cmake)
set_tests_properties(conformance_reflect_create_instance_pruning PROPERTIES TIMEOUT 180)

add_test(NAME conformance_reflect_closed_dispatch_attr COMMAND ${CMAKE_COMMAND}
  -DZANC=${_zanc2_tool_compiler}
  -DSRC=${CMAKE_SOURCE_DIR}/tests/conformance/reflect_closed_dispatch_attr.zan
  -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_reflect_closed_dispatch_attr${_exe_ext}
  -DWORKDIR=${CMAKE_BINARY_DIR}/test-out
  -P ${CMAKE_SOURCE_DIR}/tests/run_reflect_closed_dispatch_attr.cmake)
set_tests_properties(conformance_reflect_closed_dispatch_attr PROPERTIES TIMEOUT 180)

add_test(NAME gui_aot_view_contract COMMAND ${CMAKE_COMMAND}
  -DZANC=${_zanc2_tool_compiler}
  -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/gui_aot_view/AotDemoForm.zan
  -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/gui_aot_view_contract${_exe_ext}
  -DWORKDIR=${CMAKE_BINARY_DIR}/test-out
  -DREPO_ROOT=${CMAKE_SOURCE_DIR}
  -P ${CMAKE_SOURCE_DIR}/tests/run_gui_aot_view.cmake)
set_tests_properties(gui_aot_view_contract PROPERTIES TIMEOUT 180)

add_test(NAME conformance_embed_first_read_concurrent COMMAND ${CMAKE_COMMAND}
  -DZANC=${_zanc2_tool_compiler}
  -DSRC=${CMAKE_SOURCE_DIR}/tests/conformance/embed_first_read_concurrent/Program.zan
  -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_embed_first_read_concurrent${_exe_ext}
  -DWORKDIR=${CMAKE_BINARY_DIR}/test-out
  -P ${CMAKE_SOURCE_DIR}/tests/run_embed_first_read_concurrent.cmake)
set_tests_properties(conformance_embed_first_read_concurrent PROPERTIES TIMEOUT 180)

# ---- publish-time design html auto-embed ----
# A project whose source carries the " : Form" window-class token gets its src/*.html
# discovered and encrypted into the publish image automatically (no
# --embed). The runner stages a mini project, fails if the design's
# plaintext survives in the exe, and runs it from a directory without
# src/ so the read exercises the embedded copy. An html under the skipped
# src/docs subtree must stay out (EmbeddedNames count).
add_test(NAME conformance_publish_design_embed COMMAND ${CMAKE_COMMAND}
  -DZANC=${_zanc2_tool_compiler}
  -DSRC=${CMAKE_SOURCE_DIR}/tests/conformance/publish_design_embed.zan
  -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/publish_design_embed.out
  -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_publish_design_embed${_exe_ext}
  -DWORKDIR=${CMAKE_BINARY_DIR}
  -P ${CMAKE_SOURCE_DIR}/tests/run_publish_design_embed.cmake)
set_tests_properties(conformance_publish_design_embed PROPERTIES TIMEOUT 180)

# ---- Published-size budgets (docs/archive/embedded_runtime_assessment.md) ----
# A minimal --publish build must stay small: a reintroduced fixed static
# table or a cross link that lost --gc-sections trips these. Ceilings are
# ~1.5x the measured baselines (host win-x64 publish: text 44.3 KB / file
# 89 KB; linux-x64 cross publish: text 60.5 KB / file 73 KB) so LLVM-version
# drift does not false-fail; raise a budget only alongside the doc.
set(_size_src ${CMAKE_SOURCE_DIR}/tests/size/hello_budget.zan)
set(_size_dir ${CMAKE_BINARY_DIR}/size_budget)
file(MAKE_DIRECTORY ${_size_dir})
set(_size_tool "")
if(LLVM_TOOLS_BINARY_DIR AND EXISTS ${LLVM_TOOLS_BINARY_DIR}/llvm-size${CMAKE_EXECUTABLE_SUFFIX})
  set(_size_tool ${LLVM_TOOLS_BINARY_DIR}/llvm-size${CMAKE_EXECUTABLE_SUFFIX})
endif()
if(_size_tool)
  add_test(NAME size_budget_publish_host COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler} -DSRC=${_size_src}
    -DOUT=${_size_dir}/hello_host
    -DSIZE_TOOL=${_size_tool}
    -DMAX_TEXT=300000 -DMAX_FILE=368000
    -DWORKDIR=${_size_dir}
    -P ${CMAKE_SOURCE_DIR}/tests/run_size_budget.cmake)
  set_tests_properties(size_budget_publish_host PROPERTIES TIMEOUT 240 LABELS "full;standard;smoke")
  add_test(NAME size_budget_publish_linux_x64 COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler} -DSRC=${_size_src}
    -DOUT=${_size_dir}/hello_linux_x64
    -DTARGET=linux-x64
    -DSIZE_TOOL=${_size_tool}
    -DMAX_TEXT=284000 -DMAX_FILE=332000
    -DWORKDIR=${_size_dir}
    -P ${CMAKE_SOURCE_DIR}/tests/run_size_budget.cmake)
  set_tests_properties(size_budget_publish_linux_x64 PROPERTIES TIMEOUT 240 LABELS "full;standard;smoke")
  # macOS default (non-publish) build: ld64 links whole runtime objects, so
  # hello was 176 KB until the host link got -dead_strip and main stopped
  # calling zan_co_sched_init when nothing async is reachable (now ~58 KB,
  # __text ~13 KB). The forbidden symbols are the M:N scheduler and timer
  # dispatch: either one back in a hello means an always-on reference
  # regressed, even when the page-rounded file size does not move.
  if(APPLE AND EXISTS ${LLVM_TOOLS_BINARY_DIR}/llvm-nm)
    add_test(NAME size_budget_dev_macos COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler} -DSRC=${_size_src}
      -DOUT=${_size_dir}/hello_dev_macos
      -DPUBLISH=OFF
      -DSIZE_TOOL=${_size_tool}
      -DNM_TOOL=${LLVM_TOOLS_BINARY_DIR}/llvm-nm
      "-DFORBID_SYMBOLS=_co_worker\;_io_poll_shard_ex\;_zan_timer_dispatch_due"
      -DMAX_TEXT=24000 -DMAX_FILE=90000
      -DWORKDIR=${_size_dir}
      -P ${CMAKE_SOURCE_DIR}/tests/run_size_budget.cmake)
    set_tests_properties(size_budget_dev_macos PROPERTIES TIMEOUT 240 LABELS "full;standard;smoke")
  endif()
else()
  message(STATUS "llvm-size not found beside LLVM; published-size budget tests skipped")
endif()

foreach(_failure_case parser pipeline early shard)
  add_test(NAME compiler_failure_protocol_${_failure_case}
    COMMAND ${CMAKE_COMMAND} -DZANC=${_zanc2_tool_compiler}
      -DWORK=${CMAKE_BINARY_DIR}/cases/compiler_failure_protocol_${_failure_case}
      -DCASE=${_failure_case}
      -P ${CMAKE_SOURCE_DIR}/tests/run_compiler_failure_protocol.cmake)
  set_tests_properties(compiler_failure_protocol_${_failure_case} PROPERTIES
    TIMEOUT 120 LABELS "full;standard;smoke")
endforeach()

add_test(NAME policy_release_quality_gate
  COMMAND ${CMAKE_COMMAND}
    -DGATE=${CMAKE_SOURCE_DIR}/scripts/release_quality_gate.cmake
    -DTEST_DIR=${CMAKE_BINARY_DIR}/test-out/release-gate-fixture
    -P ${CMAKE_SOURCE_DIR}/tests/release_quality_gate_test.cmake)
set_tests_properties(policy_release_quality_gate PROPERTIES
  TIMEOUT 60 LABELS "full;standard;smoke")

# ---- DAP integration test (real gdb-backed debug session) ----
add_executable(dap_integration_test
    tests/dap/dap_integration_test.c
)
set_target_properties(dap_integration_test PROPERTIES
    C_STANDARD 11
    C_STANDARD_REQUIRED YES
)
if(WIN32)
    target_compile_definitions(dap_integration_test PRIVATE _CRT_SECURE_NO_WARNINGS)
endif()
# The debug target is compiled with `zanc -g` at build time (same custom
# command pattern as zanfmt) so the harness runs directly as the ctest
# command and can propagate its skip code.
set(_dap_dbg ${CMAKE_BINARY_DIR}/dbgtarget${_exe_ext})
add_custom_command(OUTPUT ${_dap_dbg}
    COMMAND "${_zanc2_tool_compiler}" ${CMAKE_SOURCE_DIR}/tests/dap/dbgtarget.zan
            -g --auto-stdlib ${_zanc2_tool_rt_flags} -o ${_dap_dbg}
    DEPENDS ${_zanc2_tool_rt_deps} ${CMAKE_SOURCE_DIR}/tests/dap/dbgtarget.zan)
# The target cannot be called `dbgtarget`: on platforms with no executable
# suffix that collides with the custom command's output file (see the zanfmt
# comment above).
add_custom_target(dap_debug_target ALL DEPENDS ${_dap_dbg})
if(_zanc2_tool_target_deps)
  add_dependencies(dap_debug_target ${_zanc2_tool_target_deps})
endif()
# Second target for the pause / hit-count / logpoint scenarios: one function
# burns CPU for a few seconds so `pause` has a real window, and a loop with a
# known crossing count anchors the hit-count assertion.
set(_dap_burn ${CMAKE_BINARY_DIR}/dbgtarget_burn${_exe_ext})
add_custom_command(OUTPUT ${_dap_burn}
    COMMAND "${_zanc2_tool_compiler}" ${CMAKE_SOURCE_DIR}/tests/dap/dbgtarget_burn.zan
            -g --auto-stdlib ${_zanc2_tool_rt_flags} -o ${_dap_burn}
    DEPENDS ${_zanc2_tool_rt_deps} ${CMAKE_SOURCE_DIR}/tests/dap/dbgtarget_burn.zan)
add_custom_target(dap_debug_burn_target ALL DEPENDS ${_dap_burn})
if(_zanc2_tool_target_deps)
  add_dependencies(dap_debug_burn_target ${_zanc2_tool_target_deps})
endif()
# The harness FAILS unless a real gdb debug session happens; environments
# without gdb must opt out via ZAN_ALLOW_SKIP_DAP=1, which exits 77. CTest
# then reports the run as "skipped" (not "passed") via SKIP_RETURN_CODE.
add_test(NAME dap_integration
  COMMAND dap_integration_test ${_zan_dap_exe} ${_dap_dbg}
                              ${CMAKE_SOURCE_DIR}/tests/dap/dbgtarget.zan
                              ${_dap_burn}
                              ${CMAKE_SOURCE_DIR}/tests/dap/dbgtarget_burn.zan)
set_tests_properties(dap_integration PROPERTIES SKIP_RETURN_CODE 77 TIMEOUT 300)

# ---- LSP integration test (real zan-lsp over stdio; A5 UTF-16 positions) ----
add_executable(lsp_integration_test
    tests/lsp/lsp_integration_test.c
    src/common_c/json.c
)
target_include_directories(lsp_integration_test PRIVATE ${CMAKE_SOURCE_DIR})
set_target_properties(lsp_integration_test PROPERTIES
    C_STANDARD 11
    C_STANDARD_REQUIRED YES
)
if(WIN32)
    target_compile_definitions(lsp_integration_test PRIVATE _CRT_SECURE_NO_WARNINGS)
else()
    target_link_libraries(lsp_integration_test PRIVATE m)
endif()
add_test(NAME lsp_integration_utf16
  COMMAND lsp_integration_test ${_zan_lsp_exe})
find_package(Python3 COMPONENTS Interpreter QUIET)
if(Python3_Interpreter_FOUND)
  if(WIN32 AND CMAKE_SYSTEM_PROCESSOR MATCHES "^(AMD64|amd64|x86_64|x64)$")
    find_program(ZAN_DISPATCH_CLANG NAMES clang
      HINTS "${LLVM_TOOLS_BINARY_DIR}" "${LLVM_DIR}/../../../bin")
    find_program(ZAN_DISPATCH_LLD NAMES ld.lld
      HINTS "${LLVM_TOOLS_BINARY_DIR}" "${LLVM_DIR}/../../../bin")
    if(ZAN_DISPATCH_CLANG AND ZAN_DISPATCH_LLD)
      foreach(_dispatch_case await_extern_dispatch socket_dispatch)
        add_test(NAME case_${_dispatch_case}
          COMMAND "${Python3_EXECUTABLE}" -I -B
            "${CMAKE_SOURCE_DIR}/tests/runtime/run_await_extern_dispatch.py" ${_dispatch_case}
            --zanc ${_zanc2_tool_compiler} --cc "${ZAN_RT_IO_CC}"
            --clang "${ZAN_DISPATCH_CLANG}" --lld "${ZAN_DISPATCH_LLD}"
            --out-exe "${CMAKE_BINARY_DIR}/cases/case_${_dispatch_case}${_exe_ext}")
        set_tests_properties(case_${_dispatch_case} PROPERTIES TIMEOUT 160 LABELS "standard;runtime")
      endforeach()
    endif()
  endif()
  if(WIN32 AND CMAKE_SIZEOF_VOID_P EQUAL 8)
    find_program(ZAN_SHARD_GC_CLANG NAMES clang
      HINTS "${LLVM_TOOLS_BINARY_DIR}" "${LLVM_DIR}/../../../bin")
    find_program(ZAN_SHARD_GC_NM NAMES llvm-nm
      HINTS "${LLVM_TOOLS_BINARY_DIR}" "${LLVM_DIR}/../../../bin")
    if(ZAN_SHARD_GC_CLANG AND ZAN_SHARD_GC_NM)
      get_filename_component(_shard_gc_tools "${ZAN_SHARD_GC_NM}" DIRECTORY)
      add_test(NAME conformance_shard_function_sections
        COMMAND ${Python3_EXECUTABLE} -I -B -X utf8
          ${CMAKE_SOURCE_DIR}/tests/test_shard_function_sections.py
          --zanc ${_zanc2_tool_compiler} --cc ${ZAN_SHARD_GC_CLANG}
          --llvm-tools ${_shard_gc_tools}
          --out ${CMAKE_BINARY_DIR}/cases/conf_shard_function_sections${_exe_ext}
          --log ${CMAKE_BINARY_DIR}/test-out/shard-function-sections.log)
      set_tests_properties(conformance_shard_function_sections PROPERTIES
        TIMEOUT 180 LABELS "compiler;publish;size")
    endif()
  endif()
  add_test(NAME publish_dead_hook_ir
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/conformance/publish_dead_hook.zan
      -DWORKDIR=${CMAKE_SOURCE_DIR}
      -P ${CMAKE_SOURCE_DIR}/tests/run_publish_dead_hook_ir.cmake)
  set_tests_properties(publish_dead_hook_ir PROPERTIES TIMEOUT 120)
  add_test(NAME publish_extern_instance_origins_ir
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
      -P ${CMAKE_SOURCE_DIR}/tests/run_publish_extern_instance_origins_ir.cmake)
  set_tests_properties(publish_extern_instance_origins_ir PROPERTIES TIMEOUT 120)
  foreach(_hook_case publish_reflect_metadata_hook publish_interface_candidates)
    add_test(NAME ${_hook_case}_ir
      COMMAND ${CMAKE_COMMAND}
        -DZANC=${_zanc2_tool_compiler}
        -DSRC=${CMAKE_SOURCE_DIR}/tests/conformance/${_hook_case}.zan
        -DWORKDIR=${CMAKE_SOURCE_DIR}
        -P ${CMAKE_SOURCE_DIR}/tests/run_publish_dead_hook_ir.cmake)
    set_tests_properties(${_hook_case}_ir PROPERTIES TIMEOUT 120)
  endforeach()
  add_test(NAME publish_reflect_ctor_demand_ir
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/conformance/publish_reflect_ctor_demand_metadata.zan
      -DWORKDIR=${CMAKE_SOURCE_DIR}
      -P ${CMAKE_SOURCE_DIR}/tests/run_publish_reflect_ctor_demand_ir.cmake)
  set_tests_properties(publish_reflect_ctor_demand_ir PROPERTIES TIMEOUT 120)
  add_test(NAME publish_reflect_invoke_demand_ir
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
      -P ${CMAKE_SOURCE_DIR}/tests/run_publish_reflect_invoke_demand_ir.cmake)
  set_tests_properties(publish_reflect_invoke_demand_ir PROPERTIES TIMEOUT 120)
  add_test(NAME publish_reflect_signature_demand_ir
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
      -P ${CMAKE_SOURCE_DIR}/tests/run_publish_reflect_signature_demand_ir.cmake)
  set_tests_properties(publish_reflect_signature_demand_ir PROPERTIES TIMEOUT 120)
  add_test(NAME publish_virtual_slot_demand_ir
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
      -P ${CMAKE_SOURCE_DIR}/tests/run_publish_virtual_slot_demand_ir.cmake)
  set_tests_properties(publish_virtual_slot_demand_ir PROPERTIES TIMEOUT 120)
  # Physical compact reflection ABI is a zanc2 contract (ReflectCodegen.Compact.zan).
  add_test(NAME publish_reflect_compact_ir
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
      -DOUT_DIR=${CMAKE_BINARY_DIR}/test-out
      -P ${CMAKE_SOURCE_DIR}/tests/run_publish_reflect_compact_ir.cmake)
  set_tests_properties(publish_reflect_compact_ir PROPERTIES TIMEOUT 120)
  add_test(NAME publish_static_init_demand_ir
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
      -P ${CMAKE_SOURCE_DIR}/tests/run_publish_static_init_demand_ir.cmake)
  set_tests_properties(publish_static_init_demand_ir PROPERTIES TIMEOUT 120)
  add_test(NAME gui_optional_features_ir
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
      -P ${CMAKE_SOURCE_DIR}/tests/run_gui_optional_features_ir.cmake)
  set_tests_properties(gui_optional_features_ir PROPERTIES TIMEOUT 480)
  # S3（docs/ZAN_STANDARD.md §1）：zanc --emit-deps 记下真实依赖，scripts/affected.py
  # 据此把改动文件映射到用例（det 孪生跳过、原生源码只报不猜、超预算不给命令）。
  add_test(NAME affected_selection
    COMMAND ${Python3_EXECUTABLE} -I -B -X utf8 ${CMAKE_SOURCE_DIR}/tests/test_affected.py
      --zanc ${_zanc2_tool_compiler} --root ${CMAKE_SOURCE_DIR}
      --work ${CMAKE_BINARY_DIR}/test-out/affected)
  set_tests_properties(affected_selection PROPERTIES TIMEOUT 300)
  # S5（docs/ZAN_STANDARD.md §1）：原生 zan-check（src/check/ZanCheck.zan）——编译
  # 诊断 + 泄漏门禁（+ ui/replay 占位）合成单份 JSON 报告，含超时路径。
  add_test(NAME zan_check_report
    COMMAND ${Python3_EXECUTABLE} -I -B -X utf8 ${CMAKE_SOURCE_DIR}/tests/test_zan_check.py
      --zanc ${_zanc2_tool_compiler} --root ${CMAKE_SOURCE_DIR}
      --exe ${CMAKE_BINARY_DIR}/zan-check${_exe_ext} --drivers ${CMAKE_BINARY_DIR})
  set_tests_properties(zan_check_report PROPERTIES TIMEOUT 600)
  # S2（docs/ZAN_STANDARD.md §1）：zanc --query——分配、捕获、可能抛出、能力、调用者。
  add_test(NAME query_symbol_facts
    COMMAND ${Python3_EXECUTABLE} -I -B -X utf8 ${CMAKE_SOURCE_DIR}/tests/test_query.py
      --zanc ${_zanc2_tool_compiler} --root ${CMAKE_SOURCE_DIR})
  set_tests_properties(query_symbol_facts PROPERTIES TIMEOUT 300)
  # docs/BUILD_CACHE.md 阶段 1：LLVM 后端记忆化——重复构建两表命中且产物逐字节相同，
  # 关闭开关/改源码/改 -O/坏条目/切分代码生成都不返回陈旧目标码。
  add_test(NAME build_cache_memo
    COMMAND ${Python3_EXECUTABLE} -I -B -X utf8 ${CMAKE_SOURCE_DIR}/tests/test_build_cache.py
      --zanc ${_zanc2_tool_compiler} --work ${CMAKE_BINARY_DIR}/test-out/build-cache)
  set_tests_properties(build_cache_memo PROPERTIES TIMEOUT 300)
  # S1（docs/ZAN_STANDARD.md §1）：拼写建议（E2085/E2084/E1005）与
  # '=' → '=='（E2073）的 fix-it 应用回源码后必须能编译；同样近的两个候选不给补丁。
  add_test(NAME diag_fixits_apply
    COMMAND ${Python3_EXECUTABLE} -I -B -X utf8 ${CMAKE_SOURCE_DIR}/tests/test_diag_fixits.py
      --zanc ${_zanc2_tool_compiler} --root ${CMAKE_SOURCE_DIR}
      --work ${CMAKE_BINARY_DIR}/test-out/diag-fixits)
  set_tests_properties(diag_fixits_apply PROPERTIES TIMEOUT 600)
  # S20（docs/ZAN_STANDARD.md §5）：窗体同名 .html 里写错的处理器名/绑定路径/挂载字段
  # 编译期报在属性值上（E2112/E2113/E2114）并给补丁；应用后通过，--embed 的标记同样配对。
  add_test(NAME markup_check_compile
    COMMAND ${Python3_EXECUTABLE} -I -B -X utf8 ${CMAKE_SOURCE_DIR}/tests/test_markup_check.py
      --zanc ${_zanc2_tool_compiler} --root ${CMAKE_SOURCE_DIR}
      --work ${CMAKE_BINARY_DIR}/test-out/markup-check)
  set_tests_properties(markup_check_compile PROPERTIES TIMEOUT 600)
  # P2 验收（ZAN_STANDARD §8）：从 GUI 模板生成工程后通过 zan-check
  # 的 ui 步（S22，三档 DPI）。每个模板编两次，约一小时，只进 full 档。
  add_test(NAME template_ui_check
    COMMAND ${Python3_EXECUTABLE} -I -B -X utf8 ${CMAKE_SOURCE_DIR}/tests/test_templates_check.py
      --family gui
      --zanc ${_zanc2_tool_compiler} --check ${CMAKE_BINARY_DIR}/zan-check${_exe_ext}
      --drivers ${CMAKE_BINARY_DIR} --root ${CMAKE_SOURCE_DIR}
      --work ${CMAKE_BINARY_DIR}/test-out/template-ui)
  set_tests_properties(template_ui_check PROPERTIES TIMEOUT 7200 LABELS "full")
  # P3 验收（ZAN_STANDARD §8）：全部 templates/game 带回放回归用例（replays/*.replay），
  # zan-check replay 步重放一致、机器人模糊（3 种子 × 2000 帧）不违反 [Invariant]。
  add_test(NAME template_game_replay
    COMMAND ${Python3_EXECUTABLE} -I -B -X utf8 ${CMAKE_SOURCE_DIR}/tests/test_templates_check.py
      --family game
      --zanc ${_zanc2_tool_compiler} --check ${CMAKE_BINARY_DIR}/zan-check${_exe_ext}
      --drivers ${CMAKE_BINARY_DIR} --root ${CMAKE_SOURCE_DIR}
      --work ${CMAKE_BINARY_DIR}/test-out/template-replay)
  set_tests_properties(template_game_replay PROPERTIES TIMEOUT 7200 LABELS "full")
  # S21（docs/ZAN_STANDARD.md §5）：启用了 UiDriver 的 GUI 程序（模板默认启用）在
  # ZAN_UI_DUMP=<文件> 下首帧后导出语义树（角色/名字/文本/值/勾选/enabled/区间）并退出。
  add_test(NAME gui_ui_dump_semantic_tree
    COMMAND ${Python3_EXECUTABLE} -I -B -X utf8 ${CMAKE_SOURCE_DIR}/tests/test_ui_dump.py
      --zanc ${_zanc2_tool_compiler} --root ${CMAKE_SOURCE_DIR} --drivers ${CMAKE_BINARY_DIR}
      --work ${CMAKE_BINARY_DIR}/test-out/ui-dump)
  set_tests_properties(gui_ui_dump_semantic_tree PROPERTIES TIMEOUT 600)
  add_test(NAME embed_resource_owner
    COMMAND ${Python3_EXECUTABLE} -I -B ${CMAKE_SOURCE_DIR}/tests/test_embed_resource_owner.py
      --zanc ${_zanc2_tool_compiler} --root ${CMAKE_SOURCE_DIR}
      --out ${CMAKE_BINARY_DIR}/cases/embed_resource_owner${_exe_ext}
      --work ${CMAKE_BINARY_DIR}/test-out/embed-resource-owner)
  set_tests_properties(embed_resource_owner PROPERTIES TIMEOUT 240)
  add_test(NAME reflection_constant_pool_publish
    COMMAND ${Python3_EXECUTABLE} -I -B ${CMAKE_SOURCE_DIR}/tests/test_refl_constant_pool.py
      --zanc ${_zanc2_tool_compiler}
      --src ${CMAKE_SOURCE_DIR}/tests/fixtures/refl_constant_pool.zan
      --work ${CMAKE_BINARY_DIR}/test-out/reflection-constant-pool)
  set_tests_properties(reflection_constant_pool_publish PROPERTIES TIMEOUT 240)
  add_test(NAME frame_log_parser
    COMMAND ${Python3_EXECUTABLE} -I -B -X utf8 ${CMAKE_SOURCE_DIR}/tests/test_frame_log_parser.py
      --output ${CMAKE_BINARY_DIR}/test-out/frame-log-parser)
  set_tests_properties(frame_log_parser PROPERTIES TIMEOUT 60 LABELS "gui;perf;parser")
  add_test(NAME ir_fingerprint_protocol
    COMMAND ${Python3_EXECUTABLE} -I ${CMAKE_SOURCE_DIR}/tests/test_normalize_ir.py -v)
  set_tests_properties(ir_fingerprint_protocol PROPERTIES TIMEOUT 30)
  add_test(NAME spec_anchors_protocol
    COMMAND ${Python3_EXECUTABLE} -I -B ${CMAKE_SOURCE_DIR}/tests/test_spec_anchors.py)
  set_tests_properties(spec_anchors_protocol PROPERTIES TIMEOUT 30)
  add_test(NAME cross_platform_matrix_protocol
    COMMAND ${Python3_EXECUTABLE} -I -B ${CMAKE_SOURCE_DIR}/tests/test_cross_platform_matrix.py)
  set_tests_properties(cross_platform_matrix_protocol PROPERTIES TIMEOUT 30)
  add_test(NAME fuzz_mutate_protocol
    COMMAND ${Python3_EXECUTABLE} -I -B ${CMAKE_SOURCE_DIR}/tests/test_fuzz_mutate.py)
  set_tests_properties(fuzz_mutate_protocol PROPERTIES TIMEOUT 30)
  add_test(NAME release_source_manifest_protocol
    COMMAND ${Python3_EXECUTABLE} -I -B ${CMAKE_SOURCE_DIR}/tests/test_release_source_manifest.py
      --gate ${CMAKE_SOURCE_DIR}/scripts/release_quality_gate.cmake
      --test-dir ${CMAKE_BINARY_DIR}/test-out/release-source-manifest-protocol
      --cmake ${CMAKE_COMMAND})
  set_tests_properties(release_source_manifest_protocol PROPERTIES TIMEOUT 120)
  add_test(NAME sdk_stage_contract
    COMMAND ${Python3_EXECUTABLE} -I -B ${CMAKE_SOURCE_DIR}/tests/test_sdk_stage.py)
  set_tests_properties(sdk_stage_contract PROPERTIES TIMEOUT 120)
  add_test(NAME lsp_diag_external_types
    COMMAND ${Python3_EXECUTABLE} -I ${CMAKE_SOURCE_DIR}/tests/lsp/run_lsp_diag_suppress_test.py
      --exe ${_zan_lsp_exe})
  set_tests_properties(lsp_diag_external_types PROPERTIES TIMEOUT 150)
  # S1（docs/ZAN_STANDARD.md §1）：编译器 fix-it 经 diagnostic.data 下发、codeAction
  # 给出 quickfix（标题取 "did you mean" 的建议名，WorkspaceEdit 精确替换）。
  add_test(NAME lsp_diag_fixit_quickfix
    COMMAND ${Python3_EXECUTABLE} -I ${CMAKE_SOURCE_DIR}/tests/lsp/run_lsp_fixit_test.py
      --exe ${_zan_lsp_exe})
  set_tests_properties(lsp_diag_fixit_quickfix PROPERTIES TIMEOUT 150)
endif()

# ---- zanfmt (lexer-backed code formatter reusing Zan.Compiler.{Base,Frontend}) ----
file(GLOB _zanfmt_srcs CONFIGURE_DEPENDS
    "${CMAKE_SOURCE_DIR}/src/fmt/*.zan"
    "${CMAKE_SOURCE_DIR}/src/compiler/Base/*.zan"
    "${CMAKE_SOURCE_DIR}/src/compiler/Frontend/*.zan"
)
list(SORT _zanfmt_srcs)
set(_zanfmt_exe ${CMAKE_BINARY_DIR}/zanfmt${_exe_ext})
add_custom_command(OUTPUT ${_zanfmt_exe}
    COMMAND "${_zanc2_tool_compiler}" ${_zanfmt_srcs}
            --auto-stdlib --stdlib-path "${CMAKE_SOURCE_DIR}/stdlib" ${_zanc2_tool_rt_flags} -O2 -o ${_zanfmt_exe}
    DEPENDS ${_zanc2_tool_rt_deps} ${_zanfmt_srcs}
    COMMENT "Building lexer-backed zanfmt from Zan source")
# The target cannot be called `zanfmt`: on platforms with no executable suffix
# that is also the name of the file the custom command writes, and Ninja then
# has two rules generating `zanfmt` ("multiple rules generate zanfmt", which
# stops generation before any target builds).
add_custom_target(zanfmt_tool ALL DEPENDS ${_zanfmt_exe})
if(_zanc2_tool_target_deps)
  add_dependencies(zanfmt_tool ${_zanc2_tool_target_deps})
endif()

add_test(NAME tool_zanfmt
  COMMAND ${CMAKE_COMMAND}
    -DZANFMT=${_zanfmt_exe}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/fmt/messy.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/fmt/messy.expected
    -DWORKFILE=${CMAKE_BINARY_DIR}/zanfmt_work.zan
    -P ${CMAKE_SOURCE_DIR}/tests/run_zanfmt.cmake)

add_test(NAME tool_zanfmt_tokens
  COMMAND ${CMAKE_COMMAND}
    -DZANFMT=${_zanfmt_exe}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/fmt/tokens.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/fmt/tokens.expected
    -DWORKFILE=${CMAKE_BINARY_DIR}/zanfmt_tokens_work.zan
    -P ${CMAKE_SOURCE_DIR}/tests/run_zanfmt.cmake)

# ---- zandoc (AST-backed documentation generator reusing Zan.Compiler.{Base,Frontend}) ----
file(GLOB _zandoc_srcs CONFIGURE_DEPENDS
    "${CMAKE_SOURCE_DIR}/src/doc/*.zan"
    "${CMAKE_SOURCE_DIR}/src/compiler/Base/*.zan"
    "${CMAKE_SOURCE_DIR}/src/compiler/Frontend/*.zan"
)
list(SORT _zandoc_srcs)
set(_zandoc_exe ${CMAKE_BINARY_DIR}/zandoc${_exe_ext})
add_custom_command(OUTPUT ${_zandoc_exe}
    COMMAND "${_zanc2_tool_compiler}" ${_zandoc_srcs}
            --auto-stdlib --stdlib-path "${CMAKE_SOURCE_DIR}/stdlib" ${_zanc2_tool_rt_flags} -O2 -o ${_zandoc_exe}
    DEPENDS ${_zanc2_tool_rt_deps} ${_zandoc_srcs}
    COMMENT "Building AST-backed zandoc from Zan source")
add_custom_target(zandoc_tool ALL DEPENDS ${_zandoc_exe})
if(_zanc2_tool_target_deps)
  add_dependencies(zandoc_tool ${_zanc2_tool_target_deps})
endif()

# ---- zan-check (S5 one-command check report reusing Zan.Compiler.{Base,Frontend}) ----
# 编译诊断（--diag=json）+ 运行期泄漏门禁合成单份 JSON 报告；随工具链发布，
# 不依赖 Python。契约用例 zan_check_report（tests/test_zan_check.py）。
file(GLOB _zancheck_srcs CONFIGURE_DEPENDS
    "${CMAKE_SOURCE_DIR}/src/check/*.zan"
    "${CMAKE_SOURCE_DIR}/src/compiler/Base/*.zan"
    "${CMAKE_SOURCE_DIR}/src/compiler/Frontend/*.zan"
)
list(SORT _zancheck_srcs)
set(_zancheck_exe ${CMAKE_BINARY_DIR}/zan-check${_exe_ext})
add_custom_command(OUTPUT ${_zancheck_exe}
    COMMAND "${_zanc2_tool_compiler}" ${_zancheck_srcs}
            --auto-stdlib --stdlib-path "${CMAKE_SOURCE_DIR}/stdlib" --package-project ${CMAKE_SOURCE_DIR} ${_zanc2_tool_rt_flags} -O2 -o ${_zancheck_exe}
    DEPENDS ${_zanc2_tool_rt_deps} ${_zancheck_srcs}
    COMMENT "Building AST-backed zan-check from Zan source")
add_custom_target(zancheck_tool ALL DEPENDS ${_zancheck_exe})
if(_zanc2_tool_target_deps)
  add_dependencies(zancheck_tool ${_zanc2_tool_target_deps})
endif()

# ---- GenIndex (project semantic index, written in Zan) ----
# The .zanmap index is what AI clients query instead of reading source, so its
# shape is a contract: this case pins route/entity/manifest fields against a
# trimmed, committed `--gen-meta` document.
add_test(NAME tool_genindex
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/index/genindex_case.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/index/genindex.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/tool_genindex${_exe_ext}
    "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/tools/shared/semantic_index/SemanticIndex.zan;${CMAKE_SOURCE_DIR}/tools/shared/semantic_index/IndexedField.zan"
    -DSTDLIB_STAMP=${_stdlib_stamp}
    "-DRUN_ARGS=${CMAKE_SOURCE_DIR}/tests/index/keys.meta.json;${CMAKE_BINARY_DIR}/genindex_out"
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
set_tests_properties(tool_genindex PROPERTIES TIMEOUT 120)

add_test(NAME tool_zandoc
  COMMAND ${CMAKE_COMMAND}
    -DZANDOC=${_zandoc_exe}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/doc/sample.zan
    -DEXPECTED_MD=${CMAKE_SOURCE_DIR}/tests/doc/sample.md
    -DEXPECTED_HTML=${CMAKE_SOURCE_DIR}/tests/doc/sample.html
    -DOUTFILE=${CMAKE_BINARY_DIR}/zandoc_out.md
    -P ${CMAKE_SOURCE_DIR}/tests/run_zandoc.cmake)

if(Python3_Interpreter_FOUND)
  add_test(NAME policy_diag_codes_sync
    COMMAND ${Python3_EXECUTABLE} -I -B ${CMAKE_SOURCE_DIR}/scripts/gen_diag_codes.py --check)
  set_tests_properties(policy_diag_codes_sync PROPERTIES TIMEOUT 30 LABELS "full;standard;smoke")
endif()

if(Python3_Interpreter_FOUND)
  add_test(NAME tool_mcp_process_governance
    COMMAND ${Python3_EXECUTABLE} -I -B ${CMAKE_SOURCE_DIR}/tests/mcp_process_governance.py
      --zanc ${_zanc2_tool_compiler}
      --exe ${CMAKE_BINARY_DIR}/cases/tool_mcp_process_governance${_exe_ext}
      --root ${CMAKE_SOURCE_DIR}
      --work ${CMAKE_BINARY_DIR}/test-out)
  set_tests_properties(tool_mcp_process_governance PROPERTIES TIMEOUT 180)

  add_test(NAME tool_zanc_diagnostics_jsonl
    COMMAND ${Python3_EXECUTABLE} -I -B ${CMAKE_SOURCE_DIR}/tests/run_zanc_diagnostics.py
      ${_zanc2_tool_compiler})
  set_tests_properties(tool_zanc_diagnostics_jsonl PROPERTIES TIMEOUT 120)

  add_test(NAME tool_zanc_semantic_refs
    COMMAND ${Python3_EXECUTABLE} -I -B ${CMAKE_SOURCE_DIR}/tests/run_zanc_semantic_refs.py
      --zanc ${_zanc2_tool_compiler})
  set_tests_properties(tool_zanc_semantic_refs PROPERTIES TIMEOUT 120)
endif()

# ---- ProcessSpawn (live-process pipe primitives, B-ID202) ----
# Exercises interactive pipes and exit status on Windows and POSIX.
add_test(NAME unit_process_spawn
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/unit/process_spawn_case.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/unit/process_spawn.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/unit_process_spawn${_exe_ext}
    -DSTDLIB_STAMP=${_stdlib_stamp}
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
set_tests_properties(unit_process_spawn PROPERTIES TIMEOUT 120)

# ---- Test tiers -------------------------------------------------------------
# The suite is thousands of tests because every conformance program is also
# built for determinism and leak checking; running all of it for a one-line
# change is minutes of waiting for nothing. Each test therefore carries a tier
# label so a run can be scoped to the work at hand:
#
#   ctest -L smoke      compiler gates only: goldens, diagnostics, ABI,
#                       runtimes, tools, GUI cases -- opt-in sanity check
#                       (bare runs are refused by scripts/test.ps1's
#                        hit-budget guard)
#   ctest -L standard   smoke + every conformance program + library emission
#                       -- release gate / CI only; do NOT run during routine dev
#   ctest -L full       everything, including the determinism and leakcheck
#                       twins and self-hosting -- final release gate / CI only
#                       (~10.6 CPU-hours measured)
#
# Counts drift as cases are added; `ctest -N -L <tier>` is the live number.
# Labels are derived from the test names so new tests are classified the moment
# they are added, without touching the add_test() calls above.
get_property(_all_tests DIRECTORY PROPERTY TESTS)
foreach(_t ${_all_tests})
  set(_labels "full")
  if(_t MATCHES "^(golden_|diag_|abi_|cross_|runtime_|tool_|policy_|unit_)" OR _t MATCHES "^conformance_gui_")
    list(APPEND _labels "standard" "smoke")
  elseif(_t MATCHES "^case_det_")
    # The determinism lens costs two compiles per case: full tier only.
  elseif(_t MATCHES "^(conformance_|emit_lib_|dap_|case_)")
    list(APPEND _labels "standard")
  endif()
  if(_stage2_conformance AND _t IN_LIST _stage2_conformance_tests)
    list(APPEND _labels stage2)
    if(ZAN_CTEST_STAGE2_CONFORMANCE AND _t IN_LIST _stage2_smoke_cases)
      list(APPEND _labels smoke)
    endif()
  endif()
  set_property(TEST ${_t} APPEND PROPERTY LABELS ${_labels})
  # A Gui conformance case opens a real window, and on a contended desktop a
  # pump can stop returning (observed: two 14-minute stalls on
  # conformance_gui_listview_scrollbar_drag -- idle process, live window,
  # no output). The globbed conformance cases above carry TIMEOUT 120, but the
  # Gui add_test() calls set none, so one such stall costs the whole run
  # instead of one failure. Bound them here, where gui names are matched.
  if(_t MATCHES "^conformance_gui_")
    get_test_property(${_t} TIMEOUT _t_timeout)
    if(NOT _t_timeout)
      set_tests_properties(${_t} PROPERTIES TIMEOUT 240)
    endif()
  endif()
  # Cases that drive the real desktop (tray icon, screen capture, UI
  # automation, mouse/keyboard, clipboard) contend for one machine-wide
  # resource, so they pass alone and fail at random under -j. One shared lock
  # serializes them against each other without serializing the suite.
  if(_t MATCHES "(win_tray|win_screen|win_automation|win_device|input_mouse|input_keyboard|input_background|clipboard)")
    set_property(TEST ${_t} APPEND PROPERTY RESOURCE_LOCK desktop)
  endif()
endforeach()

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
  set(_seed_core "${CMAKE_BINARY_DIR}/zanc2_seed_core${CMAKE_C_OUTPUT_EXTENSION}")
  add_custom_command(OUTPUT "${_seed_core}"
    COMMAND "${_zanc2_seed}" ${_zanc2_rt_core_srcs} -c -O2 -o "${_seed_core}"
    DEPENDS "${_zanc2_seed}" ${_zanc2_rt_core_srcs}
    VERBATIM)
  set(_bootstrap_compiler "${_zanc2_seed}")
  set(_bootstrap_flags --runtime-obj "${_seed_core}")
  set(_bootstrap_deps "${_zanc2_seed}" "${_seed_core}")
else()
  set(_bootstrap_compiler $<TARGET_FILE:zanc_stage0>)
  set(_bootstrap_deps zanc_stage0 zan_runtime_objs)
endif()
set(_zanc2_stdlib --auto-stdlib --stdlib-path "${CMAKE_SOURCE_DIR}/stdlib")
add_custom_command(OUTPUT "${_zanc2_exe}"
  COMMAND "${_bootstrap_compiler}" ${_zanc2_srcs} ${_zanc2_stdlib} ${_bootstrap_flags} -O2 -o "${_zanc2_exe}"
  DEPENDS zanc_host_toolchain ${_bootstrap_deps} ${_zanc2_srcs} ${_stdlib_srcs}
  COMMENT "Building pure-Zan compiler (zanc2)"
  VERBATIM)
add_custom_target(${_zanc2_tgt} ALL DEPENDS "${_zanc2_exe}")
set(_zanc2_rt_core_obj "${CMAKE_BINARY_DIR}/zanc2_zanrt_core${CMAKE_C_OUTPUT_EXTENSION}")
add_custom_command(OUTPUT "${_zanc2_rt_core_obj}"
  COMMAND "${_zanc2_exe}"
          ${_zanc2_rt_core_srcs}
          -c -O2 -o "${_zanc2_rt_core_obj}"
  DEPENDS ${_zanc2_tgt} "${_zanc2_exe}" ${_zanc2_rt_core_srcs}
  COMMENT "Building pure-Zan Core micro-runtime (zanc2_zanrt_core) via zanc2"
  VERBATIM)

if(WIN32)
  set(_selfhost_icon "${CMAKE_SOURCE_DIR}/assets/zan.ico")
  set(_selfhost_icon_args --icon "${_selfhost_icon}")
endif()
add_custom_command(OUTPUT "${_zanc2_stage2_exe}"
  COMMAND "${_zanc2_exe}"
          ${_zanc2_srcs}
          ${_zanc2_stdlib} --runtime-obj "${_zanc2_rt_core_obj}" ${_selfhost_icon_args}
          -O2 -o "${_zanc2_stage2_exe}"
  DEPENDS zanc_host_toolchain ${_zanc2_tgt} "${_zanc2_exe}" "${_zanc2_rt_core_obj}" ${_zanc2_srcs} ${_stdlib_srcs} ${_selfhost_icon}
  COMMENT "Self-hosting zanc2 -> zanc2_stage2"
  VERBATIM)

set(_zanc2_stage2_check "${CMAKE_BINARY_DIR}/zanc2_stage2.checked")
set(_zanc_promoted_exe "${CMAKE_BINARY_DIR}/zanc${CMAKE_EXECUTABLE_SUFFIX}")
# The promoted file is deliberately not a declared OUTPUT: with an empty
# executable suffix (macOS/Linux) "build/zanc" would collide with the phony
# custom target "zanc" ("ninja: multiple rules generate zanc").  The stamp
# rule copies whenever Stage2 changes; the zanc target re-copies (no-op when
# identical) so a deleted build/zanc is restored on the next build.
add_custom_command(OUTPUT "${_zanc2_stage2_check}"
  COMMAND "${_zanc2_stage2_exe}" --check-only ${_zanc2_stdlib} ${_zanc2_srcs}
  COMMAND ${CMAKE_COMMAND} -E copy_if_different "${_zanc2_stage2_exe}" "${_zanc_promoted_exe}"
  COMMAND ${CMAKE_COMMAND} -E touch "${_zanc2_stage2_check}"
  DEPENDS "${_zanc2_stage2_exe}" ${_zanc2_srcs} ${_stdlib_srcs}
  COMMENT "Checking compiler sources and promoting pure-Zan Stage2 as zanc"
  VERBATIM)
add_custom_target(${_zanc2_s2_tgt} ALL DEPENDS "${_zanc2_stage2_check}")
add_custom_target(zanc ALL
  COMMAND ${CMAKE_COMMAND} -E copy_if_different "${_zanc2_stage2_exe}" "${_zanc_promoted_exe}"
  DEPENDS ${_zanc2_s2_tgt} zanc_host_toolchain
  VERBATIM)

# ---- Self-host gates: stdout differential + byte-level fixed point ----
# The full tier includes both gates. Release CI also runs them explicitly
# on other tiers. The fixed point uses one identical runtime input throughout.
if(ZAN_CTEST_STAGE2_RUNTIME AND NOT ZAN_PYTHON_EXE)
  message(FATAL_ERROR "Python is required for the Stage2 verification gates")
endif()
if(ZAN_PYTHON_EXE)
  # NOTE: zanc / zanc2 / zanc2_stage2 are custom targets, not executable targets.
  if(ZAN_BUILD_STAGE0)
    add_test(NAME selfhost_diff_gate
      COMMAND ${ZAN_PYTHON_EXE} -I -B ${CMAKE_SOURCE_DIR}/scripts/zanc2_diff_gate.py
              --zanc $<TARGET_FILE:zanc_stage0>
              --zanc2 "${_zanc2_stage2_exe}"
              --runtime-obj "${_zanc2_rt_core_obj}"
              --work-dir ${CMAKE_BINARY_DIR}/test-out/zanc2_diff_gate/work
              --report ${CMAKE_BINARY_DIR}/test-out/zanc2_diff_gate/report.txt)
    set_tests_properties(selfhost_diff_gate PROPERTIES TIMEOUT 1800 LABELS "full;stage2")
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
    DEPENDS ${_zanc2_s2_tgt} "${_zanc2_stage2_exe}" ${ZAN_RT_TIMER_ZAN_SRCS} ${ZAN_RT_TIMER_BRIDGE_SRC} ${ZAN_RT_TIMER_DIAG_BRIDGE_SRC}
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
    COMMAND "${_zanc2_stage2_exe}" -c -Os --no-runtime-checks "${CMAKE_SOURCE_DIR}/src/runtime/rt_decimal.zan" -o "${_zanc2_rt_decimal}"
    DEPENDS ${_zanc2_s2_tgt} "${_zanc2_stage2_exe}" "${CMAKE_SOURCE_DIR}/src/runtime/rt_decimal.zan"
    COMMENT "Building Stage-2 pure-Zan decimal runtime (stage2_rt_test/zanrt_decimal)")

  add_custom_command(OUTPUT "${_zanc2_rt_embed}"
    COMMAND ${CMAKE_COMMAND} -E make_directory "${_zanc2_rt_dir}"
    COMMAND "${_zanc2_stage2_exe}" -c -O2 --no-runtime-checks "${CMAKE_SOURCE_DIR}/src/runtime/zan_embed_api.zan" -o "${_zanc2_rt_embed}"
    DEPENDS ${_zanc2_s2_tgt} "${_zanc2_stage2_exe}" "${CMAKE_SOURCE_DIR}/src/runtime/zan_embed_api.zan"
    COMMENT "Building Stage-2 pure-Zan embed API runtime (stage2_rt_test/zan_embed_api)")

  add_custom_command(OUTPUT "${_zanc2_rt_inflate}"
    COMMAND ${CMAKE_COMMAND} -E make_directory "${_zanc2_rt_dir}"
    COMMAND "${_zanc2_stage2_exe}" -c -O2 --no-runtime-checks "${CMAKE_SOURCE_DIR}/src/runtime/zan_inflate.zan" -o "${_zanc2_rt_inflate}"
    DEPENDS ${_zanc2_s2_tgt} "${_zanc2_stage2_exe}" "${CMAKE_SOURCE_DIR}/src/runtime/zan_inflate.zan"
    COMMENT "Building Stage-2 pure-Zan inflate runtime (stage2_rt_test/zan_inflate)")

  add_custom_command(OUTPUT "${_zanc2_rt_co}"
    COMMAND ${CMAKE_COMMAND} -E make_directory "${_zanc2_rt_dir}"
    COMMAND "${_zanc2_stage2_exe}" -c -O2 --no-runtime-checks "${CMAKE_SOURCE_DIR}/src/runtime/rt_co.zan" -o "${_zanc2_rt_co}"
    DEPENDS ${_zanc2_s2_tgt} "${_zanc2_stage2_exe}" "${CMAKE_SOURCE_DIR}/src/runtime/rt_co.zan"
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
  foreach(_tool_tgt IN ITEMS zan_lsp_tool zan_dap_tool zan_pm_tool zan_mvc_tool
                              dap_debug_target dap_debug_burn_target
                              zanfmt_tool zandoc_tool zancheck_tool)
    if(TARGET ${_tool_tgt})
      add_dependencies(${_tool_tgt} ${_zanc2_s2_tgt})
    endif()
  endforeach()
endif()

