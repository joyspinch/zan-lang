#!/usr/bin/env python3
"""Check that bundled or built Mach-O runtime objects import nothing outside the
bundled Apple TBD stubs (`toolchain/macos/libSystem.tbd` and `libc++abi.tbd`).

Every symbol a cross-linked macOS program pulls in must be exported by
toolchain/macos/*.tbd or defined by another object in the same arch directory,
otherwise `zanc --target macos-*` fails at link time. `zan_co_ready` is
provided by the compiled program itself and is the only expected exception.

Pure-Zan runtime bundles live under `toolchain/runtime-bundles/macos-{arm64,x64}`
(release SDK) or `build/pure-zan-rt/macos-{arm64,x64}` (local build). Pass
`--runtime-dir <dir>` to check a specific bundle root.

    python3 scripts/check_macos_rt.py
    python3 scripts/check_macos_rt.py --runtime-dir build/pure-zan-rt
"""
import argparse
import os
import re
import struct
import sys

LC_SYMTAB = 0x2
PROVIDED_BY_PROGRAM = {"_zan_co_ready"}


def symbols(path):
    """Return (undefined, defined) symbol names of a Mach-O object."""
    d = open(path, "rb").read()
    magic, _cputype, _cpusub, _ftype, ncmds = struct.unpack_from("<IiiII", d, 0)
    if magic != 0xFEEDFACF:
        raise SystemExit(f"{path}: not a 64-bit little-endian Mach-O object")
    off, undef, defined = 32, set(), set()
    for _ in range(ncmds):
        cmd, cmdsize = struct.unpack_from("<II", d, off)
        if cmd == LC_SYMTAB:
            symoff, nsyms, stroff, _strsize = struct.unpack_from("<IIII", d, off + 8)
            for i in range(nsyms):
                n_strx, n_type, _n_sect, _n_desc, n_value = struct.unpack_from(
                    "<IBBHQ", d, symoff + i * 16)
                end = d.index(b"\0", stroff + n_strx)
                name = d[stroff + n_strx:end].decode()
                if (n_type & 0x0E) == 0 and (n_type & 0xE0) == 0 and n_value == 0:
                    undef.add(name)
                elif (n_type & 0x0E) != 0:
                    defined.add(name)
        off += cmdsize
    return undef, defined


def find_arch_dirs(root, runtime_dir):
    """Return list of (label, dir_path) pairs containing Mach-O .o files."""
    candidates = []
    if runtime_dir:
        for arch in ("arm64", "x64"):
            candidates.append((f"macos-{arch}", os.path.join(runtime_dir, f"macos-{arch}")))
            candidates.append((arch, os.path.join(runtime_dir, arch)))
    else:
        for base in (
            os.path.join(root, "toolchain", "runtime-bundles"),
            os.path.join(root, "build", "pure-zan-rt"),
        ):
            for arch in ("arm64", "x64"):
                candidates.append((f"macos-{arch}", os.path.join(base, f"macos-{arch}")))
        for arch in ("arm64", "x64"):
            candidates.append((arch, os.path.join(root, "toolchain", "macos", arch)))

    found = []
    seen = set()
    for label, path in candidates:
        if label in seen or not os.path.isdir(path):
            continue
        objs = [f for f in os.listdir(path) if f.endswith(".o")]
        if objs:
            seen.add(label)
            found.append((label, path, sorted(objs)))
    return found


def main():
    parser = argparse.ArgumentParser(description="Verify macOS Mach-O runtime symbol imports against bundled TBDs.")
    parser.add_argument("--runtime-dir", default="", help="Optional runtime bundle root containing macos-arm64/macos-x64")
    args = parser.parse_args()

    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    mac = os.path.join(root, "toolchain", "macos")
    tbd_files = [f for f in ("libSystem.tbd", "libc++abi.tbd") if os.path.isfile(os.path.join(mac, f))]
    if "libSystem.tbd" not in tbd_files:
        print(f"ERROR: missing {os.path.join(mac, 'libSystem.tbd')}", file=sys.stderr)
        return 1

    exported = set()
    for tbd in tbd_files:
        exported |= set(re.findall(r"_[A-Za-z0-9_$.]+", open(os.path.join(mac, tbd)).read()))

    arch_dirs = find_arch_dirs(root, args.runtime_dir)
    if not arch_dirs:
        if args.runtime_dir:
            print(f"ERROR: no Mach-O .o files found under {args.runtime_dir}", file=sys.stderr)
            return 1
        print(f"ok: verified {len(tbd_files)} macOS TBD stub(s) ({len(exported)} exported symbols); "
              "no prebuilt macOS .o bundles present (build pure_zan_runtime or pass --runtime-dir to inspect objects)")
        return 0

    bad = 0
    for label, sub_dir, objects in arch_dirs:
        bundled = set()
        for name in objects:
            bundled |= symbols(os.path.join(sub_dir, name))[1]
        provided = bundled | PROVIDED_BY_PROGRAM
        for name in objects:
            path = os.path.join(sub_dir, name)
            missing = sorted(symbols(path)[0] - exported - provided)
            print(f"{label}/{name}: {'ok' if not missing else 'MISSING ' + ', '.join(missing)}")
            bad += len(missing)
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
