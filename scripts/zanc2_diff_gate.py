#!/usr/bin/env python3
"""
Differential conformance gate comparing Stage-0 `build/zanc.exe` vs pure-Zan Stage-2 `zanc2`.

For each selected test in `tests/conformance/*.zan`, compiles and executes with both compilers,
verifies identical `(exit_code, stdout)`, and reports compile latency comparison.
"""

from __future__ import annotations

import argparse
import os
import shutil
import statistics
import subprocess
import sys
import time
from dataclasses import dataclass
from pathlib import Path
from typing import List, Optional, Tuple


DEFAULT_CURATED_TESTS: List[str] = [
    # Core expressions, primitives, numeric conversions & control flow
    "arithmetic.zan",
    "bool_logic.zan",
    "comparison.zan",
    "compound_assign.zan",
    "while_loop.zan",
    "do_while_break_continue.zan",
    "for_init_multi_declarator.zan",
    "for_init_reuse_local.zan",
    "recursion.zan",
    "switch_break_in_loop.zan",
    "switch_case_fallthrough.zan",
    "cast_conversions.zan",
    "int_to_double.zan",
    "const_narrowing.zan",
    "default_parameters.zan",
    # Enums & structs
    "enum_switch.zan",
    "enum_negative_compare.zan",
    "struct_value_copy.zan",
    "struct_arc_lifetime.zan",
    # Classes, inheritance, virtual/abstract/interface dispatch, properties & statics
    "class_fields_methods.zan",
    "static_methods.zan",
    "static_object_fields.zan",
    "static_property.zan",
    "property_accessors.zan",
    "base_call.zan",
    "abstract_dispatch.zan",
    "interface_dispatch.zan",
    "inherit_interface_layout.zan",
    "as_semantics.zan",
    # Generics
    "generic_value_type_field.zan",
    "generic_ref_type_fields.zan",
    # Closures & lambdas
    "closure_nested_call.zan",
    "closure_captures_this.zan",
    # Exceptions & try/catch
    "try_catch.zan",
    "exceptions_basic.zan",
    "exceptions_typed_catch.zan",
    # Ref / out parameters
    "out_param_field.zan",
    "ref_out_exact_types.zan",
    # Strings, arrays, lists, dictionaries & ARC
    "arrays.zan",
    "array_count.zan",
    "array_init_foreach.zan",
    "array_writeback.zan",
    "string_equals.zan",
    "string_ordering.zan",
    "string_escapes.zan",
    "string_concat_long_chain.zan",
    "list_double.zan",
    "list_field_index.zan",
    "dict_field_methods.zan",
    "arc_deep_tree_drop.zan",
    "arc_chained_temp.zan",
]


@dataclass
class CaseResult:
    name: str
    status: str
    zanc0_compile_ms: float
    zanc2_compile_ms: float
    zanc0_rc: Optional[int]
    zanc2_rc: Optional[int]
    detail: str = ""


def run_cmd(cmd: List[str], timeout_s: float) -> Tuple[int, str, str, float]:
    t0 = time.perf_counter()
    try:
        proc = subprocess.run(
            cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            timeout=timeout_s,
            check=False,
        )
        elapsed_ms = (time.perf_counter() - t0) * 1000.0
        out = proc.stdout.decode("utf-8", errors="replace").replace("\r\n", "\n")
        err = proc.stderr.decode("utf-8", errors="replace").replace("\r\n", "\n")
        return proc.returncode, out, err, elapsed_ms
    except subprocess.TimeoutExpired:
        elapsed_ms = (time.perf_counter() - t0) * 1000.0
        return -999, "", f"timeout after {timeout_s:.1f}s", elapsed_ms


def ensure_runtime_obj(repo_root: Path, zanc0: Path, rt_obj: Path) -> None:
    if rt_obj.is_file() and rt_obj.stat().st_size > 0:
        return
    rt_obj.parent.mkdir(parents=True, exist_ok=True)
    core_files = sorted(str(p) for p in (repo_root / "src" / "runtime" / "Core").glob("*.zan"))
    if not core_files:
        raise RuntimeError("No src/runtime/Core/*.zan files found")
    cmd = [str(zanc0), *core_files, "-c", "-O2", "-o", str(rt_obj)]
    rc, out, err, ms = run_cmd(cmd, 60.0)
    if rc != 0 or not rt_obj.is_file():
        raise RuntimeError(f"Failed to build runtime obj ({rc}): {out}\n{err}")
    print(f"[setup] built runtime obj {rt_obj} in {ms:.1f} ms")


def run_single_test(
    test_path: Path,
    zanc0: Path,
    zanc2: Path,
    rt_obj: Path,
    work_dir: Path,
    opt_flag: str,
) -> CaseResult:
    stem = test_path.stem
    exe0 = work_dir / f"{stem}_z0.exe"
    exe2 = work_dir / f"{stem}_z2.exe"

    # Compile with Stage-0 zanc
    rc0_c, out0_c, err0_c, t0_ms = run_cmd(
        [str(zanc0), str(test_path), "--auto-stdlib", opt_flag, "-o", str(exe0)],
        timeout_s=60.0,
    )
    if rc0_c != 0 or not exe0.is_file():
        snippet = (err0_c or out0_c).strip().splitlines()[:4]
        return CaseResult(
            name=test_path.name,
            status="SKIP_ZANC0_COMPILE",
            zanc0_compile_ms=t0_ms,
            zanc2_compile_ms=0.0,
            zanc0_rc=None,
            zanc2_rc=None,
            detail=" | ".join(snippet),
        )

    # Compile with pure-Zan Stage-2 zanc2
    rc2_c, out2_c, err2_c, t2_ms = run_cmd(
        [str(zanc2), str(test_path), "--runtime-obj", str(rt_obj), opt_flag, "-o", str(exe2)],
        timeout_s=60.0,
    )
    if rc2_c != 0 or not exe2.is_file():
        snippet = (err2_c or out2_c).strip().splitlines()[:6]
        return CaseResult(
            name=test_path.name,
            status="FAIL_ZANC2_COMPILE",
            zanc0_compile_ms=t0_ms,
            zanc2_compile_ms=t2_ms,
            zanc0_rc=None,
            zanc2_rc=None,
            detail=" | ".join(snippet),
        )

    # Execute both binaries
    rc0_r, out0_r, err0_r, _ = run_cmd([str(exe0)], timeout_s=15.0)
    rc2_r, out2_r, err2_r, _ = run_cmd([str(exe2)], timeout_s=15.0)

    if rc0_r != rc2_r or out0_r != out2_r:
        detail = f"rc: z0={rc0_r} vs z2={rc2_r}"
        if out0_r != out2_r:
            detail += f" | stdout z0={out0_r[:120]!r} vs z2={out2_r[:120]!r}"
        if err2_r.strip():
            detail += f" | z2_err={err2_r.strip()[:120]!r}"
        return CaseResult(
            name=test_path.name,
            status="FAIL_DIFF",
            zanc0_compile_ms=t0_ms,
            zanc2_compile_ms=t2_ms,
            zanc0_rc=rc0_r,
            zanc2_rc=rc2_r,
            detail=detail,
        )

    return CaseResult(
        name=test_path.name,
        status="PASS",
        zanc0_compile_ms=t0_ms,
        zanc2_compile_ms=t2_ms,
        zanc0_rc=rc0_r,
        zanc2_rc=rc2_r,
    )


def main() -> int:
    repo_root = Path(__file__).resolve().parent.parent
    parser = argparse.ArgumentParser(description="Differential gate: build/zanc.exe vs zanc2")
    parser.add_argument("--zanc0", default=str(repo_root / "build" / "zanc.exe"))
    parser.add_argument("--zanc2", default=str(repo_root / "_scratch" / "p0c1_zanc2.exe"))
    parser.add_argument("--runtime-obj", default=str(repo_root / "_scratch" / "p0c1_zanrt_core.obj"))
    parser.add_argument("--work-dir", default=str(repo_root / "_scratch" / "p0c1_diff_gate"))
    parser.add_argument("--opt", default="-O2")
    parser.add_argument("--tests", default="", help="Comma-separated conformance filenames (default: curated 49-test suite)")
    parser.add_argument("--keep-artifacts", action="store_true")
    args = parser.parse_args()

    zanc0 = Path(args.zanc0).resolve()
    zanc2 = Path(args.zanc2).resolve()
    rt_obj = Path(args.runtime_obj).resolve()
    work_dir = Path(args.work_dir).resolve()
    conf_dir = repo_root / "tests" / "conformance"

    if not zanc0.is_file():
        print(f"ERROR: zanc0 not found: {zanc0}", file=sys.stderr)
        return 2
    if not zanc2.is_file():
        print(f"ERROR: zanc2 not found: {zanc2}", file=sys.stderr)
        return 2

    ensure_runtime_obj(repo_root, zanc0, rt_obj)

    if args.tests.strip():
        test_names = [t.strip() for t in args.tests.split(",") if t.strip()]
    else:
        test_names = list(DEFAULT_CURATED_TESTS)

    test_paths: List[Path] = []
    for name in test_names:
        p = Path(name)
        if not p.is_absolute():
            p = conf_dir / name
        if not p.is_file():
            print(f"WARNING: conformance test not found, skipping: {p}", file=sys.stderr)
            continue
        test_paths.append(p)

    if work_dir.exists():
        shutil.rmtree(work_dir)
    work_dir.mkdir(parents=True, exist_ok=True)

    results: List[CaseResult] = []
    print(f"Running differential gate: {len(test_paths)} conformance tests ({args.opt})")
    print(f"  zanc0: {zanc0}")
    print(f"  zanc2: {zanc2}")
    print("-" * 88)
    print(f"{'Test':<38} {'Status':<18} {'z0 (ms)':>9} {'z2 (ms)':>9} {'Ratio':>8}")
    print("-" * 88)

    try:
        for tp in test_paths:
            res = run_single_test(tp, zanc0, zanc2, rt_obj, work_dir, args.opt)
            results.append(res)
            ratio = (res.zanc2_compile_ms / res.zanc0_compile_ms) if res.zanc0_compile_ms > 0 else 0.0
            print(
                f"{res.name:<38} {res.status:<18} {res.zanc0_compile_ms:>9.1f} {res.zanc2_compile_ms:>9.1f} {ratio:>7.2f}x"
            )
            if res.detail:
                print(f"    -> {res.detail}")
    finally:
        if not args.keep_artifacts and work_dir.exists():
            shutil.rmtree(work_dir, ignore_errors=True)

    passed = [r for r in results if r.status == "PASS"]
    failed = [r for r in results if r.status.startswith("FAIL")]
    skipped = [r for r in results if r.status.startswith("SKIP")]

    print("-" * 88)
    print(f"Summary: {len(passed)}/{len(results)} PASS, {len(failed)} FAIL, {len(skipped)} SKIP")
    if passed:
        z0_times = [r.zanc0_compile_ms for r in passed]
        z2_times = [r.zanc2_compile_ms for r in passed]
        print(
            f"Compile latency (PASS): "
            f"zanc0 median={statistics.median(z0_times):.1f}ms mean={statistics.mean(z0_times):.1f}ms | "
            f"zanc2 median={statistics.median(z2_times):.1f}ms mean={statistics.mean(z2_times):.1f}ms"
        )

    return 0 if not failed and len(passed) > 0 else 1


if __name__ == "__main__":
    sys.exit(main())
