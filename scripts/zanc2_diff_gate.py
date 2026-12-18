#!/usr/bin/env python3
"""
Differential conformance gate comparing a reference compiler with a candidate.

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
    # Core expressions, primitives, numeric conversions & control flow (18)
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
    "switch_enum_exhaustiveness.zan",
    "cast_conversions.zan",
    "int_to_double.zan",
    "const_narrowing.zan",
    "ushr_operator.zan",
    "ternary_width.zan",
    "var_call_initializer.zan",
    # Enums & structs (6)
    "enum_switch.zan",
    "enum_negative_compare.zan",
    "enum_cast_paren_operand.zan",
    "struct_value_copy.zan",
    "struct_arc_lifetime.zan",
    "nested_struct_place.zan",
    # Classes, inheritance, virtual/abstract/interface dispatch, properties, indexers, statics & using (17)
    "class_fields_methods.zan",
    "constructor_chaining.zan",
    "static_methods.zan",
    "static_object_fields.zan",
    "static_inherited_field.zan",
    "static_property.zan",
    "property_accessors.zan",
    "bare_name_property.zan",
    "cs_b09_indexer.zan",
    "base_call.zan",
    "abstract_dispatch.zan",
    "interface_dispatch.zan",
    "interface_assignability.zan",
    "inherit_interface_layout.zan",
    "inherited_overload_chain.zan",
    "as_semantics.zan",
    "cs_b02_using.zan",
    # Generics, inference, constraints & variance (9)
    "generic_value_type_field.zan",
    "generic_ref_type_fields.zan",
    "generic_method_inference.zan",
    "generic_constraints.zan",
    "generic_deep_close.zan",
    "generic_dependent_list.zan",
    "generic_overload_return.zan",
    "generic_erased_context_value_field.zan",
    "cs_b13_variance.zan",
    # Lambdas, closures, delegates & method groups (8)
    "closure_nested_call.zan",
    "closure_captures_this.zan",
    "closure_arg_throw_release.zan",
    "delegate_field_call.zan",
    "delegate_var_overload.zan",
    "lambda_struct_return.zan",
    "lambda_param_shadows_field.zan",
    "tern_delegate_cast_lambda.zan",
    # Exceptions, try/catch/finally & unwind safety (9)
    "try_catch.zan",
    "exceptions_basic.zan",
    "exceptions_typed_catch.zan",
    "exception_rethrow.zan",
    "exception_finally_paths.zan",
    "exception_finally_managed_owner.zan",
    "exception_local_string_unwind.zan",
    "deep_try_finally_nesting.zan",
    "sync_catch_cleanup_finally.zan",
    # Parameters: ref / out / params / defaults (4)
    "default_parameters.zan",
    "out_param_field.zan",
    "ref_out_exact_types.zan",
    "params_variadic.zan",
    # Nullable references & null safety (5)
    "nullable_reference_types.zan",
    "null_forgiving.zan",
    "null_guard_chain3.zan",
    "null_overload_resolution.zan",
    "null_string_concat.zan",
    # Strings, interpolation (nested + format), arrays, List<T> & Dictionary<K,V> (19)
    "arrays.zan",
    "array_count.zan",
    "array_init_foreach.zan",
    "array_writeback.zan",
    "string_equals.zan",
    "string_ordering.zan",
    "string_escapes.zan",
    "string_concat_long_chain.zan",
    "string_builtins.zan",
    "string_indexof_start.zan",
    "string_compare_ordinal_sign.zan",
    "interp_nested.zan",
    "list_double.zan",
    "list_field_index.zan",
    "list_class.zan",
    "list_capacity_ctor.zan",
    "list_copy_ctor.zan",
    "dict_field_methods.zan",
    "dict_lazy_init.zan",
    # ARC ownership, borrowing & exception cleanup (10)
    "arc_deep_tree_drop.zan",
    "arc_chained_temp.zan",
    "arc_as_owned_operand.zan",
    "arc_assign_call_temp_receiver.zan",
    "arc_borrowed_leaf_nopin.zan",
    "arc_eh_concat_throw.zan",
    "arc_eh_concat_int_throw.zan",
    "arc_interface_receiver_throw.zan",
    "arc_local_alias_borrow.zan",
    "arc_throw_owned_arg.zan",
    # Async / await stackless MIR state machine (25)
    "async_await.zan",
    "async_csharp_task.zan",
    "async_valuetask.zan",
    "async_sync_fast_path.zan",
    "async_chain.zan",
    "async_delay.zan",
    "async_multi.zan",
    "async_nested_yield.zan",
    "async_var_locals_across_await.zan",
    "async_result_types.zan",
    "async_struct_return.zan",
    "async_this_field.zan",
    "async_static_field.zan",
    "async_try_catch.zan",
    "async_throw.zan",
    "async_await_in_catch.zan",
    "async_await_exception_finally.zan",
    "async_catch_rethrow.zan",
    "async_return_in_awaiting_finally.zan",
    "async_throw_across_frames.zan",
    "async_await_in_foreach.zan",
    "async_await_in_loop_cond.zan",
    "async_loop_continue.zan",
    "async_await_in_interpolation.zan",
    "async_main_spawn.zan",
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


# Per-case runtime environment, mirroring set_tests_properties(... ENVIRONMENT)
# in CMakeLists.txt. These cases are only deterministic on a single worker.
CASE_ENV = {
    "async_nested_yield.zan": {"ZAN_CO_WORKERS": "1"},
    "async_preempt_hotloop.zan": {"ZAN_CO_WORKERS": "1"},
    "async_sync_delay_timer.zan": {"ZAN_CO_WORKERS": "1"},
}


def run_cmd(cmd: List[str], timeout_s: float, env: Optional[dict] = None) -> Tuple[int, str, str, float]:
    t0 = time.perf_counter()
    try:
        proc = subprocess.run(
            cmd,
            env={**os.environ, **env} if env else None,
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


def ensure_runtime_obj(repo_root: Path, candidate: Path, rt_obj: Path) -> None:
    if rt_obj.is_file() and rt_obj.stat().st_size > 0:
        return
    rt_obj.parent.mkdir(parents=True, exist_ok=True)
    core_files = sorted(str(p) for p in (repo_root / "src" / "runtime" / "Core").glob("*.zan"))
    if not core_files:
        raise RuntimeError("No src/runtime/Core/*.zan files found")
    cmd = [str(candidate), *core_files, "-c", "-O2", "-o", str(rt_obj)]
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
    stdlib_args = ["--no-packages", "--auto-stdlib", "--stdlib-path", str(Path(__file__).resolve().parent.parent / "stdlib")]

    # Runtime unit digests include the compiler path. Sharing one directory
    # would invalidate the other compiler's objects on every switch.
    rc0_c, out0_c, err0_c, t0_ms = run_cmd(
        [str(zanc0), str(test_path), *stdlib_args, opt_flag, "-o", str(exe0)],
        timeout_s=60.0,
        env={"ZAN_RUNTIME_CACHE_DIR": str(work_dir / "runtime-z0")},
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

    rc2_c, out2_c, err2_c, t2_ms = run_cmd(
        [str(zanc2), str(test_path), *stdlib_args, "--runtime-obj", str(rt_obj), opt_flag, "-o", str(exe2)],
        timeout_s=60.0,
        env={"ZAN_RUNTIME_CACHE_DIR": str(work_dir / "runtime-z2")},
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
    case_env = CASE_ENV.get(test_path.name)
    rc0_r, out0_r, err0_r, _ = run_cmd([str(exe0)], timeout_s=15.0, env=case_env)
    rc2_r, out2_r, err2_r, _ = run_cmd([str(exe2)], timeout_s=15.0, env=case_env)

    if rc0_r == -999 or rc2_r == -999 or rc0_r != rc2_r or out0_r != out2_r:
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
    suffix = ".exe" if sys.platform == "win32" else ""
    parser = argparse.ArgumentParser(description="Compare a reference compiler and a self-hosted candidate")
    parser.add_argument("--zanc", "--zanc0", dest="zanc0", default=repo_root / "build" / f"zanc{suffix}")
    parser.add_argument("--zanc2", default=repo_root / "build" / f"zanc2_stage2{suffix}")
    parser.add_argument("--runtime-obj", default="")
    parser.add_argument("--work-dir", default=str(repo_root / "_scratch" / "p0c2_diff_gate"))
    parser.add_argument("--opt", default="-O2")
    parser.add_argument("--tests", default="", help="Comma-separated conformance filenames (default: curated 130-test suite)")
    parser.add_argument("--keep-artifacts", action="store_true")
    parser.add_argument("--report", default="", help="write the gate report to this file")
    args = parser.parse_args()

    zanc0 = Path(args.zanc0).resolve()
    zanc2 = Path(args.zanc2).resolve()
    work_dir = Path(args.work_dir).resolve()
    rt_obj = Path(args.runtime_obj).resolve() if args.runtime_obj else (work_dir / "zanrt_core.obj")
    conf_dir = repo_root / "tests" / "conformance"

    if not zanc0.is_file():
        print(f"ERROR: zanc0 not found: {zanc0}", file=sys.stderr)
        return 2
    if not zanc2.is_file():
        print(f"ERROR: zanc2 not found: {zanc2}", file=sys.stderr)
        return 2

    if work_dir.exists():
        shutil.rmtree(work_dir)
    work_dir.mkdir(parents=True, exist_ok=True)
    ensure_runtime_obj(repo_root, zanc2, rt_obj)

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
            print(f"ERROR: conformance test not found: {p}", file=sys.stderr)
            return 2
        test_paths.append(p)

    results: List[CaseResult] = []
    report_lines: List[str] = []
    print(f"Running differential gate: {len(test_paths)} conformance tests ({args.opt})")
    print(f"  zanc0: {zanc0}")
    print(f"  zanc2: {zanc2}")
    print("-" * 88)
    print(f"{'Test':<38} {'Status':<18} {'z0 (ms)':>9} {'z2 (ms)':>9} {'Ratio':>8}")
    print("-" * 88)

    report_lines.append(f"zanc2 differential gate")
    report_lines.append(f"  zanc0: {zanc0}")
    report_lines.append(f"  zanc2: {zanc2}")
    report_lines.append(f"  opt  : {args.opt}")
    report_lines.append(f"  cases: {len(test_paths)}")
    report_lines.append("")

    try:
        for tp in test_paths:
            res = run_single_test(tp, zanc0, zanc2, rt_obj, work_dir, args.opt)
            results.append(res)
            ratio = (res.zanc2_compile_ms / res.zanc0_compile_ms) if res.zanc0_compile_ms > 0 else 0.0
            line = (
                f"{res.name:<38} {res.status:<18} {res.zanc0_compile_ms:>9.1f} "
                f"{res.zanc2_compile_ms:>9.1f} {ratio:>7.2f}x"
            )
            print(line)
            report_lines.append(line)
            if res.detail:
                print(f"    -> {res.detail}")
                report_lines.append(f"    -> {res.detail}")
    finally:
        if not args.keep_artifacts and work_dir.exists():
            shutil.rmtree(work_dir, ignore_errors=True)

    passed = [r for r in results if r.status == "PASS"]
    failed = [r for r in results if r.status.startswith("FAIL")]
    skipped = [r for r in results if r.status.startswith("SKIP")]

    print("-" * 88)
    print(f"Summary: {len(passed)}/{len(results)} PASS, {len(failed)} FAIL, {len(skipped)} SKIP")
    report_lines.append("")
    report_lines.append(f"Summary: {len(passed)}/{len(results)} PASS, {len(failed)} FAIL, {len(skipped)} SKIP")
    if passed:
        z0_times = [r.zanc0_compile_ms for r in passed]
        z2_times = [r.zanc2_compile_ms for r in passed]
        latency = (
            f"Compile latency (PASS): "
            f"zanc0 median={statistics.median(z0_times):.1f}ms mean={statistics.mean(z0_times):.1f}ms | "
            f"zanc2 median={statistics.median(z2_times):.1f}ms mean={statistics.mean(z2_times):.1f}ms"
        )
        print(latency)
        report_lines.append(latency)

    if args.report:
        # The report path must stay OUTSIDE --work-dir: the gate wipes the work
        # dir when it finishes, so a report written inside it only survives by
        # accident of statement ordering.
        report_path = Path(args.report)
        report_path.parent.mkdir(parents=True, exist_ok=True)
        report_path.write_text("\n".join(report_lines) + "\n", encoding="utf-8")
        print(f"report: {report_path}")

    return 0 if passed and len(passed) == len(test_names) else 1


if __name__ == "__main__":
    sys.exit(main())
