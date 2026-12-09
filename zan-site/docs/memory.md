# 内存、别名与资源生命周期

当前实现说明，按仓库源码与测试核实于 **2026-12-09**。已安装 SDK 可能与此仓库状态不同。Zan 采用**自动引用计数 ARC** 管理引用对象：既没有追踪式 GC 的周期性 Stop-The-World 停顿与高内存水位，也不要求开发者像 Rust 那样在业务代码里编写生命周期标注。

## 先区分三件事

| 问题 | 需要关注的对象 | 主要机制 |
| --- | --- | --- |
| 托管存储何时回收 | 类、数组、字符串、闭包、带引用载荷的 ADT/元组 | ARC 保留与释放 + 编译器优化 |
| 外部资源何时关闭 | 文件、套接字、数据库连接、原生句柄 | `Dispose`、`Close` 与 `using` 作用域 |
| 某个访问是否仍有效 | 弱引用、视图、原生地址与外部回调 | 强引用持有关系、所有权契约与同步 |

三者互相关联但各司其职：对象内存释放不替代外部句柄的及时关闭；非零的原生地址也不代表底层缓冲区依然有效。

## ARC 的工作原理与编译器优化

编译器在引用的保存、传递和离开作用域时自动插入保留（retain）与释放（release）操作。当对象的最后一个强引用释放时，受管理存储立即回收，并沿其拥有的引用字段级联释放。

为了把 ARC 的运行时开销压到最低，纯 Zan 编译器与微运行时引入了多层优化：

- **MIR 层 ARC 消除与借用分析**：`ArcOptPass`、`ArcNeutralCallPass`、`EscapeAnalysisPass` 与 `ReturnBorrowPass` 自动合并/消除成对冗余的 retain/release，减少只读调用与局部非逃逸对象的计数操作。
- **选择性 ARC 内联与析构去重**：在高频路径内联轻量的非原子/快速计数判断，并按类型形状合并相同析构表项，同时减小二进制体积。
- **分配密集热路径去税与对象/串页**：8 字节粒度对象页、12 字节紧凑短串头与专用串页分配器，大幅降低短字符串与高频小对象分配的内存占用与周期开销；`NoAllocChecker` 支持在敏感路径静态约束零堆分配。
- **静态环检查**：编译期 `ArcCycleChecker` 可对典型强引用环给出前移诊断。

## 值复制与引用共享

结构体的普通赋值复制值，类和集合的赋值复制引用。复制引用后，两个变量指向同一份对象状态。

```zan-fragment
List<int> first = new List<int>();
first.Add(1);
List<int> second = first;
second.Add(2);
Console.WriteLine(first.Count); // 2
```

`List<T>`、`Dictionary<K,V>` 和数组均采用**引用共享语义**（无隐式写时复制）；通过任一别名执行的增删改对其他别名立即可见。需要独立副本时请显式复制。

`string` 不可变，多个变量可安全共享同一份 UTF-8 文本缓冲。

## 结构体中的引用与容器槽

不含引用字段的纯数值结构体完全不涉及 ARC；含字符串、数组或类字段的结构体在复制时会自动维护这些字段的引用计数。

| 形状 | 效果 |
| --- | --- |
| `Point copy = items[i]` 后修改 `copy.X` | 修改局部副本，原容器槽不变 |
| `items[i].X = 42` | 直接修改列表或数组中对应结构体槽的字段 |
| 将结构体存入两个不同槽 | 结构体值独立，内部引用字段仍共享指向的对象 |

## 空引用与可空值

引用类型允许 `null`。对于可能返回 `null` 的调用，检查器会阻止直接的危险链式访问；运行期同样具备空接收者守卫（在 `try` 块内抛出 `NullReferenceException`）。推荐先判空或使用 `?.` 和 `??`。

`int?` 等可空值类型携带有值状态，与类引用的 `null` 表示不同；读取 `.Value` 前应先确认 `.HasValue` 或使用 `??` 回退。

## 强引用环与弱引用

ARC 最大的边界在于强引用环：若父对象强持有子对象、子对象又强持有父对象，业务代码放弃这组对象后，环内计数仍大于零。

`weak` 用于表达“不拥有目标”的弱关系：不会阻止目标释放，目标销毁后弱引用变为 `null`。

```zan-fragment
class Node {
    public int Tag;
    public weak Node Parent;
}
```

读取 `weak` 字段时，应先提升到局部强引用变量并判空，再在同一组逻辑里使用该局部变量，避免多次读取间目标已释放。

## 闭包、事件与防环模式

闭包会捕获外层局部变量（通过共享捕获盒）或宿主 `this`。最常见的隐蔽环路是：**宿主对象保存委托/事件处理器列表 → 委托闭包强捕获宿主 `this`**。

推荐实践：
- 在窗口、页面或会话结束时解除事件订阅并清空回调列表；
- 让回调仅持有轻量状态对象，或使用 `weak` 持有宿主并在回调开头判空；
- 返回实现了 `IDisposable` 的订阅令牌，由宿主在关闭阶段统一释放。

## 透明可定位的泄漏与孤儿环诊断

调试构建（`-g`）默认自动开启 `--check-leaks` 与 `--arc-guard`，把 ARC 最难排查的引用环问题变成可直接定位的报告：

- **孤儿引用环路径打印**：程序退出时运行时对残留对象执行试探删除，区分根可达对象与真正无法回收的孤儿环，并逐条打印完整引用链——包括 `.字段`、`[下标]`、字典 `(key)/(value)`，以及闭包 `closure@…` 经 `.this` / `.target` / 捕获盒 `box@… .value` 指向宿主的路径，例如：
  `cycle: Node@a.zan:5:35 .Next -> List<Node>@a.zan:3:57 [0] -> Node@a.zan:5:35`
- **逐事件轨迹追踪**：在 `--check-leaks` 构建上设置 `ZAN_ARC_TRACE=1` 运行，可打印每笔 `alloc/retain/release` 事件、对象地址、最新引用计数与返回地址。
- **悬垂释放检疫（`--arc-guard`）**：隔离已释放内存块，在开发阶段即时暴露过早释放或重复释放问题；`--publish` 发布档则默认保留轻量的 over-release 防护网。

## 资源释放与 using

Zan 刻意**不支持用户析构器 `~Type()`**（编译器报错拒绝 E1016），避免析构时机不确定或析构中触发重入问题。所有外部资源均通过显式 `Dispose()` / `Close()` 协议及 `using` 作用域确定性释放：

```zan-fragment
class Resource : IDisposable {
    public void Dispose() {
        Console.WriteLine("disposed");
    }
}

using (Resource resource = new Resource()) {
    Console.WriteLine("working");
}
```

`using` 保证无论正常离开还是抛出异常离开都会调用 `Dispose()`。对于不实现 `IDisposable` 的专用资源，使用 `try` / `finally` 配对关闭。

## 原生缓冲区与非拥有视图

`NativeMemory.Alloc` 返回 `nint` 地址，需与 `NativeMemory.Free` 成对调用；`Span<T>` / `ReadOnlySpan<T>` 提供零拷贝切片视图但不延长底层内存寿命。确保底层缓冲区在视图使用期间保持存活，且不将指向临时缓冲的视图逃逸到回调或异步挂起之后。

## 内存观测接口

`System.GC` 提供分配量统计、物理内存修剪（`GC.Collect()` / `TrimMemory()`）、运行期循环检测（`GC.DetectCycles()`）与堆快照接口。它用于观测与诊断，并不把 Zan 变成追踪式 GC 语言。

## 核实来源

- `src/compiler/Mir/ArcOptPass.zan`、`ArcNeutralCallPass.zan`、`EscapeAnalysisPass.zan`、`ReturnBorrowPass.zan`：MIR 层 ARC 优化。
- `src/compiler/Sema/ArcCycleChecker.zan`、`NoAllocChecker.zan`：编译期环检查与零分配约束。
- `docs/ZANC_CLI.md` §1.5：`--check-leaks` 孤儿环路径报表、`--arc-guard` 与 `ZAN_ARC_TRACE=1`。
- `tests/conformance/cs_list_aliasing.zan`、`list_struct_field_assign.zan`、`weak_field_lifecycle.zan`、`cs_b02_using.zan`：别名、值语义、弱引用与 `using`。
- `stdlib/System/Interop/NativeMemory.zan`、`stdlib/System/GC.zan`：原生内存与内存观测接口。
