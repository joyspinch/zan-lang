# Zan 编程语言 (Zan Programming Language)

<p align="left">
  <a href="README.md">English</a> | <b>简体中文</b>
</p>

Zan 是一门面向现代系统级、桌面客户端与实时应用开发的强类型编程语言，融合了 **C# 亲和语法**、**LLVM 本地编译后端** 与 **ARC 确定性内存管理**。

## 核心特性 (Features)

- **亲切舒适的语法**：采用主流 C# / Java 风格语法，告别晦涩的特殊符号与繁琐的生命周期标注。
- **AOT 本地机器码编译**：通过 LLVM 后端直接编译为原生无依赖机器码（支持 Windows / Linux / macOS / Android / iOS）。
- **ARC 确定性内存管理**：自动引用计数，对象生命周期结束即刻释放，避免 GC 停顿（Zero GC Pauses）。
- **值语义与共享引用集合**：结构体按值分配在栈上；类与集合（`List<T>`、`Dictionary<K,V>`、数组）采用 ARC 管理的共享引用，与 C# 语义一致（详见 [`docs/SPEC.md`](docs/SPEC.md)）。
- **极简原生 FFI**：支持直接通过 `DllImport` 调用系统底层 API 与 C 语言原生动态库。
- **语言开发工具**：提供语言服务器 `zan-lsp`（代码补全/诊断）与调试适配器 `zan-dap`，可接入支持相应协议的编辑器。
- **源码级标准库 (Stdlib)**：标准库以纯 `.zan` 源码形式组织，按需即时拉入编译，零冗余分发。

## 代码速览 (Quick Example)

### 基础语法

```csharp
using System;

namespace HelloWorld;

struct Point {
    public double X;
    public double Y;

    public double Length() => Math.Sqrt(X * X + Y * Y);
}

class Program {
    static void Main(string[] args) {
        var p = new Point { X = 3.0, Y = 4.0 };
        Console.WriteLine($"Point: ({p.X}, {p.Y}), Length: {p.Length()}");
    }
}
```

更多桌面 GUI、游戏、Web 与服务端完整可运行工程，请直接查看 [`examples/`](examples/) 与 [`templates/`](templates/)。

## 编译与构建 (Building)

编译器已完全采用纯 Zan 自举实现（Stage0 C 编译器已退役）。**全新环境首次构建**需提供纯 Zan 自举种子（`-DZAN_BOOTSTRAP_SEED=<路径>` 或设置环境变量 `ZAN_BOOTSTRAP_SEED`）；已有 `build/zanc` 的工作区在增量重配时会自动复用。

本项目基于 CMake 构建，依赖 **LLVM 17+** 开发库环境（详见 [`docs/BUILD_TOOLCHAIN.md`](docs/BUILD_TOOLCHAIN.md)）。

```bash
# 全新环境下载对应平台的自举种子
gh release download bootstrap-seed -p 'zanc-<os>-<arch>*'

# 生成 Ninja 构建文件
cmake -B build -G Ninja -DCMAKE_BUILD_TYPE=Release -DZAN_BOOTSTRAP_SEED=/path/to/zanc

# 编译编译器与全套底层工具链
cmake --build build
```

编译生成的目标程序：
- `build/zanc`：Zan 语言编译器。
- `build/zan-lsp`：语言服务服务端（LSP）。
- `build/zan-dap`：调试适配器（DAP）。

### 编译你的第一个 Zan 程序

```bash
# 编译并直接运行（自动拉入所需标准库）
build/zanc src/main.zan --auto-stdlib -o _scratch/app && _scratch/app

# 发布模式构建（代码优化、严格安全检查与符号剥离）
build/zanc src/main.zan --auto-stdlib --publish -o app
```

详细命令行用法与跨平台交叉编译参考：[zanc 命令全解文档 (docs/ZANC_CLI.md)](docs/ZANC_CLI.md)。

## 项目结构 (Project Structure)

```
src/
├── compiler/          # 纯 Zan 自举编译器前后端 (词法、语法、语义、MIR、LLVM C-API 代码生成)
├── runtime/           # 纯 Zan 核心微运行时 (ARC、异步反应堆、M:N 调度器、IO、同步)
├── drivers/           # 纯 Zan 平台/多媒体驱动桥接 (Audio、Image、Video)
├── lsp/               # 语言服务器 (zan-lsp)
├── dap/               # 调试适配器 (zan-dap)
├── pm/                # 包管理器 (zan-pm)
└── fmt/ doc/ check/   # 格式化器 (zanfmt)、文档生成 (zandoc)、统一静态检查 (zan-check)
stdlib/                # 标准库 (.zan 源码)
tools/sdk_packages/    # SDK 包清单与锁文件
packages/              # 恢复后的包源码目录（Git 忽略）
templates/             # 预置工程模板 (控制台、GUI、游戏、服务端、类库等)
examples/              # 官方精选可运行示例程序
tests/                 # 完备的自动化测试套件 (语言一致性、ABI、运行时、GUI、LSP、DAP)
docs/                  # 语言规范、架构设计与操作文档
```

## 许可证 (License)

本项目采用 [Zan 社区源码许可协议 (ZCSL)](./LICENSE.zh-CN)（英文正本见 [LICENSE](./LICENSE)）：

- ✅ **免费商用 (Free for Commercial Use)**：个人与企业均可免费无偿用于商业开发与生产服务部署。
- ✅ **产物完全自由 (Runtime & Output Exception)**：使用 Zan 编写的代码及由 Zan 编译生成的任何可执行程序/库文件，其知识产权完全归开发者所有，分发、闭源、商业售卖不受任何限制。
- ❌ **禁止二开分发 (No Derivative Redistribution)**：严禁修改 Zan 编译器/运行时/工具链源码后对外公开发布衍生版本、改名换皮发布或打包转售。
- ❌ **严禁 Anthropic / Claude 访问与训练 (Strict Anthropic & Claude Prohibition)**：严禁 Anthropic PBC 及其所有关联公司与全部关联模型（含 Claude）访问、抓取、调用本仓库及任何使用 Zan 开发的代码与产物，或将其用于任何形式的模型训练、微调、蒸馏与评测。
