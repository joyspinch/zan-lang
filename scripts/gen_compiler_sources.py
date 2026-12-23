#!/usr/bin/env python3
"""Generate/verify scripts/compiler_sources.txt -- the canonical source list of
the pure-Zan compiler chain (src/compiler/).

Replaces the retired scripts/check_selfhost_docs.py: the old script only
complained about drift, the new one can rewrite the list and is used as a
gate with --check. Every consumer (bootstrap scripts, SDK staging, the
byte-level fixed-point gate) reads the generated file, so a source added to
one place cannot be silently missing from the closure.

Usage:
  python scripts/gen_compiler_sources.py            # rewrite the list
  python scripts/gen_compiler_sources.py --check    # verify no drift (exit 1 on drift)
"""
import argparse
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LIST = ROOT / "scripts" / "compiler_sources.txt"
SRC = ROOT / "src"

# Same subdirectories the CMake zanc2 target globs (CMakeLists.txt).
SUBDIRS = ("Base", "Frontend", "Sema", "Mir", "Llvm", "Codegen", "Driver", "Packaging")

HEADER = """# Canonical source list of the pure-Zan compiler chain (src/compiler/).
# Paths are relative to src/ and carry no .zan suffix, exactly like the
# retired scripts/selfhost_sources.txt did: every consumer (bootstrap scripts,
# SDK staging, the byte-level fixed-point gate) reads THIS file so a source
# added in one place cannot be silently missing from the closure.
# Keep in sync with the CMake glob in CMakeLists.txt (zanc2 target) --
# scripts/gen_compiler_sources.py --check enforces it.
#
# One entry per line: <subdir>/<file>
"""


def collect() -> list[str]:
    entries = []
    for sub in SUBDIRS:
        for path in sorted((SRC / "compiler" / sub).rglob("*.zan")):
            entries.append(str(path.relative_to(SRC).with_suffix("")).replace("\\", "/"))
    # Sort by the path WITH the .zan suffix, i.e. exactly what the CMake
    # list(SORT) over the glob sees.  Sorting the suffix-stripped names
    # differs: "X" is a prefix of "X.Y", so the stripped order puts "X" first
    # while the suffixed order puts "X.Y" first ('.' < 'z' at the differing
    # byte).  The two orders disagree from the first such name on, and a
    # different source order shifts symbol IDs and literal indices -- which
    # makes the byte-level fixed-point comparison compare different inputs.
    return sorted(entries, key=lambda e: e + ".zan")


def render(entries: list[str]) -> str:
    return HEADER + "\n" + "\n".join(entries) + "\n"


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--check", action="store_true", help="verify the list matches src/compiler/ (no write)")
    args = ap.parse_args()

    entries = collect()
    if not entries:
        print("gen_compiler_sources: no sources found under src/compiler/", file=sys.stderr)
        return 2
    expected = render(entries)

    if args.check:
        if not LIST.is_file():
            print(f"DRIFT: missing {LIST}", file=sys.stderr)
            return 1
        actual = LIST.read_text(encoding="utf-8").replace("\r\n", "\n")
        if actual != expected:
            print(
                f"DRIFT: {LIST} is out of sync with src/compiler/ "
                f"(run scripts/gen_compiler_sources.py)",
                file=sys.stderr,
            )
            return 1
        print(f"[PASS] compiler_sources sync check ({len(entries)} sources)")
        return 0

    LIST.write_text(expected, encoding="utf-8", newline="\n")
    print(f"[OK] wrote {LIST} ({len(entries)} sources)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
