# Zan.Workflow

零 GUI 依赖的通用 DAG 工作流执行引擎，直接消费 `ZanWorkflowGraph` v1 JSON IR（与 `AdminUI` 及桌面 `Zan.Gui.Workflow` 1:1 互通），可供服务端（`Zan.Mvc` / 后台 Worker）与桌面应用共同复用。

## 核心能力
- **可插拔节点执行器**：实现 `IWorkflowNodeRunner`，按节点 `kind`/`type` 注册（FFmpeg、Whisper、LLM、HTTP、SQL、MQTT 等）
- **节点级确定性缓存（断点续跑）**：按「节点类型 + 排序参数 + 上游缓存签名」计算 FNV-1a 64-bit 哈希；修改下游节点参数重跑时，未变动的上游节点自动命中缓存跳过
- **统一 SSE 事件流**：`WorkflowRunEvent.ToSseFrame()` 直接输出 `event: node_done\ndata: {...}\n\n`，服务端推送与 Web/桌面实时同步
