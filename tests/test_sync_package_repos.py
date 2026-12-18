"""Exercise batch sync against a local Git fixture, without network access."""
import os
from pathlib import Path
import subprocess
import sys
import tempfile


def main():
    root = Path(__file__).resolve().parents[1]
    scratch = root / '_scratch'
    scratch.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=scratch, prefix='sync-packages-') as tmp:
        folder = Path(tmp)
        upstream = folder / 'upstream'
        checkout = folder / 'repos' / 'sample'
        upstream.mkdir()
        checkout.mkdir(parents=True)
        config = folder / 'gitconfig'
        config.write_text('[user]\n  name = Test\n  email = test@example.invalid\n', encoding='utf8')
        env = dict(os.environ, GIT_CONFIG_GLOBAL=str(config), GIT_CONFIG_NOSYSTEM='1',
                   GIT_CONFIG_COUNT='0', GIT_ALLOW_PROTOCOL='file')

        def run(repo, *args):
            return subprocess.check_output(['git', *args], cwd=repo, env=env, text=True).strip()

        def commit(repo, message):
            (repo / 'zan.pkg').write_text(message, encoding='utf8')
            run(repo, 'add', '--', 'zan.pkg')
            run(repo, 'commit', '-qm', message)
            return run(repo, 'rev-parse', 'HEAD')

        def sync(*args, blocked=False):
            cmd = [sys.executable, '-B', root / 'scripts/sync_package_repos.py', '--root', checkout.parent, *args]
            result = subprocess.run(cmd, text=True, capture_output=True, env=env)
            assert result.returncode == int(blocked), (result.stdout, result.stderr)
            return result.stdout

        for repo in (upstream, checkout):
            run(repo, 'init', '-q', '-b', 'main')
        first = commit(upstream, 'first')
        run(checkout, 'remote', 'add', 'origin', upstream.as_uri())
        run(checkout, 'fetch', '-q', 'origin', 'main')
        run(checkout, 'merge', '--ff-only', 'FETCH_HEAD')
        # Use Git's URL rewriting only for the fixture. Keep the configured public URL
        # visible to the origin validation in the tool.
        url = 'https://github.com/example/sample.git'
        run(checkout, 'remote', 'set-url', 'origin', url)
        with config.open('a', encoding='utf8') as out:
            out.write(f'[url "{upstream.as_uri()}"]\n  insteadOf = {url}\n')
        assert 'current' in sync()
        second = commit(upstream, 'second')
        assert 'different' in sync() and run(checkout, 'rev-parse', 'HEAD') == first
        local = checkout / 'local.txt'
        local.write_text('mine', encoding='utf8')
        assert 'local changes' in sync('--apply', blocked=True)
        assert local.read_text() == 'mine' and run(checkout, 'rev-parse', 'HEAD') == first
        local.unlink()
        assert 'updated' in sync('--apply') and run(checkout, 'rev-parse', 'HEAD') == second
        mine = commit(checkout, 'mine')
        commit(upstream, 'theirs')
        assert 'diverged' in sync('--apply', blocked=True)
        assert run(checkout, 'rev-parse', 'HEAD') == mine
        print('Package repository sync checks passed')


if __name__ == '__main__':
    main()
