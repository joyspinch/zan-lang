# Zan.Gui.Workflow

轻量零依赖的桌面原生**无限画布工作流引擎**，与 `AdminUI` 的 `WorkflowCanvasPage` 共用同一份 `ZanWorkflowGraph` v1 JSON IR（`*.zanflow.json`）。

适用于通用节点编排场景：
- **AI 视频/多媒体管线**（素材输入 → 语音转写 / AI 生成 → 音视频合成 → 导出发布）
- **AI Agent / RAG 编排**（触发器 → 意图路由 → 知识库检索 → 大模型推理 → Webhook/审批）
- **IoT 规则引擎 / ETL 数据流 / 企业审批自动化**

## 快速上手

```zan
using Gui;
using Gui.Component.Workflow;

WorkflowCanvas canvas = new WorkflowCanvas();
canvas.SetGraph(WorkflowPresets.CreateAiVideoPreset());
canvas.FitToView();

// 与 AdminUI 1:1 互通的 .zanflow.json 导入导出
string irJson = canvas.ExportJson();
canvas.LoadJson(irJson);
```

## 交互快捷键

| 操作 | 行为 |
|---|---|
| 滚轮 | 以鼠标为锚点无级缩放（25% – 250%） |
| 拖动空白 / 中键拖动 / 空格+拖动 | 平移无限画布 |
| 拖动节点 | 移动节点并吸附 20px 网格（支持多选同移） |
| 拖动输出端口 → 输入端口 | 类型校验的贝塞尔连线（含防成环校验） |
| `Shift` + 拖动空白 | 框选多个节点 |
| 双击节点标题栏 | 折叠 / 展开节点主体 |
| `Delete` / `Backspace` | 删除选中节点或连线 |
| `Ctrl+Z` / `Ctrl+Y` | 撤销 / 重做 |
| `Ctrl+D` | 复制选中节点 |
| `F` / `L` / `0` | 适配画布 / 自动拓扑排版 / 重置 100% 缩放 |
