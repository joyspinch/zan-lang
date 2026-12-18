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

set(_fixture_src "${WORK}/packages/Fixture.CondUsing/src")
# File-local defines must stay isolated when a parent scan discovers multiple
# siblings. Keep declarations off the namespace path and check exact pull-in.
file(MAKE_DIRECTORY "${_fixture_src}/CondUsing/Mixed")
foreach(i RANGE 0 3)
  file(WRITE "${_fixture_src}/CondUsing/Mixed/Part${i}.zan"
    "#if defined(ENABLE_EXTRA) && !defined(LOCAL_ONLY)\n"
    "namespace CondUsing.Extra;\n"
    "#else\nnamespace CondUsing.Unused;\n#endif\n"
    "#define LOCAL_ONLY\n#undef ENABLE_EXTRA\n"
    "public class Piece${i} { public static int Id() { return ${i}; } }\n")
endforeach()
foreach(platform IN ITEMS Win Linux Mac)
  file(MAKE_DIRECTORY "${_fixture_src}/CondUsing/${platform}/Child")
  # A type with the same name would satisfy the pull-in filter if `using`
  # were to include descendants of the requested namespace.
  file(WRITE "${_fixture_src}/CondUsing/${platform}/Child/ChildImpl.zan"
    "namespace CondUsing.${platform}.Child;\npublic class PlatformTag {}\n")
endforeach()

if(CMAKE_HOST_WIN32)
  set(_host_deps CondUsing/Win/WinImpl.zan CondUsing/NsWin/NsWin.zan)
  set(_cross_target "linux-x64")
  set(_cross_deps CondUsing/Linux/LinuxImpl.zan CondUsing/NsOther/NsOther.zan)
else()
  if(CMAKE_HOST_APPLE)
    set(_host_deps CondUsing/Mac/MacImpl.zan CondUsing/NsOther/NsOther.zan)
  else()
    set(_host_deps CondUsing/Linux/LinuxImpl.zan CondUsing/NsOther/NsOther.zan)
  endif()
  set(_cross_target "win-x64")
  set(_cross_deps CondUsing/Win/WinImpl.zan CondUsing/NsWin/NsWin.zan)
endif()

# Exercise #define, #undef, #if 0 and -D ENABLE_EXTRA. Refer to both platform
# types so the loader pulls in their files for any target.
file(WRITE "${WORK}/app/Program.zan" [=[
#define LOCAL_ON
#define TEMP_DROP
#undef TEMP_DROP
#if 0
using CondUsing.Win.Child;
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
#if WINDOWS
        if (n != "win" || c != 100) { return 1; }
#elif LINUX
        if (n != "linux" || c != 200) { return 1; }
#elif MACOS
        if (n != "mac" || c != 200) { return 1; }
#endif
#ifdef ENABLE_EXTRA
        if (Piece0.Id() + Piece1.Id() + Piece3.Id() != 4) { return 3; }
        return ExtraTag.Val() == 7 ? 0 : 1;
#else
        return 2;
#endif
    }
}
]=])

function(assert_fixture_dependencies deps_path context)
  file(STRINGS "${deps_path}" deps)
  set(actual)
  string(LENGTH "${_fixture_src}/" prefix_length)
  foreach(dep IN LISTS deps)
    string(FIND "${dep}" "${_fixture_src}/" prefix_index)
    if(prefix_index EQUAL 0)
      string(SUBSTRING "${dep}" ${prefix_length} -1 relative)
      list(APPEND actual "${relative}")
    endif()
  endforeach()
  set(expected ${ARGN})
  list(SORT actual)
  list(SORT expected)
  if(NOT "${actual}" STREQUAL "${expected}")
    message(FATAL_ERROR "${context} fixture dependencies:\n  expected: ${expected}\n  actual: ${actual}\nFull list: ${deps_path}")
  endif()
endfunction()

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
    --pkg-dir "${WORK}/packages" --runtime-obj "${ZANC2_RT}"
    --emit-deps "${_z2_base}.deps" -o "${_z2_base}"
    WORKING_DIRECTORY "${WORK}"
    RESULT_VARIABLE rc OUTPUT_VARIABLE out ERROR_VARIABLE err TIMEOUT 60)
  if(NOT "${rc}" STREQUAL "0" OR NOT EXISTS "${_z2_base}")
    message(FATAL_ERROR "zanc2 host base compile failed (${rc}):\n${out}${err}")
  endif()
  assert_fixture_dependencies("${_z2_base}.deps" "zanc2 host base" ${_host_deps})
  execute_process(COMMAND "${_z2_base}" RESULT_VARIABLE run_rc TIMEOUT 15)
  if(NOT "${run_rc}" STREQUAL "2")
    message(FATAL_ERROR "zanc2 host base exited ${run_rc}, expected 2")
  endif()

  set(_z2_extra "${WORK}/z2_extra${EXE_EXT}")
  execute_process(COMMAND "${ZANC2}" "${WORK}/app/Program.zan"
    --pkg-dir "${WORK}/packages" --runtime-obj "${ZANC2_RT}" --define ENABLE_EXTRA
    --emit-deps "${_z2_extra}.deps" -o "${_z2_extra}"
    WORKING_DIRECTORY "${WORK}"
    RESULT_VARIABLE rc OUTPUT_VARIABLE out ERROR_VARIABLE err TIMEOUT 60)
  if(NOT "${rc}" STREQUAL "0" OR NOT EXISTS "${_z2_extra}")
    message(FATAL_ERROR "zanc2 host -D ENABLE_EXTRA compile failed (${rc}):\n${out}${err}")
  endif()
  assert_fixture_dependencies("${_z2_extra}.deps" "zanc2 host -D ENABLE_EXTRA"
    ${_host_deps} CondUsing/Extra/ExtraImpl.zan
    CondUsing/Mixed/Part0.zan CondUsing/Mixed/Part1.zan CondUsing/Mixed/Part3.zan)
  execute_process(COMMAND "${_z2_extra}" RESULT_VARIABLE run_rc TIMEOUT 15)
  if(NOT "${run_rc}" STREQUAL "0")
    message(FATAL_ERROR "zanc2 host -D ENABLE_EXTRA exited ${run_rc}, expected 0")
  endif()

  set(_z2_cross_deps "${WORK}/z2_cross.deps")
  execute_process(COMMAND "${ZANC2}" "${WORK}/app/Program.zan"
    --pkg-dir "${WORK}/packages" --runtime-obj "${ZANC2_RT}"
    --target "${_cross_target}" --check-only --emit-deps "${_z2_cross_deps}"
    WORKING_DIRECTORY "${WORK}"
    RESULT_VARIABLE rc OUTPUT_VARIABLE out ERROR_VARIABLE err TIMEOUT 60)
  if(NOT "${rc}" STREQUAL "0")
    message(FATAL_ERROR "zanc2 cross --target ${_cross_target} --check-only failed (${rc}):\n${out}${err}")
  endif()
  assert_fixture_dependencies("${_z2_cross_deps}" "zanc2 cross --target ${_cross_target}" ${_cross_deps})

  # After scanning CondUsing recursively, an existing descendant is covered,
  # but an absent descendant must still fall back to loose files in the -I root.
  file(WRITE "${WORK}/roots/CondUsing/NsBranch/Deep.zan"
    "namespace CondUsing.NsBranch.Deep; public class DeepTag {}\n")
  file(WRITE "${WORK}/roots/Loose.zan"
    "namespace CondUsing.Missing.Flat; public class LooseTag {}\n")
  # Also test conditional `namespace` declaration inside a single file across targets on zanc2.
  file(WRITE "${WORK}/app/NsSwitchProg.zan" [=[
#if WINDOWS
using CondUsing.BranchWin;
#else
using CondUsing.BranchOther;
#endif
using CondUsing.NsBranch.Deep;
using CondUsing.Missing.Flat;
class NsSwitchProg {
    static DeepTag nested;
    static LooseTag loose;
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
