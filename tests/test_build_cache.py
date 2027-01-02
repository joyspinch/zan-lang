"""Build cache (BuildCache.zan): pure-Zan LLVM backend object memoization regression.

Usage: python -I tests/test_build_cache.py --zanc <path> [--work <dir>]

Verifies that:
  1) Warm hit returns `build cache: object 1 hit/0 miss` and emits byte-identical objects.
  2) `ZAN_DUMP_OPT_IR` writes optimized LLVM IR cleanly.
  3) Flag edits (`-O1`) and source edits cause cache misses (`0 hit/1 miss`) instead of returning stale code.
  4) Corrupted cached object entries fail header verification and recompute cleanly (`0 hit/1 miss`).
  5) `--no-build-cache` and `ZAN_BUILD_CACHE=0` disable the build cache (`build cache: off`).
"""
import argparse
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

STAT = re.compile(r"build cache: object (\d+) hit/(\d+) miss")
SRC_A = """using System;
class Program {
    static int Add(int x, int y) { return x + y; }
    static int Main() {
        Console.WriteLine(Add(20, 22));
        return 0;
    }
}
"""
SRC_B = SRC_A.replace("Add(20, 22)", "Add(40, 2)")


def run_build(zanc, src, out_path, cache_dir, extra=(), env_extra=None):
    env = os.environ.copy()
    env.pop("ZAN_BUILD_CACHE", None)
    env.pop("ZAN_CACHE_DIR", None)
    env.pop("ZAN_DUMP_OPT_IR", None)
    if cache_dir is not None:
        env["ZAN_CACHE_DIR"] = str(cache_dir)
    if env_extra:
        env.update(env_extra)
    cmd = [str(zanc), str(src), "--auto-stdlib", "--time", *extra, "-o", str(out_path)]
    r = subprocess.run(cmd, env=env, capture_output=True, text=True, encoding="utf-8", errors="replace")
    err = r.stderr or ""
    if r.returncode != 0:
        raise RuntimeError(f"compile failed ({r.returncode}): {cmd}\n{r.stdout}\n{err}")
    m = STAT.search(err)
    stats = tuple(int(g) for g in m.groups()) if m else None
    return stats, ("build cache: off" in err), err


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--zanc", type=Path, required=True)
    ap.add_argument("--work", type=Path, default=Path("_build_cache_test"))
    args = ap.parse_args()

    zanc = args.zanc.resolve()
    work = args.work.resolve()
    shutil.rmtree(work, ignore_errors=True)
    work.mkdir(parents=True, exist_ok=True)

    src = work / "main.zan"
    cache = work / "cache"
    rt_cache = work / "rt-cache"
    opt_ir = work / "opt.ll"
    obj_ext = ".obj" if os.name == "nt" else ".o"
    obj1 = work / f"out1{obj_ext}"
    obj2 = work / f"out2{obj_ext}"
    exe = work / ("app.exe" if os.name == "nt" else "app")

    env_base = {"ZAN_RUNTIME_CACHE_DIR": str(rt_cache)}
    failures = []

    def check(cond, msg):
        if not cond:
            failures.append(msg)

    src.write_text(SRC_A, encoding="utf-8")

    # 1. Cold compile to object
    st, _, _ = run_build(zanc, src, obj1, cache, ("-c",), env_base)
    check(st == (0, 1), f"cold build expected (0, 1), got {st}")

    # 2. Warm hit -> byte-identical object
    st, _, _ = run_build(zanc, src, obj2, cache, ("-c",), env_base)
    check(st == (1, 0), f"warm hit expected (1, 0), got {st}")
    check(obj1.read_bytes() == obj2.read_bytes(), "warm hit must emit byte-identical object")

    # 3. ZAN_DUMP_OPT_IR disables cache ('off') so passes always run, then two full links hit warm
    env_ir = dict(env_base, ZAN_DUMP_OPT_IR=str(opt_ir))
    st, off, _ = run_build(zanc, src, exe, cache, (), env_ir)
    check(off and st is None, f"ZAN_DUMP_OPT_IR must bypass cache ('off'), got off={off} st={st}")
    check(opt_ir.exists() and opt_ir.stat().st_size > 200, "ZAN_DUMP_OPT_IR must write IR")

    st, _, _ = run_build(zanc, src, exe, cache, (), env_base)
    check(st == (0, 1), f"first cached full link expected (0, 1), got {st}")
    r_run = subprocess.run([str(exe)], capture_output=True, text=True)
    check(r_run.returncode == 0 and r_run.stdout.strip() == "42", f"unexpected app output: {r_run.stdout}")

    st, _, _ = run_build(zanc, src, exe, cache, (), env_base)
    check(st == (1, 0), f"second full link expected (1, 0), got {st}")

    # 4. -O1 misses cache
    st, _, _ = run_build(zanc, src, obj1, cache, ("-c", "-O1"), env_base)
    check(st == (0, 1), f"-O1 flag change must miss cache, got {st}")

    # 5. Source edit misses cache (including same-second same-byte-length edit)
    src.write_text(SRC_B, encoding="utf-8")
    st, _, _ = run_build(zanc, src, exe, cache, (), env_base)
    check(st == (0, 1), f"source edit must miss cache, got {st}")

    # 5b. Stage 3 whole-build dependency manifest short-circuit:
    #     - Second identical build hits manifest short-circuit & preserves --emit-deps.
    #     - Same-second same-byte-length edit invalidates manifest short-circuit.
    #     - ZAN_FRONTEND_CACHE=0 bypasses manifest short-circuit to Stage 1 object cache.
    deps1 = work / "deps1.txt"
    deps2 = work / "deps2.txt"
    st, _, err = run_build(zanc, src, exe, cache, ("--emit-deps", str(deps1)), env_base)
    check(st == (1, 0) and "(manifest short-circuit)" in err,
          f"expected Stage 3 manifest short-circuit hit, got st={st} err={err}")
    st, _, err = run_build(zanc, src, exe, cache, ("--emit-deps", str(deps2)), env_base)
    check(st == (1, 0) and "(manifest short-circuit)" in err,
          f"expected repeated Stage 3 manifest short-circuit hit, got st={st}")
    check(deps1.read_text(encoding="utf-8") == deps2.read_text(encoding="utf-8") and deps1.stat().st_size > 0,
          "Stage 3 manifest short-circuit must preserve --emit-deps output")

    src_same_len = SRC_B.replace("Add(40, 2)", "Add(41, 2)")
    check(len(src_same_len) == len(SRC_B), "test fixture must keep exact byte length")
    src.write_text(src_same_len, encoding="utf-8")
    st, _, _ = run_build(zanc, src, exe, cache, (), env_base)
    check(st == (0, 1), f"same-second same-length edit must invalidate Stage 3 manifest, got {st}")
    r_run2 = subprocess.run([str(exe)], capture_output=True, text=True)
    check(r_run2.returncode == 0 and r_run2.stdout.strip() == "43", f"expected 43 after edit, got {r_run2.stdout}")

    st, _, err = run_build(zanc, src, exe, cache, (), dict(env_base, ZAN_FRONTEND_CACHE="0"))
    check(st == (1, 0) and "(manifest short-circuit)" not in err,
          f"ZAN_FRONTEND_CACHE=0 must bypass Stage 3 manifest to object cache, got st={st} err={err}")

    # 6. Corrupt cache recovery
    corrupted = 0
    for f in cache.rglob("*"):
        if f.is_file():
            f.write_bytes(b"NOT_A_VALID_OBJECT_FILE")
            corrupted += 1
    check(corrupted > 0, "expected cached files to corrupt")
    st, _, _ = run_build(zanc, src, exe, cache, (), env_base)
    check(st == (0, 1), f"corrupt cache entry must trigger recompute (0, 1), got {st}")
    st, _, _ = run_build(zanc, src, exe, cache, (), env_base)
    check(st == (1, 0), f"repaired cache entry must hit on retry (1, 0), got {st}")

    # 7. --no-build-cache and ZAN_BUILD_CACHE=0 disable cache
    st, off, _ = run_build(zanc, src, obj1, cache, ("-c", "--no-build-cache"), env_base)
    check(off and st is None, f"--no-build-cache must report off, got off={off} st={st}")

    st, off, _ = run_build(zanc, src, obj1, cache, ("-c",), dict(env_base, ZAN_BUILD_CACHE="0"))
    check(off and st is None, f"ZAN_BUILD_CACHE=0 must report off, got off={off} st={st}")

    # 8. Stage 3.2 (AST cache) & Stage 3.3 (Header cache) via --check-only and 1-file edit
    fe_stat = re.compile(r"frontend cache: header (\d+) hit/(\d+) miss, ast (\d+) hit/(\d+) miss")
    fe_cache = work / "fe_cache"
    fe_dir = work / "fe_proj"
    fe_lib = fe_dir / "MyLib"
    fe_lib.mkdir(parents=True, exist_ok=True)
    fe_helper = fe_lib / "Helper.zan"
    fe_main = fe_dir / "Main.zan"
    fe_helper.write_text(
        "namespace MyLib;\npublic class Helper {\n    public static int Value() { return 100; }\n}\n",
        encoding="utf-8",
    )
    fe_pad = ("// ast cache threshold padding line 0123456789abcdef0123456789abcdef\n" * 400)
    fe_main.write_text(
        # The alias lives in Using.IntVal and must resolve across compiler processes.
        "using System;\nusing MyLib;\nusing CachedAlias = MyLib.Helper;\n"
        "class App {\n    CachedAlias? item;\n    static int Main() {\n"
        "#if EXTRA_ONE\n        Console.WriteLine(Helper.Value() + 1);\n"
        "#else\n        Console.WriteLine(Helper.Value());\n#endif\n        return 0;\n    }\n}\n"
        + fe_pad,
        encoding="utf-8",
    )

    def run_check(extra=(), env_extra=None):
        env = os.environ.copy()
        env.pop("ZAN_BUILD_CACHE", None)
        env.pop("ZAN_FRONTEND_CACHE", None)
        env["ZAN_CACHE_DIR"] = str(fe_cache)
        if env_extra:
            env.update(env_extra)
        cmd = [str(zanc), str(fe_main), "-I", str(fe_dir), "--auto-stdlib", "--check-only", "--time", *extra]
        r = subprocess.run(cmd, env=env, capture_output=True, text=True, encoding="utf-8", errors="replace")
        err = r.stderr or ""
        if r.returncode != 0:
            raise RuntimeError(f"check-only failed ({r.returncode}): {cmd}\n{r.stdout}\n{err}")
        m = fe_stat.search(err)
        return (tuple(int(g) for g in m.groups()) if m else None), err

    # 8a. Cold --check-only populates header + AST cache
    fst, ferr = run_check()
    check(fst is not None and fst[0] == 0 and fst[1] > 0 and fst[2] == 0 and fst[3] >= 2,
          f"cold frontend cache expected (0, >0, 0, >=2), got {fst}\n{ferr}")
    total_ast = fst[3] if fst else 0
    check(any((fe_cache / "frontend" / "ast").glob("*.zast")), "expected .zast files in frontend/ast")
    check(any((fe_cache / "frontend" / "headers").glob("*.zhdr")), "expected .zhdr files in frontend/headers")

    # 8b. Warm --check-only hits all cached headers and ASTs
    fst2, ferr2 = run_check()
    check(fst2 is not None and fst2[0] > 0 and fst2[1] == 0 and fst2[2] == total_ast and fst2[3] == 0,
          f"warm frontend cache expected (>0, 0, {total_ast}, 0), got {fst2}\n{ferr2}")

    # 8c. 1-file edit hits all unchanged ASTs and misses only the edited file
    fe_main.write_text(
        fe_main.read_text(encoding="utf-8").replace("Helper.Value()", "Helper.Value() + 7"),
        encoding="utf-8",
    )
    fst3, ferr3 = run_check()
    check(fst3 is not None and fst3[2] == total_ast - 1 and fst3[3] == 1,
          f"1-file edit expected ast ({total_ast - 1} hit, 1 miss), got {fst3}\n{ferr3}")

    # 8d. -D define change invalidates AST/header cache keys and produces expected runtime output
    fe_exe1 = work / ("fe_app1.exe" if os.name == "nt" else "fe_app1")
    fe_exe2 = work / ("fe_app2.exe" if os.name == "nt" else "fe_app2")
    run_build(zanc, fe_main, fe_exe1, fe_cache, ("-I", str(fe_dir)), env_base)
    r_fe1 = subprocess.run([str(fe_exe1)], capture_output=True, text=True)
    check(r_fe1.returncode == 0 and r_fe1.stdout.strip() == "107", f"expected 107, got {r_fe1.stdout}")

    run_build(zanc, fe_main, fe_exe2, fe_cache, ("-I", str(fe_dir), "-DEXTRA_ONE"), env_base)
    r_fe2 = subprocess.run([str(fe_exe2)], capture_output=True, text=True)
    check(r_fe2.returncode == 0 and r_fe2.stdout.strip() == "108", f"expected 108 with -DEXTRA_ONE, got {r_fe2.stdout}")

    # 8e. ZAN_FRONTEND_CACHE=0 disables frontend cache
    fst_off, ferr_off = run_check(env_extra={"ZAN_FRONTEND_CACHE": "0"})
    check(fst_off is None and "frontend cache:" not in ferr_off,
          f"ZAN_FRONTEND_CACHE=0 must disable frontend cache, got {fst_off}")

    # 8f. Corrupt .zast and .zhdr files recover cleanly
    for cf in (fe_cache / "frontend").rglob("*"):
        if cf.is_file():
            cf.write_bytes(b"CORRUPT_FRONTEND_CACHE")
    fst_rec, ferr_rec = run_check()
    check(fst_rec is not None and fst_rec[0] == 0 and fst_rec[2] == 0 and fst_rec[3] == total_ast,
          f"corrupt frontend cache must recover cleanly, got {fst_rec}\n{ferr_rec}")

    # Windows workers independently plan the same MIR. Overloads (notably get_Zero)
    # used to change owners after the first worker populated the shared layout.
    # Exercise that protocol even on fork hosts by invoking the worker directly.
    fixture = Path(__file__).resolve().parent / "conformance" / "perf_wave19_simd_dbl_str_dict_uni_sync_aes.zan"
    worker_output = work / "unit.exe"
    unit = Path(str(worker_output) + ".obj")
    key = Path(str(unit) + ".ukey")
    worker_flags = ("--target", "win-x64", "-O0", "--no-packages", "--check-leaks",
                    "--arc-guard", "--internal-codegen-unit=0/4")
    keys = []
    for _ in range(2):
        unit.unlink(missing_ok=True)
        key.unlink(missing_ok=True)
        run_build(zanc, fixture, worker_output, work / "worker-cache", worker_flags, env_base)
        check(unit.is_file() and unit.stat().st_size > 0, "missing worker object")
        keys.append(key.read_bytes())
    check(keys[0] and keys[0] == keys[1], "cold and warm workers disagree on unit ownership")

    bounds = fixture.parent.parent / "diag" / "static_bounds_oob.zan"
    _, _, diagnostics = run_build(zanc, bounds, worker_output, work / "worker-cache",
                                  (*worker_flags, "--no-strict-bounds"), env_base)
    check("S0204" not in diagnostics, "successful unit replayed parent bounds warnings")

    # A lock-only program pulls in sync tables but no scheduler. All Windows
    # shards must link even when the clock is only referenced by another unit.
    monitor = fixture.parent / "oom_monitor_fatal.zan"
    monitor_flags = ("--target", "win-x64", "--runtime-from-source", "--codegen-units=4")
    run_build(zanc, monitor, worker_output, work / "worker-cache", monitor_flags, env_base)
    check(worker_output.is_file(), "sharded Windows monitor failed to link")

    if failures:
        for msg in failures:
            print(f"FAIL: {msg}", file=sys.stderr)
        sys.exit(f"build cache: {len(failures)} check(s) failed")

    print("build cache memo: PASS")


if __name__ == "__main__":
    main()
