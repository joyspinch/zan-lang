# C# / .NET 开发者迁移 Zan 避坑手册

Zan 刻意沿用了 C# 开发者最熟悉的语法与标准库命名，但底层是**直接面向 LLVM 的闭世界 AOT + ARC 原生语言**（无 CLR、无 Tracing GC、无运行时 JIT）。理解以下 5 个本质差异，可以避开 90% 的迁移坑。

## 1. ARC 引用计数 vs .NET 垃圾回收（`weak` 破环）

- **差异**：Zan 在对象最后一次引用离开作用域时**确定性立即释放**，没有 GC 停顿；但两个类对象互相强引用（如 `Parent -> Child` 且 `Child -> Parent`，或闭包捕获 `this` 而 `this` 又持有该闭包）会形成引用环，导致内存不释放。
- **避坑**：
  - 反向引用、父节点指针、事件监听回调中捕获宿主对象时，使用 `weak` 引用并在使用前升级判空。
  - 在 CI 与本地单测中始终使用 `zan test`（自动附加 `--check-leaks`），退出时会自动打印精确到 `file:line:col` 的泄漏分配点与不可达引用环。
  - 7×24 长驻服务可调用 `System.Diagnostics.ArcDiagnostics.DumpSnapshot(path, true)` 在线导出当前活跃对象与环快照。

## 2. 闭世界 AOT vs 动态反射 / 运行时代码生成

- **差异**：Zan 在编译期可见全部源码与依赖包，通过闭世界单单元优化裁剪死代码并生成原生机器码，因此不支持 `System.Reflection.Emit`、运行时加载未编译 DLL 或动态生成代理类。
- **避坑**：
  - JSON 序列化优先使用 `Zan.Json` 的静态编解码（`Json.Serialize<T>` / `Json.Deserialize<T>`），编译器自动生成零反射直读/直写代码。
  - 依赖注入、路由注册与 ORM 映射采用显式注册或编译期元数据，不依赖运行时程序集扫描。

## 3. 可空安全（`--strict-null`）与快速失败

- **差异**：`T` 与 `T?` 在 `--strict-null` 下严格区分；1.0 `Standard`/`Production` 模式下，越界访问与空接收者调用不再静默忽略，而是确定性触发异常/快速失败并可落盘 `ZAN_CRASH_JSON`。
- **避坑**：对外公开 API 显式标注可空返回类型（如 `XmlNode?`），调用方先判空再解引用。

## 4. 高频热路径零分配（`Span<T>` / `StringView` / `[NoAlloc]`）

- **差异**：ARC 下每次堆对象分配与原子增减计数都有明确成本；但在高频循环中使用 `struct`、`Span<byte>`、`StringView` 与栈上 `InlineArray<N, T>` 可以完全零堆分配、零 ARC 计数开销。
- **避坑**：协议解析、字符串切片与每帧渲染循环优先用 `StringView` / `Span<T>` 替代 `Substring`；对绝对不能发生堆分配的热函数标注 `[NoAlloc]`，让编译器静态兜底。

## 5. 开发态 vs 发布态（`zan run` vs `zan publish`）

- 开发调试阶段使用 `zan run` / `zan test`（保留符号与 `--check-leaks`）；
- 上线交付使用 `zan publish`（启用 `-Os`、闭世界裁剪、`nounwind` 与符号剥离），并归档对应未剥离符号/dSYM，配合 `zan symbolicate` 实现线上剥离二进制的离线崩溃反解。
