# 构建缓存

状态：**纯 Zan 主干已完整落地阶段 1–3**（CLI 与环境变量语义见 [`ZANC_CLI.md`](ZANC_CLI.md) 的 `--no-build-cache`、`ZAN_CACHE_*`、`ZAN_PARTITION` 与 `ZAN_FRONTEND_CACHE=0`）。纯 Zan 编译器（`src/compiler/`）已落地内容寻址对象缓存（`BuildCache.zan`）、多进程分片并行 Codegen、阶段 3.1 前置整构建依赖清单短路（`manifests/*.manifest`）、阶段 3.2 逐文件可重定位 AST 缓存（`AstCache.zan`，`frontend/ast/*.zast`）与阶段 3.3 目录级头文件摘要缓存（`HeaderCache.zan`，`frontend/headers/*.zhdr`）。

## 1. 设计原则：缓存只认结果，不重做决策

zanc 是整程序编译器，与 C/C++ 按包预编译存在三处根本冲突：
1. **闭世界按需发射**：库函数体是否发射由整程序可达性决定，预编译整包会放弃剪枝。
2. **泛型实例化**：`List<T>` 等库泛型对用户类型的实例随用户代码变化。
3. **整程序事实入 IR**：反射需求、去虚化依据的类层次、类型 ID 及按计数器命名的私有常量都会随用户代码变动。

因此后端缓存以**闭世界、泛型与反射均已确定后的规范化模块/单元内容哈希**为键，命中即复用相同输入对应的输出，正确性不依赖缓存理解前端规则。

## 2. 阶段 1：LLVM 后端记忆化（已落地）

两张表，键均为 BLAKE3（上下文摘要 ‖ 阶段标签 ‖ 模块 bitcode）：

| 表 | 键里的模块 | 值 |
|---|---|---|
| optimize | 优化前模块（剪枝、分片之后） | 优化后 bitcode + 优化器 stderr 报告 |
| object | 交给后端的最终模块（桩、内嵌资源、section 之后） | 目标文件（并行切分时为 N 份，N 进键） |

- **上下文摘要**：格式版本、LLVM 版本、zanc 可执行文件路径/大小/mtime、去掉 `-o`/`--emit-deps`/`--time` 取值后的全部参数、排序后的 `ZAN_*` 环境变量（缓存自身开关除外）；对象表另含 TargetMachine 三元组、CPU、特性、优化级、重定位与代码模型。
- **确定性**：未命中路径存档后改用读回的规范 bitcode（结构体类型去名）继续，确保命中、未命中、关缓存三种构建的产物逐字节相同。
- **存储与清理**：`$ZAN_CACHE_DIR/backend`（默认 macOS `~/Library/Caches/zan/backend`、Linux `$XDG_CACHE_HOME` 或 `~/.cache`、Windows `%LOCALAPPDATA%`）；临时文件写完后原子改名入位；由 LLVM `pruneCache` 按 20 分钟检查间隔、7 天过期、4 GiB 上限清理（可用 `ZAN_CACHE_PRUNE` 覆盖）。
- **关闭**：`--no-build-cache`、`ZAN_BUILD_CACHE=0`；`ZAN_DUMP_OPT_IR`、`ZAN_LLVM_ARGS` 设置时自动关闭，`--emit-ir` 不走优化表。

## 3. 阶段 2：按来源单元分区的后端（已落地）

将模块按来源单元切开后各自优化、出码并按内容缓存：
- **来源单元**：stdlib/包文件按库内目录归单元（最多三级），用户源文件各自成单元；含用户类型实参的泛型实例归该类型所在文件；单调用者匿名函数（lambda/异步续体）跟随调用者；编译器/运行时助手、类型表与 `main` 留在剩余模块。
- **规范化切分**：库单元函数隐藏外部链接，避免受用户代码改动影响；跨单元小函数（≤100 条指令）以 `available_externally` 导入调用方；剩余模块极小助手（≤60 条指令）与 `unnamed_addr` 常量私有复制；计数器局部符号改名为“前缀 + 结构内容哈希”；成员按名排序并去掉局部值名与结构体类型名。
- **并行与裁剪**：单元在工作线程上各自运行完整优化并按规范 bitcode + TargetMachine + 优化级存取；剩余模块将各单元仍引用的符号挂入 `llvm.compiler.used`，保证外部库裁剪与 GlobalDCE 仍可见全程序引用。
- **范围**：本机原生、非 `--publish`、`-O1` 及以上且单元函数体合计 ≥ 20000 条指令的构建；`--publish` 保持整模块；`ZAN_PARTITION=0` 可关闭用于 A/B 对比。

## 4. 阶段 3：前端缓存（3.1–3.3 已全部落地）

1. **3.1 整构建依赖清单短路（`BuildCache.zan`）**：在 `ModuleLoader` 之前校验 `<cacheDir>/manifests/<key>.manifest`（`ZAN_MANIFEST_V1`，记录输出文件大小/mtime 与全部可达源文件及按需源码内核的大小/mtime/128 位内容哈希；对入口文件及 2 秒窗口内变动文件强制核验内容哈希以免疫 1 秒级文件系统时间粒度），全未变时跳过模块扫描、词法/语法分析、语义检查、MIR、LLVM 与链接直出（支持 `--emit-deps` 复现）。
2. **3.2 逐文件可重定位 AST 缓存（`AstCache.zan`）**：以 `(编译器签名, target triple, 排序后的 -D 宏定义, 文件文本)` 的 128 位内容哈希为键，将单文件的平铺 POD `AstNode` 切片、`ChildPool` 相对索引与局部字符串表写入 `<cacheDir>/frontend/ast/<key>.zast`（`ZAST` v8 二进制格式：紧凑调色板、分离 span 流、8 路差分与子节点省略、频次排序字符串表与 LZ4/Huffman 压缩，并支持多线程并行预加载）。普通名称和 `using` 别名都使用文件内的字符串编号，加载时重新映射到当前编译进程，旧版缓存自动失效。局部字符串表还保留词法标识符，确保按需注入的内置类型在冷、热编译时一致。加载时直接按 `fileId`、`nodeBase`、`childBase` 重定位回 `AstArena` 并保持全部 `AstArena.Has*` 标志位；含 `$Anonymous<fileId>$...` 匿名类型的单元自动跳过缓存以确保文件加载顺序改变时语义一致。单文件修改或 `--check-only` 时仅重解析变动文件，未变文件直接命中。
3. **3.3 目录/包级头文件摘要缓存（`HeaderCache.zan` + `ModuleLoader.zan`）**：按 `(编译器签名, 活跃宏定义, 目录路径, 是否递归)` 缓存目录内各 `.zan` 文件的声明命名空间、`using`、静态导入、顶层类型名及 128 位内容哈希到 `<cacheDir>/frontend/headers/<dirKey>.zhdr`（`ZHDR` v2 二进制格式）。文件 `size + mtime` 匹配且早于缓存写入时间 2 秒以上时零磁盘读取直出；2 秒窗口内自动核验内容哈希防同秒编辑误命中。
4. **开关与清理**：`--time` 输出 `frontend cache: header <H> hit/<HM> miss, ast <A> hit/<AM> miss`；`ZAN_FRONTEND_CACHE=0`、`--no-build-cache` 或 `ZAN_BUILD_CACHE=0` 可关闭；`BuildCache.PruneIfNeeded` 自动按 `ZAN_CACHE_MAX_MB` / `ZAN_CACHE_MAX_FILES` 清理 `frontend/ast` 与 `frontend/headers`，损坏条目自动回退重算。

## 5. 信任边界

缓存条目按输入做键、读回后直接链入产物，安全前提是**仅当前用户可写**：
- POSIX：`backend/` 权限 `0700`、条目 `0600`；必须归当前用户且不可被组/他人写，父目录须归当前用户或 root 且不可被他人写（粘滞目录如 `/tmp` 除外），否则告警并整体禁用缓存；每次读取前校验条目为当前用户所有的普通文件，否则按未命中重建并原子覆盖。
- Windows：默认位于 `%LOCALAPPDATA%`，由系统用户 ACL 保护。
