# 跨语言 CPU 基准

同一道题分别用 Zan、C、Rust、Go、Swift、JavaScript（Node）实现，在同一台机器上对比。
每次计时都核对非空输出，统一换行后须与第一轮首个程序的文本一致。这样比较的是
**编译器 + 运行时**本身，所以都按单线程写。

| 基准 | 主要考察 | 默认规模 |
|---|---|---|
| `binarytrees` | 大量小对象分配/释放、引用计数（Zan/Swift 的 ARC、Go/JS 的 GC、C/Rust 的 malloc） | 深度 19 |
| `nbody` | 双精度浮点、小对象数组字段读写 | 2000 万步 |
| `spectralnorm` | 浮点内层循环、函数调用、数组访问 | n=3000 |
| `fannkuch` | 整数数组置换、分支密集 | n=11 |
| `mandelbrot` | 紧凑浮点循环 | 6000×6000 |
| `hashmap` | 标准库哈希表插入/查找/删除（xorshift32 生成键） | 400 万次 |

各语言都采用平常的写法，不做专门调优：
- C 没有标准哈希表，所以 `hashmap/main.c` 自带一个线性探测实现；
- Rust 用 std `HashMap`，默认使用 SipHash；
- Swift 与 Rust 的 `nbody` 用 struct，Zan、JS 用 class，与 C# 写法一致；
- 树节点：Swift 用 `final class`（ARC，可比性最强），Rust 用 `Box`。

## 运行

```bash
python3 tests/perf/cpu/run_bench.py                         # 全部基准，所有找得到的工具链
python3 tests/perf/cpu/run_bench.py --bench nbody --runs 3
python3 tests/perf/cpu/run_bench.py --scale 0.2 --runs 1    # 快速冒烟
python3 tests/perf/cpu/run_bench.py --out tests/perf/cpu/baselines/<机器>.json
python3 tests/perf/cpu/run_bench.py --compare tests/perf/cpu/baselines/<机器>.json
```

- 需要已构建的 `build/zanc`。可执行文件产出到 `build/perf/cpu/`。
- Zan 按 `--publish -O2` 编译，即发布档加吞吐优先的优化级别（见 `docs/ZANC_CLI.md`）。
  C 用 `clang -O2`，Rust 用 `-C opt-level=3`，Swift 用 `-O`，Go 用默认 `go build`。
- 每个组合跑 `--runs` 次（默认 5），每轮轮换起跑语言，记录最好成绩、中位数和峰值 RSS，并给出相对 C 的倍数。
  JSON 的 `samples` 保留每次墙钟与内存值。Windows 使用进程峰值工作集，另存进程用户态与内核态合计 CPU 秒和中位数，短任务受系统计时粒度限制。其他平台 CPU 字段为空。
- 显式指定的工具缺失、编译失败、空输出、任一轮输出不一致或 `--compare` 找不到同规模 Zan 样本时返回非零码。Zan 的版本字段同时记录工作区提交和编译器二进制 SHA-256。
- `--compare`：任一基准里 Zan 的最好成绩比基线慢 15% 以上（`--zan-slowdown` 可调），
  或任何输出不一致，都以非零码退出。
- **只在同一台机器、空闲状态下比对才有意义。** 机器负载高时驱动会打印警告。
  不进 ctest：一轮要几分钟，数字也因机器而异。

## 组成

- `<bench>/main.{zan,c,rs,go,swift,js}`：各语言实现。
- `run_bench.py`：负责编译、校验输出一致、计时，以及写出或比对基线。
- `baselines/`：各机器的基线 JSON，含工具链版本、机器信息和每项结果。
