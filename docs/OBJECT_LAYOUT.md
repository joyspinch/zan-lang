# Zan 统一对象 ABI 规范（全仓唯一二进制宪法）

> **生效范围**：纯 Zan 运行时（`src/runtime/zan/`）与纯 Zan 生产编译器（`src/selfhost/`，见 `src/selfhost/irgen/irgen_abi.zan`）。  
> **替代说明**：本规范正式定案全仓唯一二进制布局，彻底终结自举编译器历史上的 24B 类头 / 32B `"ZNST"` 串头 / 倒置数组头 / 40B `List<T>` / 20-word 协程帧 / `_setjmp` 异常分叉；C 宿主（`src/compiler/`）与旧 C 运行时已冻结，不再跟进演进。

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
| bit 28 | `0x10000000` | `OBJ_TW_NON_ATOMIC` | S16 线程局部非原子 RC：置位时 `retain`/`release` 走非原子加减，跨线程逃逸时清零升级原子 |
| bit 27 | `0x08000000` | `OBJ_TW_HAS_WEAK` | 单对象弱引用标志：首次挂弱引用时原子置位；析构归零时为 0 直接跳过全局弱引用表 |
| bit 26 | `0x04000000` | `OBJ_TW_IMMORTAL` | 永生堆/只读对象标记（免 RC 与释放） |
| bit 25..24 | `0x03000000` | `OBJ_TW_RESERVED_MASK` | 保留位（恒为 0）。因 `"ZANS"`（`0x5A414E53`）与 `STRLIT_TAG`（`0xDA414E53`）的 bit 25 均为 1，**数学保证任何合法类对象头字永不与字符串标签碰撞** |
| bit 23..0 | `0x00FFFFFF` | `OBJ_TW_SITE_MASK` | 24 位类型/分配站点号（`1..16,777,215`），查 `__zan_desc_tbl[site_id]` 取析构/反射/字段走图元数据 |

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
2. **`.rdata` 头开销砍半**：从历史 16B（`W0 + W1`）降至 8B，大型 GUI / IDE 程序 `.rdata` 直降 100~200 KB。
3. **`O(1)` 读长度零二次访存**：`DictStrLenFast` 单次读 `[-8]` 即可直接取 `(uint)hdr_word` 作为长度。

---

## 3. 数组头（32 字节唯一布局）

```text
[-32..-25] i64 rc       引用计数
[-24..-17] u64 magic    0x005A414E41525243 ("ZANARRC")
[-16..-9]  i64 count    元素总数
[-8..-1]   u64 meta     0x5A414E4152524159 ("ZANARRAY")、多维秩 (1..4095) 或数组描述符指针
[+0..]     elements     连续元素数据（16 字节对齐）
```

纯 Zan 编译器新后端严格采用此布局，废除旧自举 `[-32]`/`[-24]` 倒置布局。

---

## 4. 值类型 `struct` 与 `List<T>` 布局

- **值类型 `struct`**：默认**无装箱** LLVM 聚合体，按值驻留栈帧、寄存器或宿主对象/数组内联字段（废除旧自举堆装箱 `%Name*` + 深拷贝）；仅在装箱至 `object` 或接口时分配薄类包装（标准 8B 类头 + 内联值载荷）。
- **`List<T>`**：标准 8B 类头 + 32B 载荷（`+0 data ptr`、`+8 count`、`+16 cap`、`+24 elem/meta`），与纯 Zan 运行时字段走图一致（废除旧自举 40B 布局）。

---

## 5. 协程帧头与零开销异常契约

### 5.1 协程帧（16B 池前缀 + 标准帧头）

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
[+88]      i32 exc_owned
[+92]      i32 cancel_flag
[+104]     ptr discard_hook
[+112..]   spilled locals 仅跨 await 挂起点存活的局部变量
```

新自举后端直接发射此结构体并与 `src/runtime/zan/io/rt_io_sched.zan`、`src/runtime/zan/timer/rt_timer_task.zan` 无缝链接（废除旧自举 20-word 扁平数组）。

### 5.2 异常处理 ABI（零开销表驱动）

- **唯一机制**：LLVM `invoke` + `landingpad` / Windows SEH `catchswitch`+`catchpad`+`cleanuppad`（零正常路径分支、零栈帧破坏、允许完整 SROA/寄存器分配）。
- **彻底废除**：旧自举的 `_setjmp`/`longjmp`、`40B @zlocal_arm` 堆链表与 `volatile alloca`。
- **异常对象**：普通托管类实例（8B 标准类头），通过零开销 unwind 传至 `catch` 或协程帧 `exc` 槽，离开作用域由标准 ARC 释放。
