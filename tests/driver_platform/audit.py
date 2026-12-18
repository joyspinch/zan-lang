"""Opt-in cross-link and package audit. See docs/DRIVER_PLATFORM_AUDIT.md."""
import argparse
from io import BytesIO
import os
from pathlib import Path
import subprocess
import tempfile
from zipfile import BadZipFile, ZipFile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
TARGETS = (
    "win-x64", "win-arm64", "linux-x64", "linux-arm64", "linux-x64-musl",
    "linux-arm64-musl", "macos-x64", "macos-arm64", "android-x64", "android-arm64",
    "ios-arm64", "ohos-x64", "ohos-arm64", "wasm32",
)
PROBES = ("Gui", "Media", "Sql", "Lua")


def package_issues(output, rid, probe, log):
    if not output.is_file() or not output.stat().st_size:
        return ["missing output"]
    if output.suffix not in (".apk", ".hap", ".ipa"):
        if probe == "Lua" and rid != "wasm32":
            patterns = {"win": "lua*.dll", "macos": "liblua*.dylib", "linux": "liblua*.so*"}
            pattern = patterns[rid.split("-")[0]]
            if not any(output.parent.glob(pattern)):
                return ["no bundled Lua runtime"]
        if rid.startswith("win-"):
            dll = {"Sql": "libsqlite3-0.dll", "Web": "WebView2Loader.dll"}.get(probe)
            if dll and not (output.parent / dll).is_file():
                return [f"missing {dll}"]
        return []
    abi = "arm64-v8a" if rid.endswith("-arm64") else "x86_64"
    try:
        with ZipFile(output) as package:
            entries = {e.filename for e in package.infolist() if e.file_size}
    except BadZipFile:
        return ["invalid ZIP"]
    issues = []
    if output.suffix == ".apk":
        required = ["AndroidManifest.xml", "classes.dex", f"lib/{abi}/libmain.so"]
        if probe == "Sql":
            required.append(f"lib/{abi}/libsqlite3.so")
        if probe == "Cipher":
            required.append(f"lib/{abi}/libe_sqlcipher.so")
            if f"lib/{abi}/libsqlite3.so" in entries:
                issues.append("unexpected ordinary SQLite payload")
        if probe == "Lua" and not any(p.startswith(f"lib/{abi}/liblua") for p in entries):
            issues.append("no bundled Lua runtime")
    elif output.suffix == ".hap":
        required = ["ets/modules.abc", f"libs/{abi}/libentry.so"]
        if "is unsigned" in log:
            issues.append("unsigned HAP")
    else:
        app = f"Payload/{output.stem}.app"
        required = [f"{app}/Info.plist", f"{app}/{output.stem}"]
    return issues + [f"missing {path}" for path in required if path not in entries]


def stage_sqlcipher(archive, rid, dest):
    """Use SQLitePCLRaw's Android AAR (direct or inside its NuGet package)."""
    abi = "arm64-v8a" if rid.endswith("-arm64") else "x86_64"
    member = f"jni/{abi}/libe_sqlcipher.so"
    with ZipFile(archive) as package:
        if member in package.namelist():
            data = package.read(member)
        else:
            aar, = [name for name in package.namelist() if name.endswith(".aar")]
            with ZipFile(BytesIO(package.read(aar))) as nested:
                data = nested.read(member)
    dest.mkdir()
    # Link by DllImport name, package by the provider's ELF SONAME.
    (dest / "libe_sqlcipher.so").write_bytes(data)
    os.link(dest / "libe_sqlcipher.so", dest / "libsqlite3.so")
    (dest / "sqlite3.bundle").write_text("libe_sqlcipher.so\n", encoding="ascii")


def check(zanc, folder, rid, probe, sqlcipher=None):
    # Isolate companion DLLs even when two RIDs use the same filename.
    work = folder / rid / probe
    work.mkdir(parents=True)
    ext = {"win": "exe", "android": "apk", "ios": "ipa", "ohos": "hap",
           "wasm32": "wasm"}.get(rid.split("-")[0], "bin")
    output = work / f"{probe}Audit.{ext}"
    cmd = [zanc, HERE / f"{probe}Audit.zan", "--auto-stdlib", "--pkg-dir",
           ROOT / "packages", "--target", rid]
    if probe == "Cipher":
        stage_sqlcipher(sqlcipher, rid, work / "provider")
        cmd += ["--driver-dir", work / "provider"]
    if ext == "apk":
        cmd += ["--emit-apk", output, "--apk-package", "dev.zan.driveraudit." + probe.lower(),
                "--apk-label", probe + "Audit", "-o", work / "app.so"]
    else:
        cmd += ["-o", output]
    result = subprocess.run(cmd, cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    log = result.stdout.decode("utf-8", errors="replace")
    (work / "build.log").write_text(log, encoding="utf-8")
    if result.returncode:
        reason = next((s for s in log.splitlines() if "error:" in s), f"exit {result.returncode}")
        return "FAIL " + reason
    issues = package_issues(output, rid, probe, log)
    return "GAP " + ", ".join(issues) if issues else "BUILT"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--targets", nargs="+", choices=TARGETS, default=TARGETS)
    parser.add_argument("--probes", nargs="+", choices=PROBES + ("Web", "Device", "Cipher"), default=PROBES)
    parser.add_argument("--sqlcipher", type=Path, help="SQLitePCLRaw.lib.e_sqlcipher.android .aar or .nupkg")
    parser.add_argument("--zanc", type=Path,
                        default=ROOT / "build" / ("zanc.exe" if os.name == "nt" else "zanc"))
    args = parser.parse_args()
    if not args.zanc.is_file():
        parser.error(f"compiler not found: {args.zanc}")
    if "Cipher" in args.probes:
        if not args.sqlcipher or not args.sqlcipher.is_file() or any(not t.startswith("android-") for t in args.targets):
            parser.error("Cipher requires Android --targets and a local --sqlcipher archive")
    scratch = ROOT / "_scratch"
    scratch.mkdir(exist_ok=True)
    folder = Path(tempfile.mkdtemp(prefix="driver-audit-", dir=scratch))
    print(f"Artifacts and logs: {folder}", flush=True)
    failures = 0
    for rid in dict.fromkeys(args.targets):
        for probe in dict.fromkeys(args.probes):
            status = check(args.zanc.resolve(), folder, rid, probe, args.sqlcipher)
            print(f"{rid:18} {probe:6} {status}", flush=True)
            failures += status != "BUILT"
    return int(failures != 0)


if __name__ == "__main__":
    raise SystemExit(main())
