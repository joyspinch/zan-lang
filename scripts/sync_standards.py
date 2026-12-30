#!/usr/bin/env python3
"""Mirror canonical standards and skills. --check is read-only.

The publication column of .agents/skills/SKILLS_GOVERNANCE.md determines
SDK membership. Never propagate a stale SDK file into a user installation.
"""

import argparse
from pathlib import Path
import re
import sys


ROOT = Path(__file__).resolve().parents[1]
STANDARDS = ("CONSTITUTION.md", "FRONTEND_CONSTITUTION.md")


def inventory(root):
    if not root.is_dir():
        return set()
    return {p.relative_to(root) for p in root.rglob("*")
            if p.is_file() and p.name != ".DS_Store" and "__pycache__" not in p.parts}


def published_files(source):
    """Validate the workspace before writing anything, including installed copies."""
    catalog = source / "SKILLS_GOVERNANCE.md"
    listed = {}
    for line in catalog.read_text(encoding="utf-8").splitlines():
        fields = [part.strip() for part in line.strip("|").split("|")]
        if len(fields) != 3 or not line.startswith("|") or fields[0] in {"skill", "---"}:
            continue
        name, _, publish = fields
        if not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", name) or name in listed:
            raise ValueError(f"{catalog}: invalid or duplicate entry {name!r}")
        if publish not in {"是", "否", "否（仅工作区）"}:
            raise ValueError(f"{catalog}: unknown publication setting for {name}")
        listed[name] = publish == "是"
    folders = {p.name for p in source.iterdir() if p.is_dir() and not p.name.startswith(".")}
    if not listed or folders != set(listed):
        raise ValueError(f"{catalog}: check skill directories {sorted(folders ^ set(listed))}")
    files = set()
    for name, publish in listed.items():
        entry = source / name / "SKILL.md"
        header, sep, _ = entry.read_text(encoding="utf-8").partition("\n---\n")
        if not sep or not header.startswith("---\n") or f"name: {name}" not in header.splitlines():
            raise ValueError(f"{entry}: missing front matter or incorrect skill name")
        if not re.search(r"^description: [^\s].*$", header, re.M):
            raise ValueError(f"{entry}: missing skill description")
        if publish:
            files.update(Path(name) / path for path in inventory(entry.parent))
    for rel in sorted(files):
        if rel.suffix != ".md":
            continue
        path = source / rel
        body = path.read_text(encoding="utf-8")
        for target in re.findall(r'\]\(([^)#\s]+)(?:#[^)]*)?\)', body):
            if "://" in target:
                continue
            resolved = (path.parent / target).resolve()
            if not resolved.is_relative_to(source) or resolved.relative_to(source) not in files:
                raise ValueError(f"{path}: target not published: {target}")
    return files


def synchronize(root, global_dir, check):
    source = (root / ".agents/skills").resolve()
    pack = root / "tools/ai_pack/skills"
    files = published_files(source)
    mirror = root.parent / "ZanAgent/docs"
    pairs = []
    for name in STANDARDS:
        src = root / "docs/standards" / name
        if not src.is_file():
            raise ValueError(f"missing canonical standard: {src}")
        if mirror.is_dir():
            pairs.append((src, mirror / "standards" / name))
    for rel in sorted(files):
        pairs.append((source / rel, pack / rel))
        if global_dir is not None:
            pairs.append((source / rel, global_dir / rel))

    # Surface retired SDK files without deleting user data or publishing them.
    stale = sorted(inventory(pack) - files)
    for rel in stale:
        print(f"STALE SDK file, review before removal: {pack / rel}", file=sys.stderr)
    changed = 0
    for src, dst in pairs:
        content = src.read_bytes()
        if dst.is_file() and dst.read_bytes() == content:
            continue
        if check:
            print(f"DRIFT {dst}")
        else:
            dst.parent.mkdir(parents=True, exist_ok=True)
            dst.write_bytes(content)
            print(f"SYNC  {dst}")
        changed += 1
    if stale or (check and changed):
        return 1
    if check:
        print("OK: standards and skills are in sync.")
    return 0


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="Check drift without writing.")
    parser.add_argument("--global-dir", type=Path, help="Override the global skills location.")
    args = parser.parse_args()
    global_dir = args.global_dir
    if global_dir is None:
        default = Path.home() / ".agents/skills"
        if default.is_dir():
            global_dir = default
    try:
        return synchronize(ROOT, global_dir, args.check)
    except (OSError, ValueError) as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
