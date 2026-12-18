"""Check independent package worktrees. Use --apply to fast-forward clean main branches."""
import argparse
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
import os
from pathlib import Path
import re
import subprocess


def git(repo, *args):
    result = subprocess.run(
        ['git', '--no-optional-locks', '-c', 'credential.interactive=false', *args],
        cwd=repo, env=dict(os.environ, GIT_TERMINAL_PROMPT='0'), capture_output=True,
        timeout=120, text=True, encoding='utf-8', errors='replace',
    )
    if result.returncode:
        raise ValueError(f'git {args[0]} failed ({result.returncode})')
    return result.stdout.strip()


def check(repo):
    if repo.resolve() != repo or not (repo / '.git').is_dir():
        raise ValueError('expected an independent checkout')
    if not (repo / 'zan.pkg').is_file() and not (repo / 'zan.json').is_file():
        raise ValueError('no package manifest')
    url = git(repo, 'config', '--get', 'remote.origin.url')
    if not re.fullmatch(r'(?:https://github\.com/|git@github\.com:)[\w-]+/[\w.-]+', url, re.ASCII):
        raise ValueError('expected GitHub origin')
    if git(repo, 'branch', '--show-current') != 'main':
        raise ValueError('not on main')
    if git(repo, 'status', '--porcelain', '--untracked-files=all', '--ignore-submodules=none'):
        raise ValueError('local changes')
    if any((repo / '.git' / marker).exists() for marker in
           ('MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'rebase-merge', 'rebase-apply', 'sequencer')):
        raise ValueError('Git operation in progress')
    return git(repo, 'rev-parse', 'HEAD'), url


def sync(repo, apply):
    try:
        local, url = check(repo)
        remote = git(repo, 'ls-remote', '--exit-code', 'origin', 'refs/heads/main').split()[0]
        if local == remote:
            return 'current', repo.name
        change = f'{repo.name} {local[:12]} -> {remote[:12]}'
        if not apply:
            return 'different', change
        git(repo, 'fetch', '--no-tags', '--no-recurse-submodules', 'origin', 'refs/heads/main')
        if git(repo, 'rev-parse', 'FETCH_HEAD') != remote:
            raise ValueError('remote changed during fetch')
        if git(repo, 'merge-base', local, remote) != local:
            raise ValueError('local commits or diverged history')
        if check(repo) != (local, url):
            raise ValueError('checkout changed during fetch')
        git(repo, 'merge', '--ff-only', '--no-autostash', '--no-overwrite-ignore', remote)
        if check(repo) != (remote, url):
            raise ValueError('check the working tree after merge')
        return 'updated', change
    except (OSError, ValueError, subprocess.TimeoutExpired) as error:
        return 'review', f'{repo.name} {error}'


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=Path, default=Path(__file__).resolve().parents[2] / 'zan-packages-split')
    parser.add_argument('--apply', action='store_true', help='fast-forward clean checkouts only')
    args = parser.parse_args()
    repos = sorted(p for p in args.root.resolve().iterdir() if p.is_dir() and (p / '.git').exists())
    if not repos:
        parser.error('no Git checkouts found')
    counts = Counter()
    with ThreadPoolExecutor(max_workers=6) as pool:
        for state, message in pool.map(lambda p: sync(p, args.apply), repos):
            counts[state] += 1
            if state != 'current':
                print(state, message, flush=True)
    print(len(repos), 'repositories:', dict(counts))
    return int(counts['review'] > 0)


if __name__ == '__main__':
    raise SystemExit(main())
