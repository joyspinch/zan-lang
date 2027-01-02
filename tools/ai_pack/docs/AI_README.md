# AI_README — 怎么让 AI 用这个 SDK

> 这份是给**人和团队**看的总说明（中文）。AI 客户端自己读的是英文的
> `AGENTS.md` / `llms.txt` / skills——本文解释它们各自是什么、怎么接、怎么用。
> 路径都相对本 SDK 根目录。

## 1. 一句话

把 AI 编辑器（ZCode / Cursor / Copilot / Windsurf…）指到你的**项目目录**
（不是这个 SDK 目录），AI 就能通过 `tools\zan-mcp.exe` 查标准库真实签名、
抄可编译的官方示例、编译验证、按规矩改代码——不猜 API、不编造接口。

## 2. 接入：三种方式任选其一

三种方式都只是**写配置文件**，没有任何需要人工运行的常驻服务：MCP 走 stdio，
客户端（ZCode / Cursor / VS Code…）打开项目时会**自动把
`tools\zan-mcp.exe --stdio <项目>` 当子进程拉起**，会话结束自动回收。
首次连接多数客户端会让你确认一次，之后全自动。

| 方式 | 操作 | 适合 |
| --- | --- | --- |
| 命令行 | `tools\zan-mcp.exe --init-agent D:\path\to\project`（加 `--force` 覆盖已有） | 命令行或脚本 |
| AI 自举 | 上面都不在？AGENTS.md 里写了：让 AI 自己跑 `<zan-mcp> --init-agent .`，重开项目即自动连上 | 没人配置、只有 AI 在场 |
| 不用 MCP | 让 AI 直接读根目录 `llms.txt`（一页索引）和 `AI_ONBOARDING.md`，用 `toolchain\zanc.exe` 编译验证 | 任何客户端，随时可用 |

前两种会往**项目**里写入（占位符 `<ZAN_MCP>`/`<ZAN_SDK>`/`<ZAN_PROJECT>` 自动
展开成这台 SDK 的真实路径，已有文件不覆盖）：

```
AGENTS.md            AI 在 Zan 项目里必须守的规矩（短，先读它）
.agents\skills\      随 SDK 安装的技能和附册（见 §4）
.mcp.json            标准 MCP 客户端
.cursor\mcp.json     Cursor
.vscode\mcp.json     VS Code / Copilot
```

注意：`ai\` 目录里的同名文件是**模板**，占位符原样保留——手工复制无效，
必须走 `--init-agent`。

接好后，AI 的第一个调用应该是 **`zan_start_here`**：一次拿全项目布局、
入口文件、构建命令、编码规矩和工具目录，不用爬目录。

## 3. zan-mcp 工具目录（按用途）

完整清单以 `tools/list` 为准；Zan 语义工具只在 SDK 齐备时出现，不会开出
注定失败的工具。

| 用途 | 工具 |
| --- | --- |
| 入口 | `zan_start_here`（第一调用）、`health_check` |
| 查 API——写码前先查，别猜 | `zan_api_search`（符号检索）、`zan_lookup_symbol`（精确定位定义+签名+摘要）、`zan_list_members`（一个类型的全部成员）、`zan_read_context`（按符号名直接读那段源码窗口） |
| 改之前评估影响 | `zan_find_refs`（谁引用它/谁继承它/多少是测试）、`zan_change_impact`（引用 + 受影响的路由和表）、`zan_project_overview`（工程全貌：模块/路由/实体） |
| 服务器工程 | `zan_route_lookup`（URL→action→权限门）、`zan_orm_lookup`（实体→表→列→门面） |
| 验证——说完要能证 | `zan_compile`（编译一个片段，返回结构化诊断）、`zan_build_project`（编译整个工程）、`zan_gui_snapshot` / `zan_gui_preview`（Windows/macOS/Linux 宿主机真窗口拉起、布局树与排版约束诊断、自动窗口截屏 PNG 回传，支持 `keep_open: true` 保留窗口交互） |
| 控件规格与示例 | `zan_example`（可编译的官方示例，带目录）、`zan_control_schema`（控件 PropSpec 目录：schema + Props/Events 规格） |
| 文件、命令与网络 | `list_dir` `read_file` `write_file` `edit_file` `search_text` `find_files` `run_command`（支持 `sh`/`bash`/`zsh`）、`http_request`（本地 `127.0.0.1` 与远程 HTTP(S) 接口联调）、`mkdir`/`move_path`/`copy_path`/`delete_path`/`stat_path` |
| 扩展包生态管理 | `pkg_list_installed`（查看项目已装包）、`pkg_search`（查本地目录或索引）、`pkg_install`（从本地复制包，GitHub 依赖及锁文件用 `zan-pm`）、`pkg_info`（扩展包元数据详情） |
| 索引维护 | `zan_refresh_index`（加过控制器/实体后重建语义索引）、`zan_refresh_knowledge`（重建 gallery） |
| 技能 | `skills_list`（名字+一行摘要）、`skill_read`（读选中那一个的正文） |

常用模式与收权开关：macOS/Windows 本机可信开发推荐加 `--sandbox process`（同时启用 `run_command` 含 `zsh`、`http_request` 与 `zan_gui_snapshot` 真窗口调试；macOS 首次截屏需给宿主客户端开启「屏幕录制」权限）；独立网络开关 `--allow-network` / `--no-network`（环境变量 `MCP_ALLOW_NETWORK` / `MCP_NO_NETWORK`）；收权用 `--read-only`（禁写）、`--no-exec`（禁 shell 与 GUI 预览）。HTTP 共享部署见 `MCP_HOSTING.md`（令牌走环境变量，不进配置文件）。

## 4. Skills（按需读一个，别全读）

用 `skills_list` 查看当前可见的技能，再用 `skill_read(name)` 取正文。需要附册时传入相对技能目录的 `file`。

| 技能 | 什么时候读 |
| --- | --- |
| `zan-development` | 任何写/改 Zan 代码的任务：固定流程 定位→查 API→改→编译→运行 |
| `zan-debugging` | 编译失败、运行不对、内存可疑：诊断分层排查 + ARC 泄漏报告 + LSP/DAP |
| `zan-mcp` | 接 MCP 客户端、MCP 行为异常、或要部署共享 HTTP 服务器 |
| `zan-dev-standards`、`zan-workflow` | 编码约定、定向验证与版本协作 |
| `gui-design`、`web-design`、`interaction-design` | 桌面控件、浏览器页面与交互状态 |
| `game-dev`、`zan-modeling` | 游戏循环、HUD 和三维资产 |
| `server-dev-standards`、`server-db-design`、`data-modeling` | 服务端、数据库与领域模型 |
| `app-migration`、`zan-compiler-internals` | 应用迁移或工具链源码维护 |
| `product-quality`、`quality-assurance`、`performance-engineering` | 需求完整性、回归证据与性能基准 |

位置：模板在 SDK 的 `ai\skills\`，`--init-agent` 后进项目的 `.agents\skills\`。

## 5. 知识库（离线生成物，别手改）

`knowledge\` 下的文件由 `scripts\gen_knowledge.ps1` 从随包 stdlib 生成，
是"查得到"而不是"记得住"的数据源：

| 文件 | 内容 | 谁在用 |
| --- | --- | --- |
| `symbols.json` | 标准库全量符号索引（名字/签名/文件：行/摘要） | `zan_api_search` 或直接检索索引 |
| `gallery.json` | 金标示例目录 | `zan_example` |
| `packages-catalog.json` | 官方扩展包元数据索引（命名空间反查与生态清单） | `pkg_search` |
| `examples-catalog.json` | 示例与模板特征索引（代码模式参考） | 示例发现工具 |
| `controls.json` | 控件 PropSpec 目录与设计器规格 | `zan_control_schema`、GUI designer |

## 6. 常见问题

- **C# 这些语言不用 MCP，Zan 为什么要？** 因为模型见过海量 C# 代码，签名靠
  记忆就大差不差，还有成熟的 LSP 兜底；而 **Zan 的训练数据是零**——不给工具，
  模型只能编造 API。MCP 在这里不是锦上添花，是把"猜"换成"查"的最短路径：
  `zan_api_search`/`zan_example`/`zan_compile` 直接对症。顺带的好处是编辑回路
  有护栏（`edit_file` 拒绝模糊替换、编译返回结构化诊断）和默认的工作区隔离。
  没有它也能干活——`llms.txt` + `toolchain\zanc.exe` 就是无 MCP 的完整回路，
  只是每一步都更贵。
- **AI 写的代码编译不过/方法不存在？** 它在猜 API。规矩（`AGENTS.md` §1）是
  写前必须 `zan_api_search` / `zan_example`；让它先调这两个再动手。
- **`<ZAN_MCP>` 字样的文件能直接用吗？** 不能。那是模板占位符，
  用 `tools\zan-mcp.exe --init-agent <项目>` 展开。
- **想换规矩/加技能？** 改 SDK 的 `ai\` 模板，然后在项目里
  `--init-agent --force`（会覆盖它写入的那几个文件，不动你的代码）。
- **多人/CI 共用一个服务器？** 见 `MCP_HOSTING.md`：一个 HTTP 实例服务
  多项目，`--frozen-tools` 保持工具目录稳定，令牌走 `ZAN_MCP_TOKEN`。
- **这个 SDK 目录本身能当工作区吗？** 不能。项目建在别处，SDK 只提供
  编译器、开发工具和知识库。
