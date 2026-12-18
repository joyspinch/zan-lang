# Zan.Office.Collab

Headless 通用多人协同办公与权限裁决框架（零 `Zan.Gui` 依赖、零传输协议绑定），供桌面客户端与服务端房间共用同一套文档同步内核。

## 核心模块

- `CollabDocKind.zan`：`CollabOp`、`CollabPresence`、`CollabEnvelope` 统一协议信封与 JSON 编解码，`CollabIdGen` 分布式无碰撞 ID 生成器。
- `CollabUserCtx.zan`：四级企业权限策略（`View / Comment / Edit / Export / Manage` + 工作表区域锁 + 多维表字段隐藏/只读与行归属规则 + 演示/文档对象锁），含服务端视图裁剪脱敏。
- `ICollabTransport.zan`：`ICollabTransport`、`CollabWireBridge`（可对接公司内部 WebSocket / gRPC / RPC）与 `ICollabDocDriver` 引擎适配契约。
- `XlsxCollabDriver.zan`：`BitableCollabDriver`、`XlsxCollabDriver`、`PptxCollabDriver`、`DocxCollabDriver` 四端协同驱动（含 OT 坐标变换、LWW 合并与快照编解码）。
- `CollabClientSession.zan`：`CollabClientSession` 客户端同步会话（乐观执行、断线重连待发队列、隔离的个人本地撤销/重做、远端拒收自动回滚、协作者感知列表）。
- `CollabServerRoom.zan`：`InMemoryCollabBus` 本地多端测试总线和 `CollabServerRoom` 服务端权威房间（幂等去重、权威权限裁决、区间 OT 追平、快照压缩与按权限脱敏广播）。

## 工作簿同步

`XlsxCollabDriver` 在接入工作簿、加载快照和增删行列后重建公式依赖图。`xlsx.set_cell`、撤销、重做及单格拒绝回滚都会更新计算结果。修改或清除公式时会更新依赖关系。只改值时会重算相关后继和引擎标记的易失公式。各端使用本机 `Zan.Xlsx.Formula` 引擎，支持的函数以该引擎为准。时间、随机数等易失函数的结果可能因端而异。

多个客户端写同一格时，以服务端提交顺序为准。收到另一端的写入后，客户端保留自己尚待提交的最后一个值，第一笔在途修改的撤销基准更新为对方刚写入的值。已被对方覆盖的同格个人撤销和重做记录失效。其他工作表或其他单元格的历史保留。DataTable 自己的撤销入口会额外校验当前值，使用方式见 [Office 适配层](../Zan.Gui.DataTable.Office/README.md)。

### 同一工作表上的原子值写入

```zan
XlsxCellBatch batch = new XlsxCellBatch();
if (batch.Add(0, 0, CellValue.Number(11.0)) && batch.Add(0, 1, CellValue.Bool(true))) {
    CollabOp op = batch.Build(sheetId);
    if (op != null) { session.SubmitLocalOp(op); }
}
```

`xlsx.set_cells` 使用 `targetScope` 指定工作表。`payloadJson` 形如 `{"cells":[{"cell":"A1","value":11},{"cell":"B1","value":true}]}`。地址采用规范的大写 A1 格式，值可为有限数字、布尔、文本或表示清空的 `null`。同一地址只允许出现一次。拒绝覆盖公式、错误值、溢出子格和工作表锁定单元格。最多 4096 个目标，载荷与逆操作各限 1 MiB。任一次 `Add` 失败后该批次失效，`Build` 返回 `null`。

客户端与房间逐格核权。驱动在写入前捕获全部旧值，写入后合并依赖传播并重算一次。整批共用一个操作标识、一个版本和一条待发记录。`LocalUndo` 和 `LocalRedo` 以批次为单位。远端覆盖已确认批次中的任一格时，该条个人历史整体失效。并发行列移动会同时调整正向、逆向坐标。如果任一目标被删除或移出工作表，整批失效。普通 `OpSubmit.ops` 仍按操作逐项确认。

该操作需要同一房间的客户端和服务端一起升级。旧客户端无法应用新操作。批次只覆盖单表值写入，结构、公式及样式操作仍走原有接口。

`clientId` 在同一房间的活跃客户端之间应唯一。重新创建会话时，`JoinAck` 会用服务端最近的确认序号续接本地序列。请优先等待 `joined` 再编辑。断线后保留原会话，调用传输层重连即可。默认在内存中保存待发队列。需要跨进程恢复时可启用下述文件日志。快照加载失败时检查 `lastError` 和 `needsRejoin`，重新加入前保留队列和原确认版本。历史已被压缩且缺少坐标变换日志时，仍会拒绝无法安全合并的旧编辑。

### 个人撤销和重做容量

`CollabClientSession` 的 `maxHistoryOps` 默认 1,000 条，`maxHistoryBytes` 默认 32 MiB。两栈合计，批量写入算一条。设置为非正数可单独取消该项限制。调低预算立即生效，优先移除最远的重做记录，再移除最旧的撤销记录。新编辑清空重做路径。单笔编辑本身超限时，写入继续同步，此次和此前的个人历史一起失效。

`HistoryBytes()` 按下表中 `maxPendingBytes` 的字段计算历史字符串字节数，包括逆向 JSON。远端变换、拒绝回滚和快照重放会更新计费。这个数不含坐标索引、对象和容器开销。宿主只读 `localUndoStack` 和 `localRedoStack`。`ClearHistory()` 清空两栈，保留文档、待发操作和磁盘日志。之后从快照重放待发单元格写入时，仍会按当前预算重建对应的个人历史。

### 待发容量和发送顺序

`CollabClientSession` 对编辑、撤销和重做共用同一个待发队列。接口返回 `true` 表示本地已接受，服务端仍可能拒绝。宿主只读 `pendingQueue`，不要直接改动队列或其中的操作。

| 会话设置 | 默认值 | 用途 |
| --- | --- | --- |
| `maxPendingOps` | 10,000 | 限制所有未确认的操作条数，含已交付传输层的操作 |
| `maxPendingBytes` | 32 MiB | 累加操作标识、客户端、用户、类型、目标、字段、正向及逆向 JSON 的 UTF-8 字节数 |
| `maxInFlightOps` | 32 | 等待确认的发送窗口，最小为 1。结构编辑单独发送，确认后才发送后继编辑 |

`PendingBytes()` 返回当前队列的字符串字节数。该预算不包含对象开销、工作簿、历史栈或网络缓冲。超限时新操作返回 `false`，可读 `lastError`。远端变换、逆值重算或日志恢复可能让已有队列暂时超过预算，会话继续排空队列。磁盘日志有独立的容量限制。

`InFlightCount()` 返回队首已交付传输层的操作数，变换拆分后的分片单独计数。传输返回 `false` 时，`SendBlocked()` 为真，后继编辑在本地等待。首次等待 25 毫秒，连续失败时等待时间翻倍，最长 1 秒。恢复后从失败项继续发送。入房与补齐请求遇到在线拒发也会重试，仍受 `syncRetryLimit` 限制。自定义事件驱动传输应实现 `SchedulePoll(long deadlineMs)`，按单调时钟安排宿主线程调用 `PollSync`，以覆盖用户编辑时没有入站消息的情况。

单格或批量写入被拒时，会话撤回同表后继值并按顺序重放，更新后续撤销基线。如果行列插删等结构操作被拒且仍有后继编辑，`RequiresReview()` 返回 `true`，会话暂停编辑和重连，保留本地文档、待发队列及已启用的日志。请先导出本地副本，对照服务端文档核对坐标和未提交内容，再用新会话恢复工作。核对状态只属于当前会话，重新打开原日志会再次尝试重放原操作。

### 重启后恢复待发编辑

额外导入 `using Zan.Office.Collab.Persistence;`。为每个房间、文档、用户和客户端组合选择独立的本地文件，所在目录需已存在且允许写入。下面的示例适用于传输已就绪、需要手动入房的宿主。日志对象的生命周期要覆盖整个会话。

```zan
using (FileCollabOutbox store = new FileCollabOutbox(path)) {
    if (!session.AttachOutbox(store)) {
        Console.WriteLine(session.lastError);
        return;
    }
    session.Join();
    // 在此运行宿主消息循环，直到停止传输并结束会话。
}
```

使用 `WsCollabTransport` 时，将示例中的 `session.Join()` 换成 `transport.Start()`，由连接事件触发入房。启用日志后，首次入房完成才能编辑。之后掉线仍可编辑、撤销和重做。`AttachOutbox` 会在临时队列完整校验文件，成功后才把操作交给会话。绑定失败时请停止打开该会话并提示用户检查文件。重启后使用原来的客户端标识和用户，连接服务端取得快照，才能重建工作簿并重放待发操作。

- 每次编辑成功返回前同步追加一条记录并刷新文件。确认队列减半或清空时重写日志。同步、拒绝和远端变换也会更新待发记录。单文件上限为 16 MiB 和 10,000 条记录，达到上限时新编辑失败，已有记录保留。同步写盘会增加编辑延迟，宿主可自行实现 `CollabOutbox`。
- 恢复时从服务端快照和操作日志重建工作簿，依据已确认序号和操作标识排除已提交写入。只针对操作基线之后的远端变更调整坐标。若历史压缩导致缺少变换依据、用户权限变化或日志损坏，保留文件并通过 `lastError` 报告。`outboxFailed` 表示需停止编辑并重新打开核对。
- 文件包含明文编辑内容和身份标识，不保存认证令牌、完整工作簿或个人历史栈。请放在用户私有目录。逐行 SHA-256 校验用于发现意外损坏，不能发现文件被整行截去尾部或阻止有写权限的程序重新生成内容。日志不能单独用于离线冷启动。
- 测试覆盖独立进程写入后直接退出、重启接管和本地写入失败。突然断电时的行为取决于文件系统和硬件，Windows 平台没有目录同步屏障。写入结果不确定时保留原件核对。

### 版本缺口与重连

`confirmedRev` 表示客户端已处理的服务端版本。收到跳号广播、跨版本的本地操作确认，或提示有新版本的拒绝通知时，会话会从最后确认版本请求 `SnapshotSync`。同一时间只发出一个补齐请求。等待时 `rejoinPending` 为真，新编辑在本地生效并留在 `pendingQueue`。如果又收到更高的版本，客户端会在当前同步完成后继续补齐，再提交新编辑。重复或迟到的广播不会再次修改工作簿。

`JoinAck` 与普通 `SnapshotSync` 响应新增两个可选字段。`syncBaseRev` 表示增量起点或随包快照的实际版本，`syncOpCount` 表示该版本之后随包发送的操作数。并发操作被消解时，服务端版本递增而操作数可以不变。自定义传输桥需要原样传递这两个字段和每笔操作的 `serverRev`。使用旧版服务端时，客户端仍接受连续的增量。旧版响应存在跳号时无法判断是否丢失操作，建议先升级服务端。

### 静默丢包与同步超时

房间通过 `Pong` 告知已加入成员当前的 `roomId`、`docId` 和 `rev`。客户端仅在房间和文档匹配、服务端版本更高时请求补齐。心跳本身不会推进 `confirmedRev`、加载工作簿或确认本地编辑。最后一次广播或写入确认丢失时，下一次版本心跳即可触发补齐。旧服务端只回显心跳版本，需升级后才能使用这一能力。

入房和补齐请求默认等待 5 秒，之后最多重试两次，分别等待 10 秒、20 秒。`syncTimeoutMs` 和 `syncRetryLimit` 可调整初始等待时间及重试次数，次数设为 0 时首次超时即报错。可选的 `syncId` 由服务端原样返回，同一请求的重试共用一个编号。会话会忽略已结束请求的带编号响应。旧协议缺少编号时仍按版本和基线校验。

使用 `Zan.Office.Collab.Net` 时，宿主照常调用 `PollIncoming()`。自定义传输需在会话线程排空消息后调用 `session.PollSync(Environment.TickCount64)`，按返回的绝对毫秒时刻安排下次轮询，0 表示没有待处理的超时。另需定期发送带房间、文档和客户端标识的 `Ping` 并交付 `Pong`。包装 `CollabSink` 时也要转发 `PollSync`。

校验失败或重试耗尽时，客户端保留当前文档和待发队列，设置 `needsRejoin` 和 `lastError`。宿主可在连接恢复后调用 `Join()`。

[驱动性能测试](../../tests/perf/gui/datatable_office_calc.zan) 分开计量 10,000 个独立公式的初次计算，以及 1,000 次逐格写入和结果校验。双端传输验证见 [WebSocket 回环测试](../../tests/perf/gui/datatable_collab.zan)。
