# Exact-namespace import contract: `using Parent;` MUST NOT implicitly cascade
# into descendant namespaces (`Parent.Child`) in either pull-in mode.
if(NOT DEFINED ZANC OR NOT DEFINED WORK OR NOT DEFINED STDLIB)
  message(FATAL_ERROR "ZANC, WORK and STDLIB are required")
endif()

file(REMOVE_RECURSE "${WORK}")
file(MAKE_DIRECTORY "${WORK}/packages/Fixture.ExactNs/src/ExactNs/Sub" "${WORK}/app")
file(WRITE "${WORK}/packages/Fixture.ExactNs/zan.pkg"
  "name = \"Fixture.ExactNs\"\nversion = \"1.0.0\"\n")
file(WRITE "${WORK}/packages/Fixture.ExactNs/src/ExactNs/Root.zan" [=[
namespace ExactNs;
public class RootType {
    public static int Value() { return 10; }
}
]=])
file(WRITE "${WORK}/packages/Fixture.ExactNs/src/ExactNs/Sub/Child.zan" [=[
namespace ExactNs.Sub;
public class ChildType {
    public static int Value() { return 32; }
}
]=])
file(WRITE "${WORK}/zan.proj" "name=ExactNsRegression\n")
file(WRITE "${WORK}/app/no_cascade.zan" [=[
using ExactNs;
class Program {
    static int Main() { return ExactNs.Sub.ChildType.Value(); }
}
]=])
file(WRITE "${WORK}/app/explicit_ok.zan" [=[
using ExactNs;
using ExactNs.Sub;
class Program {
    static int Main() { return RootType.Value() + ChildType.Value() - 42; }
}
]=])

foreach(mode filtered unfiltered)
  if(mode STREQUAL "unfiltered")
    set(ENV{ZAN_NO_PULLIN_FILTER} 1)
  else()
    unset(ENV{ZAN_NO_PULLIN_FILTER})
  endif()
  set(neg_exe "${WORK}/neg_${mode}.exe")
  file(REMOVE "${neg_exe}")
  execute_process(COMMAND "${ZANC}" "${WORK}/app/no_cascade.zan"
    --stdlib-path "${STDLIB}" --auto-stdlib -o "${neg_exe}"
    WORKING_DIRECTORY "${WORK}"
    RESULT_VARIABLE rc OUTPUT_VARIABLE out ERROR_VARIABLE err TIMEOUT 60)
  if("${rc}" STREQUAL "0" OR EXISTS "${neg_exe}")
    message(FATAL_ERROR "${mode}: using ExactNs unexpectedly cascaded into ExactNs.Sub:\n${out}${err}")
  endif()

  set(pos_exe "${WORK}/pos_${mode}.exe")
  file(REMOVE "${pos_exe}")
  execute_process(COMMAND "${ZANC}" "${WORK}/app/explicit_ok.zan"
    --stdlib-path "${STDLIB}" --auto-stdlib -o "${pos_exe}"
    WORKING_DIRECTORY "${WORK}"
    RESULT_VARIABLE rc OUTPUT_VARIABLE out ERROR_VARIABLE err TIMEOUT 60)
  if(NOT "${rc}" STREQUAL "0" OR NOT EXISTS "${pos_exe}")
    message(FATAL_ERROR "${mode}: explicit using ExactNs + ExactNs.Sub failed (${rc}):\n${out}${err}")
  endif()
  execute_process(COMMAND "${pos_exe}" RESULT_VARIABLE run_rc TIMEOUT 15)
  if(NOT "${run_rc}" STREQUAL "0")
    message(FATAL_ERROR "${mode}: explicit_ok executable exited ${run_rc}")
  endif()
endforeach()
# Use an isolated package store. A sibling sharing a textual prefix must not
# cause any of the deferred package's headers to be indexed. The second import
# must still work after the common ancestor has already been searched.
set(store "${WORK}/isolated")
file(MAKE_DIRECTORY "${store}/Legacy/src/Probe/Other" "${store}/Lazy/src/Probe/Shared")
file(WRITE "${store}/Legacy/zan.pkg" "name = \"Legacy\"\n[dependencies]\nnamespace_root = \"ignored\"\n")
file(WRITE "${store}/Legacy/src/Probe/Other/Main.zan"
  "namespace Probe.Payments; public class LegacyValue { public static int Get() { return 7; } }\n")
file(WRITE "${store}/Lazy/zan.pkg" "name = \"IndependentName\"\nnamespace_root = \"Probe.Pay\" # explicit\n")
file(WRITE "${store}/Lazy/src/Probe/Shared/Root.zan"
  "namespace Probe.Pay; public class RootValue { public static int Get() { return 3; } }\n")
file(WRITE "${store}/Lazy/src/Probe/Shared/Child.zan"
  "namespace Probe.Pay.Models; public class ChildValue { public static int Get() { return 4; } }\n")
foreach(mode filtered unfiltered)
  if(mode STREQUAL "unfiltered")
    set(ENV{ZAN_NO_PULLIN_FILTER} 1)
  else()
    unset(ENV{ZAN_NO_PULLIN_FILTER})
  endif()
  foreach(ns IN ITEMS sibling root child)
    set(imports "using Probe.Payments;")
    set(expr "LegacyValue.Get()")
    set(indexed 2)
    set(loaded 2)
    if(ns STREQUAL "root")
      string(APPEND imports " using Probe.Pay;")
      string(APPEND expr " + RootValue.Get()")
      set(indexed 4)
      set(loaded 3)
    elseif(ns STREQUAL "child")
      string(APPEND imports " using Probe.Pay.Models;")
      string(APPEND expr " + ChildValue.Get()")
      set(indexed 4)
      # Once Child.zan is loaded, its declaration also brings the enclosing
      # namespace into scope. Only the identifier filter prunes RootValue.
      if(mode STREQUAL "unfiltered")
        set(loaded 4)
      else()
        set(loaded 3)
      endif()
    endif()
    file(WRITE "${WORK}/app/select.zan" "${imports}\nclass Program { static int Main() { return ${expr}; } }\n")
    execute_process(COMMAND "${ZANC}" "${WORK}/app/select.zan" --no-stdlib --pkg-dir "${store}"
      --check-only --timings WORKING_DIRECTORY "${WORK}"
      RESULT_VARIABLE rc OUTPUT_VARIABLE out ERROR_VARIABLE err TIMEOUT 30)
    string(FIND "${out}" "${loaded} loaded (${indexed} indexed)" match)
    if(NOT "${rc}" STREQUAL "0" OR match EQUAL -1)
      message(FATAL_ERROR "${mode}/${ns} expected ${loaded} loaded, ${indexed} indexed: ${out}${err}")
    endif()
  endforeach()
endforeach()
# With a directory contract, Models/ can contain both parent and child
# declarations. A second contributor shares the root. Neither import should
# even index the unrelated sibling or grandchild.
set(layout "${WORK}/layout")
set(base "${layout}/First/src/Shop/Pay")
file(MAKE_DIRECTORY "${base}/Models/Deep" "${base}/Other" "${layout}/Second/src/Shop/Pay")
foreach(pkg IN ITEMS First Second)
  file(WRITE "${layout}/${pkg}/zan.pkg"
    "name = \"${pkg}\"\nnamespace_root = \"Shop.Pay\"\nnamespace_layout = \"directory\" # opt in\n")
endforeach()
file(WRITE "${base}/Root.zan" "namespace Shop.Pay; public class Root { public static int A() { return 1; } }\n")
file(WRITE "${base}/Models/Extra.zan" "namespace Shop.Pay; public class Extra { public static int B() { return 2; } public int InstanceOnly() { return 1; } }\n")
file(WRITE "${base}/Models/Child.zan" "namespace Shop.Pay.Models; public class Child { public static int C() { return 3; } }\n")
file(WRITE "${base}/Models/Deep/D.zan" "namespace Shop.Pay.Models.Deep; public class Deep {}\n")
file(WRITE "${base}/Other/S.zan" "namespace Shop.Pay.Other; public class Sibling {}\n")
file(WRITE "${layout}/Second/src/Shop/Pay/Shared.zan" "namespace Shop.Pay; public class Shared { public static int D() { return 4; } }\n")
foreach(mode IN ITEMS filtered unfiltered)
  if(mode STREQUAL "unfiltered")
    set(ENV{ZAN_NO_PULLIN_FILTER} 1)
  else()
    unset(ENV{ZAN_NO_PULLIN_FILTER})
  endif()
  foreach(kind IN ITEMS root models_first sibling_first static_import)
    set(imports "using Shop.Pay;")
    set(indexed 5)
    set(expr "Root.A() + Extra.B() + Shared.D()")
    set(loaded 4)
    if(kind STREQUAL "models_first")
      set(imports "using Shop.Pay.Models; using Shop.Pay;")
      string(APPEND expr " + Child.C()")
      set(loaded 5)
    elseif(kind STREQUAL "sibling_first")
      set(imports "using Shop.Pay.Other; using Shop.Pay;")
      set(indexed 6)
      if(mode STREQUAL "unfiltered")
        set(loaded 5)
      endif()
    elseif(kind STREQUAL "static_import")
      set(imports "using static Shop.Pay.Extra;")
      set(expr "B()")
      if(mode STREQUAL "filtered")
        set(loaded 2)
      endif()
    endif()
    file(WRITE "${WORK}/app/layout.zan" "${imports}\nclass Program { static int Main() { return ${expr}; } }\n")
    execute_process(COMMAND "${ZANC}" "${WORK}/app/layout.zan" --no-stdlib --pkg-dir "${layout}"
      --check-only --timings --emit-deps "${WORK}/layout.deps" WORKING_DIRECTORY "${WORK}"
      RESULT_VARIABLE rc OUTPUT_VARIABLE out ERROR_VARIABLE err TIMEOUT 30)
    string(FIND "${out}" "${loaded} loaded (${indexed} indexed)" match)
    if(NOT "${rc}" STREQUAL "0" OR match EQUAL -1)
      message(FATAL_ERROR "${mode}/${kind} expected ${loaded} loaded, ${indexed} indexed: ${out}${err}")
    endif()
    if(kind STREQUAL "models_first" OR kind STREQUAL "sibling_first")
      file(READ "${WORK}/layout.deps" deps)
      string(FIND "${deps}" "Root.zan" parent_pos)
      string(FIND "${deps}" "Extra.zan" extra_pos)
      string(FIND "${deps}" "Shared.zan" shared_pos)
      if(parent_pos LESS 0 OR NOT parent_pos LESS extra_pos OR (shared_pos GREATER parent_pos AND shared_pos LESS extra_pos))
        message(FATAL_ERROR "${kind} split the first contributor's declarations: ${deps}")
      endif()
    endif()
  endforeach()
endforeach()
file(WRITE "${WORK}/app/layout.zan" "using static Shop.Pay.Extra; class Program { static int Main() { return InstanceOnly(); } }\n")
execute_process(COMMAND "${ZANC}" "${WORK}/app/layout.zan" --no-stdlib --pkg-dir "${layout}" --check-only
  WORKING_DIRECTORY "${WORK}" RESULT_VARIABLE rc OUTPUT_VARIABLE out ERROR_VARIABLE err TIMEOUT 30)
if("${rc}" STREQUAL "0" OR NOT "${out}${err}" MATCHES "S0114")
  message(FATAL_ERROR "static import must exclude instance methods: ${out}${err}")
endif()
# Resolve two distinct relative entries and a duplicate spelling. The source text
# paired with each normalized path must survive deduplication in either order.
unset(ENV{ZAN_NO_PULLIN_FILTER})
file(WRITE "${WORK}/app/part.zan" "using Probe.Pay; class Part { public static int Read() { return RootValue.Get(); } }\n")
file(WRITE "${WORK}/app/main.zan" "using Probe.Pay.Models; class Program { static int Main() { return Part.Read() + ChildValue.Get(); } }\n")
foreach(first IN ITEMS main part)
  execute_process(COMMAND "${ZANC}" "app/${first}.zan" "app/./main.zan" "app/part.zan"
    --no-stdlib --pkg-dir "${store}" --check-only --timings --emit-deps "${WORK}/${first}.deps"
    WORKING_DIRECTORY "${WORK}" RESULT_VARIABLE rc OUTPUT_VARIABLE out ERROR_VARIABLE err TIMEOUT 30)
  if(NOT "${rc}" STREQUAL "0" OR NOT out MATCHES "2 input -> 4 loaded")
    message(FATAL_ERROR "${first} entry order lost a source: ${out}${err}")
  endif()
  file(STRINGS "${WORK}/${first}.deps" deps)
  list(GET deps 0 entry)
  if(NOT entry MATCHES "/app/${first}\\.zan$")
    message(FATAL_ERROR "${first} should be the first dependency: ${deps}")
  endif()
endforeach()
# A successful compile alone cannot detect two source texts swapped between paths.
file(APPEND "${WORK}/app/part.zan" "class Broken { static int Read() { return MissingValue; } }\n")
execute_process(COMMAND "${ZANC}" "app/main.zan" "app/./main.zan" "app/part.zan"
  --no-stdlib --pkg-dir "${store}" --check-only WORKING_DIRECTORY "${WORK}"
  RESULT_VARIABLE rc OUTPUT_VARIABLE out ERROR_VARIABLE err TIMEOUT 30)
if("${rc}" STREQUAL "0" OR NOT "${out}${err}" MATCHES "part\\.zan:2:[0-9]+: error")
  message(FATAL_ERROR "expected the new error on line 2 of part.zan: ${out}${err}")
endif()

# A source root and a package container can name the same directory. The
# package in second is shadowed, but second must not become a flat root.
# Conversely, an empty Shared under loose must not hide its loose source.
set(discovery "${WORK}/discovery")
file(MAKE_DIRECTORY "${discovery}/first/Shared/src/Lookup" "${discovery}/second/Shared/src/Lookup"
  "${discovery}/loose/Shared" "${discovery}/legacy/JsonOnly/Lookup")
file(WRITE "${discovery}/first/Shared/src/Lookup/Winner.zan"
  "namespace Lookup; public class Winner { public static int Read() { return 1; } }\n")
file(WRITE "${discovery}/second/Shared/src/Lookup/Shadow.zan" "namespace Lookup; public class Shadow {}\n")
file(WRITE "${discovery}/second/Unexpected.zan" "namespace Lookup; public class Unexpected {}\n")
file(WRITE "${discovery}/loose/Loose.zan"
  "namespace Lookup; public class Loose { public static int Read() { return 2; } }\n")
file(WRITE "${discovery}/legacy/JsonOnly/zan.json" "{}\n")
file(WRITE "${discovery}/legacy/JsonOnly/Lookup/Legacy.zan"
  "namespace Lookup; public class Legacy { public static int Read() { return 3; } }\n")
file(WRITE "${discovery}/entry.zan"
  "using Lookup; class Program { static int Main() { return Winner.Read() + Loose.Read() + Legacy.Read(); } }\n")
foreach(first IN ITEMS first first/Shared)
  execute_process(COMMAND "${ZANC}" entry.zan --no-stdlib -I first
    --pkg-dir "${first}" --pkg-dir "${discovery}/first/./" --pkg-dir second
    --pkg-dir loose --pkg-dir legacy --check-only --timings --emit-deps "${discovery}/roots.deps"
    WORKING_DIRECTORY "${discovery}" RESULT_VARIABLE rc OUTPUT_VARIABLE out ERROR_VARIABLE err TIMEOUT 30)
  string(FIND "${out}" "4 loaded (4 indexed)" match)
  if(NOT "${rc}" STREQUAL "0" OR match EQUAL -1)
    message(FATAL_ERROR "${first} changed package precedence or loose root discovery: ${out}${err}")
  endif()
  file(READ "${discovery}/roots.deps" deps)
  if(NOT deps MATCHES "Winner\\.zan" OR deps MATCHES "/second/")
    message(FATAL_ERROR "${first} resolved the wrong package: ${deps}")
  endif()
endforeach()
# AaZ and AbZ share their ends. Aa and BB also have the same base-31
# hash, so the five longer combinations below overflow one probe window.
set(scan "${WORK}/scan")
file(MAKE_DIRECTORY "${scan}/Names" "${scan}/Tools")
set(referenced AaZ AbZ T AaAaAa AaAaBB AaBBAa AaBBBB BBAaAa DuringRun AfterRun)
foreach(name IN ITEMS ${referenced} Hidden)
  file(WRITE "${scan}/Names/${name}.zan"
    "namespace Names; public class ${name} { public static int Read() { return 1; } }\n")
endforeach()
file(WRITE "${scan}/Tools/Item.zan" "namespace Tools; public struct Item { public int Value; }\n")
file(WRITE "${scan}/Names/Mapper.zan" "namespace Names; public delegate int Mapper(int x);\n")
string(REPEAT "Long" 65 prefix)
foreach(suffix IN ITEMS Aa BB)
  file(WRITE "${scan}/Names/${suffix}.zan" "namespace Names; public class ${prefix}${suffix} {}\n")
endforeach()
file(WRITE "${WORK}/app/scan.zan" [=[
using Names;
using Alias /* type */ = Tools.Item;
#if NEVER_ENABLED
using Missing.Inactive;
class Disabled { Hidden field; }
#endif
class Program {
    Alias item;
    Mapper map;
    static int Main() {
        string text = $"{T.Read()} {AaAaAa.Read()} {AaAaBB.Read()}";
        string verbatim = $@"{AaBBAa.Read()} {AaBBBB.Read()}";
        return AaZ.Read() + AbZ.Read() + AaZ.Read() + BBAaAa.Read() + AaAaAa.Read();
    }
}
]=])
# A long run of unique names bypasses the cache. Check dependencies
# on both sides of the repeated "class" token that resumes probing.
set(members "")
foreach(i RANGE 1 40)
  list(APPEND members "Fresh${i}")
endforeach()
list(JOIN members ", " members)
file(APPEND "${WORK}/app/scan.zan"
  "enum Series { ${members} }\n"
  "struct Tail { DuringRun field; }\n"
  "class LongReferences { AfterRun field; ${prefix}Aa one; ${prefix}BB two; ${prefix}Aa three; }\n")
foreach(mode IN ITEMS filtered unfiltered)
  if(mode STREQUAL "unfiltered")
    set(ENV{ZAN_NO_PULLIN_FILTER} 1)
  else()
    unset(ENV{ZAN_NO_PULLIN_FILTER})
  endif()
  execute_process(COMMAND "${ZANC}" app/scan.zan --no-stdlib -I "${scan}"
    --no-strict-null --check-only --emit-deps "${WORK}/scan.deps" WORKING_DIRECTORY "${WORK}"
    RESULT_VARIABLE rc OUTPUT_VARIABLE out ERROR_VARIABLE err TIMEOUT 30)
  if(NOT "${rc}" STREQUAL "0")
    message(FATAL_ERROR "${mode} identifier scan failed: ${out}${err}")
  endif()
  file(READ "${WORK}/scan.deps" deps)
  foreach(name IN ITEMS ${referenced} Item Mapper Aa BB)
    if(NOT deps MATCHES "/${name}\\.zan")
      message(FATAL_ERROR "${mode} missed ${name}: ${deps}")
    endif()
  endforeach()
  if((mode STREQUAL "filtered" AND deps MATCHES "/Hidden\\.zan") OR
     (mode STREQUAL "unfiltered" AND NOT deps MATCHES "/Hidden\\.zan"))
    message(FATAL_ERROR "${mode} incorrect handling of inactive reference: ${deps}")
  endif()
endforeach()
# Only the two entry dependencies are named up front. Discover the other
# files from each sibling in turn, with shared, cyclic and static references.
set(graph "${WORK}/graph")
file(MAKE_DIRECTORY "${graph}/Reach" "${graph}/Auxiliary")
file(WRITE "${WORK}/app/graph.zan"
  "using Reach; using Auxiliary; class Graph { Left a; Right b; static int Main() { return 0; } }\n")
file(WRITE "${graph}/Reach/Left.zan"
  "namespace Reach; public class Left { SharedOne a; SharedTwo b; LeftLeaf c; }\n")
file(WRITE "${graph}/Auxiliary/Right.zan"
  "using Reach; using static Reach.RightLeaf; namespace Auxiliary; public class Right { SharedOne a; public int Value() { return Read(); } }\n")
file(WRITE "${graph}/Reach/Shared.zan"
  "namespace Reach; public class SharedOne { Left cycle; } public class SharedTwo {}\n")
file(WRITE "${graph}/Reach/LeftLeaf.zan"
  "namespace Reach; public class LeftLeaf { Last next; }\n")
file(WRITE "${graph}/Reach/RightLeaf.zan"
  "namespace Reach; public class RightLeaf { public static int Read() { return 0; } }\n")
file(WRITE "${graph}/Reach/Last.zan"
  "using Auxiliary; namespace Reach; public class Last { Right cycle; }\n")
file(WRITE "${graph}/Reach/Unused.zan" "namespace Reach; public class Unused {}\n")
unset(ENV{ZAN_NO_PULLIN_FILTER})
execute_process(COMMAND "${ZANC}" app/graph.zan --no-stdlib -I "${graph}"
  --no-strict-null --check-only --emit-deps "${WORK}/graph.deps" WORKING_DIRECTORY "${WORK}"
  RESULT_VARIABLE rc OUTPUT_VARIABLE out ERROR_VARIABLE err TIMEOUT 30)
if(NOT "${rc}" STREQUAL "0")
  message(FATAL_ERROR "transitive import failed: ${out}${err}")
endif()
file(STRINGS "${WORK}/graph.deps" reachable)
list(TRANSFORM reachable REPLACE "^.*/" "")
if(NOT reachable STREQUAL "graph.zan;Left.zan;Right.zan;Shared.zan;LeftLeaf.zan;RightLeaf.zan;Last.zan")
  message(FATAL_ERROR "unexpected breadth-first dependency order: ${reachable}")
endif()
message(STATUS "exact-namespace import contract verified (filtered & unfiltered)")

# Regression for detached package repositories. The same file must still be
# checked as user code when passed directly, even in a directory named packages.
foreach(location upstream packages/Explicit)
  set(repo "${WORK}/${location}")
  file(MAKE_DIRECTORY "${repo}/src/Independent")
  file(WRITE "${repo}/zan.pkg" "name = \"Independent\"\nversion = \"1.0.0\"\n")
  set(service "${repo}/src/Independent/Service.zan")
  file(WRITE "${service}" [=[
namespace Independent;
public class Service {
    public static string Maybe(bool yes) { if (yes) { return "x"; } return null; }
    public static int Length() { return Maybe(true).Length; }
}
]=])
  file(WRITE "${WORK}/app/standalone.zan" [=[
using Independent;
class App { static int Main() { return Service.Length() - 1; } }
]=])
  set(flags --pkg-dir "${repo}" --no-stdlib -I "${STDLIB}" --check-only)
  execute_process(COMMAND "${ZANC}" "${WORK}/app/standalone.zan" ${flags}
    RESULT_VARIABLE rc OUTPUT_VARIABLE out ERROR_VARIABLE err TIMEOUT 60)
  if(NOT "${rc}" STREQUAL "0")
    message(FATAL_ERROR "${location} import failed: ${out}${err}")
  endif()
  execute_process(COMMAND "${ZANC}" "${service}" ${flags}
    RESULT_VARIABLE rc OUTPUT_VARIABLE out ERROR_VARIABLE err TIMEOUT 60)
  if("${rc}" STREQUAL "0" OR NOT "${out}${err}" MATCHES "E2083")
    message(FATAL_ERROR "${location} suppressed entry diagnostics: ${out}${err}")
  endif()
endforeach()
