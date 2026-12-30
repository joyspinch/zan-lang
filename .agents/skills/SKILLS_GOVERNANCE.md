# Skills 维护与同步

原则：**skill = AI 可读、可落地的通用规范标准**，不含流水账、不含机器专属
内容、不记日期编号。经验教训沉淀时先问"换个项目还成立吗"，不成立就扔。

## 准入标准（新增/修订 skill 时执行）

1. 规则三要素齐全：动作 + 理由 + 适用边界；缺一不收。
2. 无流水账：日期、会话编号、"本轮/本机/这个 demo"、一次性排查过程不进正文。
3. 被推翻的旧规则同一提交删除，不留僵尸条目。
4. 单 skill ≈300 行内；逐坑细节/长流程挪 references/ 子文件。
5. description ≤2 行，只写真实触发场景。
6. 机器专属内容（路径/尺寸/环境限制）进项目文档或代码注释，不进 skill。
7. **路径必须能落地**：skill 里写的文件/脚本在仓库里要真实存在。搬过家的
   东西要在同一提交里改掉引用（例如 GUI 源码位于 `github:joyspinch/zan-gui/src/Zan/Gui`）。
   机器绝对路径一律换成仓库相对路径或 `<ZAN_SDK>` 一类占位符。

## 当前 skill 清单（工作区 19 个）

| skill | 定位 | 发布包 |
|---|---|---|
| zan-dev-standards | Zan 开发总纲：工作流闭环、代码规范、验证纪律、沉淀纪律（验证/并发细节在 references/verification.md） | 是 |
| zan-workflow | 版本提交与任务管理规范：提交信息格式、提交纪律、任务台账、会话卫生 | 是 |
| app-migration | 业务程序迁移与复刻规范：C#/强类型/业务系统向 Zan 迁移的方法论与纪律 | 是 |
| product-quality | 按用户任务、市场证据和失败恢复核对产品完整性 | 是 |
| interaction-design | 验证表单、列表、编辑器与游戏菜单的焦点、反馈和恢复 | 是 |
| performance-engineering | 按设备和负载建立性能基线，对比延迟、帧时间与资源占用 | 是 |
| quality-assurance | 将验收结论绑定到本次操作、断言和回归证据 | 是 |
| gui-design | GUI 排版、审美与现代交互体验规范（含 references/ 细节） | 是 |
| web-design | 现代浏览器网页美学与交互体验规范（官网/落地页与高密度后台双轨，适配 Zan.Web） | 是 |
| game-dev | 游戏帧循环/HUD/手感规范 | 是 |
| zan-modeling | 3D 程序化建模、参数化资产、网格检查与多视角验收 | 是 |
| server-dev-standards | 服务端架构规范 | 是 |
| data-modeling | 数据建模通用准则（桌面/游戏/服务端） | 是 |
| server-db-design | SQL 专属数据层细则 | 是 |
| zan-compiler-internals | 编译器内部契约（改 src/compiler 才触发） | 是 |
| zan-development | 写/改 Zan 代码的固定流程（SDK 使用面） | 是 |
| zan-debugging | 诊断跑不起来的 Zan 程序（SDK 使用面） | 是 |
| zan-mcp | 驱动 SDK 的 MCP 服务（SDK 使用面） | 是 |
| zan-sdk-agent | 仓库内配套工具用法：查地图定位、查影响面、算该跑哪组 ctest | 否（仅工作区） |

## 同步和验收

上表的“发布包”列是 `scripts/sync_standards.py` 读取的发布清单。新增、移除、改名时同时修改目录和表格。每个目录一行，取值为“是”或“否（仅工作区）”。`zan-sdk-agent` 保持工作区专用。以下命令均在主仓根目录执行。

1. 在 `.agents/skills/` 修改入口、附册和示例。检查入口名称与目录一致，有触发描述，发布的相对链接不指向工作区专用文件。更新 `tools/ai_pack/AGENTS.md` 和 `tools/ai_pack/docs/` 中受影响的索引。
2. 执行 `python3 -B scripts/sync_standards.py --check`。`DRIFT` 表示缺少副本或内容不同。先核对同名文件的本地修改，写模式会按真源覆盖。`STALE` 表示 SDK 多出文件，需核查是否应迁移或按路径移除。脚本报告失败，保留文件，不将其分发到全局目录。
3. 执行 `python3 -B scripts/sync_standards.py`，再运行 `--check`。SDK 和已存在的全局目录各自与真源比较。自定义位置可显式传 `--global-dir`。全局额外文件保留。相邻 ZanAgent 文档目录存在时同步两份总纲。
4. 执行 `python3 -B tests/test_sync_standards.py` 检查缺失、失配和拒绝发布场景。执行 `python3 -B tests/quality_skills_install.py` 用构建的 `zan-mcp` 验证 SDK 安装、内容、链接、占位符替换及项目自定义文件的升级保护。
5. 桌面窗口、尺寸表、皮肤或锁有改动时执行 `python3 -B tests/quality_gui_docs.py`。需要配套的 `build/zanc`、`zan-gui-gen` 和包含锁定提交的独立仓，可用 `--repo` 和 `--zanc` 指定位置。见 `docs/guides/QUICKSTART_GUI_5MIN.md`。
6. 限定路径提交真源、发布副本、回归和相关文档。发布时 SDK 的 `ai/skills/` 由打包流程生成。

## 维护依据

- 编译器与运行时查 `docs/BUILD_TOOLCHAIN.md`、`docs/OBJECT_LAYOUT.md`、编译器帮助、实现和用例。主仓测试与独立包回归分开验证，见 `docs/PACKAGE_MIGRATION.md`。业务项目依赖见 `docs/PM_GITHUB.md`。
- 桌面 Zan.Gui 2.x 的同名 HTML 和 CSS 由 `zan-gui-gen` 编译。入口见 `gui-design/references/html-window.md`，外观和回归分别见 `skin-materials.md` 与 `gui-verification.md`。浏览器 DOM 的 `--target web` 见 `zan-development/references/web-publish.md`。
- 技能内形如 `<zan-gui>/tests/...` 的路径相对对应独立包仓根目录。根据包清单的 `source` 定位实际仓库。`packages/` 只供主仓恢复和消费。
