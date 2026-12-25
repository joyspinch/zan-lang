#!/usr/bin/env python3
"""
scripts/sync_standards.py

Single-source-of-truth synchronizer for Zan engineering standards & AI skills.
- Canonical standards source: docs/standards/{CONSTITUTION.md, FRONTEND_CONSTITUTION.md}
  -> mirrored to sibling ../ZanAgent/docs/standards/ (if present)
- Canonical skills source: .agents/skills/
  -> mirrored to tools/ai_pack/skills/ (for skills existing in ai_pack)
  -> optionally mirrored to user global ~/.agents/skills/ (--global or --global-dir)

Usage:
    python3 scripts/sync_standards.py [--check] [--global-dir /Users/<user>/.agents/skills]
"""

import argparse
import os
import shutil
import sys

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STANDARDS_SRC = os.path.join(REPO_ROOT, "docs", "standards")
STANDARDS_FILES = ("CONSTITUTION.md", "FRONTEND_CONSTITUTION.md")

ZAN_AGENT_STANDARDS = os.path.normpath(
    os.path.join(REPO_ROOT, "..", "ZanAgent", "docs", "standards")
)
WORKSPACE_SKILLS = os.path.join(REPO_ROOT, ".agents", "skills")
AI_PACK_SKILLS = os.path.join(REPO_ROOT, "tools", "ai_pack", "skills")


def read_bytes(path):
    with open(path, "rb") as f:
        return f.read()


def sync_file(src, dst, check_only, label, drifts):
    if not os.path.isfile(src):
        return
    src_bytes = read_bytes(src)
    dst_bytes = read_bytes(dst) if os.path.isfile(dst) else None
    if src_bytes == dst_bytes:
        return
    if check_only:
        drifts.append(f"DRIFT {label}: {dst}")
        return
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    with open(dst, "wb") as f:
        f.write(src_bytes)
    print(f"SYNC  {label}: {dst}")


def sync_skill_dir(src_dir, dst_dir, check_only, label, drifts):
    for root, _, files in os.walk(src_dir):
        rel_root = os.path.relpath(root, src_dir)
        for name in sorted(files):
            if name == ".DS_Store":
                continue
            src = os.path.join(root, name)
            dst = (
                os.path.join(dst_dir, name)
                if rel_root == "."
                else os.path.join(dst_dir, rel_root, name)
            )
            sync_file(src, dst, check_only, label, drifts)


def main():
    parser = argparse.ArgumentParser(description="Sync Zan standards and skills from SSOT.")
    parser.add_argument("--check", action="store_true", help="Check drift without writing.")
    parser.add_argument(
        "--global-dir",
        default="",
        help="Optional user global skills directory (e.g. /Users/<user>/.agents/skills).",
    )
    args = parser.parse_args()

    drifts = []

    # 1. Sync CONSTITUTION.md & FRONTEND_CONSTITUTION.md -> ../ZanAgent/docs/standards/
    if os.path.isdir(os.path.dirname(ZAN_AGENT_STANDARDS)):
        for fname in STANDARDS_FILES:
            sync_file(
                os.path.join(STANDARDS_SRC, fname),
                os.path.join(ZAN_AGENT_STANDARDS, fname),
                args.check,
                "ZanAgent/docs/standards",
                drifts,
            )

    # 2. Sync .agents/skills/<skill> -> tools/ai_pack/skills/<skill> (for skills in ai_pack)
    if os.path.isdir(WORKSPACE_SKILLS) and os.path.isdir(AI_PACK_SKILLS):
        for skill in sorted(os.listdir(AI_PACK_SKILLS)):
            src_skill = os.path.join(WORKSPACE_SKILLS, skill)
            dst_skill = os.path.join(AI_PACK_SKILLS, skill)
            if os.path.isdir(src_skill) and os.path.isdir(dst_skill):
                sync_skill_dir(src_skill, dst_skill, args.check, f"ai_pack/{skill}", drifts)

    # 3. Sync tools/ai_pack/skills/<skill> -> user global skills dir (if provided)
    global_dir = args.global_dir
    if not global_dir:
        candidate = os.path.expanduser("~/.agents/skills")
        if os.path.isdir(candidate):
            global_dir = candidate
    if global_dir and os.path.isdir(global_dir):
        for skill in sorted(os.listdir(AI_PACK_SKILLS)):
            src_skill = os.path.join(AI_PACK_SKILLS, skill)
            dst_skill = os.path.join(global_dir, skill)
            if os.path.isdir(src_skill):
                sync_skill_dir(src_skill, dst_skill, args.check, f"global/{skill}", drifts)

    if args.check:
        if drifts:
            for item in drifts:
                print(item)
            print(f"Total drift count: {len(drifts)}", file=sys.stderr)
            return 1
        print("OK: standards and skills are in sync.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
