"""Produce verified device packages using the platform signing tools."""

import datetime as dt
import hashlib
import json
import os
from pathlib import Path
import plistlib
import re
import shutil
import ssl
import stat
import subprocess
import tempfile
import time
import zipfile


_ROOT = Path(__file__).resolve().parents[1]
_SUFFIX = {"android": ".apk", "ios": ".ipa", "ohos": ".hap"}


def _digest(package):
    if package.is_symlink() or not package.is_file() or not package.stat().st_size:
        raise RuntimeError("Expected a regular nonempty mobile package")
    with package.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def _run(work, command, step, *, capture=False):
    # Tools can echo credentials, provisioning data or entire command lines on error.
    try:
        result = subprocess.run(
            command, cwd=work, stdin=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            stdout=subprocess.PIPE if capture else subprocess.DEVNULL, timeout=600,
        )
    except (OSError, subprocess.SubprocessError, ValueError):
        raise RuntimeError(f"{step} could not run or timed out") from None
    if result.returncode:
        raise RuntimeError(f"{step} failed (exit {result.returncode})")
    return result.stdout


def _file(value, field):
    if not isinstance(value, (str, Path)) or not value:
        raise ValueError(f"{field} must name a file")
    path = Path(value).absolute()
    if not path.is_file() or not path.stat().st_size:
        raise ValueError(f"{field} must name a nonempty file")
    return path


def _jar(path):
    java = "java.exe" if os.name == "nt" else "java"
    home = os.environ.get("JAVA_HOME")
    local = Path.home() / ".zan" / ("jre-win" if os.name == "nt" else "jre")
    for exe in (Path(home) / "bin" / java if home else None, shutil.which(java), local / "bin" / java):
        if exe and Path(exe).is_file():
            return [str(Path(exe).absolute()), "-jar", str(path)]
    raise RuntimeError("Java is required to run the signing tool")


def _apksigner():
    jar = _ROOT / "toolchain/apk-shell/apksigner.jar"
    if jar.is_file():
        return _jar(jar)
    exe = shutil.which("apksigner")
    if not exe:
        raise RuntimeError("apksigner is unavailable")
    # Never pass user paths or aliases through cmd.exe via an SDK batch wrapper.
    if Path(exe).suffix.lower() in (".bat", ".cmd"):
        return _jar(_file(Path(exe).parent / "lib/apksigner.jar", "apksigner.jar"))
    return [exe]


def _password_ref(name):
    if not isinstance(name, str) or not re.fullmatch(r"[a-zA-Z_][a-zA-Z_0-9]*", name) or not os.getenv(name):
        raise ValueError("Expected the name of a nonempty password environment variable")
    return "env:" + name


def _android(source, package, signing):
    work = package.parent
    if signing:
        if signing.keys() - {"keystore", "key_alias", "store_pass_env", "key_pass_env"}:
            raise ValueError("Unsupported Android signing option")
        store = _file(signing.get("keystore"), "keystore")
        alias = signing.get("key_alias")
        if not isinstance(alias, str) or not alias.strip():
            raise ValueError("key_alias is required")
        store_env = signing.get("store_pass_env")
        args = ["sign", "--ks", str(store), "--ks-key-alias", alias,
                "--ks-pass", _password_ref(store_env),
                "--key-pass", _password_ref(signing.get("key_pass_env", store_env)),
                "--out", str(package), str(source)]
        tool = _apksigner()
        _run(work, tool + args, "apksigner sign")
        _file(package, "signed APK")
    else:
        tool = _apksigner()
        shutil.copyfile(source, package)
    digest = _digest(package)
    report = _run(work, tool + ["verify", "--verbose", "--print-certs", str(package)],
                  "apksigner verify", capture=True)
    if not re.search(rb"(?m)^Number of signers: [1-9][0-9]*\s*$", report):
        raise RuntimeError("apksigner did not confirm an APK signer")
    return digest


def _ohos(source, package, signing):
    if signing.keys() - {"hap_sign_tool"}:
        raise ValueError("Supply a pre-signed HAP and optionally hap_sign_tool")
    jar = signing.get("hap_sign_tool", os.getenv("ZAN_OHOS_HAP_SIGN_TOOL"))
    tool = _jar(_file(jar, "hap_sign_tool or ZAN_OHOS_HAP_SIGN_TOOL"))
    work = package.parent
    chain, profile, report = work / "chain.cer", work / "profile.p7b", work / "result.json"
    shutil.copyfile(source, package)
    digest = _digest(package)
    _run(work, tool + ["verify-app", "-inFile", str(package), "-outCertChain", str(chain),
                       "-outProfile", str(profile)], "hap-sign-tool verify-app")
    _file(chain, "HAP certificate chain")
    _file(profile, "HAP signed profile")
    _run(work, tool + ["verify-profile", "-inFile", str(profile), "-outFile", str(report)],
         "hap-sign-tool verify-profile")
    # verify-profile checks the CMS signature even for expired debug profiles.
    result = json.loads(report.read_bytes())
    if result["verifiedPassed"] is not True:
        raise RuntimeError("HAP profile signature verification failed")
    content = result["content"]
    validity = content["validity"]
    if not validity["not-before"] <= time.time() < validity["not-after"]:
        raise RuntimeError("HAP profile is outside its validity period")
    bundle = content["bundle-info"]
    with zipfile.ZipFile(package) as archive:
        manifest = json.loads(archive.read("module.json"))
    if not bundle["bundle-name"] or bundle["bundle-name"] != manifest["app"]["bundleName"]:
        raise RuntimeError("HAP bundle does not match its profile")
    field = {"debug": "development-certificate", "release": "distribution-certificate"}[content["type"]]
    # DevEco can export a subject line per PEM and put the leaf between CA certs.
    cert = ssl.PEM_cert_to_DER_cert(bundle[field].strip())
    blocks = re.findall(r"-----BEGIN CERTIFICATE-----.*?-----END CERTIFICATE-----",
                        chain.read_text(encoding="utf-8"), re.DOTALL)
    if not cert or not any(ssl.PEM_cert_to_DER_cert(block) == cert for block in blocks):
        raise RuntimeError("HAP signing certificate does not match its profile")
    return digest


def _extract_app(package):
    # Extract only the device payload. Never follow links or silently overwrite entries.
    root = package.parent / "unpacked"
    with zipfile.ZipFile(package) as archive:
        for entry in archive.infolist():
            name = entry.orig_filename
            parts = name.rstrip("/").split("/")
            if ("\\" in name or "\0" in name or ":" in name or
                    any(part in ("", ".", "..") for part in parts) or
                    stat.S_ISLNK(entry.external_attr >> 16)):
                raise ValueError("Unsafe IPA archive entry")
            if parts[0] != "Payload" or entry.is_dir():
                continue
            dest = root.joinpath(*parts)
            dest.parent.mkdir(parents=True, exist_ok=True)
            with archive.open(entry) as src, dest.open("xb") as dst:
                shutil.copyfileobj(src, dst)
            if (entry.external_attr >> 16) & stat.S_IXUSR:
                dest.chmod(0o700)
    apps = list((root / "Payload").glob("*.app"))
    if len(apps) != 1 or not apps[0].is_dir():
        raise ValueError("Expected one top-level Payload/*.app in IPA")
    return apps[0]


def _device_profile(work, app):
    # security cms -D alone can decode a profile without enforcing a valid signature.
    profile = _file(app / "embedded.mobileprovision", "iOS device profile")
    roots = _run(work, ["security", "find-certificate", "-a", "-c", "Apple Root CA", "-p",
                        "/System/Library/Keychains/SystemRootCertificates.keychain"],
                 "Apple root lookup", capture=True)
    (work / "roots.pem").write_bytes(roots)
    data = _run(work, ["openssl", "smime", "-verify", "-inform", "DER", "-purpose", "any",
                       "-CAfile", "roots.pem", "-signer", "issuer.pem", "-in", str(profile)],
                "iOS profile verify", capture=True)
    # An ordinary Apple-issued developer identity cannot authorize devices.
    subject = _run(work, ["openssl", "x509", "-in", "issuer.pem", "-noout", "-subject",
                          "-nameopt", "RFC2253"], "iOS profile signer", capture=True)
    if not re.search(rb"(?:^subject=\s*|,)CN=Apple iPhone OS Provisioning Profile Signing(?:,|$)",
                     subject.strip()):
        raise RuntimeError("Unexpected iOS provisioning profile signer")
    provision = plistlib.loads(data)
    if not (provision.get("ProvisionedDevices") or provision.get("ProvisionsAllDevices") is True):
        raise ValueError("iOS profile does not allow direct device installation")
    if provision["ExpirationDate"] <= dt.datetime.now(dt.timezone.utc).replace(tzinfo=None):
        raise RuntimeError("Expired iOS profile")
    return provision


def _verify_ios(package):
    work = package.parent
    app = _extract_app(package)
    info = plistlib.loads((app / "Info.plist").read_bytes())
    if info["CFBundleSupportedPlatforms"] != ["iPhoneOS"]:
        raise ValueError("Expected an iOS device app")
    # Integrity alone also accepts ad-hoc signatures. Require an Apple signing chain.
    _run(work, ["codesign", "--verify", "--strict", "--deep", "--all-architectures",
                "-R=anchor apple generic", str(app)], "codesign verify")
    signed = _run(work, ["codesign", "-d", "--extract-certificates=leaf", "--entitlements", "-",
                         "--xml", str(app)], "codesign display", capture=True)
    app_id = plistlib.loads(signed)["application-identifier"]
    leaf = _file(work / "leaf0", "iOS signing certificate")
    _run(work, ["openssl", "x509", "-inform", "DER", "-in", str(leaf), "-noout", "-checkend", "0"],
         "iOS certificate expiry check")
    provision = _device_profile(work, app)
    if leaf.read_bytes() not in provision["DeveloperCertificates"]:
        raise RuntimeError("iOS signing certificate does not match its profile")
    allowed = provision["Entitlements"]["application-identifier"]
    if (app_id.partition(".")[2] != info["CFBundleIdentifier"] or
            not (app_id == allowed or (allowed.endswith(".*") and app_id.startswith(allowed[:-1])))):
        raise RuntimeError("iOS application identifier does not match its profile")


def _ios(source, package, signing):
    if source.suffix.lower() == ".xcarchive":
        if not source.is_dir() or signing.keys() != {"export_options_plist"}:
            raise ValueError("An xcarchive directory and export_options_plist are required")
        options = _file(signing["export_options_plist"], "export_options_plist")
        export = package.parent / "export"
        _run(package.parent, ["xcodebuild", "-exportArchive", "-archivePath", str(source),
                              "-exportPath", str(export), "-exportOptionsPlist", str(options)],
             "xcodebuild -exportArchive")
        files = list(export.glob("*.ipa"))
        if len(files) != 1:
            raise RuntimeError("Expected exactly one IPA from xcodebuild")
        _file(files[0], "exported IPA").replace(package)
    else:
        if signing:
            raise ValueError("Use empty signing options for a pre-signed IPA")
        shutil.copyfile(source, package)
    digest = _digest(package)
    _verify_ios(package)
    return digest


def build_mobile(target: str, source: Path, output: Path, signing: dict) -> None:
    """Publish only after verification. Empty options request an already signed file.

    ios: .ipa or .xcarchive with export_options_plist (device export, keychain identity).
    android: .apk, optionally keystore, key_alias, store_pass_env and key_pass_env
    (password environment variable names only, key password defaults to store password).
    ohos: pre-signed .hap, hap_sign_tool is the official JAR path, falling back to
    ZAN_OHOS_HAP_SIGN_TOOL. Never pass passwords to hap-sign-tool on its command line.
    """
    build_verified_mobile(target, source, output, signing)


def build_verified_mobile(target: str, source: Path, output: Path, signing: dict) -> str:
    """Return the SHA-256 of the staged verifier input for the installer receipt."""
    if not isinstance(target, str) or target not in _SUFFIX or not isinstance(signing, dict):
        raise ValueError("Expected ios, android or ohos and a signing dictionary")
    if not isinstance(source, Path) or not isinstance(output, Path):
        raise ValueError("Expected Path objects for source and output")
    suffix = _SUFFIX[target]
    source, output = source.absolute(), output.absolute()
    try:
        if output.suffix.lower() != suffix or source == output or (output.exists() and source.samefile(output)):
            raise ValueError(f"Expected a separate {suffix} output file")
        if target != "ios" or source.suffix.lower() != ".xcarchive":
            if source.suffix.lower() != suffix:
                raise ValueError(f"Expected a {suffix} source file")
            _file(source, "source")
        with tempfile.TemporaryDirectory(dir=output.parent, prefix=".mobile-") as temp:
            package = Path(temp) / ("package" + suffix)
            builder = {"ios": _ios, "android": _android, "ohos": _ohos}[target]
            digest = builder(source, package, signing)
            if _digest(package) != digest:
                raise RuntimeError("Mobile package changed during signature verification")
            package.replace(output)
            return digest
    except (RuntimeError, ValueError) as exc:
        if isinstance(exc, (json.JSONDecodeError, UnicodeError)):
            raise ValueError("Invalid mobile package metadata") from None
        raise
    except Exception:
        # Parser and OS exceptions can include untrusted profile data and private paths.
        raise RuntimeError(f"Cannot read, verify or publish the {target} package") from None
