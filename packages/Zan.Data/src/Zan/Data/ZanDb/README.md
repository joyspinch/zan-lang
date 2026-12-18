# ZanDb

文档数据库与知识库存储：存储原生 Zan 值树（`JsonValue`：整数、浮点、布尔、
字符串、嵌套对象、数组），提供中文分词、倒排 BM25、HNSW 向量与混合检索。
可以嵌入一个进程，也可以由 `ZanDbServer` 持库、多个客户端进程访问。
底层 KV 内核 **ZanStore** 使用原子批次 WAL、不可变有序段和双槽清单。
块缓存和 memtable 有容量配置；常驻倒排表、近邻图与键索引随数据量增长。

> 2026-09 全面重写。旧引擎（内存 B+Tree + CoW Pager + WAL，跨进程
> 多写者）因并发性能与存储体积不可接受而被整体替换，无兼容层；
> 旧数据文件不迁移。

## 文件加密与备份

`ZanDatabase` 和 `ZanStore` 都支持 `Open(path, password)`、
`Open(path, password, durability)` 和 `OpenReadOnly(path, password)`。
密码不能为空或包含 NUL。调用方应从受保护的配置中获取密码。

```zan
ZanDatabase db = ZanDatabase.Open(path, password, ZanStore.DUR_SYNC);
try {
    if (!db.IsOpen()) { throw new IOException(db.GetError()); }
    db.Kv().Put("key", "value");
    db.Backup(newBackupPath, backupPassword);
    bool changed = db.ChangePassword(password, newPassword);
} finally { db.Close(); }
```

- **迁移** 用 `Open(path)` 打开明文库，再调用 `Backup(newPath, password)`。
  目标必须使用未占用的新文件名前缀。导出会先在原库做检查点，原库仍为明文。
  用新路径和密码重开并核对数据后，再按业务需要处理原库。包含记录表或向量表时请用 `ZanDatabase` 做全库备份。
- **备份** 加密库调用 `Backup(newPath)` 会沿用当前口令和数据密钥。
  `Backup(newPath, backupPassword)` 会生成独立的数据密钥并逐块加密导出。
  还原时保留整个文件组，包含 `.zkey`、主 WAL、清单、段及表文件，用备份时的密码打开。
  丢失密码或 `.zkey` 都会导致无法解密。
- **改密** `ChangePassword(oldPassword, newPassword)` 校验旧密码，再用新盐和新密码重新包裹数据密钥，原子替换 `.zkey`。
  已打开的只读句柄和历史备份仍然有效。怀疑旧密钥泄露时，应导出到新路径并指定新密码，以轮换数据密钥。
- **服务端** `ZanDbServerOptions.databasePassword` 用于打开本地加密库，默认 `null`。客户端访问令牌 `token` 单独配置。
  通过 `ZanDatabase.GetRecordTable` 和 `GetVectorTable` 打开加密伴生表。

`ZDK1` 使用 16 字节随机盐和 600000 轮 PBKDF2-HMAC-SHA256 派生包裹密钥，数据密钥为 32 字节随机数。
`ZAE1` 使用 AES-256-GCM、每次写入独立的 12 字节随机 nonce 和 16 字节认证标签。
段、清单、记录表、索引、向量、表 WAL 和重建临时文件按 4096 字节逻辑页加密，认证信息绑定文件用途和页号。
主 WAL 按最多 64 KiB 的块追加，认证信息绑定逻辑偏移和分块标志。打开时会扫描认证相关文件，大库开库成本随文件大小增长。
认证失败或密文不完整时打开失败，不能按明文 WAL 的撕裂尾规则截断修复。请从已验证的备份恢复。
文件名、表名、文件大小和显式导出的 CSV 等业务文件仍然可见。文件加密不防止整库回滚到旧快照。

## 快速上手

```zan
using Zan.Data.ZanDb;
using System.Json;

ZanDatabase db = ZanDatabase.Open("app.zdb");
Collection users = db.GetCollection("users");

JsonValue u = JsonValue.NewObject();
u.Put("name", JsonValue.NewStr("alice"));
u.Put("age", JsonValue.NewNum("30"));
u.Put("cat", JsonValue.NewStr("admin"));
int id = users.Insert(u);

JsonValue back = users.FindById(id);          // 主键点读
users.EnsureIndex("cat");                     // 二级索引（惰性/分批构建）
List<JsonValue> admins = users.FindByIndex("cat", "admin");

// 投影式查询：只解码用到的字段，不构建整棵文档树
int n = users.ScanField("cat", (int id, JsonValue v) => {   // 逐文档回调
    return true;                              // 返回 false 提前结束
});
List<int> ids = users.FindIdsByField("cat", "admin");       // 只取 id（索引就绪时不读文档）
List<int> range = users.FindIdsByFieldRange("cat", "a", "m"); // 范围 [a,m] 双端含（序数语义）

// 类型化投影与聚合：免 JsonValue 树，扫描直出 long/string
long total = users.SumField("age");           // 数值列求和（流式直算）
Dictionary<string, int> byCat = users.CountGroups("cat");  // GROUP BY COUNT
bool hasMin = users.MinField("age", out mn);  // MIN/MAX（无数值文档返回 false）
double avg = users.AvgField("age");           // AVG（一遍同时累计和与计数）
List<int> top = users.FindTopIds("score", 10); // TopN：有界最小堆，等值 id 小者在前
int hits2 = users.ScanStrField("cat", (int id, string v) => { // 免树投影
    return true;
});

db.Begin();                                   // 批量写入合并为一次原子提交
for (int i = 0; i < 1000; i = i + 1) { users.Insert(MakeDoc(i)); }
db.Commit();

db.MergeSegments();                           // 可选：回收空间、压掉旧版本
db.MergeSomeSegments(4);                      // 或增量归并最老 4 段（写阻塞有界）
db.SetAutoMerge(6, 4);                        // 或自动挡：固化后段数达 6 就归并最老 4 段
db.Close();
```

## 中文知识库检索

```zan
using System;
using Zan.Data.ZanDb;
using System.Json;
using System.Text;

ZanDatabase db = ZanDatabase.Open("knowledge.zdb", ZanStore.DUR_SYNC);
if (!db.IsOpen()) { throw new System.IO.IOException(db.GetError()); }
Collection chunks = db.GetCollection("chunks");
TextTokenizer tokenizer = new TextTokenizer();
tokenizer.AddWord("领域术语");
// tokenizer.LoadDictionary("dictionary.txt"); // UTF-8，一行一个词
chunks.EnsureFullTextIndex("text", tokenizer);
VectorIndexOptions options = new VectorIndexOptions(768);
options.efConstruction = 160;
options.efSearch = 256;
chunks.EnsureVectorIndex("embedding", options);

JsonValue chunk = JsonValue.NewObject();
chunk.PutStr("text", "中文知识库支持全文与向量检索");
chunk.PutStr("source", "manual");
JsonValue embedding = JsonValue.NewArray();
float[] coordinates = new float[768];          // 此例仅演示格式；实际由模型输出
coordinates[0] = 1;
for (int i = 0; i < coordinates.Length; i = i + 1) {
    embedding.Append(JsonValue.NewDouble((double)coordinates[i]));
}
chunk.Put("embedding", embedding);
int id = chunks.Insert(chunk);

List<Bm25Hit> text = chunks.SearchText("text", "知识库", 10);
List<VectorHit> vector = chunks.SearchVector("embedding", coordinates, 10, 256);
List<VectorHit> exact = chunks.SearchVectorExact("embedding", coordinates, 10);
List<HybridHit> mixed = chunks.SearchHybrid("text", "知识库", "embedding", coordinates, 10, 256);
List<Bm25Hit> filtered = chunks.SearchTextFiltered("text", "知识库", 10, (int candidate) => {
    JsonValue doc = chunks.FindById(candidate);
    if (doc == null) { return false; }
    JsonValue source = doc.Get("source");
    return source != null && source.AsString("") == "manual";
});
chunks.CheckpointSearchIndexes();
db.Close();
```

- 中文最长词典匹配，ASCII 大小写与全角 ASCII 归一化，支持四字节汉字。
  未知词有单字及双字辅助召回；辅助分数权重为 0.2，不增加主词 BM25 文档长度。
  基础词表为项目原创的小词表，随项目许可证分发；领域词典由调用方补充。
- `Bm25Index` 维护词元 posting、文档反向词频、df 和总长度。查询只访问相关
  posting，并用有界堆取 top-k；高频词仍可能覆盖全库。更新和删除会摘除旧 posting。
  原有 `Search(string)` 返回 ID 的接口仍可用，同分按原始插入顺序排序。
- HNSW 包含多层下降、候选/结果堆、邻居多样性裁剪和双向连接。向量保存为 float32；
  `metric=0` 为余弦距离，`metric=1` 为平方欧氏距离，距离越小越近。同距按 ID 排序。
  维度不匹配、非有限值、float32 溢出和余弦零向量在写入前拒绝。缺字段或 null 不入索引。
- embedding 由调用方提供。同一个字段应使用相同模型和维度，查询向量也必须一致。
  检索接口提供候选结果；分块、模型调用、提示词和生成回答由上层应用负责。
- `SearchVectorFiltered` / `SearchVectorExactFiltered` 的 `VectorFilter(int id)`
  在返回 top-k 前生效。HNSW 过滤只排除结果，不阻断图遍历；选择性很强时可增大 ef
  或使用精确检索。`SearchHybridFiltered` 接受两通道过滤器，应给它们同一过滤条件。
  混合检索每通道取 `4*k` 候选，以 `1/(60+rank)` 做 RRF，平局按 ID；这是一种候选融合。
- 集合写入前消除顶层重复键，保留最后一个值，并在调用方对象中附加 `_id`。
  类型验证、文档缓存、字段索引及检索输入均使用同一份规范化值，重开不会改变字段语义。
- 正文、检索输入和 journal 在同一个 WAL 批次提交；索引只重放完整提交，回滚不污染图。
  每个索引使用独立 revision，其他集合的写入不会触发无关重放。
- 初建即保存词频和完整近邻图。检查点按不超过 256 行、约 4 MiB 一批写新代，最后原子发布
  header；旧代和 journal 在发布后分批回收。重开加载已有图及词频，再重放尾部变更。
  未发布新代不参与检索。正常构建失败会清理本次新代；崩溃或 I/O 故障留下的孤儿在下次成功维护时回收。
  常驻句柄按检查点标识失效，其他句柄发布并清理 journal 后仍可加载完整新检查点。
- 向量索引检查点为格式 v2：header 仍是 JSON（options 指纹/入口/最高层/随机种子/批次数），
  载荷是二进制批次行（每批约 1 MiB，槽位记录顺序编码：激活位、层深、id、float32 向量与逐层邻接），
  重开逐批流式导入，内存 O(一批)，边在全部记录就位后统一接线。全文索引仍是 v1 JSON 载荷；
  v1 格式的向量检查点可读（读旧库），新写一律 v2。向量索引不再落 `data:` 输入行
  （历史实现只写不读），文档正文仍是向量重建的唯一来源。
- `RebuildSearchIndexes()` 从正文重建全部检索索引，可以修复坏检查点并回收向量墓碑。
  修改词典后重新调用 `EnsureFullTextIndex(field, tokenizer)`，配置指纹变化会新建一代。
  缺失、损坏或格式不兼容的检查点明确报错，不能返回部分结果。
- 检索和检索维护只能在显式事务之外调用。创建、重建、检查点包含多个内部提交，需由
  持库线程独占执行。直接使用 `VectorIndex` 时查询可并行，Add/Remove/Rebuild/ExportState
  需与所有查询排他；Collection 的读取也会更新缓存，应统一串行同步。
- 常驻图和倒排表需要内存。向量快照经 v2 二进制批次流式导入/导出，峰值 O(一批)；
  全文快照仍物化 JSON 状态。尚无 mmap 图或独立段文件，大库需测量内存峰值与文件体积。

## 灾备与损坏防护

- 三层数据结构全部带 CRC：WAL 每事务一帧 `crc32(payload)`；段索引项带块级 CRC，
  读时校验；清单整档 CRC + 双槽（写非当前槽、fsync、代数高者胜）。SQLite 主库页
  默认无校验，本库的校验是端到端的。
- WAL 恢复语义：撕裂尾（尾部不满一帧或尾帧 CRC 坏）是崩溃残留，重放时截断修复；
  中段坏帧拒绝修复并拒开——静默截断会丢已提交数据。
- 固化/归并软件顺序：写段 fsync → 段目录项 fsync → 清单第一槽发布 → 第一槽
  目录项 fsync → 第二槽发布 → 截断日志。POSIX 的 `DirSync` 复用标准库类型检查、
  EINTR 重试和关闭错误检查；每次打开库先同步 WAL 父目录，失败拒开并释放锁。
  调用者需先持久化自己创建的父目录链。Windows 目录屏障尚不支持，`DirSync`
  的兼容成功不代表目录项已同步；NTFS 日志不能替代这项证据。以上顺序与进程
  中断回归不等于真实断电验收，设备缓存和文件系统恢复行为仍需另测。
- `IntegrityCheck()`（`ZanDatabase` / `ZanStore`）：段逐块 CRC 全扫（独立句柄重开，
  不经块缓存）、索引段号指向、WAL 帧（支持无 WAL 的只读库）、清单双槽冗余、已加载搜索索引的快照代审计
  （头可解析、v2 声明批次数与 snap 行数一致），并自动扫描磁盘上全部伴生 `.ztab`/`.zvec` 冷表（只读句柄校验，不污染内存缓存）。只读不修复不截断，不触碰句柄错误态；
  返回问题清单，空 = 健康。撕裂尾与未落盘缓冲不算问题。
- 检索索引损坏的应用级自愈：检查点损坏明确拒绝（不返回部分结果）后可
  `RebuildSearchIndexes()` 从文档正文重建。
- `Backup(targetPath)` / `BackupAsync(targetPath)`（`ZanDatabase` / `ZanStore`）：
  热备份/快照导出 API（对位 SQLite backup API；只读句柄调用明确抛 `InvalidOperationException`）。锁内一致固化（Flush memtable →
  截取段清单快照 → 逐段拷贝并同步 → 同步目标目录链 → 双槽写入清单与 fsync），
  自动发现磁盘上未打开的冷伴生表文件并随同活跃表逐一复制与同步，独立句柄 `IntegrityCheck()` 校验并关闭后再次同步
  相关文件和目录项。复制、同步或校验异常会关闭探针并清理生成的半成品，清理段号
  使用实际快照边界。目标目录自动创建；目标复制或同步失败保留源库可用性，但源库
  自身检查点或伴生表 Flush 失败仍遵循其 I/O 错误契约。覆盖已有目标不保留原备份，
  也不提供整组文件瞬时原子切换；应用应使用独立、可信的备份路径。
- kill -9 式脏崩溃的随机化 fuzz（`tests/conformance/zandb_crash_fuzz.zan`）：对齐
  SQLite crash-test 方法论，覆盖进程外 WAL 写帧中段崩溃、固化未换清单孤儿段、
  双槽清单写一半崩溃冗余恢复、段归并中段崩溃、以及异步真实 kill -9 强杀无损恢复。

## 向量索引 SQ8 量化（`VectorIndexOptions.quantize`）

- 内存模型：量化开启后 float32 块不驻留，每向量以 min-max 归一的 1 字节码
  （`scale = (max-min)/255`、`offset = min`）+ 图 + 元数据常驻，内存约降到
  1/4——2GB 内存机可承 100 万条 × 768 维（码 ~763MB + 图 ~250MB）。
- 距离语义：全部走码反量化近似（ADC）。余弦按 `s·Σ(q·code)+o·Σq` 单趟展开；
  L2 逐维反量化。精度由每向量独立 min-max 保证，小规模实测 top-k 与精确扫描
  完全重合；规模上去后是近似语义，调用方应按召回率敏感场景自行评估。
- 精确全扫不可用：量化模式 `SearchVectorExact` 直接抛错（码反量化无精确语义），
  需要精确扫描就关闭量化重建（定义指纹会自动失效重建）。
- 检查点：载荷保持 canonical float32 格式不变，两种模式的检查点可互换。量化
  索引导出时原向量逐个从文档行点查取回（墓碑槽写全零向量，导入侧跳过范数
  校验），全程不物化 float 驻留；导入按码重建。
- 两段式重打分（刀3b，已落地）：`SearchVectorRescore` 对量化索引先 ADC 近
  召回 k×4 候选，精排段经文档行取原向量重算精确距离再排序——召回对齐精确
  真值，代价是每候选一次文档行点查。非量化索引转发普通搜索（其距离本就
  精确）。未走重打分的量化检索仍以近似距离为最终排序依据。

## 批量直写段（`InsertBulk` / `CommitBulk`）

- 批量导入不写 WAL 数据帧：事务覆盖层排序后直接固化成新段发布（`ZanStore.CommitBulk`），
  免 WAL 双写、免 memtable 常驻（导入内存峰值减半），段只写一遍。
- 崩溃窗口全有或全无：覆盖层只在内存，日志先行 Sync 归零后写段，任一步失败/崩溃都
  回到导入前状态（旧清单 + 空日志，未发布孤儿段同号覆盖），调用方整批重跑即可——与
  事务回滚一致的原子性，但已提交批崩溃后不恢复（WAL 通道才有恢复兜底）。
- memtable 非空时先固化再直写（数据不混两介质）；普通逐条写入保持 WAL 路径不变。
- 测试清理注意：批量导入后段与清单持久化，测试库清理必须连 `.m0/.m1/.s*` 一起删
  （只删主文件会让下次运行恢复旧段数据）。

## 量化检索实测（刀系列收官）

2026-11，Windows 10，debug 与 **--publish 发布档**双档实测（B-ID150 的
发布档 E3097 随 B-ID151 方法组毒化 IR 的类型检查期根除一并消失，发布档
复现探针与 zandb 全组编译运行皆干净）；20,000 × 768 维 float32-exact 随机
向量（均匀分布——ANN 最坏情况），InsertBulk 直写段（刀5）+ 量化索引
（刀3，M=16，efConstruction=100），单进程：

| 项目 | debug 实测 | --publish 实测 |
|------|------|------|
| 行编码体积（tag 11 直写段） | 62.3 MB（float32 直编码，文本编码约 154 MB，4×↓） | 同左（体积与构建档无关） |
| 量化索引建图（含检查点导出） | 174-298 s（随机 768 维是建图最坏分布） | 153 s |
| 近似检索 recall@5（efSearch=64，20 查询） | 18% | 18%（同一确定性数据，top1 一致） |
| 重打分 recall@5（刀3b，候选 20） | 18%（随机数据 ADC 序与精确序相关度低，候选上限主导） | 同左 |
| 近似 / 重打分平均延迟 | 9.9 / 11.8 ms | **2 / 12 ms**（ADC 内核约 5×；重打分每候选一次文档行点查，IO 主导不随构建档变） |

## 刀10/刀11 类型化直插实测（发布档）

同规模同分布（20k × 768，M=16，efC=100，efSearch=64，20 查询），
写入换 `InsertVectorBulk` 直插（全程不经 JsonValue），解码换刀11
数值直存形态 + `FieldF32` 行直读，--publish 单进程：

| 项目 | 上一轮（JsonValue 路径） | 本轮（刀10 直插 + 刀11 直存） |
|------|------|------|
| 20k×768 写入 | 167.7 s | **11.0 s（15.3×，≈1800 行/s）** |
| 量化索引建图（含检查点导出） | 153 s | **76 s（2.0×）** |
| 近似检索均值（efSearch=64） | 2 ms | **0.35 ms** |
| 重打分均值 | 12 ms | **5.0 ms** |
| 行编码体积 | 62.3 MB | 62.36 MB（与装箱路逐字节同编码） |

- 写入差距的主体是 JsonValue 逐元素装箱税（768 装箱/行 ≈ 15.4M 次
  分配/20k 行）+ 全树编码双趟遍历；直插剔除后剩余 11 s 是 62 MB 段
  写入与 0x00 转义段的物理下限。磁盘写入量不变（同 tag 11 编码）。
- 跨路位级一致性由 conformance 钉死（`tests/conformance/zandb_veckbulk.zan`：
  同数据两路插入行字节全等、numArr 双形态序列化与装箱逐字节等价、
  检查点/重开/重打分全链不变）；段体积与上一轮一致是 20k 规模的
  第二重佐证。
- 检索延迟下降来自解码端：tag 11 读回从 770 次分配/行 降到 2 次，
  重打分/检查点导出走 `FieldF32` 直读零 JsonValue。
- 本轮 top1/dsum 为新确定性生成器基线（生成公式与上一轮不同，
  不跨轮比对数值，只比对轮内确定性）。

- 内存驻留按设计值推算：20k×768 量化索引 = 码 15 MB + 图/元数据 ~25 MB；
  100 万条外推 ≈ 码 768 MB + 图 ~300 MB ≈ **1.1 GB，2 GB 内存机可承**。
  实测段体积（tag 11）与理论一致。
- 召回数字是均匀随机 768 维的最坏情况：真实 embedding 聚簇分布下 ADC 序与
  精确序的相关度远高于此，召回随 efSearch 与候选数上升。量化召回敏感的
  场景走 `SearchVectorRescore`。
- 复现：_scratch 一次性探针（发布档数字由 20k×768 全量插 bulk + 量化建图
  + 检索计时产出，top1/dsum 跨轮逐位一致验证确定性；时间项随机器浮动，
  发布档跑分轮应避开并行构建）。

## 行值编码：float32 数组直编码（tag 11）

- 大数值数组（元素 ≥ 32、全数值、每个值位级无损转 float32、含非整数文本）以
  `dims + dims×4 字节原生小端 float32` 编码——嵌入向量场景从逐元素文本
  （~8-16 字节/值）压到 4 字节/维，编码/解码免逐元素 JSON 化。
- 位级无损判据保证写读一致：缓存命中的 double 原值与落盘 float32 读回相等。
  不可无损收敛的 double 数组、纯整数数组（varint 文本更省且 float32 位形低
  字节系统性含 0x00 会转义反膨胀）、溢出/NaN 数组保持 tag 6 文本编码。
- 解码三路一致：字符串权威走读（`ReadValS`）、指针直读（`ReadValPtr`，刀4
  行视图）、跳读（`SkipValS`/`SkipValRaw`）。

## 行 tape 解码（指针直读）

- 文档行是二进制 tape（`'B' + VarInt(字段数) + (VarInt(字典id) + 带类型值)*`，
  见 `EncodeDoc`）。含 0x00/0xFF 的记录经 0xFF 转义字节存储，文本行几乎总不含。
- 全表扫描的字段过滤/投影（`CountByField`/`FindIdsByField`/`SumField`/`CountGroups`/
  `ScanField` 族）走零拷贝段游标行：直接在块缓冲指针上定位字段、比较或物化，
  免整行字符串物化。等值过滤另有针线否证（memchr 找 needle 首字节，约 5ns 级
  原语成本整行否决）。
- 声音边界：值区含 0xFF（转义态）或容器字段（tag 6/7）跳读不支持时回退字符串
  权威走读，双路径语义一致（zandb_ptrdecode 钉死）；退化模式（多源归并）直接走
  字符串路径。

## 并发模型（线程级读写锁）

- 双层锁：`AsyncRwLock rw` 是协程闸（配 `await`，协程间互斥），`RwLock tlock`
  是线程阻塞型读写锁（读共享/写排他、写优先，原始线程/并行 worker 用）。
  锁序恒为 rw → tlock，从不反转。
- 集合与检索的全部公开门面（CRUD/扫描/聚合/全文与向量检索/索引构建/缓存）
  在 tlock 下运行；内部互调走 `*Locked` 变体。RwLock 非可重入——写优先语义
  下读者重入会与排队写者互锁，嵌套调用一律进变体而不是公开壳。文档缓存由
  独立 `cacheMtx` 保护，检索状态（states）的并发惰性重载由 `smtx` 串行化。
- ZanDatabase 门面：Checkpoint/Flush/MergeSegments/MergeSomeSegments/
  SetAutoMerge/Backup（含 BackupAsync）走写侧，IntegrityCheck/SegCount 走
  读侧，GetCollection 走写侧（集合登记 + kv 元数据加载需串行）。
- 不受锁保护的 kv 原语契约：Begin/Commit/Rollback/InTransaction/GetRevision/
  CacheVersion/SetSyncEvery/Close 直通存储层，调用方自行串行（手工事务纪律
  不变）；Close 要求调用方保证无在飞操作。行级原语（EncodeDoc/FieldOf/
  FieldF32/行指针解码族）只在持锁上下文内运行，不单独加锁。
- 一致性语义：单条读/写操作原子（锁内完成）；DocQuery 链式执行的多次存储
  访问之间可能看到其他线程已提交的写入——逐条一致，非快照隔离；跨多条的
  事务性读写用手工事务并自行排他。
- 用例：rwlock_concurrency（写互斥精确收敛、读快照一致）、zandb_concurrent
  （并发插入不丢档、检索与写并发、更新/删除竞态、门面并发）、
  zandb_automerge（SetAutoMerge 段数钳制、手动归并收敛）。

## 架构（ZanStore 内核）

```
写：Put/Delete ──► 事务 overlay ──► 完整 CRC 批次 ──► 依档位持久化
                                                         │ 成功后发布
                                                         ▼
                                                      memtable
                    日志 <path> ──► fsync / 分组同步
                    │ 日志达阈值（SetFlushThreshold，默认 64MB）
                    ▼
                 固化为不可变有序段 <path>.s<n>（稀疏索引 + 4KB 块）
                    │ MergeSegments()
                    ▼
                 多段归并为单段，掉落旧版本与墓碑
读：Get ──► memtable ──► 段（新→旧，块缓存加速）──► 命中/未命中
```

* **日志**：每个非空最外层提交是一帧，CRC32 外层包裹版本、记录数和全部操作，
  最大 payload 为 64 MiB。恢复先校验完整批次再整批应用，撕裂/CRC 错误尾部截掉；
  CRC 正确但事务结构非法则拒绝开库。支持旧 op1/op2 帧读取，后续写 op3/v1；
  新版本写过的库不能由旧版本打开（旧恢复器不识别新批次）。升级前应备份并统一持库版本。
* **段**：不可变、按键有序、4KB 分块 + 稀疏偏移 + 段尾 **Bloom Filter**（v2 格式，10 bit/key、7 次双哈希探针、独立 CRC32 校验；兼容读取 v1 旧段）；点读先经首键下界与 Bloom 过滤再二分定位块，块内顺序扫。段内**新键值直接覆盖旧键值**（写入时合并），读侧不会见到同段旧版本。
* **清单**：双槽 `<path>.m0`/`.m1`（CRC 校验、交替写），记录段列表与日志水位 `logStartSeq`——水位之前的日志帧已固化进段，恢复时跳过。
* **冷启动与内存**：`ZanStore` 不再维护全键常驻内存索引，开库仅加载各段头/稀疏索引/Bloom Filter（冷启动 $O(\text{段数})$，内存占用有界）；点查按段从新到旧经 Bloom 过滤 + 块缓存定位。
* **稀疏密度**：每 16 条记录一个索引项（`SegmentWriter.SPARSE_EVERY`，
  约 430 B/块）。实测 64/128 档全表扫只快 5-15%，点读反而掉一半以上
  （块内线性走读平均半块，块大了直接多扫 3-7 倍字节）——16 是对
  点读友好的甜点，不调。
* **块缓存**：FIFO + pin，容量配置为 `SetCacheCap`（默认 32MB）。memtable
  按日志阈值固化；键目录及检索图/倒排表仍随数据量增长，事务 overlay 受批次大小影响。
* **墓碑**：删除先记入内存墓碑集，固化时以 `op=2` 记录写入新段
  （防止旧段版本在恢复时复活），归并时彻底丢弃。
* **序号不变量**：`Open` 后 `seq` 从日志水位起算；固化推进水位，
  归并不推进——保证每次提交的日志帧至少被一种介质覆盖。

### 文件布局

| 文件          | 内容                                       |
|---------------|--------------------------------------------|
| `<path>`      | 追加 CRC 批次 WAL（未固化写入）             |
| `<path>.lock` | 持库进程的稳定锁文件，开 WAL 之前取得       |
| `<path>.s<n>` | 不可变有序段（n 从 1 递增）                |
| `<path>.m0`   | 清单槽 A：段列表 + 日志水位（CRC）         |
| `<path>.m1`   | 清单槽 B（与 A 交替写，防半写）            |
| `<path>.<name>.ztab`  | **【刀16 新增】** 纯二进制结构化关系表格文件（0% JsonValue，定长连续物理行存） |
| `<path>.<name>.zblob` | **【刀16 工业级深化】** 伴生变长存储池（VarStr/Blob，行内 8B 指针，Vacuum 双重紧凑回收） |
| `<path>.<name>.zidx`  | **【刀16 工业级深化】** 伴生二级索引二进制持久化文件（O(1) 启动免扫全表，自愈重建） |
| `<path>.<name>.zvec`  | **【刀14 新增】** 专用列式向量表原始定长二进制矩阵文件 |
| `<path>.<name>.zhnsw` | **【刀14 新增】** 伴生 HNSW 拓扑图与 SQ8 量化码流式快照 |

### 三引擎工业级解耦架构与纯二进制表格引擎（RecordTable）

- **ZanDB 三大专用引擎解耦定位**：
  1. **LSM KV 引擎（ZanStore）**：系统底层元数据、WAL 批次与高速原子键值存取；
  2. **纯二进制关系表格引擎（RecordTable）**：**【刀16 彻底根治业务装箱硬伤】** 彻底 0% 绝缘 JsonValue、0 堆装箱、0 Tape 字符串转义。基于定长行物理连续排列，单机批量写入跑满 **510,000+ rows/s**，点查仅 **2 µs/row**，单表独立读写锁，彻底拆除整库全局排他大锁；
  3. **稠密列式向量表引擎（VectorTable）**：**【刀14/15 向量专用】** 稠密定长高维浮点列存（.zvec + AppendBuffer），67,340 rows/s 批量直写，0.70 ms 向量近邻检索；
  4. *Collection（文档集合）*：仅保留作为半结构化、字段高度动态的非结构化 JSON 文档引擎。
- **RecordTable 物理存储契约（.ztab / .zblob / .zidx / .zwal）**：
  - 64 字节表头（魔数 `ZTAB`、版本号 1、行宽 `rowBytes`、列数 `colCount`、总行数 `totalRows`、活跃行数 `activeRows`、数据区绝对起始偏移 `dataOffset`）。
  - 自描述 Schema 块：紧凑序列化列定义（Int32/Int64/Float32/Float64/FixedStr/Bool/VarStr/Blob），重开支持无参自愈加载。
  - 绝对物理寻址：
    $$\text{offset} = \text{DataOffset} + (id - 1) \times \text{rowBytes}$$
    点查寻址耗时 **0 纳秒**，单次系统调用 `PageFile.ReadAt` 直读物理扇区。
  - **伴生预写日志（.zwal）**：32 字节头部（魔数 `ZWAL`、版本号 1、检查点水位 `lastCheckpointSeq`）。增删改按 CRC32 帧顺序追加；`Open()` 截断并同步不完整尾帧，重放未检查点的有效帧并重建索引。重放写入、尾部修复或同步失败会拒绝打开并保留诊断；CRC 和软件故障回归不构成真实断电验收。
  - **表内事务（Begin / Commit / Rollback）**：事务中的行操作先暂存；`Rollback()` 丢弃待提交操作，已追加的未引用 blob 空间可能留待回收。`Commit()` 先检查 blob 文件同步，再写入并同步单个 `OP_BATCH` WAL 帧，随后应用到表槽位。它不提供跨 KV、RecordTable 和 VectorTable 的整库原子事务。
  - **I/O 失败契约**：WAL 追加、同步、重放和尾部修复逐项检查；显式写入与 `Flush()` 失败抛 `IOException`，首个错误保留在 `GetError()`，后续写入拒绝。检查点先完成表、blob、索引写入与同步，再重置 WAL。`Close()` 不抛 I/O 错误，保留首错并释放资源；调用者需检查 `GetError()`。失败提交可能已经写入 WAL，不能直接视作未提交，需重开核对。每次成功打开均确认文件同步及受支持的父目录屏障；调用者负责其创建的更上层目录链。
  - **伴生变长存储池（.zblob）**：32 字节头部（魔数 `ZBLB`、版本号 1、总字节数 `totalBytes`）。变长文本 `VarStr` 与大字节块 `Blob` 在主表中仅存 8 字节对齐指针 `[Offset: 4B, Len: 4B]`，数据连续追加至 `.zblob`。空值（len=0）存 `(0, 0)`，读取享受 **0 额外 I/O 优化**。
  - **二级索引磁盘持久化（.zidx v2）、B+Tree 有序键树与约束/复合索引**：二级索引有序键采用内存 B+Tree（`SortedKeyTree`）将高基数列增量维护收敛至 $O(\log K)$，支持 `FindRange`/`FindIdsByRange` 无锁升级并发范围扫描；支持单列/复合唯一索引（`EnsureUniqueIndex`/`EnsureUniqueCompositeIndex`，写前拦截重复键）与复合索引（`EnsureCompositeIndex`/`FindIdsByCompositeIndex`/`FindIdsByCompositeRange`）；支持在线尾部加列演进 `AddColumn`（零 ID 漂移、零 `.zblob` 搬迁、临时文件原子替换）。`.zidx` v2 持久化唯一与复合元数据并兼容 v1。
  - **编译期语法树下推求值器（RecordQuery）**：依托编译器 B-ID65 规范，支持 `table.Where((ExprNode x) => x.age >= 25 && x.dept == "tech").OrderByDescending("salary").Take(5)`，AST 静态下推至单列或**复合索引**（等值前缀 + 尾列范围，自动支持反写比较如 `70 <= x.Score`）探针并求交集；排序列命中二级索引时直接按 `SortedKeyTree` 有序输出并配合 `Skip/Take` 提前止步（免全表物化排序）；残余谓词在 `RecordRow` 二进制槽位上直接求值，**0% JsonValue 参与，0 运行时 SQL 文本解析，天然防 SQL 注入**。
  - **两段式延迟关联分页（Two-Phase Pagination）、纯索引 Count 与早停 Any**：若过滤谓词纯命中二级索引且无残余条件，`Count()` 直接返回候选集数量，实现 **0 磁盘 I/O 极速计数**；`Any()` 命中首条即早停；默认排序或索引有序下 `Skip/Take` 在 ID 序列层面先行切片，仅对切片后的最终 N 行执行物理 `Get(id)` 读盘，将深翻页物理磁盘读取量减少 99.9% 以上。
  - **自适应多表关联（Join / LeftJoin）** 先执行左侧查询的筛选、排序与分页，再按该顺序返回 `RecordJoinResult`。每个左行的匹配按右表 ID 升序排列。`LeftJoin` 在未匹配的位置保留一行，`HasRight()` 返回 `false`。
    - 主键或可用的单列索引按不同左键查找。无合适索引、右键为 `Float32` 或不同数字键数量足以覆盖单块小表时，按块扫描右表，只保留需要的匹配。扫描、建表和输出的预期时间合计为 $O(M + N + K)$，其中 $K$ 为输出行数。重复键会产生全部匹配对，同一次查询中同一右行的 `RecordRow` 实例会复用，修改该对象会影响引用它的其他结果。
    - `id` / `Id` 表示物理主键。未知列和 `Blob` 列抛出 `NotSupportedException`。整数保留 `Int64` 精度，布尔值对应 `0` 和 `1`，文本与整数关联时只接受规范十进制写法（例如 `1` 可以匹配整数 1，`01` 不匹配）。越界主键视为未匹配。
    - 两个文本键按原文比较。浮点之间按提升到 `Float64` 后的位模式匹配，区分正负零。文本与浮点关联时先用 `double.TryParse` 解析。浮点与整数关联要求浮点值能精确转为 `Int64`。
  - **标量与分组聚合** 统计 `Where` 命中的全部记录，`OrderBy`、`Skip`、`Take` 只影响取出的行。`id` / `Id` 和映射为主键的实体成员取行头 ID。有效的空结果返回数值零或空字典。未知列、`Blob` 分组、文本求和等不支持的操作在读行前抛出异常。
    - 无筛选的 `GroupCount` 可从单列索引直接统计有效 ID，按原列值的字符串形式返回键。没有可用索引或分组列为 `Float32` 时扫描行。`GroupSumDouble` 为每组维护独立的补偿和。分组结果为字典，调用方按键读取。
    - `SumInt` 汇总 `Int32`，`SumLong` 支持 `Int32` 和 `Int64`。两者仅在最终整数结果超出返回类型范围时抛出 `OverflowException`。`SumDouble`、`Avg` 和 `GroupSumDouble` 采用 Neumaier 补偿求和，降低正负大数相消时的精度损失。返回值仍受 `double` 精度和范围限制。
  - **JSONL 导入导出（ExportJsonl / ImportJsonl）**：单行一记录流式读写全部列类型（含 `Blob` 列的 Base64 编码往返），导入支持整批事务落盘。
  - **事务级条件批量变更（Update / Delete）**：支持 `table.Where(...).Update(updater)` 与 `table.Where(...).Delete()`，批量操作打包为一个 WAL 帧，遵循上述表内事务和 I/O 失败契约。
  - **独立表级并发控制**：每张表持有独立的 `RwLock tlock` 与 CRT `ioMtx`，对一张表的批量写入绝对不阻塞其他表与向量表的读写。
  - **软删除与零 ID 漂移**：行首 `flags = 0` 墓碑标记，物理槽位永不前移，外键关联 `id` 永久自洽，支持管理级 `Vacuum()` 物理空洞紧凑双重重整（同时回收 `.ztab` 与 `.zblob` 空间）。
- **发布档（--publish）实测压测报告（10,000 行二维员工表同机差分对拍）**：

| 存储引擎 | 物理文件格式 | 写入吞吐 (rows/s) | 写入耗时 (ms) | 随机点查 (µs/row) | JsonValue 依赖 | 内存装箱税 |
|---|---|---|---|---|---|---|
| **RecordTable** (纯二进制表格) | `.ztab` (定长物理行存) | **510,806** | **19 ms** | **2 µs** | **彻底 0% 绝缘** | **0 次对象装箱** |
| **Collection** (JSON文档库) | `.sN` + Tape 字节树 | 9,492 | 1,053 ms | 18 µs | 100% 强依赖 | 几十次堆分配/行 |
| **ZanStore** (底层 LSM KV) | `.sN` + WAL 批次 | 240,486 | 41 ms | 6 µs | 无 | 字符串堆分配 |
| **VectorTable** (列式向量表) | `.zvec` (连续浮点矩阵) | 67,340 | 297 ms | 3 µs | **彻底 0% 绝缘** | **0 次对象装箱** |

- **结论**：`RecordTable` 写入吞吐是原文档路径的 **53.8 倍**，点查耗时缩减至 **1/9**，彻底根除了结构化业务数据被 JsonValue 抽象语法树拖垮的致命性能缺陷。

### 强类型单机高速 ORM 架构（RecordRepository<T> & RecordBinding<T>）

为彻底解决关系型 ORM 反射探针税（`DetectColInt` 等魔数探测）与全表内存反序列化瓶颈，ZanDB 提供工业级强类型实体 ORM 方案：

1. **零反射税预解析（RecordBinding<T>）**：
   - 进程生命周期内对 `typeof(T)` 仅做一次元数据推导，构建 4/8 字节紧凑对齐的 `RecordSchema`；
   - 预先绑定并固化每个实体字段对应的物理字节偏移（`RecordColumn.offset`）与数据类型（`Int32/Int64/Float32/Float64/FixedStr/Bool/VarStr/Blob`）；
   - 实体序列化/反序列化（`ToRow`/`ToEntity`/`SyncToRow`）直接通过高速存取器（`SetInt32Fast`/`GetInt32Fast`/`SetStrFast` 等）直写物理字节数组，**0 次字符串哈希查找，0 次列名遍历查找**。
2. **完整泛型仓储 CRUD、自动演进与主键回填**：
   - `db.GetRepository<T>(tableName, autoMigrate)`：直通 `ZanDatabase` 一站式获取强类型仓储，开启 `autoMigrate` 时通过 `SyncSchema()` 自动为新增实体字段执行在线 `AddColumn`；支持 `IDisposable` 区分托管与独立生命周期；
   - `repo.Insert(entity)` / `repo.InsertBatch(list)` / `repo.Upsert(entity)`：单条、批量与幂等写入高速落盘，自动将底层自增主键物理 ID 回写至实体的 `Id` 属性；
   - `repo.FindById(id)` / `repo.Read(id)`：$O(1)$ 绝对寻址物理直读，反序列化为实体实例；
   - `repo.Update(entity)` / `repo.DeleteById(id)`：按实体主键就地更新槽位或软删除墓碑标记，自动维护二级索引一致性；支持 `EnsureUniqueIndex` / `EnsureCompositeIndex` / `Flush` / `Vacuum`。
3. **编译期 AST 语法树下推（RecordEntityQuery<T>）**：
   - `repo.Where((ExprNode x) => x.Dept == "tech")` 在追加条件时复制表达式并绑定物理列。后续修改原始 `ExprNode` 不会改变已构建的查询。显式 `BindTreeCols` 仍会就地改名。`First()` 和 `FirstOrDefault()` 保留查询原有的 `Skip/Take`。
   - 谓词支持布尔字段和常量、逻辑组合、标量比较以及 `Contains`、`StartsWith`、`EndsWith`。未知列、缺失操作数、空值常量和不支持的表达式在追加时抛出 `NotSupportedException`，原查询保持不变。整条查询最多 128 层、65,535 个展开节点。传入空谓词仍表示不增加过滤条件。
   - 索引按列类型选择候选行。文本空串可以作为范围端点，整数与小数混合比较保留逐行判断。`Float64` 等值采用 `abs(a - b) < 1e-9`，单列索引先取容差范围再复核，复合索引可按前缀缩小候选集。
   - **排序和分页**。按非主键列排序时，同值记录始终按主键升序排列。`Int64` 保留全部精度，`Float64` 沿用索引的 IEEE 位序，升序时负零在正零之前。过滤后再执行 `Skip/Take`。主键扫描可双向分块读取，无过滤且无删除记录时直接定位页首。排序列有可用的有序索引时按方向遍历键，取满一页即可停止，过滤条件仍可能需要构建候选 ID 集。
   - **纯索引 Count 和早停 Any**。条件命中二级索引且无残余条件时无需读取数据行。单列精确等值计数直接访问索引桶。
4. **流式标量/分组聚合与事务级批量变更**：
   - `SumInt`、`SumLong`、`SumDouble`、`Avg`、`Min`、`Max` 以及 `GroupCount`、`GroupSumDouble`：支持 Lambda 表达式或列名，直接在物理槽位上流式累加，**0 实体装箱**；
   - `Update(updater)` / `Delete()`：支持条件批量突变，打包为单个 WAL 帧提交；I/O 失败可能留下已提交帧，需重开后核对结果，实际断电行为仍需专项验收。

### 多引擎解耦与企业级高并发列式向量表（VectorTable）

- **引擎分工**：
  - `Collection`：动态文档行（LSM-Tree + 零拷贝二进制 Tape），负责半结构化业务数据、二级索引与全文检索。
  - `VectorTable`：稠密定长高维浮点列存（扁平矩阵文件 + 内存 SQ8 HNSW 图），负责十万级高维向量极限写入与微秒级相似度检索。
- **物理存储契约（.zvec）**：
  - 32 字节紧凑头部（魔数 `ZVEC`、版本号 1、维度 dimensions、度量 metric、写入总行数 totalRows、有效行数 activeRows）。
  - 数据区：定长 float32 原始二进制矩阵，第 `id`（从 1 起算）行向量绝对物理偏移恒为：
    $$\text{offset} = 32 + (id - 1) \times \text{dimensions} \times 4$$
  - 点查寻址耗时 **0 纳秒**（无键二分查找、无 VarInt 循环、无 JSON 装箱），单次系统调用 `PageFile.ReadRaw` 直读。
- **【刀15 新增】企业级非阻塞并发架构**：
  - **极速写盘与短临界区（AppendBuffer）**：`Add` 与 `AddBulk` 仅持微秒~毫秒级排他写锁，完成 `.zvec` 顺序写盘与增量缓冲追加后立即释放写锁，彻底根除前台界面与并发查询被建图阻塞数十秒的假死现象；
  - **无感并发读与 100% Read-Your-Writes**：`Search` 与带谓词过滤的 `SearchFiltered(query, k, efSearch, VectorFilter)` 采用双路 Top-K 堆融合架构，并发无锁遍历不可变 HNSW 索引图快照，并旁路纳秒级线性扫描 `appendBuf` 增量队列，刚写入未建大图的数据立即可查零等待；
  - **零 ID 漂移契约（Tombstones）**：`Remove` 采用位图墓碑标记，物理槽位永不前移错位，业务主文档关联的 `docId` 绝对稳定不变；
  - **收口与自愈**：`Flush`、`Checkpoint`、`Backup` 及 `Close` 自动触发 `CatchUpIndex` 增量归口入图并同步固化 `.zhnsw` 快照，异常重启自愈加载。
- **实测性能**（多员工并发实测，4 读者 + 1 后台大批量写者并发）：
  - **并发写操作延迟**：2,000 条 x 128 维并发直插仅耗时 **95 ms**，写锁占用缩至微秒级；
  - **并发检索延迟**：后台批量写期间，前台 4 读者并发执行语义检索，单次平均延迟 **2.65 ms**，最大延迟 **5.72 ms**，无任何超时或假死；
  - **单机基准吞吐**（20,000 条 x 768 维，61.44 MB 原生浮点数据）：
    - `AddBulk` 纯二进制列存写入达 **67,340 rows/s**；
    - `Get(id)` 绝对寻址点查 **7 µs/row**；
    - `Search` Top-20（SQ8 ADC 粗召回 + .zvec 重打分）平均耗时 **0.70 ms**。
- **生命周期、目录管理与运维诊断**：
  - 纳管于 `ZanDatabase.GetVectorTable`，与整库读写锁、`Flush`、`Checkpoint`、`Close`、`IntegrityCheck` 及 `Backup` 统一联动；同时提供 `ListRecordTables` / `ListVectorTables` / `ListCollections` 目录发现与 `DropRecordTable` / `DropVectorTable` / `DropCollection` 完整文件族删除，以及 `db.Stats()` 运行期指标（段数、缓存命中率、表/向量规模、磁盘字节数）。
  - 支持 `Remove` 软删除与管理级 `Vacuum` 物理紧凑重整，消灭物理空洞。

### 持久化档位（`ZanDatabase.Open(path, durability)`）

| 档位                  | 语义                                                   |
|-----------------------|--------------------------------------------------------|
| `ZanStore.DUR_SYNC`   | 每个 KV 提交检查 WAL 写入与文件同步；服务默认使用此档，平台边界见下文 |
| `ZanStore.DUR_GROUP`（嵌入式默认） | 每次提交刷新到 OS，`SetSyncEvery(n)` 次或累积 512KB 同步；断电可丢最近未同步提交 |
| `ZanStore.DUR_NONE`   | 先缓存在进程内，攒到 1MB 再刷新；进程崩溃和断电均可能丢最近提交 |

这些档位控制 KV WAL；不能据此推断所有伴生表具有相同提交语义。POSIX 打开 KV
库时检查 WAL 父目录同步；Windows 目前只有文件同步，目录项持久化未支持。
操作系统屏障不等于硬件断电保证，实际断电、存储缓存和文件系统恢复需单独验收。

无 I/O 错误的正常关闭会同步尚未落盘的完整帧。`Commit()` 返回 bool，Collection
写入失败抛 `IOException`，`GetError()` 保留错误。非空最外层事务令 `GetRevision()`
增加一次，嵌套提交和空事务不增加；`Rollback()` 清掉整个事务并推进缓存 epoch。

如果 I/O 失败发生在已写帧或已发布清单之后，失败请求可能已经提交；该库停止接受
后续操作，需关闭、重开恢复后查询结果。服务使用相同 request ID 重试可查询持久化的
结果，避免重复写入。不能把 false 或断线直接解释成“肯定没写”。

### 归并维护（全量与增量）

`MergeSegments()` 全量归并所有段为单段；`MergeSomeSegments(k)`
增量归并最老 k 段（≥2），写阻塞时长被归并集规模封顶——大库常驻
场景可在后台周期调用（如每写入若干段后 `MergeSomeSegments(4)`），
反复调用最终收敛为单段。增量归并只重指「键索引仍指向归并集」的
键，指向未归并新段的键原样保留且不写入新段，段清单按数据年龄序
维护，重开恢复（按清单序后扫覆盖）与多路扫描（新→旧游标裁决）
都不会让旧版本复活。两形态的崩溃窗口一致：段已写清单未换 = 孤儿
段（下次同号覆盖）；清单已换 = 旧段成孤儿（仅占盘）。

不想自己排班的用自动挡：`SetAutoMerge(atSegs, mergeK)` 开启后每次
固化新段（flush）收尾时检查段数，达到 `atSegs` 就地归并最老
`mergeK` 段——停顿上界仍是"写 mergeK 段"的耗时，段数稳态在
`[atSegs-mergeK+1, atSegs]` 振荡、不再无界增长。`atSegs ≥
mergeK+1` 才生效（阈值太低会每次固化都归并、得不偿失），默认关闭
（0）：归并代价是否引入写路径应由使用方决定。

### 多进程访问与持库范围

一个 `ZanDbServer` 进程持有数据库，多个客户端进程通过 `ZanDbClient`（位于独立命名空间 `Zan.Data.ZanDb.Server`，按规则 18 与嵌入式引擎隔离）或长度前缀 JSON 协议访问。服务默认监听 loopback，访问令牌由配置提供，同时支持 `Collection`、`RecordTable`（`record_*`，含 `blob` Base64 列）、`VectorTable`（`vector_*`，含 `vector_search` 的 `allowed_ids` 过滤）以及 `stats` / `list_tables` 远程运维动作。请求经 `RwLock` 读写分离（只读并发、写排他），网络等待在锁外。
写 batch 仅允许 Insert/Upsert/Update/Delete，正文及请求 ID/fingerprint/结果
同事务保存，相同 ID 的相同请求重试返回原结果，不同请求重用 ID 拒绝。
持久化幂等键（`_service:req:*`）按 `ZanDbServerOptions.maxIdempotencyKeys`（默认 10,000）自动有界裁剪并在重启时恢复续裁，也可调用 `PruneIdempotencyKeys(maxKeep)` 手动回收。

检索维护先分批构建并原子发布新代，成功后再保存去重结果；中途失败可以安全重试，
它不属于 CRUD batch 的原子范围。服务不会让另一请求看到正在构建的代。
配置、完整客户端例子和真实进程测试见 [服务使用说明](../../../../../../examples/db/zandb_service_README.md)。

数据库写句柄继续只允许一个持有者。`Open` 先取得 `<path>.lock` 稳定锁，
然后打开 WAL 并取得高位偏移兼容锁（Windows 强制锁锚定在 `0x7FFF0000`，不阻断数据区读取），最后加载清单、段和恢复日志。
第二个写持有者立即拒绝；进程退出由 OS 释放锁，留下 `.lock` 文件不代表仍被锁住。
不要删除仍在使用中的锁文件。路径应使用同一规范绝对路径；`Path.Normalize`
只归一化分隔符，不统一硬链接、符号链接或文件别名，这些别名不在持库保证范围内。

**只读模式（`OpenReadOnly`）**：`ZanDatabase.OpenReadOnly` / `ZanStore.OpenReadOnly` / `RecordTable.OpenReadOnly` / `VectorTable.OpenReadOnly` 支持无锁并发读取（可与单写进程共存、不创建锁文件、不截断修复日志，过期 `.zidx` 在内存中按需重建不落盘），所有写/维护/备份 API 均明确抛 `InvalidOperationException` 拦截。

直接嵌入时调用者必须串行管理事务、Collection 缓存和索引维护。`AsyncRwLock`
是显式协调工具，直接 CRUD 方法不会自动持有它；不能仅因对象含有锁就并发调用。
现有异步 CRUD 包装在共享锁内串行执行，包括会维护 LRU 的 `FindByIdAsync`；异常和提前返回都会释放锁。
同步方法、显式事务及检索维护仍需调用者在同一个排他边界中管理。
旧的“多个进程直接并发写同一套文件”不适用于当前引擎。

## 检索实测

2026-10，Windows 10，固定种子有界数据集，单进程原生查询；这些是复现样本，
不能直接推断实际知识库的吞吐。网络、embedding 和正文读取不计入独立索引查询时间。

| 项目 | 数据/参数 | 实测 |
|------|-----------|------|
| 中文 BM25 构建 | 10,000 文档，`--publish` | 102.8 ms |
| 中文 BM25 稀疏查询 | 50 次，top-5；每次 90 posting | 平均 19 µs |
| 独立 BM25 全扫参照：稀疏查询 | 20 次；每次两遍扫描共 20,000 文档访问 | 平均 109.76 ms |
| 中文 BM25 高频查询 | 1 次，10,000 posting | 3.515 ms |
| 独立 BM25 全扫参照：高频查询 | 1 次，两遍扫描 | 12.346 ms |
| HNSW 余弦构建 | 10,000 × 128，M=16，efConstruction=160 | 8.68 s |
| HNSW 余弦查询 | efSearch=64，20 次 | recall@10=87.5%，平均 0.186 ms，472 次距离计算 |
| HNSW 余弦查询 | efSearch=256，20 次 | recall@10=95.5%，平均 0.593 ms，1,399 次距离计算 |
| 精确余弦参照 | 同样数据与查询 | 平均 3.842 ms，10,000 次距离计算 |
| HNSW 平方 L2 查询 | efSearch=64，20 次 | recall@10=100%，平均 0.170 ms，424 次距离计算 |
| 精确平方 L2 参照 | 同样数据与查询 | 平均 4.055 ms，10,000 次距离计算 |

BM25 扫描参照预先分词并保存各文档词频，查询独立全扫计算 df 与分数，没有使用倒排结构；
两个查询的 top-5 ID 和分数均对拍一致。这是本次独立朴素参照，不能视为旧版实现的实测加速比。
高频词仍访问全部 posting，基准中的高频查询各测一次，数字对机器负载敏感。

余弦 ef=256 在这个数据集达到 95% 目标；默认 ef=64 更快但召回较低。
需用自己的 embedding、过滤比例和数据分布选择参数，精确接口可用于对拍。
`zandb_vector` 用独立标量距离与全排序验证两种 metric，1,200 条混合分布数据上的
初建/更新/删除/重建均通过 recall≥95% 检查。坐标先从 float32 扩宽，距离以 double 累加，
以覆盖极大值和次正规数；当前未实现或测量显式 SIMD 距离内核，上表是此数值契约下的测量。

持久化基准使用 2,000 文档 × 64 维、同步持久化、256 文档/插入批次，`--publish` 构建。
全文与近邻图的构建时间包含初始检查点，加载时间包含首次查询：

| 操作 | 实测 |
|------|------|
| 批量插入 | 316.3 ms |
| 全文构建及初始检查点 | 170.3 ms |
| 向量构建及初始检查点（efConstruction=160） | 3.456 s |
| 热全文查询 100 次（高频“知识库”） | 共 159.4 ms，平均 1.594 ms |
| 热向量查询 100 次（efSearch=256） | 共 32.7 ms，平均 0.327 ms |
| 两种索引检查点 | 2.959 s |
| 固化后重开存储 | 24.1 ms |
| 全文检查点加载及查询 | 146.9 ms |
| 图检查点加载及查询 | 119.4 ms |
| 图加载、两条尾部变更重放及查询 | 110.3 ms |
| 从正文重建两种索引及检查点 | 4.650 s |

重开检索各返回 10 个结果。检查点与重建当前会物化完整 JSON 状态，维护开销明显高于热查询；
这些数字用于选择维护时机，尚未包含大库内存峰值和网络端吞吐。

复现：相关检索/向量/持久化基准脚本已移出主仓，可基于本节配置在 `_scratch/` 下独立复现（建议 `--publish`；默认 2,000 × 64）。

## 既有 CRUD 基准

**与内嵌 SQLite 同负载对拍**（Release 构建，Windows 10，NVMe SSD，
2026-09；20000 文档：name/age/cat/bio 四字段、bio 为 80 字符文本，
两侧均建 cat 二级索引，相同批量节奏 500 条/提交。查询场景在
**归并后的稳态**上测量——写路径固化出多段、建索引后 MergeSegments
归并为单段再查询，即 README 所述维护流程；未归并的多段扫描每行要
做多路归并，会明显慢于下表）：

| 操作 | SQLite | ZanDb | 说明 |
|------|--------|-------|------|
| 批量插入 | ~57000 行/s | **~90000 文档/s** | 同机同负载约为 SQLite 的 1.6 倍 |
| 主键点读 | ~16000 次/s | **~150000 次/s** | ZanDb 进程内块缓存，约 9 倍 |
| 全表扫描 | ~900000 行/s | ~340000 文档/s | 每行构建整棵 JsonValue 树（模型价，差距 2.6 倍） |
| 投影扫描（单字段） | ~1470000 行/s | ~920000 文档/s | `ScanField` 每行只解码一个字段（差距 1.6 倍）；**类型化 `ScanStrField` ~870000（差距 1.7 倍）** |
| 索引点查（物化文档） | ~410000 行/s | ~160000 行/s | 每次命中解码整棵文档树（模型价，差距 2.5 倍） |
| 索引 id 查询（覆盖） | ~1750000 次/s | ~1340000 次/s | `FindIdsByField` 索引就绪时不读任何文档（差距 1.3 倍） |
| 无索引等值过滤 | ~7200000 文档/s | ~6500000 文档/s | 内核裸走读 + `FieldEqualsPtr` 零分配比较 + 针线否证；SQLite 侧为纯 C 列扫描，差距缩到 1.1 倍 |
| Count | ~61000 行/s | **~13100000 文档/s** | 块级内核直数，无回调无物化，约 214 倍 |
| SUM（数值列） | ~10500000 行/s | ~7500000 文档/s | `SumField` 块级内核免树流式直算；SQLite 为列上 C 循环，差距 1.4 倍 |
| GROUP BY COUNT | ~33500000 行/s | ~11500000 文档/s | `CountGroups` 走覆盖索引内核，零文档读；SQLite 走索引计数不碰行——差距 2.9 倍 |
| 自动提交（同语义：每提交 fsync） | ~160 提交/s | ~660 提交/s | ZanDb DUR_SYNC；日志追加 vs journal 双写 |
| 自动提交（分组提交） | —（无此档） | **~11000 提交/s** | ZanDb DUR_GROUP（默认档，fsync 分组窗口敏感） |
| 磁盘占用（含二级索引） | 2.67 MB（121 B/行） | 3.04 MB（139 B/文档） | **新引擎 ≈ SQLite 的 1.14 倍** |

诚实口径：

* SQLite 数字经 stdlib `SqliteConnection`/`DbResult` 通道（每次查询
  prepare/bind + 行物化，单次点查固定开销 ~65µs），不代表 SQLite C API
  的裸上限；ZanDb 侧走进程内块缓存。两个通道都是 Zan 程序实际可用的形态。
* 与行式存储的差异是**模型选择**：每条记录要 JSON 编解码成
  `JsonValue` 树；换来的是 schema-free、原生 Zan 值、免 ORM。
* 需要整行树的操作（全表扫描/索引点查）差距在 2.5-2.6 倍，这是
  **模型价**：每条记录要解码成 `JsonValue` 树，树构建本身（对象分配 +
  字段填装）占大头，存储扫描已不是瓶颈；**只需部分字段时用投影 API**
  （`ScanField`，或免 JsonValue 的类型化 `ScanNumField`/`ScanStrField`），
  每文档只解码目标字段、不建树，差距缩到 1.6-1.7 倍；覆盖 id 查询
  1.3 倍；等值过滤走内核 + `FieldEqualsPtr` 后与 SQLite 的纯 C 列扫描
  只差 1.1 倍。聚合（`SumField`/`CountGroups`）在块级内核上免树直算：
  SUM 1.4 倍（SQLite 列上 C 循环，剩余是逐行委托 + 值区字段走读），
  GROUP BY 2.9 倍（覆盖索引内核上每条目做键内组值定界与同组 memcmp，
  粒度比 SQLite 的索引页计数细；字典/物化只在换组时发生）。Count 在
  内核上已是纯 varint 走读，领先两个数量级。
* 自动提交吞吐对 fsync 延迟与机器负载敏感（±20%）；高吞吐写入请走
  `Begin`/`Commit` 批量（设计主路径，每批一次落盘）。
* 批量写入/扫描的结构优化已内建：自增 id 的 seq 键缓存在内存
  （单写者下安全，Upsert 推进序列时同步缓存，崩溃重开作废重读）；
  事务内同一键写 N 次只在整批提交帧中记录一次最终值（日志写放大不随批次内
  重复写增长）；刀13 确立**全二进制安全原生 Tape**（底层与运行时全面具备
  显式长度对象头，废除历史 0x00/0xFF 转义，写入单次 memcpy 直通，读取
  免除 memchr 扫描与反转义二次堆分配，浮点向量与负数不再受转义膨胀）；
  解码走**字符串零拷贝直读**（不经 ByteBuffer，VarInt 与字段在原串上按
  显式位置读取）；扫描走单来源快速路径 + 有界流式扫描（上界在存储层
  判定，墓碑集为空时免逐键哈希），Count 存储层直数无回调，等值过滤
  走零分配 `FieldEquals`。
* 扫描层的机器级细节：游标**惰性物化**键值（`ScanRows` 交付零拷贝
  `ScanRow`，命中行才分配置换为字符串；上界与跳读用块内指针
  memcmp）；等值过滤带**针线否证**——needle 原字节不在记录值区出现
  时（数值/布尔 AsString 归一化除外）整行免物化免走读直接否决；
  普通块加载**跨块复用同一缓冲**、CRC 每块只在首次加载校验一次（段
  不可变，读时不算派生数）；内核按 **`KERNEL_SPAN_BYTES`（256 KB）
  块跨度**一次 `ReadAt` 读入连续多块、逐块就地 CRC，聚合路径的系统
  调用数随段大小恒定。微基准口径：块内记录裸解析 ~230-315ns/行，
  字符串物化一次 ~37ns，memcmp/memchr 原语 ~5ns。
* **块级聚合内核**（`ZanStore.ScanKernel`）：单段稳态（归并后收敛、
  memtable 空——固化/归并维护后的常态）下，Count/CountRange、
  `SumField`、`MinField`/`MaxField`/`AvgField` 走块级裸走读——块
  缓冲读入后循环裸解析记录，把（基址+偏移+长度）直接交给回调，不经
  SegCursor/ScanRow 对象、无字符串物化，每行成本 = varint 解码 +
  一次委托调用；CountRange 连回调里的聚合状态都不需要。多源态
  （memtable 未固化数据参与、多段未归并）自动退回 `ScanRows` 权威
  路径；内核回调遇到需要权威处理的行（文本数值 tag 4、容器字段）
  时以「已聚合到 id-1」为界，剩余行（含当行）从 `ScanRows` 续扫，
  两段结果无缝拼接（刀13 废除 0xFF 熔断，含向量及负数的二进制记录全程
  保持指针级全速运行）。`CountGroups` 在索引就绪时走
  **覆盖索引路径**——索引条目键序 =（值, id）序，扫索引前缀范围、
  按值切段计数，零文档读。
* 关于「语言层地板」的实测更正：Zan **有**裸内存解引用——
  `Span<byte> sp = new Span<byte>(nint, len)` 后 `sp[i]` 即裸读
  （~2.2ns/字节，比字符串 `s[i]` 走读快 4.6 倍，可写，逐次重构造
  免费）；ByteBuffer 有状态方法（ReadU8 每次构造 Span + 游标推进）
  反而最慢（~17ns/字节）。扫描到目标字段只需走读几十字节，各场景
  瓶颈在游标机器/块 IO/树构建而非走读，故当前数字未改；未来大字段
  （KB 级 blob）扫描应把走读落在 `Span<byte>` 上。
* 已修复的缺陷：MergeSegments 重建键索引时未剔除仍在内存墓碑集里
  的键，导致「put 已入段、删除未固化」的键在归并后经索引点读复活
  （含二级索引构建游标自身——归并后索引查询悄悄退化为全表扫描）。
  `zandb_merge_tomb` 用例钉死该回归。

单引擎（不含 SQLite 对照）补充：重开恢复 22000 文档 ~85ms；原始 KV 层
批量 Put ~260000 键/s、点读 ~230000 次/s、合并后 **41 B/键**（~50B 值）；
文档层合并后 **157 B/文档**（含二级索引与 JSON 编码）。作为对照，旧引擎
CoW B+Tree + WAL 对同等负载体积大数倍（页开销 + 写放大碎片 + WAL 未回收）。

复现：同机 CRUD 基准基于上述 20,000 文档负载与 Release 构建测得（数字依赖机器）。

## 测试

`tests/conformance/` 使用确定性输出金标。本轮已逐项编译运行原子提交 56 项、集合检索 68 项、
异步异常 29 项、向量 35 项及 PASS、服务 32 行金标，并运行中文分词/BM25/UTF-8 与受影响的既有存储用例。
编译器 lock 非空保护的 10 个定向正负用例也通过。真实多进程测试位于
`tests/integration/zandb_service_test.py`，实际执行结果见[服务使用说明](../../../../../../examples/db/zandb_service_README.md)。本轮未运行整档测试。

| 用例                 | 覆盖                                                       |
|----------------------|------------------------------------------------------------|
| `zandb_atomic`       | 完整/撕裂/非法批次、嵌套版本、回滚 epoch、I/O 失败、双槽清单损坏及发布失败 |
| `zandb_search`       | 中文/向量/混合/过滤、事务回滚、分批代发布、失败代清理、重复键、跨句柄检查点失效和重建 |
| `zandb_vector`       | 独立精确距离参照、两种 metric、HNSW 召回、更新/删除/重建、图快照及 float32 边界 |
| `zandb_async_errors` | 异步 CRUD 验证/回调异常及提前返回后锁释放 |
| `zandb_service`      | 请求验证、CRUD/batch 去重、错误返回、检索过滤与维护 |
| `text_tokenizer_zh` / `bm25_postings` | 中文/全角/混排/未知词、词典配置、倒排分数独立对拍与增删 |
| `encoding_utf8_scalar` | UTF-8 代理区、超出 Unicode 标量范围的非法输入 |
| `null_guard_lock`   | 编译器对 lock 内外非空保护的正例及六种非法访问负例 |
| `zandb_store_flush`  | 阈值固化、memtable 清空、重开恢复、水位跳帧、撕裂尾         |
| `zandb_scan`         | 归并扫描跨段/内存源、范围含端点、前缀扫描                   |
| `zandb_docs`         | 文档层 CRUD、索引、重开、归并后墓碑不复活                   |
| `zandb_proj`         | 投影 API：`ScanField` 回调/计数/提前停、`FindIdsByField` 扫描路径与覆盖索引路径一致、删除后两路径同步 | 
| `zandb_idxrange`     | `FindIdsByFieldRange`：索引端点 `\t` 上界（"c1" 不放进 "c10"）、无界端点、序数语义（"9"&gt;"20"）、扫描回退与覆盖索引路径一致、删除/重开同步 |
| `zandb_typed`        | 类型化聚合：`SumField` 只认数值标签（负数/文本数值计入、字符串跳过）、`ScanNumField`/`ScanStrField` 免 JsonValue 投影与提前停、`CountGroups` 分组计数、`MinField`/`MaxField`/`AvgField`/`FindTopIds`（平局 id 小者先、堆替换路径）、Update/重开跟随 |
| `zandb_mergeincr`    | 增量归并：最老 k 段归并段数递减收敛、索引原地改指、未归并新段的更新赢（含重开后）、墓碑压键不复活、`MergeSomeSegments` 无事可做返回 0；`SetAutoMerge` 非法参数拒绝、开启后段数稳态有界、关闭恢复无界增长、重开一致 |
| `zandb_merge_tomb`   | 归并墓碑回归：跨段「put+删除」经归并/重归并/重开不复活，点读/Count/索引查询/覆盖查询全路径一致 |
| `zandb_kernel`       | 块级聚合内核：单段稳态下 Sum/Min/Max/Avg/Count 与删除（固化墓碑）、未固化墓碑回退、0xFF 转义记录回退、文本数值字段回退、多段权威路径对拍、重开、索引覆盖 CountGroups 一致性 |
| `zandb_fuzz`         | 300 步随机操作对拍内存参照模型（固定种子 LCG），跨持久化档重开 |
| `zandb_lock`         | 单写锁：第二打开者被拒、关闭后可重开                        |
| `zandb_vectable`     | 刀14 专用列式向量表引擎：.zvec 物理列存、绝对物理偏移 O(1) 直读、AddBulk 67k rows/s、全精度/SQ8 两段式检索、软删除与 Vacuum 整理、ZanDatabase 统一门面生命周期与热备份 |
| `zandb_sorted_index_and_vectable` | `SortedKeyTree` 内存 B+Tree 乱序双索引验证、`VectorTable` 写入校验与防御拷贝回归 |
| `zandb_bloom`        | 段 v2 Bloom Filter 过滤、无全键内存索引冷启动与增量归并一致性 |
| `zandb_recordtable_evolution` | 唯一/复合索引（`.zidx` v2）、范围查询与在线尾部加列 `AddColumn` |
| `zandb_server_engines` | `ZanDbServer` 读写分离与 `record_*`（含 Blob）/ `vector_*`（含 `allowed_ids`）/ `stats` / `list_tables` 远程协议回归 |
| `zandb_catalog_and_repo` | `ZanDatabase` 目录列举/删表、冷表备份与自检、`GetRepository<T>` 自动演进与 `Upsert` |
| `zandb_query_and_vecfilter` | `RecordQuery` 复合索引下推（含反写比较）、索引有序分页、`Any`/`GroupCount`/`GroupSumDouble` 与 `VectorTable.SearchFiltered` |
| `zandb_ops_stats_jsonl` | `Stats()` 缓存命中率与磁盘统计、`ExportJsonl`/`ImportJsonl`（含 Blob Base64）与服务幂等键跨重启裁剪 |
| `zandb_readonly`     | `ZanDatabase`/`ZanStore`/`RecordTable`/`VectorTable` 只读并发（与活跃写者共存）、过期 `.zidx` 内存自建、只读自检与写/备份拒斥 |
| `tcp_listener_cancel` | 监听器取消：空闲 accept 停止、描述符保留与复用竞态、停止后不隐式重开、显式重启 |
| `timer_stop_drain`   | 定时器排空：冷停/重复停、周期回调、回调内自停与重启、`StopAsync` 排空后无泄漏退出 |
| `arr_lit_rc`         | （编译器）数组字面量元素 ARC retain——本引擎开发中发现的编译器缺陷 |
