"""Offline end-to-end GitHub sources. Route GitHub URLs to small local Git fixtures."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile


def main():
    pm = Path(sys.argv[1]).resolve()
    scratch = Path(__file__).resolve().parents[1] / '_scratch'
    scratch.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='pm github ', dir=scratch) as temp:
        root = Path(temp)
        upstream = root / 'origins'
        project = root / 'project'
        project.mkdir()
        config = root / 'gitconfig'
        config.write_text(f'[url "{upstream.as_uri()}/"]\n    insteadOf = https://github.com/\n', encoding='utf8')
        env = dict(os.environ, GIT_CONFIG_GLOBAL=str(config), GIT_CONFIG_NOSYSTEM='1',
                   GIT_ALLOW_PROTOCOL='file', GIT_TERMINAL_PROMPT='0', GIT_CONFIG_COUNT='0')

        def run(cwd, *args, fail=''):
            p = subprocess.run(args, cwd=cwd, env=env, capture_output=True, text=True,
                               encoding='utf8', errors='replace', timeout=30)
            output = p.stdout + p.stderr
            if fail:
                assert p.returncode != 0 and fail in output, (args, output)
            else:
                assert p.returncode == 0, (args, output)
            return output.strip()

        def package(repo, name, deps='', content='first', version='1.2.0'):
            folder = upstream / (repo + '.git')
            if not folder.exists():
                folder.mkdir(parents=True)
                run(folder, 'git', 'init', '-q', '-b', 'main')
            (folder / 'zan.pkg').write_text(f'name = "{name}"\nversion = "{version}"\n[dependencies]\n{deps}\n', encoding='utf8')
            (folder / 'payload.txt').write_text(content, encoding='utf8')
            run(folder, 'git', 'add', '--', 'zan.pkg', 'payload.txt')
            run(folder, 'git', '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid',
                'commit', '-qm', content)
            return run(folder, 'git', 'rev-parse', 'HEAD')

        def cli(*args, store='cache', fail=''):
            result = run(project, str(pm), *args, '--store', str(root / store), fail=fail)
            assert not list((root / store / 'staging').glob('.github-*')), 'Git staging not cleaned'
            return result

        first = package('alice/unrelated-name', 'Acme.Chart',
                        'Other.Util = { source = "github:bob/utility#v1.2.0" }\nCommon.Log = "^1.0.0"')
        package('bob/utility', 'Other.Util')
        run(upstream / 'bob/utility.git', 'git', 'tag', 'v1.2.0')
        package('team/common-log', 'Common.Log')
        package('mallory/impostor', 'Other.Util')
        cli('init', 'TestProject')
        for invalid in ('github:owner', 'github:owner/../repo', 'github:owner/r#--help',
                        'github:owner/r#x:y', 'github:owner/r#', 'github:owner/repo?x'):
            cli('add', 'Bad', '--source', invalid, fail='expected github:')
        cli('add', 'Bad', '--source', 'github:owner/repo', '--path', '.', fail='expected github:')
        cli('add', 'Acme.Chart', '^1.0.0', '--source', 'github:alice/unrelated-name#main')
        cli('outdated', fail='missing or invalid zan.lock')
        cli('install', '--registry', 'github:team')
        lock = project / 'zan.lock'
        original = lock.read_bytes()
        data = json.loads(original)
        packages = {item['name']: item for item in data['packages']}
        assert set(packages) == {'Acme.Chart', 'Other.Util', 'Common.Log'}
        assert packages['Acme.Chart']['gitCommit'] == first
        assert packages['Other.Util']['source'] == 'github:bob/utility#v1.2.0'
        assert packages['Common.Log']['source'] == 'github:team/common-log'
        assert all('resolvedPath' not in item for item in packages.values())
        cli('verify')
        assert 'up to date' in cli('outdated')
        cli('update', '--frozen', fail='cannot use --frozen')
        cli('update', 'Acme.Chart', fail='package arguments')
        cli('install', '--frozen', '--registry', 'github:another', fail='out of sync')
        # A second machine with no cache must fetch the locked commit, even after main moves.
        latest = package('alice/unrelated-name', 'Acme.Chart',
                         'Other.Util = { source = "github:bob/utility#v1.2.0" }\nCommon.Log = "^1.0.0"', 'second')
        transitive = package('team/common-log', 'Common.Log', content='new log', version='1.3.0')
        package('bob/utility', 'Other.Util', content='not tagged', version='2.0.0')
        payload = project / '.zan-packages/Acme.Chart/payload.txt'
        log = project / '.zan-packages/Common.Log/payload.txt'
        preview = cli('outdated')
        assert 'Acme.Chart' in preview and first[:12] in preview and latest[:12] in preview, preview
        assert 'Common.Log' in preview and '1.3.0' in preview and transitive[:12] in preview, preview
        assert 'Other.Util' not in preview and '2 package change' in preview, preview
        assert payload.read_text() == log.read_text() == 'first' and lock.read_bytes() == original
        payload.write_text('local change')
        cli('update', '--all', fail='local changes')
        assert payload.read_text() == 'local change' and log.read_text() == 'first' and lock.read_bytes() == original
        payload.write_text('first')
        cli('clean')
        cli('install', '--frozen', store='second machine')
        assert payload.read_text() == 'first' and lock.read_bytes() == original
        cli('clean')
        cli('install', store='third machine')
        assert payload.read_text() == 'first' and lock.read_bytes() == original
        # Tampering with the cache or changing the repository must not pass frozen restore.
        digest = packages['Acme.Chart']['integrity'].split(':')[1]
        cached = root / 'third machine/objects/sha256' / digest[:2] / digest / 'payload.txt'
        cached.write_text('changed')
        cli('restore', '--frozen', store='third machine', fail='integrity mismatch')
        cli('update', '--all')
        assert payload.read_text() == 'second' and log.read_text() == 'new log'
        assert transitive in lock.read_text() and latest in lock.read_text()
        assert 'up to date' in cli('outdated')
        cli('verify')
        cli('add', 'Acme.Chart', '--source', 'github:mallory/impostor')
        cli('install', '--frozen', fail='out of sync')
        cli('install', fail="expected 'Acme.Chart'")
        cli('add', 'Acme.Chart', '--source', 'github:alice/unrelated-name#' + first)
        cli('add', 'Other.Util', '--source', 'github:mallory/impostor')
        cli('install', fail='source conflict')
        cli('remove', 'Other.Util')
        cli('add', 'Acme.Chart', '^2.0.0', '--source', 'github:alice/unrelated-name#main')
        cli('install', fail='no version')
        cli('add', 'Acme.Chart', '--source', 'github:alice/unrelated-name#main')
        cli('update')
        assert payload.read_text() == 'second' and latest in lock.read_text()
        cli('verify')
        package('alice/unrelated-name', 'Acme.Chart', content='standalone')
        preview = cli('outdated')
        assert 'Other.Util' in preview and 'Common.Log' in preview and preview.count('(removed from lock)') == 2
        # JSON manifests and a fully explicit source need no default registry.
        project = root / 'json'
        project.mkdir()
        cli('init', 'JsonProject', '--json')
        cli('add', 'Other.Util', '--source', 'github:bob/utility')
        cli('install')
        assert 'github:bob/utility' in (project / 'zan.lock').read_text()
        print('GitHub package source checks passed')


if __name__ == '__main__':
    main()
