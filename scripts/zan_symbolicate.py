#!/usr/bin/env python3
"""Offline crash stack symbolicator for Zan (`zan-crash-v1` JSON & text crash logs).

Phase 1.4 deliverable: resolves raw runtime PCs against a separate debug symbol bundle
(`.dSYM`, `.debug`, `.pdb`, or unstripped binary) using `image_base` for ASLR slide
adjustment on macOS (`atos`), Linux/POSIX (`llvm-symbolizer` / `addr2line`), and Windows.
"""

from __future__ import annotations

import argparse
import json
import os
import platform
import re
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Any


HEX_RE = re.compile(r"0x[0-9a-fA-F]+")


def parse_hex(val: Any) -> int | None:
    if isinstance(val, int):
        return val
    if not isinstance(val, str):
        return None
    s = val.strip()
    if not s:
        return None
    try:
        return int(s, 16) if s.lower().startswith("0x") else int(s, 10)
    except ValueError:
        return None


def resolve_dsym_dwarf(symbol_path: Path) -> Path:
    """If symbol_path is a macOS .dSYM bundle, locate the inner DWARF binary."""
    if symbol_path.is_dir() and symbol_path.suffix == ".dSYM":
        dwarf_dir = symbol_path / "Contents" / "Resources" / "DWARF"
        if dwarf_dir.is_dir():
            files = [p for p in dwarf_dir.iterdir() if p.is_file()]
            if files:
                return files[0]
    return symbol_path


def find_symbolizer_tool(preferred: str = "auto") -> tuple[str, str]:
    """Return (kind, executable_path) for the best available symbolizer."""
    sys_name = platform.system()
    if preferred != "auto":
        found = shutil.which(preferred)
        if not found:
            raise FileNotFoundError(f"Requested symbolizer not found in PATH: {preferred}")
        if "atos" in Path(found).name:
            return ("atos", found)
        if "llvm-symbolizer" in Path(found).name:
            return ("llvm-symbolizer", found)
        return ("addr2line", found)

    if sys_name == "Darwin":
        atos = shutil.which("atos")
        if atos:
            return ("atos", atos)
    for cand in ("llvm-symbolizer", "llvm-symbolizer-20", "llvm-symbolizer-19", "llvm-symbolizer-18"):
        p = shutil.which(cand)
        if p:
            return ("llvm-symbolizer", p)
    a2l = shutil.which("addr2line")
    if a2l:
        return ("addr2line", a2l)
    raise FileNotFoundError("No symbolizer found (tried atos, llvm-symbolizer, addr2line)")


def compute_relative_offset(pc: int, image_base: int | None) -> int:
    if image_base is not None and image_base > 0 and pc >= image_base:
        return pc - image_base
    return pc


def symbolicate_frames(
    frames: list[str],
    symbol_file: Path,
    image_base: int | None,
    tool_pref: str = "auto",
    arch: str | None = None,
) -> list[dict[str, Any]]:
    if not frames:
        return []
    target = resolve_dsym_dwarf(symbol_file)
    if not target.exists():
        raise FileNotFoundError(f"Symbol file not found: {symbol_file}")

    kind, exe = find_symbolizer_tool(tool_pref)
    parsed_pcs = [parse_hex(f) for f in frames]
    results: list[dict[str, Any]] = []

    if kind == "atos":
        valid_hex = [f"0x{pc:x}" for pc in parsed_pcs if pc is not None]
        if not valid_hex:
            return [{"raw": f, "resolved": f} for f in frames]
        cmd = [exe, "-o", str(target)]
        if arch:
            cmd.extend(["-arch", arch])
        if image_base is not None and image_base > 0:
            cmd.extend(["-l", f"0x{image_base:x}"])
        cmd.extend(valid_hex)
        proc = subprocess.run(cmd, capture_output=True, text=True, check=False)
        lines = proc.stdout.splitlines() if proc.returncode == 0 else []
        li = 0
        for raw, pc in zip(frames, parsed_pcs):
            if pc is None:
                results.append({"raw": raw, "offset": None, "resolved": raw})
                continue
            resolved = lines[li].strip() if li < len(lines) and lines[li].strip() else raw
            li += 1
            results.append({
                "raw": raw,
                "offset": f"0x{compute_relative_offset(pc, image_base):x}",
                "resolved": resolved,
            })
        return results

    if kind == "llvm-symbolizer":
        addrs = []
        for pc in parsed_pcs:
            if pc is not None:
                addrs.append(f"0x{compute_relative_offset(pc, image_base):x}")
        cmd = [exe, "--output-style=GNU", "--inlining=false", "-f", "-e", str(target)]
        proc = subprocess.run(cmd, input="\n".join(addrs) + "\n", capture_output=True, text=True, check=False)
        lines = proc.stdout.splitlines() if proc.returncode == 0 else []
        li = 0
        for raw, pc in zip(frames, parsed_pcs):
            if pc is None:
                results.append({"raw": raw, "offset": None, "resolved": raw})
                continue
            fn = lines[li].strip() if li < len(lines) else "??"
            loc = lines[li + 1].strip() if li + 1 < len(lines) else "??:0"
            li += 2
            results.append({
                "raw": raw,
                "offset": f"0x{compute_relative_offset(pc, image_base):x}",
                "function": fn,
                "location": loc,
                "resolved": f"{fn} at {loc}",
            })
        return results

    # addr2line fallback
    addrs = [f"0x{compute_relative_offset(pc, image_base):x}" for pc in parsed_pcs if pc is not None]
    cmd = [exe, "-f", "-C", "-e", str(target), *addrs]
    proc = subprocess.run(cmd, capture_output=True, text=True, check=False)
    lines = proc.stdout.splitlines() if proc.returncode == 0 else []
    li = 0
    for raw, pc in zip(frames, parsed_pcs):
        if pc is None:
            results.append({"raw": raw, "offset": None, "resolved": raw})
            continue
        fn = lines[li].strip() if li < len(lines) else "??"
        loc = lines[li + 1].strip() if li + 1 < len(lines) else "??:0"
        li += 2
        results.append({
            "raw": raw,
            "offset": f"0x{compute_relative_offset(pc, image_base):x}",
            "function": fn,
            "location": loc,
            "resolved": f"{fn} at {loc}",
        })
    return results


def load_crash_input(crash_path: Path) -> dict[str, Any]:
    text = crash_path.read_text(encoding="utf-8", errors="replace").strip()
    if text.startswith("{"):
        data = json.loads(text)
        return data
    # Plain text crash log fallback: extract `# 0x...` lines
    frames = []
    for line in text.splitlines():
        s = line.strip()
        if s.startswith("#"):
            m = HEX_RE.search(s)
            if m:
                frames.append(m.group(0))
    return {"schema": "zan-crash-text", "frames": frames}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Symbolicate Zan crash JSON/logs against separate debug symbols.")
    parser.add_argument("crash_file", type=Path, help="Path to zan-crash-v1 JSON or text crash log")
    parser.add_argument("-s", "--symbols", type=Path, required=True, help="Path to .dSYM, .debug, or unstripped binary")
    parser.add_argument("--image-base", type=str, default=None, help="Override runtime ASLR image_base (hex)")
    parser.add_argument("--tool", type=str, default="auto", help="Symbolizer tool (auto|atos|llvm-symbolizer|addr2line)")
    parser.add_argument("--arch", type=str, default=None, help="Optional architecture for atos (e.g. arm64, x86_64)")
    parser.add_argument("--json", action="store_true", dest="as_json", help="Emit structured JSON output")
    args = parser.parse_args(argv)

    crash = load_crash_input(args.crash_file)
    frames = crash.get("frames") or []
    image_base = parse_hex(args.image_base) if args.image_base else parse_hex(crash.get("image_base"))
    resolved = symbolicate_frames(frames, args.symbols, image_base, tool_pref=args.tool, arch=args.arch)

    if args.as_json:
        out = dict(crash)
        out["symbolicated_frames"] = resolved
        print(json.dumps(out, ensure_ascii=False, indent=2))
        return 0

    sig = crash.get("signal_name") or crash.get("kind") or "crash"
    ts = crash.get("timestamp_utc") or ""
    print(f"Zan Crash Symbolication ({sig}{', ' + ts if ts else ''})")
    if image_base is not None:
        print(f"  image_base: 0x{image_base:x}")
    for idx, item in enumerate(resolved):
        print(f"  #{idx:02d} {item['raw']} ({item.get('offset') or '-'}) -> {item['resolved']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
