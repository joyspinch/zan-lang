#!/usr/bin/env python3
"""Byte-level fixed-point gate for the pure-Zan compiler chain.

The linker stamps the current time into the PE header (and into the CodeView
debug directory), so two builds of the same sources differ in exactly those
bytes even when the compiler output is identical.  On macOS the same role is
played by the Mach-O LC_UUID and the ad-hoc code signature (whose identifier
is the output file name, so even its length changes with the name).  This
gate therefore compares artifacts with those build stamps normalized away,
and reports what remains.

Modes
-----
compare  --a A --b B [--json REPORT]
    Compare two existing artifacts.

chain    --gen2 <zanc2_stage2.exe> --runtime-obj <obj> --sources <list>
          --work <dir> [--depth N] [--gen1 <zanc2.exe>] [--json REPORT]
    Build gen3 = gen2(sources, runtime-obj), gen4 = gen3(sources,
    runtime-obj), ... and compare every consecutive pair.  The chain has
    converged when a pair matches.  --gen1 additionally reports the stage-0
    gap as informational: the Stage0 C host and the pure-Zan host differ in
    codegen/symbol emission and link different runtimes, so gen1 cannot
    join the same-runtime chain (see TASKS.md B-ID249).

Exit codes
----------
0  every compared pair matched (after stamp normalization)
1  at least one pair differs in real content
2  usage / build error
"""
import argparse
import hashlib
import json
import os
import re
import struct
import subprocess
import sys
import tempfile

# PE header fields that legitimately change between two builds of the same
# content: TimeDateStamp (COFF header offset 4) and CheckSum (optional
# header offset 64).  The PE signature is 4 bytes, the COFF header is 20 bytes.
PE_TIMESTAMP_OFFSET = 8    # e_lfanew + 8  (PE sig 4 + Machine 2 + Sections 2)
PE_CHECKSUM_OFFSET = 88    # e_lfanew + 88 (PE sig 4 + COFF 20 + opt hdr 64)


def _rva_to_offset(out: bytes, e_lfanew: int, rva: int):
    """Map an RVA to a file offset through the PE section table."""
    nsections = struct.unpack_from("<H", out, e_lfanew + 6)[0]
    opt_size = struct.unpack_from("<H", out, e_lfanew + 20)[0]
    sec = e_lfanew + 24 + opt_size
    for i in range(nsections):
        off = sec + i * 40
        if off + 40 > len(out):
            break
        vsize, vaddr, rawsize, rawptr = struct.unpack_from("<IIII", out, off + 8)
        if vaddr <= rva < vaddr + max(vsize, rawsize):
            return rawptr + (rva - vaddr)
    return None


# Mach-O (64-bit, little-endian) load commands touched by normalization.
MH_MAGIC_64_LE = b"\xcf\xfa\xed\xfe"
LC_SEGMENT_64 = 0x19
LC_UUID = 0x1B
LC_CODE_SIGNATURE = 0x1D


def normalize_macho(blob: bytes) -> bytes:
    """Strip the Mach-O build identity so two links of the same content compare equal.

    - LC_UUID: zeroed (ld derives it per link, not from the compiler output).
    - LC_CODE_SIGNATURE: the signature blob is cut off (it hashes the header,
      which holds the UUID, and embeds the output file name as identifier) and
      its datasize field is zeroed.
    - __LINKEDIT filesize/vmsize: zeroed, since they include the signature.
    Everything before the signature -- all code, data, symbols and the rest of
    the link-edit data -- is still compared byte for byte.
    """
    out = bytearray(blob)
    if len(out) < 32:
        return bytes(out)
    ncmds, sizeofcmds = struct.unpack_from("<II", out, 16)
    off, end = 32, 32 + sizeofcmds
    sig_off = None
    for _ in range(ncmds):
        if off + 8 > min(end, len(out)):
            break
        cmd, cmdsize = struct.unpack_from("<II", out, off)
        if cmdsize < 8:
            break
        if cmd == LC_UUID and off + 24 <= len(out):
            out[off + 8:off + 24] = b"\0" * 16
        elif cmd == LC_CODE_SIGNATURE and off + 16 <= len(out):
            sig_off = struct.unpack_from("<I", out, off + 8)[0]
            out[off + 12:off + 16] = b"\0" * 4
        elif cmd == LC_SEGMENT_64 and off + 56 <= len(out):
            if bytes(out[off + 8:off + 24]).rstrip(b"\0") == b"__LINKEDIT":
                out[off + 32:off + 40] = b"\0" * 8  # vmsize
                out[off + 48:off + 56] = b"\0" * 8  # filesize
        off += cmdsize
    if sig_off is not None and 0 < sig_off <= len(out):
        del out[sig_off:]
    return bytes(out)


def normalize(blob: bytes) -> bytes:
    """Zero the build-time stamps so two builds of the same content compare equal.

    Zeroed: PE TimeDateStamp, PE CheckSum, and the TimeDateStamp of every
    IMAGE_DEBUG_DIRECTORY entry (the linker repeats the stamp there; the RSDS
    payload itself is left untouched).
    """
    if blob[:4] == MH_MAGIC_64_LE:
        return normalize_macho(blob)
    out = bytearray(blob)
    if out[:2] != b"MZ" or len(out) < 0x40:
        return bytes(out)
    e_lfanew = struct.unpack_from("<I", out, 0x3C)[0]
    if e_lfanew + 96 > len(out) or out[e_lfanew:e_lfanew + 4] != b"PE\0\0":
        return bytes(out)

    ts = e_lfanew + PE_TIMESTAMP_OFFSET
    if ts + 4 <= len(out):
        out[ts:ts + 4] = b"\0\0\0\0"
    cs = e_lfanew + PE_CHECKSUM_OFFSET
    if cs + 4 <= len(out):
        out[cs:cs + 4] = b"\0\0\0\0"

    # Debug directory: DataDirectory[6] (PE32+ -> optional header + 112).
    opt = e_lfanew + 24
    magic = struct.unpack_from("<H", out, opt)[0]
    dd_base = opt + (112 if magic == 0x20B else 96)
    if dd_base + 6 * 8 + 8 <= len(out):
        dbg_rva, dbg_size = struct.unpack_from("<II", out, dd_base + 6 * 8)
        if dbg_rva and dbg_size:
            dbg_off = _rva_to_offset(out, e_lfanew, dbg_rva)
            if dbg_off is not None:
                n = dbg_size // 28
                for i in range(n):
                    e = dbg_off + i * 28
                    if e + 28 > len(out):
                        break
                    # IMAGE_DEBUG_DIRECTORY: Characteristics(0) TimeDateStamp(4)
                    out[e + 4:e + 8] = b"\0\0\0\0"
    return bytes(out)


def compare(a_path: str, b_path: str):
    a = open(a_path, "rb").read()
    b = open(b_path, "rb").read()
    na, nb = normalize(a), normalize(b)
    res = {
        "a": a_path, "b": b_path,
        "size_a": len(a), "size_b": len(b),
        "sha_a": hashlib.sha256(a).hexdigest(),
        "sha_b": hashlib.sha256(b).hexdigest(),
        "sha_a_normalized": hashlib.sha256(na).hexdigest(),
        "sha_b_normalized": hashlib.sha256(nb).hexdigest(),
    }
    if na == nb:
        res["verdict"] = "IDENTICAL"
        res["raw_equal"] = (a == b)
        res["differing_offsets"] = []
        return res
    res["verdict"] = "DIFFERENT"
    res["raw_equal"] = (a == b)
    n = min(len(na), len(nb))
    offs = [i for i in range(n) if na[i] != nb[i]]
    if len(na) != len(nb):
        offs.append(-1)  # length mismatch
    res["differing_offsets"] = offs[:64]
    res["differing_offset_count"] = len(offs)
    return res


def read_sources(list_path: str, root: str):
    out = []
    with open(list_path, encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if not line or line.startswith("#"):
                continue
            out.append(os.path.join(root, "src", line + ".zan"))
    return out


def build(compiler: str, srcs, runtime_obj: str, out: str):
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    # A successful compiler exit must produce this generation, even on a rerun.
    with tempfile.TemporaryDirectory(dir=os.path.dirname(os.path.abspath(out))) as work:
        fresh = os.path.join(work, os.path.basename(out))
        cmd = [compiler] + srcs + ["--auto-stdlib", "--stdlib-path", os.path.join(root, "stdlib"),
                                  "--runtime-obj", runtime_obj, "-O2", "-o", fresh]
        if os.name == "nt":
            cmd.extend(["--icon", os.path.join(root, "assets", "zan.ico")])
        r = subprocess.run(cmd, capture_output=True, text=True, errors="replace")
        if r.returncode != 0:
            print("build failed: %s" % out, file=sys.stderr)
            print(((r.stderr or "") + (r.stdout or ""))[-3000:], file=sys.stderr)
            return False
        if not os.path.isfile(fresh) or os.path.getsize(fresh) == 0:
            print("compiler produced no executable: %s" % fresh, file=sys.stderr)
            return False
        os.replace(fresh, out)
    return True


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--a")
    ap.add_argument("--b")
    ap.add_argument("--gen2", help="gen2 artifact (e.g. build/zanc2_stage2.exe)")
    ap.add_argument("--gen1", help="optional gen1 artifact for the stage-0 gap report")
    ap.add_argument("--runtime-obj", help="the ONE runtime object every pure-Zan generation links")
    ap.add_argument("--sources", help="canonical source list (scripts/compiler_sources.txt)")
    ap.add_argument("--work")
    ap.add_argument("--depth", type=int, default=2)
    ap.add_argument("--json")
    args = ap.parse_args()

    results = []
    if args.a and args.b:
        r = compare(args.a, args.b)
        r["kind"] = "chain"
        results.append(r)
        print("%s vs %s -> %s%s" % (
            os.path.basename(r["a"]), os.path.basename(r["b"]), r["verdict"],
            "" if r["raw_equal"] else " (raw bytes differ: build stamps only)"
            if r["verdict"] == "IDENTICAL" else ""))
        if r["verdict"] != "IDENTICAL":
            print("  differing offsets: %s (count %s)" % (
                r["differing_offsets"][:16], r.get("differing_offset_count")))
    elif args.gen2:
        if args.depth < 1:
            ap.error("chain mode needs --depth of at least 1")
        if not (args.runtime_obj and args.sources and args.work):
            print("chain mode needs --runtime-obj, --sources and --work",
                  file=sys.stderr)
            return 2
        repo = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        srcs = read_sources(args.sources, repo)
        os.makedirs(args.work, exist_ok=True)
        # The chain starts at the pure-Zan generation that links the ONE
        # runtime object: gen2 = the CMake-built zanc2_stage2.exe, gen3 =
        # gen2 compiling the same sources against the same runtime, ...
        # (Stage0 zanc has no --runtime-obj switch, so gen1 cannot join the
        # same-runtime chain -- it is reported separately as the stage-0 gap.)
        prev = args.gen2
        prev_name = os.path.basename(prev)
        for i in range(1, args.depth + 1):
            out = os.path.join(args.work, "gen%d.exe" % (i + 2))
            print("building %s with %s ..." % (os.path.basename(out), prev_name))
            if not build(prev, srcs, args.runtime_obj, out):
                return 2
            r = compare(prev, out)
            r["generation"] = "%s vs %s" % (prev_name, os.path.basename(out))
            r["kind"] = "chain"
            results.append(r)
            print("  %s -> %s%s" % (r["generation"], r["verdict"],
                  "" if r["raw_equal"] else
                  " (raw bytes differ: build stamps only)"
                  if r["verdict"] == "IDENTICAL" else ""))
            if r["verdict"] != "IDENTICAL":
                print("  differing offsets: %s (count %s)" % (
                    r["differing_offsets"][:16], r.get("differing_offset_count")))
            prev, prev_name = out, os.path.basename(out)
        if args.gen1:
            r = compare(args.gen1, args.gen2)
            r["generation"] = "stage-0 gap: %s vs %s" % (
                os.path.basename(args.gen1), os.path.basename(args.gen2))
            r["kind"] = "stage-0-gap"
            results.append(r)
            print("  %s -> %s (informational: the Stage0 C host and the pure-Zan "
                  "host differ in codegen/symbol emission AND link different "
                  "runtimes -- see TASKS.md B-ID249)" % (r["generation"], r["verdict"]))
    else:
        ap.print_usage()
        return 2

    if args.json:
        with open(args.json, "w", encoding="utf-8") as fh:
            json.dump(results, fh, indent=2, ensure_ascii=False)
        print("report: %s" % args.json)

    # The pass criterion is the fixed point of the pure-Zan chain: consecutive
    # generations must match.  The stage-0 gap (C host vs pure-Zan host) is
    # reported for information only -- Stage0 zanc has no --runtime-obj
    # switch, so gen1 cannot join the same-runtime chain, and the two hosts
    # are different compilers by construction.
    all_ok = all(r["verdict"] == "IDENTICAL" for r in results
                 if r.get("kind") == "chain")
    print("RESULT: %s" % ("FIXED POINT (all pairs identical)" if all_ok
                           else "NOT a fixed point"))
    return 0 if all_ok else 1


if __name__ == "__main__":
    sys.exit(main())
