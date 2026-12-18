# End-to-end Zan.Gui compile-time AOT HTML+CSS generator contract (B-ID248 ③):
#   1. Compiles AotDemoForm.zan (annotated with [HtmlView("AotDemoForm.html")]) under
#      --publish -Oz --emit ll: verifies precompiled .rodata ZCSS binary constant and
#      Rule 18 widget pruning (zero ControlFactory_Create pull-in).
#   2. Compiles & runs AotDemoForm.exe offscreen: verifies typed id fields, .rodata CSS
#      StyleBox values, direct method-group events, reactive Signal<T>, and plain bindings.
#   3. Compiles an invalid [HtmlView] fixture: verifies exact .html:line:col G1001/G1007 errors.
cmake_policy(SET CMP0012 NEW)
if(NOT ZANC OR NOT SRC OR NOT OUT_EXE OR NOT WORKDIR OR NOT REPO_ROOT)
  message(FATAL_ERROR "run_gui_aot_view.cmake: ZANC, SRC, OUT_EXE, WORKDIR and REPO_ROOT are required")
endif()

set(stage_dir ${WORKDIR}/gui_aot_view_stage)
file(REMOVE_RECURSE ${stage_dir})
file(MAKE_DIRECTORY ${stage_dir})

set(out_ll ${stage_dir}/aot_demo.ll)
execute_process(
  COMMAND ${ZANC} ${SRC} --auto-stdlib --package-project ${REPO_ROOT}
    --publish --no-strict-null --no-strict-sendable -Oz -D ZAN_GUI_CPU_ONLY -D ZAN_GUI_LEAN
    --emit ll -o ${out_ll}
  RESULT_VARIABLE ll_rc
  OUTPUT_VARIABLE ll_out
  ERROR_VARIABLE  ll_err)
if(NOT ll_rc EQUAL 0)
  message(FATAL_ERROR "AOT IR emit failed (rc=${ll_rc})\n${ll_out}${ll_err}")
endif()

file(READ ${out_ll} ir_text)
string(FIND "${ir_text}" "@zan_embed_rodata_" hit_ro)
string(FIND "${ir_text}" "ZCSS" hit_zcss)
string(FIND "${ir_text}" "ControlFactory_Create" hit_cf)
if(hit_ro EQUAL -1 OR hit_zcss EQUAL -1)
  message(FATAL_ERROR "expected precompiled .rodata ZCSS blob in LLVM IR")
endif()
if(NOT hit_cf EQUAL -1)
  message(FATAL_ERROR "Rule 18 regression: ControlFactory_Create should be pruned from AOT view")
endif()

execute_process(
  COMMAND ${ZANC} ${SRC} --auto-stdlib --package-project ${REPO_ROOT}
    --publish --no-strict-null --no-strict-sendable -Oz -D ZAN_GUI_CPU_ONLY -D ZAN_GUI_LEAN
    -o ${OUT_EXE}
  RESULT_VARIABLE build_rc
  OUTPUT_VARIABLE build_out
  ERROR_VARIABLE  build_err)
if(NOT build_rc EQUAL 0)
  message(FATAL_ERROR "AOT exe build failed (rc=${build_rc})\n${build_out}${build_err}")
endif()

execute_process(
  COMMAND ${OUT_EXE}
  WORKING_DIRECTORY ${stage_dir}
  RESULT_VARIABLE run_rc
  OUTPUT_VARIABLE run_out
  ERROR_VARIABLE  run_err)
if(NOT run_rc EQUAL 0)
  message(FATAL_ERROR "AOT exe run failed (rc=${run_rc})\nstdout:\n${run_out}\nstderr:\n${run_err}")
endif()
string(STRIP "${run_out}" actual)
if(NOT actual STREQUAL "GUI_AOT_VIEW_OK")
  message(FATAL_ERROR "unexpected AOT output: '${actual}'")
endif()

# Verify exact .html:line:col compile-time diagnostics (G1001 unknown widget + G1007 missing handler)
file(WRITE ${stage_dir}/Broken.html "<div>\n  <zan-no-such-widget id=\"x\" />\n  <button @click=\"MissingHandler\">Go</button>\n</div>\n")
file(WRITE ${stage_dir}/Broken.zan "using System;\nusing Zan.Gui;\nusing Zan.Gui.Markup;\nusing Zan.Gui.Markup.Forms;\n[HtmlView(\"Broken.html\")]\npublic partial class BrokenView : Form {\n    public static void Main() {}\n}\n")
execute_process(
  COMMAND ${ZANC} ${stage_dir}/Broken.zan --auto-stdlib --package-project ${REPO_ROOT}
    --check-only -D ZAN_GUI_CPU_ONLY -D ZAN_GUI_LEAN
  RESULT_VARIABLE bad_rc
  OUTPUT_VARIABLE bad_out
  ERROR_VARIABLE  bad_err)
if(bad_rc EQUAL 0)
  message(FATAL_ERROR "expected compile failure for Broken.html, but succeeded")
endif()
string(FIND "${bad_err}" "Broken.html:2:3: error: [G1001]" hit_g1001)
string(FIND "${bad_err}" "Broken.html:3:19: error: [G1007]" hit_g1007)
if(hit_g1001 EQUAL -1 OR hit_g1007 EQUAL -1)
  message(FATAL_ERROR "missing expected .html:line:col diagnostics:\n${bad_err}")
endif()

file(REMOVE_RECURSE ${stage_dir})
message(STATUS "gui_aot_view: .rodata ZCSS + Rule 18 pruning + runtime parity + .html:line:col diags verified")
