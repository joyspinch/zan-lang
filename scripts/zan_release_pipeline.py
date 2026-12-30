#!/usr/bin/env python3
"""
Zan Unified Cross-Platform Commercial Release Packaging Pipeline.

Consolidates desktop & commercial application packaging across macOS, Windows, and Linux:
  1. Mach-O (.app / dylib) architecture & LC_LOAD_DYLIB host-path leak / companion dylib verification.
  2. Windows PE32/PE32+ (.exe / .dll) architecture & IMAGE_DIRECTORY_ENTRY_IMPORT companion DLL verification.
  3. macOS inside-out Hardened Runtime code signing (codesign) + Apple Notarization (notarytool + stapler).
  4. Windows Authenticode SHA-256 + RFC-3161 timestamp signing (signtool / osslsigncode).
  5. Profile-driven commercial builds (zan_release.json, Zan.AppUpdate signed manifest.json + release.zip,
     deterministic .zip/.tar.gz + .sha256 + release-manifest.json, and macOS->win-x64 CRT shim cross-linking).
"""

from __future__ import annotations

import argparse
import dataclasses
import datetime
import hashlib
import json
import os
import pathlib
import plistlib
import shutil
import stat
import struct
import subprocess
import sys
import tarfile
import tempfile
import zipfile
from typing import Dict, Iterable, List, Optional, Sequence, Set, Tuple


class ReleaseIntegrityError(RuntimeError):
    """Raised when a release artifact fails binary, dynamic-library, or signature verification."""


PE_MACHINES: Dict[str, int] = {
    "x64": 0x8664,
    "win-x64": 0x8664,
    "arm64": 0xAA64,
    "win-arm64": 0xAA64,
    "x86": 0x014C,
    "win-x86": 0x014C,
}

MACHO_CPUTYPES: Dict[str, int] = {
    "arm64": 0x0100000C,
    "macos-arm64": 0x0100000C,
    "x64": 0x01000007,
    "macos-x64": 0x01000007,
}

MACHO_MAGIC_64 = 0xFEEDFACF
FAT_MAGIC = 0xCAFEBABE
FAT_CIGAM = 0xBEBAFECA
FAT_MAGIC_64 = 0xCAFEBABF
FAT_CIGAM_64 = 0xBFBAFECA

LC_LOAD_DYLIB = 0x0C
LC_LOAD_WEAK_DYLIB = 0x80000018
LC_REEXPORT_DYLIB = 0x8000001F
LC_LAZY_LOAD_DYLIB = 0x20
LC_UPWARD_DYLIB = 0x80000023
LC_RPATH = 0x8000001C

DYLIB_LOAD_CMDS = {
    LC_LOAD_DYLIB,
    LC_LOAD_WEAK_DYLIB,
    LC_REEXPORT_DYLIB,
    LC_LAZY_LOAD_DYLIB,
    LC_UPWARD_DYLIB,
}

# Standard Windows OS system & Inbox runtime DLLs guaranteed by Windows 10/11 + UCRT.
# Any imported DLL outside this set (and not matching api-ms-win-* / ext-ms-win-*)
# is treated as an application/SDK companion DLL that MUST ship inside the bundle.
SYSTEM_WIN_DLLS: Set[str] = {
    "advapi32.dll",
    "avrt.dll",
    "bcrypt.dll",
    "bcryptprimitives.dll",
    "cabinet.dll",
    "cfgmgr32.dll",
    "combase.dll",
    "comctl32.dll",
    "comdlg32.dll",
    "credui.dll",
    "crypt32.dll",
    "cryptui.dll",
    "d2d1.dll",
    "d3d10warp.dll",
    "d3d11.dll",
    "d3d12.dll",
    "d3d9.dll",
    "d3dcompiler_47.dll",
    "dbghelp.dll",
    "dcomp.dll",
    "dhcpcsvc.dll",
    "dnsapi.dll",
    "dwmapi.dll",
    "dwrite.dll",
    "dxcore.dll",
    "dxgi.dll",
    "dxva2.dll",
    "esent.dll",
    "gdi32.dll",
    "gdiplus.dll",
    "hid.dll",
    "imagehlp.dll",
    "imm32.dll",
    "iphlpapi.dll",
    "kernel32.dll",
    "kernelbase.dll",
    "mf.dll",
    "mfplat.dll",
    "mfplay.dll",
    "mfreadwrite.dll",
    "mmdevapi.dll",
    "mpr.dll",
    "msimg32.dll",
    "msvcp_win.dll",
    "msvcrt.dll",
    "mswsock.dll",
    "ncrypt.dll",
    "netapi32.dll",
    "normaliz.dll",
    "ntdll.dll",
    "ole32.dll",
    "oleacc.dll",
    "oleaut32.dll",
    "opengl32.dll",
    "pdh.dll",
    "powrprof.dll",
    "propsys.dll",
    "psapi.dll",
    "rpcrt4.dll",
    "runtimeobject.dll",
    "secur32.dll",
    "setupapi.dll",
    "shcore.dll",
    "shell32.dll",
    "shlwapi.dll",
    "spoolsv.dll",
    "ucrtbase.dll",
    "uiautomationcore.dll",
    "urlmon.dll",
    "user32.dll",
    "userenv.dll",
    "usp10.dll",
    "uxtheme.dll",
    "vcruntime140.dll",
    "vcruntime140_1.dll",
    "msvcp140.dll",
    "version.dll",
    "wevtapi.dll",
    "winhttp.dll",
    "wininet.dll",
    "winmm.dll",
    "winspool.drv",
    "wintrust.dll",
    "wlanapi.dll",
    "wldap32.dll",
    "ws2_32.dll",
    "wsock32.dll",
    "wtsapi32.dll",
    "xinput1_4.dll",
    "xinput9_1_0.dll",
}

ALLOWED_MACOS_SYSTEM_PREFIXES = (
    "/System/Library/",
    "/usr/lib/",
)


def sha256_file(path: pathlib.Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        while True:
            chunk = f.read(1024 * 1024)
            if not chunk:
                break
            h.update(chunk)
    return h.hexdigest()


def is_windows_system_dll(dll_name: str) -> bool:
    low = dll_name.strip().lower()
    if low in SYSTEM_WIN_DLLS:
        return True
    if low.startswith(("api-ms-win-", "ext-ms-win-")) and low.endswith(".dll"):
        return True
    return False


# ---------------------------------------------------------------------------
# 1. Windows PE/COFF Header & Import Table Integrity Verifier
# ---------------------------------------------------------------------------

def _rva_to_offset(rva: int, sections: Sequence[Tuple[int, int, int, int]]) -> Optional[int]:
    for virt_addr, virt_size, raw_ptr, raw_size in sections:
        span = max(virt_size, raw_size)
        if virt_addr <= rva < virt_addr + span:
            delta = rva - virt_addr
            if delta < raw_size:
                return raw_ptr + delta
    return None


def _read_c_string(data: bytes, offset: int, max_len: int = 260) -> str:
    if offset < 0 or offset >= len(data):
        return ""
    end = data.find(b"\x00", offset, min(len(data), offset + max_len))
    if end < 0:
        end = min(len(data), offset + max_len)
    return data[offset:end].decode("utf-8", errors="replace")


def inspect_pe_file(path: pathlib.Path) -> dict:
    """Parse a Windows PE (.exe or .dll) file and return machine, subsystem, and imported DLLs."""
    if not path.is_file():
        raise ReleaseIntegrityError(f"PE file does not exist: {path}")
    data = path.read_bytes()
    if len(data) < 0x40 or data[:2] != b"MZ":
        raise ReleaseIntegrityError(f"{path.name}: invalid DOS MZ header")
    e_lfanew = struct.unpack_from("<I", data, 0x3C)[0]
    if e_lfanew < 0x40 or e_lfanew + 24 > len(data) or data[e_lfanew:e_lfanew + 4] != b"PE\x00\x00":
        raise ReleaseIntegrityError(f"{path.name}: invalid PE signature")

    coff_off = e_lfanew + 4
    machine, num_sections, _ts, _sym_ptr, _num_syms, opt_size, characteristics = struct.unpack_from(
        "<HHIIIHH", data, coff_off
    )
    opt_off = coff_off + 20
    if opt_size < 24 or opt_off + opt_size > len(data):
        raise ReleaseIntegrityError(f"{path.name}: truncated PE optional header")

    magic = struct.unpack_from("<H", data, opt_off)[0]
    if magic == 0x20B:  # PE32+
        is_pe32_plus = True
        if opt_size < 112:
            raise ReleaseIntegrityError(f"{path.name}: truncated PE32+ optional header")
        subsystem = struct.unpack_from("<H", data, opt_off + 68)[0]
        num_rva = struct.unpack_from("<I", data, opt_off + 108)[0]
        dd_off = opt_off + 112
    elif magic == 0x10B:  # PE32
        is_pe32_plus = False
        if opt_size < 96:
            raise ReleaseIntegrityError(f"{path.name}: truncated PE32 optional header")
        subsystem = struct.unpack_from("<H", data, opt_off + 68)[0]
        num_rva = struct.unpack_from("<I", data, opt_off + 92)[0]
        dd_off = opt_off + 96
    else:
        raise ReleaseIntegrityError(f"{path.name}: unsupported PE optional magic 0x{magic:04X}")

    sec_table_off = opt_off + opt_size
    if sec_table_off + num_sections * 40 > len(data):
        raise ReleaseIntegrityError(f"{path.name}: truncated PE section table")

    sections: List[Tuple[int, int, int, int]] = []
    for i in range(num_sections):
        s_off = sec_table_off + i * 40
        virt_size, virt_addr, raw_size, raw_ptr = struct.unpack_from("<IIII", data, s_off + 8)
        sections.append((virt_addr, virt_size, raw_ptr, raw_size))

    imports: List[str] = []
    seen_lower: Set[str] = set()
    # IMAGE_DIRECTORY_ENTRY_IMPORT is index 1 (offset +8 from dd_off)
    if num_rva >= 2 and dd_off + 16 <= opt_off + opt_size:
        imp_rva, imp_size = struct.unpack_from("<II", data, dd_off + 8)
        if imp_rva > 0 and imp_size >= 20:
            imp_file_off = _rva_to_offset(imp_rva, sections)
            if imp_file_off is None:
                raise ReleaseIntegrityError(
                    f"{path.name}: import directory RVA 0x{imp_rva:X} does not map to any section"
                )
            pos = imp_file_off
            max_end = len(data)
            while pos + 20 <= max_end:
                orig_thunk, _dt, _fwd, name_rva, first_thunk = struct.unpack_from("<IIIII", data, pos)
                if orig_thunk == 0 and name_rva == 0 and first_thunk == 0:
                    break
                name_off = _rva_to_offset(name_rva, sections)
                if name_off is None:
                    raise ReleaseIntegrityError(
                        f"{path.name}: imported DLL name RVA 0x{name_rva:X} out of bounds"
                    )
                dll_name = _read_c_string(data, name_off)
                if not dll_name:
                    raise ReleaseIntegrityError(f"{path.name}: empty imported DLL name at RVA 0x{name_rva:X}")
                low = dll_name.lower()
                if low not in seen_lower:
                    seen_lower.add(low)
                    imports.append(dll_name)
                pos += 20

    return {
        "file": path.name,
        "size": len(data),
        "sha256": hashlib.sha256(data).hexdigest(),
        "machine": machine,
        "isPe32Plus": is_pe32_plus,
        "subsystem": subsystem,
        "isDll": bool(characteristics & 0x2000),
        "imports": imports,
        "systemImports": [d for d in imports if is_windows_system_dll(d)],
        "companionImports": [d for d in imports if not is_windows_system_dll(d)],
    }


def verify_windows_icon(exe: pathlib.Path, icon: pathlib.Path) -> None:
    """Compare every ICO image (or the source PNG) with the linked RT_ICON resources."""
    data = exe.read_bytes()
    raw = icon.read_bytes()
    try:
        if raw.startswith(b"\x89PNG\r\n\x1a\n"):
            images = [raw]
        else:
            reserved, kind, count = struct.unpack_from("<HHH", raw)
            if reserved or kind != 1 or not count:
                raise ReleaseIntegrityError(f"Invalid ICO: {icon}")
            images = []
            for i in range(count):
                size, offset = struct.unpack_from("<II", raw, 14 + 16 * i)
                if not size or offset + size > len(raw):
                    raise ReleaseIntegrityError(f"Truncated ICO: {icon}")
                images.append(raw[offset:offset + size])

        coff = struct.unpack_from("<I", data, 60)[0] + 4
        sections = struct.unpack_from("<H", data, coff + 2)[0]
        optional = coff + 20
        table = optional + struct.unpack_from("<H", data, coff + 16)[0]
        directories = optional + (112 if struct.unpack_from("<H", data, optional)[0] == 0x20B else 96)

        def position(rva: int, size: int) -> int:
            for i in range(sections):
                start, length, file_offset = struct.unpack_from("<III", data, table + 40 * i + 12)
                if start <= rva and rva + size <= start + length:
                    addr = file_offset + rva - start
                    if addr + size <= len(data):
                        return addr
            raise ReleaseIntegrityError(f"Invalid icon resource in {exe.name}")

        rva, span = struct.unpack_from("<II", data, directories + 16)
        base = position(rva, span)
        directory = memoryview(data)[base:base + span]

        def entries(offset: int):
            count = sum(struct.unpack_from("<HH", directory, offset + 12))
            for j in range(count):
                yield struct.unpack_from("<II", directory, offset + 16 + 8 * j)

        resources = {3: {}, 14: {}}
        for resource_type, names in entries(0):
            if resource_type not in resources or not names >> 31:
                continue
            for ident, languages in entries(names & 0x7fffffff):
                if not languages >> 31:
                    continue
                for _, ptr in entries(languages & 0x7fffffff):
                    addr, size = struct.unpack_from("<II", directory, ptr)
                    start = position(addr, size)
                    resources[resource_type][ident] = data[start:start + size]
        for group in resources[14].values():
            reserved, kind, count = struct.unpack_from("<HHH", group)
            if reserved or kind != 1 or count != len(images):
                continue
            linked = [resources[3].get(struct.unpack_from("<H", group, 18 + 14 * i)[0]) for i in range(count)]
            if linked == images:
                return
    except struct.error as exc:
        raise ReleaseIntegrityError(f"Malformed icon or PE resource: {exe.name}") from exc
    raise ReleaseIntegrityError(f"{exe.name} does not contain the expected product icon {icon.name}")


def verify_pe_bundle_integrity(
    target_path: pathlib.Path,
    expected_arch: str = "win-x64",
    allowed_binaries: Optional[Iterable[str]] = None,
    extra_companion_Search_dirs: Optional[Sequence[pathlib.Path]] = None,
) -> dict:
    """
    Verify a Windows executable or staged distribution directory / .zip archive:
      - Every .exe and .dll has valid PE headers matching expected_arch.
      - Every non-OS imported DLL exists alongside the executable (or inside the staged root).
      - Optional strict binary allowlist rejects unexpected .exe/.dll files.
    """
    target_path = pathlib.Path(target_path).resolve()
    if expected_arch not in PE_MACHINES:
        raise ValueError(f"Unsupported Windows architecture selector: {expected_arch}")
    expected_machine = PE_MACHINES[expected_arch]

    if target_path.is_file() and target_path.suffix.lower() == ".zip":
        with tempfile.TemporaryDirectory(prefix="zan_pe_verify_") as td:
            with zipfile.ZipFile(target_path, "r") as zf:
                bad = zf.testzip()
                if bad is not None:
                    raise ReleaseIntegrityError(f"Corrupted ZIP member in {target_path.name}: {bad}")
                zf.extractall(td)
            entries = [p for p in pathlib.Path(td).iterdir()]
            bundle_root = entries[0] if len(entries) == 1 and entries[0].is_dir() else pathlib.Path(td)
            return verify_pe_bundle_integrity(
                bundle_root,
                expected_arch=expected_arch,
                allowed_binaries=allowed_binaries,
                extra_companion_Search_dirs=extra_companion_Search_dirs,
            )

    if target_path.is_file():
        bundle_dir = target_path.parent
        pe_files = [target_path] + sorted(
            p for p in bundle_dir.glob("*.dll") if p.is_file()
        )
    elif target_path.is_dir():
        bundle_dir = target_path
        pe_files = sorted(
            p for p in bundle_dir.rglob("*")
            if p.is_file() and p.suffix.lower() in (".exe", ".dll")
        )
    else:
        raise ReleaseIntegrityError(f"Target path not found: {target_path}")

    if not pe_files:
        raise ReleaseIntegrityError(f"No Windows PE (.exe/.dll) binaries found in {target_path}")

    if allowed_binaries is not None:
        allow_norm = {pathlib.PurePosixPath(x.replace("\\", "/")).as_posix().lower() for x in allowed_binaries}
        actual_map = {
            p.relative_to(bundle_dir).as_posix().lower(): p.relative_to(bundle_dir).as_posix()
            for p in pe_files
        }
        unexpected = sorted(actual_map[k] for k in set(actual_map) - allow_norm)
        if unexpected:
            raise ReleaseIntegrityError(f"Unexpected unapproved Windows binaries in bundle: {unexpected}")

    by_lower_name: Dict[str, pathlib.Path] = {}
    for p in pe_files:
        by_lower_name.setdefault(p.name.lower(), p)
    for extra_dir in extra_companion_Search_dirs or ():
        if extra_dir and extra_dir.is_dir():
            for p in extra_dir.glob("*.dll"):
                by_lower_name.setdefault(p.name.lower(), p)

    reports = []
    missing_companions: List[str] = []
    for p in pe_files:
        info = inspect_pe_file(p)
        rel = p.relative_to(bundle_dir).as_posix() if p.is_relative_to(bundle_dir) else p.name
        info["relativePath"] = rel
        if info["machine"] != expected_machine:
            raise ReleaseIntegrityError(
                f"{rel}: PE machine 0x{info['machine']:04X} does not match {expected_arch} (0x{expected_machine:04X})"
            )
        for comp in info["companionImports"]:
            comp_low = comp.lower()
            local_same_dir = p.parent / comp
            resolved = local_same_dir if local_same_dir.is_file() else by_lower_name.get(comp_low)
            if resolved is None or not resolved.is_file():
                missing_companions.append(f"{rel} -> {comp}")
            else:
                comp_info = inspect_pe_file(resolved)
                if comp_info["machine"] != expected_machine:
                    raise ReleaseIntegrityError(
                        f"Companion DLL {comp} imported by {rel} has machine 0x{comp_info['machine']:04X}, "
                        f"expected 0x{expected_machine:04X}"
                    )
        reports.append(info)

    if missing_companions:
        raise ReleaseIntegrityError(
            "Missing companion runtime DLL(s) in Windows distribution: " + ", ".join(missing_companions)
        )

    return {
        "platform": expected_arch,
        "expectedMachine": f"0x{expected_machine:04X}",
        "binaryCount": len(reports),
        "binaries": reports,
    }


# ---------------------------------------------------------------------------
# 2. macOS Mach-O & .app Bundle Dynamic Library Integrity Verifier
# ---------------------------------------------------------------------------

def _inspect_macho_slice(data: bytes, offset: int, name: str) -> dict:
    if offset + 32 > len(data):
        raise ReleaseIntegrityError(f"{name}: truncated Mach-O 64 header")
    magic, cputype, _cpusubtype, filetype, ncmds, sizeofcmds, _flags, _reserved = struct.unpack_from(
        "<IIIIIIII", data, offset
    )
    if magic != MACHO_MAGIC_64:
        raise ReleaseIntegrityError(f"{name}: unsupported Mach-O magic 0x{magic:08X}")
    cmd_pos = offset + 32
    cmd_end = cmd_pos + sizeofcmds
    if cmd_end > len(data):
        raise ReleaseIntegrityError(f"{name}: truncated Mach-O load commands")

    dylibs: List[str] = []
    rpaths: List[str] = []
    for _ in range(ncmds):
        if cmd_pos + 8 > cmd_end:
            raise ReleaseIntegrityError(f"{name}: malformed Mach-O load command header")
        cmd, cmdsize = struct.unpack_from("<II", data, cmd_pos)
        if cmdsize < 8 or cmd_pos + cmdsize > cmd_end:
            raise ReleaseIntegrityError(f"{name}: invalid Mach-O load command size {cmdsize}")
        if cmd in DYLIB_LOAD_CMDS and cmdsize >= 24:
            str_off = struct.unpack_from("<I", data, cmd_pos + 8)[0]
            if str_off < cmdsize:
                raw_s = data[cmd_pos + str_off:cmd_pos + cmdsize].split(b"\x00", 1)[0]
                dylibs.append(raw_s.decode("utf-8", errors="replace"))
        elif cmd == LC_RPATH and cmdsize >= 12:
            str_off = struct.unpack_from("<I", data, cmd_pos + 8)[0]
            if str_off < cmdsize:
                raw_s = data[cmd_pos + str_off:cmd_pos + cmdsize].split(b"\x00", 1)[0]
                rpaths.append(raw_s.decode("utf-8", errors="replace"))
        cmd_pos += cmdsize

    return {
        "cputype": cputype,
        "filetype": filetype,
        "dylibs": dylibs,
        "rpaths": rpaths,
    }


def inspect_macho_file(path: pathlib.Path) -> dict:
    if not path.is_file():
        raise ReleaseIntegrityError(f"Mach-O file does not exist: {path}")
    data = path.read_bytes()
    if len(data) < 32:
        raise ReleaseIntegrityError(f"{path.name}: file too small to be Mach-O ({len(data)} bytes)")
    magic_le = struct.unpack_from("<I", data, 0)[0]
    magic_be = struct.unpack_from(">I", data, 0)[0]

    slices: List[dict] = []
    if magic_le == MACHO_MAGIC_64:
        slices.append(_inspect_macho_slice(data, 0, path.name))
    elif magic_be in (FAT_MAGIC, FAT_MAGIC_64):
        nfat = struct.unpack_from(">I", data, 4)[0]
        pos = 8
        for _ in range(nfat):
            if magic_be == FAT_MAGIC:
                _cpu, _sub, off, sz, _align = struct.unpack_from(">IIIII", data, pos)
                pos += 20
            else:
                _cpu, _sub, off, sz, _align, _res = struct.unpack_from(">IIQQII", data, pos)
                pos += 32
            if off + 4 <= len(data) and struct.unpack_from("<I", data, off)[0] == MACHO_MAGIC_64:
                slices.append(_inspect_macho_slice(data, off, path.name))
    else:
        raise ReleaseIntegrityError(f"{path.name}: not a valid 64-bit Mach-O binary")

    if not slices:
        raise ReleaseIntegrityError(f"{path.name}: universal binary contains no 64-bit Mach-O slices")

    return {
        "file": path.name,
        "size": len(data),
        "sha256": hashlib.sha256(data).hexdigest(),
        "cputypes": [s["cputype"] for s in slices],
        "dylibs": sorted({d for s in slices for d in s["dylibs"]}),
        "rpaths": sorted({r for s in slices for r in s["rpaths"]}),
    }


def _is_macho_candidate(path: pathlib.Path) -> bool:
    if path.is_symlink() or not path.is_file():
        return False
    try:
        with path.open("rb") as f:
            head = f.read(4)
        if len(head) < 4:
            return False
        le = struct.unpack("<I", head)[0]
        be = struct.unpack(">I", head)[0]
        return le == MACHO_MAGIC_64 or be in (FAT_MAGIC, FAT_MAGIC_64)
    except OSError:
        return False


def _resolve_macos_dep(
    dep: str,
    loader_file: pathlib.Path,
    main_exec_dir: pathlib.Path,
    rpaths: Sequence[str],
) -> Optional[pathlib.Path]:
    def expand_token(raw: str) -> str:
        if raw.startswith("@executable_path"):
            return str(main_exec_dir) + raw[len("@executable_path"):]
        if raw.startswith("@loader_path"):
            return str(loader_file.parent) + raw[len("@loader_path"):]
        return raw

    if dep.startswith(("@executable_path/", "@loader_path/")):
        cand = pathlib.Path(expand_token(dep)).resolve()
        return cand if cand.is_file() else None
    if dep.startswith("@rpath/"):
        rel = dep[len("@rpath/"):]
        search_dirs = [expand_token(rp) for rp in rpaths] + [
            str(main_exec_dir),
            str(main_exec_dir.parent / "Frameworks"),
        ]
        for sdir in search_dirs:
            cand = (pathlib.Path(sdir) / rel).resolve()
            if cand.is_file():
                return cand
        return None
    return None


def verify_macho_bundle_integrity(target_path: pathlib.Path, expected_arch: str = "macos-arm64") -> dict:
    """
    Verify a macOS .app bundle or standalone Mach-O binary:
      - Valid Info.plist & CFBundleExecutable (for .app).
      - Matching CPU architecture slice across main executable & all bundled dylibs/frameworks.
      - Zero leaked build-host dylib paths (/opt/homebrew, /usr/local, /Users, /tmp).
      - All @rpath / @executable_path / @loader_path dependencies exist inside the bundle.
    """
    target_path = pathlib.Path(target_path).resolve()
    if expected_arch not in MACHO_CPUTYPES:
        raise ValueError(f"Unsupported macOS architecture selector: {expected_arch}")
    expected_cpu = MACHO_CPUTYPES[expected_arch]

    if target_path.is_dir() and target_path.suffix == ".app":
        plist_path = target_path / "Contents" / "Info.plist"
        if not plist_path.is_file():
            raise ReleaseIntegrityError(f"{target_path.name}: missing Contents/Info.plist")
        with plist_path.open("rb") as f:
            plist = plistlib.load(f)
        exec_name = (plist.get("CFBundleExecutable") or "").strip()
        bundle_id = (plist.get("CFBundleIdentifier") or "").strip()
        if not exec_name or not bundle_id:
            raise ReleaseIntegrityError(
                f"{target_path.name}: Info.plist missing CFBundleExecutable or CFBundleIdentifier"
            )
        main_exec = target_path / "Contents" / "MacOS" / exec_name
        if not main_exec.is_file():
            raise ReleaseIntegrityError(f"{target_path.name}: missing main executable {main_exec}")
        main_exec_dir = main_exec.parent
        macho_files = [
            p for p in sorted(target_path.rglob("*"))
            if _is_macho_candidate(p)
        ]
    elif target_path.is_file():
        main_exec = target_path
        main_exec_dir = target_path.parent
        macho_files = [target_path]
        bundle_id = ""
    else:
        raise ReleaseIntegrityError(f"macOS target not found: {target_path}")

    reports = []
    for mf in macho_files:
        info = inspect_macho_file(mf)
        rel = mf.relative_to(target_path).as_posix() if mf != target_path else mf.name
        info["relativePath"] = rel
        if expected_cpu not in info["cputypes"]:
            raise ReleaseIntegrityError(
                f"{rel}: Mach-O cputypes {[hex(c) for c in info['cputypes']]} missing {expected_arch} (0x{expected_cpu:08X})"
            )
        for dep in info["dylibs"]:
            if dep.startswith(ALLOWED_MACOS_SYSTEM_PREFIXES):
                continue
            if dep.startswith(("@executable_path/", "@loader_path/", "@rpath/")):
                resolved = _resolve_macos_dep(dep, mf, main_exec_dir, info["rpaths"])
                if resolved is None:
                    raise ReleaseIntegrityError(f"{rel}: unresolved bundled dylib reference '{dep}'")
                dep_info = inspect_macho_file(resolved)
                if expected_cpu not in dep_info["cputypes"]:
                    raise ReleaseIntegrityError(
                        f"{rel}: bundled dependency '{dep}' missing {expected_arch} architecture slice"
                    )
                continue
            raise ReleaseIntegrityError(
                f"{rel}: non-portable host dylib path leaked into Mach-O load commands: '{dep}'"
            )
        reports.append(info)

    return {
        "platform": expected_arch,
        "expectedCpuType": f"0x{expected_cpu:08X}",
        "bundleId": bundle_id,
        "binaryCount": len(reports),
        "binaries": reports,
    }


# ---------------------------------------------------------------------------
# 3. Code Signing & macOS Notarization / Windows Authenticode
# ---------------------------------------------------------------------------

def _sign_single_macos_item(path: pathlib.Path, identity: str, entitlements: Optional[pathlib.Path]) -> None:
    cmd = ["codesign", "--force", "--sign", identity]
    if identity != "-":
        cmd.extend(["--options", "runtime", "--timestamp"])
        if entitlements and entitlements.is_file():
            cmd.extend(["--entitlements", str(entitlements)])
    cmd.append(str(path))
    subprocess.run(cmd, check=True)


def sign_and_notarize_macos(
    target_path: pathlib.Path,
    identity: str = "-",
    entitlements: Optional[pathlib.Path] = None,
    notarize: bool = False,
    notary_profile: str = "",
    apple_id: str = "",
    team_id: str = "",
) -> dict:
    """
    Sign a macOS .app bundle (inside-out: dylibs -> frameworks -> helper apps -> outer .app)
    or standalone Mach-O binary, verify signature with `codesign --verify --deep --strict`,
    and optionally submit to Apple Notarization (`xcrun notarytool` + `xcrun stapler`).
    """
    target_path = pathlib.Path(target_path).resolve()
    if notarize and identity.strip() == "-":
        raise ReleaseIntegrityError(
            "macOS notarization requires a valid 'Developer ID Application' codesign identity, not ad-hoc '-'"
        )
    if sys.platform != "darwin":
        raise ReleaseIntegrityError("macOS codesign/notarytool can only execute on a macOS host")

    signed_items: List[str] = []
    if target_path.is_dir() and target_path.suffix == ".app":
        main_plist = target_path / "Contents" / "Info.plist"
        main_exec_name = ""
        if main_plist.is_file():
            with main_plist.open("rb") as f:
                main_exec_name = (plistlib.load(f).get("CFBundleExecutable") or "").strip()
        main_exec = target_path / "Contents" / "MacOS" / main_exec_name if main_exec_name else None

        # 1. Nested Mach-O dylibs / standalone helper binaries (deepest path first, excluding outer main_exec)
        nested_bins = [
            p for p in target_path.rglob("*")
            if _is_macho_candidate(p) and (main_exec is None or p.resolve() != main_exec.resolve())
        ]
        nested_bins.sort(key=lambda p: len(p.parts), reverse=True)
        for nb in nested_bins:
            _sign_single_macos_item(nb, identity, entitlements)
            signed_items.append(nb.relative_to(target_path).as_posix())

        # 2. Nested .framework and helper .app bundles (deepest first)
        nested_bundles = [
            p for p in target_path.rglob("*")
            if p != target_path and p.is_dir() and p.suffix in (".framework", ".app")
        ]
        nested_bundles.sort(key=lambda p: len(p.parts), reverse=True)
        for bnd in nested_bundles:
            _sign_single_macos_item(bnd, identity, entitlements)
            signed_items.append(bnd.relative_to(target_path).as_posix())

        # 3. Outer .app bundle
        _sign_single_macos_item(target_path, identity, entitlements)
        signed_items.append(target_path.name)
    else:
        _sign_single_macos_item(target_path, identity, None)
        signed_items.append(target_path.name)

    subprocess.run(["codesign", "--verify", "--deep", "--strict", str(target_path)], check=True)

    notary_status = "skipped"
    if notarize:
        profile_sel = notary_profile or os.environ.get("ZAN_NOTARY_PROFILE", "").strip()
        eff_apple_id = apple_id or os.environ.get("ZAN_NOTARY_APPLE_ID", "").strip()
        eff_team_id = team_id or os.environ.get("ZAN_NOTARY_TEAM_ID", "").strip()
        eff_password = os.environ.get("ZAN_NOTARY_PASSWORD", "").strip()

        if not profile_sel and not (eff_apple_id and eff_team_id and eff_password):
            raise ReleaseIntegrityError(
                "Notarization requested (--notarize), but neither --notary-profile/ZAN_NOTARY_PROFILE "
                "nor (ZAN_NOTARY_APPLE_ID + ZAN_NOTARY_TEAM_ID + ZAN_NOTARY_PASSWORD) was provided"
            )

        with tempfile.TemporaryDirectory(prefix="zan_notary_") as td:
            submit_zip = pathlib.Path(td) / f"{target_path.stem}-notarize.zip"
            subprocess.run(
                ["ditto", "-c", "-k", "--keepParent", str(target_path), str(submit_zip)],
                check=True,
            )
            ncmd = ["xcrun", "notarytool", "submit", str(submit_zip), "--wait", "--output-format", "json"]
            if profile_sel:
                ncmd.extend(["--keychain-profile", profile_sel])
            else:
                ncmd.extend(["--apple-id", eff_apple_id, "--team-id", eff_team_id, "--password", eff_password])

            proc = subprocess.run(ncmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, check=True)
            verdict = json.loads(proc.stdout or "{}")
            notary_status = verdict.get("status", "Unknown")
            if notary_status != "Accepted":
                raise ReleaseIntegrityError(f"Apple notarization rejected ({notary_status}): {proc.stdout}")

        if target_path.is_dir() and target_path.suffix == ".app":
            subprocess.run(["xcrun", "stapler", "staple", str(target_path)], check=True)
            subprocess.run(["xcrun", "stapler", "validate", str(target_path)], check=True)
            notary_status = "Accepted+Stapled"

    return {
        "identity": identity,
        "hardenedRuntime": identity != "-",
        "verified": True,
        "signedItems": signed_items,
        "notarization": notary_status,
    }


def sign_windows_authenticode(
    target_path: pathlib.Path,
    pfx_path: str = "",
    thumbprint: str = "",
    timestamp_url: str = "http://timestamp.digicert.com",
) -> dict:
    """
    Sign Windows PE (.dll and .exe) artifacts using signtool.exe (Windows) or osslsigncode (POSIX).
    Reads PFX password exclusively from ZAN_WIN_CERT_PASSWORD environment variable.
    """
    target_path = pathlib.Path(target_path).resolve()
    eff_pfx = pfx_path or os.environ.get("ZAN_WIN_CERT_PFX", "").strip()
    eff_thumb = thumbprint or os.environ.get("ZAN_WIN_CERT_THUMBPRINT", "").strip()
    pfx_pass = os.environ.get("ZAN_WIN_CERT_PASSWORD", "")

    if not eff_pfx and not eff_thumb:
        raise ReleaseIntegrityError(
            "Windows signing requested, but neither --win-cert-pfx/ZAN_WIN_CERT_PFX "
            "nor --win-cert-thumbprint/ZAN_WIN_CERT_THUMBPRINT was specified"
        )

    if target_path.is_dir():
        # Sign companion DLLs first, then main EXEs
        dlls = sorted(p for p in target_path.rglob("*.dll") if p.is_file())
        exes = sorted(p for p in target_path.rglob("*.exe") if p.is_file())
        pe_targets = dlls + exes
    else:
        pe_targets = [target_path]

    signtool = shutil.which("signtool") or shutil.which("signtool.exe")
    osslsign = shutil.which("osslsigncode")

    signed: List[str] = []
    if signtool:
        for pe in pe_targets:
            cmd = [signtool, "sign", "/fd", "SHA256", "/td", "SHA256", "/tr", timestamp_url]
            if eff_thumb:
                cmd.extend(["/sha1", eff_thumb])
            else:
                cmd.extend(["/f", eff_pfx])
                if pfx_pass:
                    cmd.extend(["/p", pfx_pass])
            cmd.append(str(pe))
            subprocess.run(cmd, check=True)
            subprocess.run([signtool, "verify", "/pa", str(pe)], check=True)
            signed.append(pe.name)
        tool_used = "signtool"
    elif osslsign and eff_pfx:
        for pe in pe_targets:
            tmp_signed = pe.with_suffix(pe.suffix + ".signed")
            if tmp_signed.exists():
                tmp_signed.unlink()
            cmd = [
                osslsign, "sign", "-pkcs12", eff_pfx,
                "-h", "sha256", "-ts", timestamp_url,
                "-in", str(pe), "-out", str(tmp_signed),
            ]
            if pfx_pass:
                cmd.extend(["-pass", pfx_pass])
            subprocess.run(cmd, check=True)
            tmp_signed.replace(pe)
            subprocess.run([osslsign, "verify", "-in", str(pe)], check=True)
            signed.append(pe.name)
        tool_used = "osslsigncode"
    else:
        raise ReleaseIntegrityError(
            "Neither 'signtool' nor 'osslsigncode' (with PFX) is installed on this host for Windows Authenticode signing"
        )

    return {"tool": tool_used, "timestampUrl": timestamp_url, "signedFiles": signed, "verified": True}


# ---------------------------------------------------------------------------
# 4. Toolchain Discovery, macOS->Windows CRT Cross-Shim & Archive Helpers
# ---------------------------------------------------------------------------

def discover_zan_toolchain(workspace_hint: Optional[pathlib.Path] = None) -> dict:
    script_root = pathlib.Path(__file__).resolve().parent.parent
    ws = workspace_hint.resolve() if workspace_hint else script_root.parent

    sdk_dir = pathlib.Path(os.environ.get("ZAN_SDK", str(script_root if (script_root / "stdlib").is_dir() else ws / "zan-lang")))
    zanc_ext = ".exe" if os.name == "nt" else ""
    zanc_bin = pathlib.Path(os.environ.get("ZANC_BIN", str(sdk_dir / "build" / f"zanc{zanc_ext}")))
    stdlib_dir = pathlib.Path(os.environ.get("ZAN_STDLIB_DIR", str(sdk_dir / "stdlib")))

    pkg_env = os.environ.get("ZAN_PACKAGES_DIR", "").strip()
    if pkg_env:
        packages_dir = pathlib.Path(pkg_env)
    elif (ws / "zan-packages-split").is_dir():
        packages_dir = ws / "zan-packages-split"
    else:
        packages_dir = sdk_dir / "packages"

    private_dir = pathlib.Path(os.environ.get("ZAN_PRIVATE_SDK", str(ws / "zan-private"))) / "packages"

    env = os.environ.copy()
    path_parts = [env.get("PATH", "")]
    for hbin in (
        "/Users/qq/.homebrew/opt/llvm/bin",
        "/Users/qq/.homebrew/opt/lld/bin",
        "/Users/qq/.homebrew/bin",
        str(pathlib.Path.home() / ".homebrew" / "opt" / "llvm" / "bin"),
        "/opt/homebrew/opt/llvm/bin",
        "/opt/homebrew/opt/lld/bin",
        "/opt/homebrew/bin",
        "/usr/local/bin",
    ):
        if os.path.isdir(hbin) and hbin not in path_parts:
            path_parts.insert(0, hbin)
    env["PATH"] = os.pathsep.join(p for p in path_parts if p)

    if sys.platform == "darwin":
        for lib_cand in (
            os.environ.get("ZAN_LLVM_LIB_DIR", ""),
            "/Users/qq/.homebrew/opt/llvm/lib",
            str(pathlib.Path.home() / ".homebrew" / "opt" / "llvm" / "lib"),
            "/opt/homebrew/opt/llvm/lib",
            "/usr/local/opt/llvm/lib",
        ):
            if lib_cand and os.path.isfile(os.path.join(lib_cand, "libLLVM.dylib")):
                cur_dyld = env.get("DYLD_LIBRARY_PATH", "")
                env["DYLD_LIBRARY_PATH"] = f"{lib_cand}:{cur_dyld}".rstrip(":")
                break

    return {
        "sdkDir": sdk_dir,
        "zanc": zanc_bin,
        "stdlibDir": stdlib_dir,
        "packagesDir": packages_dir,
        "privatePackagesDir": private_dir if private_dir.is_dir() else None,
        "env": env,
    }


def ensure_win_x64_crt_shim(scratch_dir: pathlib.Path, env: Dict[str, str]) -> Optional[pathlib.Path]:
    """Build minimal MSVC x64 CRT helper (__chkstk + _fltused) when cross-linking win-x64 on POSIX."""
    if os.name == "nt":
        return None
    clang_bin = shutil.which("clang", path=env.get("PATH"))
    if not clang_bin:
        return None
    scratch_dir.mkdir(parents=True, exist_ok=True)
    shim_c = scratch_dir / "zan_win_crt_shim.c"
    shim_obj = scratch_dir / "zan_win_crt_shim.obj"
    if shim_obj.is_file() and shim_obj.stat().st_size > 0:
        return shim_obj
    shim_c.write_text(
        "int _fltused = 0x9875;\n"
        "#if defined(_M_X64) || defined(__x86_64__)\n"
        "__asm__(\n"
        '    ".globl __chkstk\\n"\n'
        '    "__chkstk:\\n"\n'
        '    "  subq $16, %rsp\\n"\n'
        '    "  movq %r10, (%rsp)\\n"\n'
        '    "  movq %r11, 8(%rsp)\\n"\n'
        '    "  leaq 24(%rsp), %r10\\n"\n'
        '    "  subq %rax, %r10\\n"\n'
        '    "  cmovbq %rsp, %r10\\n"\n'
        '    "  andq $-4096, %r10\\n"\n'
        '    "  leaq 24(%rsp), %r11\\n"\n'
        '    "  andq $-4096, %r11\\n"\n'
        '    "  cmpq %r10, %r11\\n"\n'
        '    "  jbe .Lchkstk_done\\n"\n'
        '    ".Lchkstk_loop:\\n"\n'
        '    "  subq $4096, %r11\\n"\n'
        '    "  testq %r11, (%r11)\\n"\n'
        '    "  cmpq %r10, %r11\\n"\n'
        '    "  ja .Lchkstk_loop\\n"\n'
        '    ".Lchkstk_done:\\n"\n'
        '    "  movq (%rsp), %r10\\n"\n'
        '    "  movq 8(%rsp), %r11\\n"\n'
        '    "  addq $16, %rsp\\n"\n'
        '    "  ret\\n"\n'
        ");\n"
        "#endif\n",
        encoding="utf-8",
    )
    subprocess.run(
        [clang_bin, "--target=x86_64-pc-windows-msvc", "-O2", "-fno-stack-protector", "-c", str(shim_c), "-o", str(shim_obj)],
        env=env,
        check=True,
    )
    shim_c.unlink(missing_ok=True)
    return shim_obj


def write_verified_zip(source_path: pathlib.Path, zip_path: pathlib.Path, root_prefix: str = "") -> str:
    """Create a deterministic ZIP preserving POSIX executable bits & symlinks, CRC-verify it, and write .sha256."""
    source_path = source_path.resolve()
    zip_path = zip_path.resolve()
    zip_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_zip = zip_path.with_suffix(zip_path.suffix + ".tmp")
    if tmp_zip.exists():
        tmp_zip.unlink()

    base_parent = source_path.parent if not root_prefix else None
    items: List[Tuple[pathlib.Path, str]] = []
    if source_path.is_dir():
        for root, dirs, files in os.walk(source_path, followlinks=False):
            dirs.sort()
            files.sort()
            rp = pathlib.Path(root)
            for name in dirs + files:
                full = rp / name
                if root_prefix:
                    rel = (pathlib.PurePosixPath(root_prefix) / full.relative_to(source_path).as_posix()).as_posix()
                else:
                    rel = full.relative_to(base_parent).as_posix()
                items.append((full, rel))
    else:
        arc = f"{root_prefix.rstrip('/')}/{source_path.name}" if root_prefix else source_path.name
        items.append((source_path, arc))

    with zipfile.ZipFile(tmp_zip, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for full, rel in items:
            st = os.lstat(full)
            mode = st.st_mode
            is_dir = stat.S_ISDIR(mode)
            is_lnk = stat.S_ISLNK(mode)
            zi = zipfile.ZipInfo(rel + ("/" if is_dir else ""))
            zi.create_system = 3
            if is_lnk:
                perm = stat.S_IFLNK | 0o777
                zi.external_attr = perm << 16
                zf.writestr(zi, os.readlink(full).encode("utf-8"))
            elif is_dir:
                perm = stat.S_IFDIR | 0o755
                zi.external_attr = (perm << 16) | 0x10
                zf.writestr(zi, b"")
            else:
                is_exec = bool(mode & stat.S_IXUSR) or full.suffix.lower() in (".dylib", ".command", ".sh", ".exe", ".dll")
                if full.parent.name == "MacOS":
                    is_exec = True
                perm = stat.S_IFREG | (0o755 if is_exec else 0o644)
                zi.external_attr = perm << 16
                zi.compress_type = zipfile.ZIP_DEFLATED
                zf.writestr(zi, full.read_bytes(), compress_type=zipfile.ZIP_DEFLATED)

    with zipfile.ZipFile(tmp_zip, "r") as zf:
        bad = zf.testzip()
        if bad is not None:
            tmp_zip.unlink(missing_ok=True)
            raise ReleaseIntegrityError(f"ZIP CRC verification failed on member: {bad}")

    tmp_zip.replace(zip_path)
    digest = sha256_file(zip_path)
    zip_path.with_name(zip_path.name + ".sha256").write_text(f"{digest}  {zip_path.name}\n", encoding="utf-8")
    return digest


# ---------------------------------------------------------------------------
# 5. Profile-Driven Commercial App Release Engine (ZanOffice / CAD / PS / Mind / Desktop Suite)
# ---------------------------------------------------------------------------

@dataclasses.dataclass
class AppReleaseSpec:
    app_key: str
    default_title: str
    default_exec: str
    default_bundle_id: str
    app_repo: pathlib.Path
    embeds: Sequence[str] = ()
    extra_search_globs: Sequence[str] = ()
    source_dirs: Sequence[str] = ("src",)
    source_non_recursive_dirs: Sequence[str] = ()
    entry_file: str = ""
    default_icon_icns: str = ""
    default_icon_ico: str = ""
    default_icon_png: str = ""
    companion_win_dlls: Sequence[str] = ()
    publish_flag: bool = False


def convert_png_to_icns(png_path: pathlib.Path, out_icns: pathlib.Path) -> None:
    with tempfile.TemporaryDirectory(prefix="zan_iconset_") as td:
        iconset = pathlib.Path(td) / "AppIcon.iconset"
        iconset.mkdir()
        for s in (16, 32, 64, 128, 256, 512):
            subprocess.run(
                ["sips", "-z", str(s), str(s), str(png_path), "--out", str(iconset / f"icon_{s}x{s}.png")],
                check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            )
            s2 = s * 2
            subprocess.run(
                ["sips", "-z", str(s2), str(s2), str(png_path), "--out", str(iconset / f"icon_{s}x{s}@2x.png")],
                check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            )
        subprocess.run(
            ["iconutil", "-c", "icns", str(iconset), "-o", str(out_icns)],
            check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )


def copy_legal_docs(app_repo: pathlib.Path, dest_dir: pathlib.Path) -> None:
    dest_dir.mkdir(parents=True, exist_ok=True)
    for name in ("EULA.md", "PRIVACY.md", "LICENSE", "THIRD_PARTY_NOTICES.md"):
        src = app_repo / name
        if src.is_file():
            shutil.copy2(src, dest_dir / name)


def write_macos_bundle(
    app_repo: pathlib.Path,
    app_dir: pathlib.Path,
    app_title: str,
    exec_name: str,
    bundle_id: str,
    version: str,
    icon_icns: Optional[pathlib.Path],
    icon_png: Optional[pathlib.Path],
) -> None:
    contents = app_dir / "Contents"
    res_dir = contents / "Resources"
    macos_dir = contents / "MacOS"
    res_dir.mkdir(parents=True, exist_ok=True)
    macos_dir.mkdir(parents=True, exist_ok=True)
    copy_legal_docs(app_repo, res_dir)
    (contents / "PkgInfo").write_bytes(b"APPL????")

    icon_name = ""
    if icon_icns and icon_icns.is_file():
        icon_name = f"{exec_name}.icns"
        shutil.copy2(icon_icns, res_dir / icon_name)
    elif icon_png and icon_png.is_file() and sys.platform == "darwin":
        icon_name = f"{exec_name}.icns"
        try:
            convert_png_to_icns(icon_png, res_dir / icon_name)
        except Exception as exc:
            print(f"[WARN] PNG to .icns conversion skipped ({exc})", file=sys.stderr)
            icon_name = ""

    plist_path = contents / "Info.plist"
    plist = {}
    if plist_path.is_file():
        with plist_path.open("rb") as f:
            plist = plistlib.load(f)
    else:
        plist = {
            "CFBundleDevelopmentRegion": "zh_CN",
            "CFBundleInfoDictionaryVersion": "6.0",
            "CFBundlePackageType": "APPL",
            "LSMinimumSystemVersion": "11.0",
            "NSHighResolutionCapable": True,
            "NSSupportsAutomaticGraphicsSwitching": True,
        }
    plist["CFBundleExecutable"] = exec_name
    plist["CFBundleIdentifier"] = bundle_id
    plist["CFBundleName"] = app_title
    plist["CFBundleDisplayName"] = app_title
    plist["CFBundleShortVersionString"] = version
    plist["CFBundleVersion"] = version
    if icon_name:
        plist["CFBundleIconFile"] = icon_name
    with plist_path.open("wb") as f:
        plistlib.dump(plist, f)


def pack_appupdate_bundle(
    stage_dir: pathlib.Path,
    out_update_dir: pathlib.Path,
    app_name: str,
    version: str,
    changelog: str,
    package_url: str,
    signing_key_pem: Optional[pathlib.Path],
) -> Tuple[pathlib.Path, pathlib.Path, bool]:
    out_update_dir.mkdir(parents=True, exist_ok=True)
    zip_path = out_update_dir / "release.zip"
    manifest_path = out_update_dir / "manifest.json"

    rel_files = []
    for p in sorted(stage_dir.rglob("*")):
        if not p.is_file():
            continue
        rel = p.relative_to(stage_dir).as_posix()
        if rel in ("manifest.json", "release.zip", "release-manifest.json") or rel.startswith("update_pkg/"):
            continue
        rel_files.append((rel, p))

    files_meta = []
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for rel, p in rel_files:
            raw = p.read_bytes()
            zf.writestr(rel, raw)
            files_meta.append({
                "path": rel,
                "size": len(raw),
                "md5": hashlib.md5(raw).hexdigest(),
                "sha256": hashlib.sha256(raw).hexdigest(),
                "required": True,
            })

    zip_bytes = zip_path.read_bytes()
    manifest_obj = {
        "appName": app_name,
        "version": version,
        "releaseDate": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d"),
        "packageUrl": package_url or "release.zip",
        "packageSize": len(zip_bytes),
        "packageMd5": hashlib.md5(zip_bytes).hexdigest(),
        "packageSha256": hashlib.sha256(zip_bytes).hexdigest(),
        "changelog": changelog or f"{app_name} v{version} commercial update",
        "files": files_meta,
        "signature": "",
    }

    if signing_key_pem and signing_key_pem.is_file():
        canonical = json.dumps(manifest_obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        proc = subprocess.run(
            ["openssl", "dgst", "-sha256", "-sign", str(signing_key_pem)],
            input=canonical,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            check=True,
        )
        manifest_obj["signature"] = proc.stdout.hex().lower()

    manifest_path.write_text(
        json.dumps(manifest_obj, ensure_ascii=False, separators=(",", ":")) + "\n",
        encoding="utf-8",
    )
    return zip_path, manifest_path, bool(manifest_obj["signature"])


def _resolve_rel(base_dir: pathlib.Path, val: str) -> Optional[pathlib.Path]:
    if not val:
        return None
    p = pathlib.Path(val).expanduser()
    return p if p.is_absolute() else (base_dir / p).resolve()


def _load_pem_field(profile: dict, base_dir: pathlib.Path, inline_key: str, file_key: str) -> str:
    pem = (profile.get(inline_key) or "").strip()
    if pem:
        return pem + "\n"
    kf = profile.get(file_key) or ""
    if kf:
        kp = _resolve_rel(base_dir, kf)
        if kp and kp.is_file():
            return kp.read_text(encoding="utf-8").strip() + "\n"
    return ""


def _default_host_target() -> str:
    if sys.platform == "darwin":
        import platform as _plat
        return "macos-arm64" if _plat.machine() == "arm64" else "macos-x64"
    if os.name == "nt":
        return "win-x64"
    return "linux-x64"


def windows_release_flags(spec: AppReleaseSpec, ico: Optional[pathlib.Path], png: Optional[pathlib.Path],
                          *, runtime_sources: bool = False) -> List[str]:
    """A configured product icon takes precedence over project conventions."""
    assets = spec.app_repo / "assets"
    icon = ico or png
    if icon is None:
        icon = next((candidate for ext in ("ico", "png") for name in (spec.default_exec, "icon")
                     if (candidate := assets / f"{name}.{ext}").is_file()), None)
    if not icon or not icon.is_file():
        raise ReleaseIntegrityError(f"Missing Windows product icon for {spec.default_exec}: {icon or assets}")
    flags = ["--publish", "-Oz", "--strip", "--codegen-units", "1", "--subsystem", "windows", "--icon", str(icon)]
    if not spec.companion_win_dlls:
        flags.extend(["--link-mode", "static"])
        if runtime_sources:
            flags.append("--runtime-from-source")
    return flags


def run_profile_release_cli(spec: AppReleaseSpec, argv: Optional[Sequence[str]] = None) -> int:
    app_repo = spec.app_repo.resolve()
    profiles_dir = app_repo / "release" / "profiles"

    parser = argparse.ArgumentParser(description=f"{spec.default_exec} 统一跨端发布打包管线")
    parser.add_argument("--list", action="store_true", help="列出 release/profiles 下所有可用配置")
    parser.add_argument("--profile", help="使用 release/profiles/<name>/profile.json（未传且存在 local-dev 时自动使用或无配置直编）")
    parser.add_argument("--config", help="指定任意路径的 profile.json")
    parser.add_argument("--target", default=_default_host_target(),
                        choices=["macos-arm64", "macos-x64", "win-x64", "win-arm64", "linux-x64"],
                        help="目标平台架构")
    parser.add_argument("--out-dir", help="输出目录（默认 build/release/<profile>-<target>）")
    parser.add_argument("--version", help="覆盖发布版本号（默认读取 profile.version 或 1.0.0）")
    parser.add_argument("--changelog", default="", help="生成更新清单时的版本说明")
    parser.add_argument("--bundle-app", action="store_true", help="macOS 目标打包为标准 .app 应用包")
    parser.add_argument("--archive-zip", action="store_true", help="生成带 CRC 与 SHA-256 校验的分发 .zip 压缩包")
    parser.add_argument("--codesign", help="macOS 代码签名标识（'-' 为 ad-hoc，或传 Developer ID Application 证书名）")
    parser.add_argument("--entitlements", help="macOS Hardened Runtime entitlements.plist 路径")
    parser.add_argument("--notarize", action="store_true", help="提交 Apple 公证 (xcrun notarytool + stapler)")
    parser.add_argument("--notary-profile", default="", help="notarytool 钥匙串凭证名（或设 ZAN_NOTARY_PROFILE）")
    parser.add_argument("--win-cert-pfx", default="", help="Windows Authenticode 签名 PFX 证书路径（密码读 ZAN_WIN_CERT_PASSWORD）")
    parser.add_argument("--win-cert-thumbprint", default="", help="Windows 证书存储 SHA1 指纹")
    parser.add_argument("--pack-update", action="store_true", help="同时生成 Zan.AppUpdate 自动更新包 (release.zip + manifest.json)")
    parser.add_argument("--update-signing-key", help="签名 manifest.json 的 RSA 私钥 PEM 路径")
    parser.add_argument("--publish", action="store_true", help="启用严格发布检查，Windows 发布已默认启用")
    parser.add_argument("--dry-run", action="store_true", help="仅预演配置解析、源文件收集与防损门禁参数，不执行编译")
    args = parser.parse_args(argv)

    discovered = []
    if profiles_dir.is_dir():
        for entry in sorted(profiles_dir.iterdir()):
            if entry.is_dir() and (entry / "profile.json").is_file():
                discovered.append((entry.name, entry / "profile.json"))

    if args.list:
        for name, p in discovered:
            print(f"{name}\t{p}")
        return 0

    profile_path: Optional[pathlib.Path] = None
    if args.config:
        cand = pathlib.Path(args.config).expanduser().resolve()
        profile_path = (cand / "profile.json") if cand.is_dir() else cand
        if not profile_path.is_file():
            raise SystemExit(f"配置文件不存在: {profile_path}")
    elif args.profile:
        profile_path = profiles_dir / args.profile / "profile.json"
        if not profile_path.is_file():
            raise SystemExit(f"未找到 profile '{args.profile}': {profile_path}")
    elif (profiles_dir / "local-dev" / "profile.json").is_file():
        profile_path = profiles_dir / "local-dev" / "profile.json"
    elif discovered:
        profile_path = discovered[0][1]

    if profile_path and profile_path.is_file():
        base_dir = profile_path.parent
        profile = json.loads(profile_path.read_text(encoding="utf-8"))
        profile_name = profile.get("profileName") or base_dir.name
    else:
        base_dir = app_repo
        profile = {}
        profile_name = "default"

    app_cfg = (profile.get("apps") or {}).get(spec.app_key) or profile
    app_title = app_cfg.get("appTitle") or spec.default_title
    exec_name = app_cfg.get("executableName") or spec.default_exec
    bundle_id = app_cfg.get("bundleId") or spec.default_bundle_id
    version = args.version or app_cfg.get("version") or profile.get("version") or "1.0.0"

    icon_icns = _resolve_rel(base_dir, app_cfg.get("iconIcns") or "") or (
        (app_repo / spec.default_icon_icns) if spec.default_icon_icns else None
    )
    icon_png = _resolve_rel(base_dir, app_cfg.get("iconPng") or "") or (
        (app_repo / spec.default_icon_png) if spec.default_icon_png else None
    )
    icon_ico = _resolve_rel(base_dir, app_cfg.get("iconIco") or "") or (
        (app_repo / spec.default_icon_ico) if spec.default_icon_ico else None
    )

    ent_pub = _load_pem_field(profile, base_dir, "entitlementPublicKeyPem", "entitlementPublicKeyFile")
    upd_pub = _load_pem_field(profile, base_dir, "updatePublicKeyPem", "updatePublicKeyFile") or ent_pub
    upd_url = app_cfg.get("updateServerUrl") or profile.get("updateServerUrl") or ""
    rel_channel = (app_cfg.get("releaseChannel") or profile.get("releaseChannel") or "stable").strip().lower()

    rel_json = {
        "appTitle": app_title,
        "brandName": profile.get("brandName") or "Zan 套件",
        "vendorName": profile.get("vendorName") or "Zan Software",
        "accountServerUrl": profile.get("accountServerUrl") or "",
        "collabServerUrl": profile.get("collabServerUrl") or "",
        "updateServerUrl": upd_url,
        "releaseChannel": rel_channel,
        "entitlementPublicKeyPem": ent_pub,
        "updatePublicKeyPem": upd_pub,
        "allowCustomServer": bool(profile.get("allowCustomServer", False)),
        "allowExternalOverride": bool(profile.get("allowExternalOverride", False)),
    }

    tc = discover_zan_toolchain(app_repo.parent)
    if args.target.startswith("win-"):
        # Package manifests control dependency loading, generators and embedded resources.
        roots = ["--auto-stdlib", "--stdlib-path", str(tc["stdlibDir"]), "--pkg-dir", str(tc["packagesDir"])]
        if tc["privatePackagesDir"]:
            roots.extend(["--pkg-dir", str(tc["privatePackagesDir"])])
    else:
        roots = ["--no-packages", "--search-root", str(tc["stdlibDir"])]
        for src_dir in sorted(tc["packagesDir"].glob("*/src")):
            if src_dir.parent.name == "zan-mvc":
                continue
            roots.extend(["--search-root", str(src_dir)])
        if tc["privatePackagesDir"]:
            for src_dir in sorted(tc["privatePackagesDir"].glob("*/src")):
                roots.extend(["--search-root", str(src_dir)])
    for pattern in spec.extra_search_globs:
        for pkg_src in sorted(app_repo.glob(pattern)):
            if pkg_src.is_dir():
                roots.extend(["--search-root", str(pkg_src)])

    sources: List[str] = []
    for sdir in spec.source_dirs:
        p = app_repo / sdir
        if p.is_dir():
            sources.extend(sorted(str(f) for f in p.rglob("*.zan")))
        elif p.is_file():
            sources.append(str(p))
    for sdir in spec.source_non_recursive_dirs:
        p = app_repo / sdir
        if p.is_dir():
            sources.extend(sorted(str(f) for f in p.glob("*.zan")))

    is_win = args.target.startswith("win-")
    is_mac = args.target.startswith("macos-")
    # A brand override in either format wins over the application's default ICO.
    if app_cfg.get("iconPng") and not app_cfg.get("iconIco"):
        icon_ico = None
    # Full source SDKs can remove unused runtime code in the single -Oz unit.
    # Keep the compiler default for binary SDKs and other architectures.
    win_flags = windows_release_flags(
        spec, icon_ico, icon_png,
        runtime_sources=args.target == "win-x64" and (tc["sdkDir"] / "src/runtime/Core/CoreAbi.zan").is_file(),
    ) if is_win else []
    default_out = app_repo / "build" / "release" / (
        profile_name if args.target == _default_host_target() else f"{profile_name}-{args.target}"
    )
    out_dir = pathlib.Path(args.out_dir).expanduser().resolve() if args.out_dir else default_out

    if is_mac and args.bundle_app:
        app_bundle = out_dir / f"{exec_name}.app"
        out_bin = app_bundle / "Contents" / "MacOS" / exec_name
    elif is_win:
        app_bundle = None
        out_bin = out_dir / f"{exec_name}.exe"
    else:
        app_bundle = None
        out_bin = out_dir / exec_name

    print(
        f"==> [{spec.app_key}] target={args.target} profile={profile_name} "
        f"title='{app_title}' version='v{version}' -> {out_bin}"
    )
    if args.dry_run:
        preview = {k: (v if not k.endswith("Pem") else f"<{len(v)} chars>") for k, v in rel_json.items()}
        print(f"    [DRY-RUN] sources={len(sources)}, releaseConfig={json.dumps(preview, ensure_ascii=False)}")
        return 0

    if app_bundle is not None and app_bundle.exists():
        shutil.rmtree(app_bundle)
    out_bin.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile("w", dir=out_dir.parent, suffix=f"_{spec.app_key}_release.json", delete=False, encoding="utf-8") as tf:
        json.dump(rel_json, tf, ensure_ascii=False, indent=2)
        tf.write("\n")
        tmp_json = pathlib.Path(tf.name)

    try:
        cmd = [str(tc["zanc"]), "--target", args.target] + roots
        if not is_win and (spec.publish_flag or args.publish):
            cmd.append("--publish")
        if spec.entry_file:
            cmd.extend(["--entry", str(app_repo / spec.entry_file)])
        if is_win:
            cmd.extend(win_flags)
            shim_obj = ensure_win_x64_crt_shim(app_repo / "build" / ".crt_shim", tc["env"]) if args.target == "win-x64" else None
            if shim_obj:
                cmd.extend(["--link-obj", str(shim_obj)])
        for emb in spec.embeds:
            cmd.extend(["--embed", emb])
        cmd.extend(["--embed", f"{tmp_json}=zan_release.json"])
        if is_win and not spec.companion_win_dlls:
            for existing in out_dir.rglob("*"):
                if existing != out_bin and existing.is_file() and existing.suffix.lower() in (".dll", ".exe"):
                    raise ReleaseIntegrityError(f"Single-file release requires a clean binary directory: {existing}")
            # Only promote a verified executable. Never remove files in an existing distribution.
            with tempfile.TemporaryDirectory(dir=out_dir.parent, prefix="win-stage-") as stage:
                candidate = pathlib.Path(stage) / out_bin.name
                subprocess.run(cmd + ["-o", str(candidate)] + sources, cwd=str(app_repo), env=tc["env"], check=True)
                verify_windows_icon(candidate, pathlib.Path(win_flags[win_flags.index("--icon") + 1]))
                # Only a duplicate of an explicitly embedded loader may remain in staging.
                for extra in candidate.parent.iterdir():
                    if extra == candidate:
                        continue
                    if extra.name.lower() != "webview2loader.dll" or not any(
                        (app_repo / src).is_file() and (app_repo / src).read_bytes() == extra.read_bytes()
                        and key and key.encode() in candidate.read_bytes()
                        for src, _, key in (item.partition("=") for item in spec.embeds)
                    ):
                        raise ReleaseIntegrityError(f"Unexpected Windows build output: {extra.name}")
                # Validate the executable alone, without its build-time dependencies.
                isolated = candidate.parent / "single"
                isolated.mkdir()
                candidate = candidate.replace(isolated / candidate.name)
                verify_pe_bundle_integrity(isolated, args.target, [candidate.name])
                candidate.replace(out_bin)
        else:
            if out_bin.exists():
                out_bin.unlink()
            subprocess.run(cmd + ["-o", str(out_bin)] + sources, cwd=str(app_repo), env=tc["env"], check=True)
            if is_win:
                verify_windows_icon(out_bin, pathlib.Path(win_flags[win_flags.index("--icon") + 1]))

        # Stage declared companion Windows DLLs (e.g., WebView2Loader.dll / libsqlite3-0.dll) if needed
        if is_win:
            for rel_dll in spec.companion_win_dlls:
                for root_cand in (app_repo, tc["packagesDir"], tc["sdkDir"] / "packages"):
                    cand = root_cand / rel_dll
                    if cand.is_file():
                        shutil.copy2(cand, out_dir / cand.name)
                        break

        integrity_report: dict = {}
        signing_report: dict = {"verified": False, "mode": "unsigned"}

        if is_mac:
            if app_bundle is not None:
                write_macos_bundle(app_repo, app_bundle, app_title, exec_name, bundle_id, version, icon_icns, icon_png)
                if (out_bin.parent / "libsqlite3.dylib").is_file() and sys.platform == "darwin":
                    subprocess.run(
                        ["install_name_tool", "-add_rpath", "@executable_path", str(out_bin)],
                        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False,
                    )
                integrity_report = verify_macho_bundle_integrity(app_bundle, expected_arch=args.target)
                eff_sign = args.codesign if args.codesign else ("-" if sys.platform == "darwin" else "")
                if eff_sign:
                    ent_path = pathlib.Path(args.entitlements).resolve() if args.entitlements else None
                    signing_report = sign_and_notarize_macos(
                        app_bundle,
                        identity=eff_sign,
                        entitlements=ent_path,
                        notarize=args.notarize,
                        notary_profile=args.notary_profile,
                    )
                    print(
                        f"    [OK] macOS .app verified & signed "
                        f"(identity={eff_sign}, notarize={signing_report['notarization']}): {app_bundle}"
                    )
            else:
                copy_legal_docs(app_repo, out_dir)
                if upd_pub:
                    (out_dir / "update_pubkey.pem").write_text(upd_pub, encoding="utf-8")
                integrity_report = verify_macho_bundle_integrity(out_bin, expected_arch=args.target)
                if args.codesign and sys.platform == "darwin":
                    signing_report = sign_and_notarize_macos(
                        out_bin,
                        identity=args.codesign,
                        notarize=args.notarize,
                        notary_profile=args.notary_profile,
                    )
                size_mb = out_bin.stat().st_size / (1024 * 1024)
                print(f"    [OK] macOS Mach-O verified: {out_bin} ({size_mb:.2f} MB)")
        elif is_win:
            copy_legal_docs(app_repo, out_dir)
            if upd_pub:
                (out_dir / "update_pubkey.pem").write_text(upd_pub, encoding="utf-8")
            integrity_report = verify_pe_bundle_integrity(
                out_dir, expected_arch=args.target,
                allowed_binaries=None if spec.companion_win_dlls else [out_bin.name],
            )
            if args.win_cert_pfx or args.win_cert_thumbprint or os.environ.get("ZAN_WIN_CERT_PFX") or os.environ.get("ZAN_WIN_CERT_THUMBPRINT"):
                signing_report = sign_windows_authenticode(
                    out_dir, pfx_path=args.win_cert_pfx, thumbprint=args.win_cert_thumbprint
                )
            size_mb = out_bin.stat().st_size / (1024 * 1024)
            print(
                f"    [OK] Windows PE & DLL import integrity verified: {out_bin} "
                f"({size_mb:.2f} MB, binaries={integrity_report['binaryCount']})"
            )

        manifest_summary = {
            "appKey": spec.app_key,
            "appTitle": app_title,
            "executableName": exec_name,
            "bundleId": bundle_id,
            "version": version,
            "target": args.target,
            "generatedAtUtc": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "integrity": integrity_report,
            "signing": signing_report,
        }
        (out_dir / "release-manifest.json").write_text(
            json.dumps(manifest_summary, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
        )

        if args.archive_zip:
            zip_target = app_bundle if app_bundle is not None else out_dir
            zip_out = out_dir.parent / f"{exec_name}-v{version}-{args.target}.zip"
            digest = write_verified_zip(zip_target, zip_out)
            print(f"    [OK] Verified archive: {zip_out} (sha256={digest[:16]}...)")

        if args.pack_update:
            key_str = args.update_signing_key or os.environ.get("ZAN_UPDATE_SIGNING_KEY_FILE", "")
            key_path = pathlib.Path(key_str).expanduser().resolve() if key_str else None
            pkg_url = f"{upd_url.rstrip('/')}/release.zip" if upd_url else "release.zip"
            stage_target = (app_bundle / "Contents" / "MacOS") if app_bundle is not None else out_dir
            zp, mp, signed = pack_appupdate_bundle(
                stage_target, out_dir / "update_pkg", exec_name, version, args.changelog, pkg_url, key_path
            )
            sig_label = "RSA-SHA256 已签名" if signed else "未签名(可通过 --update-signing-key 签名)"
            print(f"    [OK] 已生成自动更新发布包: {zp} + {mp} ({sig_label})")
        return 0
    finally:
        tmp_json.unlink(missing_ok=True)


# ---------------------------------------------------------------------------
# 6. Standalone CLI Entry Point (verify-win / verify-mac / sign-mac / sign-win / archive-zip)
# ---------------------------------------------------------------------------

def main(argv: Optional[Sequence[str]] = None) -> int:
    ap = argparse.ArgumentParser(description="Zan Unified Release Integrity, Signing & Packaging CLI")
    sub = ap.add_subparsers(dest="cmd", required=True)

    p_vw = sub.add_parser("verify-win", help="Verify Windows PE (.exe/.dll) architecture & import-table DLL integrity")
    p_vw.add_argument("path", type=pathlib.Path)
    p_vw.add_argument("--arch", default="win-x64", choices=["win-x64", "win-arm64", "win-x86"])
    p_vw.add_argument("--allow-binary", action="append", default=None)
    p_vw.add_argument("--manifest-out", type=pathlib.Path, default=None)

    p_vm = sub.add_parser("verify-mac", help="Verify macOS .app / Mach-O architecture & dylib load-command integrity")
    p_vm.add_argument("path", type=pathlib.Path)
    p_vm.add_argument("--arch", default="macos-arm64", choices=["macos-arm64", "macos-x64"])
    p_vm.add_argument("--manifest-out", type=pathlib.Path, default=None)

    p_sm = sub.add_parser("sign-mac", help="Inside-out codesign (Hardened Runtime) & optional Apple Notarization")
    p_sm.add_argument("path", type=pathlib.Path)
    p_sm.add_argument("--identity", default="-")
    p_sm.add_argument("--entitlements", type=pathlib.Path, default=None)
    p_sm.add_argument("--notarize", action="store_true")
    p_sm.add_argument("--notary-profile", default="")
    p_sm.add_argument("--apple-id", default="")
    p_sm.add_argument("--team-id", default="")

    p_sw = sub.add_parser("sign-win", help="Sign Windows PE (.exe/.dll) with Authenticode SHA-256 + timestamp")
    p_sw.add_argument("path", type=pathlib.Path)
    p_sw.add_argument("--pfx", default="")
    p_sw.add_argument("--thumbprint", default="")
    p_sw.add_argument("--timestamp-url", default="http://timestamp.digicert.com")

    p_az = sub.add_parser("archive-zip", help="Create deterministic permission-preserving ZIP + .sha256 receipt")
    p_az.add_argument("source", type=pathlib.Path)
    p_az.add_argument("output", type=pathlib.Path)
    p_az.add_argument("--root-prefix", default="")

    p_ws = sub.add_parser("build-win-shim", help="Compile minimal x86_64 MSVC CRT helper (__chkstk + _fltused)")
    p_ws.add_argument("scratch_dir", type=pathlib.Path)

    args = ap.parse_args(argv)
    try:
        if args.cmd == "build-win-shim":
            tc = discover_zan_toolchain()
            obj = ensure_win_x64_crt_shim(args.scratch_dir.resolve(), tc["env"])
            if obj is None or not obj.is_file():
                raise ReleaseIntegrityError("Failed to compile win-x64 CRT shim object")
            print(obj)
            return 0
        if args.cmd == "verify-win":
            rep = verify_pe_bundle_integrity(args.path, expected_arch=args.arch, allowed_binaries=args.allow_binary)
            if args.manifest_out:
                args.manifest_out.parent.mkdir(parents=True, exist_ok=True)
                args.manifest_out.write_text(json.dumps(rep, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
            print(f"[PASS] Windows PE integrity ({args.arch}): {rep['binaryCount']} binary(ies) verified")
            return 0
        if args.cmd == "verify-mac":
            rep = verify_macho_bundle_integrity(args.path, expected_arch=args.arch)
            if args.manifest_out:
                args.manifest_out.parent.mkdir(parents=True, exist_ok=True)
                args.manifest_out.write_text(json.dumps(rep, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
            print(f"[PASS] macOS Mach-O integrity ({args.arch}): {rep['binaryCount']} binary(ies) verified")
            return 0
        if args.cmd == "sign-mac":
            rep = sign_and_notarize_macos(
                args.path,
                identity=args.identity,
                entitlements=args.entitlements,
                notarize=args.notarize,
                notary_profile=args.notary_profile,
                apple_id=args.apple_id,
                team_id=args.team_id,
            )
            print(
                f"[PASS] macOS signed & verified ({len(rep['signedItems'])} item(s), "
                f"identity={rep['identity']}, notarize={rep['notarization']})"
            )
            return 0
        if args.cmd == "sign-win":
            rep = sign_windows_authenticode(
                args.path, pfx_path=args.pfx, thumbprint=args.thumbprint, timestamp_url=args.timestamp_url
            )
            print(f"[PASS] Windows Authenticode signed ({rep['tool']}): {rep['signedFiles']}")
            return 0
        if args.cmd == "archive-zip":
            digest = write_verified_zip(args.source, args.output, root_prefix=args.root_prefix)
            print(f"[PASS] Packaged {args.output} (sha256={digest})")
            return 0
    except ReleaseIntegrityError as exc:
        print(f"[FAIL] {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
