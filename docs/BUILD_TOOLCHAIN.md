# 构建工具链（每个平台一份固定配置）

配错工具链的代价不是"编译失败"这么轻：CMake 缓存一旦被写成错误的编译器，
`cmake --build build --target zanc` 会在链接阶段失败，而 ninja 会先删除输出，
于是 `build\zanc.exe` 直接消失，依赖编译器的测试与构建也会失败。所以每个平台的
配置命令固定写在这里，照抄即可，不要临时"找一个能用的编译器"。

## Windows x64（唯一受支持的配置）

- 编译器：**clang / clang++**（Visual Studio 2022 自带的 LLVM，19.x）
- LLVM 开发包：`C:\Users\<用户名>\.mozbuild\clang\lib\cmake\llvm`（MSVC ABI 构建，
  内含 `LLVMConfig.cmake`；VS 自带的那份没有它）
- 生成器：Ninja

```powershell
cmake -B build -G Ninja -DCMAKE_BUILD_TYPE=Release `
    -DCMAKE_C_COMPILER=clang -DCMAKE_CXX_COMPILER=clang++ `
    "-DLLVM_DIR=C:\Users\<用户名>\.mozbuild\clang\lib\cmake\llvm"
cmake --build build
```

不要用的东西：

- **TDM-GCC（`C:\TDM-GCC-64`）**。它在 PATH 上，`cmake -B build` 不显式指定编译器时
  会被选中，然后两处必然失败：`src/compiler/` 的 C 代码按 C17 编译（gcc 10 拒绝
  C23 写法），以及链接 MSVC ABI 构建的 LLVM 静态库（`undefined reference to
  ?...@@Z` 一大片 MSVC 名字修饰）。注意它只影响**编译 zanc 本身**；组装
  `mingw/` 链接包时 TDM-GCC 与 MSYS2/MinGW 一样是合法候选。
- `LibXml2 not found` 是可选依赖的提示，不影响本项目。

换编译器必须重配：CMake 不允许在既有缓存里改 `CMAKE_C_COMPILER`。

```powershell
Remove-Item build\CMakeCache.txt -Force
Remove-Item build\CMakeFiles -Recurse -Force
```

## Linux 静态交叉运行时

`linux-x64` 与 `linux-musl` 使用 `toolchain/linux-musl/`，ARM64 与 RISC-V
分别使用 `linux-arm64/`、`linux-riscv64/`。运行时对象不再预编译：交叉链接时 zanc
按需从 `src/runtime/*.zan` 现编（`llvm-ar` 依次在 zanc 同目录、clang 同目录、`$ZAN_LLVM_ROOT/bin`、PATH 查找；找不到时会退回目录里残留的旧对象，产物随缓存状态漂移）。
目录里只剩 sysroot 部分（libc、启动对象、libc++ 等）仍是提交的二进制；原先刷新它的
`build_linux_rt.sh` 与 C 运行时一起删除，需要换 Zig/musl 版本时用
`scripts/stage_linux_sysroot.py`（需自备 `zig-env.json`），下面描述的是它的取材规则。

脚本用同一 Zig musl 目标实际链接 C++ 异常探针，从该次链接参数提取 libc、启动对象、
libc++、libc++abi、libunwind 和 compiler-rt；不按缓存修改时间挑选，也不混入宿主
GNU libc 的异常库。目标链接必须带 `--eh-frame-hdr`，以供静态异常展开器查找帧。
构建日志与输入清单保存在 `build/test-out/linux-runtime/<目标>/`。

刷新后运行 `scripts/build.ps1 -Configure -Target zanc`，将完整目标对象和异常库暂存到
编译器旁边；首次加入产物必须重新 configure。交叉编译成功只证明链接，目标程序仍须
在 Linux 上运行验证。

## win-x64 交叉链接包

`toolchain/win-x64/mingw/lib` 必须是**同一快照**的 GCC 运行时 + winpthreads +
mingw-w64 CRT/导入库（当前为 MSYS2 MINGW64：GCC 16.2.0、crt-git 13.0.0.r380）。
曾经把 TDM-GCC 的 `libsupc++.a` 混进旧 CRT（B-ID71），它依赖 TDM 的
`__eh_shmem3_gcc_tdm_*` 与 winpthreads，导致非 Windows 宿主的 win-x64 交叉链接
连 hello 都失败。posix 线程模型的 libsupc++ 需要 `libwinpthread.a`：
`linker_cross.c` 在包里有该归档时追加 `-l:libwinpthread.a`。MSYS2 winpthreads 以
dllimport 调 `_set_errno`，而 msvcrt 版 CRT 只静态实现它，所以 `libwinpthread.a`
额外带一个 `__imp__set_errno` 成员（源码 `toolchain/win-x64/mingw/zan_set_errno_imp.c`）。
`zanrt_io*.o` 引用崩溃报告器，`toolchain/win-x64/zanrt_crash.o` 必须随包提交
（drivers.yml 的提交清单已包含它）。

在 macOS 上用 `scripts/refresh_cross_bundles.sh`（需要 Zig 0.17+ 与 llvm-ar；
下载按 sha256 校验）刷新该包，然后重建 zanc 重新暂存 `toolchain/`。
（GUI 已是纯 Zan，原先一并刷新的 linux-x64 `libzan_gui.a` 已删除。）

## 外部工具链怎么被找到

CMake 侧统一走 [`cmake/ZanToolchain.cmake`](../cmake/ZanToolchain.cmake)，
PowerShell 侧统一走 [`scripts/toolchain_paths.ps1`](../scripts/toolchain_paths.ps1)；
其他脚本（`.cmd` / `.sh` / `.py` / `.mjs`）各自只保留与自身平台相关的一小段探测。
优先级一致：**显式覆盖 → PATH → 环境给出的标准安装根**（由
`SystemDrive` / `ProgramFiles` / `ProgramW6432` / `LOCALAPPDATA` / `USERPROFILE`
组合，不写死盘符）。找不到时打印试过的位置和应该设置的变量。

| 用途 | 环境变量 / cache 覆盖 | 自动探测 |
|---|---|---|
| 组装 `mingw/` 链接包（`bundle_toolchain.cmake`、`CMakeLists.txt`） | `ZAN_MINGW_ROOT`（CMake cache 或环境；空 = 自动）、`MINGW_ROOT`、`MINGW_HOME` | PATH 上的 `x86_64-w64-mingw32-gcc` / `gcc`，再枚举 MSYS2 `mingw64/ucrt64/clang64`、TDM-GCC、`mingw64`、scoop、用户目录 |
| 原生驱动编译用的 clang | `ZAN_CLANG`、`ZAN_LLVM_ROOT`、`LLVM_ROOT`、`LLVM_HOME` | PATH，再枚举 `LLVM_DIR` 推导根、`~/.mozbuild/clang`、vswhere 报告的每个 VS 的 `VC\Tools\Llvm\x64`、`Program Files\LLVM` |
| 打包 gdb | `ZAN_GDB_DIR`、`ZAN_GDB`、`MINGW_ROOT`、`MINGW_HOME` | PATH，再枚举 MinGW 根（同上） |
| zan-dap 运行时找 gdb（`src/dap/MiDebugBackend.zan`） | `ZAN_GDB` / `ZAN_GDB_EXE`、`ZAN_GDB_DIR`、`MINGW_ROOT`、`MINGW_HOME` | zan-dap 同目录，再 PATH，再枚举标准 MinGW 根 |
| FreeType 源码（wasm32 / OHOS 驱动） | `ZAN_FREETYPE_ROOT`、`FREETYPE_SRC`、`FREETYPE_INC` | `%USERPROFILE%\firefox\modules\freetype2` 等用户级 checkout |
| HarmonyOS DevEco Studio（`package_mobile.ps1`） | `ZAN_DEVECO_HOME`、`DEVECO_ROOT`、`DEVECO_SDK_HOME` | Windows Huawei 安装目录、用户目录和 macOS `/Applications/DevEco-Studio.app/Contents` 等，要求 `sdk/default/openharmony/native` |
| release.yml 的 diaguids.lib | `ZAN_DIAGUIDS` | 解压后的 LLVM 目录递归查找，再经 `vswhere` 遍历所有 VS 安装 |

release.yml 的 LLVM 版本不再写在 workflow 里，而是从 `deps/checksums.txt` 中
`# LLVM <version>` 那一行推导，版本与校验和始终同步一处。

## 自举与交叉链接

- 自举闭环由 CMake 默认目标 `zanc2` / `zanc2_stage2` 与 ctest `selfhost_fixed_point` 驱动。
  **纯 Zan 链归一化后字节级固定点已成立**（`zanc2_stage2 == gen3 == gen4` 逐字节一致，仅原始 PE 构建戳不同）；
  Stage0 C 编译器与全部 `src/*_c/` 冻结 C 归档已于 2026-12-10 删除（`B-ID238` 收口），自举链只剩纯 Zan。
  旧链 `scripts\bootstrap.*` 已随旧自举参考链退役一并删除。
- **每次配置都必须给种子**：`-DZAN_BOOTSTRAP_SEED=<纯 Zan 编译器绝对路径>`，或设环境变量
  `ZAN_BOOTSTRAP_SEED`；没有种子时 CMake 直接报错。种子先从当前源码生成 Core，再编译 `zanc2`。
  Windows 构建 `zanc2_stage2`，Linux/macOS 构建 `zanc2_stage2_bin`。常规构建中 CMake 会将自举验证通过的
  `zanc2_stage2` 直接提升为 `build/zanc`。
  - 种子来源：GitHub 预发布 `bootstrap-seed`（`gh release download bootstrap-seed -p 'zanc-<os>-<arch>*'`，
    os 取 `linux`/`macos`/`windows`，arch 取 `x64`/`arm64`），CI 经 `.github/actions/zan-seed` 自动下载；
    或把上一次构建的 `build/zanc` 复制到构建目录之外再用。
  - 种子应位于本次构建的编译器输出之外，并配有该宿主所需的 LLVM 和链接工具。
  - 语言演进到已发布种子编不动时，手动运行 `bootstrap-seed` 工作流（`from=release` 用旧种子刷新；
    种子全部失效时 `from=stage0` 检出 Stage0 仍可用的最后提交 `fd835f1ca8` 重新起链）。
- 验证源码运行时时，将 `ZAN_RUNTIME_SRC` 指向 SDK 提供的有效运行时源码目录，将 `ZAN_RUNTIME_CACHE_DIR` 指向独立空目录，再从该环境启动候选编译器。Core 和有源码的配套单元从指定源树编译，后续构建复用缓存。显式 `--runtime-obj` 可为固定点各代指定同一个 Core。平台工具链和原生库仍按目标提供。
- zanc 自己的链接 ABI 是 `x86_64-w64-windows-gnu`（自带 mingw 工具链包），
  所以给原生运行时交叉编译时也用 `clang --target=x86_64-w64-windows-gnu`，
  这跟上面构建 zanc 用的 MSVC ABI 是两条独立的链，不要混用。
- Windows 开发/发布工具链同时分发 `ld.lld.exe`、`ld.exe` 和 `mingw/`。
  Windows 原生 EXE 必须使用随编译器分发的 LLVM MinGW/PE 链接器 `ld.lld.exe`，
  包含 allocator `--wrap` 时同样如此；缺失或路径为目录时明确失败。
  clang 备用链接路径也用 `--ld-path` 指定同一 LLD。
  GNU ld 2.36.1 曾给原生 TLS 的 `SECREL` 偏移错误添加 `HIGHLOW` 基址重定位，ASLR 后在 ARC release 读线程局部深度时崩溃；不要关闭 TLS/ASLR 掩盖。Windows allocator 内部四个 CRT 分配/释放入口统一从 `msvcrt.dll` 解析，避免 LLD 把 `__real_malloc` 导入 thunk 再绕回包装器。
  GNU ld 对包含数万独立 COFF 节的发布对象可能同时报 `IMAGE_REL_AMD64_REL32`
  溢出和对象内已定义符号的 `undefined reference`。升级编译器时需连同链接器
  一起更新，只有新的 zanc.exe 而沿用旧工具链并不能修复这类链接失败。

GUI/图像/音频/视频/游戏驱动均为纯 Zan、随程序一起编译，不再有 C 驱动库要构建或
打包（原 `build_gui_driver.ps1`、SDK 暂存的本地驱动分支与发布身份的
`--sdk-native-outputs` 均已移除）。

## Linux / macOS

系统 clang 或 gcc + **LLVM 15 或更新**的开发包，`find_package(LLVM)` 能自动找到：

```bash
cmake -B build -G Ninja -DCMAKE_BUILD_TYPE=Release
cmake --build build
```

LLVM 15 是硬性下限：irgen 按不透明指针（opaque pointers）生成 IR，用 LLVM 14
及更早的类型化指针会在几乎每处泛型/闭包/字段存取上被 verifier 拒绝
（`Stored value type does not match pointer operand type`），不是个别用例的问题。
Ubuntu 22.04 自带的 `llvm-14-dev` 因此不可用，装 `llvm-15-dev clang-15` 并显式指定：

```bash
cmake -B build -G Ninja -DCMAKE_BUILD_TYPE=Release \
  -DLLVM_DIR=/usr/lib/llvm-15/cmake \
  -DCMAKE_C_COMPILER=clang-15 -DCMAKE_CXX_COMPILER=clang++-15
```

## 测试分层

见 `AGENTS.md` 第 8、8a 条及 `docs/WORKSPACE_CONVENTIONS.md` §8：默认在一轮收口时
运行探针和锚定匹配的受影响单用例，例如 `ctest -R "^case_<name>$"`；编辑循环不跑
ctest。smoke/standard/full 整档仅在用户明确要求或约定的发布门槛运行。
构建与测试通过 `scripts/build.ps1` / `scripts/test.ps1` 共用串行闸，
它们共享 `build\zanc.exe` 和 stdlib stamp。
