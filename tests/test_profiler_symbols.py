#!/usr/bin/env python3
"""Phase 4.4 contract test:
1. Hot ARC atomic-counter profiling (--arc-profile / --no-arc-profile,
   ZAN_ARC_PROFILE, ZAN_ARC_PROFILE_OUT, ArcDiagnostics.DumpProfile/ResetProfile,
   and arc_profile_enabled / total_atomic_rc_ops in zan-arc-snapshot-v1).
2. Native profiler flamegraph symbol mapping on --publish --split-debug builds:
   - macOS: Mach-O UUID parity between stripped binary & .dSYM, stripped symbol check,
     static DWARF line mapping via atos, live ASLR backtrace() stack symbolization via
     atos -l <image_base>, and optional live /usr/bin/sample check when permitted.
   - Linux: .debug sidecar resolves hot Zan functions via llvm-symbolizer / addr2line.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path


ARC_PROF_SRC = """\
using System;
using System.Collections.Generic;
using System.Diagnostics;

namespace ProfTest;

class Node {
    public int Id;
    public string Label;
    public Node(int id, string label) {
        this.Id = id;
        this.Label = label;
    }
}

class Program {
    [NoInline]
    static int TouchObjects(int n) {
        List<Node> items = new List<Node>();
        int sum = 0;
        for (int i = 0; i < n; i = i + 1) {
            string s = "item_" + i.ToString();
            Node nd = new Node(i, s);
            items.Add(nd);
            int[] arr = new int[4];
            arr[0] = i;
            arr[1] = i + 1;
            int[] arrAlias = arr;
            sum = sum + arrAlias[0] + nd.Label.Length;
        }
        return sum;
    }

    static int Main(string[] args) {
        string snapPath = args.Length > 0 ? args[0] : "";
        string profPath = args.Length > 1 ? args[1] : "";
        string resetProfPath = args.Length > 2 ? args[2] : "";

        int acc = TouchObjects(40);
        if (snapPath.Length > 0) {
            ArcDiagnostics.DumpSnapshot(snapPath, false);
        }
        if (profPath.Length > 0) {
            ArcDiagnostics.DumpProfile(profPath);
        }
        ArcDiagnostics.ResetProfile();
        if (resetProfPath.Length > 0) {
            ArcDiagnostics.DumpProfile(resetProfPath);
        }
        int acc2 = TouchObjects(10);
        Console.WriteLine("OK:" + (acc + acc2).ToString());
        return 0;
    }
}
"""

FLAMEGRAPH_SRC_MACOS = """\
using System;
using System.Runtime.InteropServices;

namespace FlameTest;

class Program {
    [DllImport("c", EntryPoint = "backtrace")]
    static extern int Backtrace(nint buf, int size);

    [DllImport("c", EntryPoint = "_dyld_get_image_header")]
    static extern nint DyldImageHeader(uint idx);

    static bool s_dumped = false;

    [NoInline]
    static void CaptureLiveStack() {
        if (s_dumped) return;
        s_dumped = true;
        nint imgBase = DyldImageHeader(0U);
        Console.WriteLine("IMAGE_BASE:" + ((ulong)imgBase).ToString());
        nint[] frames = new nint[16];
        int n = Backtrace(NativeMemory.AddressOf(ref frames[0]), 16);
        for (int i = 0; i < n; i = i + 1) {
            Console.WriteLine("FRAME:" + ((ulong)frames[i]).ToString());
        }
    }

    [NoInline]
    static long HotLeafCompute(long seed, int rounds) {
        CaptureLiveStack();
        long x = seed;
        for (int i = 0; i < rounds; i = i + 1) {
            x = (x * 6364136223846793005L + 1442695040888963407L) ^ (x >> 17);
        }
        return x;
    }

    [NoInline]
    static long HotMidPipeline(int outer, int inner) {
        long acc = 123456789L;
        for (int i = 0; i < outer; i = i + 1) {
            acc = acc ^ HotLeafCompute(acc + (long)i, inner);
        }
        return acc;
    }

    static int Main(string[] args) {
        int outer = 80;
        if (args.Length > 0 && args[0] == "quick") {
            outer = 10;
        }
        long res = HotMidPipeline(outer, 20000);
        Console.WriteLine("FLAME:" + res.ToString());
        return 0;
    }
}
"""

FLAMEGRAPH_SRC_LINUX = """\
using System;

namespace FlameTest;

class Program {
    [NoInline]
    static long HotLeafCompute(long seed, int rounds) {
        long x = seed;
        for (int i = 0; i < rounds; i = i + 1) {
            x = (x * 6364136223846793005L + 1442695040888963407L) ^ (x >> 17);
        }
        return x;
    }

    [NoInline]
    static long HotMidPipeline(int outer, int inner) {
        long acc = 123456789L;
        for (int i = 0; i < outer; i = i + 1) {
            acc = acc ^ HotLeafCompute(acc + (long)i, inner);
        }
        return acc;
    }

    static int Main(string[] args) {
        long res = HotMidPipeline(10, 20000);
        Console.WriteLine("FLAME:" + res.ToString());
        return 0;
    }
}
"""


def run_cmd(cmd: list[str], env: dict[str, str] | None = None, timeout: int = 180) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        cmd,
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=timeout,
    )


def test_arc_profile(zanc: Path, work: Path) -> None:
    src = work / "arc_prof_case.zan"
    src.write_text(ARC_PROF_SRC, encoding="utf-8")

    # 1. Build with --arc-profile --check-leaks
    exe_prof = work / ("arc_prof_on" + (".exe" if os.name == "nt" else ""))
    cp = run_cmd([str(zanc), str(src), "--auto-stdlib", "--arc-profile", "--check-leaks", "-o", str(exe_prof)])
    if cp.returncode != 0:
        raise AssertionError(f"compile --arc-profile failed:\nSTDOUT:\n{cp.stdout}\nSTDERR:\n{cp.stderr}")

    snap_json = work / "snap.json"
    prof_json = work / "prof.json"
    reset_json = work / "prof_reset.json"
    atexit_json = work / "prof_atexit.json"

    env = os.environ.copy()
    env["ZAN_ARC_PROFILE_OUT"] = str(atexit_json)
    env["ZAN_LEAK_LOG"] = ""
    run = run_cmd([str(exe_prof), str(snap_json), str(prof_json), str(reset_json)], env=env)
    if run.returncode != 0:
        raise AssertionError(f"run --arc-profile failed (rc={run.returncode}):\n{run.stdout}\n{run.stderr}")
    if "memory leak detected" in run.stdout or "memory leak detected" in run.stderr:
        raise AssertionError(f"unexpected ARC leak in --arc-profile test:\n{run.stdout}\n{run.stderr}")
    if "OK:" not in run.stdout:
        raise AssertionError(f"missing OK output:\n{run.stdout}")

    snap = json.loads(snap_json.read_text(encoding="utf-8"))
    if snap.get("schema") != "zan-arc-snapshot-v1":
        raise AssertionError(f"unexpected snapshot schema: {snap}")
    if snap.get("arc_profile_enabled") is not True:
        raise AssertionError(f"expected arc_profile_enabled=true in snapshot: {snap}")
    if int(snap.get("total_atomic_rc_ops", 0)) <= 0:
        raise AssertionError(f"expected total_atomic_rc_ops > 0 in snapshot: {snap}")

    prof = json.loads(prof_json.read_text(encoding="utf-8"))
    if prof.get("schema") != "zan-arc-profile-v1":
        raise AssertionError(f"unexpected profile schema: {prof}")
    if prof.get("enabled") is not True:
        raise AssertionError(f"expected enabled=true in profile: {prof}")
    if int(prof.get("obj_alloc", 0)) < 40:
        raise AssertionError(f"expected obj_alloc >= 40, got: {prof}")
    if int(prof.get("obj_free", 0)) < 40:
        raise AssertionError(f"expected obj_free >= 40, got: {prof}")
    if int(prof.get("total_atomic_rc_ops", 0)) <= 0:
        raise AssertionError(f"expected total_atomic_rc_ops > 0, got: {prof}")
    if int(prof.get("str_atomic_retain", 0)) + int(prof.get("str_atomic_release", 0)) <= 0:
        raise AssertionError(f"expected non-zero string RC ops, got: {prof}")
    if int(prof.get("arr_atomic_retain", 0)) + int(prof.get("arr_atomic_release", 0)) <= 0:
        raise AssertionError(f"expected non-zero array RC ops, got: {prof}")

    reset_prof = json.loads(reset_json.read_text(encoding="utf-8"))
    if int(reset_prof.get("obj_alloc", -1)) != 0 or int(reset_prof.get("obj_free", -1)) != 0:
        raise AssertionError(f"ResetProfile did not zero obj counters: {reset_prof}")

    if not atexit_json.exists():
        raise AssertionError("ZAN_ARC_PROFILE_OUT file was not written on exit")
    atexit_prof = json.loads(atexit_json.read_text(encoding="utf-8"))
    if atexit_prof.get("schema") != "zan-arc-profile-v1" or int(atexit_prof.get("obj_alloc", 0)) < 10:
        raise AssertionError(f"unexpected atexit profile JSON: {atexit_prof}")

    # 2. Verify ZAN_ARC_PROFILE=0 suppresses atexit dump
    suppressed_json = work / "prof_suppressed.json"
    env_sup = os.environ.copy()
    env_sup["ZAN_ARC_PROFILE"] = "0"
    env_sup["ZAN_ARC_PROFILE_OUT"] = str(suppressed_json)
    env_sup["ZAN_LEAK_LOG"] = ""
    run_sup = run_cmd([str(exe_prof)], env=env_sup)
    if run_sup.returncode != 0:
        raise AssertionError(f"run with ZAN_ARC_PROFILE=0 failed: {run_sup.stderr}")
    if suppressed_json.exists():
        raise AssertionError("ZAN_ARC_PROFILE=0 did not suppress atexit profile dump")

    # 3. Build WITHOUT --arc-profile and verify zero-overhead disabled state
    exe_off = work / ("arc_prof_off" + (".exe" if os.name == "nt" else ""))
    cp_off = run_cmd([str(zanc), str(src), "--auto-stdlib", "--no-arc-profile", "-o", str(exe_off)])
    if cp_off.returncode != 0:
        raise AssertionError(f"compile --no-arc-profile failed:\n{cp_off.stdout}\n{cp_off.stderr}")

    off_prof_json = work / "prof_off.json"
    run_off = run_cmd([str(exe_off), "", str(off_prof_json), ""])
    if run_off.returncode != 0:
        raise AssertionError(f"run --no-arc-profile failed: {run_off.stderr}")
    off_prof = json.loads(off_prof_json.read_text(encoding="utf-8"))
    if off_prof.get("enabled") is not False:
        raise AssertionError(f"expected enabled=false when --arc-profile is off: {off_prof}")
    if int(off_prof.get("total_atomic_rc_ops", -1)) != 0 or int(off_prof.get("obj_alloc", -1)) != 0:
        raise AssertionError(f"expected zero counters when --arc-profile is off: {off_prof}")


def test_profiler_symbols_macos(zanc: Path, work: Path) -> None:
    src = work / "flame_case.zan"
    src.write_text(FLAMEGRAPH_SRC_MACOS, encoding="utf-8")

    exe = work / "flame_pub"
    cp = run_cmd([str(zanc), str(src), "--auto-stdlib", "--publish", "--split-debug", "-o", str(exe)])
    if cp.returncode != 0:
        raise AssertionError(f"compile --publish --split-debug failed:\n{cp.stdout}\n{cp.stderr}")

    dsym_dir = Path(str(exe) + ".dSYM")
    dsym_dwarf = dsym_dir / "Contents" / "Resources" / "DWARF" / exe.name
    if not dsym_dwarf.is_file():
        raise AssertionError(f"missing .dSYM DWARF binary at {dsym_dwarf}")

    # 1. Verify Instruments/dSYM UUID parity between stripped binary and .dSYM
    dwarfdump_bin = shutil.which("dwarfdump") or "/usr/bin/dwarfdump"
    if Path(dwarfdump_bin).exists():
        u_exe = run_cmd([dwarfdump_bin, "--uuid", str(exe)])
        u_dsym = run_cmd([dwarfdump_bin, "--uuid", str(dsym_dwarf)])
        m_exe = re.search(r"UUID:\s+([0-9A-Fa-f-]+)", u_exe.stdout)
        m_dsym = re.search(r"UUID:\s+([0-9A-Fa-f-]+)", u_dsym.stdout)
        if not m_exe or not m_dsym or m_exe.group(1) != m_dsym.group(1):
            raise AssertionError(f"Mach-O UUID mismatch: exe={u_exe.stdout!r} dsym={u_dsym.stdout!r}")

    # 2. Verify stripped binary omits internal Zan symbols while .dSYM keeps them
    nm_bin = shutil.which("nm") or "/usr/bin/nm"
    atos_bin = shutil.which("atos") or "/usr/bin/atos"
    nm_stripped = run_cmd([nm_bin, str(exe)])
    if "HotLeafCompute" in nm_stripped.stdout:
        raise AssertionError("expected HotLeafCompute to be stripped from --publish --split-debug binary")

    nm_out = run_cmd([nm_bin, str(dsym_dwarf)])
    if nm_out.returncode != 0:
        raise AssertionError(f"nm on dSYM failed: {nm_out.stderr}")

    hot_addrs: dict[str, str] = {}
    for line in nm_out.stdout.splitlines():
        parts = line.split()
        if len(parts) >= 3 and parts[1] in ("T", "t"):
            addr, sym = parts[0], parts[2]
            if "HotLeafCompute" in sym:
                hot_addrs["HotLeafCompute"] = "0x" + addr
            elif "HotMidPipeline" in sym:
                hot_addrs["HotMidPipeline"] = "0x" + addr

    if "HotLeafCompute" not in hot_addrs or "HotMidPipeline" not in hot_addrs:
        raise AssertionError(f"Hot Zan functions missing from dSYM symbol table: found={hot_addrs}")

    for fn_name, addr in hot_addrs.items():
        atos_cp = run_cmd([atos_bin, "-o", str(dsym_dwarf), addr])
        if atos_cp.returncode != 0:
            raise AssertionError(f"atos failed for {fn_name} ({addr}): {atos_cp.stderr}")
        out = atos_cp.stdout.strip()
        if fn_name not in out or "flame_case.zan:" not in out:
            raise AssertionError(f"atos did not map {fn_name} ({addr}) to flame_case.zan:line -> {out!r}")

    # 3. Run the stripped binary and symbolize its live ASLR call stack via atos -l <image_base>
    run_cp = run_cmd([str(exe)], timeout=60)
    if run_cp.returncode != 0 or "FLAME:" not in run_cp.stdout:
        raise AssertionError(f"flame_pub failed (rc={run_cp.returncode}):\n{run_cp.stdout}\n{run_cp.stderr}")

    img_base: str | None = None
    live_pcs: list[str] = []
    for line in run_cp.stdout.splitlines():
        if line.startswith("IMAGE_BASE:"):
            img_base = hex(int(line.split(":", 1)[1].strip()))
        elif line.startswith("FRAME:"):
            pc_val = int(line.split(":", 1)[1].strip())
            if pc_val > 0:
                live_pcs.append(hex(pc_val))

    if not img_base or len(live_pcs) < 3:
        raise AssertionError(f"missing live stack capture from flame_pub:\n{run_cp.stdout}")

    atos_live = run_cmd([atos_bin, "-o", str(dsym_dwarf), "-l", img_base] + live_pcs)
    if atos_live.returncode != 0:
        raise AssertionError(f"atos on live ASLR stack failed: {atos_live.stderr}")
    if "HotLeafCompute" not in atos_live.stdout or "HotMidPipeline" not in atos_live.stdout:
        raise AssertionError(
            f"live ASLR stack did not symbolize both HotLeafCompute and HotMidPipeline:\n"
            f"image_base={img_base} pcs={live_pcs}\natos:\n{atos_live.stdout}"
        )
    if "flame_case.zan:" not in atos_live.stdout:
        raise AssertionError(f"live ASLR stack missing flame_case.zan:line mapping:\n{atos_live.stdout}")

    # 4. Bonus: when /usr/bin/sample has task_for_pid permission (unsandboxed host/CI),
    # also confirm live external sampling works against the stripped binary.
    sample_bin = shutil.which("sample") or "/usr/bin/sample"
    if Path(sample_bin).exists():
        sample_out = work / "sample_trace.txt"
        proc = subprocess.Popen(
            [str(exe)],
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            encoding="utf-8",
            errors="replace",
        )
        try:
            time.sleep(0.02)
            samp_cp = run_cmd([sample_bin, str(proc.pid), "1", "1", "-file", str(sample_out)], timeout=20)
            proc.communicate(timeout=20)
        finally:
            if proc.poll() is None:
                proc.kill()
                proc.wait()
        if samp_cp.returncode == 0 and sample_out.is_file():
            trace = sample_out.read_text(encoding="utf-8", errors="replace")
            if exe.name not in trace:
                raise AssertionError(f"/usr/bin/sample trace did not mention {exe.name}")


def test_profiler_symbols_linux(zanc: Path, work: Path) -> None:
    src = work / "flame_case.zan"
    src.write_text(FLAMEGRAPH_SRC_LINUX, encoding="utf-8")

    exe = work / "flame_pub"
    cp = run_cmd([str(zanc), str(src), "--auto-stdlib", "--publish", "--split-debug", "-o", str(exe)])
    if cp.returncode != 0:
        raise AssertionError(f"compile --publish --split-debug failed:\n{cp.stdout}\n{cp.stderr}")

    debug_file = Path(str(exe) + ".debug")
    if not debug_file.is_file():
        raise AssertionError(f"missing .debug sidecar at {debug_file}")

    run = run_cmd([str(exe)])
    if run.returncode != 0 or "FLAME:" not in run.stdout:
        raise AssertionError(f"flame_pub run failed: {run.stdout}\n{run.stderr}")

    nm_bin = shutil.which("nm") or shutil.which("llvm-nm")
    sym_bin = shutil.which("llvm-symbolizer") or shutil.which("addr2line")
    if not nm_bin or not sym_bin:
        return
    nm_out = run_cmd([nm_bin, str(debug_file)])
    hot_addr = None
    for line in nm_out.stdout.splitlines():
        parts = line.split()
        if len(parts) >= 3 and "HotLeafCompute" in parts[2]:
            hot_addr = "0x" + parts[0]
            break
    if not hot_addr:
        raise AssertionError("HotLeafCompute missing from .debug symbol table")
    if "llvm-symbolizer" in sym_bin:
        sym_cp = run_cmd([sym_bin, "-e", str(debug_file), hot_addr])
    else:
        sym_cp = run_cmd([sym_bin, "-f", "-e", str(debug_file), hot_addr])
    if "flame_case.zan:" not in sym_cp.stdout:
        raise AssertionError(f"symbolizer did not resolve {hot_addr} to flame_case.zan:line:\n{sym_cp.stdout}")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--zanc", required=True)
    parser.add_argument("--work", required=True)
    args = parser.parse_args()

    zanc = Path(args.zanc).resolve()
    work = Path(args.work).resolve()
    if work.exists():
        shutil.rmtree(work)
    work.mkdir(parents=True, exist_ok=True)

    test_arc_profile(zanc, work)
    if sys.platform == "darwin":
        test_profiler_symbols_macos(zanc, work)
    elif sys.platform.startswith("linux"):
        test_profiler_symbols_linux(zanc, work)

    print("profiler_symbols: ALL PASSED")
    return 0


if __name__ == "__main__":
    sys.exit(main())
