"""Windows x64 COFF COMDAT regression for publish per-function sections & LLD GC.

Use --zanc --cc --llvm-tools --out <exe> --log <file>; CTest name:
conformance_shard_function_sections. Runs standalone (--no-stdlib) against
pure-Zan zanc2 so neither Stage0 zanc nor prebuilt zanc2_rt is required.
"""
import argparse
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

SOURCE = """class ShardGcProbe {
    public static int LiveOffset;
    public static int UnusedOffset;

    [Export]
    public static int ShardGc_Live(int value) {
        return value + 21 + ShardGcProbe.LiveOffset;
    }

    [Export]
    public static int ShardGc_Unused(int value) {
        return value + 5 + ShardGcProbe.UnusedOffset;
    }
}
"""


def run(cmd, env=None):
    merged_env = os.environ.copy()
    if env:
        merged_env.update(env)
    return subprocess.run(
        [str(x) for x in cmd],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        encoding="utf-8",
        errors="replace",
        env=merged_env,
        check=False,
    )


def require(cond, msg):
    if not cond:
        raise AssertionError(msg)


def nm_syms(nm, path):
    r = run([nm, "--defined-only", path])
    require(r.returncode == 0, f"llvm-nm {path.name} failed:\n{r.stderr}")
    return {m.group(1) for line in r.stdout.splitlines() if (m := re.search(r"\S+\s+\S+\s+(\S+)", line))}


def text_section_count(objdump, path):
    r = run([objdump, "-h", path])
    require(r.returncode == 0, f"llvm-objdump -h {path.name} failed:\n{r.stderr}")
    return sum(1 for line in r.stdout.splitlines() if re.search(r"\s\.text(\$\S+)?\s", line))


def parse_args():
    ap = argparse.ArgumentParser()
    for flag in ("zanc", "cc", "llvm-tools", "out", "log"):
        ap.add_argument(f"--{flag}", type=Path, required=True)
    return ap.parse_args()


def main():
    args = parse_args()
    zanc, cc = args.zanc.resolve(), args.cc.resolve()
    tools = args.llvm_tools.resolve()
    nm, objdump = tools / "llvm-nm.exe", tools / "llvm-objdump.exe"
    if not nm.exists():
        nm = tools / "llvm-nm"
    if not objdump.exists():
        objdump = tools / "llvm-objdump"

    lld = zanc.parent / "ld.lld.exe"
    crt = zanc.parent / "mingw" / "lib"
    crt_objs = [crt / "crt2.o", crt / "crtbegin.o", crt / "crtend.o"]
    for path in (zanc, cc, nm, objdump, lld, *crt_objs):
        require(path.exists(), f"missing required tool/CRT artifact: {path}")

    out = args.out.resolve()
    log_path = args.log.resolve()
    out.parent.mkdir(parents=True, exist_ok=True)
    log_path.parent.mkdir(parents=True, exist_ok=True)
    out.unlink(missing_ok=True)

    work = Path(tempfile.mkdtemp(prefix="shard-sections-", dir=out.parent))
    src = work / "probe.zan"
    obj = work / "probe.obj"
    c_src = work / "main.c"
    c_obj = work / "main.obj"
    src.write_text(SOURCE, encoding="utf-8")
    c_src.write_text("int ShardGc_Live(int value);\nint main(void) { return ShardGc_Live(21); }\n", encoding="utf-8")

    # Also test --publish full link failure retains object via ZAN_KEEP_FAILED_OBJ=1
    keep_probe_zan = work / "keep_probe.zan"
    keep_probe_exe = work / "keep_probe.exe"
    keep_probe_zan.write_text(
        "class P { [Export] public static int MissingCaller() { return ExtMissingSym(); } "
        "extern static int ExtMissingSym(); static int Main() { return MissingCaller(); } }\n",
        encoding="utf-8",
    )

    with open(log_path, "w", encoding="utf-8") as log:
        rc_z = run([zanc, src, "-c", "--publish", "--no-strict-null", "--no-strict-sendable", "--no-stdlib", "-o", obj])
        log.write(rc_z.stdout + rc_z.stderr)
        require(rc_z.returncode == 0 and obj.exists(), f"zanc compile failed:\n{rc_z.stderr}")

        sec_cnt = text_section_count(objdump, obj)
        obj_syms = nm_syms(nm, obj)
        require("ShardGc_Live" in obj_syms and "ShardGc_Unused" in obj_syms,
                f"expected both Live and Unused in {sorted(obj_syms)}")
        require(sec_cnt >= 3, f"expected per-function COFF COMDAT .text sections (>=3), got {sec_cnt}")

        rc_c = run([cc, "-target", "x86_64-w64-mingw32", "-ffunction-sections", "-c", c_src, "-o", c_obj])
        log.write(rc_c.stdout + rc_c.stderr)
        require(rc_c.returncode == 0 and c_obj.exists(), f"C main compile failed:\n{rc_c.stderr}")

        rc_ld = run([
            lld, "-m", "i386pep", "--gc-sections",
            "-o", out, crt / "crt2.o", crt / "crtbegin.o",
            obj, c_obj,
            f"-L{crt}", "-lmingw32", "-lmingwex", "-lmsvcrt", "-lkernel32", "-lgcc",
            crt / "crtend.o",
        ])
        log.write(rc_ld.stdout + rc_ld.stderr)
        require(rc_ld.returncode == 0 and out.exists(), f"lld --gc-sections failed:\n{rc_ld.stderr}")

        linked_syms = nm_syms(nm, out)
        require("ShardGc_Live" in linked_syms, f"GC must keep ShardGc_Live: {sorted(linked_syms)}")
        require("ShardGc_Unused" not in linked_syms, f"GC must strip ShardGc_Unused: {sorted(linked_syms)}")

        rc_run = run([out])
        require(rc_run.returncode == 42, f"linked executable returned {rc_run.returncode}, expected 42")

        rc_keep = run([zanc, keep_probe_zan, "--publish", "--no-strict-null", "--no-strict-sendable", "--no-stdlib", "-o", keep_probe_exe],
                      env={"ZAN_KEEP_FAILED_OBJ": "1"})
        log.write(rc_keep.stdout + rc_keep.stderr)
        require(rc_keep.returncode != 0, "keep_probe unexpectedly linked")
        require("failed-link object retained" in (rc_keep.stdout + rc_keep.stderr),
                "ZAN_KEEP_FAILED_OBJ=1 must report retained failed-link object")

        log.write(f"PASS: COFF COMDAT sections={sec_cnt}, GC kept Live & stripped Unused, exit=42\n")

    print(f"shard function sections: PASS; log={log_path}")


if __name__ == "__main__":
    try:
        main()
    except (AssertionError, OSError, subprocess.SubprocessError) as error:
        sys.exit(f"shard function sections: FAIL: {error}")
