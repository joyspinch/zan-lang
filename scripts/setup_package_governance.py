#!/usr/bin/env python3
"""Configure shared git hooksPath across independent package repos under zan-packages-split.

Uses local `git config core.hooksPath` so no working tree files inside any package repo
are dirtied, keeping `sync_package_repos.py` happy while enforcing WC §17 and conflict-marker
gates on every commit.

Usage:
  python3 -B scripts/setup_package_governance.py            # dry-run
  python3 -B scripts/setup_package_governance.py --apply    # apply local core.hooksPath
"""
import argparse
from pathlib import Path
import subprocess
import sys


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        '--root',
        type=Path,
        default=Path(__file__).resolve().parents[2] / 'zan-packages-split',
    )
    parser.add_argument('--apply', action='store_true', help='write local core.hooksPath in each package repo')
    args = parser.parse_args()

    zan_root = Path(__file__).resolve().parents[1]
    hooks_dir = (zan_root / 'scripts' / 'hooks' / 'pkg').resolve()
    if not (hooks_dir / 'pre-commit').is_file():
        sys.stderr.write(f'error: shared package hook missing: {hooks_dir / "pre-commit"}\n')
        return 2

    root = args.root.resolve()
    if not root.is_dir():
        sys.stderr.write(f'error: package root not found: {root}\n')
        return 2

    repos = sorted(p for p in root.iterdir() if p.is_dir() and (p / '.git').exists())
    already = 0
    updated = 0
    would_update = 0
    for repo in repos:
        res = subprocess.run(
            ['git', '-C', str(repo), 'config', '--local', '--get', 'core.hooksPath'],
            capture_output=True,
            text=True,
        )
        cur = res.stdout.strip() if res.returncode == 0 else ''
        target = str(hooks_dir)
        if cur == target:
            already += 1
            continue
        if args.apply:
            subprocess.check_call(
                ['git', '-C', str(repo), 'config', '--local', 'core.hooksPath', target]
            )
            updated += 1
        else:
            would_update += 1

    print(
        f'Total repos: {len(repos)}, already configured: {already}, '
        f'{"updated" if args.apply else "would update"}: {updated if args.apply else would_update}'
    )
    print(f'Target hooksPath: {hooks_dir}')
    if not args.apply and would_update:
        print('Run with --apply to configure all independent package repos.')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
