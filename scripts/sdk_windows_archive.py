#!/usr/bin/env python3
"""Package sealed Windows x64 SDKs and explicitly accept local bootstrap candidates."""
import argparse
from contextlib import ExitStack
import hashlib
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import sys
import tempfile
import uuid
import zipfile

# Resolve the repository helper even when invoked with python -I.
sys.path.insert(0, str(Path(__file__).resolve().parent))
import sdk_stage_manifest as stage
from zanc2_fixedpoint import normalize


MANIFEST = "sdk-manifest.json"
RECEIPT = "sdk-consumption.json"
CANDIDATE = "sdk-bootstrap-candidate.json"
BOOTSTRAP_RECEIPT = "sdk-bootstrap-acceptance.json"
WINDOWS_DEVICES = re.compile(r"(?:CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|(?:COM|LPT)[0-9¹²³])", re.I)


def archive_name(archive, manifest, *, candidate=False):
    name = archive.stem
    prefix = "zan-sdk-candidate-" if candidate else "zan-sdk-"
    match = re.fullmatch(prefix + r"([0-9A-Za-z][0-9A-Za-z.+-]*)-win-x64[.]zip", archive.name)
    if not match or match[1] != manifest.get("version"):
        raise ValueError("Windows SDK archive name must match the manifest version: " + archive.name)
    return name


def candidate_inventory(sdk):
    for name in (MANIFEST, RECEIPT, BOOTSTRAP_RECEIPT):
        if (sdk / name).exists():
            raise ValueError("Unexpected metadata in local SDK candidate: " + name)
    files = [row for row in stage.inventory(sdk) if row["path"] != CANDIDATE]
    return {"phase": "local-bootstrap-candidate", "version": (sdk / "VERSION").read_text(
        encoding="utf-8-sig").strip(), "files": files}


def verify_candidate(sdk):
    expected = stage.load(sdk / CANDIDATE)
    if expected != candidate_inventory(sdk):
        raise ValueError("Windows SDK candidate payload changed, missing or unlisted files present")
    stage.verify_gallery(sdk)
    return expected


def member_names(manifest, root, metadata=MANIFEST):
    payload = [metadata, *(row["path"] for row in manifest["files"])]
    seen = {}
    files = set()
    for name in payload:
        if (name.casefold() in {RECEIPT, BOOTSTRAP_RECEIPT} or
                (name.casefold() in {MANIFEST, CANDIDATE} and name != metadata) or
                stage.safe_relative(name) != name):
            raise ValueError("Invalid Windows SDK path: " + name)
        parts = name.split("/")
        for part in parts:
            if (part.endswith((".", " ")) or re.search(r'[\x00-\x1f<>"|?*]', part)
                    or WINDOWS_DEVICES.fullmatch(part.split(".", 1)[0].rstrip())):
                raise ValueError("Invalid Windows SDK path: " + name)
        for depth in range(1, len(parts) + 1):
            prefix = "/".join(parts[:depth])
            folded = prefix.casefold()
            is_file = depth == len(parts)
            previous = seen.setdefault(folded, (prefix, is_file))
            if previous != (prefix, is_file) or (is_file and name in files):
                raise ValueError("Conflicting Windows SDK paths: " + name)
        files.add(name)
    return {f"{root}/{name}": name for name in sorted(files)}


def checksum_file(archive):
    return archive.with_suffix(".zip.sha256")


def checksum_line(archive, record):
    return f"{record['sha256']}  {archive.name}"


def write_archive(sdk, archive, *, candidate=False):
    manifest = verify_candidate(sdk) if candidate else stage.verify_sdk(sdk)
    metadata = CANDIDATE if candidate else MANIFEST
    members = member_names(manifest, archive_name(archive, manifest, candidate=candidate), metadata)
    if archive.resolve().is_relative_to(sdk.resolve()):
        raise ValueError("Windows SDK archive must be outside the SDK directory")
    archive.parent.mkdir(parents=True, exist_ok=True)
    with ExitStack() as cleanup:
        with archive.open("xb") as stream:
            cleanup.callback(archive.unlink)
            with zipfile.ZipFile(stream, "w", compression=zipfile.ZIP_DEFLATED) as bundle:
                for member, relative in members.items():
                    bundle.write(sdk / relative, member)
        record = stage.identity.required_identity(archive)
        checksum = checksum_file(archive)
        with checksum.open("xb") as stream:
            cleanup.callback(checksum.unlink)
            stream.write((checksum_line(archive, record) + "\n").encode("ascii"))
        cleanup.pop_all()


def extract_archive(sdk, archive, destination, *, candidate=False):
    manifest = verify_candidate(sdk) if candidate else stage.verify_sdk(sdk)
    metadata = CANDIDATE if candidate else MANIFEST
    root = archive_name(archive, manifest, candidate=candidate)
    members = member_names(manifest, root, metadata)
    record = stage.identity.required_identity(archive)
    if checksum_file(archive).read_text(encoding="ascii").strip() != checksum_line(archive, record):
        raise ValueError("Windows SDK archive checksum mismatch: " + archive.name)
    extracted = destination / root
    extracted.mkdir()
    with zipfile.ZipFile(archive) as bundle:
        entries = bundle.infolist()
        if len(entries) != len(members) or {entry.orig_filename for entry in entries} != members.keys():
            raise ValueError("Windows SDK ZIP entries differ from the staged manifest")
        sizes = {row["path"]: row["size"] for row in manifest["files"]}
        sizes[metadata] = (sdk / metadata).stat().st_size
        for entry in entries:
            relative = members[entry.filename]
            file_type = stat.S_IFMT(entry.external_attr >> 16)
            if file_type not in (0, stat.S_IFREG) or entry.file_size != sizes[relative]:
                raise ValueError("Invalid Windows SDK ZIP entry: " + entry.filename)
            target = extracted / relative
            target.parent.mkdir(parents=True, exist_ok=True)
            with bundle.open(entry) as source, target.open("xb") as output:
                shutil.copyfileobj(source, output)
    if (extracted / metadata).read_bytes() != (sdk / metadata).read_bytes():
        raise ValueError("Windows SDK ZIP manifest differs from the staged manifest")
    return extracted, record


def consume_archive(sdk, archive, output):
    cmake = shutil.which("cmake")
    if not cmake:
        raise ValueError("SDK template acceptance requires CMake")
    output.mkdir(parents=True)
    system = Path(os.environ["SystemRoot"])
    temp = output / "tmp"
    temp.mkdir()
    env = {"SystemRoot": str(system), "TEMP": str(temp), "TMP": str(temp),
           "PATH": os.pathsep.join((str(system / "System32"), str(system), str(Path(cmake).parent)))}
    acceptance = output / "acceptance"
    with tempfile.TemporaryDirectory(prefix="extract-", dir=output) as destination:
        extracted, record = extract_archive(sdk, archive, Path(destination))
        command = [sys.executable, "-I", "-B", str(Path(stage.__file__).resolve()),
                   "consume", "--sdk", str(extracted), "--output", str(acceptance)]
        subprocess.run(command, check=True, env=env, cwd=output)
        receipt = stage.load(extracted / RECEIPT)
    if stage.identity.required_identity(archive) != record:
        raise ValueError("Windows SDK archive changed during consumption")
    receipt.update(phase="archive-consumed", archive=record)
    stage.identity.atomic_json(output / RECEIPT, receipt)


def bootstrap_candidate(sdk, output):
    toolchain = sdk / "toolchain"
    bootstrap = sdk / "bootstrap"
    core_sources = sorted((bootstrap / "runtime/Core").glob("*.zan"))
    entries = (bootstrap / "compiler_sources.txt").read_text(encoding="utf-8").splitlines()
    sources = [bootstrap / stage.safe_relative(line.strip() + ".zan")
               for line in entries if line.strip() and not line.lstrip().startswith("#")]
    if not core_sources or not sources or len(set(sources)) != len(sources) or any(not p.is_file() for p in sources):
        raise ValueError("Incomplete Windows SDK compiler or Core bootstrap sources")
    default = toolchain / "zanc.exe"
    seed = toolchain / "zanc-selfhost.exe"
    llvm = toolchain / "LLVM-C.dll"
    crypto = toolchain / "zanc2_rt/libzancrypto.a"
    inputs = {name: stage.identity.required_identity(path) for name, path in (
        ("default_compiler", default), ("seed", seed), ("llvm_backend", llvm), ("crypto_archive", crypto))}
    if any(not row["size"] for row in inputs.values()):
        raise ValueError("Empty Windows SDK bootstrap input")
    if (toolchain / "zanc-seed.exe").exists():
        raise ValueError("Windows SDK bootstrap candidate must keep Stage0 as the default compiler")

    system = Path(os.environ["SystemRoot"])
    env = {"SystemRoot": str(system), "PATH": os.pathsep.join((str(system / "System32"), str(system))),
           "TEMP": str(output), "TMP": str(output)}
    runtime_obj = toolchain / "zanc2_rt" / f"bootstrap-core-{uuid.uuid4().hex[:8]}.obj"
    source_args = [source.relative_to(bootstrap).as_posix() for source in sources]
    common = ["--auto-stdlib", "--stdlib-path", str(sdk / "stdlib")]
    compile_args = [*common, "--runtime-obj", str(runtime_obj), "--no-icon", "-O2", "--verbose"]

    def run(compiler, args, name, timeout, *, compiler_sources=False):
        if compiler_sources:
            command = stage.windows_bootstrap_command(compiler, source_args, args)
            return stage.run_sdk_probe_step(command, bootstrap, env, output / (name + ".json"), timeout)
        return stage.run_sdk_probe_step([str(compiler), *args], output, env, output / (name + ".json"), timeout)

    default_version = run(default, ["--version"], "default-version", 30).strip()
    if not default_version.startswith("zanc ") or not default_version.endswith(" (gen0)"):
        raise ValueError("Windows SDK bootstrap candidate does not default to Stage0")
    version = run(seed, ["--version"], "seed-version", 30).strip()
    if not version.startswith("zanc2 "):
        raise ValueError("Windows SDK bootstrap seed is not the pure-Zan compiler")
    compiler = seed
    generations = []
    with ExitStack() as cleanup:
        # Core's directory is the first runtime search location. Use the bundled
        # companion objects for every generation and retain a copy as evidence.
        cleanup.callback(runtime_obj.unlink, missing_ok=True)
        run(seed, [*map(str, core_sources), "-c", "-O2", "-o", str(runtime_obj)], "compile-core", 180)
        shutil.copyfile(runtime_obj, output / "core.obj")
        core = stage.identity.required_identity(output / "core.obj")
        # Native runtime/linker discovery is relative to the running compiler.
        # Keep rebuilt compilers beside the SDK tools and remove them on every exit.
        for number in (2, 3):
            binary = toolchain / f"bootstrap-gen{number}-{uuid.uuid4().hex[:8]}.exe"
            cleanup.callback(binary.unlink, missing_ok=True)
            run(compiler, [*compile_args, "-o", str(binary)], f"gen{number}-compile", 600, compiler_sources=True)
            if run(binary, ["--version"], f"gen{number}-version", 30).strip() != version:
                raise ValueError(f"Unexpected Windows SDK bootstrap gen{number} version")
            evidence = output / f"gen{number}.exe"
            shutil.copyfile(binary, evidence)
            generations.append({"artifact": stage.identity.required_identity(evidence),
                                "normalized_sha256": hashlib.sha256(normalize(evidence.read_bytes())).hexdigest()})
            compiler = binary
        run(compiler, [*common, "--check-only"], "check-compiler", 180, compiler_sources=True)
        probe = stage.run_windows_bootstrap_probe(compiler, output, env, common)

    if generations[0]["normalized_sha256"] != generations[1]["normalized_sha256"]:
        stage.identity.atomic_json(output / "fixed-point-mismatch.json", generations)
        raise ValueError(f"Windows SDK compiler generations differ; see {output / 'fixed-point-mismatch.json'}")
    return {**inputs, "default_version": default_version, "version": version, "core": core,
            "generations": generations, "probe": probe}


def accept_bootstrap(sdk, output, archive=None):
    if output.is_relative_to(sdk):
        raise ValueError("Bootstrap acceptance output must be outside the SDK directory")
    output.mkdir(parents=True)
    with ExitStack() as cleanup:
        if archive is not None:
            destination = Path(cleanup.enter_context(tempfile.TemporaryDirectory(prefix="extract-", dir=output)))
            payload, record = extract_archive(sdk, archive, destination, candidate=True)
        else:
            payload = sdk
        manifest = verify_candidate(payload)
        evidence = bootstrap_candidate(payload, output)
        if verify_candidate(payload) != manifest:
            raise ValueError("Windows SDK candidate changed during bootstrap acceptance")
    logs = [stage.identity.required_identity(path) for path in sorted(output.glob("*.json"))]
    receipt = {"phase": "local-bootstrap-accepted", "candidate_sha256": stage.identity.digest(manifest),
               "logs": logs, **evidence}
    if archive is not None:
        if stage.identity.required_identity(archive) != record:
            raise ValueError("Windows SDK candidate archive changed during bootstrap acceptance")
        receipt["archive"] = record
    stage.identity.atomic_json(output / BOOTSTRAP_RECEIPT, receipt)


def main():
    parser = argparse.ArgumentParser(description=__doc__, epilog=(
        "Stage a local SDK with package_windows_sdk.ps1 -Action StageCandidate -SelfhostBuild <build> "
        "-OutDir <new _scratch child>. Run accept-bootstrap with --sdk and --output. "
        "To test the ZIP, first use write-candidate with --archive zan-sdk-candidate-<version>-win-x64.zip, "
        "then pass the same --archive to accept-bootstrap with a fresh --output."))
    parser.add_argument("mode", choices=("write", "consume", "inventory-candidate", "write-candidate",
                                         "accept-bootstrap"))
    parser.add_argument("--sdk", type=Path, required=True)
    parser.add_argument("--archive", type=Path)
    parser.add_argument("--output", type=Path, help="New directory for acceptance logs and receipt")
    args = parser.parse_args()
    sdk = args.sdk.resolve()
    archive = args.archive.resolve() if args.archive else None
    if args.mode in ("write", "write-candidate", "consume") and archive is None:
        parser.error(f"{args.mode} requires --archive")
    if args.mode in ("consume", "accept-bootstrap") and not args.output:
        parser.error(f"{args.mode} requires --output")
    if args.mode == "inventory-candidate":
        path = sdk / CANDIDATE
        if path.exists():
            raise ValueError("Windows SDK candidate inventory already exists")
        manifest = candidate_inventory(sdk)
        member_names(manifest, "sdk", CANDIDATE)
        stage.verify_gallery(sdk)
        stage.identity.atomic_json(path, manifest)
    elif args.mode in ("write", "write-candidate"):
        write_archive(sdk, archive, candidate=args.mode == "write-candidate")
    elif args.mode == "accept-bootstrap":
        accept_bootstrap(sdk, args.output.resolve(), archive)
    else:
        consume_archive(sdk, archive, args.output.resolve())
    print(f"Windows SDK {args.mode} passed: {archive or sdk}")


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, KeyError, RuntimeError, subprocess.SubprocessError, zipfile.BadZipFile) as error:
        sys.exit(f"Windows SDK archive failed: {error}")
