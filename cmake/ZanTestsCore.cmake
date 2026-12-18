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
# than a separately built copy. Note: these test targets depend on zanrt_*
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
if(ZAN_PURE_ZAN_CTEST_LINK)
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


if(WIN32)
  add_test(NAME compiler_windows_gpu_preference
    COMMAND ${CMAKE_COMMAND} -DZANC=${_zanc2_tool_compiler}
      -DROOT=${CMAKE_SOURCE_DIR}
      -DWORK=${CMAKE_BINARY_DIR}/cases/compiler_windows_gpu_preference
      -P ${CMAKE_SOURCE_DIR}/tests/run_windows_gpu_preference.cmake)
  set_tests_properties(compiler_windows_gpu_preference PROPERTIES TIMEOUT 420)
endif()

add_test(NAME unit_zan_pm_cli
    COMMAND ${CMAKE_COMMAND}
      -DZAN_PM=${_zan_pm_exe}
      -DWORK_DIR=${CMAKE_SOURCE_DIR}/_scratch/test_pm_cli
      -P ${CMAKE_SOURCE_DIR}/tests/run_pm_cli.cmake)
set_tests_properties(unit_zan_pm_cli PROPERTIES TIMEOUT 30)

if(ZAN_PYTHON_EXE)
  add_test(NAME unit_zan_pm_github
    COMMAND ${ZAN_PYTHON_EXE} -I -B ${CMAKE_SOURCE_DIR}/tests/test_pm_github.py ${_zan_pm_exe})
  set_tests_properties(unit_zan_pm_github PROPERTIES TIMEOUT 120)
endif()

# C# 对照语料接进门禁（tests/csharp_compat/）：.expected 就是 C# 程序的实测
# 输出，所以门禁只跑 Zan 一侧、不需要 .NET SDK。pass 用例必须逐字节吻合；
# xfail 用例必须仍然不吻合——否则 xfail 标记过期，run_oracle.py 会报 XPASS，
# 防止"已知红灯"变成永久豁免。这套语料此前没有任何门禁在跑。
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

# 运行期诊断：子窗 html 声明了未注册的处理器 → OpenHost 装配期
# fail-fast 并列出缺失名（DocWire.CheckHandlers）。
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

# An async lambda has its own coroutine frame. A plain lambda cannot suspend.
add_test(NAME diag_await_in_lambda
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/await_in_lambda.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_await_in_lambda${_exe_ext}
    "-DEXPECT_REGEX=.await. requires an async lambda"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_await_in_lambda PROPERTIES TIMEOUT 60)

add_test(NAME diag_cs_invalid_forms
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/cs_invalid_forms.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_cs_invalid_forms${_exe_ext}
    "-DZANC_ARGS=--auto-stdlib;--check-only"
    "-DEXPECT_REGEX=error: \\[S0110\\]" "-DEXPECT_ERROR_LINES=5;7"
    -DEXPECT_EXTRA_CODE=S0116 "-DEXPECT_EXTRA_LINES=8;9" -DEXPECT_ERROR_COUNT=4
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_cs_invalid_forms PROPERTIES TIMEOUT 60)

add_test(NAME diag_await_in_lock
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/await_in_lock.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_await_in_lock${_exe_ext}
    "-DEXPECT_REGEX=error: \\[S0131\\]" "-DEXPECT_ERROR_LINES=11;13;14;15" -DEXPECT_ERROR_COUNT=4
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

add_test(NAME diag_generic_struct_cycle
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/generic_struct_cycle.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_generic_struct_cycle${_exe_ext}
    "-DEXPECT_REGEX=circular struct layout involving 'Loop'"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_generic_struct_cycle PROPERTIES TIMEOUT 60)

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


