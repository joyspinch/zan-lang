# 运行时数据布局、ARC 与发布链接契约

## 三、运行时数据布局与内存所有权（Runtime / ARC）

27. **字典和集合的值哈希与保序**
   - `BuiltinPrelude` 用 `entries` 保存字典插入顺序，`buckets` 存哈希和下标。删除要释放条目并保留其他键的顺序，覆盖已有值要保持原下标。整数键先走 `HashKeyFast` 恒等定位，`maxProbe` 限制查找范围，探测退化后用 `HashKey` 混合散列重建。回归见 `dict_int_identity_fallback`、`dict_remove_churn`、`dict_update_iteration` 和 `tryget_pinyin`。
   - `EmitValueHash` 与 `EmitCmpPtr` 必须读取相同的实例存储，按特化后的字段类型和偏移访问，跳过填充和空载荷。值键不能依赖临时地址。正负浮点零和数值相同的小数必须散列一致。用 `value_hash` 检查复制键、扩容、去重和并发分片。
   - 显式泛型实参与绑定器共用 `TypeInterner.ResolvePrimitiveToken` 和 `ResolvePrimitiveName`。检查 `decimal` 实参是否按值特化，误入共享引用路径会引入装箱。裁剪时沿自动属性和内联数组扫描嵌套值，独立运行 `value_hash_nested_decimal` 可检出被其他小数表达式掩盖的运行时漏链。
28. **FFI 外部指针借用与内建所有权白名单**：
   - 动作：从 `DllImport` 外部返回的字符串是借用指针，运行时不释放、不下标；内建 API 若返回借用或托管字符串必须显式在借用白名单中登记。
   - 理由：防止跨 FFI 边界的野指针析构或托管堆内存泄漏。
29. **临时实参释放**。在集合查找、索引和删除操作中检查内联求值的临时对象，确保正常与异常出口各释放一次。
30. **异常路径**。异常通过错误返回通道传播。核对每个已求值实参的所有权及清理顺序，覆盖后续实参抛出、调用抛出与正常返回。
31. **委托双形态与闭包捕获保活**：
   - 动作：区分纯函数指针与携带上下文环境的闭包（Tagged Closure）；闭包跨调用帧逃逸或传递至异步线程时必须调用 ARC retain，并在执行入口校验 `ZAN_CLOSURE_TAG`。
   - 理由：确保被捕获的上下文变量在异步或脱钩执行期间生命周期完整。
32. **协程帧只许被 reap 一次（帧所有权契约）**：
   - 动作：给帧设置"自 awaiter"（`ASYNC_FRAME_AWAITER = 自身`、`AWAITER_STEP = __zan_co_reap`，即"任务完成即释放"）之前，必须确认没有第二条路径会再释放同一帧；带结果（keep_result）的帧不设自 awaiter，由用户侧 `reap` 释放，**两类帧的所有权契约不可混用**。
   - 理由：运行时 `__zan_co_frame_free` 的幂等守卫读帧首 8 字节的 `CO_DEAD` 位，但小对象分配器回收时把用户块首 8 字节写成 freelist 指针，守卫读到的已是垃圾 → 二次释放直接 double free（进程 abort）。实例：lambda 形态的 `Task.Run` 走 action 帧并自 reap，用户再读 `.Result`/`.Wait()` 又 reap 一次（该缺陷已按类型侧收口闭账，运行时仍缺幂等兜底，见 TASKS.md A380）。
   - 边界：运行时的守卫位不要放在分配器会回写的槽位（帧首 8 字节）；若要让 reap 幂等，标记必须落在分配器不覆盖的字段上。
33. **避免释放后读写**。释放前由仍存活的所有者清槽，确保多条清理路径互斥。分配器可重用已释放的内存，不能在其中保存或读取幂等标志。
34. **同一块内存有两条释放路径时，先定单一所有者，再谈幂等**：
   - 动作：动手改帧/缓冲区的释放协议前，先把"谁拥有它、什么时候交棒"写在纸上：完成路径与用户路径同时存在时，必须选一个做唯一 owner，另一个改成只观测（等状态、不释放）。把"两边都释放但加了守卫"当解决方案，等于把 double free 换成偶发 UAF。
   - 理由：`Task.Run(lambda)` 的 action 帧此前"完成路径 reap 一次 + 用户侧 reap 一次"，靠时序侥幸没炸；真正的收口是让类型区分两种帧（无结果 action 帧 vs 带结果 keep_result 帧），使误用在编译期被拒。
35. **集合元素槽位按「字」而非「个」计**：
   - 动作：`List<T>` 的元素槽步长是 `elem_slot_words(T)` 个 8 字节字（值结构体 >1 字，
     指针/整型/浮点为 1 字）；任何走槽下标的路径（索引读、Add/Insert/RemoveAt、
     AddRange、ToArray、Dict.Keys/Values、数组元素赋值）都必须用
     `slot_word_index(idx, words)` 换算，缓冲区字节数用 `cap * 8 * words`。
   - 理由：按「每元素 1 字」硬编码的路径在结构体元素上会只搬第一个字，
     读出来是全零（`List<Vector3>.AddRange` 的元素全 0），且缓冲区会越界写。
   - 边界：`elem_slot_words` 由结构体的 LLVM 布局算出；布局算不出来时
     （`llvm_scalar_size` 为 0）必须报错拒绝，而不是悄悄退化成 1 字。
36. **对象头、串头与数组头必须分开处理**。按 `docs/OBJECT_LAYOUT.md` 核对下列布局。

- 类对象头 8 字节，`p-8` 为 u32 引用计数，`p-4` 为类型与标志字。低 24 位为类型号，调试分配站点由侧表记录。整棵继承树有多态时才有 vptr。检查 16 字节对齐字段的前垫及释放基址。
- 堆字符串使用 12 字节头，`p-12` 是 UTF-8 字节长度，`p-8` 是引用计数。不要访问 `p-16` 至 `p-13`。紧凑静态字面量只有 8 字节头，`p-8` 是长度，`p-4` 的标签高位置位。先辨别标签再读取长度或执行 ARC。
- 构造字符串时写入字节长度与终止符。切片、查找和替换以记录长度为边界，覆盖空串、内嵌 NUL、多字节字符和字面量与堆串混用。数组使用独立的 16 字节头，禁止套用对象或串布局。

**分配密集代码的四道税：S-UNWIND 最小不动点、实参后于分配、构造体旧值读、48 字节类**（实证，2026-11-24）：
binary-trees（`new Node(Make(d-1), Make(d-1))`）1.86 s → 0.9 s（C malloc/free 1.1 s），
53 → 45 MiB。逐层病根：
- **收缩 pass 取了最小不动点**：被调者全部已证 nothrow 才记 nothrow，递归函数
  （Make 调 Make）永远停在 UNKNOWN，invoke、landing pad 与 EH 临时栈簿记全保留。
  改为最大不动点（先记 nothrow，只沿调用边传播"可抛"）。同时三处假"可抛"源：
  `mrs` 内联汇编（读 TSD）被当成未知间接调用；`pthread_*`/`getenv` 不在 native 名表；
  释放链（`zan_rt_release(_dyn)`、类/集合/数组释放、`__zan_arc_free`、经描述符/闭包
  头的析构间接调用）没标 nounwind——析构器被 E1016 拒收，释放链不跑用户代码，
  现由 `zan_mark_nounwind` 统一挂属性，证得 nothrow 的函数也挂 nounwind。
- **`new T(args)` 曾先分配再求实参**：新对象要进 EH 临时栈，实参调用又"看得见"它，
  内联构造体 `this.l = a` 的 `old = load` 折不成 null，`release_dyn(old)` 卡住
  retain(a)/release(临时量) 配对。现实参先求值（C# 同序；`emit_new_storage`），
  分配点索引仍在原位置预留（`emit_new_site`，站点编号不漂）。
- **GVN 折不掉新对象字段旧值**：活对象注册表调用与返回值捕获了指针，AA 认为任何
  调用都可能写它。晚期 ARC 收尾补了块内精确折叠 `late_fold_fresh_loads`（只跨
  不重叠的同对象 store、对分配前已存在值的 retain、不写内存的指令）。同处：
  `late_drop_tmp_pairs` 迭代到不动点（嵌套临时量一趟只配最内层）；nounwind 且无
  invoke/landingpad/tmp_unwind 的函数整体删 push/pop（`late_drop_dead_tmp`，跨块）；
  窗口允许"存 x 本身"（所有权转移）；`retain/release(null)` 直接删。
- **对象 40 字节进 48 字节类**：rt_mem 加 8 字节粒度"对象页"类（24..120 的奇数倍 8），
  只经 `zan_mem_obj_malloc`（`g->str_pages` 时 zan_rt_alloc 调它）。判据靠 LLVM 不变式：
  对齐 16 的类型尺寸必是 16 的倍数，`n % 16 == 8` 的对象天然只要 8 对齐。
- 内存地板（2026-11-25 已降）：8 字节头（u32 rc + u32 站点号）+ 仅多态树才有的 vptr 槽
  + 载荷，两指针节点 24 字节 vs C 16 字节（见上文"ARC 头"条）。
- 顺带修了 `zan_rt_defer_push` IR 弱回退把 (fn, obj) 调反成 obj(fn) 的潜伏崩溃。
- 钉子用例 `tests/conformance/arc_new_args_first.zan`（实参/构造体抛异常的释放）。排查手法：`ZAN_DUMP_LATE_ARC_IR`
  看晚期收尾前的 IR，`ZAN_LATE_ARC_STATS=1` 看配对数；分配器本身的份额用
  "C 版基准改链 zanrt_mem.o"单独量（0.68 s，比 libc 快一倍——瓶颈不在分配器）。

**弱字段存储不接管所有权——右值是 +1 临时时存储后必须释放**（实证，2026-11-02）：
`emit_rc_store_field` 的 weak 路径经 `emit_weak_store` 落槽后，若右值属于 owned
形态（`expr_yields_owned_rc_value`：弱字段读取提升出的 +1 强引用、`new`、无主
调用结果），必须补一次 `emit_rc_release_for_type`。强路径靠"消费 owned 右值"
吸收这个 +1，弱路径没有消费者，漏释放 = 这个 retain 永远还不掉：`a.weakF =
b.weakF` 每执行一次泄漏一个对象，stdlib `LinkedList.Remove` 的
`cur.next.prev = cur.prev` 曾因此让未 Clear 的链表整条释放不掉。二分时先区分
"弱读做接收者"（不泄漏）与"弱读做右值"（泄漏）——钉子用例
`tests/conformance/weak_store_owned_rhs.zan`。
`tests/conformance/weak_store_owned_rhs.zan`。

**guard 异常关键词分流次序与 out 实参落槽**（实证，2026-11-02）：
- `infer_guard_exception_sym` 按消息子串分流，次序敏感：division by zero →
  "not a valid"（→FormatException）→ "outside the range"（→Overflow）→
  "out of bounds"/"index"/"range"（→IndexOutOfRange）。新增 guard 消息先查子串
  污染——解析消息曾带 "(or out of range)" 尾巴，被 "range" 分支整体吃进
  IndexOutOfRange。int.Parse/Convert.ToInt* 的格式错与越界必须两条
  emit_runtime_check 分开发射才能分流成两种异常。
- out 实参取**槽位地址**不是值：AST_REF_ARG 走 `emit_ref_arg` 直接返回地址
  （内联 `out int v` 声明在该函数里建 alloca），裸标识符查 `local_find` 的
  alloca + `ol->type`，落槽统一走 `emit_typed_out_store`（处理整型宽度换算与
  ARC 旧值释放）。`emit_expr` 对标识符返回的是加载后的值，指针守卫静默跳写——
  int.TryParse 的 out 曾永不更新就是这一坑。
- long.Parse 全宽越界只能靠 strtoll 饱和置的 errno=ERANGE 判（`emit_errno_preset`
  按**目标** triple 选 TLS errno 地址），按 INT32 边界判会误杀合法值
  （3000000000、MaxValue 曾被拒）。


---

## 四、编译发布与驱动链接（Packaging & Cross-Linking）

**浏览器 DOM 目标与 WASI 命令的生命周期**。`web` 和 `wasm32` 共用
`wasm32-wasi` triple，但前者的 `main(0, 0)` 只初始化页面，返回后还要处理
DOM 事件。保持 `WebReactor` 缓存区分、`--no-entry` 和显式导出，避免
`crt1.o`、静态字段清理或阻塞式消息循环。改动 Web 宿主后通过
`scripts/build.ps1 -Sdk -Target cross_sysroots` 更新 `build/wasm32`。验证
`case_zanc2_web_dom`、`case_zanc2_wasm32_gui_present_smoke`。跨边界的字符串
使用 UTF-8 字节长度，判空后的 `string?` 和数组仍须按实际负载读取
`Length`，回归用例为 `case_nullable_reference_length`。
`WebDocument` 生成字段快照，同一字段共用槽号。`zan_next` 按批返回正数绑定槽、
负数请求或计时器槽，0 结束该批。列表 `zan_row` 为 -1 时传长度。文本列表用非负行号，
对象列表用 `-2-index` 选中行主键，再传非负列号。整批结束后按主键移动节点。
`WEB_ASYNC` 仅在绑定异步处理器时注入宿主。浏览器通过 idle hook 取回控制权；
响应到达后把挂起帧放回就绪队列，禁止阻塞式 `poll_oneoff`。`task.gate_park` 的票据标志
在 `LowerCallRaw` 中生成，须覆盖同类直接调用和限定调用。回归 `case_async_gate_lifetime`、
`case_zanc2_web_async` 和 `tests/wasm32/web_browsers.cjs`。
调用下一批前读完 UTF-8，Fetch 回调须在当前批次结束后分派。更改协议时同步
`Form.zan`、`zan-dom.js`、链接导出和 Web 缓存版本。资源版本按发布后的字节计算，
模块 URL 中的 `wasm` 参数必须传给实际的 WASM 请求。
路由通过 `zan_dispatch(0, ...)` 输入含查询串的片段，输出负槽的行号 `-9` 请求修改 hash。
`zan_next()` 返回 0 仍表示批次结束。`--compress-relocations` 仅用于无调试信息的 Web 发布。
`.gz` 按最终文件生成，解压后须逐字节一致。仅对 `application/wasm` 流式实例化，
缺少 API 或 MIME 不符时复用同一次响应。用 `web-orders` 检查子目录深链接、前进后退及压缩响应。
`WebStorage` 复用负请求槽和 `Park`。行号 `-10` 传写入值（含空串），`-11` 到 `-13` 分别传
Local、Session、IndexedDB 的键，`-14` 到 `-16` 删除对应键。读取和写入都在当前批结束后回调。
仅在 IndexedDB 事务 `complete` 后报告成功。`case_zanc2_web_async` 覆盖事务回滚及配额不足。
`--web-component` 输出 `component.html`、CSS 和 WASM。`--web-module` 由 `WebModulesBundle` 在链接前检查
`zan-web-v1` 头和内容摘要，发布后再核对落盘字节。组件的分派槽 0 传参数和挂载、卸载通知，行号 -17 发送消息。
`zan-component.js` 只共享编译结果，各实例独立挂载，断开时清理观察器和异步工作。PWA 安装跳过 `modules/`，
受控请求通过完整摘要校验才缓存。用 `web_components.cjs` 验证损坏后重试、共享下载、重挂与离线刷新，
`web_sdk.mjs` 验证包内 `web-components` 示例、宿主、依赖和压缩副本。

`--web-canvas` 只对 Web 开启真实 Zan.Gui 包解析和 CPU 离屏控件。`WebCanvas.zan` 持有表面，
`zan-canvas.js` 每帧在 `zan_present` 返回后重取内存，同步按像素步长复制 ARGB，避免跨内存扩容保留视图。
改动时同步 `Form.zan`、发布依赖、导出和缓存键。`web_sdk.mjs` 对照普通网页与混合网页，
`web_browsers.cjs` 验收实际像素和 DOM 降级。可空委托形参也要按底层签名解析方法组，见 `nullable_delegate_method_group`。
`--pwa` 只用于 Web 发布。`WebPwa` 用本次输入列出资源，避免旧输出和无关文件进入离线缓存。
`zan-sw.js` 在安装时逐项核对完整 SHA-256，激活后才清理同作用域旧缓存。不要提前 `skipWaiting()`，
以免未关闭的页面混用新旧资源。用 `web_pwa.cjs` 验证单字节损坏、离线片段路由、激活与注销。
Chromium 隐身模式会拒绝安装，验收安装条件需要临时普通配置。
发布 SDK 时，压缩包验收须带 `--web`。本地可用
`node tests/wasm32/web_sdk.mjs <SDK根目录> _scratch/web-sdk-check`
验证包内依赖与事件分派，详见 `docs/BUILD_TOOLCHAIN.md`。

37. **驱动运行时打包与 LLVM 模块生命周期顺序**：
   - 动作：驱动 manifest 中的条件依赖符号前缀（如 `WebView`, `Cef` 等）必须在释放 LLVM 模块前预缓存至 `prefix_cache`，禁止在 `zan_irgen_release_llvm` 后调用模块遍历 API。
   - 理由：LLVM 模块销毁后指针置空，再次遍历会导致进程异常崩溃。
38. **按需拉入与运行时依赖前缀触发**：
   - 动作：标准库与驱动的按需拉入应基于符号消费触发，避免无条件的粗粒度导入引入沉重的多线程或特定平台运行时依赖。
   - 理由：减少单执行文件的发布体积，避免无用依赖拖慢启动性能。
39. **iOS Mach-O 交叉编译平台标记与原生外壳驱动内嵌**：
   - 动作：交叉编译生成 iOS ARM64 运行时对象时，必须指定 `-target aarch64-ios`（严禁使用 `aarch64-macos` 代替），避免 `ld64.lld` 因平台头标识不符（`has platform macOS, which is different from target platform iOS`）拒绝合流。iOS 上的 GUI/图像/音视频已是纯 Zan 实现（`packages/` 内 Platform/Ios 等），随程序一同编译进可执行文件；冻结 C 驱动对象 `zanrt_gui.o`/`zanrt_image.o` 等已从 `toolchain/` 删除，不得再恢复。
   - 理由：iOS 设备禁止动态加载未签名的第三方 dylib，所有 GUI 视图生命周期、Retina 触控、2D 软件光栅与图像解码器都必须静态合流进可执行 Mach-O，确保输出的标准 `.ipa` 即装即用。
   - 边界：交叉目标引用 libc 符号必须按**目标**平台选名字，不许按宿主
     `#if defined(_WIN32)` 选——Windows 宿主编 macOS 时 IR 名 `_errno`
     会被 Mach-O 再加一个前导下划线变成 `__errno`，而 libSystem 导出的
     C 符号是 `__error`。这类错链接期才炸、且炸在离病灶最远的调用点上
     （实例：`Convert.ToInt*` 字符串路径的 ERANGE 探针发 `__errno`，
     ff_bidi_demo 交叉编 macos-arm64 链接失败；已改 irgen_call.c 按
     target_triple/目标标志选 `__error`/`__errno`/`__errno_location`/
     `_errno`，分支次序对齐 Socket.zan 的 DllImport 守卫）。
40. **iOS CoreText 字体生命周期、主线程呈现与触控事件流纪律**：
   - 动作：(1) 通过 UIKit `[UIFont systemFontOfSize:]` 桥接获取系统字体后，必须显式 `CFRetain` 并常驻全局字号索引表（`g_font_table[128]`），其 ascent/height 度量必须持久化缓存，禁止在文本测量或光栅化完成时直接调用 `CFRelease` 释放系统单例，防止内部度量数据归零引发排版坍塌；(2) CoreText 绘制采用正向坐标系光栅化，基线锚定 `descent + 1.0`，内存行索引直接按 `mask[py * tw]` 正向写入 Zan 软件表面，严禁在写入时做垂直翻转（`th - 1 - py`），否则会导致字形 180 度上下倒置；(3) iOS CALayer 的 `setContents:` 与 `CATransaction` 提交必须通过 `dispatch_sync_f` 派发至主线程（`_dispatch_main_q`）执行，禁止在后台工作线程直接 flush；(4) 触控滑动判定阈值（slop）设定为 `6.0f * scale`（6pt），滚轮事件在队列中实施增量合并（coalescing），并在拖拽释放时标记 `flag = 1` 抑制误触。
   - 理由：UIFont 在 iOS 内部由 UIKit 统一管理引用计数，过度释放破坏单例内存引发度量归零与中文降级回退（问号乱码/像素风）；CGBitmapContext 在 iOS 内存布局中第 0 行为顶部，反向 blit 会造成字形上下颠倒；CoreAnimation 事务在非主线程提交会被系统延迟至未知主循环周期，导致拖动画面延迟极高（卡顿迟钝）。
41. **批量构建**。遵循当前项目的编译入口和有序源清单。检查进程是否启动、退出码、首条诊断与实际产物。大项目先核对平台命令行长度限制，不能用日志里没有错误代替成功证据。
42. **跨挂起点的值**。按调用绑定结果区分任务句柄与普通值。挂起前求值的接收者、参数和局部变量要保活到恢复后。用正常、取消和异常路径检查结果交接和释放次数。

前端改动涉及共享源码时核对编译器和语言服务器的源清单。用更新后的 `zan-lsp` 验证真实诊断与编辑恢复。

**普通构建也是 closed-world 反射：只经 Invoke 按名调用的方法须显式保留**（实证，2026-11-25）：
非 `-g` 的普通构建与 `--publish` 同口径裁剪反射桩（`emit_target.c` 的 `closed_world`），
静态上没人调用、只在标记里 `@click="HitMe"` 按名出现的方法，桩被裁掉后 `HasMethod`
仍为真（对账通过），`Invoke` 却静默什么也不做——症状是"点了没反应"、不报错。
`On<大写>` 名字被 `refl_is_framework_hook_name` 兜住，所以多数窗体看不出来。
设计稿处理器名由 `zan_embed_collect_html_handlers_ex` 收集（工程 `src/` 递归 + 普通构建
另扫显式输入所在目录本层，对齐运行期 `HtmlDocs.Find` 的查找面）；新增"只按名调用"的
入口时同样要进这张保留表。探针写法注意：探针里顺手写一句 `obj.Invoke("名字")` 会
让该名字静态可见、问题消失——复现要去掉一切同名字面量。

## 五、运行时来源与发布

开发编译器可按需从源码生成并缓存运行时。发行 SDK 可按目标自动选择 `toolchain/runtime-bundles/<目标>/`。核对实际日志、目标、清单和链接输入，修改内核后重建对应预编译包。`--runtime-dir` 校验内容一致性，发行来源要单独确认。

维护预编译包时按 `docs/BUILD_TOOLCHAIN.md` 选择 `pure_zan_runtime` 或单目标。使用 `tests/driver_platform/runtime_bundle.py` 核实清单、链接闭包和真实消费者。只分发清单列出的文件，宿主执行结果与交叉目标链接结果分开报告。

## 六、纯 Zan 侧 EH 与 async 的底层不变量（2026-12-04 实测）

- **EH 是零 SJLJ 的错误返回通道**：`src/compiler/Codegen/EhCodegen.zan` 发射的异常路径
  基于 `src/runtime/Core/CoreEh.zan` 的 TLS `CoreEhTls`（`CurrentExc` / `PendingExc` /
  `TryDepth`），运行时用 FLS / `pthread_key`，无 `_setjmp` / `longjmp`、无模块级
  `@zan_eh_top`、无 volatile alloca。`src/runtime/**` 全库 `longjmp` 与 `zan_eh_throw_impl`
  均为 0 处，`_setjmp` 只剩 wasm 兼容桩与注释。读旧代码时注意 `src/compiler/Mir/Lower/MirLowerer.zan`
  曾有描述 SJLJ 的过期注释（2026-12-04 已订正）。目标形态是 `docs/OBJECT_LAYOUT.md §5.2`
  的 `swifterror` / 隐式错误返回通道 ABI，**尚未落地**。
- **async 走多 worker work-stealing 调度器，不是内联私有调度器**：
  `src/compiler/Codegen/AsyncCodegen.zan` 发射 `"ZCOF"` 挂起帧
  （`OffSelfStep = 64` 是**帧内字段偏移**，不是调度器体积），
  直连 `src/runtime/io/rt_io_sched.zan` 的多 worker work-stealing 调度器
  （`zan_co_sched_init` / `zan_co_sched_run_until` / `zan_co_sched_run` / `zan_co_ready`）；
  延时经 `zan_co_delay` → `IoPlat.TimerDelay` → `src/runtime/sched/RtTimerCore.zan`
  的分层时间轮。
