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
    runtime-obj), ... and require every consecutive pair to match.
    --gen1 also compares the seed-built compiler with gen2 for information.
    Gen1 links a separately compiled Core object.

Exit codes
----------
0  every required pair matched (after stamp normalization)
1  at least one required pair differs in real content
2  usage / build error
"""
import argparse
import hashlib
import json
from operator import ne
import os
from pathlib import Path
import struct
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
# CTest runs with python -I, which omits the script directory.
sys.path.insert(0, str(ROOT / "scripts"))
import release_source_manifest as identity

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
    if blob[:2] != b"MZ" or len(blob) < 0x40:
        return blob
    e_lfanew = struct.unpack_from("<I", blob, 0x3C)[0]
    if e_lfanew + 96 > len(blob) or blob[e_lfanew:e_lfanew + 4] != b"PE\0\0":
        return blob
    out = bytearray(blob)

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


def _differences(a, b):
    """Count every mismatch, retaining only the first 64 offsets."""
    offsets = []
    count = 0
    block = 64 * 1024
    for start in range(0, min(len(a), len(b)), block):
        left, right = a[start:start + block], b[start:start + block]
        if left == right:
            continue
        count += sum(map(ne, left, right))
        if len(offsets) < 64:
            for i, (x, y) in enumerate(zip(left, right)):
                if x != y:
                    offsets.append(start + i)
                    if len(offsets) == 64:
                        break
    if len(a) != len(b):
        count += 1  # Historical protocol counts length mismatch once.
        if len(offsets) < 64:
            offsets.append(-1)
    return offsets, count


def _read_stable(path):
    with open(path, "rb") as stream:
        before = os.fstat(stream.fileno())
        blob = stream.read()
        after = os.stat(path)
    if (not os.path.samestat(before, after) or before.st_mtime_ns != after.st_mtime_ns
            or before.st_size != len(blob) or after.st_size != len(blob)):
        raise ValueError("input changed while reading: %s" % path)
    return blob


def compare(a_path: str, b_path: str):
    a, b = _read_stable(a_path), _read_stable(b_path)
    raw_equal = a == b
    na = normalize(a)
    nb = na if raw_equal else normalize(b)
    equal = na == nb
    sha_a = hashlib.sha256(a).hexdigest()
    sha_b = sha_a if raw_equal else hashlib.sha256(b).hexdigest()
    normalized_a = sha_a if na is a else hashlib.sha256(na).hexdigest()
    normalized_b = normalized_a
    if not equal:
        normalized_b = sha_b if nb is b else hashlib.sha256(nb).hexdigest()
    res = {
        "a": a_path, "b": b_path,
        "size_a": len(a), "size_b": len(b),
        "sha_a": sha_a, "sha_b": sha_b,
        "sha_a_normalized": normalized_a, "sha_b_normalized": normalized_b,
        "verdict": "IDENTICAL" if equal else "DIFFERENT",
        "raw_equal": raw_equal,
        "differing_offsets": [],
    }
    if not equal:
        res["differing_offsets"], res["differing_offset_count"] = _differences(na, nb)
    return res


def _zan_files(directory):
    def fail(error):
        raise error

    for current, _, files in os.walk(directory, onerror=fail):
        for name in files:
            if name.endswith(".zan"):
                yield os.path.join(current, name)


def _chain_inputs(args):
    # Derive the command and manifest hash from the same read.
    manifest = _read_stable(args.sources)
    lines = (line.strip() for line in manifest.decode("utf-8").splitlines())
    srcs = [str(ROOT / "src" / (line + ".zan")) for line in lines
            if line and not line.startswith("#")]
    if not srcs:
        raise ValueError("empty compiler source list")
    paths = [*srcs, args.runtime_obj, args.gen2]
    paths.extend(p for p in os.environ.get("ZAN_RUNTIME_EXTRA_OBJS", "").split(os.pathsep)
                 if p and os.path.isfile(p))
    if args.gen1:
        paths.append(args.gen1)
    for directory in ("stdlib", "src/runtime", "src/accel"):
        paths.extend(_zan_files(ROOT / directory))
    if os.name == "nt":
        paths.append(ROOT / "assets/zan.ico")
        for name in ("ld.lld.exe", "llvm-ar.exe"):
            tool = Path(args.runtime_obj).with_name(name)
            if tool.is_file():
                paths.append(tool)
    snapshot = {p: identity.required_identity(p) for p in sorted(set(map(os.path.abspath, paths)))}
    snapshot[os.path.abspath(args.sources)] = {"sha256": hashlib.sha256(manifest).hexdigest()}
    return srcs, snapshot


def build(compiler: str, srcs, runtime_obj: str, out: str):
    # A successful compiler exit must produce this generation, even on a rerun.
    with tempfile.TemporaryDirectory(dir=os.path.dirname(os.path.abspath(out))) as work:
        fresh = os.path.join(work, os.path.basename(out))
        cmd = [compiler, *srcs, "--auto-stdlib", "--stdlib-path", str(ROOT / "stdlib"),
               "--no-packages", "--no-build-cache", "--runtime-obj", runtime_obj, "-O2", "--codegen-units=0", "-o", fresh]
        if os.name == "nt":
            cmd.extend(["--icon", str(ROOT / "assets/zan.ico")])
        # Core is shared. Each compiler builds its own companion units.
        env = dict(os.environ, ZAN_RUNTIME_SRC=str(ROOT / "src/runtime"),
                   ZAN_ACCEL_SRC=str(ROOT / "src/accel"), ZAN_RUNTIME_CACHE_DIR=work)
        r = subprocess.run(cmd, env=env, capture_output=True, text=True, errors="replace")
        if r.returncode != 0:
            print("build failed: %s" % out, file=sys.stderr)
            print(((r.stderr or "") + (r.stdout or ""))[-3000:], file=sys.stderr)
            return False
        if not os.path.isfile(fresh) or os.path.getsize(fresh) == 0:
            print("compiler produced no executable: %s" % fresh, file=sys.stderr)
            return False
        os.replace(fresh, out)
    return True


def _pair(a, b, kind="chain"):
    record = compare(a, b)
    record["kind"] = kind
    name = "%s vs %s" % (os.path.basename(a), os.path.basename(b))
    note = ""
    if kind == "stage-0-gap":
        note = " (informational, seed-built compiler)"
    elif not record["raw_equal"] and record["verdict"] == "IDENTICAL":
        note = " (raw bytes differ: build stamps only)"
    print("%s -> %s%s" % (name, record["verdict"], note))
    if kind == "chain" and record["verdict"] != "IDENTICAL":
        print("  differing offsets: %s (count %s)" % (
            record["differing_offsets"][:16], record["differing_offset_count"]))
    record["generation"] = name
    return record


def _chain(args):
    srcs, inputs = _chain_inputs(args)
    os.makedirs(args.work, exist_ok=True)
    results = []
    prev = args.gen2
    expected = inputs[os.path.abspath(prev)]["sha256"]
    for generation in range(3, args.depth + 3):
        out = os.path.join(args.work, "gen%d.exe" % generation)
        if os.path.abspath(out) in inputs:
            raise ValueError("generation would overwrite an input: %s" % out)
        print("building %s with %s ..." % (os.path.basename(out), os.path.basename(prev)))
        if not build(prev, srcs, args.runtime_obj, out):
            raise ValueError("could not build %s" % out)
        record = _pair(prev, out)
        if record["sha_a"] != expected:
            raise ValueError("compiler changed between generations: %s" % prev)
        results.append(record)
        prev, expected = out, record["sha_b"]

    if args.gen1:
        results.append(_pair(args.gen1, args.gen2, "stage-0-gap"))
    _, current = _chain_inputs(args)
    if current != inputs:
        changed = sorted(p for p in inputs.keys() | current.keys() if inputs.get(p) != current.get(p))
        raise ValueError("fixed-point inputs changed during the build: %s" % changed[:20])
    # Keep the array of comparison records and their order intact for consumers.
    results[0]["input_snapshot"] = {"files": len(inputs), "sha256": identity.digest(inputs)}
    return results


def _prepare_report(args):
    if not args.json:
        return None
    report = Path(args.json).absolute()
    protected = (args.a, args.b, args.gen1, args.gen2, args.sources, args.runtime_obj)
    if any(path and report.resolve() == Path(path).resolve() for path in protected):
        raise ValueError("report path aliases an input")
    if args.work and report.parent.resolve() == Path(args.work).resolve():
        if report.name.lower() in ("gen%d.exe" % i for i in range(3, args.depth + 3)):
            raise ValueError("report path aliases a generation")
    # Retire an old pass before opening any build input. Do not delete unrelated files.
    if report.is_file() and report.stat().st_size:
        previous = json.loads(report.read_text(encoding="utf-8"))
        if not isinstance(previous, list) or not any(
                isinstance(r, dict) and "verdict" in r for r in previous):
            raise ValueError("existing file is not a fixed-point report: %s" % report)
        report.unlink()
    return report


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--a")
    ap.add_argument("--b")
    ap.add_argument("--gen2", help="gen2 artifact (e.g. build/zanc2_stage2.exe)")
    ap.add_argument("--gen1", help="optional seed-built compiler for comparison with gen2")
    ap.add_argument("--runtime-obj", help="the ONE runtime object every pure-Zan generation links")
    ap.add_argument("--sources", help="canonical source list (scripts/compiler_sources.txt)")
    ap.add_argument("--work")
    ap.add_argument("--depth", type=int, default=2)
    ap.add_argument("--json")
    args = ap.parse_args()

    try:
        report = _prepare_report(args)
        if args.a and args.b:
            results = [_pair(args.a, args.b)]
        elif args.gen2:
            if args.depth < 1 or not (args.runtime_obj and args.sources and args.work):
                raise ValueError("chain mode needs --runtime-obj, --sources, --work and depth >= 1")
            results = _chain(args)
        else:
            ap.print_usage()
            return 2
        if report:
            identity.atomic_json(report, results)
            print("report: %s" % report)
    except (OSError, ValueError) as error:
        print("fixed-point check failed: %s" % error, file=sys.stderr)
        return 2

    all_ok = all(r["verdict"] == "IDENTICAL" for r in results
                 if r.get("kind") == "chain")
    print("RESULT: %s" % ("FIXED POINT (all required pairs identical)" if all_ok
                           else "NOT a fixed point"))
    return 0 if all_ok else 1


if __name__ == "__main__":
    sys.exit(main())
