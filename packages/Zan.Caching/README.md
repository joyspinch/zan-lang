# Zan.Caching

进程内 + 二层缓存，纯 Zan 实现，无原生依赖。`using Zan.Caching;` 即可。

## 内容

| 类型 | 作用 |
|---|---|
| `MemoryCache<TValue>` | 进程内 LRU + TTL 缓存。固定 TTL 命中 O(1)，满载时优先回收过期项 |
| `CacheStats` | 命中/未命中/淘汰/过期计数快照（值拷贝，可安全异步携带） |
| `IStringCache` | 二层缓存后端契约（Redis / Memcached / 自建远端 KV 实现它） |
| `LayeredCache` | L1 进程内 + L2 远端：读穿透（命中回填 L1）、写穿透、失效两层同删 |

## 用法

```zan
using Zan.Caching;

MemoryCache<string> tokens = MemoryCache<string>.Synchronized(4096, 60000);
tokens.Set("user:42", "token-abc");            // 按默认 TTL 写入
string t = tokens.Get("user:42");              // 未命中返回 null
tokens.Set("user:43", "token-xyz", 300000);    // 该条单独指定 TTL
tokens.Remove("user:42");

CacheStats s = tokens.Stats();
Log.Info(s.Line());                            // cache hits=… misses=… evict=… expire=…
```

结构化的值用泛型形态直接放进来，缓存不关心类型：

```zan
MemoryCache<JsonValue> docs = new MemoryCache<JsonValue>();
docs.SetCapacity(512);
docs.SetSlidingTtl(120000);                    // 命中续期
docs.Set("/pages/home", pageJson);
JsonValue p = docs.Get("/pages/home");
```

二层缓存：

```zan
// RedisCache 由 Zan.Data 的 Redis 客户端薄封装实现 IStringCache（值形态即 bulk string）
IStringCache remote = new RedisCache(redisClient);
LayeredCache cache = new LayeredCache(remote, 8192, 30000);  // L1: 8192 条 / 30s

string v = cache.Get("cfg:site");              // L1 → L2 → 未命中
if (v == null) {
    v = LoadFromDb();
    cache.Set("cfg:site", v, 600000);          // 写穿 L2(10min) + L1(默认 30s)
}
cache.Remove("cfg:site");                      // 两层同删
cache.InvalidateLocal("cfg:site");             // 只失效本地（远端交给 TTL）
```

## 语义契约（写代码前先对一遍）

- **`TValue` 必须是引用类型**（`string` / 类 / `JsonValue`）。未命中以 `null`
  表示，值类型（`int` 等）请用 `MemoryCache<string>` 存文本形态——Zan 的
  `object` 不接受值类型装箱（编译期报 `cannot convert 'int' to 'object'`）。
- **线程安全是显式选项**。默认不加锁，单线程/协程内最快。跨线程共享用
  `MemoryCache<TValue>.Synchronized(capacity, ttlMs)` 构造，或先 `UseLock()`；
  锁一旦打开不可关闭，且必须在任何并发访问之前调用。
- **TTL 用 `Stopwatch` 单调微秒**，系统时钟回拨不影响过期判定。
  `Set(key, value, ttlMs)` 中 `ttlMs <= 0` 表示该条不过期。
  滑动模式下，每次命中使用该条目写入时的 TTL 续期，包括显式指定的短期限。
- `Get` 和 `Contains` 会就地删除过期项。`Contains` 不计命中或未命中，不续期，也不移动 LRU 顺序。
- `Count()` 统计占用槽位数，可能包含尚未清除的过期项。需要主动回收时调用 `Sweep()`。
- `capacity == 0` 表示不限条目数。满载插入时先回收一个过期项，仍无空间时再淘汰最久未用项。缩容前先清理过期项。两类回收分别统计在 `expirations` 和 `evictions` 中。
- `Stats()` 返回独立快照。

## 回填和并发

`GetOrCreate` 和 `GetOrCreateAsync` 在锁外执行工厂。同键并发未命中可能执行多次工厂，第一次成功回填后，晚到的结果不会覆盖新值。工厂应允许重复执行。工厂期间显式删除或清空会取消对应回填，原调用仍可能收到自己计算出的结果。

`LayeredCache` 先写 L2，再更新 L1。读穿透期间更新其他键不会阻止该键回填。远端写入抛错、同键写入顺序不明确时会失效本地副本，下次读取重新查询远端。跨线程使用前调用 `UseLock()`，并提供支持并发调用的后端。直接修改 `Local()` 或 `Remote()` 不参与两层协调。跨进程写入顺序和已经发往 L2 的操作由后端决定。

## 性能取舍

- LRU 用槽位下标连接，固定 TTL 命中和无期限条目的淘汰均为 O(1)。
- 有期限的槽位各占一个最小堆位置。设有期限的条目数为 n，更新到期时间、滑动续期和删除最坏为 O(log n)。无条目到期时 `Sweep()` 为 O(1)，回收 k 项的复杂度为 O(k log n)。
- 槽位和到期索引可以复用。无界缓存和大幅缩容的缓存执行 `Clear()` 时会释放大容量的槽位与索引。并发回填登记仅保留尚未结束的键。

## 跨平台与依赖

无原生依赖、无平台分支：只用到 `System.Collections.Generic`、`System.Threading`
与 `Stopwatch`，Windows / Linux / macOS / 嵌入式目标同一份代码。

## 边界

- 不提供持久化：进程退出缓存即消失（这是"缓存"的语义，不是存储）。
- 不做跨进程一致性：多层次场景下远端被其他进程改写时，靠 `InvalidateLocal`
  或 L1 短 TTL 收敛，不做主动失效广播。
- `IStringCache` 只定义最小契约（Get/Set/Remove/Contains）；批量、扫描、管道
  等扩展能力留给具体后端，不上提到本包接口。
