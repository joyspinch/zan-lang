"""Preview or transfer local zan-lang package edits to clean split repositories."""
import argparse
from dataclasses import dataclass
from functools import lru_cache
import json
from pathlib import Path
import re
import subprocess
import sys
import zipfile


SDKS = ('Wechat', 'OceanEngine', 'Taobao', 'Jushuitan', 'Jd')
SCRIPTS = {
    'generate_wechat_mp.py': 'Wechat', 'generate_wechat_product_apis.py': 'Wechat',
    'generate_wechat_tenpay_apis.py': 'Wechat', 'wechat_typed_codegen.py': 'Wechat',
    'generate_oceanengine_sdk.py': 'OceanEngine', 'generate_jd_sdk.py': 'Jd',
}
MIXED = ('opt_wave34_core', 'opt_wave35_core', 'platform_sdk_hardening')
SCOPE = ('packages', 'tests', 'scripts')


def git(root, *args):
    result = subprocess.run(['git', '--no-optional-locks', '--literal-pathspecs', *args],
                            cwd=root, capture_output=True)
    if result.returncode:
        raise ValueError(result.stderr.decode('utf-8', 'replace').strip() or 'git ' + args[0])
    return result.stdout


def text(root, *args):
    return git(root, *args).decode().strip()


def revision(root, name):
    return text(root, 'rev-parse', '--verify', '--end-of-options', name + '^{commit}')


def mapping(path):
    if path.startswith('packages/') and path.count('/') >= 2:
        _, package, relative = path.split('/', 2)
        if re.fullmatch(r'Zan(?:\.[A-Za-z0-9]+)+', package):
            return package, relative
    folder, _, name = path.rpartition('/')
    if folder == 'scripts' and name in SCRIPTS:
        return 'Zan.Sdk.' + SCRIPTS[name], path
    if path in ('tests/sdk/wechat_policy.zan', 'tests/sdk/wechat_policy.out'):
        return 'Zan.Sdk.Wechat', 'tests/' + name
    if folder == 'tests/conformance':
        for sdk in SDKS:
            if name.startswith('sdk_' + sdk.lower()):
                return 'Zan.Sdk.' + sdk, 'tests/' + name
        if name.rpartition('.')[0] in MIXED:
            return 'MANUAL', path
    return None


def test_owners(store, paths):
    """Match retained relative paths in local package checkouts, without a central test list."""
    candidates = {p for p in paths if p.startswith('tests/') and not mapping(p)}
    owners = {}
    if not candidates:
        return owners
    for manifest in store.glob('zan-*/zan.pkg'):
        repo = manifest.parent
        if repo.resolve() != repo or not (repo / 'tests').is_dir():
            continue
        header = manifest.read_text(encoding='utf-8-sig').split('[', 1)[0]
        match = re.search(r'^name\s*=\s*"(Zan(?:\.[a-zA-Z0-9]+)+)"', header, re.M)
        if not match or match[1].lower().replace('.', '-') != repo.name:
            continue
        for test in (repo / 'tests').rglob('*'):
            rel = test.relative_to(repo).as_posix()
            if rel in candidates and test.is_file():
                owners[rel] = ('MANUAL' if rel in owners else match[1], rel)
    return owners


def names(root, *args):
    return set(git(root, *args, '-z', '--', *SCOPE).decode().rstrip('\0').split('\0')) - {''}


def entries(root, ref, paths):
    # Limit command line length on Windows. Git records are NUL-delimited.
    found = {}
    for start in range(0, len(paths), 32):
        cmd = ('ls-tree', '-z', ref) if ref else ('ls-files', '--stage', '-z')
        for record in git(root, *cmd, '--', *paths[start:start + 32]).decode().split('\0'):
            if record:
                info, path = record.split('\t', 1)
                mode, kind, oid = info.split()
                found[path] = (mode, oid if ref else kind)
    return found


@lru_cache(maxsize=256)
def blob(root, entry):
    return git(root, 'cat-file', 'blob', entry[1]) if entry else None


def safe_path(root, relative):
    path = root / relative
    if any(p.lower().rstrip(' .') in ('', '.git') or ':' in p or '\\' in p
           for p in relative.split('/')) or path.resolve() != path or path.is_symlink():
        raise ValueError(f'路径或链接需人工处理 {path}')
    return path


@dataclass
class Change:
    source: str
    target: str
    old: bytes | None
    new: bytes | None
    staged: bytes | None
    untracked: bool


def collect(root, args):
    tip = revision(root, args.ref or 'HEAD')
    base = revision(root, args.base) if args.base else text(root, 'merge-base', tip, 'origin/main')
    if text(root, 'merge-base', tip, base) != base:
        raise ValueError('--base 必须是源提交的祖先')
    print('BASE', base, 'SOURCE', tip, '' if args.ref else '+ index/worktree')
    diff = ('diff', '--no-renames', '--name-only')
    paths = names(root, *diff, base, *([tip] if args.ref else []))
    untracked = set()
    if not args.ref:
        if git(root, 'ls-files', '-u', '--', *SCOPE):
            raise ValueError('源仓存在未解决的合并冲突，请先单独保存各版本并人工核对')
        untracked = names(root, 'ls-files', '--others', '--exclude-standard')
        paths |= untracked | names(root, *diff, '--cached', tip) | names(root, *diff, base, tip)
    # A cutover commit can remove every package at once. Never interpret it
    # as personal file deletions, even if ignored installations exist on disk.
    removed = set()
    manifests = [p for p in paths if re.fullmatch(r'packages/Zan(?:\.[A-Za-z0-9]+)+/zan\.pkg', p)]
    present = entries(root, tip, manifests)
    for manifest in manifests:
        if manifest not in present:
            removed.add(manifest.split('/')[1])
    if removed:
        deleted = names(root, 'diff', '--no-renames', '--name-only', '--diff-filter=D', base, tip)
        paths -= {p for p in deleted - untracked if mapping(p) and mapping(p)[0] in removed}
        if not args.ref:
            paths |= names(root, *diff, '--cached', tip)
        print('SKIP upstream package removals', ', '.join(sorted(removed)))
    mapped = {p: pair for p in sorted(paths) if (pair := mapping(p))}
    owners = test_owners(root.parent / 'zan-packages-split', paths)
    if owners:
        # A deletion already committed upstream is the migration itself. Keep
        # personal deletions on old branches visible for explicit review.
        deleted = names(root, 'diff', '--no-renames', '--name-only', '--diff-filter=D', base, tip)
        if deleted:
            upstream = names(root, 'diff', '--no-renames', '--name-only', '--diff-filter=D', base, 'origin/main')
            for path in (deleted & upstream) - untracked:
                owners.pop(path, None)
                mapped.pop(path, None)
        mapped.update(owners)
    for path in sorted(paths - mapped.keys()):
        if path.startswith('tests/') and path not in owners:
            print('UNMAPPED test (core or missing split checkout)', path)
    selected = [p for p, (pkg, _) in mapped.items() if not args.package or pkg == args.package]
    before = entries(root, base, selected)
    after = entries(root, tip if args.ref else None, selected)
    groups = {}
    for path in selected:
        package, dest = mapped[path]
        if any(e and e[0] != '100644' for e in (before.get(path), after.get(path))):
            raise ValueError(f'文件模式或链接需人工处理 {path}')
        old = blob(root, before.get(path))
        staged = blob(root, after.get(path))
        new = staged
        if not args.ref:
            file = safe_path(root, path)
            new = file.read_bytes() if file.exists() else None
        change = Change(path, dest, old, new, staged, path in untracked)
        groups.setdefault(package, []).append(change)
    return groups, base, tip


def backup(filename, groups, base, tip):
    manifest = {'base': base, 'tip': tip, 'files': []}
    with zipfile.ZipFile(filename, 'x', zipfile.ZIP_DEFLATED) as archive:
        for package, changes in groups.items():
            for c in changes:
                saved = []
                for label, data in [('base', c.old), ('index', c.staged), ('source', c.new)]:
                    if data is not None:
                        archive.writestr(label + '/' + c.source, data)
                        saved.append(label)
                manifest['files'].append(dict(package=package, path=c.source, target=c.target,
                                              untracked=c.untracked, versions=saved))
        archive.writestr('manifest.json', json.dumps(manifest, ensure_ascii=False, indent=2))
    print('BACKUP', filename)


def check_repo(repo, name):
    if repo.resolve() != repo or Path(text(repo, 'rev-parse', '--show-toplevel')).resolve() != repo:
        raise ValueError(f'目标不是独立仓 {repo}')
    url = text(repo, 'remote', 'get-url', 'origin').removesuffix('.git')
    if url not in ('https://github.com/joyspinch/' + name, 'git@github.com:joyspinch/' + name):
        raise ValueError(f'目标 origin 与 joyspinch/{name} 不符')
    if text(repo, 'branch', '--show-current') != 'main' or git(repo, 'status', '--porcelain', '-uall'):
        raise ValueError(f'目标需为干净的 main {repo}')
    return revision(repo, 'HEAD')


def normalized(data):
    if data is None or b'\0' in data:
        return data
    return data.replace(b'\r\n', b'\n')


def plan(repo, changes, head, args):
    targets = [c.target for c in changes]
    if len(set(p.casefold() for p in targets)) != len(targets):
        raise ValueError('多个源文件映射到同一目标，请手动合并')
    current = entries(repo, head, targets)
    writes = []
    blocked = False
    for c in changes:
        path = safe_path(repo, c.target)
        entry = current.get(c.target)
        if (entry and entry[0] != '100644') or (not entry and path.exists()):
            raise ValueError(f'目标文件类型或未跟踪文件需人工处理 {path}')
        if not entry and c.new is not None:
            ignored = subprocess.run(['git', 'check-ignore', '-q', '--', c.target], cwd=repo)
            if ignored.returncode != 1:
                raise ValueError(f'目标的忽略规则需人工核对 {path}')
        remote = blob(repo, entry)
        old, new, dest = map(normalized, (c.old, c.new, remote))
        if entry and (not path.is_file() or normalized(path.read_bytes()) != dest):
            raise ValueError(f'目标工作区与提交不一致 {path}')
        if not args.ref and normalized(c.staged) not in (old, new):
            print('REVIEW index differs, use --backup', c.source)
            if not args.backup:
                blocked = True
        if c.untracked and not args.include_untracked:
            print('UNTRACKED', c.source)
            blocked = True
        elif old == new or new == dest:
            print('SAME', c.source)
        elif old != dest:
            print('CONFLICT', c.source, '->', c.target)
            blocked = True
        elif new is None and (not args.allow_delete or c.target == 'zan.pkg'):
            print('DELETE requires review', c.source)
            blocked = True
        else:
            data = c.new
            if (data is not None and b'\0' not in data and c.target.startswith('tests/')
                    and c.target.endswith('.out') and remote):
                # Independent SDKs track .out verbatim. The monorepo index often stores LF.
                if b'\r\n' in remote and b'\0' not in remote:
                    data = normalized(data).replace(b'\n', b'\r\n')
                elif b'\n' in remote and b'\0' not in remote:
                    data = normalized(data)
            print('DELETE' if data is None else 'WRITE', c.source, '->', c.target)
            writes.append((path, data, remote))
    return writes, blocked


def migrate(store, package, changes, args):
    if package == 'MANUAL':
        for c in changes:
            print('MANUAL mixed test', c.source)
        return False
    name = package.lower().replace('.', '-')
    repo = store / name
    print(package, '->', repo)
    if not repo.is_dir():
        print('MISSING git clone --branch main https://github.com/joyspinch/' + name + '.git', f'"{repo}"')
        for c in changes:
            print('UNTRACKED' if c.untracked else 'REVIEW', c.source)
        return False
    head = check_repo(repo, name)
    writes, blocked = plan(repo, changes, head, args)
    if args.apply and writes and not blocked:
        actual = text(repo, 'ls-remote', '--exit-code', 'origin', 'refs/heads/main').split()[0]
        if head != actual or check_repo(repo, name) != head:
            raise ValueError('目标 main 已变化或未与远端同步，请先核对并快进更新')
        for path, data, remote in writes:
            safe_path(repo, path.relative_to(repo).as_posix())
            if remote is not None and normalized(path.read_bytes()) != normalized(remote):
                raise ValueError(f'目标文件已变化 {path}')
            if data is None:
                path.unlink()
            else:
                path.parent.mkdir(parents=True, exist_ok=True)
                with path.open('xb' if remote is None else 'wb') as output:
                    output.write(data)
        print('APPLIED', len(writes), 'files, not staged or committed')
    return not blocked


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--base', help='ancestor revision (default: merge-base with origin/main)')
    parser.add_argument('--ref', help='committed snapshot only, excluding index and working tree')
    parser.add_argument('--package', help='one package, e.g. Zan.Docx')
    parser.add_argument('--backup', type=Path, help='new local zip of base, index and source files')
    parser.add_argument('--apply', action='store_true', help='write selected clean split checkout only')
    parser.add_argument('--include-untracked', action='store_true')
    parser.add_argument('--allow-delete', action='store_true')
    args = parser.parse_args()
    if args.apply and not args.package:
        parser.error('--apply requires --package')
    root = Path(text(Path.cwd(), 'rev-parse', '--show-toplevel')).resolve()
    groups, base, tip = collect(root, args)
    if not groups:
        print('No matching package changes.')
        return 0
    if args.backup:
        backup(args.backup, groups, base, tip)
    ok = True
    for package, changes in groups.items():
        try:
            if not migrate(root.parent / 'zan-packages-split', package, changes, args):
                ok = False
        except (ValueError, OSError) as exc:
            print(package, exc, file=sys.stderr)
            ok = False
    return 0 if ok else 1


if __name__ == '__main__':
    try:
        sys.exit(main())
    except (ValueError, OSError) as error:
        sys.exit(str(error))
