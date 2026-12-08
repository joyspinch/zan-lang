# Zan.Office.Collab

Headless 通用多人协同办公与权限裁决框架（零 `Zan.Gui` 依赖、零传输协议绑定），供桌面客户端与服务端房间共用同一套文档同步内核。

## 核心模块

- `CollabTypes.zan`：`CollabOp`、`CollabPresence`、`CollabEnvelope` 统一协议信封与 JSON 编解码，`CollabIdGen` 分布式无碰撞 ID 生成器。
- `CollabPermission.zan`：四级企业权限策略（`View / Comment / Edit / Export / Manage` + 工作表区域锁 + 多维表字段隐藏/只读与行归属规则 + 演示/文档对象锁），含服务端视图裁剪脱敏。
- `CollabTransport.zan`：`ICollabTransport`、`CollabWireBridge`（可对接公司内部 WebSocket / gRPC / RPC）、`InMemoryCollabBus`（本地多端直连/测试总线）与 `ICollabDocDriver` 引擎适配契约。
- `CollabDrivers.zan`：`BitableCollabDriver`、`XlsxCollabDriver`、`PptxCollabDriver`、`DocxCollabDriver` 四端协同驱动（含 OT 坐标变换、LWW 合并与快照编解码）。
- `CollabSession.zan`：`CollabClientSession` 客户端同步会话（乐观执行、断线重连待发队列、隔离的个人本地撤销/重做、远端拒收自动回滚、协作者感知列表）。
- `CollabRoom.zan`：`CollabServerRoom` 服务端权威房间（幂等去重、权威权限裁决、区间 OT 追平、快照压缩与按权限脱敏广播）。
