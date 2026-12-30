#!/usr/bin/env python3
"""Unit and native binary tests for scripts/zan_release_pipeline.py."""

import pathlib
import plistlib
import struct
import subprocess
import sys
import tempfile
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))

import zan_release_pipeline as pipeline


def build_synthetic_pe(
    machine: int = 0x8664,
    imports: tuple = ("KERNEL32.dll",),
    is_dll: bool = False,
) -> bytes:
    """Construct a valid minimal PE32+ image with a real .idata section and import descriptors."""
    e_lfanew = 0x40
    dos = bytearray(0x40)
    dos[0:2] = b"MZ"
    struct.pack_into("<I", dos, 0x3C, e_lfanew)

    # Build .idata at RVA 0x2000, file offset 0x200
    idata_rva = 0x2000
    idata_raw_ptr = 0x200
    desc_bytes = bytearray(20 * (len(imports) + 1))
    str_blob = bytearray()
    base_str_rva = idata_rva + len(desc_bytes)
    for idx, dll in enumerate(imports):
        name_rva = base_str_rva + len(str_blob)
        str_blob.extend(dll.encode("utf-8") + b"\x00")
        struct.pack_into("<IIIII", desc_bytes, idx * 20, 0, 0, 0, name_rva, idata_rva)
    idata = bytes(desc_bytes + str_blob)
    idata_padded = idata + b"\x00" * ((0x200 - (len(idata) % 0x200)) % 0x200)

    characteristics = 0x2022 if is_dll else 0x0022
    opt_size = 240
    coff = struct.pack("<HHIIIHH", machine, 1, 0, 0, 0, opt_size, characteristics)

    opt = bytearray(opt_size)
    struct.pack_into("<H", opt, 0, 0x20B)  # PE32+
    struct.pack_into("<H", opt, 68, 2)  # IMAGE_SUBSYSTEM_WINDOWS_GUI
    struct.pack_into("<I", opt, 108, 16)  # NumberOfRvaAndSizes
    if imports:
        struct.pack_into("<II", opt, 112 + 8, idata_rva, len(desc_bytes))

    sec = bytearray(40)
    sec[0:6] = b".idata"
    struct.pack_into("<IIII", sec, 8, len(idata), idata_rva, len(idata_padded), idata_raw_ptr)
    struct.pack_into("<I", sec, 36, 0x40000040)

    headers = bytes(dos) + b"PE\x00\x00" + coff + bytes(opt) + bytes(sec)
    assert len(headers) <= idata_raw_ptr
    headers_padded = headers + b"\x00" * (idata_raw_ptr - len(headers))
    return headers_padded + idata_padded


def build_synthetic_macho(
    cputype: int = 0x0100000C,
    dylibs: tuple = ("/usr/lib/libSystem.B.dylib",),
    rpaths: tuple = (),
) -> bytes:
    """Construct a valid minimal 64-bit Mach-O header with LC_LOAD_DYLIB and LC_RPATH commands."""
    cmds = bytearray()
    ncmds = 0
    for d in dylibs:
        raw = d.encode("utf-8") + b"\x00"
        cmdsize = (24 + len(raw) + 7) & ~7
        buf = bytearray(cmdsize)
        struct.pack_into("<IIIIII", buf, 0, pipeline.LC_LOAD_DYLIB, cmdsize, 24, 0, 0x10000, 0x10000)
        buf[24:24 + len(raw)] = raw
        cmds.extend(buf)
        ncmds += 1
    for r in rpaths:
        raw = r.encode("utf-8") + b"\x00"
        cmdsize = (12 + len(raw) + 7) & ~7
        buf = bytearray(cmdsize)
        struct.pack_into("<III", buf, 0, pipeline.LC_RPATH, cmdsize, 12)
        buf[12:12 + len(raw)] = raw
        cmds.extend(buf)
        ncmds += 1
    hdr = struct.pack("<IIIIIIII", pipeline.MACHO_MAGIC_64, cputype, 0, 2, ncmds, len(cmds), 0, 0)
    return hdr + bytes(cmds)


class ReleasePipelineTests(unittest.TestCase):
    def test_windows_profile_defaults_to_optimized_static_gui_with_product_icon(self):
        with tempfile.TemporaryDirectory() as td:
            repo = pathlib.Path(td)
            spec = pipeline.AppReleaseSpec("demo", "Demo", "Demo", "org.zan.demo", repo)
            with self.assertRaisesRegex(pipeline.ReleaseIntegrityError, "product icon"):
                pipeline.windows_release_flags(spec, None, None)
            icon = repo / "assets" / "Demo.png"
            icon.parent.mkdir()
            icon.touch()
            flags = pipeline.windows_release_flags(spec, None, None)
            self.assertIn("--publish", flags)
            self.assertIn("-Oz", flags)
            self.assertIn("--strip", flags)
            self.assertNotIn("--runtime-from-source", flags)
            self.assertIn("--runtime-from-source", pipeline.windows_release_flags(spec, None, None, runtime_sources=True))
            for key, value in (("--codegen-units", "1"), ("--link-mode", "static"),
                               ("--subsystem", "windows"), ("--icon", str(icon))):
                self.assertEqual(flags[flags.index(key) + 1], value)
            with self.assertRaisesRegex(pipeline.ReleaseIntegrityError, "product icon"):
                pipeline.windows_release_flags(spec, repo / "missing.ico", None)
            spec.companion_win_dlls = ("native.dll",)
            flags = pipeline.windows_release_flags(spec, None, None, runtime_sources=True)
            self.assertNotIn("--link-mode", flags)
            self.assertNotIn("--runtime-from-source", flags)

    def test_windows_product_icon_checks_group_and_payload(self):
        with tempfile.TemporaryDirectory() as td:
            exe = pathlib.Path(td) / "test.exe"
            icon = exe.with_suffix(".png")
            image = b"\x89PNG\r\n\x1a\nimage"
            icon.write_bytes(image)
            data = bytearray(build_synthetic_pe(imports=()))
            data.extend(bytes(1024 - len(data)))
            opt = 0x40 + 24
            struct.pack_into("<II", data, opt + 112 + 16, 0x2000, 512)
            struct.pack_into("<IIII", data, opt + 240 + 8, 512, 0x2000, 512, 512)
            struct.pack_into("<HIIII", data, 512 + 14, 2, 3, 0x80000020, 14, 0x80000050)
            for offset, entry in ((32, 128), (80, 144)):
                struct.pack_into("<HII", data, 512 + offset + 14, 1, 1, 0x80000000 + offset + 24)
                struct.pack_into("<HII", data, 512 + offset + 38, 1, 1033, entry)
            struct.pack_into("<II", data, 512 + 128, 0x20a0, len(image))
            struct.pack_into("<II", data, 512 + 144, 0x20c0, 20)
            data[672:672 + len(image)] = image
            struct.pack_into("<HHH12xH", data, 704, 0, 1, 1, 1)
            exe.write_bytes(data)
            pipeline.verify_windows_icon(exe, icon)
            for index in (672, 722):  # Corrupt the image, then the group reference.
                changed = data.copy()
                changed[index] ^= 1
                exe.write_bytes(changed)
                with self.assertRaises(pipeline.ReleaseIntegrityError):
                    pipeline.verify_windows_icon(exe, icon)

    def test_pe_system_and_companion_dll_verification(self):
        with tempfile.TemporaryDirectory() as td:
            d = pathlib.Path(td)
            exe = d / "DemoApp.exe"
            exe.write_bytes(
                build_synthetic_pe(
                    0x8664,
                    ("KERNEL32.dll", "USER32.dll", "api-ms-win-crt-runtime-l1-1-0.dll", "WebView2Loader.dll", "libsqlite3-0.dll"),
                )
            )
            (d / "libsqlite3-0.dll").write_bytes(build_synthetic_pe(0x8664, ("KERNEL32.dll",), is_dll=True))

            # Missing WebView2Loader.dll MUST fail closed
            with self.assertRaisesRegex(pipeline.ReleaseIntegrityError, "WebView2Loader.dll"):
                pipeline.verify_pe_bundle_integrity(d, expected_arch="win-x64")

            # Wrong architecture (32-bit x86 0x014C) WebView2Loader.dll MUST fail closed
            (d / "WebView2Loader.dll").write_bytes(build_synthetic_pe(0x014C, ("KERNEL32.dll",), is_dll=True))
            with self.assertRaisesRegex(pipeline.ReleaseIntegrityError, "0x014C"):
                pipeline.verify_pe_bundle_integrity(d, expected_arch="win-x64")

            # Matching x64 WebView2Loader.dll -> PASS
            (d / "WebView2Loader.dll").write_bytes(build_synthetic_pe(0x8664, ("KERNEL32.dll",), is_dll=True))
            rep = pipeline.verify_pe_bundle_integrity(d, expected_arch="win-x64")
            self.assertEqual(rep["binaryCount"], 3)

            # Zip verification + .sha256 receipt
            zpath = pathlib.Path(td) / "out" / "DemoApp-win-x64.zip"
            digest = pipeline.write_verified_zip(d, zpath)
            self.assertEqual(len(digest), 64)
            self.assertTrue(zpath.with_name(zpath.name + ".sha256").is_file())
            zrep = pipeline.verify_pe_bundle_integrity(zpath, expected_arch="win-x64")
            self.assertEqual(zrep["binaryCount"], 3)

            # Unlisted rogue DLL rejected when allowlist is supplied
            (d / "rogue.dll").write_bytes(build_synthetic_pe(0x8664, ("KERNEL32.dll",), is_dll=True))
            with self.assertRaisesRegex(pipeline.ReleaseIntegrityError, "rogue.dll"):
                pipeline.verify_pe_bundle_integrity(
                    d,
                    expected_arch="win-x64",
                    allowed_binaries=["DemoApp.exe", "libsqlite3-0.dll", "WebView2Loader.dll"],
                )

    def test_macho_bundle_rejects_homebrew_leak_and_missing_rpath(self):
        with tempfile.TemporaryDirectory() as td:
            app = pathlib.Path(td) / "Sample.app"
            macos = app / "Contents" / "MacOS"
            macos.mkdir(parents=True)
            with (app / "Contents" / "Info.plist").open("wb") as f:
                plistlib.dump(
                    {
                        "CFBundleExecutable": "Sample",
                        "CFBundleIdentifier": "com.zan.sample",
                        "CFBundleName": "Sample",
                    },
                    f,
                )

            # 1. Host Homebrew dylib path leak MUST fail closed
            (macos / "Sample").write_bytes(
                build_synthetic_macho(
                    0x0100000C,
                    ("/usr/lib/libSystem.B.dylib", "/opt/homebrew/opt/zstd/lib/libzstd.1.dylib"),
                )
            )
            with self.assertRaisesRegex(pipeline.ReleaseIntegrityError, "/opt/homebrew"):
                pipeline.verify_macho_bundle_integrity(app, expected_arch="macos-arm64")

            # 2. Unresolved @rpath companion dylib MUST fail closed
            (macos / "Sample").write_bytes(
                build_synthetic_macho(
                    0x0100000C,
                    ("/usr/lib/libSystem.B.dylib", "@rpath/libsqlite3.dylib"),
                    ("@executable_path",),
                )
            )
            with self.assertRaisesRegex(pipeline.ReleaseIntegrityError, "libsqlite3.dylib"):
                pipeline.verify_macho_bundle_integrity(app, expected_arch="macos-arm64")

            # 3. Present matching arm64 companion dylib -> PASS
            (macos / "libsqlite3.dylib").write_bytes(
                build_synthetic_macho(0x0100000C, ("/usr/lib/libSystem.B.dylib",))
            )
            rep = pipeline.verify_macho_bundle_integrity(app, expected_arch="macos-arm64")
            self.assertEqual(rep["binaryCount"], 2)

    def test_macos_notarize_rejects_adhoc_and_real_codesign_verifies(self):
        if sys.platform != "darwin":
            self.skipTest("macOS codesign test runs on darwin only")
        with tempfile.TemporaryDirectory() as td:
            td_path = pathlib.Path(td)
            (td_path / "EULA.md").write_text("EULA", encoding="utf-8")
            (td_path / "PRIVACY.md").write_text("PRIVACY", encoding="utf-8")
            c_src = td_path / "tiny.c"
            c_src.write_text("int main(void) { return 0; }\n", encoding="utf-8")
            app = td_path / "Tiny.app"
            macos = app / "Contents" / "MacOS"
            macos.mkdir(parents=True)
            subprocess.run(["clang", "-arch", "arm64", str(c_src), "-o", str(macos / "Tiny")], check=True)
            pipeline.write_macos_bundle(td_path, app, "Tiny", "Tiny", "com.zan.tiny", "1.0.0", None, None)

            with self.assertRaisesRegex(pipeline.ReleaseIntegrityError, "Developer ID"):
                pipeline.sign_and_notarize_macos(app, identity="-", notarize=True)

            rep = pipeline.sign_and_notarize_macos(app, identity="-", notarize=False)
            self.assertTrue(rep["verified"])
            self.assertEqual(rep["notarization"], "skipped")


if __name__ == "__main__":
    unittest.main()
