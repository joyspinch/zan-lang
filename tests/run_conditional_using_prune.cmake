# Conditional `#if` / `#ifdef` / `#define` / `#undef` pruning for `using` and `namespace`
# during module loading (tested on Stage0 `zanc` and, when built, pure-Zan `zanc2`).
if(NOT DEFINED ZANC OR NOT DEFINED WORK OR NOT DEFINED STDLIB)
  message(FATAL_ERROR "ZANC, WORK and STDLIB are required")
endif()

if(NOT DEFINED EXE_EXT)
  if(CMAKE_HOST_WIN32)
    set(EXE_EXT ".exe")
  else()
    set(EXE_EXT "")
  endif()
endif()

file(REMOVE_RECURSE "${WORK}")
file(MAKE_DIRECTORY
  "${WORK}/packages/Fixture.CondUsing/src/CondUsing/Win"
  "${WORK}/packages/Fixture.CondUsing/src/CondUsing/Linux"
  "${WORK}/packages/Fixture.CondUsing/src/CondUsing/Mac"
  "${WORK}/packages/Fixture.CondUsing/src/CondUsing/Extra"
  "${WORK}/packages/Fixture.CondUsing/src/CondUsing/NsWin"
  "${WORK}/packages/Fixture.CondUsing/src/CondUsing/NsOther"
  "${WORK}/roots/CondUsing/NsBranch"
  "${WORK}/app")

file(WRITE "${WORK}/packages/Fixture.CondUsing/zan.pkg"
  "name = \"Fixture.CondUsing\"\nversion = \"1.0.0\"\n")

file(WRITE "${WORK}/packages/Fixture.CondUsing/src/CondUsing/Win/WinImpl.zan" [=[
using System.Runtime.InteropServices;
#if !WINDOWS
#error "WinImpl should not be parsed on non-Windows targets"
#endif
namespace CondUsing.Win;
public class PlatformTag {
#if !WINDOWS
    [DllImport("nonexistent_cond_win_probe")]
    private static extern int win_only_native();
#endif
    public static string Name() { return "win"; }
}
]=])

# Intentionally keeps an unguarded [DllImport] when LINUX is active so that
# accidental loading on non-Linux targets immediately fails native linking.
file(WRITE "${WORK}/packages/Fixture.CondUsing/src/CondUsing/Linux/LinuxImpl.zan" [=[
using System.Runtime.InteropServices;
#if WINDOWS
#error "LinuxImpl should not be parsed on WINDOWS"
#endif
namespace CondUsing.Linux;
public class PlatformTag {
    [DllImport("nonexistent_cond_linux_probe")]
    private static extern int linux_only_native();
    public static string Name() { return "linux"; }
}
]=])

file(WRITE "${WORK}/packages/Fixture.CondUsing/src/CondUsing/Mac/MacImpl.zan" [=[
using System.Runtime.InteropServices;
#if !MACOS
#error "MacImpl should not be parsed on non-Mac targets"
#endif
namespace CondUsing.Mac;
public class PlatformTag {
    [DllImport("nonexistent_cond_mac_probe")]
    private static extern int mac_only_native();
    public static string Name() { return "mac"; }
}
]=])

file(WRITE "${WORK}/packages/Fixture.CondUsing/src/CondUsing/Extra/ExtraImpl.zan" [=[
namespace CondUsing.Extra;
public class ExtraTag {
    public static int Val() { return 7; }
}
]=])

file(WRITE "${WORK}/packages/Fixture.CondUsing/src/CondUsing/NsWin/NsWin.zan" [=[
#if !WINDOWS
#error "NsWin should not be parsed on non-Windows targets"
#endif
namespace CondUsing.NsWin;
public class NsTag { public static int Code() { return 100; } }
]=])

file(WRITE "${WORK}/packages/Fixture.CondUsing/src/CondUsing/NsOther/NsOther.zan" [=[
#if WINDOWS
#error "NsOther should not be parsed on WINDOWS"
#endif
namespace CondUsing.NsOther;
public class NsTag { public static int Code() { return 200; } }
]=])

file(WRITE "${WORK}/roots/CondUsing/NsBranch/NsSwitch.zan" [=[
#if WINDOWS
namespace CondUsing.BranchWin;
public class BranchTag { public static int Value() { return 11; } }
#else
namespace CondUsing.BranchOther;
public class BranchTag { public static int Value() { return 22; } }
#endif
]=])

file(WRITE "${WORK}/zan.proj" "name=CondUsingRegression\n")

# Program uses host-branch SafeImpl on host, and never pulls LinuxImpl on Windows
# (or WinImpl on Linux/Mac). Also exercises #define, #undef, #if 0 with unclosed
# braces/fake using inside the inactive branch, and -D ENABLE_EXTRA.
if(CMAKE_HOST_WIN32)
  set(_host_os_tag "win")
  set(_host_ns_code "100")
  set(_cross_target "linux-x64")
  set(_cross_file "LinuxImpl.zan")
  set(_host_file "WinImpl.zan")
elseif(CMAKE_HOST_APPLE)
  set(_host_os_tag "mac")
  set(_host_ns_code "200")
  set(_cross_target "win-x64")
  set(_cross_file "WinImpl.zan")
  set(_host_file "MacImpl.zan")
else()
  set(_host_os_tag "linux")
  set(_host_ns_code "200")
  set(_cross_target "win-x64")
  set(_cross_file "WinImpl.zan")
  set(_host_file "LinuxImpl.zan")
endif()

# Host-safe version (without unguarded DllImport on the host branch) for executable run
if(CMAKE_HOST_WIN32)
  set(_host_prog [=[
#define LOCAL_ON
#define TEMP_DROP
#undef TEMP_DROP
#if 0
using CondUsing.Linux;
namespace CondUsing.Bogus;
class InactiveBroken { void f() { string s = "{"; } }
#else
#if WINDOWS && !defined(TEMP_DROP) && defined(LOCAL_ON)
using CondUsing.Win;
using CondUsing.NsWin;
#elif LINUX
using CondUsing.Linux;
using CondUsing.NsOther;
#elif MACOS
using CondUsing.Mac;
using CondUsing.NsOther;
#endif
#endif
#ifdef ENABLE_EXTRA
using CondUsing.Extra;
#endif

class Program {
    static int Main() {
        string n = PlatformTag.Name();
        int c = NsTag.Code();
#ifdef ENABLE_EXTRA
        c = c + ExtraTag.Val();
#endif
        if (n == "win" && c == 107) { return 0; }
        if (n == "win" && c == 100) { return 2; }
        return 1;
    }
}
]=])
else()
  set(_host_prog [=[
#define LOCAL_ON
#define TEMP_DROP
#undef TEMP_DROP
#if 0
using CondUsing.Win;
namespace CondUsing.Bogus;
class InactiveBroken { void f() { string s = "{"; } }
#else
#if WINDOWS && !defined(TEMP_DROP) && defined(LOCAL_ON)
using CondUsing.Win;
using CondUsing.NsWin;
#elif LINUX
using CondUsing.Linux;
using CondUsing.NsOther;
#elif MACOS
using CondUsing.Mac;
using CondUsing.NsOther;
#endif
#endif
#ifdef ENABLE_EXTRA
using CondUsing.Extra;
#endif

class Program {
    static int Main() {
        int c = NsTag.Code();
#ifdef ENABLE_EXTRA
        c = c + ExtraTag.Val();
#endif
        if (c == 207) { return 0; }
        if (c == 200) { return 2; }
        return 1;
    }
}
]=])
endif()

file(WRITE "${WORK}/app/Program.zan" "${_host_prog}")

# On non-Windows hosts, keep LinuxImpl/MacImpl free of nonexistent DllImport when host is tested,
# and test cross-target pruning against WinImpl (which has nonexistent DllImport when !WINDOWS).
if(NOT CMAKE_HOST_WIN32)
  file(WRITE "${WORK}/packages/Fixture.CondUsing/src/CondUsing/Linux/LinuxImpl.zan" [=[
#if !LINUX
#error "LinuxImpl should not be parsed on non-Linux targets"
#endif
namespace CondUsing.Linux;
public class PlatformTag { public static string Name() { return "linux"; } }
]=])
  file(WRITE "${WORK}/packages/Fixture.CondUsing/src/CondUsing/Mac/MacImpl.zan" [=[
#if !MACOS
#error "MacImpl should not be parsed on non-Mac targets"
#endif
namespace CondUsing.Mac;
public class PlatformTag { public static string Name() { return "mac"; } }
]=])
  file(WRITE "${WORK}/packages/Fixture.CondUsing/src/CondUsing/Win/WinImpl.zan" [=[
using System.Runtime.InteropServices;
#if !WINDOWS
#error "WinImpl should not be parsed on non-Windows targets"
#endif
namespace CondUsing.Win;
public class PlatformTag {
    [DllImport("nonexistent_cond_win_probe")]
    private static extern int win_only_native();
    public static string Name() { return "win"; }
}
]=])
endif()

# ---- 1. Verify Stage0 zanc ----
set(_z0_base "${WORK}/z0_base${EXE_EXT}")
execute_process(COMMAND "${ZANC}" "${WORK}/app/Program.zan"
  --stdlib-path "${STDLIB}" --auto-stdlib -o "${_z0_base}"
  WORKING_DIRECTORY "${WORK}"
  RESULT_VARIABLE rc OUTPUT_VARIABLE out ERROR_VARIABLE err TIMEOUT 60)
if(NOT "${rc}" STREQUAL "0" OR NOT EXISTS "${_z0_base}")
  message(FATAL_ERROR "zanc host base compile failed (${rc}):\n${out}${err}")
endif()
execute_process(COMMAND "${_z0_base}" RESULT_VARIABLE run_rc TIMEOUT 15)
if(NOT "${run_rc}" STREQUAL "2")
  message(FATAL_ERROR "zanc host base exited ${run_rc}, expected 2")
endif()

set(_z0_extra "${WORK}/z0_extra${EXE_EXT}")
execute_process(COMMAND "${ZANC}" "${WORK}/app/Program.zan"
  --stdlib-path "${STDLIB}" --auto-stdlib -DENABLE_EXTRA -o "${_z0_extra}"
  WORKING_DIRECTORY "${WORK}"
  RESULT_VARIABLE rc OUTPUT_VARIABLE out ERROR_VARIABLE err TIMEOUT 60)
if(NOT "${rc}" STREQUAL "0" OR NOT EXISTS "${_z0_extra}")
  message(FATAL_ERROR "zanc host -DENABLE_EXTRA compile failed (${rc}):\n${out}${err}")
endif()
execute_process(COMMAND "${_z0_extra}" RESULT_VARIABLE run_rc TIMEOUT 15)
if(NOT "${run_rc}" STREQUAL "0")
  message(FATAL_ERROR "zanc host -DENABLE_EXTRA exited ${run_rc}, expected 0")
endif()

execute_process(COMMAND "${ZANC}" "${WORK}/app/Program.zan"
  --stdlib-path "${STDLIB}" --auto-stdlib --target "${_cross_target}" --emit-ir
  WORKING_DIRECTORY "${WORK}"
  RESULT_VARIABLE rc OUTPUT_VARIABLE out ERROR_VARIABLE err TIMEOUT 60)
if(NOT "${rc}" STREQUAL "0")
  message(FATAL_ERROR "zanc cross --target ${_cross_target} --emit-ir failed (${rc}):\n${out}${err}")
endif()

# ---- 2. Verify pure-Zan zanc2 when built ----
if(DEFINED ZANC2 AND EXISTS "${ZANC2}" AND DEFINED ZANC2_RT AND EXISTS "${ZANC2_RT}")
  set(_z2_base "${WORK}/z2_base${EXE_EXT}")
  execute_process(COMMAND "${ZANC2}" "${WORK}/app/Program.zan"
    --pkg-dir "${WORK}/packages" --runtime-obj "${ZANC2_RT}" -o "${_z2_base}"
    WORKING_DIRECTORY "${WORK}"
    RESULT_VARIABLE rc OUTPUT_VARIABLE out ERROR_VARIABLE err TIMEOUT 60)
  if(NOT "${rc}" STREQUAL "0" OR NOT EXISTS "${_z2_base}")
    message(FATAL_ERROR "zanc2 host base compile failed (${rc}):\n${out}${err}")
  endif()
  execute_process(COMMAND "${_z2_base}" RESULT_VARIABLE run_rc TIMEOUT 15)
  if(NOT "${run_rc}" STREQUAL "2")
    message(FATAL_ERROR "zanc2 host base exited ${run_rc}, expected 2")
  endif()

  set(_z2_extra "${WORK}/z2_extra${EXE_EXT}")
  execute_process(COMMAND "${ZANC2}" "${WORK}/app/Program.zan"
    --pkg-dir "${WORK}/packages" --runtime-obj "${ZANC2_RT}" --define ENABLE_EXTRA -o "${_z2_extra}"
    WORKING_DIRECTORY "${WORK}"
    RESULT_VARIABLE rc OUTPUT_VARIABLE out ERROR_VARIABLE err TIMEOUT 60)
  if(NOT "${rc}" STREQUAL "0" OR NOT EXISTS "${_z2_extra}")
    message(FATAL_ERROR "zanc2 host -D ENABLE_EXTRA compile failed (${rc}):\n${out}${err}")
  endif()
  execute_process(COMMAND "${_z2_extra}" RESULT_VARIABLE run_rc TIMEOUT 15)
  if(NOT "${run_rc}" STREQUAL "0")
    message(FATAL_ERROR "zanc2 host -D ENABLE_EXTRA exited ${run_rc}, expected 0")
  endif()

  execute_process(COMMAND "${ZANC2}" "${WORK}/app/Program.zan"
    --pkg-dir "${WORK}/packages" --runtime-obj "${ZANC2_RT}"
    --target "${_cross_target}" --check-only --verbose
    WORKING_DIRECTORY "${WORK}"
    RESULT_VARIABLE rc OUTPUT_VARIABLE out ERROR_VARIABLE err TIMEOUT 60)
  if(NOT "${rc}" STREQUAL "0")
    message(FATAL_ERROR "zanc2 cross --target ${_cross_target} --check-only failed (${rc}):\n${out}${err}")
  endif()
  string(FIND "${out}" "${_cross_file}" found_cross)
  string(FIND "${out}" "${_host_file}" found_host)
  if(found_cross EQUAL -1 OR NOT found_host EQUAL -1)
    message(FATAL_ERROR "zanc2 cross --target ${_cross_target} module load mismatch (expected ${_cross_file}, not ${_host_file}):\n${out}")
  endif()

  # Also test conditional `namespace` declaration inside a single file across targets on zanc2.
  file(WRITE "${WORK}/app/NsSwitchProg.zan" [=[
#if WINDOWS
using CondUsing.BranchWin;
#else
using CondUsing.BranchOther;
#endif
class NsSwitchProg {
    static int Main() {
        int v = BranchTag.Value();
#if WINDOWS
        return v == 11 ? 0 : 1;
#else
        return v == 22 ? 0 : 1;
#endif
    }
}
]=])
  set(_z2_ns "${WORK}/z2_ns${EXE_EXT}")
  execute_process(COMMAND "${ZANC2}" "${WORK}/app/NsSwitchProg.zan"
    -I "${WORK}/roots" --runtime-obj "${ZANC2_RT}" -o "${_z2_ns}"
    WORKING_DIRECTORY "${WORK}"
    RESULT_VARIABLE rc OUTPUT_VARIABLE out ERROR_VARIABLE err TIMEOUT 60)
  if(NOT "${rc}" STREQUAL "0" OR NOT EXISTS "${_z2_ns}")
    message(FATAL_ERROR "zanc2 conditional namespace host compile failed (${rc}):\n${out}${err}")
  endif()
  execute_process(COMMAND "${_z2_ns}" RESULT_VARIABLE run_rc TIMEOUT 15)
  if(NOT "${run_rc}" STREQUAL "0")
    message(FATAL_ERROR "zanc2 conditional namespace host exited ${run_rc}, expected 0")
  endif()
  execute_process(COMMAND "${ZANC2}" "${WORK}/app/NsSwitchProg.zan"
    -I "${WORK}/roots" --runtime-obj "${ZANC2_RT}" --target "${_cross_target}" --check-only
    WORKING_DIRECTORY "${WORK}"
    RESULT_VARIABLE rc OUTPUT_VARIABLE out ERROR_VARIABLE err TIMEOUT 60)
  if(NOT "${rc}" STREQUAL "0")
    message(FATAL_ERROR "zanc2 conditional namespace cross --target ${_cross_target} failed (${rc}):\n${out}${err}")
  endif()
endif()

message(STATUS "conditional using/namespace pruning contract verified")
