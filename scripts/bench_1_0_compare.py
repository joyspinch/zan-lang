#!/usr/bin/env python3
"""
B-ID247 Commercial 1.0 Benchmark & CI Redline Gate:
Compares Zan (zanc2_stage2) against Go, Rust, and (when available) C# NativeAOT on:
  1. Single-file stripped release binary size (KB)
  2. Cold startup latency (ms, median & P95)
  3. Peak RSS memory (MB)
  4. Compute + array allocation workload throughput (ms, Sieve of Eratosthenes N=2,000,000 x 5)
  5. Zan GUI RHI frame jitter (240 frames, PremulOver zero-blit & zero-readback gate)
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

ZAN_GUI_JITTER_SRC = """using System;
using Zan.Gui.Engine.Core;
using Zan.Gui.Graphics.Gpu;
using Zan.Gui.Graphics.Gl;

namespace Bench;

sealed class BenchMockGpuDevice : IGpuDevice {
    private uint nextId = 1U;
    public int BlitCount;
    public int ReadPixelsCount;
    public int DrawCalls;

    public string Name() { return "bench-mock"; }
    public bool Initialize() { return true; }
    public string LastError() { return ""; }
    public bool SupportsBlur() { return false; }
    public bool IsGles() { return false; }
    public int MaxTextureSize() { return 4096; }
    public bool MakeCurrent() { return true; }
    public void ReleaseCurrent() {}
    public bool SupportsBlit() { return true; }
    public bool SupportsMaxBlend() { return true; }
    public bool SwapsRedBlue(int format) { return false; }
    public uint CreateTexture(int width, int height, int format, int minFilter, int magFilter) {
        uint id = this.nextId; this.nextId = this.nextId + 1U; return id;
    }
    public bool ResizeTexture(uint tex, int width, int height) { return tex != 0U; }
    public void UploadTexture(uint tex, int x, int y, int w, int h, nint pixels, int rowLength) {}
    public bool GenerateMipmaps(uint tex) { return false; }
    public void SetTextureFilter(uint tex, int minFilter, int magFilter) {}
    public bool TakeError() { return false; }
    public void DestroyTexture(uint tex) {}
    public uint CreateTarget(uint colorTex) {
        uint id = this.nextId; this.nextId = this.nextId + 1U; return id;
    }
    public void DestroyTarget(uint target) {}
    public void Clear(uint target, bool scissored, int x0, int y0, int x1, int y1, float r, float g, float b, float a) {}
    public void Blit(uint srcTarget, int sx, int sy, uint dstTarget, int dx, int dy, int w, int h) {
        this.BlitCount = this.BlitCount + 1;
    }
    public void ReadPixels(uint target, int x, int y, int w, int h, nint dst) {
        this.ReadPixelsCount = this.ReadPixelsCount + 1;
    }
    public void BindTarget(uint target, int vpX, int vpY, int vpW, int vpH) {}
    public void BindTexture(int unit, uint tex) {}
    public void SetBlend(int blend) {}
    public void DrawShapes(nint instances, int quadCount, float vpW, float vpH, bool straightOver) {
        this.DrawCalls = this.DrawCalls + 1;
    }
    public void DrawBlurPass(GpuBlurPass p) {}
    public void DrawBlurComposite(GpuBlurComposite c) {}
    public void DrawColorMatrix(GpuBlurPass p, float[] m) {}
    public void InvalidateState() {}
    public void Flush() {}
    public void Finish() {}
    public bool Present(uint target, nint hostWindow, int width, int height) { return true; }
    public bool PresentRegion(uint target, nint hostWindow, int width, int height, int dx0, int dy0, int dx1, int dy1) { return true; }
    public void DropWindow(nint hostWindow) {}
    public void Dispose() {}
}

class Program {
    static void SortDoubles(double[] arr) {
        int n = arr.Length;
        for (int i = 1; i < n; i = i + 1) {
            double key = arr[i];
            int j = i - 1;
            while (j >= 0 && arr[j] > key) {
                arr[j + 1] = arr[j];
                j = j - 1;
            }
            arr[j + 1] = key;
        }
    }

    static void Main() {
        BenchMockGpuDevice dev = new BenchMockGpuDevice();
        GuiGlBackend backend = new GuiGlBackend(true, dev);
        backend.Context.DisallowRuntimeReadback = true;
        GuiSurface surf = new GuiSurface(1280, 720);
        backend.SetSurfacePremultipliedAlpha(surf, true);

        int warmup = 20;
        int frames = 240;
        double[] samplesUs = new double[frames];

        for (int f = 0; f < warmup + frames; f = f + 1) {
            long t0 = Stopwatch.GetTimestamp();
            backend.ClearRect(surf, 0, 0, 1280, 720, 0xFF10141CU);
            for (int q = 0; q < 32; q = q + 1) {
                int x = (q * 37 + f * 3) % 1100;
                int y = (q * 19 + f * 2) % 620;
                if ((q & 1) == 0) {
                    backend.FillRect(surf, x, y, 140, 48, 0xCC2A5298U);
                } else {
                    backend.FillRound(surf, x, y, 120, 40, 8, 15, 0x9938B2ACU);
                }
            }
            backend.Flush(surf);
            long t1 = Stopwatch.GetTimestamp();
            if (f >= warmup) {
                samplesUs[f - warmup] = Stopwatch.GetElapsedTimeMilliseconds(t0, t1) * 1000.0;
            }
        }

        SortDoubles(samplesUs);
        double medUs = samplesUs[frames / 2];
        int p99Idx = (frames * 99) / 100;
        if (p99Idx >= frames) { p99Idx = frames - 1; }
        double p99Us = samplesUs[p99Idx];
        double maxUs = samplesUs[frames - 1];
        long blits = backend.Batcher.DestinationSnapshotBlits + (long)dev.BlitCount;
        long readbacks = backend.Context.ReadbackCount + (long)dev.ReadPixelsCount;

        backend.Dispose();
        Console.WriteLine(
            "gui_frames=" + Convert.ToString(frames) +
            " median_us=" + Convert.ToString((long)(medUs * 10.0)) +
            " p99_us=" + Convert.ToString((long)(p99Us * 10.0)) +
            " max_us=" + Convert.ToString((long)(maxUs * 10.0)) +
            " blits=" + Convert.ToString(blits) +
            " readbacks=" + Convert.ToString(readbacks)
        );
    }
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
        candidates = sorted(glob.glob(os.path.join(root, "toolchains", "stable-*", "bin", "rustc*")))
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
    parser.add_argument("--skip-gui-jitter", action="store_true", help="Skip Zan GUI RHI frame jitter benchmark")
    parser.add_argument("--check-redlines", action="store_true", help="Exit non-zero if any 1.0 redline is violated")
    parser.add_argument("--json-out", default="", help="Optional path to write JSON benchmark report")
    args = parser.parse_args()

    exe_ext = ".exe" if platform.system() == "Windows" else ""
    zanc_path = os.path.abspath(args.zanc)
    if not os.path.isfile(zanc_path) and exe_ext and os.path.isfile(zanc_path + exe_ext):
        zanc_path = zanc_path + exe_ext
    if not os.path.isfile(zanc_path):
        print(f"ERROR: zanc compiler not found at {zanc_path}", file=sys.stderr)
        return 2

    repo_root = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
    packages_dir = os.path.join(repo_root, "packages")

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
        "gui_jitter": None,
        "redlines": [],
    }

    with tempfile.TemporaryDirectory(prefix="zan_bench_1_0_") as tmp:
        # ---- 1. Zan ----
        zan_hello_src = os.path.join(tmp, "hello.zan")
        zan_hello_bin = os.path.join(tmp, "hello_zan" + exe_ext)
        with open(zan_hello_src, "w", encoding="utf-8") as f:
            f.write(ZAN_HELLO_SRC)
        run_cmd([zanc_path, "--publish", "--strip", "-Os", zan_hello_src, "-o", zan_hello_bin])

        zan_comp_src = os.path.join(tmp, "compute.zan")
        zan_comp_bin = os.path.join(tmp, "compute_zan" + exe_ext)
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

        # ---- 1b. Zan GUI RHI Frame Jitter (PremulOver + Zero-Readback) ----
        if not args.skip_gui_jitter and os.path.isdir(os.path.join(packages_dir, "Zan.Gui")):
            gui_src = os.path.join(tmp, "gui_jitter.zan")
            gui_bin = os.path.join(tmp, "gui_jitter" + exe_ext)
            with open(gui_src, "w", encoding="utf-8") as f:
                f.write(ZAN_GUI_JITTER_SRC)
            run_cmd(
                [zanc_path, "--release", "--strip", "--auto-stdlib", "--pkg-dir", packages_dir, gui_src, "-o", gui_bin],
                cwd=repo_root,
            )
            gui_out = run_cmd([gui_bin]).stdout.strip()
            m = re.search(
                r"gui_frames=(\d+)\s+median_us=(\d+)\s+p99_us=(\d+)\s+max_us=(\d+)\s+blits=(\d+)\s+readbacks=(\d+)",
                gui_out,
            )
            if not m:
                raise RuntimeError(f"Unexpected GUI jitter output: {gui_out}")
            med_us = int(m.group(2)) / 10.0
            p99_us = int(m.group(3)) / 10.0
            max_us = int(m.group(4)) / 10.0
            report["gui_jitter"] = {
                "frames": int(m.group(1)),
                "median_us": round(med_us, 1),
                "p99_us": round(p99_us, 1),
                "jitter_us": round(max(0.0, p99_us - med_us), 1),
                "max_us": round(max_us, 1),
                "snapshot_blits": int(m.group(5)),
                "readbacks": int(m.group(6)),
            }

        # ---- 2. Go ----
        if go_bin:
            go_hello_dir = os.path.join(tmp, "go_hello")
            os.makedirs(go_hello_dir, exist_ok=True)
            with open(os.path.join(go_hello_dir, "main.go"), "w", encoding="utf-8") as f:
                f.write(GO_HELLO_SRC)
            go_hello_bin = os.path.join(tmp, "hello_go" + exe_ext)
            run_cmd([go_bin, "build", "-ldflags=-s -w", "-o", go_hello_bin, "main.go"], cwd=go_hello_dir)

            go_comp_dir = os.path.join(tmp, "go_comp")
            os.makedirs(go_comp_dir, exist_ok=True)
            with open(os.path.join(go_comp_dir, "main.go"), "w", encoding="utf-8") as f:
                f.write(GO_COMPUTE_SRC)
            go_comp_bin = os.path.join(tmp, "compute_go" + exe_ext)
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
            rs_hello_bin = os.path.join(tmp, "hello_rs" + exe_ext)
            with open(rs_hello_src, "w", encoding="utf-8") as f:
                f.write(RUST_HELLO_SRC)
            run_cmd([rustc_bin, "-C", "opt-level=s", "-C", "lto=yes", "-C", "strip=symbols", rs_hello_src, "-o", rs_hello_bin])

            rs_comp_src = os.path.join(tmp, "compute.rs")
            rs_comp_bin = os.path.join(tmp, "compute_rs" + exe_ext)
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
        "zan_hello_startup_le_50ms",
        zan_r["hello_startup_ms"] <= 50.0,
        f"Zan={zan_r['hello_startup_ms']} ms (limit <= 50 ms cross-OS CI)",
    )
    if zan_r["hello_peak_rss_mb"] > 0.0:
        add_check(
            "zan_hello_rss_le_25mb",
            zan_r["hello_peak_rss_mb"] <= 25.0,
            f"Zan={zan_r['hello_peak_rss_mb']} MB (limit <= 25 MB)",
        )

    if report["gui_jitter"] is not None:
        gj = report["gui_jitter"]
        add_check(
            "zan_gui_p99_le_2000us",
            gj["p99_us"] <= 2000.0,
            f"GUI P99={gj['p99_us']} us, median={gj['median_us']} us, jitter={gj['jitter_us']} us (limit <= 2000 us)",
        )
        add_check(
            "zan_gui_zero_snapshot_blits",
            gj["snapshot_blits"] == 0,
            f"snapshot_blits={gj['snapshot_blits']} (expected 0 on PremulOver)",
        )
        add_check(
            "zan_gui_zero_readbacks",
            gj["readbacks"] == 0,
            f"readbacks={gj['readbacks']} (expected 0 under DisallowRuntimeReadback)",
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
    if report["gui_jitter"] is not None:
        gj = report["gui_jitter"]
        print(
            f"\nGUI RHI Frame Jitter ({gj['frames']} frames, PremulOver): "
            f"median={gj['median_us']} us, P99={gj['p99_us']} us, jitter={gj['jitter_us']} us, "
            f"max={gj['max_us']} us, blits={gj['snapshot_blits']}, readbacks={gj['readbacks']}"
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
