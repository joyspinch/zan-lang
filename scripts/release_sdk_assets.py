"""Collect verified SDKs for a version tag or read a bootstrap compiler from one."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import tarfile
import zipfile

ROOT = Path(__file__).resolve().parents[1]
PLATFORMS = ("linux-x64", "linux-arm64", "macos-x64", "macos-arm64", "win-x64")


def filename(version, platform):
    if platform not in PLATFORMS or not re.fullmatch(r"[0-9A-Za-z][0-9A-Za-z.+-]*", version):
        raise ValueError("Invalid SDK version or platform")
    suffix = ".zip" if platform == "win-x64" else ".tar.gz"
    return f"zan-sdk-{version}-{platform}{suffix}"


def verify_checksum(archive, checksum):
    lines = checksum.read_text(encoding="ascii").splitlines()
    expected = [line[:64] for line in lines if line[64:] in ("  " + archive.name, " *" + archive.name)]
    digest = hashlib.sha256()
    with archive.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
    if expected != [digest.hexdigest()]:
        raise ValueError("Invalid, duplicate or missing checksum for " + archive.name)
    return f"{digest.hexdigest()}  {archive.name}\n"


def required_files(platform, packages):
    windows = platform == "win-x64"
    ext = ".exe" if windows else ""
    tools = ("zan", "zanc", "zan-pm", "zan-lsp", "zan-dap", "zanfmt", "zandoc", "zan-check", "llvm-ar", "ld.lld")
    llvm = "LLVM-C.dll" if windows else ("libLLVM.dylib" if platform.startswith("macos") else "libLLVM.so")
    return {
        "VERSION", "stdlib/System/IO/File.zan", "runtime/Core/CoreAbi.zan", "accel/HwCpu.zan",
        "templates/console/console-args/template.manifest", "examples/web_counter/Counter.zan",
        "bootstrap/compiler_sources.txt", "knowledge/symbols.json", "ai/AGENTS.md",
        f"tools/zan-mcp{ext}", f"toolchain/{llvm}",
        f"toolchain/runtime-bundles/{platform}/zan-runtime.sha256",
        *(f"toolchain/{tool}{ext}" for tool in tools),
        *(f"packages/{name}/zan.pkg" for name in packages),
    }


def inspect_archive(archive, required, seed=None):
    """Read only regular files at exact SDK paths. Never unpack archive-supplied paths."""
    root = archive.name.removesuffix(".tar.gz").removesuffix(".zip")
    missing = {root + "/" + name for name in required}
    seen = set()
    compiler = None

    def observe(name, read):
        nonlocal compiler
        if name in seen:
            raise ValueError("Duplicate SDK member: " + name)
        if name in missing:
            seen.add(name)
            missing.remove(name)
            if seed is not None:
                compiler = read()

    if archive.suffix == ".zip":
        with zipfile.ZipFile(archive) as bundle:
            for info in bundle.infolist():
                if not info.is_dir() and info.file_size and (info.external_attr >> 28) in (0, 8):
                    observe(info.filename, lambda: bundle.read(info))
    else:
        with tarfile.open(archive, "r|gz") as bundle:
            for info in bundle:
                if info.isfile() and info.size:
                    observe(info.name, lambda: bundle.extractfile(info).read())
    if missing:
        raise ValueError(f"{archive.name} missing {len(missing)} required SDK files including {min(missing)}")
    if seed is not None:
        seed.write_bytes(compiler)


def collect(directory, version, packages):
    lines = []
    for platform in PLATFORMS:
        name = filename(version, platform)
        archive = directory / ("zan-sdk-" + platform) / name
        lines.append(verify_checksum(archive, archive.with_name(name + ".sha256")))
        inspect_archive(archive, required_files(platform, packages))
    # Only move files after all platform checks succeed. The uploader sees no
    # unrelated downloads, compiler seeds or per-platform checksum sidecars.
    output = directory / "verified"
    output.mkdir()
    for platform in PLATFORMS:
        name = filename(version, platform)
        (directory / ("zan-sdk-" + platform) / name).rename(output / name)
    (output / "SHA256SUMS.txt").write_bytes("".join(lines).encode("ascii"))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--seed-platform", choices=PLATFORMS)
    parser.add_argument("--tag")
    args = parser.parse_args()
    if args.seed_platform:
        if not args.tag or not args.tag.startswith("v"):
            parser.error("versioned SDK bootstrap requires --tag v<version>")
        platform = args.seed_platform
        archive = args.directory / filename(args.tag[1:], platform)
        verify_checksum(archive, args.directory / "SHA256SUMS.txt")
        exe = "zanc.exe" if platform == "win-x64" else "zanc"
        inspect_archive(archive, {"toolchain/" + exe}, args.directory / exe)
    else:
        version = (ROOT / "VERSION").read_text().strip()
        lock = json.loads((ROOT / "tools/sdk_packages/zan.lock").read_text(encoding="utf-8-sig"))
        collect(args.directory, version, [item["name"] for item in lock["packages"]])


if __name__ == "__main__":
    main()
