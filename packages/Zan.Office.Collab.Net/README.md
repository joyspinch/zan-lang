# Zan.Office.Collab.Net

生产级实时协同传输与持久化房间服务端包（基于 `Zan.Net` RFC 6455 WebSocket + `Zan.Office.Collab`）。

- `CollabRoomStore`：按房间持久化 `.meta.json`、`.snap.txt`、`.wal.jsonl`（Append-only WAL + 定期快照压缩 + 重启自动回放恢复）。
- `CollabWsServer`：多房间 WebSocket 协同服务端，连接绑定、房间路由、权威权限与 OT 裁决、断线 `Leave` 广播、WAL 落盘。
- `WsCollabTransport`：基于 `WebSocketClient` 与独立后台线程的 `ICollabTransport` 实现，支持自动重连、UI 线程无阻塞 `PollIncoming()` 排空及可选即时唤醒钩子。
