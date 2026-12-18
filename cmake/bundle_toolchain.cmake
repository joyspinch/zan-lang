# Assemble a self-contained MinGW linking toolchain next to zanc so that
# compiling  zanc app.zan -o app.exe  needs only zan: no external clang / gcc /
# MSVC / Windows SDK. zanc emits x86_64-w64-windows-gnu objects and links them
# using LLVM's ld.lld (GNU ld fallback) + the MinGW-w64 runtime placed here.
#
# Invoked from CMake as:
#   cmake -DMINGW_ROOT=<root> -DDEST=<dir> -P bundle_toolchain.cmake
# MINGW_ROOT empty means "probe": environment (ZAN_MINGW_ROOT / MINGW_ROOT /
# MINGW_HOME), then PATH, then the standard install roots from
# cmake/ZanToolchain.cmake. This script mode has no CMake generator, so the
# same probe module is included directly rather than duplicated here.
#
# Idempotent: if the bundle already exists it is left untouched (the MinGW
# runtime is ~90 MB, so we never re-copy it on incremental relinks).

include("${CMAKE_CURRENT_LIST_DIR}/ZanToolchain.cmake")
if(NOT MINGW_ROOT)
    zan_mingw_roots(_zan_mingw_roots)
    zan_resolve_root(_zan_mingw_probe
        NAME "MinGW-w64 linking toolchain"
        SENTINEL "bin/ld.exe"
        ENV ZAN_MINGW_ROOT MINGW_ROOT MINGW_HOME
        PATH_TOOLS x86_64-w64-mingw32-gcc gcc
        ROOTS ${_zan_mingw_roots})
    set(MINGW_ROOT "${_zan_mingw_probe}")
endif()

set(LIBDST "${DEST}/mingw/lib")

# CMake tracks ld.lld.exe alongside the other LLVM tools. Rewriting it here
# would expose a partial image to every link concurrent with this target.

# The archives the generated programs link against.  -lgcc_eh and -lsupc++
# are requested by the pure-Zan tool links (zan-lsp / zan-dap / zan-pm /
# zan-check / zanfmt / ...); the old script copied only libgcc.a, so a FRESH
# build directory produced a bundle that could not link any pure-Zan tool --
# the repo's own build/ survived only because it still holds a bundle
# assembled years ago by an older script that happened to include them.
set(_zan_gcc_libs libgcc.a crtbegin.o crtend.o libgcc_eh.a libsupc++.a)

# Which of them this toolchain actually ships (not every MinGW layout has
# libsupc++).  Resolved before the "already present" check so the check can be
# self-repairing.
set(_zan_required_libs ${_zan_gcc_libs})
if(EXISTS "${MINGW_ROOT}/lib/gcc/x86_64-w64-mingw32")
    file(GLOB GCCDIRS "${MINGW_ROOT}/lib/gcc/x86_64-w64-mingw32/*")
    if(GCCDIRS)
        list(GET GCCDIRS 0 GCCDIR)
        set(_zan_gcc_present "")
        foreach(_l IN LISTS _zan_gcc_libs)
            if(EXISTS "${GCCDIR}/${_l}")
                list(APPEND _zan_gcc_present "${_l}")
            endif()
        endforeach()
        if(_zan_gcc_present)
            set(_zan_required_libs "${_zan_gcc_present}")
        endif()
    endif()
endif()

# Idempotent AND self-repairing: skip only when the bundle already carries
# every required archive.  The old guard tested ld.exe + crt2.o + libgcc.a
# only, so a bundle missing libgcc_eh.a/libsupc++.a was kept forever and every
# clean build died with "unable to find library -lgcc_eh" -- pulling the fix
# would not repair it without a manual rm -rf of the bundle directory.
set(_zan_bundle_complete TRUE)
foreach(_l IN LISTS _zan_required_libs)
    if(NOT EXISTS "${LIBDST}/${_l}")
        set(_zan_bundle_complete FALSE)
    endif()
endforeach()
if(EXISTS "${DEST}/ld.exe" AND EXISTS "${LIBDST}/crt2.o" AND _zan_bundle_complete)
    message(STATUS "toolchain bundle already present at ${DEST}; skipping")
    return()
endif()

if(NOT EXISTS "${MINGW_ROOT}/bin/ld.exe")
    if(_zan_mingw_probe_TRIED)
        zan_probe_failure_message(_zan_mingw_probe _zan_mingw_msg)
        message(WARNING "${_zan_mingw_msg}")
    endif()
    message(WARNING
        "Skipping the self-contained toolchain bundle: zanc will fall back to "
        "a system clang targeting the mingw ABI. Set -DZAN_MINGW_ROOT=<root> "
        "(or the ZAN_MINGW_ROOT environment variable) to enable it.")
    return()
endif()

# MSYS2 installs its CRT and Windows import libraries directly under lib.
set(_zan_crt_dir "${MINGW_ROOT}/x86_64-w64-mingw32/lib")
if(NOT EXISTS "${_zan_crt_dir}/crt2.o")
    set(_zan_crt_dir "${MINGW_ROOT}/lib")
endif()
if(NOT EXISTS "${_zan_crt_dir}/crt2.o")
    message(FATAL_ERROR "MinGW-w64 CRT startup object crt2.o not found under ${MINGW_ROOT}")
endif()
file(GLOB SYSLIB LIST_DIRECTORIES FALSE "${_zan_crt_dir}/*.a" "${_zan_crt_dir}/*.o")
# The flat MSYS2 directory also holds the compiler's development archives.
list(FILTER SYSLIB EXCLUDE REGEX "/lib(LLVM|clang|lld)[^/]*\\.a$")

file(MAKE_DIRECTORY "${LIBDST}")

# 1) The linker (GNU ld from binutils, ~1.7 MB, freely redistributable).
file(COPY "${MINGW_ROOT}/bin/ld.exe" DESTINATION "${DEST}")

# 2) The MinGW-w64 runtime: CRT startup objects + import/static libs.
file(COPY ${SYSLIB} DESTINATION "${LIBDST}")

# 3) libgcc + the CRT objects + the archives the pure-Zan links ask for.
foreach(_l IN LISTS _zan_required_libs)
    file(COPY "${GCCDIR}/${_l}" DESTINATION "${LIBDST}")
endforeach()

message(STATUS "assembled self-contained MinGW linking toolchain at ${DEST}")
