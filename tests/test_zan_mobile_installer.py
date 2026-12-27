"""Unit tests plus SDK-backed checks for the mobile installer adapter."""

import contextlib
import datetime as dt
import importlib.util
import io
import json
import os
from pathlib import Path
import plistlib
import secrets
import shutil
import ssl
import subprocess
import tempfile
import time
import unittest
from unittest.mock import patch
import zipfile


ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location("mobile", ROOT / "scripts/zan_mobile_installer.py")
mobile = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(mobile)


class MobileTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix="zan mobile ")
        self.addCleanup(temp.cleanup)
        self.work = Path(temp.name)
        self.out = self.work / "输出 目录"
        self.out.mkdir()

    def build(self, target, source, signing=None):
        ext = {"android": ".apk", "ios": ".ipa", "ohos": ".hap"}[target]
        output = self.out / ("new" + ext)
        result = mobile.build_mobile(target, source, output, {} if signing is None else signing)
        self.assertIsNone(result)
        self.assertEqual(list(self.out.iterdir()), [output])
        return output


class InputTest(MobileTest):
    def test_invalid_requests(self):
        apk = self.work / "app.apk"
        apk.write_bytes(b"input")
        for target, source, dest, signing in [
            ("other", apk, self.out / "bad.apk", {}),
            ("android", apk, apk, {}),
            ("android", apk, self.out / "bad.ipa", {}),
            ("android", apk, self.out / "bad.apk", None),
            ("ios", apk, self.out / "bad.ipa", {}),
            ("ohos", self.work / "missing.hap", self.out / "bad.hap", {}),
        ]:
            with self.subTest(target=target, dest=dest), self.assertRaises(ValueError):
                mobile.build_mobile(target, source, dest, signing)
        self.assertEqual(apk.read_bytes(), b"input")
        self.assertFalse(list(self.out.iterdir()))


class AndroidTest(MobileTest):
    def setUp(self):
        super().setUp()
        self.source = self.work / "input app.apk"
        self.source.write_bytes(b"unsigned")
        self.store = self.work / "signing key.jks"
        self.store.write_bytes(b"store")
        self.options = dict(keystore=self.store, key_alias="release", store_pass_env="TEST_STORE",
                            key_pass_env="TEST_KEY")

    def test_sign_then_verify_staged_bytes(self):
        stages = []

        def run(cmd, **kwargs):
            self.assertNotIn("private-store", str(cmd))
            self.assertNotIn("private-key", str(cmd))
            self.assertEqual(kwargs["stderr"], subprocess.DEVNULL)
            self.assertEqual(kwargs["stdin"], subprocess.DEVNULL)
            stages.append(cmd[1])
            if cmd[1] == "sign":
                self.assertIn("env:TEST_STORE", cmd)
                self.assertIn("env:TEST_KEY", cmd)
                self.assertEqual(cmd[-1], str(self.source))
                Path(cmd[cmd.index("--out") + 1]).write_bytes(b"signed")
            else:
                self.assertEqual(Path(cmd[-1]).read_bytes(), b"signed")
            return subprocess.CompletedProcess(cmd, 0, b"Verifies\nNumber of signers: 1\r\n")

        with patch.dict(os.environ, TEST_STORE="private-store", TEST_KEY="private-key"), \
                patch.object(mobile, "_apksigner", return_value=["apksigner"]), \
                patch.object(subprocess, "run", side_effect=run):
            output = self.build("android", self.source, self.options)
        self.assertEqual(stages, ["sign", "verify"])
        self.assertEqual(output.read_bytes(), b"signed")
        self.assertEqual(self.source.read_bytes(), b"unsigned")

    def test_changed_apk_after_verification_preserves_output(self):
        def verify(work, cmd, step, **kwargs):
            self.assertEqual(step, "apksigner verify")
            Path(cmd[-1]).write_bytes(b"replaced")
            return b"Number of signers: 1\n"

        output = self.out / "new.apk"
        output.write_bytes(b"previous")
        with patch.object(mobile, "_apksigner", return_value=["apksigner"]), \
                patch.object(mobile, "_run", side_effect=verify), \
                self.assertRaisesRegex(RuntimeError, "changed"):
            self.build("android", self.source)
        self.assertEqual(output.read_bytes(), b"previous")
        self.assertEqual(self.source.read_bytes(), b"unsigned")

    def test_invalid_signing_never_falls_back_to_verification(self):
        with patch.dict(os.environ, TEST_STORE="", TEST_KEY=""), patch.object(subprocess, "run") as run:
            for opts in (self.options, {"password": "private"}, {"keystore": self.store}):
                with self.assertRaises(ValueError) as caught:
                    self.build("android", self.source, opts)
                self.assertNotIn("private", str(caught.exception))
            run.assert_not_called()

    def test_signer_success_without_output_stops_before_verification(self):
        with patch.dict(os.environ, TEST_STORE="private"), \
                patch.object(mobile, "_apksigner", return_value=["apksigner"]), \
                patch.object(mobile, "_run") as run, self.assertRaises(ValueError):
            options = self.options.copy()
            del options["key_pass_env"]
            self.build("android", self.source, options)
        run.assert_called_once()
        self.assertEqual(run.call_args.args[1].count("env:TEST_STORE"), 2)
        self.assertFalse(list(self.out.iterdir()))

    def test_missing_tool_bad_status_and_missing_signer_preserve_old_output(self):
        output = self.out / "new.apk"
        output.write_bytes(b"old")
        log = io.StringIO()
        for failure in (FileNotFoundError("private"), subprocess.TimeoutExpired("private", 1),
                        subprocess.CompletedProcess([], 1, b"private", b"private"),
                        subprocess.CompletedProcess([], 0, b"Number of signers: 0\n")):
            with patch.object(mobile, "_apksigner", return_value=["apksigner"]), \
                    patch.object(subprocess, "run", side_effect=[failure]), \
                    contextlib.redirect_stdout(log), contextlib.redirect_stderr(log), \
                    self.assertRaises(RuntimeError) as caught:
                self.build("android", self.source)
            self.assertNotIn("private", str(caught.exception))
            self.assertEqual(output.read_bytes(), b"old")
            self.assertEqual(list(self.out.iterdir()), [output])
        self.assertEqual(log.getvalue(), "")

    def test_real_apksigner_round_trip_and_tampering(self):
        shell = ROOT / "toolchain/apk-shell"
        if not (shutil.which("keytool") and shutil.which("java") and
                (shell / "apksigner.jar").is_file() and (shell / "AndroidManifest.xml").is_file() and
                subprocess.run(["java", "-version"], capture_output=True, stdin=subprocess.DEVNULL).returncode == 0):
            self.skipTest("APK shell and JDK required")
        with zipfile.ZipFile(self.source, "w") as archive:
            archive.write(shell / "AndroidManifest.xml", "AndroidManifest.xml")
            archive.writestr("assets/test", b"unsigned bytes")
        with self.assertRaises(RuntimeError):
            self.build("android", self.source)
        self.store.unlink()
        with patch.dict(os.environ, TEST_STORE=secrets.token_hex(16), TEST_KEY=secrets.token_hex(16)):
            subprocess.run(["keytool", "-genkeypair", "-storetype", "JKS", "-keystore", str(self.store),
                            "-storepass:env", "TEST_STORE", "-keypass:env", "TEST_KEY", "-alias", "release",
                            "-keyalg", "RSA", "-keysize", "2048", "-dname", "CN=Test", "-validity", "1"],
                           cwd=self.work, check=True, capture_output=True, stdin=subprocess.DEVNULL, timeout=60)
            signed = self.build("android", self.source, self.options).replace(self.work / "signed.apk")
        output = self.build("android", signed)
        self.assertEqual(output.read_bytes(), signed.read_bytes())
        with zipfile.ZipFile(signed, "a") as archive:
            archive.writestr("assets/added", b"tamper")
        with self.assertRaises(RuntimeError):
            self.build("android", signed)
        self.assertNotEqual(output.read_bytes(), signed.read_bytes())


class OhosTest(MobileTest):
    def setUp(self):
        super().setUp()
        self.jar = self.work / "hap-sign-tool.jar"
        self.jar.write_bytes(b"jar")
        self.source = self.work / "app.hap"
        with zipfile.ZipFile(self.source, "w") as archive:
            archive.writestr("module.json", json.dumps({"app": {"bundleName": "dev.zan"}}))
        self.bundle = {"bundle-name": "dev.zan", "development-certificate": ssl.DER_cert_to_PEM_cert(b"app")}
        self.validity = {"not-before": 1, "not-after": int(time.time()) + 3600}
        self.report = {"verifiedPassed": True, "content": {"validity": self.validity, "type": "debug",
                                                         "bundle-info": self.bundle}}

    def tool(self, work, cmd, step):
        self.assertEqual(cmd[:3], ["java", "-jar", str(self.jar)])
        if cmd[3] == "verify-app":
            self.assertEqual(Path(cmd[cmd.index("-inFile") + 1]).read_bytes(), self.source.read_bytes())
            chain = ssl.DER_cert_to_PEM_cert(b"root") + ssl.DER_cert_to_PEM_cert(b"app")
            Path(cmd[cmd.index("-outCertChain") + 1]).write_text(chain, encoding="ascii")
            Path(cmd[cmd.index("-outProfile") + 1]).write_bytes(b"profile")
        else:
            self.assertEqual(cmd[3], "verify-profile")
            self.assertEqual(Path(cmd[cmd.index("-inFile") + 1]).read_bytes(), b"profile")
            Path(cmd[cmd.index("-outFile") + 1]).write_bytes(json.dumps(self.report).encode())

    def test_checked_profile_and_unordered_chain(self):
        with patch.dict(os.environ, ZAN_OHOS_HAP_SIGN_TOOL=str(self.jar)), \
                patch.object(mobile, "_jar", return_value=["java", "-jar", str(self.jar)]), \
                patch.object(mobile, "_run", side_effect=self.tool) as run:
            output = self.build("ohos", self.source)
        self.assertEqual(run.call_count, 2)
        self.assertEqual(output.read_bytes(), self.source.read_bytes())

    def test_changed_hap_during_profile_verification(self):
        def verify(work, cmd, step):
            self.tool(work, cmd, step)
            if cmd[3] == "verify-profile":
                with (work / "package.hap").open("r+b") as stream:
                    stream.seek(10)
                    stream.write(b"XX")

        with patch.object(mobile, "_jar", return_value=["java", "-jar", str(self.jar)]), \
                patch.object(mobile, "_run", side_effect=verify), self.assertRaisesRegex(RuntimeError, "changed"):
            self.build("ohos", self.source, {"hap_sign_tool": self.jar})
        self.assertFalse(list(self.out.iterdir()))

    def test_failed_expired_or_unrelated_profile(self):
        for obj, key, bad in [(self.report, "verifiedPassed", False), (self.validity, "not-after", 2),
                              (self.bundle, "bundle-name", "other"),
                              (self.bundle, "development-certificate", ssl.DER_cert_to_PEM_cert(b"other"))]:
            with self.subTest(key=key), patch.dict(obj, {key: bad}), \
                    patch.object(mobile, "_jar", return_value=["java", "-jar", str(self.jar)]), \
                    patch.object(mobile, "_run", side_effect=self.tool), self.assertRaises(RuntimeError):
                self.build("ohos", self.source, {"hap_sign_tool": self.jar})
            self.assertFalse(list(self.out.iterdir()))

    def test_missing_evidence_and_signing_secrets_are_rejected(self):
        with patch.object(mobile, "_jar", return_value=["java"]), patch.object(mobile, "_run") as run:
            with self.assertRaises(ValueError):
                self.build("ohos", self.source, {"hap_sign_tool": self.jar, "keyPwd": "private"})
            run.assert_not_called()
            with self.assertRaises(ValueError):
                self.build("ohos", self.source, {"hap_sign_tool": self.jar})
        self.assertFalse(list(self.out.iterdir()))

    def test_real_hap_tool_rejects_unsigned_package(self):
        if not os.getenv("ZAN_OHOS_HAP_SIGN_TOOL"):
            self.skipTest("Set ZAN_OHOS_HAP_SIGN_TOOL to exercise DevEco")
        with self.assertRaisesRegex(RuntimeError, r"hap-sign-tool verify-app failed"):
            self.build("ohos", self.source)
        self.assertFalse(list(self.out.iterdir()))

class IosTest(MobileTest):
    def setUp(self):
        super().setUp()
        self.source = self.work / "app.ipa"
        self.archive = self.work / "demo.xcarchive"
        self.archive.mkdir()
        self.options = self.work / "Export Options.plist"
        self.options.write_bytes(plistlib.dumps({"method": "development"}))
        self.signing = {"export_options_plist": self.options}
        self.profile = {"ExpirationDate": dt.datetime(2099, 1, 1), "DeveloperCertificates": [b"leaf"],
                        "ProvisionedDevices": ["device"], "Entitlements": {"application-identifier": "TEAM.*"}}
        self.ipa()

    def ipa(self, platform="iPhoneOS", extra=None):
        info = {"CFBundleSupportedPlatforms": [platform], "CFBundleIdentifier": "dev.zan"}
        with zipfile.ZipFile(self.source, "w") as archive:
            archive.writestr("Payload/Demo.app/Info.plist", plistlib.dumps(info))
            archive.writestr("Payload/Demo.app/embedded.mobileprovision", b"signed profile")
            if extra:
                archive.writestr(extra, b"extra")

    def tool(self, work, cmd, step, **kwargs):
        if cmd[0] == "xcodebuild":
            self.assertEqual(cmd[1:4], ["-exportArchive", "-archivePath", str(self.archive)])
            self.assertEqual(cmd[-2:], ["-exportOptionsPlist", str(self.options)])
            path = Path(cmd[cmd.index("-exportPath") + 1])
            path.mkdir()
            shutil.copyfile(self.source, path / "exported.ipa")
        elif cmd[:2] == ["codesign", "--verify"]:
            self.assertIn("--strict", cmd)
            self.assertIn("--deep", cmd)
            self.assertIn("-R=anchor apple generic", cmd)
            self.assertTrue(Path(cmd[-1]).is_dir())
        elif cmd[:2] == ["codesign", "-d"]:
            self.assertIn("--xml", cmd)
            (work / "leaf0").write_bytes(b"leaf")
            return plistlib.dumps({"application-identifier": "TEAM.dev.zan"})
        elif cmd[0] == "security":
            return b"roots"
        elif cmd[:2] == ["openssl", "x509"]:
            if "-subject" in cmd:
                return b"subject=CN=Apple iPhone OS Provisioning Profile Signing,O=Apple Inc."
            self.assertIn("-checkend", cmd)
        else:
            self.assertEqual(cmd[:3], ["openssl", "smime", "-verify"])
            self.assertNotIn("-noverify", cmd)
            self.assertEqual((work / "roots.pem").read_bytes(), b"roots")
            self.assertEqual(Path(cmd[-1]).read_bytes(), b"signed profile")
            return plistlib.dumps(self.profile)

    def test_export_and_verify_existing_ipa(self):
        for src, opts in ((self.source, {}), (self.archive, self.signing)):
            with self.subTest(source=src), patch.object(mobile, "_run", side_effect=self.tool) as run:
                output = self.build("ios", src, opts)
                self.assertEqual(output.read_bytes(), self.source.read_bytes())
                commands = [call.args[1][0] for call in run.call_args_list]
                self.assertEqual(commands, (["xcodebuild"] if opts else []) +
                                 ["codesign", "codesign", "openssl", "security", "openssl", "openssl"])

    def test_changed_ipa_after_extraction(self):
        def verify(work, cmd, step, **kwargs):
            if cmd[:2] == ["codesign", "--verify"]:
                (work / "package.ipa").write_bytes(b"x" * self.source.stat().st_size)
            return self.tool(work, cmd, step, **kwargs)

        with patch.object(mobile, "_run", side_effect=verify), self.assertRaisesRegex(RuntimeError, "changed"):
            self.build("ios", self.source)
        self.assertFalse(list(self.out.iterdir()))

    def test_export_requires_options_and_exactly_one_ipa(self):
        with self.assertRaises(ValueError):
            self.build("ios", self.archive)
        for count in (0, 2):
            def export(work, cmd, step):
                folder = Path(cmd[cmd.index("-exportPath") + 1])
                folder.mkdir()
                for n in range(count):
                    shutil.copyfile(self.source, folder / f"app{n}.ipa")

            with patch.object(mobile, "_run", side_effect=export), self.assertRaises(RuntimeError):
                self.build("ios", self.archive, self.signing)
            self.assertFalse(list(self.out.iterdir()))

    def test_unsafe_archive_or_simulator_not_accepted(self):
        link = zipfile.ZipInfo("Payload/Demo.app/link")
        link.external_attr = 0o120777 << 16
        for platform, extra in [("iPhoneSimulator", None), ("iPhoneOS", "Payload/../bad"),
                                ("iPhoneOS", link), ("iPhoneOS", "Payload/Other.app/file")]:
            self.ipa(platform, extra)
            with patch.object(mobile, "_run") as run, self.assertRaises(ValueError):
                self.build("ios", self.source)
            run.assert_not_called()
            self.assertFalse(list(self.out.iterdir()))

    def test_signature_failure_and_profile_mismatches(self):
        with patch.object(mobile, "_run", side_effect=RuntimeError("invalid signature")), \
                self.assertRaisesRegex(RuntimeError, "invalid signature"):
            self.build("ios", self.source)
        for key, bad in [("ExpirationDate", dt.datetime(2001, 1, 1)), ("DeveloperCertificates", [b"other"]),
                         ("ProvisionedDevices", []), ("Entitlements", {"application-identifier": "BAD.*"})]:
            with self.subTest(key=key), patch.dict(self.profile, {key: bad}), \
                    patch.object(mobile, "_run", side_effect=self.tool), \
                    self.assertRaises((ValueError, RuntimeError)):
                self.build("ios", self.source)
            self.assertFalse(list(self.out.iterdir()))

    def test_developer_identity_cannot_issue_device_profile(self):
        def developer(work, cmd, step, **kwargs):
            if "-subject" in cmd:
                return b"subject=CN=Apple Development: Test"
            return self.tool(work, cmd, step, **kwargs)

        with patch.object(mobile, "_run", side_effect=developer), \
                self.assertRaisesRegex(RuntimeError, "profile signer"):
            self.build("ios", self.source)
        self.assertFalse(list(self.out.iterdir()))


if __name__ == "__main__":
    unittest.main()
