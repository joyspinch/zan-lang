"""Link and run every manifest-backed package's production sources on the host."""

import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
import os
from pathlib import Path
import platform
import subprocess
import tempfile
import time


ROOT = Path(__file__).resolve().parents[1]
MARKER = "stage2-package-link-ok"
ENTRY = f'''using System;

class NativePackageAcceptance {{
    static void Main() {{
        Console.WriteLine("{MARKER}");
    }}
}}
'''
EXE_SUFFIX = ".exe" if os.name == "nt" else ""
LARGE_PACKAGE = 1000


def sha256(path):
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def native_inputs(zanc, runtime_dir):
    paths = [zanc, zanc.with_name("zan-mvc" + EXE_SUFFIX)]
    if core := os.environ.get("ZAN_RUNTIME_OBJ"):
        paths.append(Path(core).resolve())
    tools = {str(path): sha256(path) for path in paths if path.is_file()}
    runtime = None
    if runtime_dir is not None:
        files = {path.relative_to(runtime_dir).as_posix(): sha256(path)
                 for path in sorted(runtime_dir.rglob("*")) if path.is_file()}
        manifest = json.dumps(files, sort_keys=True, separators=(",", ":")).encode("utf-8")
        runtime = {"path": str(runtime_dir), "sha256": hashlib.sha256(manifest).hexdigest(), "files": files}
    return tools, runtime


def write_json(path, value):
    path.write_text(json.dumps(value, indent=2) + "\n", encoding="utf-8")


def git_revision():
    try:
        head = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True)
        changes = subprocess.check_output(
            ["git", "status", "--porcelain", "--untracked-files=no"], cwd=ROOT, text=True
        )
    except (OSError, subprocess.CalledProcessError):
        return None
    return {"sha": head.strip(), "tracked_changes": changes.splitlines()}


def run_step(report, name, argv, timeout, *, output=None, expected=None):
    command = [str(arg) for arg in argv]
    stdout_path = report / f"{name}.stdout.log"
    stderr_path = report / f"{name}.stderr.log"
    start = time.monotonic()
    with stdout_path.open("wb") as stdout, stderr_path.open("wb") as stderr:
        try:
            status = subprocess.run(
                command, cwd=ROOT, stdout=stdout, stderr=stderr, timeout=timeout
            ).returncode
            failure = f"exit {status}" if status else None
        except subprocess.TimeoutExpired:
            status, failure = None, f"timeout after {timeout}s"
        except OSError as error:
            status, failure = None, f"spawn failed: {error}"
    if failure is None and output is not None and (not output.is_file() or not output.stat().st_size):
        failure = "compiler did not produce a nonempty executable"
    if failure is None and expected is not None and stdout_path.read_bytes().splitlines() != [expected]:
        failure = f"expected stdout to contain one line: {expected.decode('ascii')}"
    result = {
        "command": command,
        "cwd": str(ROOT),
        "exit": status,
        "seconds": round(time.monotonic() - start, 2),
        "failure": failure,
        "stdout": stdout_path.name,
        "stderr": stderr_path.name,
    }
    write_json(report / f"{name}.json", result)
    return result


def sweep_package(package, zanc, entry, report, cases):
    manifest, count = package
    name = manifest.parent.name
    src = manifest.parent / "src"
    output = cases / (name + EXE_SUFFIX)
    record = {"package": name, "manifest": str(manifest), "sources": count, "link": None, "run": None}
    if count == 0:
        record["failure"] = f"no Zan sources under {src}"
    else:
        # Directory expansion in zanc keeps large SDKs below the Windows argument limit.
        record["link"] = run_step(
            report, f"{name}.link",
            [zanc, src, entry, "--auto-stdlib", "--stdlib-path", ROOT / "stdlib",
             "--pkg-dir", ROOT / "packages", "-O1", "-o", output],
            900 if count > LARGE_PACKAGE else 360, output=output,
        )
        if record["link"]["failure"] is None:
            record["run"] = run_step(report, f"{name}.run", [output], 20, expected=MARKER.encode("ascii"))
        record["failure"] = (record["run"] or record["link"])["failure"]
    write_json(report / f"{name}.json", record)
    status = f"FAIL: {record['failure']}" if record["failure"] else "PASS"
    print(f"{name}: {status} ({count} sources)", flush=True)
    return record


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--zanc", type=Path, required=True, help="host compiler (normally zanc2_stage2)")
    parser.add_argument("--out", type=Path, default=ROOT / "build/test-out/pkg-sweep",
                        help="parent directory for the run report")
    parser.add_argument("--package", action="append", default=[], help="manifest directory name, repeatable")
    parser.add_argument("--jobs", type=int, default=1, help="concurrent links for smaller packages")
    parser.add_argument("--runtime-dir", type=Path, help="native runtime directory to fingerprint")
    args = parser.parse_args()
    zanc = args.zanc.resolve()
    if not zanc.is_file():
        parser.error(f"compiler does not exist: {zanc}")
    if args.jobs < 1:
        parser.error("--jobs must be positive")
    runtime_dir = args.runtime_dir.resolve() if args.runtime_dir else None
    if runtime_dir is not None and not runtime_dir.is_dir():
        parser.error(f"runtime directory does not exist: {runtime_dir}")

    manifests = sorted((ROOT / "packages").glob("*/zan.pkg"))
    if not manifests:
        parser.error("no package manifests found")
    unknown = set(args.package) - {path.parent.name for path in manifests}
    if unknown:
        parser.error(f"unknown packages: {', '.join(sorted(unknown))}")
    packages = [
        (path, sum(p.is_file() for p in (path.parent / "src").rglob("*.zan")))
        for path in manifests if not args.package or path.parent.name in args.package
    ]
    args.out.mkdir(parents=True, exist_ok=True)
    report = Path(tempfile.mkdtemp(prefix="run-", dir=args.out.resolve()))
    entry = report / "entry.zan"
    entry.write_bytes(ENTRY.encode("utf-8"))
    tools, runtime = native_inputs(zanc, runtime_dir)
    summary = {
        "host": platform.platform(),
        "machine": platform.machine(),
        "source": git_revision(),
        "compiler": str(zanc),
        "tools_sha256": tools,
        "runtime_directory": runtime,
        "entry_sha256": sha256(entry),
        "native_environment": {key: os.environ[key] for key in (
            "ZAN_LLVM_LIB", "ZAN_CLANG", "ZAN_RUNTIME_OBJ", "ZAN_RUNTIME_SRC",
            "ZAN_RUNTIME_EXTRA_OBJS", "SDKROOT", "LIBRARY_PATH",
        ) if key in os.environ},
        "discovered_manifests": len(manifests),
        "selected_manifests": [str(path) for path, _ in packages],
    }
    write_json(report / "report.json", summary)
    print(f"Compiler SHA-256: {tools[str(zanc)]}\nEvidence: {report}", flush=True)

    # Avoid overlapping the largest SDKs, which each need the compiler's peak memory.
    smaller = [package for package in packages if package[1] <= LARGE_PACKAGE]
    larger = [package for package in packages if package[1] > LARGE_PACKAGE]
    cases_root = ROOT / "build/cases"
    cases_root.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="pkg-sweep-", dir=cases_root) as work:
        cases = Path(work)

        def sweep(package):
            return sweep_package(package, zanc, entry, report, cases)

        with ThreadPoolExecutor(max_workers=args.jobs) as pool:
            results = list(pool.map(sweep, smaller))
        results.extend(sweep(package) for package in larger)

    passed = sum(result["failure"] is None for result in results)
    final_tools, final_runtime = native_inputs(zanc, runtime_dir)
    changed_inputs = (tools, runtime) != (final_tools, final_runtime)
    if changed_inputs:
        summary["changed_native_inputs"] = {
            "tools_sha256": final_tools, "runtime_directory": final_runtime,
        }
        print("Compiler, generator or runtime changed during the sweep", flush=True)
    summary.update(passed=passed, failed=len(results) - passed,
                   packages=sorted(results, key=lambda result: result["package"]))
    write_json(report / "report.json", summary)
    print(f"{passed}/{len(results)} packages linked and ran", flush=True)
    return int(passed != len(results) or changed_inputs)


if __name__ == "__main__":
    raise SystemExit(main())
