"""Check the generated Ninja edges without touching any source timestamps."""

from pathlib import Path
import subprocess
import sys


def inputs(ninja, target):
    result = subprocess.check_output([ninja, "-t", "query", target], encoding="utf-8")
    before_outputs = result.partition("\n  outputs:")[0]
    return {Path(line.lstrip("| ")) for line in before_outputs.splitlines()
            if line.startswith("    ")}


def command_args(ninja, target):
    commands = subprocess.check_output([ninja, "-t", "commands", target], encoding="utf-8")
    command = commands.splitlines()[-1]
    # CMake wraps long Windows commands in a batch file and appends its hash.
    first = Path(command.split()[0].strip('"'))
    if first.suffix == ".bat":
        command = first.read_text(encoding="utf-8")
    return command.split()


def main(ninja, stage1, stage2, *tools):
    root = Path(__file__).resolve().parents[1]
    manifest = (root / "scripts/compiler_sources.txt").read_text(encoding="utf-8")
    sources = {root / "src" / (line.strip() + ".zan") for line in manifest.splitlines()
               if line.strip() and not line.lstrip().startswith("#")}
    # Compare edges from the same configuration. The working tree may already
    # contain new files that CONFIGURE_DEPENDS will pick up on the next build.
    stamp = inputs(ninja, "stdlib.stamp")
    stdlib = {path for path in stamp if root / "stdlib" in path.parents}
    if not sources or not stdlib or any(root / "packages" in p.parents for p in stamp):
        raise SystemExit("Expected compiler and stdlib inputs without external packages")

    cache = Path("CMakeCache.txt").read_text(encoding="utf-8")
    if "ZAN_BUILD_SDK:BOOL=OFF" in cache:
        for name in ("build.ninja", "CTestTestfile.cmake", "CMakeFiles/VerifyGlobs.cmake"):
            graph = Path(name).read_text(encoding="utf-8").replace("\\", "/")
            if root.as_posix() + "/packages/" in graph or "restore_sdk_packages.py" in graph:
                raise SystemExit(f"{name} requires SDK packages in a core build")

    runtime = {root / "src/runtime/timer/RtTimerMisc.zan", root / "src/accel/HwCpu.zan"}
    for target in (stage1, stage2, "zanc2_stage2.checked"):
        deps = inputs(ninja, target)
        missing = (sources | stdlib) - deps
        if target in (stage1, stage2):
            missing.update(runtime - deps)
        if missing:
            raise SystemExit(f"{target} missing {len(missing)} inputs including {min(missing)}")
        extra = {path for path in deps if root / "packages" in path.parents}
        if extra or Path("stdlib.stamp") in deps:
            raise SystemExit(f"{target} depends on {len(extra)} package files or the test stamp")
        if "--no-packages" not in command_args(ninja, target):
            raise SystemExit(f"{target} must disable automatic package discovery")

    core, = (p for p in inputs(ninja, stage2) if p.stem == "zanc2_zanrt_core")
    args = command_args(ninja, str(core))
    output = Path(args[args.index("-o") + 1].strip('"'))
    if output.name != f"{core.stem}.next{core.suffix}" or "install" not in args:
        raise SystemExit("Core must be compiled to a candidate and installed after success")

    for tool in tools:
        target = Path(tool).name
        if "promote" not in command_args(ninja, target):
            raise SystemExit(f"{target} must have its own incremental publication rule")


if __name__ == "__main__":
    main(*sys.argv[1:])
