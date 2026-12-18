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
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui/src/Zan/Gui/Widgets/Tabs.zan;--auto-stdlib${_gui_driver_tail}"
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
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui/src/Zan/Gui/Widgets/VirtualList.zan;--auto-stdlib;-g;--strict-runtime;--check-leaks;--arc-guard${_gui_driver_tail}"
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
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui/src/Zan/Gui/Graphics/Icons/Icon.zan;--auto-stdlib${_gui_driver_tail}"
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
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui.Charts/src/Zan/Gui/Charts/Chart.zan;--auto-stdlib;--package-project;${CMAKE_SOURCE_DIR};--subsystem;console;-g;--check-leaks;--arc-guard;--strict-runtime${_gui_driver_tail}"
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
  # 的日期落格与上色。读到 tests/fixtures/gui_charts/ 的官方 option，
  # 故 WORKDIR 给源树根、argv[0] 给 options 目录（用例内支持两种调用）。
  add_test(NAME conformance_gui_chart_calendar
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/chart_calendar_test.zan
      "-DZANC_ARGS=--auto-stdlib;-g;--strict-runtime;--check-leaks;--arc-guard${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_chart_calendar.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_chart_calendar${_conformance_suffix}${_exe_ext}
      -DSTDLIB_STAMP=${_stdlib_stamp}
      -DRUN_ARGS=${CMAKE_SOURCE_DIR}/tests/fixtures/gui_charts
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
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui/src/Zan/Gui/Graphics/Text/Text.zan${_gui_driver_tail}"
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
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui.DataTable/src/Zan/Gui/DataTable/DataTable.zan;--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_datatable.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_datatable${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  add_test(NAME conformance_gui_datatable_identity
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/datatable_identity_test.zan
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui.DataTable/src/Zan/Gui/DataTable/DataTable.zan;--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_datatable_identity.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_datatable_identity${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  add_test(NAME conformance_gui_datatable_query
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/datatable_query_test.zan
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui.DataTable/src/Zan/Gui/DataTable/DataTable.zan;--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_datatable_query.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_datatable_query${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  add_test(NAME conformance_gui_datatable_topn
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/datatable_topn_test.zan
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui.DataTable/src/Zan/Gui/DataTable/DataTable.zan;--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_datatable_topn.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_datatable_topn${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  add_test(NAME conformance_gui_datatable_multisort
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/datatable_multisort_test.zan
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui.DataTable/src/Zan/Gui/DataTable/DataTable.zan;--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_datatable_multisort.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_datatable_multisort${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  add_test(NAME conformance_gui_datatable_sparse_page
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/datatable_sparse_page_test.zan
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui.DataTable/src/Zan/Gui/DataTable/DataTable.zan;--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_datatable_sparse_page.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_datatable_sparse_page${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  add_test(NAME conformance_gui_datatable_query_source
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/datatable_query_source_test.zan
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui.DataTable/src/Zan/Gui/DataTable/DataTable.zan;--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_datatable_query_source.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_datatable_query_source${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  add_test(NAME conformance_gui_datatable_local_source
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/datatable_local_source_test.zan
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui.DataTable/src/Zan/Gui/DataTable/DataTable.zan;--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_datatable_local_source.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_datatable_local_source${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  add_test(NAME conformance_gui_datatable_query_plan_contract
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/datatable_query_plan_contract_test.zan
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui.DataTable/src/Zan/Gui/DataTable/DataTable.zan;--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_datatable_query_plan_contract.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_datatable_query_plan_contract${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  add_test(NAME conformance_gui_datatable_transaction
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/datatable_transaction_test.zan
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui.DataTable/src/Zan/Gui/DataTable/DataTable.zan;--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_datatable_transaction.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_datatable_transaction${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  add_test(NAME conformance_gui_datatable_query_transaction
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/datatable_query_transaction_test.zan
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui.DataTable/src/Zan/Gui/DataTable/DataTable.zan;--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_datatable_query_transaction.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_datatable_query_transaction${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  add_test(NAME conformance_gui_datatable_selection_model
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/datatable_selection_model_test.zan
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui.DataTable/src/Zan/Gui/DataTable/DataTable.zan;--auto-stdlib;-g;--strict-runtime;--check-leaks;--arc-guard${_gui_driver_tail}"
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
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui.DataTable/src/Zan/Gui/DataTable/DataTable.zan;--auto-stdlib;--package-project;${CMAKE_SOURCE_DIR};--subsystem;console;-g;--check-leaks;--arc-guard;--strict-runtime${_gui_driver_tail}"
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
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui.DataTable/src/Zan/Gui/DataTable/DataTable.zan;--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_datatable_realtime.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_datatable_realtime${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  add_test(NAME conformance_gui_datatable_tree
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/datatable_tree_test.zan
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui.DataTable/src/Zan/Gui/DataTable/DataTable.zan;--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_datatable_tree.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_datatable_tree${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  add_test(NAME conformance_gui_datatable_filtertree
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/datatable_filtertree_test.zan
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui.DataTable/src/Zan/Gui/DataTable/DataTable.zan;--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_datatable_filtertree.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_datatable_filtertree${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  add_test(NAME conformance_gui_datatable_formula
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/datatable_formula_test.zan
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui.DataTable/src/Zan/Gui/DataTable/DataTable.zan;--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_datatable_formula.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_datatable_formula${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  add_test(NAME conformance_gui_datatable_colchooser
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/datatable_colchooser_test.zan
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui.DataTable/src/Zan/Gui/DataTable/DataTable.zan;--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_datatable_colchooser.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_datatable_colchooser${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  add_test(NAME conformance_gui_datatable_masterdetail
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/datatable_masterdetail_test.zan
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui.DataTable/src/Zan/Gui/DataTable/DataTable.zan;--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_datatable_masterdetail.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_datatable_masterdetail${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  add_test(NAME conformance_gui_datatable_filterbar
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/datatable_filterbar_test.zan
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui.DataTable/src/Zan/Gui/DataTable/DataTable.zan;--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_datatable_filterbar.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_datatable_filterbar${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  # i18n: UI strings resolve through Lang (System.Globalization) keyed on the
  # English source; the pack covers a subset so the miss path stays exercised.
  add_test(NAME conformance_gui_datatable_i18n
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/datatable_i18n_test.zan
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui.DataTable/src/Zan/Gui/DataTable/DataTable.zan;--auto-stdlib${_gui_driver_tail}"
      -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/gui_datatable_i18n.out
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_gui_datatable_i18n${_exe_ext}
      -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)

  add_test(NAME conformance_gui_datatable_multirange
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/datatable_multirange_test.zan
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui.DataTable/src/Zan/Gui/DataTable/DataTable.zan;--auto-stdlib;-g;--strict-runtime;--check-leaks;--arc-guard${_gui_driver_tail}"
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
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui.DataTable/src/Zan/Gui/DataTable/DataTable.zan;--auto-stdlib${_gui_driver_tail}"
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
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui.DataTable/src/Zan/Gui/DataTable/DataTable.zan;--auto-stdlib${_gui_driver_tail}"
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
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui.DataTable/src/Zan/Gui/DataTable/DataTable.zan;--auto-stdlib${_gui_driver_tail}"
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
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui.DataTable/src/Zan/Gui/DataTable/DataTable.zan;--auto-stdlib${_gui_driver_tail}"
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
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui.DataTable/src/Zan/Gui/DataTable/DataTable.zan;--auto-stdlib${_gui_driver_tail}"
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
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui.DataTable/src/Zan/Gui/DataTable/DataTable.zan;--auto-stdlib${_gui_driver_tail}"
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
      "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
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
      "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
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
      "-DZANC_ARGS=--auto-stdlib${_gui_driver_tail}"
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
      datatable_office datatable_integrity datatable_enterprise_features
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
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui/src/Zan/Gui/Widgets/VisibleRowHost.zan;--auto-stdlib;--package-project;${CMAKE_SOURCE_DIR};--subsystem;console;-g;--check-leaks;--arc-guard;--strict-runtime${_gui_driver_tail}"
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
    templates/game/survivor/src/SurvivorGame.Combat.zan
    templates/game/survivor/src/SurvivorData.zan
    templates/game/survivor/src/SurvivorGame.zan
    templates/game/survivor/src/SurvivorHud.zan
    templates/game/survivor/src/SurvivorIcons.zan
    templates/game/survivor/src/SurvivorMenu.zan
    templates/game/survivor/src/SurvivorGame.Render.zan
    templates/game/survivor/src/SurvivorSim.zan
    templates/game/fps-3d/src/FpsGame.zan
    templates/game/fps-3d/src/FpsHud.zan
    templates/game/fps-3d/src/FpsMenu.zan
    templates/game/fps-3d/src/FpsScene.zan
    templates/game/fps-3d/src/FpsSim.zan
    templates/game/fps-3d/src/FpsSkin.zan
    templates/game/fps-3d/src/FpsStages.zan
    templates/game/fps-3d/src/FpsCrosshair.zan
    templates/game/fps-3d/src/FpsMarker.zan)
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

  if(APPLE)
    add_test(NAME case_gui_webview_macos
      COMMAND ${CMAKE_COMMAND}
        -DZANC=${_conformance_compiler}
        -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/webview_macos_test.zan
        -DSTDLIB_STAMP=${_stdlib_stamp}
        "-DZANC_ARGS=--auto-stdlib;--package-project;${CMAKE_SOURCE_DIR};--subsystem;console"
        -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/gui/webview_macos_test.out
        -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/case_gui_webview_macos${_exe_ext}
        -DWORKDIR=${CMAKE_SOURCE_DIR}
        -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
    set_tests_properties(case_gui_webview_macos PROPERTIES TIMEOUT 240 RUN_SERIAL TRUE)
  endif()

  # The Zan-side COM interop the WebView2 backend is built from (GUID
  # marshalling, vtable objects, slot dispatch, URL/profile helpers) is pure
  # computation; embedding a live browser is covered by the smoke test.
  # WebView.zan joins the list so the case can also pin the WebView2_2 slot
  # numbers and the "cookie queued until the native view exists" contract.
  add_test(NAME conformance_gui_webview_interop
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_conformance_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/gui/webview_interop_test.zan
      "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/packages/Zan.Gui.WebView/src/Zan/Gui/WebView/WebView.zan;${CMAKE_SOURCE_DIR}/packages/Zan.Gui.WebView/src/Zan/Gui/WebView/WebView2.zan;--auto-stdlib${_gui_driver_tail}"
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

