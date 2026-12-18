"""Bootstrap the locked SDK package tree before the first zan-pm build."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import sys
import tempfile
import zipfile


ROOT = Path(__file__).resolve().parents[1]
PROJECT = ROOT / 'tools/sdk_packages'
SOURCE = re.compile(r'github:([A-Za-z0-9][A-Za-z0-9-]*/[A-Za-z0-9_][A-Za-z0-9_.-]*)#main')


def load_lock(project):
    lock = json.loads((project / 'zan.lock').read_text(encoding='utf-8-sig'))
    if lock.get('lockfileVersion') != 1 or lock.get('name') != 'Zan.Toolchain.Packages':
        raise ValueError('unexpected SDK lockfile')
    # This bootstrap project declares every dependency explicitly. Keep its
    # input language small so Python 3.10 can verify it without a TOML parser.
    declared = {}
    for line in (project / 'zan.pkg').read_text(encoding='utf-8-sig').splitlines():
        if not line.strip() or line.startswith(('#', 'name = ', 'version = ', '[dependencies]')):
            continue
        match = re.fullmatch(r'(Zan(?:\.[a-zA-Z0-9]+)+) = \{ version = "\^(\d+\.\d+\.\d+)", source = "([^"]+)" \}', line)
        if not match or match[1] in declared:
            raise ValueError('invalid SDK dependency: ' + line)
        declared[match[1]] = (match[2], match[3])
    packages = {p['name']: p for p in lock['packages']}
    if not declared or len(packages) != len(lock['packages']) or declared.keys() != packages.keys():
        raise ValueError('SDK manifest and lockfile package sets differ')
    for name, item in packages.items():
        version, source = declared[name]
        if (source != item['source'] or not SOURCE.fullmatch(source) or '..' in source
                or not re.fullmatch('[0-9a-f]{40}', item['gitCommit'])
                or not re.fullmatch('sha256:[0-9a-f]{64}', item['integrity'])):
            raise ValueError('invalid locked source or digest: ' + name)
        lower = tuple(map(int, version.split('.')))
        actual = tuple(map(int, item['version'].split('.')))
        prefix = 1 if lower[0] else (2 if lower[1] else 3)
        if len(actual) != 3 or actual < lower or actual[:prefix] != lower[:prefix]:
            raise ValueError('incompatible locked version: ' + name)
        for dep in item['dependencies']:
            child, _, required = dep.partition('@')
            if child not in packages or packages[child]['version'] != required:
                raise ValueError('missing or inconsistent locked dependency: ' + dep)
    return packages


def regular(path):
    info = path.lstat()
    if stat.S_ISLNK(info.st_mode) or getattr(info, 'st_file_attributes', 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT:
        raise ValueError('linked package path: ' + str(path))
    return info.st_mode


def tree_files(folder):
    if not stat.S_ISDIR(regular(folder)):
        raise ValueError('expected directory: ' + str(folder))
    for entry in folder.iterdir():
        mode = regular(entry)
        if stat.S_ISDIR(mode):
            yield from tree_files(entry)
        elif stat.S_ISREG(mode):
            yield entry
        else:
            raise ValueError('unsupported package file: ' + str(entry))


def digest(folder, *, cache=False, legacy=False):
    """Match ContentStore.FeedFileEntry including its slash-separated sort key."""
    h = hashlib.sha256(b'zan-pkg-tree-v1\n')
    for rel in sorted(f.relative_to(folder).as_posix() for f in tree_files(folder)):
        if cache and rel in ('.zan-complete', '.zan-integrity'):
            continue
        data = (folder / rel).read_bytes()
        if legacy and b'\0' not in data:
            data = data.replace(b'\r\n', b'\n')
        h.update(b'F ' + rel.encode() + b'\0' + str(len(data)).encode() + b'\0')
        h.update(data)
        h.update(b'\n')
    return 'sha256:' + h.hexdigest()


def fetch(item, stage, repo):
    url = 'https://github.com/' + SOURCE.fullmatch(item['source'])[1] + '.git'
    commit = item['gitCommit']

    def git(*args):
        return subprocess.check_output(
            ['git', '-c', 'credential.interactive=false', '-c', 'core.autocrlf=false', '-C', str(repo), *args],
            env=dict(os.environ, GIT_TERMINAL_PROMPT='0'), timeout=180)

    repo.mkdir()
    git('init', '--quiet', '--bare')
    git('fetch', '--quiet', '--no-tags', '--depth=1', '--', url, commit)
    if git('rev-parse', '--verify', 'FETCH_HEAD^{commit}').decode().strip() != commit:
        raise ValueError('unexpected commit for ' + url)
    git('archive', '--format=zip', '-0', '--output=package.zip', commit)
    with zipfile.ZipFile(repo / 'package.zip') as archive:
        for member in archive.infolist():
            parts = member.filename.rstrip('/').split('/')
            if (stat.S_ISLNK(member.external_attr >> 16) or any(
                    p.lower() in ('', '.', '..', '.git') or ':' in p or '\\' in p
                    or p.endswith((' ', '.')) or re.fullmatch(r'(?i)(con|prn|aux|nul|com\d|lpt\d)(\..*)?', p)
                    for p in parts)):
                raise ValueError('unsafe archive member: ' + member.filename)
            if not member.is_dir():
                path = stage.joinpath(*parts)
                path.parent.mkdir(parents=True, exist_ok=True)
                with path.open('xb') as output:
                    output.write(archive.read(member))


def populate(item, project, stage, repo, store):
    key = item['integrity'][7:]
    for folder in (project / '.zan-packages' / item['name'], store / 'objects/sha256' / key[:2] / key):
        if folder.is_dir() and digest(folder, cache=True) == item['integrity']:
            for file in tree_files(folder):
                relative = file.relative_to(folder)
                if relative.as_posix() in ('.zan-complete', '.zan-integrity'):
                    continue
                target = stage / relative
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(file.read_bytes())
            return
    fetch(item, stage, repo)


def restore_one(item, root, store, previous, check, local):
    name, expected = item['name'], item['integrity']
    dest = root / 'packages' / name
    if dest.is_symlink():
        raise ValueError('linked package directory: ' + name)
    current = digest(dest) if dest.exists() else None
    if current == expected:
        return 'verified', current
    # The pre-cutover Windows checkout can contain CRLF text. Only accept
    # that form in a strict check if the exact bytes were previously verified.
    if current and (not check or previous.get(name) == current) and digest(dest, legacy=True) == expected:
        return 'verified', current
    if check:
        raise ValueError('missing or modified SDK package: ' + name)
    if current and name in local and (dest / 'zan.pkg').is_file():
        print('Preserving local development files:', name, file=sys.stderr)
        return 'local', None
    if current and current != previous.get(name):
        raise ValueError(f'{name} has local changes. Save them outside packages/ before restoring.')
    scratch = root / '_scratch'
    scratch.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='restore-pkg-', dir=scratch) as temp:
        stage = Path(temp) / 'package'
        stage.mkdir()
        populate(item, root / 'tools/sdk_packages', stage, Path(temp) / 'git', store)
        if digest(stage) != expected or not (stage / 'zan.pkg').is_file():
            raise ValueError('package integrity mismatch: ' + name)
        if current:
            if digest(dest) != current:
                raise ValueError('package changed during restore: ' + name)
            # Preserve the previous tree outside the temporary directory until
            # the verified replacement has been installed successfully.
            old = scratch / (Path(temp).name + '-previous')
            dest.rename(old)
            try:
                stage.rename(dest)
            except OSError:
                if not dest.exists():
                    old.rename(dest)
                raise
            if digest(old) != current:
                raise ValueError('concurrent edits preserved at ' + str(old))
            old.rename(Path(temp) / 'previous')
        else:
            stage.rename(dest)
    return 'restored', expected


def default_store():
    if os.environ.get('ZAN_PM_STORE'):
        return Path(os.environ['ZAN_PM_STORE'])
    if os.name == 'nt':
        return Path(os.environ['LOCALAPPDATA']) / 'Zan/store'
    if sys.platform == 'darwin':
        return Path.home() / 'Library/Caches/Zan/store'
    return Path(os.environ.get('XDG_CACHE_HOME') or Path.home() / '.cache') / 'zan/store'


def restore(root, store, check=False, dev=False, only=None):
    project = root / 'tools/sdk_packages'
    packages = load_lock(project)
    folder = root / 'packages'
    if not check:
        folder.mkdir(exist_ok=True)
    regular(folder)
    if only:
        packages = {n: packages[n] for n in only}
    else:
        extra = {f.name for f in folder.iterdir()} - packages.keys()
        if extra:
            raise ValueError('unexpected package entries, review before continuing: ' + ', '.join(sorted(extra)))
    state = project / '.installed.json'
    previous = json.loads(state.read_text(encoding='utf8')) if state.is_file() else {}
    override = project / 'local.txt'
    local = set(override.read_text(encoding='utf-8-sig').splitlines()) if dev and override.is_file() else set()
    if local and (check or os.environ.get('CI')):
        raise ValueError('local package overrides cannot be used in CI or verification')

    def install(item):
        return restore_one(item, root, store, previous, check, local)

    with ThreadPoolExecutor(max_workers=6) as pool:
        results = list(pool.map(install, packages.values()))
    if not check:
        for name, (_, recorded) in zip(packages, results):
            if recorded:
                previous[name] = recorded
        with tempfile.NamedTemporaryFile(dir=project, delete=False, mode='w', encoding='utf8') as out:
            json.dump(previous, out, sort_keys=True)
        os.replace(out.name, state)
    states = [result[0] for result in results]
    print(f"SDK packages: {states.count('restored')} restored, {states.count('verified')} verified, "
          f"{states.count('local')} local")


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true', help='strict, offline verification only')
    parser.add_argument('--dev', action='store_true', help='honor tools/sdk_packages/local.txt outside CI')
    parser.add_argument('--package', action='append', help='restore just this package, e.g. for driver CI')
    args = parser.parse_args()
    try:
        restore(ROOT, default_store(), args.check, args.dev, args.package)
    except (ValueError, KeyError, OSError, subprocess.SubprocessError, zipfile.BadZipFile) as error:
        sys.exit(f'SDK restore failed: {error}')
