# End-to-end Zan.Gui jsonkeys=iconlist trimming + static Control.Kind() gate (B-ID244 ②④):
#   1. iconlist = home,search merges baseline widget icons + requested keys (~27 of 1000+ Tabler icons).
#   2. iconlist = =home overrides baseline and keeps only the single key 'home'.
#   3. Built-in Control subclasses (ColorPicker, DatePicker, Dropdown, PopupControl, RichMenu, SelectBox)
#      report static Kind() without reflection.
cmake_policy(SET CMP0012 NEW)
if(NOT ZANC OR NOT OUT_EXE OR NOT WORKDIR OR NOT REPO_ROOT)
  message(FATAL_ERROR "run_gui_icon_jsonkeys.cmake: ZANC, OUT_EXE, WORKDIR and REPO_ROOT are required")
endif()

set(stage_dir ${WORKDIR}/gui_icon_jsonkeys_stage)
file(REMOVE_RECURSE ${stage_dir})
file(MAKE_DIRECTORY ${stage_dir}/src)

file(WRITE ${stage_dir}/zan.proj "name = IconTrimTest\ntype = gui\nentry = src/Main.zan\ntarget = exe\ncapabilities = [\"Clipboard\", \"File\", \"Native\"]\niconlist = home,search\n")
file(WRITE ${stage_dir}/src/Main.zan [=[
using System;
using Zan.Gui;
using Zan.Gui.Widget;

class IconTrimTest {
    static void Check(bool ok, string msg) {
        if (!ok) { throw new Exception("FAIL: " + msg); }
    }

    public static void Main() {
        int cnt = IconSvgData.Count();
        Check(cnt > 2 && cnt < 60, "expected baseline + home + search trimmed icon count, got " + Convert.ToString(cnt));
        Check(IconSvgData.IndexOf("home") >= 0, "requested icon 'home' missing");
        Check(IconSvgData.IndexOf("search") >= 0, "requested icon 'search' missing");
        Check(IconSvgData.IndexOf("check") >= 0, "baseline icon 'check' missing");
        Check(IconSvgData.IndexOf("activity-heartbeat") < 0, "unrequested icon should be pruned");

        Check(new ColorPicker().Kind() == "ColorPicker", "ColorPicker.Kind");
        Check(new DatePicker().Kind() == "DatePicker", "DatePicker.Kind");
        Check(new Dropdown<string>().Kind() == "Dropdown", "Dropdown.Kind");
        Check(new PopupControl().Kind() == "PopupControl", "PopupControl.Kind");
        Check(new RichMenu().Kind() == "RichMenu", "RichMenu.Kind");
        Check(new SelectBox().Kind() == "SelectBox", "SelectBox.Kind");
        Console.WriteLine("GUI_ICON_JSONKEYS_AND_KIND_OK");
    }
}
]=])

execute_process(
  COMMAND ${ZANC} ${stage_dir}/src/Main.zan --auto-stdlib --package-project ${REPO_ROOT}
    --publish --no-strict-null --no-strict-sendable -Oz -D ZAN_GUI_CPU_ONLY -D ZAN_GUI_LEAN
    -o ${OUT_EXE}
  RESULT_VARIABLE build_rc
  OUTPUT_VARIABLE build_out
  ERROR_VARIABLE  build_err)
if(NOT build_rc EQUAL 0)
  message(FATAL_ERROR "icon trim exe build failed (rc=${build_rc})\n${build_out}${build_err}")
endif()

execute_process(
  COMMAND ${OUT_EXE}
  WORKING_DIRECTORY ${stage_dir}
  RESULT_VARIABLE run_rc
  OUTPUT_VARIABLE run_out
  ERROR_VARIABLE  run_err)
if(NOT run_rc EQUAL 0)
  message(FATAL_ERROR "icon trim exe run failed (rc=${run_rc})\nstdout:\n${run_out}\nstderr:\n${run_err}")
endif()
string(STRIP "${run_out}" actual)
if(NOT actual STREQUAL "GUI_ICON_JSONKEYS_AND_KIND_OK")
  message(FATAL_ERROR "unexpected output: '${actual}'")
endif()

# Verify explicit override '=home' omits baseline
file(WRITE ${stage_dir}/zan.proj "name = IconTrimTest\ntype = gui\nentry = src/Main.zan\ntarget = exe\ncapabilities = [\"Clipboard\", \"File\", \"Native\"]\niconlist = =home\n")
file(WRITE ${stage_dir}/src/Main.zan [=[
using System;
using Zan.Gui;

class IconTrimOverrideTest {
    static void Check(bool ok, string msg) {
        if (!ok) { throw new Exception("FAIL: " + msg); }
    }

    public static void Main() {
        Check(IconSvgData.Count() == 1, "expected exactly 1 icon with '=home'");
        Check(IconSvgData.IndexOf("home") >= 0, "override icon 'home' missing");
        Check(IconSvgData.IndexOf("check") < 0, "baseline icon should be excluded on '=home' override");
        Console.WriteLine("GUI_ICON_OVERRIDE_OK");
    }
}
]=])

execute_process(
  COMMAND ${ZANC} ${stage_dir}/src/Main.zan --auto-stdlib --package-project ${REPO_ROOT}
    --publish --no-strict-null --no-strict-sendable -Oz -D ZAN_GUI_CPU_ONLY -D ZAN_GUI_LEAN
    -o ${OUT_EXE}
  RESULT_VARIABLE ovr_build_rc
  OUTPUT_VARIABLE ovr_build_out
  ERROR_VARIABLE  ovr_build_err)
if(NOT ovr_build_rc EQUAL 0)
  message(FATAL_ERROR "icon override build failed (rc=${ovr_build_rc})\n${ovr_build_out}${ovr_build_err}")
endif()

execute_process(
  COMMAND ${OUT_EXE}
  WORKING_DIRECTORY ${stage_dir}
  RESULT_VARIABLE ovr_run_rc
  OUTPUT_VARIABLE ovr_run_out
  ERROR_VARIABLE  ovr_run_err)
if(NOT ovr_run_rc EQUAL 0)
  message(FATAL_ERROR "icon override run failed (rc=${ovr_run_rc})\nstdout:\n${ovr_run_out}\nstderr:\n${ovr_run_err}")
endif()
string(STRIP "${ovr_run_out}" ovr_actual)
if(NOT ovr_actual STREQUAL "GUI_ICON_OVERRIDE_OK")
  message(FATAL_ERROR "unexpected override output: '${ovr_actual}'")
endif()

file(REMOVE_RECURSE ${stage_dir})
message(STATUS "gui_icon_jsonkeys_and_kind: iconlist baseline + override + static Kind() verified")
