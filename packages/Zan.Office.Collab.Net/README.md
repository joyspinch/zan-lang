# Zan.Office.Collab.Net

生产级实时协同传输与持久化房间服务端包（基于 `Zan.Net` RFC 6455 WebSocket + `Zan.Office.Collab`）。

- `CollabRoomStore`：按房间持久化 `.meta.json`、`.snap.txt`、`.wal.jsonl`（Append-only WAL + 定期快照压缩 + 重启自动回放恢复）。
- `CollabWsServer`：多房间 WebSocket 协同服务端，连接绑定、房间路由、权威权限与 OT 裁决、断线 `Leave` 广播、WAL 落盘。
- `WsCollabTransport`：基于 `WebSocketClient` 与独立后台线程的 `ICollabTransport` 实现，支持自动重连、UI 线程无阻塞 `PollIncoming()` 排空及可选即时唤醒钩子。

### 客户端出站队列

`WsCollabTransport` 的出站队列最多容纳 2048 帧，`maxOutboundBytes` 默认 32 MiB，按编码后的 JSON 字节计量。为让大快照有机会发送，空队列允许单帧超过字节预算。网络线程整批接管队列后释放队列额度，正在发送的批次另占内存。服务端单帧限制仍然生效。

队列拥堵时 `SendEnvelope` 返回 `false`。协作会话会保留待发编辑并安排重试，`SchedulePoll` 让只在收到唤醒后轮询的宿主也能继续发送。直接调用 `SendEnvelope` 的宿主需要自行处理失败。发送窗口、容量与拒绝处理见[待发容量和发送顺序](../Zan.Office.Collab/README.md#待发容量和发送顺序)。

### 慢连接与入站积压

启动前可按业务调整以下两个字节预算。两端都按 JSON 的 UTF-8 字节计量。空队列允许单个大帧通过，便于重连时加载快照，底层协议的单帧限制仍然生效。

| 队列 | 条数上限 | 字节预算 | 超过预算时的行为 |
| --- | --- | --- | --- |
| 服务端每条连接的出站队列 | 1024 帧 | `CollabWsServer.maxOutboundBytesPerClient` 默认 32 MiB | 立即停止该连接的排队和读写，其他连接继续发送 |
| 客户端待交付的入站队列 | 2048 个事件，含连接事件 | `WsCollabTransport.maxInboundBytes` 默认 32 MiB | 清理积压并断线，重连后按确认版本补齐或加载快照 |

每条服务端连接有独立的发送队列。`server.FindClient(clientId)` 可能返回 `null`，持有的连接也可能在重连时被替换。通过 `conn.QueuedBytes()` 查看等待发送的字节数，`server.OutboundOverflowCount()` 累计房间分发时因队列溢出隔离的连接次数。正在发送的一帧单独占用内存。发送失败或只写出部分帧时，服务端中止该连接，避免继续写入不完整的消息流。

`transport.InboundQueuedBytes()` 统计等待宿主交付的消息，调用 `PollIncoming()` 交接整批消息时释放额度。`transport.InboundOverflowCount()` 统计入站溢出次数。宿主长时间暂停时可能触发重连，应继续在唤醒后轮询。字节预算不含已交接批次、解码对象、网络缓冲区和其他连接。客户端待发的本地操作由协作会话单独保管。

[双端回环测试](../../tests/perf/gui/datatable_collab.zan) 覆盖写泵停滞、UI 暂停轮询、未发编辑重放和跨端公式结果校验。

### 协作版本心跳

`WsCollabTransport` 默认每 15 秒发送一次心跳，持续收到光标消息也会核对版本。`heartbeatIntervalMs` 设为 0 会停用心跳和静默丢包检测。服务端仅为连接已经加入的房间返回当前文档版本。连接绑定多个房间时，自定义客户端需要在 `Ping` 中指定 `roomId`。无法确定房间时，响应只用于保活。

在宿主线程调用 `PollIncoming()`，先处理已收到的消息，再检查入房与补齐超时。使用 `SetWakeup` 的事件驱动界面应在收到唤醒后调用 `PollIncoming()`，即使没有新消息也可能需要重试。网络线程只负责排队和唤醒。重试配置和自定义传输接入见[协作会话说明](../Zan.Office.Collab/README.md#静默丢包与同步超时)。
