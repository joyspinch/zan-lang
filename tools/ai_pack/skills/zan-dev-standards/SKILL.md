---
name: zan-dev-standards
description: Zan 开发规范总纲——开发工作流闭环、代码规范（自绘禁令等）、验证纪律、经验沉淀纪律。用 Zan 写任何程序（GUI/游戏/服务端/工具）、改 stdlib、packages、templates、examples，做实机验证与调试时使用；验证/并发逐坑细节在 references/verification.md。
---

# Zan 开发规范总纲

- **唯一工程总纲（SSOT）**：全生态研发红线、四大北极星、包内分层解耦五条硬规则、目录骨架与 `≤15` 阈值、数据库双红线、前后端统一契约、唯一 `build/` + `build/_probe/` 路径与统一机检门禁，均以 `docs/standards/CONSTITUTION.md` 与 `docs/standards/FRONTEND_CONSTITUTION.md` 为唯一真源（本 skill 不重复抄录总纲正文，改动总纲或技能后运行 `python3 scripts/sync_standards.py` 同步）。
- **本 skill 定位**：聚焦 Zan 开发工作流闭环、具体语言/编译/运行时踩坑与验证/沉淀纪律。
- **领域细则**：GUI 排版见 `gui-design`；游戏帧循环见 `game-dev`；服务端架构见 `server-dev-standards`；数据建模见 `data-modeling`；SQL 细则见 `server-db-design`；编译器内部契约见 `zan-compiler-internals`；版本提交/任务台账/会话卫生见 `zan-workflow`。

## 一、开发工作流（固定闭环）

1. **定向**：明确改的是哪一层（编译器/stdlib/模板/应用代码），读相邻同类的
   现有代码作为风格与写法基准。
2. **查证后再写**：不确定的 API 用符号索引（zan_api_search/zan_lookup_symbol）
   查到签名再落笔，禁止凭印象造接口。
3. **编译-运行-验证**：`zanc <file.zan> --auto-stdlib -o out` 后必须运行
   并观察输出；"编译过了"不是完成标准。
4. 主仓编译器、运行时和标准库行为修改补 `tests/conformance/` 回归。默认构建只需主仓源码。已有 `zanc` 独立输出可并行，共享构建用 `scripts/build.ps1`，Windows 上完整 SDK 须加 `-Sdk`。
5. 编辑循环用探针与编译判定。收口时单跑 `ctest --test-dir build -R "^case_<name>$"`，确认命中。一轮验证一次，整档只在用户点名或发布门槛运行。编译器缺陷走最小复现、根因修复、回归和自然写法。
6. 包实现和包测试在独立仓维护。主仓 `packages/` 由 `tools/sdk_packages/zan.lock` 恢复。改公共 API 核对独立包、`templates/`、`examples/` 的消费者，按 `zan-sdk-agent` 选择包仓回归或 SDK 集成检查。
7. 模板验证复用项目脚手架，核对占位符、入口、目标与文件重命名。跳过生成步骤会把未展开的模板误判为编译失败。

8. **跨平台模板不固化开发机目标，实例配置以用户选择为准**：通用模板省略
   固定平台；创建项目时按键覆盖用户显式选择，不能只在键缺失时追加，也不能
   依赖图标等可选资源是否存在。未选择时按宿主 OS 与架构回退；读取平台只解析
   对应字段，禁止全文搜平台名。模板复制曾保留 Windows 默认值吞掉向导选择，
   而本机编译仍通过；验证必须断言生成的配置，并覆盖已有键、缺失键和多平台。
   模板自带的 zan.proj 同理要参数化：写死的 `name=` 会被发布管线读走当产物名
   （gui-workbench 实案：项目叫别的名字，发布出来还是模板名）；模板里的死键
   （`auto_stdlib` 全仓无消费方）与手搓平台 API（kernel32 设环境变量在非
   Windows 静默失效，stdlib 已有跨平台对应物时必须换）都是同族债。

9. **跨平台基础能力在库内统一，宿主系统不决定应用目标**：先查已有门面，缺后端
   时补库；公共参数和返回类型不能随平台变化，应用侧不为同一能力复制系统调用。
   为什么：信号量句柄曾在 Windows 返回 nint、POSIX 返回 string，使用者被迫写
   平台分支；统一为不参与 ARC 的句柄后，同一用例可直接在两端编译运行。
10. **跨平台回归验证语义，不复制宿主金样**：覆盖 Unicode、空格、系统工具缺失
    和平台合法的文件名；启动成功只证明 exec/系统处理器被启动，不证明目标完成。
    为什么：反斜杠在 POSIX 是合法文件名字符，Windows 金样会误报；双 fork 只等
    中间子进程会把最终 exec 失败误报成功。交叉编译与目标实机运行分开报告。
11. **新增 cmake 脚本的循环用 `foreach(... RANGE ...)`，不要用 `for(... RANGE ...)`**：
    本仓库工具链是 CMake 4.x，`for()` 在脚本模式下不再解析（报 "Flow control
    statements are not properly nested" 或 "Unknown CMake command for"），
    `foreach(RANGE)` 在各版本都能用。
    为什么：`for()` 的报错指向 `endforeach()`，看起来像"括号没配平"，实际是命令
    本身不可用，排查方向完全会被带偏。
12. 跨包改动先定位接口、实现、消费方与验收用例。语义存疑时先跑最小探针，再验证真实业务路径。

## 二、工程判断与协作

- 用符号、调用点和诊断缩小阅读范围。并发编辑、索引陈旧或工具输出截断时重新核实关键片段。
- 遇到问题先列可验证的原因，优先做低成本且能区分原因的检查。保留用户和其他会话的改动。
- 说明交付结果、关键依据、验证范围和遗留风险。提交与发布遵循当前项目约定及授权范围。

## 三、代码规范

- **用路径定位职责，用名字定位实现**。先按业务域、子功能和职责分目录。新功能沿用同级目录和命名空间，独立类型各用区分大小写的同名文件，分片用 `类型.职责.zan`。例如 `Orders.zan` 声明 `Orders`，`Orders.Export.zan` 只负责该类型的导出。独立的 `OrderExporter` 放到 `OrderExporter.zan`。避免用 `Misc`、`Utils2`、`Part3` 隐藏职责。
- **控制单层目录密度（主仓与所有新包通用）**。单个目录下平铺的独立 `.zan` 文件建议 **≤ 15 个**（同类型 `partial` 分片计为一个逻辑单元，分片过多时可独立建目录）；超过且存在 2 组以上独立职责时按明确职责拆子目录（如 `Lower/`、`Opt/`、`Analysis/`、`Verify/`、`Emit/`），**禁止**建 `Misc/`、`Common/`、`Helpers/`、`Utils/` 杂物间，避免人和 AI 反复翻读数十个平铺文件。由于 `using A;` 不级联加载 `A.B`，新包应在设计期划清目录与子命名空间；存量公开 API 拆分时区分内部整理与公开子命名空间迁移。
- **评审时反查一次**。从按钮、命令、游戏输入或 HTTP 动词和路径，按目录推到文件、类型和方法，核对实际状态变更。涉及持久化时再从物理字段反查实体、写入和读取方。找不到时先修正职责边界、命名或显式映射。改名检查构建清单、模板替换、资源、测试、文档和外部兼容性。保留必要入口与生成器契约，迁移和业务改动分开验证。

- **GUI 与游戏排版及实体建模统一规范（Flex + Float 单轨化，废除双轨与旧式 Dock）**：
  ① 界面与游戏 HUD 排版模型归一：全面收敛为 `Flow`（参与父级 Flex 弹性盒主轴与交叉轴伸缩、间距 Gap）与 `Float`（脱离文档流绝对/浮动摆位，结合九宫格 Anchor 锚点对齐自适应分辨率）；彻底淘汰传统桌面切边式 Dock 停靠算法与独立的游戏绝对像素画布；
  ② 游戏 UI 本质即 GUI 皮肤化：游戏世界视口（`GameViewport`）作为 GUI 控件树中的内容节点，上层 HUD、背包、血条、技能栏直接复用标准 GUI 控件（`Button`/`ProgressBar`/`Panel`/`Flex`），视觉差异纯粹通过 CSS 类、主题贴图与九宫格边框（Border-Image）实现；
  ③ 实体强类型与 Enum 规范：高频渲染、设计器文档模型与动作分发全面采用强类型实体（如 `SceneActionBinding`、`FieldPositionMode`、`SceneAnchor`）替代动态弱类型字典或通用 `JsonValue` 解包，彻底根除高频帧循环中的哈希查找与堆内存浪费；`JsonValue` 仅作为磁盘持久化边缘的序列化载体。
- **Zan.Gui 界面禁止自绘**，全部用标准库控件与布局原语完成。
- **窗口程序开发铁律：UI 线程专职渲染与事件派发，业务/IO/计算绝对异步解耦非阻塞**：
  ① **职责唯一性约束**：UI 线程（主事件消息泵）核心使命是保持 60/120Hz 丝滑响应，只负责系统输入事件分发与界面排版绘制（Layout -> Paint -> Present），单次事件或帧处理耗时红线严禁超过 2ms；
  ② **严禁同步阻塞反模式**：严禁在 UI 线程直接执行网络通信（HTTP/WebSocket）、磁盘文件大读写、数据库 SQL 执行、大 JSON/XML 解析、图像解码、重 CPU 计算或同步 `Sleep`；
  ③ **架构解耦三段式**：立即响应反馈（UI 立即置灰/挂起 Loading，<1ms 放行） -> 后台非阻塞执行（Worker/Thread/Task.Run，纯内存隔离，严禁直接读写 UI 控件） -> `App.Post` 封送回传（唤醒消息泵，在 UI 线程统一排空回调回填数据并触发 `needsRedraw`）；
  ④ **生命周期与协同取消**：后台作业必须挂接 `CancellationToken` 或取消标志，窗口关闭或请求作废时即刻终止，杜绝野回调污染。
- 组件写法与同目录既有组件保持一致：命名、事件命名、state 管理同构。
- 注释只写代码看不出来的约束与"为什么"；不复述代码、不写日期流水、
  不写"本轮修改了什么"。
  ① **注释与文档中的引用必须客观真实**：引用的仓库路径必须在磁盘真实存在，严禁残留历史搬迁重构前的前朝路径（如已迁入 `packages/` 的旧标准库路径）；门禁脚本 `scripts/check_doc_refs.py` 全局核验；
  ② **严禁脑补虚假类型契约**：类型是类（class）还是结构体（struct）、方法是独立重载还是转发包装，必须以代码实现为准，禁止在注释中臆造“别名”、“同一个结构体”等与编译器类型系统冲突的谎言；
  ③ **Markdown 围栏与示例必须闭合且语法完备**：禁止留下空代码围栏、花括号不平衡或未闭合括号的伪代码片段，示例必须可读可理解；
  ④ **标准库与包的依赖方向单向受控**：`stdlib` 为基石核心，严禁反向 `using` 位于 `packages/` 下的可选包，避免破坏生成器子编译闭包与 `--no-packages` 纯净环境。
- 常量收拢：魔法数进常量；字段名引用 schema 生成物或常量，不散落裸字符串。
- 资源（图片/字体/大 JSON）走内嵌或声明式引用，不在业务代码里手写路径拼接。
- **高频基础数据热路径杜绝逐字符/堆分配循环**：
  ① 文本解码（`Encoding.UTF8.GetString`）优先利用 `bytes.IsAscii` AVX2 向量化探测，纯 ASCII 直通单次 `memcpy` 投影；十六进制编解码（`ToHexString`）禁止在循环体内使用 `Substring` + `StringBuilder`，必须单次预分配 `byte[]` 配合 16 字节字符常数表直接位运算寻址写入；图像像素批量处理（`ImageBuffer`）全面废除浮点乘除与逐点函数调用，统一采用定点数移位（如灰度加权 `(B*29 + G*150 + R*77) >> 8`）与向量化批处理；
  ② 子串检索与前缀后缀匹配全面对接编译器原生机器指令 `s.IndexOf(needle, from)` / `s.LastIndexOf` / `s.StartsWith` / `s.EndsWith`，彻底杜绝手写 `while (i + n <= h) { if (hay.Substring(i, n) == needle) ... }` 反模式（消灭千万级临时堆分配与 ARC 记账，实测提升 49 倍）；
  ③ 字符码点判断与十进制数字解析统一使用原生只读单周期字节索引 `s[i] & 255`，严禁通过 `NativeMemory.Alloc(8)` 写入再 Span 取首字节释放的堆外分配反模式，严禁逐位 `Substring(i, 1)`；
  ④ 文本转义、分词与模板解析统一采用分块游标切片（Window Chunking），无特殊字符时直通返回原始字符串（0 堆申请），含特殊字符时以区间切片追加，消灭逐字节碎片分配；字典键值查询优先使用 `TryGetValue` 单次查表（短路 `&&` 右侧须先初始化 `out` 变量），值遍历走 `.Values`；集合去重用 `HashSet<T>`（`Add()` 返 bool），FIFO 等待队列与淘汰队列用 `Queue<T>`（禁 `List.RemoveAt(0)`），LRU 链表用 `LinkedList<T>` $O(1)$ 节点 API（`AddLastNode`/`RemoveNode`/`MoveToLast`），IEEE-754 位转换直接用 `NativeMemory.AsF32/AsF64/AsI32/AsI64`，位集运算直接用 `BitOperations`；
  ⑤ GUI 与游戏高频渲染循环严禁闭包委托与多重 Span 重复构造：`YSortLayer` 等空间与深度排序结构采用紧凑索引直接访问（`GetSortedEntityId`）替代 `ForEachSorted` 委托闭包，消灭每帧闭包分配；`SpriteBatch.Add` 复用单一 `Span<float>` 实例完成 8 浮点装填；富文本与代码高亮词法探测（`CodeEditor.InSet/ContainsSub`、`Markdown` 行内解析、`ChatView.MdStrip`）全面直通原生 `IndexOf` 与分块游标区间切片；
  ⑥ 网络与通讯协议热路径（WebSocket、Redis RESP、HTTP 流）全面采用 AVX2/SSE2 向量化与 NativeMemory 零堆分配加速：WebSocket 数据帧 4 字节掩码在广播构造 64/128/256 位宽掩码向量后通过 `Vector256.Xor` / `Vector128.Xor` 单指令处理 32/16 字节，非对齐尾部按 4 字节整数步进异或；Redis RESP 文本行协议与 WebSocket HTTP 握手终止符（`\r\n` / `\r\n\r\n`）采用带界限限制的 `MemoryExtensions.IndexOf`（AVX2 `Equals` + `ExtractMostSignificantBits` + `TrailingZeroCount`）实现单周期 32 字节跳跃定位，杜绝逐字节标量比对与越界脏读；缓冲区扩容与搬移严禁使用 `for` 循环逐字节赋值，统一调用直接对接 libc `memmove`/`memcpy` 的 `NativeMemory.Copy` 与 `NativeMemory.PutString`。
  ⑦ 清除早期编译器/运行时受限遗留绕行：时间戳直调 `DateTime.GetCurrentUnixMilliseconds()` / `Stopwatch.GetMilliseconds()`（禁 `[DllImport("crt")] time`）；字符串长度直用 `.Length`（禁 `strlen`，且二进制安全）；解析游标用 `ref int`（禁单元素 `List<int>` 装箱）；多字段缓存/限流表用强类型条目配 `Dictionary<K, V>` 并在满容时先清过期项再淘汰最旧（禁平行 `List` 线性扫描与满容全表 `Clear()` 惊群）；TLS 流读取直调 `TlsStream.RecvBytesAsync(buf, offset, count)` 零中间拷贝落盘；热路径可选集合（如过期连接/405 Allow 列表）惰性按需分配，避免常规成功路径空分配；协议缓冲与密钥流用紧凑 `byte[]` + `NativeMemory.Copy`（禁 `List<int>` 逐字节扩容）。
  ⑧ 协程入口、异步锁与协议边界铁律：入口返回前显式等待必要的任务。异步入口可直接 `await`，同步 `Main` 中的 `await` 会阻塞当前线程；无 `Dispose()` 生命周期的对象串行化异步调用用 `lock (this)` + `Queue<AsyncGate>`（禁无归属 `AsyncRwLock` 泄漏 OS `Mutex`）；`AsyncTlsStream` 连接在池归还回滚时禁止降级同步 IO；不受信任的长度头/压缩流/PBKDF2 迭代数必设上下界，只读 JSON 响应优先 `JsonDoc`（`FirstChild`/`NextSibling` 线性遍历）；详见 `references/coding-details.md`。
- **杜绝手拼 JSON 字符串与手拼 SQL 拼接（严禁裸字符串拼接与简陋的引号替换）**：
  ① JSON 编解码（`Zan.Json` 扩展包，注意 `stdlib` 内不可反向依赖包）按场景分层：输出热路径优先使用 `JsonWriter` 单遍流式直写（零中间 DOM 树分配），只读解析优先使用 `JsonDoc` 扁平索引；需树形动态改写的配置/存档/视图模型才用 `JsonValue`（覆盖已有键用 `Set`，首次建键才用 `Put*`，防止重复键），严禁手拼 JSON 文本；
  ② 数据库查询/写入/聚合一律使用参数化 API 或上下文感知插值（`SqlInterpolation` / `DbParams`），禁止手拼单引号或裸拼接变量；
  ③ 实体持久化优先使用类型化字段选择器与模型映射，由编译器在静态期校验列名并完成参数绑定，根除裸 SQL 脆弱性。
- **安全策略变更后，用例要把"意图"显式写出来，而不是改基准迁就实现**。
  fail-closed 类策略（未声明授权的端点一律要求登录）落地时，原来"隐式公开"的
  端点会变成需要登录；此时正确修法是让用例/调用方**显式声明**公开（如
  `[Custom(Authorization = CustomAuthorization.None)]`），保住用例原本要覆盖的
  语义；直接把基准改成新行为等于悄悄删掉这条覆盖。判断口径：基准是契约，
  策略变更属有意决策 → 改调用方让它显式合规；实现跑偏 → 改实现。
  坑出处：web_menu_attrs 的匿名用户从"看到首页"变成"看到 0 条"，两条症状
  （icon 丢失 + 匿名 0 条）根因完全不同，别当成一个 bug 一起修。
- **"降级/回退"这类安全口径按主流实现的判据写，别把"容器存在"当"条目存在"**。
  例：X.509 主机名校验里"是否允许回退到 Subject CN"的判据是 **SAN 里有 dNSName
  条目**（RFC 6125 §6.4.4），不是"SAN 扩展存在"；用后者会把"SAN 里只放
  email/URI"的证书也拒掉。同一族的第二个坑：**CN 是任意字符串标识符**
  （`Zan Test CA` 带空格），不是 DNS 名，套 LDH 域名规范化会直接判否——
  主流实现（Go `crypto/x509`、Java `HostnameChecker`）在 CN 不是合法主机名模式时
  退化为大小写不敏感的精确比对，而不是拒绝。坑出处：x509_certificate 用例的
  "Fallback to CN when no SAN" 一直红，根因是实现与自带注释矛盾。
- **"grep 不到类型定义"≠"类型不存在"：先看同名文件是不是空壳**。批量清理
  机械注释 / 规范化文件名的重构可能把一个类型的**内容**冲掉，只留下
  `using` + `namespace` 的空壳文件——文件在，类型没了，`grep 'class X'`
  什么也搜不到，很容易误判成"仓库里根本没有这个 API"。判定顺序：先按文件
  名找（同名 .zan 在不在），再看内容（是不是只有壳），最后才下"未实现"的
  结论。这类残骸的修法是**按标准补齐真实实现**（例如 HTTP/2 错误码按
  RFC 9113 §7 补 `Http2Error`），不是给用例补个桩类型——桩会让用例测一个
  假实现。坑出处：HTTP/2 帧编解码其实早已落地，缺的只是被冲成空壳的
  `Http2Error`，而当时的登记把整条 HTTP/2 API 记成了"根本不存在"。
- **文件 IO 语义与 C# 直觉的两处差异**：`File.Delete` 对不存在的路径抛
  IOException（C# 是无操作）——清理/finally 里删临时文件必须先
  `File.Exists` 或包 try/catch；`Directory.CreateDirectory` 只建**单级**，
  父目录不存在照样抛——建测试根目录树用 `Directory.CreateDirectoryRecursive`。
  坑出处：导航快照测试的临时目录清理与建树两处先后踩中，异常只在运行期
  冒出（裸 "Unhandled exception: IOException"），编译期毫无提示。
- **ARC 子助手不要强持有所有者**：构建时短暂传入 owner，勿保存反向字段。
  为什么：集合持有搜索助手、助手持有集合会把图和倒排表留住，Close 资源
  不会破环；移除反向引用后重开/检索回归通过泄漏检查。验收须检查 stdout/
  stderr 的 `memory leak detected`，报告不保证非零退出码，不能只看 exit 0。
- **CPU/GPU 往返要验证方向与提交顺序**：top-down CPU 像素上传到
  bottom-up framebuffer 时翻转行，readback 做对称变换；dirty shadow
  首次未初始化时不得比较。坑出处：恢复 CPU 快照后的下一批 GPU 绘图
  暴露上下倒置，单独 draw/readback 却通过。用无中间读回的
  2D→batch→snapshot/restore→batch→2D 顺序断言像素；只测单项图元不够。
- **Zan 里 `base` 是保留字**：不能当参数名（编译报 "expected ')'"）。
  坑出处：写分批解析时把参数起名 `base`。

- **全栈封装与包内分层解耦**：恪守 `docs/standards/CONSTITUTION.md` 总则（**同构直达，单源派生；基座兜底，非二不抽；边界直通，状态归位**）及 §1.1 包内分层解耦五条硬规则（不拆微包、`Core ← Features ← Presets`、Feature Slots、基类 Backing 字段、反射 setter 零反向拉入与 `-Oz` 符号裁剪审计）；具体签名与路由/表映射一律经编译器及语义索引实时查证，不在文档中维护平行 API 清单。
- **集合操作与零分配字典遍历**。`new List<T>(capacity)` 预留容量，初始 `Count` 为零。只读遍历 `Dictionary<K,V>` 一律直写 `foreach (K k in dict)` 配合 `TryGetValue`（编译器直扫底层槽位，零堆分配），禁止只读路径调 `dict.Keys` 分配临时 `List<K>`；仅在遍历期增删该字典键时才取 `dict.Keys` 快照。列表批量剔除用读写双游标单遍紧缩加尾部截断，禁止循环内 `RemoveAt(i)` 触发 $O(N^2)$ 搬移。见[集合与语言细节](../zan-development/references/language-facts.md)。

- **一条消息/一条记录有两个字段时，用实体不用 `List<string[]>`**：
  `List<string[]>` 就是"靠下标对齐的平行数组"——谁也不知道 `[0]` 是角色
  还是内容，而且**长度不受检查**（写成三个元素的数组编译器不报错，运
  行时读到越界才炸）。用 `AiMessage { role, content }` 这样的实体。
  坑出处：`AiClient.CompleteMessages(List<string[]>)` → 改成
  `List<AiMessage>`。

- **当前指令不参与历史裁剪**：系统提示（人设、规则、格式要求）不是
  "历史"，它是**当前指令**——裁掉了模型就变了个人格、忘了规矩。裁剪
  只动系统提示之后的部分。

- **Zan 里 `string.Split` 返回 `List<string>`**，不是 `string[]`（写
  `string[] lines = s.Split("\n")` 编译不过）。`List<string>` 有
  `.Count`（不是 `.Length`）。

- **包/平台专属定式与语言事实系列**（Web/ORM/AI/游戏/编辑器/原生互操作定式、
  语言事实三则～十一则、BOM/catch taxonomy/树形父指针等逐坑）：
  见 [references/coding-details.md](references/coding-details.md)。

## 四、验证纪律（实机/无头通用）

逐坑细节（验证面收窄、探针测量、流式握手、几何/协议/格式对拍、编辑器无头探针、
并发会话纪律、交叉工具链、GUI 事件门控、服务端端点等 40+ 小节）已拆入
[references/verification.md](references/verification.md)——做实机验证、排查、
或涉及并发/构建纪律的动作前，先读对应小节；本文件不随加载。

两条总则：
- **验证面自己收窄**：改了共享底座文件，先算"谁会被影响"，再定跑哪条检查。
- **判定器优先**：能用断言钉住的行为不靠截图/时间阈值反推；说不出跑哪条命令
  验证的改动，不做。
## 五、经验沉淀纪律（skill 的准入标准）

- 沉淀的是**通用可落地的规则**：动作 + 理由 + 适用边界。三样缺一的
  不进 skill：没有"动作"的是感想，没有"理由"的是迷信，没有"边界"的是口号。
- **不带流水账**：日期编号、"本轮/本机/这个 demo"、一次性排查过程、
  具体文件路径——一律不进 skill 正文。教训先问"换个项目还成立吗"，
  不成立就扔。
- 被推翻的旧规则在同一提交里删除，skill 里不留"可能也对"的僵尸条目。
- 单个 skill 控制在约 300 行内：逐坑细节、长流程挪 `references/` 子文件，
  正文只留决策规则；description ≤2 行、只写真实触发场景。
- 机器专属内容（本机路径/尺寸/环境限制）写进项目文档或注释，永不进 skill。

## 六、避免制造垃圾（开发过程中的克制）

- **拒绝全栈各领域的学院派套娃封装（非二不抽）**：接口/配置项/泛型参数只在出现第二个真实生产消费者时引入。无论是桌面窗口、游戏子系统、3D 参数化建模、数据层还是服务端与 SDK，常规初始化直用构造函数或对象初始化器，禁止为单类/单窗口/单模型配 `*Builder/*Factory/*Presenter` 空壳；禁止造 `Entity→DTO→VO` 同构搬运层与反射 `Mapper`；类库与外部 SDK 禁止保留生成器重复词缀长类名及仅装 1–2 个标量参数的请求/响应碎片文件。
- **不写没人读的文档**：注释、README、说明段落服务于"下一个改代码的人"，
  营销词、空话、复述代码的段落删掉。
- **不留一次性文件**：探针脚本用完删，日志/截图不进源码树，临时方案
  不"先这样"——临时方案没有转化计划就会变成永久垃圾。
- **重复即信号**：同一段逻辑出现第二遍就必须收拢（基类/工具函数/常量），
  第三遍就是债。跨包小工具（如空安全 Trim/StartsWith）优先入 `stdlib/System/Text/TextUtil.zan`，
  数学钳制统一使用 `Math.Clamp`（`System.Numerics`），杜绝各包重复手写 O(n) 循环与 null 检查。
- **超长单体文件与巨函数拆分（WC §17.4 与 partial 规范）**：
  新建文件硬门禁为 ≤ 3000 行、单函数 ≤ 400 行（见 WC §17.4，不再死卡旧的 1200 行红线）；
  仅当文件职责混杂、演变为跨领域巨石单体时才拆分，完整内聚的编解码/算法文件不必为了凑行数硬切。
  确需拆分时优先按功能拆细子命名空间，用组合或扩展隔离可选功能。类型内部按职责分片才使用 `partial class`（`public partial class X` + `X.切面.zan`），
  严格遵循原位迁移（纯搬家零逻辑改动、相对顺序保留），配合自动化用例一次性收口验证。
- **编译器 fail-loud 纪律与唯一汇聚点（反静默失效）**：
  严禁"无法求值或类型不合时静默返回默认值/null"——所有异常分支必须 fail-loud。
  类型转换与约束检查必须收拢在唯一汇聚点（如 `emit_lambda_typed` 处理 async 委托发 E3104），
  杜绝散落布防导致的漏网；强转 `(T)x` 引用下转与拆箱失败统一抛出 `InvalidCastException`，
  不可在 try 外静默回退默认值；引用型 `as` 表达式必须补齐运行时动态检查，不合时选 null。
- **依赖最小化**：新外部依赖要有不可替代的理由；能 stdlib 解决的
  不引入第三方。

## 七、技术债清理（平台升级后回头维护代码）

平台（编译器/runtime/stdlib）每前进一格，昨天的高效写法今天就可能是
旧写法。**代码不会自己跟上平台——不维护就是技术债。**

- **债从哪来**：编译器能力升级后（新内建、新语法糖、缺陷修复、性能契约
  变化），旧代码里为绕过缺陷而生的写法立刻变成债——手写循环对应新内建、
  平行数组对应新字典、降级封装对应已修语义、死分支对应已失效的条件。
  功能没坏，所以没人改它；它只会在下一次变更时让正确修改变贵。
- 先用当前编译器和测试确认旧限制是否仍存在。与任务直接相关的过时写法随修复更新，跨文件清理按项目约定单独跟踪，记录复现与验证证据。
- **清债顺序按毒性**：① 会误导后续开发的（死分支、假封装、误导性命名）
  ② 阻碍修 bug 的（绕过写法与根因修复冲突）③ 纯风格旧化的。
- 确认编译器缺陷后保留最小复现，修复根因并补回归，再恢复自然写法。不要提交绕过编译器缺陷的代码。
- **平台升级是清债触发器**：编译器发新版/新内建落地时，扫一遍
  对应旧写法的重灾区（grep 已知旧模式），成片的立专项，零散的顺手改。

## 八、评审自查（每次交付前过一遍）

1. 工作流闭环完整吗？（编译→运行→定向验证→按项目约定交付，见 `zan-workflow`）
2. 有没有绕过编译器缺陷的写法？有没有该进基类/常量的重复？
3. 截图/断言锚定 PID 与窗口了吗？判断基于探针还是基于"看了一眼"？
4. 本次新踩的坑，值得沉淀吗？按第五节标准过一遍，不合格不写。
5. 有没有制造垃圾与学院派套娃？（单实现空接口、无校验 `*Builder/*Factory`、空壳 `Service/DTO/Mapper`、SDK `*ApisApi*` 或单参 `*Request` 碎片类、一次性文件、重复逻辑）
6. 本次引入或发现的旧写法，挂账了吗？（见第七节）
7. 删了该删的吗？（临时探针、废弃产物、被推翻的规则）
8. 新增或改动目录是否有单层平铺堆积（建议 ≤ 15 个独立文件）或 `Misc`/`Common`/`Helpers`/`Utils` 杂物间？
