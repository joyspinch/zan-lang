#!/usr/bin/env python3
"""Run the dedicated Production (--publish) conformance matrix.

Validates two disjoint sets from tests/production_conformance_matrix.json:
  1. valid  : compile & execute with `--publish --auto-stdlib`, verifying exit 0
              and exact stdout match against `tests/conformance/<name>.out`.
  2. reject : compile with `--publish --auto-stdlib --check-only`, verifying
              non-zero exit and that the expected strict diagnostic code appears.
"""

from __future__ import annotations

import argparse
import concurrent.futures
import json
import os
import pathlib
import platform
import shutil
import subprocess
import sys
import tempfile


def normalize_output(text: str) -> str:
    return text.replace("\r\n", "\n").rstrip("\n")


def run_valid_case(zanc: str, root: pathlib.Path, work: pathlib.Path, name: str) -> tuple[str, bool, str]:
    src = root / "tests" / "conformance" / f"{name}.zan"
    expected_path = root / "tests" / "conformance" / f"{name}.out"
    exe_ext = ".exe" if platform.system() == "Windows" else ""
    exe = work / f"prod_{name}{exe_ext}"

    comp = subprocess.run(
        [zanc, str(src), "--publish", "--auto-stdlib", "-o", str(exe)],
        capture_output=True,
        text=True,
        timeout=120,
    )
    if comp.returncode != 0:
        detail = (comp.stderr or comp.stdout).strip().splitlines()[:5]
        return (name, False, f"compile failed (rc={comp.returncode}): {' | '.join(detail)}")

    run = subprocess.run([str(exe)], capture_output=True, text=True, timeout=60)
    if run.returncode != 0:
        detail = (run.stderr or run.stdout).strip().splitlines()[:5]
        return (name, False, f"runtime failed (rc={run.returncode}): {' | '.join(detail)}")

    if expected_path.exists():
        expected = normalize_output(expected_path.read_text(encoding="utf-8"))
        actual = normalize_output(run.stdout)
        if actual != expected:
            return (name, False, f"stdout mismatch (got {len(actual)}B, expected {len(expected)}B)")

    return (name, True, "ok")


def run_reject_case(zanc: str, root: pathlib.Path, entry: dict) -> tuple[str, bool, str]:
    name = entry["name"]
    code = entry["code"]
    src = root / "tests" / "conformance" / f"{name}.zan"

    comp = subprocess.run(
        [zanc, str(src), "--publish", "--auto-stdlib", "--check-only"],
        capture_output=True,
        text=True,
        timeout=60,
    )
    combined = (comp.stderr or "") + "\n" + (comp.stdout or "")
    if comp.returncode == 0:
        return (name, False, f"expected rejection [{code}] under --publish, but compiled cleanly")
    if f"[{code}]" not in combined:
        first = [line.strip() for line in combined.splitlines() if "error:" in line][:3]
        return (name, False, f"expected [{code}], got: {' | '.join(first) or combined.strip()[:200]}")

    return (name, True, f"rejected [{code}]")


def main() -> int:
    ap = argparse.ArgumentParser(description="Run Production (--publish) conformance matrix.")
    ap.add_argument("--zanc", required=True, help="Path to zanc compiler executable")
    ap.add_argument("--root", default=".", help="Repository root directory")
    ap.add_argument("--matrix", default=None, help="Path to production_conformance_matrix.json")
    ap.add_argument("--work", default=None, help="Working directory for compiled binaries")
    ap.add_argument("--jobs", type=int, default=min(8, os.cpu_count() or 4))
    args = ap.parse_args()

    root = pathlib.Path(args.root).resolve()
    matrix_path = pathlib.Path(args.matrix) if args.matrix else (root / "tests" / "production_conformance_matrix.json")
    data = json.loads(matrix_path.read_text(encoding="utf-8"))

    valid_cases: list[str] = data["valid"]
    reject_cases: list[dict] = data["reject"]

    cleanup_work = False
    if args.work:
        work = pathlib.Path(args.work).resolve()
        work.mkdir(parents=True, exist_ok=True)
    else:
        work = pathlib.Path(tempfile.mkdtemp(prefix="zan_prod_matrix_"))
        cleanup_work = True

    try:
        valid_results = []
        reject_results = []
        with concurrent.futures.ThreadPoolExecutor(max_workers=args.jobs) as ex:
            valid_futs = [ex.submit(run_valid_case, args.zanc, root, work, name) for name in valid_cases]
            reject_futs = [ex.submit(run_reject_case, args.zanc, root, entry) for entry in reject_cases]
            for f in valid_futs:
                valid_results.append(f.result())
            for f in reject_futs:
                reject_results.append(f.result())

        valid_ok = sum(1 for _, ok, _ in valid_results if ok)
        reject_ok = sum(1 for _, ok, _ in reject_results if ok)
        total = len(valid_results) + len(reject_results)
        passed = valid_ok + reject_ok

        print(
            f"Production Conformance Matrix (--publish): {passed}/{total} passed "
            f"(valid runtime: {valid_ok}/{len(valid_results)}, "
            f"strict-diagnostic reject: {reject_ok}/{len(reject_results)})"
        )

        failures = [(k, n, m) for k, lst in [("valid", valid_results), ("reject", reject_results)] for n, ok, m in lst if not ok]
        if failures:
            for kind, name, msg in failures:
                print(f"  FAIL [{kind}] {name}: {msg}", file=sys.stderr)
            return 1
        return 0
    finally:
        if cleanup_work:
            shutil.rmtree(work, ignore_errors=True)


if __name__ == "__main__":
    raise SystemExit(main())
