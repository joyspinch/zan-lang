# ---- Self-contained linking toolchain (Windows) ----
# Bundle a small GNU ld + the redistributable MinGW-w64 runtime next to zanc so
# that `zanc app.zan -o app.exe` needs only zan: no external clang / gcc / MSVC /
# Windows SDK. Objects are emitted with the x86_64-w64-windows-gnu ABI and linked
# in-process against this bundle (see src/compiler/Driver/NativeLinker.zan). If the bundle is
# absent at runtime, zanc falls back to a system clang targeting the same ABI.
if(WIN32)
    option(ZAN_BUNDLE_TOOLCHAIN "Bundle GNU ld + MinGW runtime next to zanc" ON)
    if(ZAN_BUNDLE_TOOLCHAIN)
        find_program(ZAN_LLD_EXECUTABLE NAMES ld.lld.exe ld.lld lld.exe lld
            HINTS "${LLVM_TOOLS_BINARY_DIR}" "${LLVM_DIR}/../../../bin")
        find_program(ZAN_LLVM_AR_EXECUTABLE NAMES llvm-ar.exe llvm-ar
            HINTS "${LLVM_TOOLS_BINARY_DIR}" "${LLVM_DIR}/../../../bin")
        function(zan_bundle_llvm_tool name source)
            if(NOT source)
                return()
            endif()
            set(output "${CMAKE_BINARY_DIR}/${name}.exe")
            add_custom_command(OUTPUT "${output}"
                COMMAND ${_promote_file} "${source}" "${output}"
                DEPENDS "${source}" ${_publisher_dep}
                VERBATIM)
            set(_bundled_llvm_tools ${_bundled_llvm_tools} "${output}" PARENT_SCOPE)
        endfunction()
        set(_bundled_llvm_tools)
        zan_bundle_llvm_tool(ld.lld "${ZAN_LLD_EXECUTABLE}")
        zan_bundle_llvm_tool(llvm-ar "${ZAN_LLVM_AR_EXECUTABLE}")
        if(_bundled_llvm_tools)
            add_custom_target(bundled_llvm_tools DEPENDS ${_bundled_llvm_tools})
        endif()
        add_custom_target(zanc_host_toolchain ALL
            COMMAND ${CMAKE_COMMAND}
                    -DMINGW_ROOT=${_zan_mingw_root}
                    -DDEST=${CMAKE_BINARY_DIR}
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

# ---- Linux cross-compilation sysroots ----
# Copy the bundled musl sysroots (committed at toolchain/linux-musl/ for
# x86_64 and toolchain/linux-arm64/ for aarch64) next to zanc so that
# --target linux-musl / linux-x64 / linux-arm64 can static-link ELF binaries
# without any external toolchain. Keep compiler-generated runtime archives
# separate from platform startup objects and C/C++ system libraries.
set(_cross_sysroot_cmds "")
foreach(_linux_sub linux-musl linux-arm64 linux-riscv64)
    set(_linux_sys "${CMAKE_SOURCE_DIR}/toolchain/${_linux_sub}")
    if(EXISTS "${_linux_sys}/libc.a")
        list(APPEND _cross_sysroot_cmds
            COMMAND ${CMAKE_COMMAND} -E make_directory ${CMAKE_BINARY_DIR}/${_linux_sub}
            COMMAND ${CMAKE_COMMAND} -E copy_if_different
                    "${_linux_sys}/crt1.o" "${_linux_sys}/libc.a"
                    ${CMAKE_BINARY_DIR}/${_linux_sub}/)
        if(NOT _linux_sub STREQUAL "linux-riscv64")
            list(APPEND _cross_sysroot_cmds
                COMMAND ${CMAKE_COMMAND} -E copy_if_different
                        "${_linux_sys}/crti.o" "${_linux_sys}/crtn.o"
                        ${CMAKE_BINARY_DIR}/${_linux_sub}/)
        endif()
        foreach(_linux_opt libc++.a libc++abi.a libunwind.a libcompiler_rt.a libgcc.a
                libfreetype.a libfontconfig.a libexpat.a)
            if(EXISTS "${_linux_sys}/${_linux_opt}")
                list(APPEND _cross_sysroot_cmds
                    COMMAND ${CMAKE_COMMAND} -E copy_if_different
                            "${_linux_sys}/${_linux_opt}"
                            ${CMAKE_BINARY_DIR}/${_linux_sub}/)
            endif()
        endforeach()
    endif()
endforeach()

# ---- Linux glibc dynamic PIE cross-compilation sysroots ----
# Copy the bundled ELF64 glibc stub DSOs + Scrt1.o (committed at
# toolchain/linux-glibc-x64/ and toolchain/linux-glibc-arm64/) next to zanc so
# that --target linux-x64 / linux-arm64 link dynamically against host glibc and
# support dlopen() (X11, Wayland, GTK, FreeType, Vulkan, etc.).
foreach(_glibc_sub linux-glibc-x64 linux-glibc-arm64)
    set(_glibc_sys "${CMAKE_SOURCE_DIR}/toolchain/${_glibc_sub}")
    if(EXISTS "${_glibc_sys}/libc.so.6")
        list(APPEND _cross_sysroot_cmds
            COMMAND ${CMAKE_COMMAND} -E copy_directory
                    "${_glibc_sys}" ${CMAKE_BINARY_DIR}/${_glibc_sub})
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
# Same layout as the android subsets: crt1.o + musl libc.a for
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

# Stage sysroots on every build. copy_directory does not prune obsolete files.
# Destinations use CMAKE_BINARY_DIR, not $<TARGET_FILE_DIR:zanc>: a target
# genex in a custom target's COMMAND makes CMake infer a strong
# cross_sysroots -> zanc edge, which cycles with the explicit
# zanc -> cross_sysroots edge below. Ninja single-config: zanc's dir IS
# ${CMAKE_BINARY_DIR}.
if(_cross_sysroot_cmds)
    add_custom_target(cross_sysroots ALL ${_cross_sysroot_cmds}
        COMMAND ${CMAKE_COMMAND} -P "${CMAKE_SOURCE_DIR}/cmake/PruneLegacyRuntime.cmake"
        COMMENT "Staging cross-compilation sysroots next to zanc"
        VERBATIM)
    add_dependencies(zanc_host_toolchain cross_sysroots)
endif()

# ---- Native database drivers (publish-time bundling) ----
# Each native driver now lives inside the package module that owns it
# (e.g. github:joyspinch/zan-data/src/Zan/Data/Sqlite/drivers/<target>/), so it
# travels with the package and needs no separate staging next to zanc: zanc
# resolves it from <source_root>/<module>/drivers/<target>/ for both the
# stdlib root and package roots. Driver binaries are gitignored and
# dropped in per target by the developer / release-assembly step; only the
# layout + manifests are tracked.


