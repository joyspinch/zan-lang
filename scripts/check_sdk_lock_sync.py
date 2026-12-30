#!/usr/bin/env python3
"""Audit tools/sdk_packages/zan.lock against split package repos and origin/main.

Verifies that every locked `gitCommit` is reachable from `origin/main` (required
for clean-machine restore) and prints the exact topological dependency push order
for all split repositories that are ahead of `origin/main`.
"""

from __future__ import annotations

import argparse
import collections
import json
import pathlib
import subprocess
import sys


def git_out(repo: pathlib.Path, *args: str) -> tuple[int, str]:
    r = subprocess.run(["git", "-C", str(repo), *args], capture_output=True, text=True)
    return r.returncode, r.stdout.strip()


def pkg_to_dir(pkg_name: str) -> str:
    return pkg_name.split("@", 1)[0].lower().replace(".", "-")


def main() -> int:
    ap = argparse.ArgumentParser(description="Audit zan.lock vs split repos & origin/main.")
    ap.add_argument("--lock", default="tools/sdk_packages/zan.lock", help="Path to zan.lock")
    ap.add_argument("--split-dir", default="/Users/qq/Desktop/zan-packages-split", help="Split repos root")
    ap.add_argument("--print-push-script", action="store_true", help="Print dependency-ordered git push commands")
    args = ap.parse_args()

    lock_path = pathlib.Path(args.lock).resolve()
    split_dir = pathlib.Path(args.split_dir).resolve()
    data = json.loads(lock_path.read_text(encoding="utf-8"))
    pkgs_raw = data.get("packages", [])
    pkgs: dict[str, dict] = {}
    if isinstance(pkgs_raw, list):
        for item in pkgs_raw:
            if isinstance(item, dict) and "name" in item:
                pkgs[item["name"]] = item
    elif isinstance(pkgs_raw, dict):
        pkgs = pkgs_raw

    unpushed_lock: list[tuple[str, str]] = []
    head_drift: list[tuple[str, str, str]] = []
    missing_repos: list[str] = []
    dirty_repos: list[str] = []
    ahead_counts: dict[str, int] = {}
    deps_map: dict[str, list[str]] = {}

    if not split_dir.is_dir():
        print(f"ERROR: split package directory does not exist: {split_dir}", file=sys.stderr)
        return 2

    for pkg_name, meta in sorted(pkgs.items()):
        dname = pkg_to_dir(pkg_name)
        repo = split_dir / dname
        raw_deps = meta.get("dependencies", [])
        dep_names = list(raw_deps.keys()) if isinstance(raw_deps, dict) else list(raw_deps)
        deps_map[dname] = [pkg_to_dir(d) for d in dep_names]
        if not (repo / ".git").exists():
            missing_repos.append(pkg_name)
            continue
        locked = meta.get("gitCommit", "")
        rc_head, head = git_out(repo, "rev-parse", "HEAD")
        rc_ahead, ahead_s = git_out(repo, "rev-list", "--count", "origin/main..HEAD")
        ahead = int(ahead_s) if rc_ahead == 0 and ahead_s.isdigit() else 0
        if ahead > 0:
            ahead_counts[dname] = ahead
        if locked:
            rc_anc, _ = git_out(repo, "merge-base", "--is-ancestor", locked, "origin/main")
            if rc_anc != 0:
                unpushed_lock.append((pkg_name, locked[:8]))
            if rc_head == 0 and head and not head.startswith(locked) and not locked.startswith(head):
                head_drift.append((pkg_name, locked[:8], head[:8]))
        rc_st, st = git_out(repo, "status", "--porcelain")
        if rc_st == 0 and st:
            dirty_repos.append(dname)

    # Also scan any extra split repos ahead of origin/main not in zan.lock
    for child in sorted(split_dir.iterdir()):
        if not child.is_dir() or not (child / ".git").exists():
            continue
        dname = child.name
        if dname not in ahead_counts:
            rc_ahead, ahead_s = git_out(child, "rev-list", "--count", "origin/main..HEAD")
            ahead = int(ahead_s) if rc_ahead == 0 and ahead_s.isdigit() else 0
            if ahead > 0:
                ahead_counts[dname] = ahead
                deps_map.setdefault(dname, [])
        if dname not in dirty_repos:
            rc_st, st = git_out(child, "status", "--porcelain")
            if rc_st == 0 and st:
                dirty_repos.append(dname)

    # Topological sort of ahead repos
    ahead_set = set(ahead_counts.keys())
    indeg = {n: 0 for n in ahead_set}
    adj: dict[str, list[str]] = collections.defaultdict(list)
    for n in ahead_set:
        for dep in deps_map.get(n, []):
            if dep in ahead_set and dep != n:
                adj[dep].append(n)
                indeg[n] += 1

    ready = sorted([n for n, d in indeg.items() if d == 0])
    order: list[str] = []
    while ready:
        cur = ready.pop(0)
        order.append(cur)
        for nxt in sorted(adj[cur]):
            indeg[nxt] -= 1
            if indeg[nxt] == 0:
                ready.append(nxt)
                ready.sort()
    for rem in sorted(ahead_set - set(order)):
        order.append(rem)

    print(f"Locked packages: {len(pkgs)}")
    print(f"Missing split repos: {len(missing_repos)}")
    print(f"Repos ahead of origin/main: {len(order)}")
    print(f"Locked commits NOT reachable from origin/main: {len(unpushed_lock)}")
    print(f"Locked commits differing from local HEAD: {len(head_drift)}")
    print(f"Dirty split repos: {len(dirty_repos)}")

    if missing_repos:
        sample = ", ".join(missing_repos[:10])
        suffix = f" ... (+{len(missing_repos) - 10} more)" if len(missing_repos) > 10 else ""
        print(f"ERROR: {len(missing_repos)} locked package repo(s) missing under {split_dir}: {sample}{suffix}", file=sys.stderr)

    if len(pkgs) == 0:
        print(f"ERROR: lockfile contains 0 packages: {lock_path}", file=sys.stderr)
        return 2

    if args.print_push_script and order:
        print("\n# Dependency-ordered push commands:")
        for idx, dname in enumerate(order, 1):
            print(f"git -C {split_dir / dname} push origin main  # {idx}. +{ahead_counts[dname]}")

    return 1 if (unpushed_lock or missing_repos) else 0


if __name__ == "__main__":
    raise SystemExit(main())
