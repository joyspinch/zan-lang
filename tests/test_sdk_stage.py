"""SDK staging contracts. Set ZAN_WINDOWS_SDK to probe a staged or unpacked Windows SDK."""
import importlib.util
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tarfile
import tempfile
from types import SimpleNamespace
import unittest
from unittest import mock
import zipfile

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location("sdk_stage", ROOT / "scripts/sdk_stage_manifest.py")
SDK = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(SDK)
WINDOWS_SPEC = importlib.util.spec_from_file_location("sdk_windows_archive", ROOT / "scripts/sdk_windows_archive.py")
WINDOWS_ARCHIVE = importlib.util.module_from_spec(WINDOWS_SPEC)
WINDOWS_SPEC.loader.exec_module(WINDOWS_ARCHIVE)
POWERSHELL = shutil.which("powershell") or shutil.which("pwsh")


class SdkStageTests(unittest.TestCase):
    def setUp(self):
        scratch = ROOT / "_scratch"
        scratch.mkdir(exist_ok=True)
        self.temporary = tempfile.TemporaryDirectory(prefix="sdk-contract-", dir=scratch)
        self.addCleanup(self.temporary.cleanup)
        self.base = Path(self.temporary.name)

    def write(self, path, text="fixture"):
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")
        return path

    def call(self, *args, success=True, env=None):
        # PowerShell and Python children can emit different encodings on Windows.
        # These assertions use ASCII markers. The JSONL probe decodes UTF-8 strictly.
        result = subprocess.run([str(x) for x in args], capture_output=True,
                                encoding="utf-8", errors="replace", env=env)
        if success:
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        else:
            self.assertNotEqual(result.returncode, 0, result.stdout + result.stderr)
        return result

    def stage_fixture(self):
        build = self.base / "build"
        names = ["zan.exe", "zanc.exe", "zanc2.exe", "zanc2_stage2.exe", "zan-pm.exe", "zan-lsp.exe", "zan-dap.exe", "zanfmt.exe",
                 "zandoc.exe", "zan-check.exe", "ld.lld.exe", "llvm-ar.exe", "LLVM-C.dll"]
        names += ["mingw/lib/" + n for n in ("crt2.o", "libmingw32.a", "libkernel32.a")]
        names += ["linux-musl/" + n for n in ("libc.a", "crt1.o", "crti.o", "crtn.o")]
        for name in names:
            self.write(build / name, "current " + name)
        return build

    @unittest.skipUnless(POWERSHELL and os.name == "nt", "Windows PowerShell staging contract")
    def test_web_host_must_be_complete_and_current_before_staging(self):
        build = self.stage_fixture()
        dest = self.base / "stage"
        for name in ("libc.a", "crt1.o", "libclang_rt.builtins-wasm32.a", "zanrt_ehtag.o"):
            self.write(build / "wasm32" / name)
        for name in ("index.html", "zan-gui-miniprogram.js", "zan-gui-page.js", "zan-gui-canvas2d.js", "zan-platform-bridge.js"):
            path = Path("wasm32/web") / name
            (build / path).parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(ROOT / "toolchain" / path, build / path)
        command = (POWERSHELL, "-NoProfile", "-File", ROOT / "scripts/stage_dev_toolchain.ps1",
                   "-Build", build, "-Dest", dest, "-PreflightOnly")
        self.assertIn("zan-gui-worker.js", self.call(*command, success=False).stderr)
        self.write(build / "wasm32/web/zan-gui-worker.js", "stale")
        self.assertIn("stale wasm32", self.call(*command, success=False).stderr)
        self.assertFalse(dest.exists())

    @unittest.skipUnless(POWERSHELL and os.name == "nt", "Windows PowerShell staging contract")
    def test_stale_native_runtime_rejected_before_staging(self):
        build = self.stage_fixture()
        self.write(build / "linux-musl/libzancrypto.a", "old C archive")
        dest = self.base / "stage"
        result = self.call(POWERSHELL, "-NoProfile", "-File", ROOT / "scripts/stage_dev_toolchain.ps1",
                           "-Build", build, "-Dest", dest, success=False)
        self.assertIn("obsolete runtime", result.stdout + result.stderr)
        self.assertFalse(dest.exists())

    @unittest.skipUnless(POWERSHELL and os.name == "nt", "Windows PowerShell staging contract")
    def test_missing_cli_fails_before_touching_previous_stage(self):
        build = self.stage_fixture()
        dest = self.base / "stage"
        marker = self.write(dest / "marker", "preserve")
        for source, reported in (("zan-lsp.exe", "zan-lsp.exe"), ("LLVM-C.dll", "LLVM-C.dll")):
            with self.subTest(name=source):
                (build / source).unlink()
                result = self.call(POWERSHELL, "-NoProfile", "-File", ROOT / "scripts/stage_dev_toolchain.ps1",
                                   "-Build", build, "-Dest", dest, "-IncludeSelfhost", success=False)
                self.assertIn(reported, result.stdout + result.stderr)
                self.assertEqual(marker.read_text(), "preserve")
                self.assertFalse((dest / "zanc.exe").exists())
                self.write(build / source, "current " + source)

        # Removing all compiler executables reports zanc.exe missing cleanly.
        for comp in ("zanc2_stage2.exe", "zanc2.exe", "zanc.exe"):
            (build / comp).unlink()
        result = self.call(POWERSHELL, "-NoProfile", "-File", ROOT / "scripts/stage_dev_toolchain.ps1",
                           "-Build", build, "-Dest", dest, "-IncludeSelfhost", success=False)
        self.assertIn("zanc.exe", result.stdout + result.stderr)
        self.assertEqual(marker.read_text(), "preserve")
        self.assertFalse((dest / "zanc.exe").exists())

    @unittest.skipUnless(POWERSHELL and os.name == "nt", "Windows PowerShell staging contract")
    def test_future_mtime_stale_cli_is_replaced_by_content(self):
        build = self.stage_fixture()
        dest = self.base / "stage"
        old = self.write(dest / "zan-lsp.exe", "stale")
        future = 2208988800
        os.utime(old, (future, future))
        # Reproduce a newer host's incompatible Utility module inherited by
        # Windows PowerShell through Python; staging must use its own host module.
        module = self.base / "foreign-modules/Microsoft.PowerShell.Utility"
        self.write(module / "Microsoft.PowerShell.Utility.psd1",
                   "@{ ModuleVersion='99.0'; PowerShellVersion='99.0'; RootModule='Utility.psm1'; FunctionsToExport=@('Get-FileHash') }")
        self.write(module / "Utility.psm1", "function Get-FileHash { throw 'Foreign Utility must not be loaded' }")
        env = dict(os.environ, PSModulePath=str(module.parent))
        inputs = self.base / "inputs.json"
        self.call(POWERSHELL, "-NoProfile", "-File", ROOT / "scripts/stage_dev_toolchain.ps1", "-Build", build,
                  "-Dest", dest, "-IncludeSelfhost", "-InputList", inputs, env=env)
        self.assertEqual(old.read_bytes(), (build / "zan-lsp.exe").read_bytes())
        mappings = {row["destination"]: Path(row["source"]) for row in SDK.load(inputs)}
        for name, source in (("zanc.exe", "zanc2_stage2.exe"), ("LLVM-C.dll", "LLVM-C.dll")):
            with self.subTest(name=name):
                self.assertEqual(mappings[name].resolve(), (build / source).resolve())
                self.assertEqual((dest / name).read_bytes(), (build / source).read_bytes())

    @unittest.skipUnless(POWERSHELL and os.name == "nt", "Windows PowerShell staging contract")
    def test_selfhost_default_maps_compiler_and_seed_in_plan_and_stage(self):
        build = self.stage_fixture()
        dest = self.base / "stage"
        inputs = self.base / "inputs.json"
        command = (POWERSHELL, "-NoProfile", "-File", ROOT / "scripts/stage_dev_toolchain.ps1",
                   "-Build", build, "-Dest", dest, "-IncludeSelfhost", "-SelfhostDefault")
        expected = {"zanc.exe": (build / "zanc2_stage2.exe").resolve()}

        self.call(*command, "-PreflightOnly", "-InputList", inputs)
        self.assertFalse(dest.exists())
        mappings = {row["destination"]: Path(row["source"]).resolve() for row in SDK.load(inputs)
                    if row["destination"] in expected}
        self.assertEqual(mappings, expected)

        self.call(*command)
        self.assertEqual({path.name: path.read_bytes() for path in dest.glob("zanc*.exe")},
                         {name: path.read_bytes() for name, path in expected.items()})

    @unittest.skipUnless(POWERSHELL and os.name == "nt", "Windows seeded toolchain staging contract")
    def test_seeded_toolchain_requires_and_stages_matching_payload(self):
        build = self.stage_fixture()
        seeded = self.base / "seeded"
        compiler_path = seeded / "zanc2_stage2.exe"
        llvm_bin = self.base / "llvm/bin"
        (build / "LLVM-C.dll").unlink()
        dll = self.write(llvm_bin / "LLVM-C.dll", "configured backend")
        self.write(seeded / "CMakeCache.txt", f"ZAN_LLVM_AR_EXECUTABLE:FILEPATH={(llvm_bin / 'llvm-ar.exe').as_posix()}\n")
        dest, inputs = self.base / "stage", self.base / "inputs.json"
        command = (POWERSHELL, "-NoProfile", "-File", ROOT / "scripts/stage_dev_toolchain.ps1",
                   "-Build", build, "-Dest", dest, "-IncludeSelfhost", "-SelfhostBuild", seeded)
        failure = self.call(*command, success=False)
        self.assertIn("zanc.exe", failure.stdout + failure.stderr)
        self.assertFalse(dest.exists())
        compiler = self.write(compiler_path, "seeded stage2")
        self.call(*command, "-InputList", inputs)
        mappings = {Path(row["destination"]): Path(row["source"]).resolve() for row in SDK.load(inputs)}
        for name, source in (("zanc.exe", compiler), ("LLVM-C.dll", dll)):
            with self.subTest(name=name):
                self.assertEqual(mappings[Path(name)], source.resolve())
                self.assertEqual((dest / name).read_bytes(), source.read_bytes())

    @unittest.skipUnless(POWERSHELL and os.name == "nt", "Windows PowerShell path contract")
    def test_publish_rejects_shared_output_before_cleaning(self):
        for dest in (ROOT, ROOT / "dist", ROOT / "build", ROOT / "stdlib", ROOT / "_scratch"):
            with self.subTest(dest=dest):
                result = self.call(POWERSHELL, "-NoProfile", "-File", ROOT / "scripts/package_windows_sdk.ps1",
                                   "-Action", "Stage", "-OutDir", dest, success=False)
                self.assertIn("dedicated child", result.stdout + result.stderr)

    @unittest.skipUnless(POWERSHELL and os.name == "nt", "Windows junction path contract")
    def test_stage_rejects_junction_and_keeps_its_target(self):
        build = self.stage_fixture()
        target = self.base / "target"
        marker = self.write(target / "marker", "preserve")
        junction = self.base / "junction"
        self.call("cmd", "/c", "mklink", "/J", junction, target)
        # Remove the junction itself before TemporaryDirectory traverses it.
        self.addCleanup(lambda: os.rmdir(junction) if junction.exists() else None)
        self.call(POWERSHELL, "-NoProfile", "-File", ROOT / "scripts/stage_dev_toolchain.ps1",
                  "-Build", build, "-Dest", junction, success=False)
        self.assertEqual(marker.read_text(), "preserve")
        self.assertTrue(junction.exists())

    @unittest.skipUnless(POWERSHELL and os.name == "nt", "Windows toolchain staging contract")
    def test_stale_gui_binaries_are_not_staged_as_toolchain_inputs(self):
        build = self.stage_fixture()
        self.write(build / "riscv64/zanrt_io.o", "obsolete sysroot")
        self.write(build / "zan_gui.bundle", "zan_gui.dll")
        self.write(build / "zan_gui.dll", "stale driver")
        dest = self.base / "stage"
        self.call(POWERSHELL, "-NoProfile", "-File", ROOT / "scripts/stage_dev_toolchain.ps1",
                  "-Build", build, "-Dest", dest)
        self.assertTrue((dest / "zanc.exe").is_file())
        self.assertFalse((dest / "riscv64").exists())
        self.assertEqual(list(dest.glob("zan_gui.*")), [])

    @unittest.skipUnless(POWERSHELL and os.name == "nt", "Windows SDK stage contract")
    def test_sdk_stage_requires_plan_and_build_identity_before_cleaning(self):
        build = self.stage_fixture()
        dest = self.base / "stage"
        marker = self.write(dest / "marker", "preserve")
        self.call(POWERSHELL, "-NoProfile", "-File", ROOT / "scripts/package_windows_sdk.ps1",
                  "-Action", "Stage", "-Build", build, "-OutDir", dest, success=False)
        self.assertEqual(marker.read_text(), "preserve")
        self.assertEqual(list(dest.iterdir()), [marker])

    def test_tracked_package_native_files_remain_release_inputs(self):
        repo, build, plan = self.observed_fixture()
        driver = self.write(repo / "packages/test/drivers/win-x64/sample.dll", "package native input")
        self.call("git", "-C", repo, "add", "packages")
        plan["copies"].append({"source": str(driver), "destination": driver.relative_to(repo).as_posix()})
        common = [sys.executable, "-I", "-B", ROOT / "scripts/release_source_manifest.py"]
        tail = ["--repo", repo, "--build", build]
        self.call(*common, "capture", *tail)
        self.call(*common, "seal", *tail)
        SDK.preflight(repo, build, plan, True)
        driver.write_text("changed package native input")
        result = self.call(*common, "verify", *tail, success=False)
        self.assertIn("input drift", result.stderr)

    def gallery_fixture(self):
        source = self.base / "gallery-repo"
        self.write(source / "tests/gui/form_grid.html", "<data-grid></data-grid>")
        self.write(source / "tests/gui/form_grid_test.zan", "fixture")
        gallery = source / "knowledge/gallery.json"
        SDK.identity.atomic_json(gallery, {"entries": [{"files": ["tests/gui/form_grid.html", "tests/gui/form_grid_test.zan"]}]})
        plan = {"repo": str(source.resolve()), "toolchain": [], "copies": [
            {"source": str(gallery), "destination": "knowledge/gallery.json"},
            {"source": str(source / "tests/gui/form_grid.html"), "destination": "tests/gui/form_grid.html"}]}
        return source, gallery, plan

    def test_gallery_completion_adds_only_missing_exact_payload(self):
        source, gallery, plan = self.gallery_fixture()
        SDK.gallery_plan(plan, complete=True)
        self.assertEqual(len(plan["copies"]), 3)
        self.assertEqual(plan["copies"][-1]["destination"], "tests/gui/form_grid_test.zan")
        SDK.gallery_plan(plan, complete=True)
        self.assertEqual(len(plan["copies"]), 3)
        SDK.gallery_plan(plan)
        SDK.verify_gallery(source.resolve())

    def test_gallery_missing_source_or_mapping_is_rejected(self):
        source, gallery, plan = self.gallery_fixture()
        with self.assertRaisesRegex(ValueError, "absent from payload mappings"):
            SDK.gallery_plan(plan)
        (source / "tests/gui/form_grid_test.zan").unlink()
        with self.assertRaisesRegex(ValueError, "Required input is missing"):
            SDK.gallery_plan(plan, complete=True)
        with self.assertRaisesRegex(ValueError, "Required input is missing"):
            SDK.verify_gallery(source.resolve())

    def test_gallery_unsafe_paths_are_rejected(self):
        for name in ("../outside.zan", "/absolute.zan", "C:/absolute.zan", "tests//file.zan", "tests/./file.zan", "tests/file.zan:stream", "tests\\file.zan"):
            with self.subTest(name=name), self.assertRaises(ValueError):
                SDK.gallery_refs({"entries": [{"files": [name]}]})

    def test_gallery_path_aliases_are_rejected(self):
        for names in (["tests/gui/form_grid.html", "TESTS/gui/form_grid.html"], ["tests/file.zan."], ["tests/file.zan "]):
            with self.subTest(names=names), self.assertRaises(ValueError):
                SDK.gallery_refs({"entries": [{"files": names}]})
        source, gallery, plan = self.gallery_fixture()
        plan["copies"][1]["destination"] = "TESTS/gui/form_grid.html"
        with self.assertRaisesRegex(ValueError, "Aliased SDK gallery destination"):
            SDK.gallery_plan(plan, complete=True)

    def observed_fixture(self):
        repo = self.base / "repo"
        repo.mkdir()
        self.call("git", "-C", repo, "init", "-q")
        self.write(repo / ".gitignore", "build/\nsdk/\n")
        self.write(repo / "VERSION", "1.2.3\n")
        source = self.write(repo / "templates/console/source.zan", "synthetic source\n")
        self.call("git", "-C", repo, "add", ".gitignore", "VERSION", "templates")
        self.call("git", "-C", repo, "-c", "user.name=SDK contract", "-c", "user.email=sdk@example.invalid", "commit", "-qm", "fixture")
        build = repo / "build"
        self.write(build / "CMakeCache.txt", "CMAKE_HOME_DIRECTORY:INTERNAL=%s\nCMAKE_C_COMPILER:FILEPATH=%s\n" % (repo.as_posix(), Path(sys.executable).as_posix()))
        zanc = self.write(build / ("zanc.exe" if os.name == "nt" else "zanc"), "synthetic compiler bytes")
        helper = ROOT / "scripts/release_source_manifest.py"
        self.call(sys.executable, "-I", "-B", helper, "capture", "--repo", repo, "--build", build)
        self.call(sys.executable, "-I", "-B", helper, "seal", "--repo", repo, "--build", build)
        plan = {"repo": str(repo), "toolchain": [{"source": str(zanc), "destination": "zanc.exe"}],
                "copies": [{"source": str(source), "destination": "templates/console/source.zan"}]}
        return repo, build, plan

    def test_bad_identity_lists_invalidate_previously_valid_sealed_build(self):
        repo, build, plan = self.observed_fixture()
        helper = ROOT / "scripts/release_source_manifest.py"
        common = [sys.executable, "-I", "-B", helper]
        tail = ["--repo", repo, "--build", build]
        identity = build / "test-out/release-build-identity.json"
        pending = build / "test-out/release-build-pending.json"
        listing = build / "bad-list.json"
        for mode in ("capture", "seal"):
            for invalid in ("missing", "malformed", "shape"):
                with self.subTest(mode=mode, invalid=invalid):
                    self.call(*common, "capture", *tail)
                    self.call(*common, "seal", *tail)
                    self.call(*common, "verify", *tail)
                    self.assertTrue(identity.is_file())
                    self.write(pending, "old pending must not survive failed capture")
                    if invalid == "missing":
                        listing.unlink(missing_ok=True)
                    elif invalid == "malformed":
                        self.write(listing, "{bad JSON")
                    else:
                        SDK.identity.atomic_json(listing, {"wrong": "shape"})
                    self.call(*common, mode, *tail, "--native-input-list", listing, success=False)
                    self.assertFalse(identity.exists())
                    if mode == "capture":
                        self.assertFalse(pending.exists())

    def test_identity_json_path_lists_preserve_every_file_check(self):
        repo, build, plan = self.observed_fixture()
        native = self.write(build / "native.bin", "native input")
        paths = build / "native-paths.json"
        SDK.identity.atomic_json(paths, [str(native)] * 2000)
        helper = ROOT / "scripts/release_source_manifest.py"
        common = [sys.executable, "-I", "-B", helper]
        tail = ["--repo", repo, "--build", build]
        self.call(*common, "capture", *tail, "--native-input-list", paths)
        artifact = self.write(build / "additional-artifact.bin", "built output")
        artifacts = build / "artifact-paths.json"
        SDK.identity.atomic_json(artifacts, [str(artifact)] * 2000)
        self.call(*common, "seal", *tail, "--artifact-list", artifacts)
        record = SDK.load(build / "test-out/release-build-identity.json")
        self.assertEqual(record["native_paths"], [str(native.resolve())])
        self.assertIn(str(artifact.resolve()), [p["path"] for p in record["artifacts"]])
        artifact.unlink()
        self.call(*common, "verify", *tail, success=False)
        self.call(*common, "capture", *tail, "--native-input-list", paths)
        self.call(*common, "seal", *tail, "--artifact-list", artifacts, success=False)
        native.write_text("drift")
        self.call(*common, "verify", *tail, success=False)
        SDK.identity.atomic_json(paths, {"not": "an array"})
        result = self.call(*common, "capture", *tail, "--native-input-list", paths, success=False)
        self.assertIn("JSON array", result.stderr)

    def test_preflight_requires_identity_and_exact_receipts(self):
        repo, build, plan = self.observed_fixture()
        local = SDK.preflight(repo, build, plan, True)
        self.assertEqual(local["validation"], "local-build-only")
        with self.assertRaises(FileNotFoundError):
            SDK.preflight(repo, build, plan, False)
        for phase in ("before", "after"):
            self.call(sys.executable, "-I", "-B", ROOT / "scripts/release_source_manifest.py", "verify",
                      "--repo", repo, "--build", build, "--receipt", build / ("test-out/release-source-%s.json" % phase))
        self.assertEqual(SDK.preflight(repo, build, plan, False)["validation"], "release-gate-verified")
        receipt = build / "test-out/release-source-after.json"
        value = SDK.load(receipt)
        value["identity_sha256"] = "0" * 64
        SDK.identity.atomic_json(receipt, value)
        with self.assertRaisesRegex(ValueError, "receipts"):
            SDK.preflight(repo, build, plan, False)

    def test_unobserved_payload_and_changed_build_artifact_are_rejected(self):
        repo, build, plan = self.observed_fixture()
        unknown = self.write(build / "zan-lsp.exe", "unobserved CLI")
        plan["toolchain"].append({"source": str(unknown), "destination": "zan-lsp.exe"})
        with self.assertRaisesRegex(ValueError, "not covered"):
            SDK.preflight(repo, build, plan, True)
        unknown.unlink()
        plan["toolchain"].pop()
        Path(plan["toolchain"][0]["source"]).write_text("changed compiler")
        with self.assertRaises(subprocess.CalledProcessError):
            SDK.preflight(repo, build, plan, True)

    def windows_zip_fixture(self):
        sdk = self.base / "sdk"
        self.write(sdk / "templates/console/.gitignore", "*.exe")
        self.write(sdk / "toolchain/debugger/bin/gdb.exe", "debugger fixture")
        manifest = {"schema": SDK.SCHEMA, "phase": "staged", "version": "1.2.3", "validation": "local-build-only",
                    "build_identity_sha256": "a" * 64, "files": SDK.inventory(sdk)}
        manifest["manifest_sha256"] = SDK.identity.digest(manifest)
        SDK.identity.atomic_json(sdk / "sdk-manifest.json", manifest)
        self.write(sdk / "sdk-consumption.json", "previous acceptance")
        return sdk, self.base / "out/zan-sdk-1.2.3-win-x64.zip"

    def test_windows_zip_round_trip_keeps_exact_payload(self):
        sdk, archive = self.windows_zip_fixture()
        WINDOWS_ARCHIVE.write_archive(sdk, archive)
        root = archive.stem
        with zipfile.ZipFile(archive) as bundle:
            self.assertCountEqual(bundle.namelist(), [f"{root}/{name}" for name in (
                "sdk-manifest.json", "templates/console/.gitignore", "toolchain/debugger/bin/gdb.exe")])
        output = self.base / "consumed"

        def consume(command, *, check, env, cwd):
            extracted = Path(command[command.index("--sdk") + 1])
            self.assertEqual(extracted.name, root)
            self.assertEqual(extracted.parent.parent, output)
            self.assertEqual(SDK.verify_sdk(extracted), SDK.verify_sdk(sdk))
            self.assertEqual(command[1:3], ["-I", "-B"])
            self.assertEqual(command[4], "consume")
            self.assertEqual(cwd, output)
            self.assertTrue(check)
            self.assertNotIn("ZAN_CLANG", env)
            SDK.identity.atomic_json(extracted / "sdk-consumption.json", {"phase": "templates-consumed"})

        with mock.patch.dict(os.environ, {"SystemRoot": str(self.base / "Windows"), "ZAN_CLANG": "developer-clang"}), \
                mock.patch.object(WINDOWS_ARCHIVE.shutil, "which", return_value=str(self.base / "cmake.exe")), \
                mock.patch.object(WINDOWS_ARCHIVE.subprocess, "run", side_effect=consume) as consumer, \
                mock.patch.object(WINDOWS_ARCHIVE.stage, "probe_web", return_value={"passed": True}) as web:
            WINDOWS_ARCHIVE.consume_archive(sdk, archive, output, web=True)
            consumer.assert_called_once()
            web.assert_called_once()
            self.assertEqual(web.call_args.args[0].name, root)
            self.assertEqual(web.call_args.args[0].parent.parent, output)
        receipt = SDK.load(output / "sdk-consumption.json")
        self.assertEqual(receipt["web"], {"passed": True})
        self.assertEqual(receipt["phase"], "archive-consumed")
        self.assertEqual(receipt["archive"], SDK.identity.required_identity(archive))
        self.assertFalse(list(output.glob("extract-*")))
        self.assertEqual((sdk / "sdk-consumption.json").read_text(), "previous acceptance")

    def test_windows_zip_rejects_checksum_and_inventory_mismatches(self):
        sdk, archive = self.windows_zip_fixture()
        WINDOWS_ARCHIVE.write_archive(sdk, archive)
        checksum = WINDOWS_ARCHIVE.checksum_file(archive)
        with zipfile.ZipFile(archive) as bundle:
            entries = {name: bundle.read(name) for name in bundle.namelist()}
        gdb = archive.stem + "/toolchain/debugger/bin/gdb.exe"
        for case, payload, message in (
                ("checksum", entries, "checksum mismatch"),
                ("extra", {**entries, archive.stem + "/unlisted.dll": b"extra"}, "entries differ"),
                ("missing", {name: data for name, data in entries.items() if name != gdb}, "entries differ"),
                ("wrong-size", {**entries, gdb: b"short"}, "Invalid Windows SDK ZIP entry"),
                ("wrong-hash", {**entries, gdb: b"X" * len(entries[gdb])}, "payload changed")):
            with self.subTest(case=case):
                with zipfile.ZipFile(archive, "w") as bundle:
                    for name, data in payload.items():
                        bundle.writestr(name, data)
                record = SDK.identity.required_identity(archive)
                checksum.write_text("incorrect" if case == "checksum" else WINDOWS_ARCHIVE.checksum_line(archive, record),
                                    encoding="ascii")

                def consume(command, **kwargs):
                    SDK.verify_sdk(Path(command[command.index("--sdk") + 1]))

                output = self.base / case
                with mock.patch.dict(os.environ, {"SystemRoot": str(self.base / "Windows")}), \
                        mock.patch.object(WINDOWS_ARCHIVE.shutil, "which", return_value=str(self.base / "cmake.exe")), \
                        mock.patch.object(WINDOWS_ARCHIVE.subprocess, "run", side_effect=consume) as consumer:
                    with self.assertRaisesRegex(ValueError, message):
                        WINDOWS_ARCHIVE.consume_archive(sdk, archive, output)
                self.assertEqual(consumer.call_count, int(case == "wrong-hash"))
                self.assertFalse((output / "sdk-consumption.json").exists())
                self.assertFalse(list(output.glob("extract-*")))

    def test_windows_zip_rejects_path_collisions_and_reserved_names(self):
        for names in (("Toolchain/a", "toolchain/b"), ("toolchain/bin", "toolchain/bin/file"),
                      ("templates/file", "templates/file"), ("SDK-MANIFEST.JSON",),
                      ("toolchain/COM1.txt",), ("templates/name. ",), ("templates/file:stream",),
                      ("templates\\file",)):
            with self.subTest(names=names), self.assertRaisesRegex(ValueError, "Windows SDK path|Unsafe SDK manifest path"):
                WINDOWS_ARCHIVE.member_names({"files": [{"path": name} for name in names]}, "sdk")

    def test_windows_zip_preserves_existing_archive_or_checksum_on_conflict(self):
        sdk, archive = self.windows_zip_fixture()
        checksum = self.write(WINDOWS_ARCHIVE.checksum_file(archive), "old checksum")
        with self.assertRaises(FileExistsError):
            WINDOWS_ARCHIVE.write_archive(sdk, archive)
        self.assertFalse(archive.exists())
        self.assertEqual(checksum.read_text(), "old checksum")
        self.write(archive, "old archive")
        with self.assertRaises(FileExistsError):
            WINDOWS_ARCHIVE.write_archive(sdk, archive)
        self.assertEqual(archive.read_text(), "old archive")

    def test_candidate_archive_bootstrap_uses_verified_extracted_payload(self):
        sdk = self.base / "candidate"
        self.write(sdk / "VERSION", "1.2.3\n")
        seed = self.write(sdk / "toolchain/zanc-selfhost.exe", "pure-Zan seed")
        manifest = WINDOWS_ARCHIVE.candidate_inventory(sdk)
        SDK.identity.atomic_json(sdk / WINDOWS_ARCHIVE.CANDIDATE, manifest)
        archive = self.base / "zan-sdk-candidate-1.2.3-win-x64.zip"
        with self.assertRaises(FileNotFoundError):
            WINDOWS_ARCHIVE.write_archive(sdk, archive)
        WINDOWS_ARCHIVE.write_archive(sdk, archive, candidate=True)

        def bootstrap(payload, output):
            self.assertEqual(payload.parent.parent, output)
            self.assertEqual((payload / seed.relative_to(sdk)).read_bytes(), seed.read_bytes())
            self.assertFalse((payload / WINDOWS_ARCHIVE.MANIFEST).exists())
            return {"version": "zanc2 test"}

        with mock.patch.object(WINDOWS_ARCHIVE, "bootstrap_candidate", side_effect=bootstrap) as probe:
            output = self.base / "acceptance"
            WINDOWS_ARCHIVE.accept_bootstrap(sdk, output, archive)
            probe.assert_called_once()
        receipt = SDK.load(output / WINDOWS_ARCHIVE.BOOTSTRAP_RECEIPT)
        self.assertEqual(receipt["archive"], SDK.identity.required_identity(archive))
        self.assertEqual(receipt["candidate_sha256"], SDK.identity.digest(manifest))
        self.assertEqual(list(output.glob("extract-*")), [])
        self.assertFalse((sdk / WINDOWS_ARCHIVE.RECEIPT).exists())

        seed.write_text("modified", encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "candidate payload changed"):
            WINDOWS_ARCHIVE.accept_bootstrap(sdk, self.base / "modified")
        self.assertFalse((self.base / "modified" / WINDOWS_ARCHIVE.BOOTSTRAP_RECEIPT).exists())

    def test_candidate_bootstrap_builds_core_and_checks_fixed_point(self):
        sdk = self.base / "candidate"
        toolchain = sdk / "toolchain"
        seed = self.write(toolchain / "zanc.exe", "pure-Zan")
        self.write(toolchain / "LLVM-C.dll")
        core = self.write(sdk / "bootstrap/runtime/Core/CoreAbi.zan")
        self.write(sdk / "bootstrap/compiler_sources.txt", "compiler/Driver/Program\n")
        source = self.write(sdk / "bootstrap/compiler/Driver/Program.zan")
        version = "zanc2 test\n"
        token = "sdk-selfhost-consumption-probe"
        wrong_gen3 = False

        def run(command, work, env, log, timeout):
            self.assertNotIn("ZAN_LLVM_LIB", env)
            self.assertNotIn("ZAN_CLANG", env)
            self.assertIn("ZAN_RUNTIME_CACHE_DIR", env)
            if command[1:] == ["--version"]:
                return version
            self.write(log, "probe log")
            if command[1:] == [token]:
                return token + "\n"
            if log.stem == "compile-core":
                self.assertEqual(command[:-1], [str(seed), str(core), "-c", "-O2", "-o"])
                self.assertTrue(Path(command[-1]).parent.name in ("pass", "fail"))
            if log.stem in ("gen2-compile", "gen3-compile"):
                self.assertEqual(work / command[1], source)
                runtime = Path(command[command.index("--runtime-obj") + 1])
                self.assertTrue(runtime.is_file())
                self.assertIn("--no-icon", command)
            if "-o" in command:
                self.write(Path(command[-1]), "different" if wrong_gen3 and log.stem == "gen3-compile" else "binary")
            return ""

        with mock.patch.dict(os.environ, {"SystemRoot": str(self.base / "Windows"), "ZAN_CLANG": "host-clang",
                                          "ZAN_LLVM_LIB": "host-backend"}), \
                mock.patch.object(WINDOWS_ARCHIVE.stage, "run_sdk_probe_step", side_effect=run):
            output = self.base / "pass"
            output.mkdir()
            evidence = WINDOWS_ARCHIVE.bootstrap_candidate(sdk, output)
            self.assertEqual(evidence["version"], version.strip())
            self.assertEqual(evidence["core"], SDK.identity.required_identity(output / "core.obj"))
            self.assertEqual(len(evidence["generations"]), 2)
            output = self.base / "fail"
            output.mkdir()
            wrong_gen3 = True
            with self.assertRaisesRegex(ValueError, "generations differ"):
                WINDOWS_ARCHIVE.bootstrap_candidate(sdk, output)
            self.assertTrue((output / "fixed-point-mismatch.json").is_file())
        self.assertEqual(list(toolchain.glob("bootstrap-gen*.exe")), [])
        self.assertEqual(seed.read_text(), "pure-Zan")

    def test_sdk_inventory_preserves_debugger_bin_and_detects_tampering(self):
        sdk = self.base / "sdk"
        gdb = self.write(sdk / "toolchain/debugger/bin/gdb.exe", "debugger fixture")
        manifest = {"schema": SDK.SCHEMA, "phase": "staged", "validation": "local-build-only",
                    "build_identity_sha256": "a" * 64, "files": SDK.inventory(sdk)}
        manifest["manifest_sha256"] = SDK.identity.digest(manifest)
        SDK.identity.atomic_json(sdk / "sdk-manifest.json", manifest)
        self.assertEqual(SDK.verify_sdk(sdk), manifest)
        gdb.write_text("changed debugger")
        with self.assertRaisesRegex(ValueError, "payload changed"):
            SDK.verify_sdk(sdk)
        gdb.write_text("debugger fixture")
        self.write(sdk / "unlisted.dll")
        with self.assertRaisesRegex(ValueError, "unlisted"):
            SDK.verify_sdk(sdk)

    def test_windows_bootstrap_command_counts_quoted_utf16_arguments(self):
        sources = ["compiler/with space/Program.zan"]
        self.assertEqual(SDK.windows_bootstrap_command("zanc.exe", sources, ["--check-only"]),
                         ["zanc.exe", *sources, "--check-only"])
        with self.assertRaisesRegex(ValueError, "exceeds the Windows command line limit"):
            SDK.windows_bootstrap_command("zanc.exe", ["a " + "b" * 32755], [])
        with self.assertRaisesRegex(ValueError, "exceeds the Windows command line limit"):
            SDK.windows_bootstrap_command("zanc.exe", ["\U0001f680" * 16380], [])

    def test_consumption_receipt_requires_restricted_selfhost_run(self):
        self.check_selfhost_consumption("zanc.exe", None)

    def test_selfhost_default_consumption_uses_zanc_for_templates_and_bootstrap(self):
        self.check_selfhost_consumption("zanc.exe", "zanc-seed.exe")

    def check_selfhost_consumption(self, compiler_name, seed_name):
        sdk = self.base / "sdk"
        toolchain = sdk / "toolchain"
        default_compiler = toolchain / "zanc.exe"
        compiler = self.write(toolchain / compiler_name, "selfhost compiler")
        seed = self.write(toolchain / seed_name, "C bootstrap seed") if seed_name else None
        disabled_seed = toolchain / "zanc.disabled"
        self.write(sdk / "bootstrap/compiler_sources.txt", "# Canonical compiler sources\n\ncompiler/Driver/Program\n")
        bootstrap_source = self.write(sdk / "bootstrap/compiler/Driver/Program.zan")
        stdlib_args = ["--stdlib-path", str(sdk / "stdlib")]
        gen2 = compiler.with_name("bootstrap-gen2.exe")
        gen3 = compiler.with_name("bootstrap-gen3.exe")
        manifest = {"schema": SDK.SCHEMA, "phase": "staged", "validation": "local-build-only",
                    "version": "1.2.3", "build_identity_sha256": "a" * 64, "files": SDK.inventory(sdk)}
        manifest["manifest_sha256"] = SDK.identity.digest(manifest)
        SDK.identity.atomic_json(sdk / "sdk-manifest.json", manifest)
        receipt = sdk / "sdk-consumption.json"
        system = self.base / "Windows"
        token = "sdk-selfhost-consumption-probe"

        def run(command, **options):
            if command[0] == sys.executable:
                self.assertEqual(Path(command[command.index("--zanc") + 1]), default_compiler)
                if seed is not None:
                    self.assertTrue(seed.is_file())
                output = Path(command[command.index("--output") + 1])
                SDK.identity.atomic_json(output / "results.json", {"complete": True, "selected": 1,
                                         "rows": [{"template": "console/test", "status": "pass"}]})
                return subprocess.CompletedProcess(command, 0)
            work, env = options["cwd"], options["env"]
            self.assertEqual(env["PATH"].split(os.pathsep), [str(system / "System32"), str(system)])
            self.assertNotIn("ZAN_CLANG", env)
            self.assertIn("ZAN_RUNTIME_CACHE_DIR", env)
            if seed is not None:
                self.assertFalse(seed.exists())
                self.assertEqual(disabled_seed.read_text(), "C bootstrap seed")
            artifact = work / "probe.exe"
            if command[1:] == ["--version"]:
                if Path(command[0]) in (gen2, gen3):
                    return subprocess.CompletedProcess(command, 0, "zanc 1.2.3 (gen1)\n", "")
                return subprocess.CompletedProcess(command, 0, "zanc 1.2.3 (gen0)\n", "")
            if command[0] in (str(compiler), str(gen2)):
                target = gen2 if command[0] == str(compiler) else gen3
                self.assertEqual(work, sdk / "bootstrap")
                self.assertEqual(work / command[1], bootstrap_source)
                self.assertEqual(command[2:], [*stdlib_args, "--no-icon", "-O2", "-o", str(target)])
                self.write(target)
                return subprocess.CompletedProcess(command, 0, "", "")
            if command[0] == str(gen3):
                source = work / "probe.zan"
                self.assertEqual(command[1:], [str(source), *stdlib_args, "-o", str(artifact)])
                self.assertIn("Console.WriteLine(args[0])", source.read_text(encoding="utf-8"))
                self.write(artifact)
                return subprocess.CompletedProcess(command, 0, "", "")
            self.assertEqual(command, [str(artifact), token])
            return subprocess.CompletedProcess(command, 0, runtime_stdout, "")

        with mock.patch.dict(os.environ, {"SystemRoot": str(system), "ZAN_CLANG": "developer-clang.exe"}), \
                mock.patch.object(SDK.subprocess, "run", side_effect=run):
            args = SimpleNamespace(sdk=sdk, output=self.base / "pass", filter="^console/test$")
            runtime_stdout = token + "\n"
            SDK.consume(args)
            evidence = SDK.load(receipt)["selfhost"]
            self.assertEqual(evidence["compiler"], SDK.identity.required_identity(compiler))
            self.assertEqual(SDK.load(evidence["runtime_log"]["path"])["stdout"], runtime_stdout)
            self.assertEqual(Path(evidence["compile_log"]["path"]).parent, args.output / "selfhost")
            self.assertEqual(Path(evidence["artifact"]["path"]).parent, args.output / "selfhost")
            self.assertEqual([row["artifact"]["path"] for row in evidence["bootstrap"]], [str(gen2), str(gen3)])
            if seed is not None:
                self.assertEqual(seed.read_text(), "C bootstrap seed")
            self.assertFalse(gen2.exists())
            self.assertFalse(gen3.exists())

            args.output = self.base / "fail"
            runtime_stdout = "wrong output"
            with self.assertRaisesRegex(ValueError, "unexpected output"):
                SDK.consume(args)
            self.assertFalse(receipt.exists())
            self.assertEqual(SDK.verify_sdk(sdk), manifest)

    @unittest.skipUnless(os.name == "nt", "Windows SDK diagnostics contract")
    def test_published_selfhost_stderr_diagnostics(self):
        sdk_path = os.environ.get("ZAN_WINDOWS_SDK")
        if not sdk_path:
            self.skipTest("Set ZAN_WINDOWS_SDK to a staged or unpacked Windows SDK")
        sdk = Path(sdk_path).resolve()
        if (sdk / WINDOWS_ARCHIVE.CANDIDATE).is_file():
            WINDOWS_ARCHIVE.verify_candidate(sdk)
        else:
            self.assertEqual(SDK.verify_sdk(sdk)["phase"], "staged")
        toolchain = sdk / "toolchain"
        compiler_name = "zanc-selfhost.exe" if (toolchain / "zanc-selfhost.exe").is_file() else "zanc.exe"
        compiler = toolchain / compiler_name
        stdlib = sdk / "stdlib"
        self.assertTrue(compiler.is_file(), compiler)
        self.assertTrue(stdlib.is_dir(), stdlib)

        system = Path(os.environ["SystemRoot"])
        temp = self.base / "temp"
        temp.mkdir()
        env = {"SystemRoot": str(system), "PATH": os.pathsep.join((str(system / "System32"), str(system))),
               "TEMP": str(temp), "TMP": str(temp)}
        options = {"cwd": self.base, "env": env, "stdin": subprocess.DEVNULL,
                   "capture_output": True, "timeout": 45}
        flag = "--diag-format=jsonl"
        help_result = subprocess.run([str(compiler), "--help"], **options)
        self.assertEqual(help_result.returncode, 0, help_result)
        help_fields = {line.split()[0] for stream in (help_result.stdout, help_result.stderr)
                       for line in stream.splitlines() if line.split()}
        self.assertIn(b"--diag-format", help_fields, help_result)

        # The invalid character escape has a coded lexer diagnostic at the escape.
        prefix = "    char value = "
        source = self.write(self.base / "invalid escape.zan",
                            "class Program { static void Main() {\n" + prefix + "'\\q';\n} }\n")
        artifact = self.base / "invalid escape.exe"
        result = subprocess.run([str(compiler), str(source), "--stdlib-path", str(stdlib),
                                 flag, "-o", str(artifact)], **options)
        self.assertNotEqual(result.returncode, 0, result)
        self.assertEqual(set(self.base.iterdir()), {source, temp}, result)

        self.assertFalse(result.stdout.strip(), result)
        records = [json.loads(line.decode("utf-8")) for line in result.stderr.splitlines() if line.strip()]
        self.assertTrue(records, result)
        self.assertEqual(records[-1]["kind"], "summary", records)
        self.assertGreater(records[-1]["errors"], 0, records)
        errors = [d for d in records[:-1] if d["kind"] == "diagnostic" and d["severity"] == "error"]
        self.assertIn((os.path.normcase(str(source)), 2, len(prefix) + 2, "L0003"),
                      [(os.path.normcase(d["file"]), d["line"], d["col"], d["code"])
                       for d in errors if d["file"]], records)

    def posix_payload(self, sdk, reverse=False):
        files = {"VERSION": "1.2.3\n", "README.txt": "SDK\n", "stdlib/System/Test.zan": "stdlib fixture",
                 "runtime/Core/CoreAbi.zan": "runtime fixture", "accel/HwAes.zan": "accel fixture",
                 "templates/console/console-args/zan.proj": "entry = src/main.zan\n",
                 "examples/html_gallery/zan.proj": "gallery fixture"}
        files.update({"toolchain/" + name: name for name in SDK.POSIX_COMMANDS})
        for name in reversed(files) if reverse else files:
            path = self.write(sdk / name, files[name])
            mode = 0o711 if name.removeprefix("toolchain/") in SDK.POSIX_COMMANDS else 0o600
            path.chmod(mode if reverse else mode | 0o044)
            timestamp = 1700000000 if reverse else 1650000000
            os.utime(path, (timestamp, timestamp))
        (sdk / "templates/empty").mkdir()

    def test_posix_rejects_retired_runtime_but_keeps_wasi_tag(self):
        sdk = self.base / "zan-sdk-1.2.3-linux-x64"
        self.posix_payload(sdk)
        self.write(sdk / "toolchain/wasm32/zanrt_ehtag.o")
        SDK.verify_posix_layout(sdk, "1.2.3")
        self.write(sdk / "toolchain/linux-musl/zanrt_io.o")
        with self.assertRaisesRegex(ValueError, "Obsolete runtime"):
            SDK.verify_posix_layout(sdk, "1.2.3")

    def test_release_precompiled_runtime_plan_and_payload(self):
        repo, build, plan = self.observed_fixture()
        android = ("android-arm64/libc.so", "android-x64/libc.so", "apk-shell/AndroidManifest.xml.bin",
                   "apk-shell/classes.dex", "apk-shell/resources.arsc")
        for name in android:
            self.write(repo / "toolchain" / name)
        self.call("git", "-C", repo, "add", "toolchain")
        self.write(repo / "toolchain/android-arm64/SDL_main.o", "untracked")
        root = build / "pure-zan-rt"
        for rid in SDK.RUNTIME_PROFILES:
            header, names = SDK.runtime_profile(rid)
            for name in names:
                path = self.write(root / rid / name, rid + name)
                header += SDK.identity.file_identity(path)["sha256"] + "  " + name + "\n"
            (root / rid / "zan-runtime.sha256").write_bytes(header.encode("ascii"))
        self.write(root / "win-x64/zanrt_timer.obj", "intermediate")
        command = [sys.executable, "-I", "-B", ROOT / "scripts/sdk_stage_manifest.py",
                   "runtime-bundles", "--repo", repo, "--build", build]
        helper = [sys.executable, "-I", "-B", ROOT / "scripts/release_source_manifest.py"]
        inputs = ["--repo", repo, "--build", build]
        self.call(*helper, "capture", *inputs)
        paths = build / "artifacts.json"
        self.call(*command, "--output", paths)
        self.assertEqual(len(SDK.load(paths)), 193)
        self.call(*helper, "seal", *inputs, "--artifact-list", paths)
        for phase in ("before", "after"):
            self.call(*helper, "verify", *inputs, "--receipt", build / f"test-out/release-source-{phase}.json")
        plan_path = build / "plan.json"
        SDK.identity.atomic_json(plan_path, plan)
        self.call(*command, "--plan", plan_path)
        mappings = SDK.preflight(repo, build, SDK.load(plan_path), False)["mappings"]
        self.assertEqual(len(mappings), 193 + len(android) + 2)
        sdk = repo / "sdk"
        self.call(*command, "--sdk", sdk)
        self.assertFalse((sdk / "toolchain/android-arm64/SDL_main.o").exists())
        self.assertTrue((sdk / "toolchain/apk-shell/classes.dex").is_file())
        self.assertEqual(len(SDK.verify_runtime_payload(sdk)), 193)
        dest = sdk / "toolchain/runtime-bundles"
        extra = self.write(dest / "win-x64/zanrt_timer.obj", "unexpected")
        with self.assertRaisesRegex(ValueError, "Unexpected files"):
            SDK.verify_runtime_payload(sdk)
        extra.unlink()
        self.write(dest / "wasm32/libzancrypto.a", "damaged")
        with self.assertRaisesRegex(ValueError, "SHA-256 mismatch"):
            SDK.verify_runtime_payload(sdk)
        manifest = root / "linux-arm64/zan-runtime.sha256"
        manifest.write_bytes(manifest.read_bytes().replace(b"cpu=generic", b"cpu=wrong"))
        bad = self.call(*command, "--output", build / "bad.json", success=False)
        self.assertIn("SHA-256 mismatch", bad.stderr + bad.stdout)

    def test_posix_archive_is_reproducible_and_keeps_sdk_layout(self):
        name = "zan-sdk-1.2.3-linux-x64"
        archives = []
        for index in (0, 1):
            sdk = self.base / str(index) / name
            self.posix_payload(sdk, reverse=bool(index))
            archive = sdk.with_name(sdk.name + ".tar.gz")
            with mock.patch.dict(os.environ, {"SOURCE_DATE_EPOCH": "12345"}):
                SDK.write_posix_archive(sdk, archive)
            archives.append(archive)
        first, second = archives
        self.assertEqual(first.read_bytes(), second.read_bytes())
        self.assertEqual(first.with_suffix(".gz.sha256").read_bytes(), second.with_suffix(".gz.sha256").read_bytes())
        self.assertEqual(first.read_bytes()[:10], bytes.fromhex("1f8b08000000000002ff"))
        with tarfile.open(first) as tar:
            self.assertEqual(tar.getnames(), sorted(tar.getnames()))
            self.assertTrue(all((m.uid, m.gid, m.uname, m.gname, m.mtime) == (0, 0, "", "", 12345)
                                for m in tar.getmembers()))
            self.assertEqual(tar.getmember(name + "/toolchain/zanc").mode, 0o755)
            self.assertEqual(tar.getmember(name + "/stdlib/System/Test.zan").mode, 0o644)
        sdk, record = SDK.extract_posix_archive(first, self.base / "unpacked")
        self.assertEqual(sdk.name, name)
        self.assertTrue((sdk / "templates/empty").is_dir())
        self.assertEqual((sdk / "stdlib/System/Test.zan").read_text(), "stdlib fixture")
        self.assertEqual(record["sha256"], SDK.identity.file_identity(first)["sha256"])

    def test_posix_archive_rejects_bad_checksum_incomplete_payload_and_unsafe_member(self):
        name = "zan-sdk-1.2.3-macos-arm64"
        sdk = self.base / name
        archive = self.base / (name + ".tar.gz")
        self.posix_payload(sdk)
        runtime_dir = sdk / "runtime"
        disabled_runtime = sdk / "runtime.disabled"
        runtime_dir.rename(disabled_runtime)
        with self.assertRaisesRegex(ValueError, "runtime"):
            SDK.write_posix_archive(sdk, archive)
        self.assertFalse(archive.exists())
        disabled_runtime.rename(runtime_dir)
        compiler = sdk / "toolchain/zanc"
        compiler.unlink()
        with self.assertRaisesRegex(ValueError, "toolchain/zanc"):
            SDK.write_posix_archive(sdk, archive)
        self.write(compiler).chmod(0o755)
        SDK.write_posix_archive(sdk, archive)
        checksum = archive.with_suffix(".gz.sha256")
        checksum.write_bytes(b"wrong checksum\n")
        with self.assertRaisesRegex(ValueError, "checksum mismatch"):
            SDK.extract_posix_archive(archive, self.base / "bad-checksum")
        with tarfile.open(archive, "w:gz") as tar:
            entry = tarfile.TarInfo(name + "/../escaped")
            tar.addfile(entry)
        checksum.write_bytes(SDK.posix_checksum(archive, SDK.identity.file_identity(archive)))
        with self.assertRaisesRegex(ValueError, "Unsafe SDK manifest path"):
            SDK.extract_posix_archive(archive, self.base / "bad-path")
        self.assertFalse((self.base / "bad-path/escaped").exists())

    def test_posix_archive_rejects_case_and_unicode_path_aliases(self):
        name = "zan-sdk-1.2.3-macos-arm64"
        archive = self.base / (name + ".tar.gz")
        output = self.base / "unpacked"
        for first, second in (("toolchain/zanc", "toolchain/ZANC"),
                              ("examples/caf\u00e9.zan", "examples/cafe\u0301.zan"),
                              ("templates/Console/one", "templates/console/two")):
            with self.subTest(first=first, second=second):
                with tarfile.open(archive, "w:gz") as tar:
                    root = tarfile.TarInfo(name)
                    root.type = tarfile.DIRTYPE
                    tar.addfile(root)
                    for path in (first, second):
                        tar.addfile(tarfile.TarInfo(f"{name}/{path}"))
                checksum = archive.with_suffix(".gz.sha256")
                checksum.write_bytes(SDK.posix_checksum(archive, SDK.identity.file_identity(archive)))
                with self.assertRaisesRegex(ValueError, "Aliased SDK archive paths"):
                    SDK.extract_posix_archive(archive, output)
                self.assertFalse(output.exists())

    def test_macos_archive_audits_every_command_before_running_probes(self):
        sdk = self.base / "zan-sdk-1.2.3-macos-arm64"
        self.posix_payload(sdk)
        archive = sdk.with_name(sdk.name + ".tar.gz")
        SDK.write_posix_archive(sdk, archive)
        output = self.base / "consumption"
        version = " (compatibility version 1.0.0, current version 1.0.0)"
        zstd = "/opt/homebrew/opt/zstd/lib/libzstd.1.dylib"
        llvm = "@rpath/libLLVM.dylib"

        def run(command, **options):
            self.assertEqual(command[:4], ["/usr/bin/otool", "-arch", "all", "-L"])
            self.assertEqual(options["env"]["PATH"], "/usr/bin:/bin")
            self.assertNotIn("DYLD_LIBRARY_PATH", options["env"])
            binary = Path(command[4])
            self.assertEqual(binary.parents[2].parent, output)
            system = "/usr/lib/libSystem.B.dylib" + version
            lines = [f"{binary}:", f"\t{system}"]
            if binary.name == "llvm-ar":
                lines = [f"{binary} (architecture arm64):", f"\t{system}",
                         f"{binary} (architecture x86_64):", f"\t{llvm}{version}"]
            if binary.name == "zanc":
                lines.append(f"\t{zstd}{version}")
            return subprocess.CompletedProcess(command, 0, "\n".join(lines) + "\n", "")

        with mock.patch.object(SDK.subprocess, "run", side_effect=run), \
                mock.patch.dict(os.environ, {"DYLD_LIBRARY_PATH": "/opt/homebrew/lib"}), \
                self.assertRaisesRegex(ValueError, "non-system dylibs") as failure:
            SDK.consume_archive(archive, output)
        self.assertEqual(str(failure.exception).splitlines()[1:],
                         [f"  toolchain/llvm-ar -> {llvm}", f"  toolchain/zanc -> {zstd}"])
        self.assertEqual({log.stem for log in (output / "macho-dependencies").glob("*.json")},
                         set(SDK.POSIX_COMMANDS))
        self.assertFalse((output / "acceptance").exists())
        self.assertFalse((output / "sdk-consumption.json").exists())

    def test_macos_relocation_stages_and_signs_transitive_libraries(self):
        sdk = self.base / "sdk"
        self.posix_payload(sdk)
        archiver = self.write(self.base / "llvm/bin/llvm-ar")
        llvm = self.write(self.base / "llvm/lib/libLLVM.dylib", "LLVM runtime")
        zstd = self.write(self.base / "zstd/lib/libzstd.1.dylib", "zstd runtime")
        self.write(self.base / "llvm/LICENSE.TXT", "LLVM license")
        self.write(self.base / "zstd/LICENSE", "zstd license")
        system = "/usr/lib/libSystem.B.dylib"
        llvm_id = "@rpath/libLLVM.dylib"
        dependencies = {"llvm-ar": [llvm_id], llvm.name: [llvm_id, zstd.as_posix()], zstd.name: [zstd.as_posix()]}
        original = {file: file.read_bytes() for file in (archiver, llvm, zstd)}
        signed, verified = set(), set()
        compatibility = " (compatibility version 1.0.0, current version 1.0.0)"

        def run(command, **options):
            binary = Path(command[-1])
            self.assertTrue(binary.is_relative_to(sdk / "toolchain"))
            self.assertNotIn("DYLD_LIBRARY_PATH", options["env"])
            if command[0] == "/usr/bin/otool":
                if command[3] == "-l":
                    stdout = ("Load command 0\n          cmd LC_RPATH\n      cmdsize 40\n"
                              "         path @loader_path/../lib (offset 12)\n")
                else:
                    names = [system, *dependencies.get(binary.name, [])]
                    stdout = f"{binary}:\n" + "".join(f"\t{name}{compatibility}\n" for name in names)
                return subprocess.CompletedProcess(command, 0, stdout, "")
            if command[0] == "/usr/bin/install_name_tool":
                changes = iter(command[1:-1])
                for flag in changes:
                    if flag == "-change":
                        old, new = next(changes), next(changes)
                        dependencies[binary.name].remove(old)
                        dependencies[binary.name].append(new)
                    elif flag == "-id":
                        dependencies[binary.name][0] = next(changes)
                    else:
                        self.assertEqual(flag, "-delete_rpath")
                        self.assertEqual(next(changes), "@loader_path/../lib")
            else:
                self.assertEqual(command[0], "/usr/bin/codesign")
                if command[1:4] == ["--force", "--sign", "-"]:
                    signed.add(binary.name)
                else:
                    self.assertEqual(command[1:-1], ["--verify", "--strict"])
                    self.assertIn(binary.name, signed)
                    verified.add(binary.name)
            return subprocess.CompletedProcess(command, 0)

        with mock.patch.object(SDK.subprocess, "run", side_effect=run):
            SDK.relocate_macos_commands(sdk, self.base / "build", archiver, [llvm.parent, zstd.parent])
            lib = sdk / "toolchain/lib"
            self.assertEqual({file.name: file.read_bytes() for file in lib.glob("*.dylib")},
                             {llvm.name: original[llvm], zstd.name: original[zstd]})
            self.assertEqual((lib / "licenses/llvm/LICENSE.TXT").read_text(), "LLVM license")
            self.assertEqual((lib / "licenses/zstd/LICENSE").read_text(), "zstd license")
            self.assertEqual(dependencies["llvm-ar"], ["@loader_path/lib/libLLVM.dylib"])
            self.assertEqual(dependencies[llvm.name], ["@loader_path/libLLVM.dylib", "@loader_path/libzstd.1.dylib"])
            self.assertEqual(signed, {"llvm-ar", llvm.name, zstd.name})
            self.assertEqual(verified, signed)
            self.assertEqual({file: file.read_bytes() for file in original}, original)
            foreign = self.write(self.base / "unapproved/libForeign.dylib")
            with self.assertRaisesRegex(ValueError, "configured library directories"):
                SDK.resolve_macos_library(foreign.as_posix(), llvm, {llvm.parent, zstd.parent})
            dependencies[zstd.name].append("@loader_path/missing.dylib")
            with self.assertRaisesRegex(ValueError, "libzstd[.]1[.]dylib -> @loader_path/missing[.]dylib"):
                SDK.audit_macos_commands(sdk, self.base / "audit", {})

    @unittest.skipUnless(os.name == "posix" and shutil.which("cmake"), "POSIX shell and CMake contract")
    def test_posix_shell_packaging_and_archive_consumption(self):
        repo = self.base / "fixture"
        self.posix_payload(repo)
        scripts = repo / "scripts"
        scripts.mkdir()
        for name in ("package_bundle.sh", "sdk_stage_manifest.py", "release_source_manifest.py"):
            shutil.copyfile(ROOT / "scripts" / name, scripts / name)
        build = repo / "build"
        (repo / "toolchain").rename(build)
        self.write(build / "linux-riscv64/sysroot-marker")
        template = repo / "templates/console/console-args"
        self.write(template / "src/main.zan", "template {{NAME}}\n")
        self.write(repo / ".gitignore", "/build/\n/out/\n*.db\n")
        self.write(template / ".gitignore", "/scratch/\n")
        self.write(template / "seed.db", "tracked template asset")
        self.write(template / "work.db", "ignored local database")
        self.write(template / "scratch/upload.bin", "ignored local upload")
        self.write(repo / "src/runtime/Core/CoreAbi.zan", "runtime fixture")
        self.write(repo / "src/accel/HwAes.zan", "accel fixture")
        self.write(repo / "toolchain/hap-shell/README.md", "hap shell fixture")
        self.write(repo / "toolchain/ntdll.def", "EXPORTS\n")
        self.write(repo / "scripts/compiler_sources.txt", "# bootstrap\ncompiler/Driver/Program\n")
        self.write(repo / "src/compiler/Driver/Program.zan", "bootstrap program fixture")
        self.call("git", "-C", repo, "init", "-q")
        self.call("git", "-C", repo, "add", ".gitignore", "VERSION", "stdlib", "templates", "src/runtime", "src/accel", "toolchain/hap-shell", "toolchain/ntdll.def", "scripts/compiler_sources.txt", "src/compiler")
        self.call("git", "-C", repo, "add", "-f", "templates/console/console-args/seed.db")
        self.write(build / "llvm-ar", r"""#!/bin/sh
set -eu
case "$1" in
  --format=gnu) test "$2" = rcsD; test -s "$4"; printf 'fixture indexed archive\n' > "$3" ;;
  t) test -s "$2"; printf 'fixture.o\n' ;;
  *) exit 1 ;;
esac
""").chmod(0o755)
        compiler = r"""#!/bin/sh
set -eu
sdk=$(cd "$(dirname "$0")/.." && pwd)
test -f "$sdk/stdlib/System/Test.zan"
test -f "$sdk/runtime/Core/CoreAbi.zan"
test -f "$sdk/accel/HwAes.zan"
test -d "$ZAN_RUNTIME_CACHE_DIR" || mkdir -p "$ZAN_RUNTIME_CACHE_DIR"
test "$PATH" = /usr/bin:/bin
test -z "${ZAN_LLVM_AR:-}${LLVM_AR:-}${LD_LIBRARY_PATH:-}${DYLD_LIBRARY_PATH:-}${ZAN_CLANG:-}"
test -d "$HOME"
if [ "$2" = --auto-stdlib ]; then
    test "$4" = -o
    "$sdk/toolchain/llvm-ar" --format=gnu rcsD "$5" "$1"
else
    test "$2" = -o
    test "$4" = --stdlib-path
    test "$5" = "$sdk/stdlib"
    grep -qx 'template TplProbe' "$1"
    printf '%s\n' '#!/bin/sh' 'test "$1" = --json' 'test "$(wc -w < "$2")" -eq 2' \
        'printf '\''{"files":[{"name":"%s","words":2}]}\n'\'' "$2"' > "$3"
    chmod +x "$3"
fi
"""
        self.write(build / "zanc", compiler).chmod(0o755)
        env = dict(os.environ, LLVM_AR="developer-llvm-ar", ZAN_CLANG="developer-clang",
                   LD_LIBRARY_PATH="/developer/lib", DYLD_LIBRARY_PATH="/developer/lib", SOURCE_DATE_EPOCH="0")
        pack = ("bash", scripts / "package_bundle.sh", "linux", "x64")
        self.call(*pack, env=env)
        dedicated_build = repo / "existing-build"
        build.rename(dedicated_build)
        build = dedicated_build
        pack += (build,)
        archive = repo / "out/zan-sdk-1.2.3-linux-x64.tar.gz"
        initial = archive.read_bytes()
        root = archive.name.removesuffix(".tar.gz")
        with tarfile.open(archive) as tar:
            names = set(tar.getnames())
            self.assertIn(f"{root}/toolchain/linux-riscv64/sysroot-marker", names)
            self.assertIn(f"{root}/toolchain/hap-shell/README.md", names)
            self.assertIn(f"{root}/toolchain/ntdll.def", names)
            self.assertIn(f"{root}/bootstrap/compiler_sources.txt", names)
            self.assertIn(f"{root}/bootstrap/compiler/Driver/Program.zan", names)
            self.assertIn(f"{root}/bootstrap/runtime/Core/CoreAbi.zan", names)
            self.assertIn(f"{root}/examples/html_gallery/zan.proj", names)
            self.assertIn(f"{root}/templates/console/console-args/.gitignore", names)
            self.assertIn(f"{root}/templates/console/console-args/seed.db", names)
            self.assertNotIn(f"{root}/templates/console/console-args/work.db", names)
            self.assertNotIn(f"{root}/templates/console/console-args/scratch/upload.bin", names)
            self.assertNotIn(f"{root}/.gitignore", names)
        self.write(template / "work.db", "changed ignored database")
        self.call(*pack, env=env)
        self.assertEqual(archive.read_bytes(), initial)
        (build / "zan-check").unlink()
        result = self.call(*pack, env=env, success=False)
        self.assertIn("zan-check", result.stderr)
        self.assertEqual(archive.read_bytes(), initial)
        self.write(build / "zan-check", "zan-check").chmod(0o755)
        self.write(build / "zanc", compiler.replace('"words":2', '"words":1')).chmod(0o755)
        passed_archive_dir = self.base / "passing-sdk"
        (repo / "out").rename(passed_archive_dir)
        self.call(*pack, env=env)
        shutil.rmtree(build)
        self.call(sys.executable, "-I", "-B", ROOT / "scripts/sdk_stage_manifest.py", "consume-archive",
                  "--archive", passed_archive_dir / archive.name, "--output", self.base / "passed", env=env)
        receipt = SDK.load(self.base / "passed/sdk-consumption.json")
        self.assertEqual(receipt["phase"], "archive-consumed")
        self.assertEqual(receipt["archive"]["sha256"], SDK.identity.file_identity(passed_archive_dir / archive.name)["sha256"])
        self.assertEqual(receipt["selected"], 1)
        self.assertTrue(SDK.load(receipt["runs"][0]["log"]["path"])["stdout"].strip())
        self.assertEqual(SDK.load(receipt["static_library"]["members_log"]["path"])["stdout"].strip(), "fixture.o")
        self.assertFalse(list((self.base / "passed").glob("extract-*")))
        result = self.call(sys.executable, "-I", "-B", ROOT / "scripts/sdk_stage_manifest.py", "consume-archive",
                           "--archive", archive, "--output", self.base / "failed", env=env, success=False)
        self.assertIn("returned unexpected file statistics", result.stderr)
        self.assertFalse((self.base / "failed/sdk-consumption.json").exists())

    @unittest.skipUnless(os.name == "posix", "POSIX AI/MCP SDK bundle contract")
    def test_posix_ai_bundle_ships_mcp_knowledge_and_llms_txt(self):
        repo = self.base / "ai-fixture"
        self.posix_payload(repo)
        scripts = repo / "scripts"
        scripts.mkdir()
        for name in ("package_bundle.sh", "sdk_stage_manifest.py", "release_source_manifest.py", "prepare_sdk_ai.py"):
            shutil.copyfile(ROOT / "scripts" / name, scripts / name)
        build = repo / "build"
        (repo / "toolchain").rename(build)
        self.write(build / "zan-mcp", "#!/bin/sh\necho mcp\n").chmod(0o755)
        for name in ("symbols.json", "gallery.json", "packages-catalog.json", "examples-catalog.json"):
            self.write(build / "knowledge" / name, "{}\n")
        self.write(repo / "src/runtime/Core/CoreAbi.zan", "runtime fixture")
        self.write(repo / "src/accel/HwAes.zan", "accel fixture")
        self.write(repo / "tools/ai_pack/AGENTS.md", "# Agents\n")
        self.write(repo / "tools/ai_pack/docs/AI_README.md", "# AI README\n")
        self.write(repo / "tools/ai_pack/docs/AI_ONBOARDING.md", "# Onboarding\n")
        self.write(repo / "tools/ai_pack/skills/zan-development/SKILL.md",
                   "---\nname: zan-development\ndescription: Zan coding workflow\n---\n")
        self.write(repo / "tools/mcp_server/gallery.json", '{"entries":[]}\n')
        self.write(repo / ".gitignore", "/build/\n/out/\n")
        self.call("git", "-C", repo, "init", "-q")
        self.call("git", "-C", repo, "add", ".gitignore", "VERSION", "stdlib", "templates", "examples",
                  "src/runtime", "src/accel", "tools/ai_pack", "tools/mcp_server/gallery.json")

        env = dict(os.environ, ZAN_SDK_AI_BUNDLE="1", SOURCE_DATE_EPOCH="0")
        pack = ("bash", scripts / "package_bundle.sh", "linux", "x64")
        self.call(*pack, env=env)
        archive = repo / "out/zan-sdk-1.2.3-linux-x64.tar.gz"
        root = archive.name.removesuffix(".tar.gz")
        with tarfile.open(archive) as tar:
            names = set(tar.getnames())
            for rel in ("tools/zan-mcp", "knowledge/symbols.json", "knowledge/gallery.json",
                        "knowledge/packages-catalog.json", "knowledge/examples-catalog.json",
                        "knowledge/gallery.seed.json", "AI_README.md", "docs/AI_ONBOARDING.md",
                        "ai/AGENTS.md", "ai/skills/zan-development/SKILL.md", "llms.txt"):
                self.assertIn(f"{root}/{rel}", names)
            self.assertEqual(tar.getmember(f"{root}/tools/zan-mcp").mode, 0o755)
            llms = tar.extractfile(f"{root}/llms.txt").read().decode("utf-8")
            self.assertIn("tools/zan-mcp --stdio <project>", llms)
            self.assertIn("toolchain/zan: unified CLI", llms)
            self.assertIn("knowledge/symbols.json", llms)
            self.assertIn("ai/skills/zan-development/SKILL.md", llms)

        (build / "zan-mcp").unlink()
        fail_mcp = self.call(*pack, env=env, success=False)
        self.assertIn("zan-mcp missing", fail_mcp.stderr)
        self.write(build / "zan-mcp", "#!/bin/sh\necho mcp\n").chmod(0o755)
        (build / "knowledge/symbols.json").unlink()
        fail_know = self.call(*pack, env=env, success=False)
        self.assertIn("symbols.json missing", fail_know.stderr)

    def test_posix_workflows_consume_the_uploaded_archive(self):
        text = (ROOT / ".github/workflows/release.yml").read_text(encoding="utf-8")
        for platform, next_job in (("linux", "macos"), ("macos", "windows")):
            with self.subTest(platform=platform):
                job = text[text.index(f"  {platform}:\n"):text.index(f"  {next_job}:\n")]
                pack = job.index(f"bash scripts/package_bundle.sh {platform}")
                self.assertLess(job.index("--target pure_zan_runtime"), job.index("prepare_sdk_ai.py prepare"))
                self.assertLess(job.index("prepare_sdk_ai.py prepare"), job.index("release_source_manifest.py seal"))
                self.assertIn("--artifact-list build/test-out/runtime-artifacts.json", job)
                self.assertIn("--artifact build/zan-mcp", job)
                self.assertIn("--artifact build/knowledge/symbols.json", job)
                self.assertIn("ZAN_SDK_RUNTIME_BUNDLES=1 ZAN_SDK_AI_BUNDLE=1 bash scripts/package_bundle.sh", job)
                consume = job.index("sdk_stage_manifest.py consume-archive --web")
                upload = job.index(f"name: zan-sdk-{platform}-")
                self.assertLess(job.index("-P scripts/release_quality_gate.cmake"), pack)
                self.assertLess(pack, consume)
                self.assertLess(consume, upload)
                self.assertIn("SDK_ARCHIVE: ${{ steps.bundle.outputs.archive }}", job)
                self.assertIn('--archive "$SDK_ARCHIVE"', job)
                self.assertIn("${{ steps.bundle.outputs.archive }}\n", job[upload:])
                self.assertIn("${{ steps.bundle.outputs.archive }}.sha256", job[upload:])
                self.assertNotIn("if: always()", job[job.rindex("      - uses:", 0, upload):upload])

    def test_windows_workflow_prepares_before_seal_and_packages_platform_root(self):
        text = (ROOT / ".github/workflows/release.yml").read_text(encoding="utf-8")
        windows = text[text.index("  windows:"):text.index("  release:")]
        self.assertIn("ZAN_LLVM_AR_EXECUTABLE", windows)
        capture = windows.index("-Action Capture")
        build = windows.index("cmake --build build -j")
        prepare = windows.index("package_windows_sdk.ps1 -Action Prepare")
        plan = windows.index("package_windows_sdk.ps1 -Action Plan")
        self.assertIn("-Action Plan -IncludeRuntimeBundles", windows)
        self.assertLess(windows.index("--target pure_zan_runtime"), plan)
        seal = windows.index("-Action Seal")
        self.assertLess(windows.index("$releaseNative += $llvmBackend"), capture)
        self.assertLess(capture, build)
        self.assertLess(build, prepare)
        self.assertLess(prepare, plan)
        self.assertLess(plan, seal)
        gate = windows.index("-P scripts/release_quality_gate.cmake")
        publish = windows.index("package_windows_sdk.ps1 -Action Stage")
        self.assertLess(seal, gate)
        self.assertLess(gate, publish)
        package = windows.index("sdk_windows_archive.py write --sdk dist/win-x64")
        consume = windows.index("sdk_windows_archive.py consume --sdk dist/win-x64 --web")
        upload = windows.index("name: zan-sdk-win-x64")
        self.assertLess(publish, package)
        self.assertLess(package, consume)
        self.assertLess(consume, upload)
        self.assertIn("SDK_ARCHIVE: ${{ steps.bundle.outputs.archive }}", windows)
        self.assertIn("--archive $env:SDK_ARCHIVE", windows)
        self.assertIn("${{ steps.bundle.outputs.archive }}.sha256", windows[upload:])
        self.assertNotIn("if: always()", windows[windows.rindex("      - uses:", 0, upload):upload])


if __name__ == "__main__":
    unittest.main()
