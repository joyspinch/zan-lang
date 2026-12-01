#!/usr/bin/env python3
"""Cross-platform commercial redline benchmark runner for Zan (Windows/macOS/Linux)."""

from __future__ import annotations

import argparse
import glob
import json
import os
import platform
import re
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from typing import Any


SIZE_REDLINES_BYTES: dict[str, int] = {
    "cli_min": 20 * 1024,       # 20 KB
    "http_min": 500 * 1024,     # 500 KB
    "gui_min": 1536 * 1024,     # 1.5 MB
}

PERF_REDLINES: dict[str, dict[str, Any]] = {
    "ui_layout_1k": {"max_avg_ms": 4.0, "max_gl_read_pixels": 0},
    "scene3d_1k": {"max_alloc_bytes_per_frame": 0},
}


def repo_root() -> Path:
    return Path(__file__).resolve().parent.parent


def detect_zanc(explicit: str | None) -> Path:
    if explicit:
        p = Path(explicit).expanduser().resolve()
        if not p.is_file():
            raise FileNotFoundError(f"zanc compiler not found: {p}")
        return p

    root = repo_root()
    exe_name = "zanc.exe" if os.name == "nt" else "zanc"
    candidates = [
        root / "build" / exe_name,
        root / "dist" / "bin" / exe_name,
        root / "build" / "Release" / exe_name,
    ]
    for cand in candidates:
        if cand.is_file():
            return cand

    which_zanc = shutil.which(exe_name) or shutil.which("zanc")
    if which_zanc:
        return Path(which_zanc).resolve()

    raise FileNotFoundError(
        f"Could not locate {exe_name}; pass --zanc <path> explicitly."
    )


def find_size_tool() -> str | None:
    for name in ("llvm-size", "size"):
        found = shutil.which(name)
        if found:
            return found

    if os.name == "nt":
        patterns = [
            r"C:\Program Files\Microsoft Visual Studio\2022\*\VC\Tools\Llvm\x64\bin\llvm-size.exe",
            r"C:\Program Files\Microsoft Visual Studio\2022\*\VC\Tools\Llvm\bin\llvm-size.exe",
            r"C:\Program Files\LLVM\bin\llvm-size.exe",
        ]
        for pat in patterns:
            matches = sorted(glob.glob(pat))
            if matches:
                return matches[0]
    elif sys.platform == "darwin":
        for cand in (
            "/opt/homebrew/opt/llvm/bin/llvm-size",
            "/usr/local/opt/llvm/bin/llvm-size",
        ):
            if os.path.isfile(cand):
                return cand
    return None


def measure_text_section(size_tool: str | None, binary_path: Path) -> int | None:
    if not size_tool:
        return None
    try:
        proc = subprocess.run(
            [size_tool, str(binary_path)],
            capture_output=True,
            text=True,
            timeout=15,
            check=False,
        )
    except (OSError, subprocess.SubprocessError):
        return None
    if proc.returncode != 0:
        return None

    lines = [ln.strip() for ln in proc.stdout.splitlines() if ln.strip()]
    for ln in lines:
        m = re.match(r"^(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+[0-9a-fA-F]+\s+", ln)
        if m:
            return int(m.group(1))
    return None


def format_bytes(n: int) -> str:
    sign = "-" if n < 0 else ""
    v = abs(n)
    if v >= 1024 * 1024:
        return f"{sign}{v:,} B ({sign}{v / (1024 * 1024):.2f} MB)"
    if v >= 1024:
        return f"{sign}{v:,} B ({sign}{v / 1024:.1f} KB)"
    return f"{sign}{v:,} B"


def format_signed_delta_bytes(delta: int) -> str:
    prefix = "+" if delta > 0 else ("-" if delta < 0 else "")
    v = abs(delta)
    if v >= 1024:
        return f"{prefix}{v:,} B ({prefix}{v / 1024:.1f} KB)"
    return f"{prefix}{v:,} B"


def run_cmd(cmd: list[str], cwd: Path, timeout_sec: int = 180) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        cmd,
        cwd=str(cwd),
        capture_output=True,
        text=True,
        timeout=timeout_sec,
        check=False,
    )


def run_size_benchmarks(zanc: Path, root: Path, tmp_dir: Path) -> list[dict[str, Any]]:
    size_dir = root / "benchmarks" / "size"
    sources = sorted(size_dir.glob("*.zan"))
    size_tool = find_size_tool()
    ext = ".exe" if os.name == "nt" else ""
    results: list[dict[str, Any]] = []

    for src in sources:
        name = src.stem
        out_bin = tmp_dir / f"size_{name}{ext}"
        cmd = [
            str(zanc),
            str(src),
            "--publish",
            "--no-icon",
            "--auto-stdlib",
            "-o",
            str(out_bin),
        ]
        t0 = time.perf_counter()
        proc = run_cmd(cmd, root)
        compile_ms = (time.perf_counter() - t0) * 1000.0
        if proc.returncode != 0 or not out_bin.is_file():
            results.append(
                {
                    "name": name,
                    "source": str(src.relative_to(root)),
                    "status": "BUILD_ERROR",
                    "passed": False,
                    "compile_ms": round(compile_ms, 2),
                    "error": (proc.stderr or proc.stdout).strip(),
                }
            )
            continue

        file_bytes = out_bin.stat().st_size
        text_bytes = measure_text_section(size_tool, out_bin)
        redline_bytes = SIZE_REDLINES_BYTES.get(name)
        delta_bytes = (file_bytes - redline_bytes) if redline_bytes is not None else None
        passed = (file_bytes <= redline_bytes) if redline_bytes is not None else True

        results.append(
            {
                "name": name,
                "source": str(src.relative_to(root)),
                "status": "PASS" if passed else "FAIL",
                "passed": passed,
                "file_bytes": file_bytes,
                "text_bytes": text_bytes,
                "redline_bytes": redline_bytes,
                "delta_bytes": delta_bytes,
                "compile_ms": round(compile_ms, 2),
            }
        )
    return results


def evaluate_perf_redline(name: str, payload: dict[str, Any]) -> tuple[bool, str]:
    spec = PERF_REDLINES.get(name)
    if not spec:
        return True, "BASELINE"

    if name == "ui_layout_1k":
        avg_ms = float(payload.get("avg_ms", 9999.0))
        gl_rp = int(payload.get("gl_read_pixels", -1))
        ok = avg_ms < spec["max_avg_ms"] and gl_rp == spec["max_gl_read_pixels"]
        return ok, "PASS" if ok else "FAIL"

    if name == "scene3d_1k":
        alloc_bpf = float(payload.get("alloc_bytes_per_frame", -1))
        ok = alloc_bpf == spec["max_alloc_bytes_per_frame"]
        return ok, "PASS" if ok else "FAIL"

    return bool(payload.get("passed", True)), "PASS" if payload.get("passed", True) else "FAIL"


def run_perf_benchmarks(zanc: Path, root: Path, tmp_dir: Path) -> list[dict[str, Any]]:
    perf_dir = root / "benchmarks" / "perf"
    sources = sorted(perf_dir.glob("*.zan"))
    ext = ".exe" if os.name == "nt" else ""
    results: list[dict[str, Any]] = []

    for src in sources:
        name = src.stem
        out_bin = tmp_dir / f"perf_{name}{ext}"
        compile_cmd = [
            str(zanc),
            str(src),
            "-O2",
            "--auto-stdlib",
            "-o",
            str(out_bin),
        ]
        t0 = time.perf_counter()
        cproc = run_cmd(compile_cmd, root)
        compile_ms = (time.perf_counter() - t0) * 1000.0
        if cproc.returncode != 0 or not out_bin.is_file():
            results.append(
                {
                    "name": name,
                    "source": str(src.relative_to(root)),
                    "status": "BUILD_ERROR",
                    "passed": False,
                    "compile_ms": round(compile_ms, 2),
                    "error": (cproc.stderr or cproc.stdout).strip(),
                }
            )
            continue

        t1 = time.perf_counter()
        rproc = run_cmd([str(out_bin)], root)
        run_ms = (time.perf_counter() - t1) * 1000.0
        if rproc.returncode != 0:
            results.append(
                {
                    "name": name,
                    "source": str(src.relative_to(root)),
                    "status": "RUN_ERROR",
                    "passed": False,
                    "compile_ms": round(compile_ms, 2),
                    "run_ms": round(run_ms, 2),
                    "error": (rproc.stderr or rproc.stdout).strip(),
                }
            )
            continue

        bench_json: dict[str, Any] | None = None
        for ln in rproc.stdout.splitlines():
            if ln.startswith("BENCH_JSON:"):
                bench_json = json.loads(ln[len("BENCH_JSON:") :].strip())
                break

        if bench_json is None:
            results.append(
                {
                    "name": name,
                    "source": str(src.relative_to(root)),
                    "status": "PARSE_ERROR",
                    "passed": False,
                    "compile_ms": round(compile_ms, 2),
                    "run_ms": round(run_ms, 2),
                    "error": f"Missing BENCH_JSON line in stdout: {rproc.stdout!r}",
                }
            )
            continue

        passed, status = evaluate_perf_redline(name, bench_json)
        results.append(
            {
                "name": name,
                "source": str(src.relative_to(root)),
                "status": status,
                "passed": passed,
                "compile_ms": round(compile_ms, 2),
                "run_ms": round(run_ms, 2),
                "metrics": bench_json,
            }
        )
    return results


def print_size_table(size_results: list[dict[str, Any]]) -> None:
    if not size_results:
        return
    print("\n=== Binary Size Benchmarks (--publish --no-icon) ===")
    header = (
        f"{'Benchmark':<14} {'Status':<11} {'File Size':<24} "
        f"{'.text Size':<14} {'Redline':<20} {'Delta'}"
    )
    print(header)
    print("-" * len(header))
    for item in size_results:
        if item["status"] == "BUILD_ERROR":
            print(f"{item['name']:<14} {'BUILD_ERROR':<11} {item.get('error', '')}")
            continue
        fb = format_bytes(item["file_bytes"])
        tb = f"{item['text_bytes']:,} B" if item["text_bytes"] is not None else "N/A"
        rb = format_bytes(item["redline_bytes"]) if item["redline_bytes"] is not None else "N/A"
        db = format_signed_delta_bytes(item["delta_bytes"]) if item["delta_bytes"] is not None else "N/A"
        print(f"{item['name']:<14} {item['status']:<11} {fb:<24} {tb:<14} {rb:<20} {db}")


def format_perf_summary(item: dict[str, Any]) -> str:
    m = item.get("metrics", {})
    name = item["name"]
    if name == "http_hotpath":
        return (
            f"{m.get('ops_per_sec', 0):,.2f} ops/s | "
            f"avg {m.get('avg_us', 0):.2f} us | "
            f"P50 {m.get('p50_us', 0):.2f} us | "
            f"P99 {m.get('p99_us', 0):.2f} us | "
            f"{m.get('bytes_per_op', 0):.0f} B/op"
        )
    if name == "ui_layout_1k":
        return (
            f"avg {m.get('avg_ms', 0):.3f} ms (< 4.0 ms) | "
            f"P50 {m.get('p50_ms', 0):.3f} ms | "
            f"P99 {m.get('p99_ms', 0):.3f} ms | "
            f"alloc {m.get('alloc_bytes_per_frame', 0):.0f} B/f | "
            f"glReadPixels {m.get('gl_read_pixels', -1)}"
        )
    if name == "scene3d_1k":
        return (
            f"avg {m.get('avg_ms', 0):.3f} ms | "
            f"P50 {m.get('p50_ms', 0):.3f} ms | "
            f"P99 {m.get('p99_ms', 0):.3f} ms | "
            f"alloc {m.get('alloc_bytes_per_frame', -1)} B/f (target 0 B/f)"
        )
    return json.dumps(m)


def print_perf_table(perf_results: list[dict[str, Any]]) -> None:
    if not perf_results:
        return
    print("\n=== Performance Benchmarks (-O2) ===")
    header = f"{'Benchmark':<16} {'Status':<11} {'Compile':<10} {'Metrics'}"
    print(header)
    print("-" * 92)
    for item in perf_results:
        if "metrics" not in item:
            print(f"{item['name']:<16} {item['status']:<11} {item.get('compile_ms', 0):>6.1f} ms  {item.get('error', '')}")
            continue
        summary = format_perf_summary(item)
        print(f"{item['name']:<16} {item['status']:<11} {item['compile_ms']:>6.1f} ms  {summary}")


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Run Zan commercial redline benchmarks (size & perf)."
    )
    parser.add_argument(
        "--zanc",
        default=None,
        help="Path to zanc compiler executable (default: auto-detect build/zanc[.exe]).",
    )
    parser.add_argument(
        "--out",
        default=None,
        help="Optional path to write JSON benchmark report.",
    )
    parser.add_argument(
        "--mode",
        choices=("all", "size", "perf"),
        default="all",
        help="Benchmark suite mode to run (default: all).",
    )
    parser.add_argument(
        "--strict",
        action="store_true",
        help="Exit non-zero if any commercial redline fails (build/run errors always exit non-zero).",
    )
    args = parser.parse_args()

    root = repo_root()
    try:
        zanc = detect_zanc(args.zanc)
    except FileNotFoundError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2

    ver_proc = run_cmd([str(zanc), "--version"], root)
    zanc_version = ver_proc.stdout.strip() if ver_proc.returncode == 0 else "unknown"

    size_results: list[dict[str, Any]] = []
    perf_results: list[dict[str, Any]] = []

    with tempfile.TemporaryDirectory(prefix="zan_bench_") as tmp:
        tmp_dir = Path(tmp)
        if args.mode in ("all", "size"):
            size_results = run_size_benchmarks(zanc, root, tmp_dir)
        if args.mode in ("all", "perf"):
            perf_results = run_perf_benchmarks(zanc, root, tmp_dir)

    print(f"Zan Benchmarks | {zanc_version} | {platform.system()} {platform.machine()}")
    print_size_table(size_results)
    print_perf_table(perf_results)

    report = {
        "zanc": str(zanc),
        "zanc_version": zanc_version,
        "platform": {
            "system": platform.system(),
            "release": platform.release(),
            "machine": platform.machine(),
            "python": platform.python_version(),
        },
        "mode": args.mode,
        "size": size_results,
        "perf": perf_results,
    }

    if args.out:
        out_path = Path(args.out)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
        print(f"\nReport written to: {out_path}")

    all_items = size_results + perf_results
    has_exec_error = any(
        item["status"] in ("BUILD_ERROR", "RUN_ERROR", "PARSE_ERROR")
        for item in all_items
    )
    if has_exec_error:
        return 1
    if args.strict and any(not item["passed"] for item in all_items):
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
