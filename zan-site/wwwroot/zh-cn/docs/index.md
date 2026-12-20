# Zan 文档中心

从语言语义到应用开发，为开发者和 AI 提供可以直接读取、引用和检索的完整入口。每篇页面和 Markdown 正文来自同一份内容，无需 JavaScript 也能阅读全文。

## 从这里开始

第一次接触 Zan：认识语言 → 安装与第一个程序 → 语法与类型 → 内存与异步。已有 C# 经验：优先核对 UTF-8 字符串、默认可见性、集合别名、ARC、异步结果与原生依赖，不能按 .NET 的语义推断。

- [认识 Zan](overview.md)：语言定位、解决的工程痛点、与主流语言对比、纯 Zan 自举架构与商用许可。
- [安装与第一个程序](quickstart.md)：准备 SDK，编译运行，组织多文件项目、调试诊断与原生发布。
- [语法与程序结构](language.md)：声明、精确命名空间裁剪、控制流、模式匹配、异常与资源清理。
- [类型与抽象](types.md)：基础类型、类、结构体、带载荷 ADT 联合体、泛型、Binding 绑定糖、委托与模式。
- [内存与资源生命周期](memory.md)：ARC、weak、孤儿引用环路径诊断、空值、集合别名、UTF-8 字符串和显式释放。
- [异步与并发](async.md)：async/await 状态机、Task、多 worker 调度器、Channel、取消与同步原语。
- [原生互操作](interop.md)：DllImport、C ABI、结构体布局、NativeMemory、零拷贝视图和平台条件编译。
- [标准库与应用开发](libraries.md)：分层能力体系：138 控件原生 GUI、无头 Office/协同、3D/CAD、网络服务端、数据库、AI 与游戏。
- [扩展包完整目录](packages.md)：SDK 第一方包的用途、实际命名空间、状态与许可，一页检索。
- [工具链与发布](tooling.md)：纯 Zan 自举 zanc、调试/发布双档、孤儿环诊断、RequestProfiler、移动打包与 LSP/DAP。
- [平台支持与边界](platforms.md)：按编译、运行、GUI 与打包维度，查看 7 大平台与 RISC-V 目标的实际支持进展。
- [让 AI 正确使用 Zan](ai.md)：源码透明上下文、文档读取顺序、MCP 接入、真实 API 查询与编译运行验证闭环。

## 交给 AI 阅读

- [llms.txt](../llms.txt)：文档索引与推荐读取顺序
- [llms-full.txt](../llms-full.txt)：所有主题正文与完整包目录
- [agent-guide.md](../agent-guide.md)：英文接入说明与关键语义摘要
- [manifest.json](./manifest.json)：结构化文档清单
- [packages.json](./packages.json)：机器可读包清单

这些文件让模型可以检索与引用资料；是否读取、能读多长以及如何使用上下文，取决于所用 AI 工具。实际编程仍须查询安装的 SDK 的 API 并编译运行。

## 查找具体问题

可以在本页搜索正文，也可以直接下载完整文本，用编辑器查找 `weak`、`Task.Spawn`、`DllImport` 或包名。
