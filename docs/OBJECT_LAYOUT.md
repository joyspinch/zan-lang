# Zan 统一对象 ABI 规范（全仓唯一二进制宪法）

> **生效范围**：纯 Zan 运行时（`src/runtime/`）与纯 Zan 生产编译器主干（`src/compiler/` → `zanc2` / `zanc2_stage2`）。  
> **替代说明**：本规范正式定案全仓唯一二进制布局，彻底终结历史旧自举参考链上的 24B 类头 / 32B `"ZNST"` 串头 / 倒置数组头 / 40B `List<T>` / 20-word 协程帧 / SJLJ 异常分叉；Stage0 C 归档（`src/compiler_c/`、`src/runtime_c/`）已冻结，不再跟进演进。

---

## 1. 类对象头（8 字节）

```text
[-8..-5] u32 rc   引用计数（1..0xFFFFFFFE；0xFFFFFFFF = immortal）
[-4..-1] u32 tw   类型/标志字（与 rc 组成 [-8] 处的 64 位"头字" hdr_word = (tw << 32) | rc）
[+0]     vptr     仅当所在继承树存在多态（虚/抽象/覆写方法或接口）时存在，否则省略
[+...]   fields   实例字段（按自然对齐排列）
```

### `u32 tw` 位段定义（唯一不变量）

| 位段 | 掩码 | 常量 | 语义 |
|---|---|---|---|
| bit 31 | `0x80000000` | `OBJ_TW_STACK`（`hdr_word` bit 63 = `OBJ_STACK_FLAG`） | 栈上提升 / 免堆释放对象；`signed(hdr_word) < 0` 单分支跳过 RC 与 `free` |
| bit 30 | `0x40000000` | `OBJ_TW_MARK` | 类对象标记（恒为 1），与数组描述符指针 / 秩区分 |
| bit 29 | `0x20000000` | `OBJ_TW_PAD16` | 16 字节对齐类（含 `i128`/`decimal`/SIMD 字段）；头前额外垫 8B，块基址 = `p - 16` |
| bit 28 | `0x10000000` | `OBJ_TW_NON_ATOMIC` | S16 线程局部非原子 RC：**禁止运行期跨线程并发清零升级**（防止非原子/原子 RMW 撕裂）。仅允许两种合法路径：① 编译器静态证明线程封闭，分配即置位且永不跨线程（亦禁挂跨线程弱引用），发射内联非原子加减；② 若支持发送升级，须在发布给其他线程**之前**由拥有者线程独占递归执行 `markShared` 清零整棵可达子图 |
| bit 27 | `0x08000000` | `OBJ_TW_HAS_WEAK` | 单对象弱引用标志：首次挂弱引用时原子置位；析构归零时为 0 直接跳过弱引用结构。商业 1.0 弱引用控制块不得使用单把进程全局自旋锁，须演进为每对象 side-table 或分片锁 |
| bit 26 | `0x04000000` | `OBJ_TW_IMMORTAL` | 永生堆/只读对象标记（免 RC 与释放） |
| bit 25..24 | `0x03000000` | `OBJ_TW_RESERVED_MASK` | 保留位（恒为 0）。因 `"ZANS"`（`0x5A414E53`）与 `STRLIT_TAG`（`0xDA414E53`）的 bit 25 均为 1，**数学保证任何合法类对象头字永不与字符串标签碰撞** |
| bit 23..0 | `0x00FFFFFF` | `OBJ_TW_TYPE_MASK`（历史别名 `OBJ_TW_SITE_MASK`） | 24 位**类型号 `type_id`**（`1..16,777,215`），查 `__zan_desc_tbl[type_id]` 取析构/反射/字段走图元数据并支持 `O(1)` 类型号比对；`file:line:col` 分配站点仅在 debug/`--check-leaks` 侧表追踪，**发布态严禁按分配点膨胀描述符表** |

---

## 2. 字符串头（堆串 12B + 静态字面量 8B 紧凑头）

两种字符串共享统一判别式：`((hdr_word >> 32) & 0x7FFFFFFF) == 0x5A414E53`（单条位与+比较）。

### 2.1 堆字符串（12 字节头，虚基址 `p - 16`）

```text
[-12..-9] u32 len   UTF-8 字节长度（0x54524D47 "TRMG" 表示超 32 位回退 strlen）
[-8..-5]  u32 rc    引用计数（与类对象同址同宽，通用 retain/release 无需先分流）
[-4..-1]  u32 tag   0x5A414E53 ("ZANS")
[+0..]    utf8+'\0' 负载（8 字节对齐；串页分配器排在 4 mod 8 处，绝不读写 [-16..-13]）
```

### 2.2 紧凑静态字符串字面量（8 字节头，`.rdata` 减半）

```text
[-8..-5]  u32 len   UTF-8 字节长度（直接与 tag 同一次 8B 加载读出，省去二次访存）
[-4..-1]  u32 tag   0xDA414E53 (STRLIT_TAG = "ZANS" | 0x80000000)
[+0..]    utf8+'\0' 负载（8 字节对齐）
```

核心收益：
1. **单分支零开销免 RC**：`STRLIT_TAG` 的 bit 31 = 1（即 `hdr_word` bit 63 = 1），在通用 `retain`/`release` 入口与栈对象共享同一条 `signed(hdr_word) < 0` 跳过分支，永不写 `.rdata`。
2. **`.rdata` 头开销砍半**：每个静态字符串字面量的头部从 16B（`W0 + W1`）降至 8B。
3. **`O(1)` 读长度零二次访存**：`DictStrLenFast` 单次读 `[-8]` 即可直接取 `(uint)hdr_word` 作为长度。

---

## 3. 数组头（16B 统一头已生效；旧 32B 仅留作种子自举兼容）

### 3.1 现行生产布局（16 字节统一头，由编译器自动定义 `ZAN_ARR_HDR_16` 启用）

```text
[-16..-9]  i64 count    元素总数（单次 8B 读）
[-8..-5]   u32 rc       引用计数（1..0xFFFFFFFE；0xFFFFFFFF = immortal，与类/堆串同址同宽）
[-4..-1]   u32 tw       bit 31 = OBJ_TW_STACK；bit 30 = 0；bits 29..16 = 0x2A41 (`ArrTwTag`)；bits 15..0 = rank (1D=1, MD=2..4095)
[+0..]     elements     连续元素数据（16 字节对齐）
```

收益与不变量：
- 小数组头开销减半（32B → 16B），并消除类/串（`[-8]`）与数组（`[-32]`）RC 偏移分裂。
- `tw` 的 bit 30 为 0，与类对象（`OBJ_TW_MARK = 0x40000000`）和字符串（`"ZANS" = 0x5A414E53` / `STRLIT_TAG = 0xDA414E53`）严格正交；`tw & 0x00FFFFFF = 0x0041xxxx` 与所有 VTable / BoxPrim 槽区间无交集。
- `Lexer` 构造时自动定义 `ZAN_ARR_HDR_16`：旧 32B `ZAN_BOOTSTRAP_SEED` 编译 `zanc2_seed_core.o` / `zanc2` (gen1) 时走 `#else` 32B 分支，gen1 编译 `zanc2_zanrt_core.o` / `zanc2_stage2` (gen2) 起全链路切至 16B 统一布局。

### 3.2 历史 32B 种子兼容布局（`!ZAN_ARR_HDR_16`，待官方 16B 种子发布后移除）

```text
[-32..-25] i64 rc       引用计数
[-24..-17] u64 magic    0x005A414E41525243 ("ZANARRC")
[-16..-9]  i64 count    元素总数
[-8..-1]   u64 meta     0x5A414E4152524159 ("ZANARRAY")、多维秩 (1..4095) 或数组描述符指针
[+0..]     elements     连续元素数据（16 字节对齐）
```

---

## 4. 值类型 `struct` 与 `List<T>` 布局

- **值类型 `struct`**：默认**无装箱** LLVM 聚合体，按值驻留栈帧、寄存器或宿主对象/数组内联字段（废除旧自举堆装箱 `%Name*` + 深拷贝）；仅在装箱至 `object` 或接口时分配薄类包装（标准 8B 类头 + 内联值载荷）。
- **`List<T>`**：标准 8B 类头 + 32B 载荷（`+0 data ptr`、`+8 count`、`+16 cap`、`+24 elem/meta`），与纯 Zan 运行时字段走图一致（废除旧自举 40B 布局）。

---

## 5. 协程帧头与零表膨胀异常契约

### 5.1 挂起态协程帧（16B 池前缀 + 标准帧头）与零分配快路径

```text
[-16..-13] u32 magic      0x5A434F46 ("ZCOF")
[-12..-9]  u32 cls_flags  size class | bit 31 (TRACKED)
[-8..-1]   u64 reserved   对齐填充
[+0]       i64 sched
[+8]       ptr sched_step
[+16]      i32 state
[+20]      i32 done
[+24]      ptr awaiter
[+32]      ptr awaiter_step
[+40]      i64 result
[+48]      ptr cleanup
[+56]      i32 hcount     (+4B pad)
[+64]      ptr self_step
[+72]      ptr exc
[+80]      ptr exc_tid
[+88]      i32 exc_owned  (0 = empty, 1 = owned, 2 = join retaining a reference)
[+92]      i32 cancel_flag
[+104]     ptr discard_hook
[+112..]   spilled locals 仅跨 await 挂起点存活的局部变量
```

- **唯一挂起态 ABI**：`src/compiler/` 后端在协程实际挂起时**必须直接发射此标准帧布局**，并与 `src/runtime/io/rt_io_sched.zan`、`src/runtime/timer/rt_timer_task.zan` 无缝链接（彻底废除旧自举 20-word 扁平数组及模块内联单线程 64B 私有调度器）。
- **热路径零分配契约（满足 HTTP 零分配红线）**：上述 128B+ 帧仅在协程**真正挂起**时才需堆/池驻留；编译器须支持**同步完成快速路径**（对标 `ValueTask`：首个未就绪 `await` 前走栈上直返、不分配帧），并允许对非多态子帧做**父帧内联**或复用 **TLS + Slab 帧池**（`rt_io_sched.zan`），禁止多层热路径 `async` 每次调用无条件通用 `malloc`。

### 5.2 异常处理 ABI（`swifterror` / 隐式错误返回通道）

- **主干唯一机制**：借鉴 Swift / Zig 的**显式错误返回通道 ABI**（LLVM `swifterror` 寄存器或隐式 `ptr* err_out` 槽 + 调用点单条极冷分支跳 cleanup/catch 块）。
  - 正常路径无需展开表（零 `.eh_frame` / `.pdata` / `.xdata` 体积膨胀、零 `libunwind` / SEH personality 依赖），满足极小 CLI 体积门；
  - 无需 `volatile alloca`，完整保留 LLVM SROA、寄存器分配与循环优化；
  - 跨平台语义完全一致：Windows / macOS / Linux / Android / iOS / OHOS / WASM32 与 stackless `async` 协程帧（`exc` 槽）共用同一传播机制，避免 ARC 高密度 cleanup 引发 `invoke`/`landingpad` CFG 爆炸。
- **彻底废除**：`_setjmp`/`longjmp`（SJLJ）、模块非 TLS 全局 `@zan_eh_top`、`40B @zlocal_arm` 堆链表与 `volatile alloca`。（若过渡期尚未完成错误返回 ABI 切换，任何临时 SJLJ 路径必须至少将栈头迁入 `CoreEh.zan` 的 FLS/`pthread_key` 线程局部槽以杜绝多线程数据竞争。）
- **外部原生互操作边界**：若未来需要跨越 C++ 异常边界，仅在 FFI 边界桩隔离转换，不污染 Zan 内部调用约定。
- **异常对象**：普通托管类实例（8B 标准类头），通过错误返回通道或协程帧 `exc` 槽传至 `catch`，离开作用域由标准 ARC 释放。
