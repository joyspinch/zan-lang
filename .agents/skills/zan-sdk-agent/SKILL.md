---
name: zan-sdk-agent
description: 在 zan-lang 源仓定位符号与消费者，选择主仓、SDK 集成或独立包仓的构建与定向验证入口。
---

# zan-lang 源仓定位与验证

## 先确认改动归属

| 改动 | 源码和回归位置 | 如何验证 |
|---|---|---|
| 编译器、运行时、标准库、包管理行为 | 主仓 `src/`、`stdlib/`、`tests/` | 最小探针与受影响的主仓单例 |
| 包的实现、皮肤、包内驱动或业务语义 | 对应独立包仓的 `src/`、`tests/` 等目录 | 先看该仓测试入口。Zan.Gui 2.x 用 `bash build.sh`，核对生成器、主题源和生成表，按 [组件回归](../gui-design/references/gui-verification.md) 记录范围 |
| SDK 工具、模板或包集成 | 主仓的工具、模板、发行清单及锁文件 | 需要 SDK 时显式启用 SDK 模式，再确认测试已注册 |

主仓 `packages/` 是忽略的构建输入。按 `tools/sdk_packages/zan.pkg` 和 `zan.lock` 查来源与提交，勿在恢复目录开发或强行加入 Git。复现只需恢复，升级才更新锁文件。迁移本地改动、检查锁差异和恢复命令见 `docs/PACKAGE_MIGRATION.md`。应用项目使用自己的清单和锁，见 `docs/PM_GITHUB.md`。

## 查符号和影响面

```powershell
tools/agent/map.ps1 -Find 'ReadAllText'
tools/agent/map.ps1 -Callers 'File.ReadAllText'
tools/agent/impact.ps1 -Path stdlib/System/IO/File.zan
tools/agent/verify.ps1 -Paths stdlib/System/IO/File.zan -DryRun
```

地图缺失或过期时查源码，按需用 `scripts/build_repomap.ps1` 重建。检查模板、示例和独立包的消费者，特别注意旧索引漏掉的仓外路径。`verify.ps1` 给出候选检查，实际注册和包仓清单决定用例名。模板按 `template.manifest` 和 `zan.proj` 创建实例，先替换占位符再编译。

## 构建与测试

- 已有 `build/zanc.exe` 可直接编译，独立输出放 `_scratch/<任务>/`，无需共享锁。验证不复制源码、包或构建树。多文件项目按项目构建入口提供源文件集合。
- Windows 上修改共享构建树先看 `scripts/build_gate.ps1 -Status`，使用 `pwsh -File scripts/build.ps1`。默认构建不依赖 SDK 包。首次配置须有纯 Zan 种子，见 `docs/BUILD_TOOLCHAIN.md`。新增用例未注册时用 `-Configure` 重配并保留需要的 `-Sdk` 模式。
- 收口时先查 `ctest --test-dir build -N -R "^case_<name>$"`，确认命中再用 `pwsh -File scripts/test.ps1 -Match '^case_<name>$'`。单跑锚定，避免 `case_det_`。编辑循环只做编译、诊断和探针。定向预算 80 条，同组 10 分钟内不重复跑。整档仅用户点名或发布门槛使用。
- 完整 SDK 用 `pwsh -File scripts/build.ps1 -Sdk`，其他平台配置 `-DZAN_BUILD_SDK=ON`。涉及模板集成时确认 `^templates_build$` 已注册，再按需要定向执行。仅检查锁定来源用 `python -I -B scripts/package_deps_check.py`，加 `--sources` 才检查已安装源码。
- 独立包仓有 `tests/run.py` 时先 `python -B tests/run.py --list`，再 `python -B tests/run.py --zanc <编译器绝对路径> --deps <可信包仓父目录> <用例名>`。已安装到包内 `.zan-packages/` 时可省略 `--deps`。脚本不自动下载依赖，省略用例名会扩大执行范围。其他包按各仓说明执行。
