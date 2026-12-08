# Zan.Office.Workflow

纯无头（headless，零 `Zan.Gui` 依赖）办公自动化工作流引擎，基于 SDK 的 `Zan.Workflow` DAG 执行器与 `ZanWorkflowGraph` v1 JSON IR（与桌面 `Zan.Gui.Workflow`、`AdminUI` 1:1 互通）。

## 核心模块

- `OfficeWorkflowCatalog` / `OfficeWorkflowPresets`：办公节点目录（单一事实源）与开箱即用预设工作流（Excel 报表转 PDF、Word 合同批量套打、多维表同步归档）。
- `OfficeWorkflowEngine`：注册 11 种办公自动化 `IWorkflowNodeRunner`（`office_read_xlsx`、`office_write_xlsx`、`office_read_csv`、`office_write_csv`、`office_filter_rows`、`office_docx_template`、`office_export_pdf`、`office_bitable_read`、`office_bitable_append`、`office_text_template`、`office_webhook`）。
- `BitableWorkflowBridge`：多维表 `AutomationRule ↔ ZanWorkflowGraph v1 JSON` 双向转换、多维表跨表 `Relation/Lookup/Rollup` ER 全景图生成器、自动化画布执行联动。
