# Zan 1.0 公开基准基线报告（macOS arm64）

> **基线版本**：Zan `1.0.0-rc1`（`./build/zanc`）vs Go `1.26.1` (`darwin/arm64`)
> **复现命令**：`python3 -B scripts/bench_1_0_compare.py --zanc ./build/zanc --skip-http --skip-gui-jitter --check-redlines`
> **采样日期**：2027-01-01（Apple Silicon macOS arm64 物理机）

## 一、核心对比指标

| 语言 | Hello 剥离体积 (KB) | 冷启动中位数 (ms) | 冷启动 P95 (ms) | Hello 峰值 RSS (MB) | Sieve 2M 计算耗时 (ms) | Sieve 峰值 RSS (MB) |
|---|---:|---:|---:|---:|---:|---:|
| **Zan `1.0.0-rc1`** | **66.88** | **2.183** | **2.708** | **1.72** | **21.455** | **5.62** |
| **Go `1.26.1`** | 1,619.00 | 2.914 | 3.285 | 4.16 | 20.355 | 10.95 |

- **体积优势**：Zan 剥离后单文件体积仅为 Go 的 **1/24.2**（66.88 KB vs 1,619.00 KB）。
- **冷启动与内存优势**：Zan 冷启动较 Go 快 **25.1%**，Hello 峰值 RSS 仅为 Go 的 **41.3%**，Sieve 2M 峰值 RSS 仅为 Go 的 **51.3%**。
- **算力与校验一致性**：Sieve 2M 计算耗时（21.455 ms）已基本追平 Go（20.355 ms），两端校验和完全一致（`primes=148933 hash=14356742742779959645`）。

## 二、1.0 公开红线门禁（6/6 PASS）

- `[PASS] zan_hello_size_le_1024kb`: `66.88 KB <= 1024 KB`
- `[PASS] zan_hello_startup_le_50ms`: `2.183 ms <= 50 ms`
- `[PASS] zan_hello_rss_le_25mb`: `1.72 MB <= 25 MB`
- `[PASS] zan_smaller_than_go`: `66.88 KB < 1619.0 KB`
- `[PASS] zan_compute_checksum_matches_go`: `primes=148933 hash=14356742742779959645`
- `[PASS] zan_compute_le_2x_go`: `21.455 ms <= 2 * 20.355 ms`

## 三、待三端 Runner 补齐项

本报告已锁定 macOS arm64 核心二进制体积、冷启动、RSS 与算力基线；Windows x64、Linux x64（含 Rust / .NET 10 NativeAOT 对照）、HTTP/1.1 Keep-Alive QPS/P99 及 GUI RHI 240 帧零回读抖动待远端三端干净 Runner 统一跑完同一发布版本后并入总表。
