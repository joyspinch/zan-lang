# Zan.Linq

LINQ 风格的序列算子（纯 Zan，无原生依赖）。`using Zan.Linq;`
按需拉入，命名空间保留零破坏。

## 内容（stdlib/System/Linq 整目录迁入）

| 文件 | 内容 |
|---|---|
| `Enumerable.zan` | Where/Select/OrderBy/GroupBy/Sum/… 查询扩展与委托 |
| `Enumerable.Aggregates.zan` | 数值聚合、按整数键取前 K 项、集合运算 |
| `GroupIndex.zan` | 整数键和字符串键分组共用的组号索引 |
| `OrderIndex.zan` | 数值键、双整数键和字符串键的稳定下标排序 |
| `JoinIndex.zan` | `JoinPairs`、`JoinInto` 和查询表达式共用的内表行号索引 |
| `Expression.zan` | 表达式树（Expr/ExprNode）与分析 |
| `Stream.zan` | 流式管道（Stream） |
| `ValueEnumerable.zan`、`Value*Iterator.zan`、`Enumerable.Value.zan` | 值类型迭代器和求和扩展 |

## 流式查询

`AsStream()` 按调用顺序处理 `Where`、`TakeWhile`、`Distinct`、`Skip` 和 `Take`。
例如，`xs.AsStream().Take(3).Skip(2)` 最多返回第三项。`Take(3).Where(pred)`
只检查前三项，`Where(pred).Take(3)` 会继续寻找，直到找到三个匹配项或读完序列。

`Stream` 会就地追加操作。需要从同一条查询派生两个窗口时，先调用 `Clone()`。
每次枚举都重新计数、去重。仅含 `Skip` 和 `Take` 的窗口可按下标直接求
`Count()`、`First()`、`Last()` 和 `ElementAt()`。`Select` 会立即生成投影列表。

`Append`、`Prepend` 和 `Concat` 会立即生成独立的结果列表，按输入顺序直接写入。
纯窗口按已知长度预分配。带筛选或去重的输入不会为了估算容量而额外执行一次回调。
`stream.Concat(stream)` 会按顺序枚举两次，每次有自己的去重和窗口状态。

不要在枚举期间向同一条流追加操作或增删源列表中的元素。流会在回调返回时和
游标继续读取前检查变更，发现修改会抛出 `InvalidOperationException`。
完成一次枚举后可以修改输入，下一次枚举会读取修改后的数据。

## 值类型迭代器

`AsValueEnumerable()` 的筛选、投影和分页不生成中间列表。终结操作和每次
`GetEnumerator()` 都从当前源列表重新开始。`Count()` 和 `Any()` 只求匹配数量或
存在性，跳过无需执行的投影。连续 `Where`、`Select` 按声明顺序调用委托。

```zan
List<int> ids = new List<int>() { 10, 20, 30, 40, 50 };
var page = ids.AsValueEnumerable().Take(4).Skip(2).Take(6);
List<int> result = page.ToList();  // 30、40
```

连续 `Take` 取较小的上限。`Take(n).Skip(m)` 只在前 n 项内跳过 m 项。
负的 `Skip` 按零处理，非正的 `Take` 产生空序列。`ToList()` 返回独立的浅拷贝。
`Where(null)` 和 `Select` 的空委托产生空序列。空序列上的 `First()` 抛出
`InvalidOperationException`，`FirstOrDefault` 返回传入的默认值。

每个游标记住创建时的源列表版本。调用 `MoveNext()` 或回调返回时若发现列表被增删或清空，
抛出 `InvalidOperationException` 并停止下游调用。已创建的查询可以重新枚举。
按下标赋值和对象内部修改不改变列表版本，跨线程访问仍需调用方同步。

## 列表与集合

`Distinct` 和 `Union` 按首次出现顺序去重，`Union` 先遍历左侧再遍历右侧。
`Intersect` 与 `Except` 分别保留左侧命中和未命中的每个键的首项。`In` 保留全部命中行，
包括重复项。返回的列表独立于输入，引用类型元素仍指向原对象。

以上操作及 `Enumerable.Contains` 的默认比较区分 `null` 与空字符串，小列表和大列表的
判断一致。浮点数正负零相等，去重时保留先出现的值。NaN 不匹配任何值，包括另一个 NaN。
带比较器的重载按传入的比较器判断。

两侧都不超过 4 项时，并集、交集和差集直接扫描。右侧至少是左侧的 4 倍且未走小列表路径时，
`Intersect`、`Except` 和 `In` 只为左侧不同的键建立索引，所有候选都已命中时停止扫描右侧。
`In` 在右侧不超过 4 项时直接扫描。以上优化仅适用于默认比较。

按键集合运算对每个访问到的元素调用一次选择器。`DistinctBy` 和 `UnionBy` 保留每个键的首项，
`UnionBy` 先遍历左侧再遍历右侧。`IntersectBy` 和 `ExceptBy` 先收集右侧的键，再按左侧顺序
分别保留命中和未命中键的首项。`IntersectBy` 命中最后一个待匹配的键后停止。任一输入为空时，
`IntersectBy` 跳过所有回调。`ExceptBy` 在左侧为空时跳过右侧。

输入合计不超过 4 项时，按键集合运算直接扫描已收集的键，其他情况使用哈希表。两种路径都
区分 `null` 与空字符串，正负零相等，NaN 不匹配任何键。
`SequenceEqual` 传入空比较器时沿用默认相等判断。

`Chunk` 按每块实际长度分配，最后一块可以小于指定大小。`ToList`、`Take`、`Skip`、
`Slice`、`TakeLast` 和 `SkipLast` 返回独立的浅拷贝，超出范围的长度会限制在可用元素数内。
`SelectMany` 对每个源元素只调用一次选择器，跳过 `null` 子列表，按顺序追加其余子列表。
追加后元素总数将超过 `Int32` 上限时抛出 `OverflowException`。

即时列表的 `Any`、`All`、`Count` 把 `null` 源视为空序列，分别返回 `false`、`true`、`0`。
非空列表调用这三个带谓词的重载时，传入 `null` 谓词会抛出 `ArgumentException`。
`First` 对 `null` 源和空序列均抛出 `InvalidOperationException`。

## 排序、分组、关联与聚合

`OrderBy`、`OrderByDescending` 与 `OrderByKeys*` 都返回独立的浅拷贝。升序和降序都保留
同键项的源顺序。双整数键按第一键、第二键依次升序比较，两个键都保留完整的 Int32 范围。
浮点键把所有 NaN 视为相同的最小键，正负零相等。字符串键的 `null` 小于空字符串。

源为 `null` 或空列表时返回空列表。单项列表跳过选择器。至少两项时，每个选择器按源顺序
对每项调用一次，双键按行先取第一键再取第二键。此时缺少选择器会抛出 `ArgumentException`。
`OrderByKeys*` 要求非空源的每一项都有对应的键，单项列表也会检查。缺键会抛出
`ArgumentException`，多余的键会被忽略。

排序只移动下标，最后一次性复制元素。已按目标顺序排列时跳过下标分配。
固定宽度数值键使用稳定基数排序，小列表使用插入排序，总时间为 O(n)。
字符串键用稳定归并排序，最多进行 O(n log n) 次比较。两者额外空间均为 O(n)。

`TakeTop(key, k)` 取最小的 k 项，`TakeTopDescending(key, k)` 取最大的 k 项。
整数键相同时保留源顺序，截断处优先保留较早出现的项。`k <= 0` 时不调用选择器。
当 `0 < k < Count` 时，用大小为 k 的堆保存键与原下标，额外空间为 O(k)。
当 k 覆盖整个列表时，使用与 `OrderBy` 相同的稳定排序。

```zan
List<int> rows = new List<int>() { 21, 11, 12, 31 };
List<int> first = rows.TakeTop<int>((int x) => x % 10, 2);  // 21, 11
```

`GroupBy`、`GroupByStr`、`GroupBySel*` 和 `GroupByKeys*` 按键首次出现的顺序返回各组。
组内元素保留源顺序，每组拥有独立的 `Items` 列表。整数键同时提供 `IntKey` 和字符串形式的
`Key`。字符串键的 `null` 与空字符串分属不同组。

`GroupBySel*` 逐行先取键再取元素，各调用一次选择器。`GroupByKeys*` 按源长度读取预计算的
键和元素，忽略多余项。非空源缺少对应的键或元素时抛出 `ArgumentException`。
只有一个组时无需字典。遇到第二个不同的键时才建立键到组号的索引。首组以及已经出现过
重复键后创建的新组会缓存组号，连续同键行可跳过查表。对于 n 行、g 个不同键，平均需要
O(n) 次键操作，索引额外空间为 O(g)。

`JoinPairs` 和 `JoinInto` 的整数键及字符串键重载按外表顺序输出，
每个键的匹配项保留内表顺序。外表为空时两者均跳过内表和选择器。
`JoinInto` 给每个外表元素独立的列表，未命中时返回空列表。
列表之间的引用类型元素仍指向原对象。内表只有一个键时，命中的组直接从内表快照复制。

内表索引记录每个键的首行位置。所有键都唯一或只有一行重复时，行号索引无需额外数组。
从第二行重复开始，索引用一个与内表等长的 `int[]` 同时记录各组的后继和尾行位置。
结果会立即物化，多对多关联仍需为全部匹配项留出空间。

查询表达式 `join` 和 `join ... into` 会先物化两侧数据源。加载 `Zan.Linq` 后，
如果两侧键都是 `int`，且直接读取范围变量或其一级实例字段（如 `p.dept equals d.id`），
编译器会在处理首个外表键时建立内表行号索引。空外表不会读取内表键。按外表顺序输出，
同键的内表行仍按原顺序排列，各组列表相互独立。对于固定列数，平均关联时间为
O(外表行数 + 内表行数 + 匹配行数)，索引额外空间为 O(内表行数)。

方法调用、属性访问、混合数值类型和字符串键保留逐对比较。这样可以保持选择器求值顺序，
也能区分查询中的 `null` 和空字符串。未加载索引实现时，查询语法仍可用。

整数 `Average()` 和整数键 `Average(key)` 用 `long` 累加，避免大序列累加时提前舍入。
返回类型仍为 `double`，空序列仍抛出 `InvalidOperationException`。

## 列表回调与变更检查

回调执行期间请勿增删或清空正在遍历的列表。以下即时算子会检查列表版本，发现变更后抛出
`InvalidOperationException`。即使先删除再补回、回调即将触发短路或已处理到最后一项，也会检查。

- `Where`、`Select`、`SelectMany`、`With`、`TakeWhile`、`SkipWhile`，以及带谓词的
  `Any`、`All`、`Count`、`First`、`Last`、`Single` 和相应的 `OrDefault` 重载。
- 带比较器的 `Contains`、`Distinct`、`In`、`SequenceEqual`，以及按键集合运算和 `Zip`。
  `In` 每次比较后同时检查源列表和候选列表。`UnionBy`、`IntersectBy` 和 `ExceptBy` 在遍历
  第一侧时，每次取键后也检查尚未遍历的另一侧，发现变更即停止调用选择器。
- 按键排序、取前 K 项、分组、上述关联方法、`Aggregate`、带选择器的求和、`Min`、`Max`、
  `MinBy`、`MaxBy`、整数键 `Average` 以及 `ToDictInt`、`ToDictStr`。双键排序在两个键之间检查，
  字典转换在键和值之间检查，发现变更时不会继续执行下一个选择器。

按下标赋值和修改元素属性不会更新版本号。版本检查不提供跨线程同步。

## 消费者

- `Zan.Data`（Orm 的 ExprSql/OrmSelect 用查询算子）
- conformance：`linq_*.zan`、`generics_linq.zan`、`generics_uniform_repr.zan`、
  `linq_and_zandb_opt.zan`（从仓库根编译即可，包发现自动拉入）

## 边界

生成器子编译（`--no-packages`）的闭包不含 Linq——`GenDbEmit.zan` 里的
`using Zan.Linq;` 只是生成代码的字符串字面量，不是真实依赖（已核验）。
