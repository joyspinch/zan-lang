"""Static release identity-chain contract; no CI, compiler or CTest execution."""
from pathlib import Path
import re
import hashlib
import subprocess
import tempfile
import io
import tarfile
import zipfile
import sys
import unittest

WORKFLOW = Path(__file__).resolve().parents[1] / ".github/workflows/release.yml"


ROOT = WORKFLOW.parents[2]
sys.path.insert(0, str(ROOT / "scripts"))
import release_sdk_assets as assets


def validate(text):
    jobs = {}
    starts = list(re.finditer(r"^  ([A-Za-z][\w-]*):\s*$", text, re.M))
    for index, match in enumerate(starts):
        jobs[match[1]] = text[match.end():starts[index + 1].start() if index + 1 < len(starts) else len(text)]
    gate_jobs = []
    for name, body in jobs.items():
        if "-P scripts/release_quality_gate.cmake" not in body:
            continue
        gate_jobs.append(name)
        build_pattern = r"cmake --build ([\w./-]+) -j"
        builds = list(re.finditer(build_pattern, body))
        if len(builds) != 1:
            raise ValueError(name + ": expected one observed build")
        build = builds[0]
        directory = build[1]
        gate = re.search(r"cmake -DBUILD_DIR=([\w./-]+) -P scripts/release_quality_gate.cmake", body)
        if not gate or gate[1] != directory:
            raise ValueError(name + ": gate/build directory mismatch")
        if name == "windows":
            capture = re.search(r"release_build_identity.ps1 -Action Capture -Build ([\w./-]+) -NativeInput \$releaseNative", body)
            seal = re.search(r"release_build_identity.ps1 -Action Seal -Build ([\w./-]+)", body)
            if not capture or not seal or capture[1] != directory or seal[1] != directory:
                raise ValueError(name + ": missing capture/seal or build mismatch")
            if "if ($LASTEXITCODE -ne 0) { throw 'Release build failed; identity remains unsealed' }" not in body[build.end():seal.start()]:
                raise ValueError(name + ": unsuccessful build can reach seal")
            if "Get-Command $tool -ErrorAction Stop" not in body or "-Artifact @($sdkInputs.artifacts)" not in body:
                raise ValueError(name + ": named tools/artifacts missing")
            before_capture = body[:capture.start()]
            if ("Join-Path (Split-Path -Parent $llvmArTool) 'LLVM-C.dll'" not in before_capture or
                    "$releaseNative += $llvmBackend" not in before_capture):
                raise ValueError(name + ": configured LLVM-C backend must be observed before build")
            preparation = ("package_windows_sdk.ps1 -Action Prepare", "package_windows_sdk.ps1 -Action Plan",
                           "sdk_stage_manifest.py inputs")
            steps = [body.find(command, build.end(), seal.start()) for command in preparation]
            if -1 in steps or steps != sorted(steps):
                raise ValueError(name + ": expected SDK preparation, plan and artifact inventory before seal")
            if body.find("package_windows_sdk.ps1 -Action Stage", gate.end()) == -1:
                raise ValueError(name + ": SDK staging must follow release validation")
        else:
            capture = re.search(r"release_source_manifest.py capture --repo \"\$PWD\" --build ([\w./-]+) \"\$\{release_native\[@\]\}\"", body)
            seal = re.search(r"release_source_manifest.py seal --repo \"\$PWD\" --build ([\w./-]+)", body)
            if not capture or not seal or capture[1] != directory or seal[1] != directory:
                raise ValueError(name + ": missing capture/seal or build mismatch")
            # GitHub's default bash uses -e; keep an explicit marker so this
            # invariant survives a later shell override.
            if "set -euo pipefail" not in body[:capture.start()]:
                raise ValueError(name + ": build failure must stop before seal")
            if "--native-input" not in body or "--artifact build/zan-lsp" not in body:
                raise ValueError(name + ": named inputs/artifacts missing")
        ext = ".exe" if name == "windows" else ""
        arch = "x64" if name == "windows" else "${{ matrix.arch }}"
        seed = f"build/zanc2_stage2{ext}"
        checked = body.find(f"cmake -E compare_files build/zanc{ext} {seed}", gate.end())
        platform = "win" if name == "windows" else name
        upload = body.find(f"name: zan-sdk-{platform}-{arch}\n")
        if checked < 0 or upload < checked or "name: seed-" in body:
            raise ValueError(name + ": verify the promoted Stage2 before uploading only the SDK")
        if not capture.start() < build.start() < seal.start() < gate.start():
            raise ValueError(name + ": expected capture -> build -> seal -> gate")
        before = body[:capture.start()]
        if not all(token in before for token in ('toolchain/$file"', "linux-musl/libc.a", "macos/libSystem.tbd")):
            raise ValueError(name + ": explicit system library inputs missing")
        runtime = body.find(f"cmake --build {directory} --target pure_zan_runtime", build.end(), seal.start())
        if runtime < 0 or 'toolchain/$target/$file"' in before:
            raise ValueError(name + ": expected fresh pure-Zan runtimes inside the observed build")
        if name == "windows":
            if "-Action Plan -IncludeRuntimeBundles" not in body[runtime:seal.start()]:
                raise ValueError("Windows runtime kit missing from SDK plan")
        else:
            if ("runtime-bundles --build build --output build/test-out/runtime-artifacts.json" not in body[runtime:seal.start()]
                    or "prepare_sdk_ai.py prepare" not in body[runtime:seal.start()]
                    or "--artifact-list build/test-out/runtime-artifacts.json" not in body[seal.start():gate.start()]
                    or "--artifact build/zan-mcp" not in body[seal.start():gate.start()]
                    or "ZAN_SDK_RUNTIME_BUNDLES=1 ZAN_SDK_AI_BUNDLE=1 bash scripts/package_bundle.sh" not in body[gate.end():]):
                raise ValueError(name + ": runtime/AI kit not bound to release identity or package")
    if set(gate_jobs) != {"linux", "macos", "windows"}:
        raise ValueError("Expected exactly three platform identity chains")
    if "New-Item -ItemType Directory -Force llvm-dist" in text:
        raise ValueError("SDK extraction must not add ignored-toolchain-sized untracked source trees")
    if "verify-version" not in jobs:
        raise ValueError("Missing verify-version job in release workflow")
    if "scripts/check_release_version.py" not in jobs["verify-version"]:
        raise ValueError("verify-version job must invoke scripts/check_release_version.py")
    for platform_job in ("linux", "macos", "windows"):
        if "needs: [verify-version]" not in jobs[platform_job]:
            raise ValueError(f"{platform_job}: must depend on verify-version")
    release = jobs["release"]
    for marker in ("pattern: zan-sdk-*", "python3 -I -B scripts/release_sdk_assets.py out",
                   "fail_on_unmatched_files: true", "out/verified/zan-sdk-*.zip",
                   "out/verified/zan-sdk-*.tar.gz", "out/verified/SHA256SUMS.txt"):
        if marker not in release:
            raise ValueError("Missing SDK release step " + marker)
    if "out/zanc-" in release or "pattern: seed-" in release:
        raise ValueError("Compiler seeds must stay out of SDK releases")
    return gate_jobs


class ReleaseWorkflowIdentityTests(unittest.TestCase):
    def setUp(self):
        probe = ROOT / "build/_probe"
        probe.mkdir(parents=True, exist_ok=True)
        tmp = tempfile.TemporaryDirectory(dir=probe)
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)

    def test_versioned_seed_digest(self):
        asset = self.root / "zan-sdk-1-win-x64.zip"
        asset.write_bytes(b"test SDK")
        digest = hashlib.sha256(asset.read_bytes()).hexdigest()
        entry = f"{digest}  {asset.name}\n"
        other = f"{digest}  zan-sdk-1-linux-x64.tar.gz\n"
        binary = f"{digest} *{asset.name}\n"
        sums = self.root / "SHA256SUMS.txt"
        for lines, valid in [(other + entry, True), (binary, True), (other, False),
                             (entry * 2, False), (entry + binary, False),
                             (entry.replace(digest, "0" * 64), False)]:
            with self.subTest(lines=lines):
                sums.write_text(lines, encoding="utf-8")
                if valid:
                    self.assertEqual(assets.verify_checksum(asset, sums), entry)
                else:
                    with self.assertRaises(ValueError):
                        assets.verify_checksum(asset, sums)

    def make_sdk(self, platform, omit=None):
        folder = self.root / ("zan-sdk-" + platform)
        folder.mkdir(exist_ok=True)
        archive = folder / assets.filename("1", platform)
        root = archive.name.removesuffix(".tar.gz").removesuffix(".zip")
        files = assets.required_files(platform, ["Zan.Net"]) - {omit}
        if archive.suffix == ".zip":
            with zipfile.ZipFile(archive, "w") as bundle:
                for name in files:
                    bundle.writestr(root + "/" + name, name.encode())
        else:
            with tarfile.open(archive, "w:gz") as bundle:
                for name in files:
                    info = tarfile.TarInfo(root + "/" + name)
                    info.size = len(name.encode())
                    bundle.addfile(info, io.BytesIO(name.encode()))
        digest = hashlib.sha256(archive.read_bytes()).hexdigest()
        (folder / (archive.name + ".sha256")).write_text(f"{digest}  {archive.name}\n")
        return archive

    def test_sdk_only_release_and_bootstrap(self):
        expected = {"linux-x64", "linux-arm64", "macos-x64", "macos-arm64", "win-x64"}
        self.assertEqual(set(assets.PLATFORMS), expected)
        names = {self.make_sdk(platform).name for platform in expected}
        (self.root / "zanc-linux-x64").write_bytes(b"compiler")
        assets.collect(self.root, "1", ["Zan.Net"])
        out = self.root / "verified"
        self.assertEqual({p.name for p in out.iterdir()}, names | {"SHA256SUMS.txt"})
        for platform in ("win-x64", "macos-arm64"):
            exe = "zanc.exe" if platform.startswith("win") else "zanc"
            subprocess.run([sys.executable, "-I", "-B", assets.__file__, out,
                            "--seed-platform", platform, "--tag", "v1"], check=True)
            self.assertEqual((out / exe).read_bytes(), ("toolchain/" + exe).encode())

    def test_missing_sdk_or_incomplete_payload_cannot_publish(self):
        for platform in assets.PLATFORMS[:-1]:
            self.make_sdk(platform)
        with self.assertRaises(FileNotFoundError):
            assets.collect(self.root, "1", ["Zan.Net"])
        for omit in ("packages/Zan.Net/zan.pkg", "toolchain/zan.exe", "stdlib/System/IO/File.zan",
                     "templates/console/console-args/template.manifest", "toolchain/zanc.exe"):
            self.make_sdk("win-x64", omit=omit)
            with self.subTest(omit=omit), self.assertRaisesRegex(ValueError, "required SDK files"):
                assets.collect(self.root, "1", ["Zan.Net"])
        archive = self.make_sdk("win-x64")
        archive.write_bytes(b"changed after consumption")
        with self.assertRaisesRegex(ValueError, "checksum"):
            assets.collect(self.root, "1", ["Zan.Net"])
        self.assertFalse((self.root / "verified").exists())

    def test_three_platform_chains(self):
        self.assertEqual(set(validate(WORKFLOW.read_text(encoding="utf-8"))), {"linux", "macos", "windows"})

    def test_missing_or_mismatched_observation_is_rejected(self):
        original = WORKFLOW.read_text(encoding="utf-8")
        mutations = [
            original.replace("compare_files build/zanc ", "compare_files build/zanc2 ", 1),
            original.replace("name: zan-sdk-win-x64", "name: seed-windows-x64"),
            original.replace("release_sdk_assets.py out", "other.py out"),
            original.replace("out/verified/zan-sdk-*.zip", "out/zanc-*"),
            original.replace("out/verified/SHA256SUMS.txt", "out/verified/SHA256SUMS.txt\n            out/zanc-*"),
            original.replace("release_source_manifest.py capture", "release_source_manifest.py omitted", 1),
            original.replace("release_source_manifest.py seal", "release_source_manifest.py omitted", 1),
            original.replace("--target pure_zan_runtime", "--target zanc", 1),
            original.replace("--artifact-list build/test-out/runtime-artifacts.json", "", 1),
            original.replace("-Action Plan -IncludeRuntimeBundles", "-Action Plan", 1),
            original.replace("-Action Capture -Build build", "-Action Capture -Build other", 1),
            original.replace("-Action Seal -Build build", "-Action Seal -Build other", 1),
            original.replace("$releaseNative += $llvmBackend", "# backend omitted", 1),
            original.replace("package_windows_sdk.ps1 -Action Prepare", "package_windows_sdk.ps1 -Action Stage", 1),
            original.replace("sdk_stage_manifest.py inputs", "sdk_stage_manifest.py omitted", 1),
            original.replace("-Artifact @($sdkInputs.artifacts)", "-Artifact @(build/zanc.exe)", 1),
            original.replace("-DBUILD_DIR=build -P scripts/release_quality_gate.cmake", "-DBUILD_DIR=other -P scripts/release_quality_gate.cmake", 1),
            original.replace("if ($LASTEXITCODE -ne 0) { throw 'Release build failed; identity remains unsealed' }", "# no failure guard"),
            original.replace("set -euo pipefail", "# no failure guard", 1),
        ]
        for text in mutations:
            with self.subTest(mutation=mutations.index(text)), self.assertRaises(ValueError):
                validate(text)


if __name__ == "__main__":
    unittest.main()
