#!/usr/bin/env python3
"""Verify single-source-of-truth version consistency across VERSION, compiler, stdlib, and Git tag."""
import argparse
import os
from pathlib import Path
import re
import sys

SEMVER_RE = re.compile(r"^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$")


def check_repo(repo_root: Path, git_ref: str = "") -> list[str]:
    errors: list[str] = []
    version_file = repo_root / "VERSION"
    if not version_file.is_file():
        return [f"Missing VERSION file: {version_file}"]
    version = version_file.read_text(encoding="utf-8").strip()
    if not SEMVER_RE.match(version):
        errors.append(f"VERSION '{version}' is not valid SemVer (expected X.Y.Z[-prerelease])")

    # 1. Git tag ref (when triggered on refs/tags/v*) must match VERSION exactly.
    if git_ref.startswith("refs/tags/v"):
        tag_version = git_ref[len("refs/tags/v"):]
        if tag_version != version:
            errors.append(
                f"Git tag '{git_ref}' (version '{tag_version}') does not match VERSION '{version}'"
            )

    # 2. CompilerVersion constant in src/compiler/Driver/Program.zan must match VERSION.
    program_zan = repo_root / "src/compiler/Driver/Program.zan"
    if program_zan.is_file():
        text = program_zan.read_text(encoding="utf-8")
        m = re.search(r'CompilerVersion\s*=\s*"zanc2\s+([^\s"]+)', text)
        if not m:
            errors.append(f"Could not find CompilerVersion constant in {program_zan}")
        elif m.group(1) != version:
            errors.append(
                f"CompilerVersion '{m.group(1)}' in {program_zan.relative_to(repo_root)} "
                f"does not match VERSION '{version}'"
            )

    # 3. Generated stdlib/System/ZanVersion.zan (if present) must match VERSION.
    stdlib_ver = repo_root / "stdlib/System/ZanVersion.zan"
    if stdlib_ver.is_file():
        text = stdlib_ver.read_text(encoding="utf-8")
        if f'"{version}"' not in text:
            errors.append(
                f"{stdlib_ver.relative_to(repo_root)} does not contain VERSION '{version}'"
            )

    return errors


def main() -> int:
    parser = argparse.ArgumentParser(description="Verify Zan release version consistency.")
    parser.add_argument("--repo", default=".", help="Path to zan-lang repo root")
    parser.add_argument("--ref", default=os.environ.get("GITHUB_REF", ""), help="Git ref (e.g. refs/tags/v0.2.22)")
    args = parser.parse_args()

    errors = check_repo(Path(args.repo).resolve(), args.ref.strip())
    if errors:
        for err in errors:
            print(f"ERROR: {err}", file=sys.stderr)
        return 1
    version = (Path(args.repo).resolve() / "VERSION").read_text(encoding="utf-8").strip()
    print(f"OK: VERSION={version} matches compiler/stdlib" + (f" and ref={args.ref}" if args.ref else ""))
    return 0


if __name__ == "__main__":
    sys.exit(main())
