---
name: server-db-design
description: 服务端 DB 专属数据层细则——索引选择、两段式分页与深翻页、JOIN 的代价、慢查询治理、缓存旁路写法。优化慢查询、建索引、写分页/列表接口，或讨论 buffer pool/覆盖索引/limit 深翻页/缓存一致性时使用；通用数据建模见 data-modeling。
---

# 服务端 DB 专属数据层细则

通用思想（存取与加工分离、4 字节定长、主记录窄+大字段按键拆分、
派生数写时维护、状态三级放置、键控聚合）见 `data-modeling` skill，
本文件只写 SQL 数据库场景特有的落地细节。

## 表与字段的双向定位

- 同一业务概念复用词根，目录体现模块和层级。例如 `CrmCustomerDao` → `CrmCustomer` → `[Table(Name = "crm_customer")]`。先按实体字段和实际 `[Column]` 或 ORM 默认映射确定列，再用真实查询、写入和迁移核对。DTO 别名、派生值、忽略字段、关联字段需单独说明来源。
- 排查时从 `表.列` 反查实体成员、DAO、写入方法、读取方法和接口，验证新增、修改和读回。重构目录或类型保留已有表列与序列化名称。物理改名须另有迁移、兼容读写、数据核验与恢复方案。

## 发布时检查参数绑定

- 发布检查覆盖模板与共享 ORM。`S0135` 报动态 SQL 时，值用占位符与 `DbParams`，
  或用支持 `SqlInterpolation` 的重载直接接收插值字面量。表列名走实体元数据或
  `RequireIdent` 与方言引用。DDL 默认值由 `DbSchema.ColumnSql` 生成。
- 区分大小写的字面子串用 `WhereContainsOrdinal`，绑定原文，列表与计数复用同一租户条件。
  SQLite 3.16 起可用 `pragma_table_info(?)` 绑定表名，`VACUUM INTO ?` 也能绑定备份路径。
- 配额占用先检查 `0 <= size <= quota`，再按租户与 `0 <= usedBytes <= quota - size`
  做一次条件更新，以受影响行数判定成功。测试要覆盖 64 位边界、另一租户、备份失败后的同连接查询。

## 一、JOIN 为什么不进 DB

- JOIN 让 buffer pool 命中率被大字段拖垮、让索引选择变复杂、
  让表间耦合从代码挪进无法版本化的查询计划里。
  定长窄表全在缓存里，`WHERE id IN (...)` 等价于内存 hash 拼装，代价远小于 JOIN 扫描。
- 落地形态：第一遍查询只取主表索引 id 列（带过滤排序限量），
  第二遍 `id IN (...)` 取整行，内存按原序拼装。
- 边界：这不是"拉全表到内存再聚合"——等值过滤、排序、LIMIT 必须留在 SQL
  （有索引支撑的），内存只做拼装+格式化。

## 二、分页与深翻页（`ToPageAuto` 三段式落地定式）

- 列表分页优先调用 `SelectQuery<T>.ToPageAuto(page, pageSize)` / `ToPageAutoAsync`：
  1. **索引列计数**：计数统一走 `CountPk()`（单主键生成 `COUNT(pk)` 走主键/二级索引覆盖扫描，不数 `*`）。
  2. **过半深页自动反向**：当 `offset > total / 2` 且存在显式 `ORDER BY` 时，自动翻转排序方向扫尾部短窗口并在内存原地反转结果集，消除 `LIMIT 100000, 20` 的深偏移扫表退化。
  3. **两段式主键延迟关联**：单主键且未显式收窄投影列时，第一段仅查主键列（覆盖索引定位 ID 页），第二段 `WHERE pk IN (...)` 回表取整行并在内存按首段 ID 顺序还原。
- **类型化字段选择器与批量 `CASE WHEN` 更新**：单列条件过滤优先用编译期静态降级的 `WherePk(id)`、`WhereEq(x => x.col, val)`、`WhereGt`/`WhereGe`/`WhereLt`/`WhereLe`/`WhereIn`（零反射直推物理列名并参数化，避免 `Update`/`Delete` 上黑盒 bool-lambda 的候选行物化）；多行异值批量更新统一用 `UpdateBatchCase(entities, "col1,col2")` 单条 `CASE pk WHEN ? THEN ? END` 收口，禁止循环逐条 `UPDATE`；`is_delete` 软删过滤与 `create_at`/`update_at` 时间戳由 `Meta.Seal()` 预计算槽位并在 `BaseRepository<T>` 统一收口。

## 三、索引与行宽

- 二级索引叶子带主键，主表行宽直接决定索引页能放多少行；
  窄表的列表扫描/计数/分页全是索引内覆盖扫描。
- 每表标配：自增主键 id、create_at/update_at（int Unix 秒）、status、
  is_delete（逻辑删除，数据访问层默认注入 is_delete=0）。
- 纯定长小表（任务队列位、秒级状态）可考虑 MEMORY/固定行格式，
  把"定长槽位"推到极致。

## 四、MySQL 类型细则

- 布尔/状态/枚举一律 `int unsigned`，不用 tinyint/smallint。
- 金额/比率/坐标定标成整数（分、固定标度），不用 decimal/float。
- 时间一律 `int unsigned` Unix 秒，不用 datetime。
- 超范围大数（外部平台 id、累计成交额）用 `bigint unsigned`。
- varchar 留给真正的短文本（标题、名字）；正文类长文本进 1:1 副表。

## 五、缓存旁路（cache-aside）写法

- 先写库，**同一调用内同步写缓存**（批量 MSet），
  不允许"写库后异步过期"造成的读旧窗口，除非业务明确容忍并注明。
- 缓存键前缀集中为常量（挂在实体模型上），禁止散落的字符串拼接键。
- 瞬时状态（限流/互斥/统计计数）不进缓存层也不进 DB，
  用进程内共享结构（内存表/原子计数），互斥锁带超时自动解锁。

## 六、慢查询治理

- 任何 SQL 超阈值（如 1s）自动落慢查询日志；按 SQL 指纹
  （参数归一化后的 hash）聚合耗时与次数——优化有靶子，不靠猜。
- 连接经池化封装：借出-归还-异常回收收在数据层基类，
  断线按错误消息白名单（gone away / killed / lost）识别并重试一次。

## 七、买断/领取的并发互斥：条件更新 CAS

- 「先 SELECT 看状态、再 UPDATE 改状态」两步在并发下必然双花
  （两人买走同一挂单、领走同一奖励）。抢占必须是一条条件 UPDATE：
  `UPDATE ... SET 占位 WHERE id=? AND 状态仍=原值`，以 affected 行数判胜负，
  败者明确报"刚被别人抢走"。
- 占位值不能是"另一个正向合法值"：把卖家 id 改写成买家 id 时，该行仍满足
  "在售"过滤（sellerId>0 一类），顺序双买照样发生。占位要让该行**退出**
  在售/可领过滤集（如取负数作已售标记，列表只取正值）。
- e2e 必须有并发用例：N 个买家同抢一件，断言恰好一人成功；
  探针谓词用目标回复的独有形状，宽谓词（"有 ok 即中"）会被心跳回复误命中。

## 八、评审补充（SQL 场景，在 data-modeling 七条之上）

1. 列表接口是单表索引查询 + 内存拼装吗？有没有混进 JOIN/子查询/函数计算？
2. 分页是两段式吗？深页反向了吗？COUNT 数的是索引列吗？
3. 缓存是同步双写吗？键集中管理吗？
4. 慢查询有指纹聚合统计吗？连接池化了吗？

## 九、CodeFirst 只建缺表，不补缺列

- `SyncStructureAllAsync`（CodeFirst 全量同步）**只创建缺失的表**，对已
  存在的表不校验也不补列——模型加字段后启动即 `UPDATE 旧表.新列`，会撞
  "no such column" 直接崩掉进程。补列必须显式
  `DbSchema.MigrateAsync(db, table, List<DbColumnDef>)`
  （`DbColumnDef.Of(name, kind)`），列落位后再做数据回填。
- 迁移与回填都要幂等：这段代码每次启动都跑，重复执行必须是无害 no-op
  （列已存在跳过；回填只更 `WHERE col IS NULL` 的行）。
- SQLite 的 `PRAGMA journal_mode/synchronous` 是"赋值并回显新值"的语句，
  `ExecuteAsync` 对返回行的语句会抛 "the statement returned rows"——
  必须用 `QueryAsync` 读掉结果集。
- bool-lambda `Where(a => a.col == v)`（Delete/Update）的既定语义：谓词
  是黑盒无法还原 SQL 文本，Zan.Data 按「候选行物化 → 内存谓词过滤 →
  命中主键 WhereIn/复合元组/SQLite rowid 下推」执行——语义正确但整表
  扫描且有 2000 参数上限。批量清扫/整表级更新**禁止** bool lambda，用
  显式列谓词下推：`q.inner.W("ts < ?"); q.inner.Pl(cut);`
  （参 MetricsStore.Sweep）。
- `await` 挂在 `async void` 方法上是火后不理：包装异步库调用的 facade
  方法签名必须 `async bool`/`async int`（调方才真正等得到完成）；
  `async void` 只留给事件/停机钩子出口。最小复现：扩展方法体内
  `await` 异步建表，调用方看似完成实则未跑（MetricsStore.Start 曾在
  建表完成前还池）。

## 十、RR 事务中的幂等重放

修改同键购买或保存点失败恢复时，读
[RR 保存点与幂等重放](references/repeatable-read-replay.md)：既有 RR 快照不会因
保存点回滚而可靠刷新；正常查重/恢复都用 current read，并断言每个并发 caller 成功。
