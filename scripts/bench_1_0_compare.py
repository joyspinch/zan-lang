#!/usr/bin/env python3
"""
B-ID247 Commercial 1.0 Benchmark & CI Redline Gate:
Compares Zan (zanc2_stage2) against Go, Rust, and (when available) C# NativeAOT on:
  1. Single-file stripped release binary size (KB)
  2. Cold startup latency (ms, median & P95)
  3. Peak RSS memory (MB)
  4. Compute + array allocation workload throughput (ms, Sieve of Eratosthenes N=2,000,000 x 5)
"""

import argparse
import glob
import json
import os
import platform
import re
import shutil
import statistics
import subprocess
import sys
import tempfile
import time


ZAN_HELLO_SRC = """using System;

class Program {
    static void Main() {
        Console.WriteLine("zan-1.0-ok");
    }
}
"""

GO_HELLO_SRC = """package main

import "fmt"

func main() {
    fmt.Println("zan-1.0-ok")
}
"""

RUST_HELLO_SRC = """fn main() {
    println!("zan-1.0-ok");
}
"""

ZAN_COMPUTE_SRC = """using System;

class Program {
    static ulong RunSieve(int limit, out int count) {
        byte[] flags = new byte[limit + 1];
        int i = 2;
        while (i * i <= limit) {
            if (flags[i] == (byte)0) {
                int j = i * i;
                while (j <= limit) {
                    flags[j] = (byte)1;
                    j = j + i;
                }
            }
            i = i + 1;
        }
        int c = 0;
        ulong h = 14695981039346656037UL;
        for (int k = 2; k <= limit; k = k + 1) {
            if (flags[k] == (byte)0) {
                c = c + 1;
                h = (h ^ (ulong)k) * 1099511628211UL;
            }
        }
        count = c;
        return h;
    }

    static void Main() {
        int count = 0;
        ulong h = 0UL;
        for (int r = 0; r < 5; r = r + 1) {
            h = RunSieve(2000000, out count);
        }
        Console.WriteLine("primes=" + Convert.ToString(count) + " hash=" + Convert.ToString(h));
    }
}
"""

GO_COMPUTE_SRC = """package main

import "fmt"

func runSieve(limit int) (int, uint64) {
    flags := make([]byte, limit+1)
    for i := 2; i*i <= limit; i++ {
        if flags[i] == 0 {
            for j := i * i; j <= limit; j += i {
                flags[j] = 1
            }
        }
    }
    count := 0
    var h uint64 = 14695981039346656037
    for k := 2; k <= limit; k++ {
        if flags[k] == 0 {
            count++
            h = (h ^ uint64(k)) * 1099511628211
        }
    }
    return count, h
}

func main() {
    var count int
    var h uint64
    for r := 0; r < 5; r++ {
        count, h = runSieve(2000000)
    }
    fmt.Printf("primes=%d hash=%d\\n", count, h)
}
"""

RUST_COMPUTE_SRC = """fn run_sieve(limit: usize) -> (usize, u64) {
    let mut flags = vec![0u8; limit + 1];
    let mut i = 2usize;
    while i * i <= limit {
        if flags[i] == 0 {
            let mut j = i * i;
            while j <= limit {
                flags[j] = 1;
                j += i;
            }
        }
        i += 1;
    }
    let mut count = 0usize;
    let mut h: u64 = 14695981039346656037u64;
    for k in 2..=limit {
        if flags[k] == 0 {
            count += 1;
            h = (h ^ (k as u64)).wrapping_mul(1099511628211u64);
        }
    }
    (count, h)
}

fn main() {
    let mut count = 0usize;
    let mut h = 0u64;
    for _ in 0..5 {
        let res = run_sieve(2_000_000);
        count = res.0;
        h = res.1;
    }
    println!("primes={} hash={}", count, h);
}
"""


def find_rustc():
    rustc = shutil.which("rustc")
    if rustc:
        probe = subprocess.run([rustc, "--version"], capture_output=True, text=True)
        if probe.returncode == 0:
            return rustc, probe.stdout.strip()
    roots = []
    if os.environ.get("RUSTUP_HOME"):
        roots.append(os.environ["RUSTUP_HOME"])
    roots.append(os.path.join(os.path.expanduser("~"), ".rustup"))
    if rustc:
        cargo_home = os.path.dirname(os.path.dirname(os.path.abspath(rustc)))
        roots.append(os.path.join(os.path.dirname(cargo_home), ".rustup"))
    seen = set()
    for root in roots:
        if root in seen:
            continue
        seen.add(root)
        candidates = sorted(glob.glob(os.path.join(root, "toolchains", "stable-*", "bin", "rustc")))
        for cand in candidates:
            if os.path.isfile(cand) and os.access(cand, os.X_OK):
                probe = subprocess.run([cand, "--version"], capture_output=True, text=True)
                if probe.returncode == 0:
                    return cand, probe.stdout.strip()
    return None, None


def find_go():
    go_bin = shutil.which("go")
    if not go_bin:
        return None, None
    probe = subprocess.run([go_bin, "version"], capture_output=True, text=True)
    if probe.returncode == 0:
        return go_bin, probe.stdout.strip()
    return None, None


def run_cmd(cmd, cwd=None, env=None):
    res = subprocess.run(cmd, cwd=cwd, env=env, capture_output=True, text=True)
    if res.returncode != 0:
        raise RuntimeError(f"Command failed ({res.returncode}): {' '.join(cmd)}\nSTDOUT:\n{res.stdout}\nSTDERR:\n{res.stderr}")
    return res


def measure_peak_rss_mb(binary_path):
    sys_name = platform.system()
    if sys_name == "Darwin":
        res = subprocess.run(["/usr/bin/time", "-l", binary_path], capture_output=True, text=True)
        if res.returncode != 0:
            raise RuntimeError(f"RSS probe failed for {binary_path}: {res.stderr}")
        m = re.search(r"(\d+)\s+maximum resident set size", res.stderr)
        if m:
            return int(m.group(1)) / (1024.0 * 1024.0)
        return None
    elif sys_name == "Linux" and os.path.exists("/usr/bin/time"):
        res = subprocess.run(["/usr/bin/time", "-v", binary_path], capture_output=True, text=True)
        if res.returncode != 0:
            raise RuntimeError(f"RSS probe failed for {binary_path}: {res.stderr}")
        m = re.search(r"Maximum resident set size \(kbytes\):\s*(\d+)", res.stderr)
        if m:
            return int(m.group(1)) / 1024.0
        return None
    return None


def measure_latency_ms(binary_path, runs, warmup=2):
    out_sample = None
    for _ in range(warmup):
        res = run_cmd([binary_path])
        out_sample = res.stdout.strip()
    samples = []
    for _ in range(runs):
        t0 = time.perf_counter()
        res = run_cmd([binary_path])
        t1 = time.perf_counter()
        samples.append((t1 - t0) * 1000.0)
        out_sample = res.stdout.strip()
    samples.sort()
    p95_idx = min(len(samples) - 1, int(round(0.95 * (len(samples) - 1))))
    return {
        "median_ms": round(statistics.median(samples), 3),
        "p95_ms": round(samples[p95_idx], 3),
        "min_ms": round(samples[0], 3),
        "output": out_sample,
    }


def main():
    parser = argparse.ArgumentParser(description="B-ID247 Commercial 1.0 Zan vs Go/Rust Benchmark & Redline Gate")
    parser.add_argument("--zanc", default=os.path.join("build", "zanc2_stage2"), help="Path to zanc2 compiler")
    parser.add_argument("--startup-runs", type=int, default=15, help="Startup latency iterations")
    parser.add_argument("--compute-runs", type=int, default=5, help="Compute benchmark iterations")
    parser.add_argument("--check-redlines", action="store_true", help="Exit non-zero if any 1.0 redline is violated")
    parser.add_argument("--json-out", default="", help="Optional path to write JSON benchmark report")
    args = parser.parse_args()

    zanc_path = os.path.abspath(args.zanc)
    if not os.path.isfile(zanc_path):
        print(f"ERROR: zanc compiler not found at {zanc_path}", file=sys.stderr)
        return 2

    go_bin, go_ver = find_go()
    rustc_bin, rustc_ver = find_rustc()

    report = {
        "host": {
            "system": platform.system(),
            "machine": platform.machine(),
            "release": platform.release(),
        },
        "toolchains": {
            "zan": zanc_path,
            "go": go_ver or "unavailable",
            "rust": rustc_ver or "unavailable",
        },
        "results": {},
        "redlines": [],
    }

    with tempfile.TemporaryDirectory(prefix="zan_bench_1_0_") as tmp:
        # ---- 1. Zan ----
        zan_hello_src = os.path.join(tmp, "hello.zan")
        zan_hello_bin = os.path.join(tmp, "hello_zan")
        with open(zan_hello_src, "w", encoding="utf-8") as f:
            f.write(ZAN_HELLO_SRC)
        run_cmd([zanc_path, "--publish", "--strip", "-Os", zan_hello_src, "-o", zan_hello_bin])

        zan_comp_src = os.path.join(tmp, "compute.zan")
        zan_comp_bin = os.path.join(tmp, "compute_zan")
        with open(zan_comp_src, "w", encoding="utf-8") as f:
            f.write(ZAN_COMPUTE_SRC)
        run_cmd([zanc_path, "--release", "--strip", "-O3", zan_comp_src, "-o", zan_comp_bin])

        zan_hello_lat = measure_latency_ms(zan_hello_bin, args.startup_runs)
        zan_comp_lat = measure_latency_ms(zan_comp_bin, args.compute_runs, warmup=1)
        report["results"]["zan"] = {
            "hello_size_kb": round(os.path.getsize(zan_hello_bin) / 1024.0, 2),
            "hello_startup_ms": zan_hello_lat["median_ms"],
            "hello_startup_p95_ms": zan_hello_lat["p95_ms"],
            "hello_peak_rss_mb": round(measure_peak_rss_mb(zan_hello_bin) or 0.0, 2),
            "compute_ms": zan_comp_lat["median_ms"],
            "compute_peak_rss_mb": round(measure_peak_rss_mb(zan_comp_bin) or 0.0, 2),
            "compute_output": zan_comp_lat["output"],
        }

        # ---- 2. Go ----
        if go_bin:
            go_hello_dir = os.path.join(tmp, "go_hello")
            os.makedirs(go_hello_dir, exist_ok=True)
            with open(os.path.join(go_hello_dir, "main.go"), "w", encoding="utf-8") as f:
                f.write(GO_HELLO_SRC)
            go_hello_bin = os.path.join(tmp, "hello_go")
            run_cmd([go_bin, "build", "-ldflags=-s -w", "-o", go_hello_bin, "main.go"], cwd=go_hello_dir)

            go_comp_dir = os.path.join(tmp, "go_comp")
            os.makedirs(go_comp_dir, exist_ok=True)
            with open(os.path.join(go_comp_dir, "main.go"), "w", encoding="utf-8") as f:
                f.write(GO_COMPUTE_SRC)
            go_comp_bin = os.path.join(tmp, "compute_go")
            run_cmd([go_bin, "build", "-ldflags=-s -w", "-o", go_comp_bin, "main.go"], cwd=go_comp_dir)

            go_hello_lat = measure_latency_ms(go_hello_bin, args.startup_runs)
            go_comp_lat = measure_latency_ms(go_comp_bin, args.compute_runs, warmup=1)
            report["results"]["go"] = {
                "hello_size_kb": round(os.path.getsize(go_hello_bin) / 1024.0, 2),
                "hello_startup_ms": go_hello_lat["median_ms"],
                "hello_startup_p95_ms": go_hello_lat["p95_ms"],
                "hello_peak_rss_mb": round(measure_peak_rss_mb(go_hello_bin) or 0.0, 2),
                "compute_ms": go_comp_lat["median_ms"],
                "compute_peak_rss_mb": round(measure_peak_rss_mb(go_comp_bin) or 0.0, 2),
                "compute_output": go_comp_lat["output"],
            }

        # ---- 3. Rust ----
        if rustc_bin:
            rs_hello_src = os.path.join(tmp, "hello.rs")
            rs_hello_bin = os.path.join(tmp, "hello_rs")
            with open(rs_hello_src, "w", encoding="utf-8") as f:
                f.write(RUST_HELLO_SRC)
            run_cmd([rustc_bin, "-C", "opt-level=s", "-C", "lto=yes", "-C", "strip=symbols", rs_hello_src, "-o", rs_hello_bin])

            rs_comp_src = os.path.join(tmp, "compute.rs")
            rs_comp_bin = os.path.join(tmp, "compute_rs")
            with open(rs_comp_src, "w", encoding="utf-8") as f:
                f.write(RUST_COMPUTE_SRC)
            run_cmd([rustc_bin, "-C", "opt-level=3", "-C", "lto=yes", "-C", "strip=symbols", rs_comp_src, "-o", rs_comp_bin])

            rs_hello_lat = measure_latency_ms(rs_hello_bin, args.startup_runs)
            rs_comp_lat = measure_latency_ms(rs_comp_bin, args.compute_runs, warmup=1)
            report["results"]["rust"] = {
                "hello_size_kb": round(os.path.getsize(rs_hello_bin) / 1024.0, 2),
                "hello_startup_ms": rs_hello_lat["median_ms"],
                "hello_startup_p95_ms": rs_hello_lat["p95_ms"],
                "hello_peak_rss_mb": round(measure_peak_rss_mb(rs_hello_bin) or 0.0, 2),
                "compute_ms": rs_comp_lat["median_ms"],
                "compute_peak_rss_mb": round(measure_peak_rss_mb(rs_comp_bin) or 0.0, 2),
                "compute_output": rs_comp_lat["output"],
            }

    # ---- Redline evaluation ----
    zan_r = report["results"]["zan"]
    redlines = []

    def add_check(name, passed, detail):
        redlines.append({"name": name, "passed": bool(passed), "detail": detail})

    add_check(
        "zan_hello_size_le_1024kb",
        zan_r["hello_size_kb"] <= 1024.0,
        f"Zan={zan_r['hello_size_kb']} KB (limit <= 1024 KB)",
    )
    add_check(
        "zan_hello_startup_le_25ms",
        zan_r["hello_startup_ms"] <= 25.0,
        f"Zan={zan_r['hello_startup_ms']} ms (limit <= 25 ms)",
    )
    add_check(
        "zan_hello_rss_le_25mb",
        zan_r["hello_peak_rss_mb"] <= 25.0,
        f"Zan={zan_r['hello_peak_rss_mb']} MB (limit <= 25 MB)",
    )

    if "go" in report["results"]:
        go_r = report["results"]["go"]
        add_check(
            "zan_smaller_than_go",
            zan_r["hello_size_kb"] < go_r["hello_size_kb"],
            f"Zan={zan_r['hello_size_kb']} KB vs Go={go_r['hello_size_kb']} KB",
        )
        add_check(
            "zan_compute_checksum_matches_go",
            zan_r["compute_output"] == go_r["compute_output"],
            f"Zan='{zan_r['compute_output']}' vs Go='{go_r['compute_output']}'",
        )
        add_check(
            "zan_compute_le_2x_go",
            zan_r["compute_ms"] <= go_r["compute_ms"] * 2.0,
            f"Zan={zan_r['compute_ms']} ms vs Go={go_r['compute_ms']} ms",
        )

    if "rust" in report["results"]:
        rs_r = report["results"]["rust"]
        add_check(
            "zan_compute_checksum_matches_rust",
            zan_r["compute_output"] == rs_r["compute_output"],
            f"Zan='{zan_r['compute_output']}' vs Rust='{rs_r['compute_output']}'",
        )
        add_check(
            "zan_compute_le_2_5x_rust",
            zan_r["compute_ms"] <= rs_r["compute_ms"] * 2.5,
            f"Zan={zan_r['compute_ms']} ms vs Rust={rs_r['compute_ms']} ms",
        )

    report["redlines"] = redlines

    # ---- Print summary table ----
    print(f"=== B-ID247 Commercial 1.0 Benchmark ({report['host']['system']} {report['host']['machine']}) ===")
    print(f"{'Lang':<8} {'Size(KB)':>10} {'Start(ms)':>10} {'P95(ms)':>10} {'HelloRSS(MB)':>13} {'Compute(ms)':>12} {'CompRSS(MB)':>12}")
    for lang in ("zan", "rust", "go"):
        if lang not in report["results"]:
            continue
        r = report["results"][lang]
        print(
            f"{lang:<8} {r['hello_size_kb']:>10.2f} {r['hello_startup_ms']:>10.3f} "
            f"{r['hello_startup_p95_ms']:>10.3f} {r['hello_peak_rss_mb']:>13.2f} "
            f"{r['compute_ms']:>12.3f} {r['compute_peak_rss_mb']:>12.2f}"
        )
    print("\nRedline Checks:")
    all_ok = True
    for chk in redlines:
        mark = "PASS" if chk["passed"] else "FAIL"
        if not chk["passed"]:
            all_ok = False
        print(f"  [{mark}] {chk['name']}: {chk['detail']}")

    if args.json_out:
        with open(args.json_out, "w", encoding="utf-8") as jf:
            json.dump(report, jf, indent=2)

    if args.check_redlines and not all_ok:
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
