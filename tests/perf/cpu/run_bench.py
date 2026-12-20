#!/usr/bin/env python3
"""Cross-language CPU benchmark driver (see README.md).

Builds every <bench>/main.<ext> with its language's release toolchain into build/perf/cpu/,
checks non-empty identical text (normalized newlines) on each timed run
(best and median of --runs wall-clock runs, plus peak RSS) and prints a table of
times relative to C.

    python3 tests/perf/cpu/run_bench.py                      # all benches, all toolchains found
    python3 tests/perf/cpu/run_bench.py --bench nbody --runs 3
    python3 tests/perf/cpu/run_bench.py --out tests/perf/cpu/baselines/<machine>.json
    python3 tests/perf/cpu/run_bench.py --compare tests/perf/cpu/baselines/<machine>.json

--compare fails (exit 1) when Zan's best time regresses by more than --zan-slowdown
(default 15%) against the baseline on any bench. Numbers are only comparable on the
same idle machine.
"""
import argparse
import hashlib
import json
import math
import os
import platform
import re
import shutil
import statistics
import subprocess
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
OUT_DIR = os.path.join(ROOT, "build", "perf", "cpu")

# Problem size per bench: tuned so the C version runs roughly 0.5-2 s on a laptop core.
SIZES = {
    "binarytrees": 19,
    "nbody": 20000000,
    "spectralnorm": 3000,
    "fannkuch": 11,
    "mandelbrot": 6000,
    "hashmap": 4000000,
}

LANGS = ["c", "zan", "rust", "go", "swift", "js"]
EXT = {"c": "c", "zan": "zan", "rust": "rs", "go": "go", "swift": "swift", "js": "js"}


def zanc_path():
    exe = os.path.join(ROOT, "build", "zanc.exe" if os.name == "nt" else "zanc")
    return exe if os.path.exists(exe) else None


def toolchains():
    tc = {}
    if shutil.which("clang") or shutil.which("cc"):
        tc["c"] = shutil.which("clang") or shutil.which("cc")
    if zanc_path():
        tc["zan"] = zanc_path()
    if shutil.which("rustc"):
        tc["rust"] = shutil.which("rustc")
    if shutil.which("go"):
        tc["go"] = shutil.which("go")
    if shutil.which("swiftc"):
        tc["swift"] = shutil.which("swiftc")
    if shutil.which("node"):
        tc["js"] = shutil.which("node")
    return tc


def version(lang, tool):
    args = {"go": [tool, "version"], "zan": None}.get(lang, [tool, "--version"])
    if lang == "zan":
        try:
            sha = subprocess.run(["git", "-C", ROOT, "rev-parse", "--short", "HEAD"], capture_output=True, text=True).stdout.strip()
        except OSError:
            sha = "?"
        with open(tool, "rb") as f:
            digest = hashlib.sha256(f.read()).hexdigest()
        return "zanc @ %s sha256=%s" % (sha, digest)
    try:
        out = subprocess.run(args, capture_output=True, text=True, timeout=30)
        line = (out.stdout or out.stderr).strip().splitlines()
        return line[0] if line else "?"
    except (OSError, subprocess.TimeoutExpired):
        return "?"


def build(bench, lang, tool):
    src = os.path.join(HERE, bench, "main." + EXT[lang])
    if not os.path.exists(src):
        return None
    exe = os.path.join(OUT_DIR, bench + "-" + lang + (".exe" if os.name == "nt" else ""))
    if lang == "js":
        return [tool, src]
    if lang == "c":
        cmd = [tool, "-O2", "-o", exe, src] + ([] if os.name == "nt" else ["-lm"])
    elif lang == "zan":
        # The default release profile users get (`--publish`) but tuned for throughput (-O2),
        # as docs/ZANC_CLI.md recommends for speed-critical builds.
        cmd = [tool, src, "--auto-stdlib", "--no-packages", "--publish", "--no-strict-null", "--no-strict-sendable", "--no-strict-parse", "-O2", "-o", exe]
    elif lang == "rust":
        cmd = [tool, "-C", "opt-level=3", "-o", exe, src]
    elif lang == "go":
        cmd = [tool, "build", "-o", exe, src]
    elif lang == "swift":
        cmd = [tool, "-O", "-o", exe, src]
    else:
        return None
    r = subprocess.run(cmd, capture_output=True, text=True, errors="replace")
    if r.returncode != 0:
        print("build failed: %s/%s\n%s%s" % (bench, lang, r.stdout, r.stderr), file=sys.stderr)
        return None
    return [exe]


def windows_stats(proc):
    # Popen keeps the child handle open after communicate(), even for very short runs.
    import ctypes as ct
    from ctypes import wintypes as wt

    class Counters(ct.Structure):
        _fields_ = [("cb", wt.DWORD), ("faults", wt.DWORD), ("peak", ct.c_size_t),
                    ("rest", ct.c_size_t * 7)]

    handle = wt.HANDLE(int(proc._handle))
    mem = Counters()
    mem.cb = ct.sizeof(mem)
    if not ct.windll.psapi.GetProcessMemoryInfo(handle, ct.byref(mem), mem.cb):
        raise ct.WinError()
    creation, exit_time, kernel, user = (ct.c_uint64() for _ in range(4))
    if not ct.windll.kernel32.GetProcessTimes(handle, ct.byref(creation), ct.byref(exit_time),
                                             ct.byref(kernel), ct.byref(user)):
        raise ct.WinError()
    return mem.peak / (1024 * 1024), (kernel.value + user.value) / 1e7


def run_once(cmd, size):
    """Wall time (s), peak RSS (MiB or None), CPU seconds (Windows), stdout."""
    full = list(cmd) + [str(size)]
    rss = cpu = None
    time_bin = "/usr/bin/time"
    if os.name == "nt":
        t0 = time.perf_counter()
        with subprocess.Popen(full, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True) as proc:
            stdout, stderr = proc.communicate()
            dt = time.perf_counter() - t0
            rss, cpu = windows_stats(proc)
            r = subprocess.CompletedProcess(full, proc.returncode, stdout, stderr)
    elif os.path.exists(time_bin) and sys.platform in ("darwin", "linux"):
        flag = "-l" if sys.platform == "darwin" else "-v"
        t0 = time.perf_counter()
        r = subprocess.run([time_bin, flag] + full, capture_output=True, text=True)
        dt = time.perf_counter() - t0
        m = re.search(r"(\d+)\s+maximum resident set size", r.stderr)  # macOS: bytes
        if m:
            rss = int(m.group(1)) / (1024 * 1024)
        else:
            m = re.search(r"Maximum resident set size \(kbytes\):\s*(\d+)", r.stderr)  # GNU time
            if m:
                rss = int(m.group(1)) / 1024
    else:
        t0 = time.perf_counter()
        r = subprocess.run(full, capture_output=True, text=True)
        dt = time.perf_counter() - t0
    if r.returncode != 0:
        raise RuntimeError("%s exited %d: %s" % (" ".join(full), r.returncode, r.stderr[-500:]))
    return dt, rss, cpu, r.stdout


def machine_info():
    info = {"os": platform.system() + " " + platform.release(), "arch": platform.machine()}
    try:
        if sys.platform == "darwin":
            info["cpu"] = subprocess.run(["sysctl", "-n", "machdep.cpu.brand_string"], capture_output=True, text=True).stdout.strip()
        info["load_avg_1m"] = round(os.getloadavg()[0], 2)
    except (OSError, AttributeError):
        pass
    return info


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--bench", action="append", help="bench name (repeatable; default: all)")
    ap.add_argument("--lang", action="append", help="language (repeatable; default: all found)")
    ap.add_argument("--runs", type=int, default=5)
    ap.add_argument("--scale", type=float, default=1.0, help="multiply problem sizes (quick runs: 0.2)")
    ap.add_argument("--out", help="write results JSON here")
    ap.add_argument("--compare", help="baseline JSON to compare Zan's times against")
    ap.add_argument("--zan-slowdown", type=float, default=0.15)
    args = ap.parse_args()

    os.makedirs(OUT_DIR, exist_ok=True)
    tc = toolchains()
    langs = [l for l in (args.lang or LANGS) if l in tc]
    benches = list(dict.fromkeys(args.bench or SIZES))
    langs = list(dict.fromkeys(langs))
    if args.runs < 1 or not math.isfinite(args.scale) or args.scale <= 0:
        ap.error("runs and scale must be positive")
    if not langs or (args.lang and set(args.lang) - set(langs)):
        ap.error("missing toolchain, available: " + ", ".join(tc))
    if set(benches) - SIZES.keys():
        ap.error("unknown benchmark, available: " + ", ".join(SIZES))
    if args.compare and "zan" not in langs:
        ap.error("--compare requires Zan")
    info = machine_info()
    if info.get("load_avg_1m", 0) > (os.cpu_count() or 4) * 0.25:
        print("warning: 1-minute load average is %.1f -- timings will be noisy" % info["load_avg_1m"], file=sys.stderr)

    results = []
    failed = False
    for bench in benches:
        size = SIZES[bench]
        if args.scale != 1.0:
            if bench == "binarytrees":
                size = size - 2 if args.scale < 1 else size   # exponential: depth-2 is ~4x less work
            elif bench == "fannkuch":
                size = size - 1 if args.scale < 1 else size   # factorial: n-1 is ~n x less work
            else:
                size = max(1, int(size * args.scale))
        ref_out = None
        commands = {lang: build(bench, lang, tc[lang]) for lang in langs}
        if not all(commands.values()):
            return 1
        samples = {lang: [] for lang in langs}
        for i in range(args.runs):
            # Rotate the first runner to spread thermal and background load effects.
            offset = i % len(langs)
            for lang in langs[offset:] + langs[:offset]:
                dt, rss, cpu, out = run_once(commands[lang], size)
                if ref_out is None:
                    ref_out = out
                if not out.strip() or out != ref_out:
                    print("OUTPUT MISMATCH: %s/%s run %d vs %s run 1" %
                          (bench, lang, i + 1, langs[0]), file=sys.stderr)
                    return 1
                samples[lang].append({"wall_s": dt, "peak_rss_mib": rss, "cpu_s": cpu})
        rows = []
        for lang, runs in samples.items():
            times = [r["wall_s"] for r in runs]
            peaks = [r["peak_rss_mib"] for r in runs if r["peak_rss_mib"] is not None]
            cpus = [r["cpu_s"] for r in runs if r["cpu_s"] is not None]
            rows.append({"bench": bench, "lang": lang, "size": size, "best_s": round(min(times), 4),
                         "median_s": round(statistics.median(times), 4), "samples": runs,
                         "median_cpu_s": statistics.median(cpus) if cpus else None,
                         "peak_rss_mib": round(max(peaks), 1) if peaks else None})
        base = next((r["best_s"] for r in rows if r["lang"] == "c"), None)
        for r in rows:
            r["vs_c"] = round(r["best_s"] / base, 2) if base else None
        results.extend(rows)
        print("\n%s (n=%s)" % (bench, size))
        print("  %-6s %9s %9s %8s %10s" % ("lang", "best s", "median s", "x C", "RSS MiB"))
        for r in sorted(rows, key=lambda x: x["best_s"]):
            print("  %-6s %9.3f %9.3f %8s %10s" % (r["lang"], r["best_s"], r["median_s"],
                                                 "%.2f" % r["vs_c"] if r["vs_c"] else "-",
                                                 "%.1f" % r["peak_rss_mib"] if r["peak_rss_mib"] is not None else "-"))

    doc = {"bench": "cpu", "date": time.strftime("%Y-%m-%d"), "machine": info, "runs": args.runs,
           "toolchains": {l: version(l, tc[l]) for l in langs}, "results": results}
    if args.out:
        with open(args.out, "w", encoding="utf-8") as f:
            json.dump(doc, f, indent=1, ensure_ascii=False)
            f.write("\n")
        print("\nwrote " + args.out)
    if args.compare:
        with open(args.compare, encoding="utf-8") as f:
            old = json.load(f)
        prev = {(r["bench"], r["lang"]): r for r in old["results"]}
        for r in results:
            if r["lang"] != "zan":
                continue
            p = prev.get((r["bench"], "zan"))
            if not p or p["size"] != r["size"]:
                print("NO COMPARABLE BASELINE: " + r["bench"], file=sys.stderr)
                failed = True
            elif r["best_s"] > p["best_s"] * (1 + args.zan_slowdown):
                print("REGRESSION %s: zan %.3fs vs baseline %.3fs" % (r["bench"], r["best_s"], p["best_s"]), file=sys.stderr)
                failed = True
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
