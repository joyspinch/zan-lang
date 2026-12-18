"""Exercise the migration CLI with tiny local repositories and no network access."""
import contextlib
import io
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
import zipfile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
import migrate_package_changes as migration


def git(repo, *args):
    return subprocess.run(['git', *args], cwd=repo, capture_output=True, check=True).stdout.decode().strip()


def write(repo, path, data):
    file = repo / path
    file.parent.mkdir(exist_ok=True, parents=True)
    file.write_bytes(data)


def commit(repo, *files):
    git(repo, 'add', '--', *files)
    git(repo, 'commit', '-qm', 'fixture')
    return git(repo, 'rev-parse', 'HEAD')


class MigrationTests(unittest.TestCase):
    package = 'Zan.Sdk.Wechat'
    file = 'packages/Zan.Sdk.Wechat/src/a.zan'
    golden = 'tests/conformance/sdk_wechat.out'
    manifest = 'packages/Zan.Sdk.Wechat/zan.pkg'

    def setUp(self):
        scratch = ROOT / '_scratch'
        scratch.mkdir(exist_ok=True)
        temp = tempfile.TemporaryDirectory(dir=scratch, prefix='migration-')
        self.addCleanup(temp.cleanup)
        self.source = Path(temp.name) / 'zan-lang'
        self.repo = Path(temp.name) / 'zan-packages-split/zan-sdk-wechat'
        for repo in (self.source, self.repo):
            repo.mkdir(parents=True)
            git(repo, 'init', '-q', '-b', 'main')
            git(repo, 'config', 'core.autocrlf', 'false')
            git(repo, 'config', 'user.name', 'Test')
            git(repo, 'config', 'user.email', 'test@example.invalid')
            git(repo, 'config', 'commit.gpgsign', 'false')
        write(self.source, self.file, b'old\n')
        write(self.source, self.golden, b'1\n')
        write(self.source, self.manifest, b'Wechat')
        self.base = commit(self.source, self.file, self.golden, self.manifest)
        git(self.source, 'update-ref', 'refs/remotes/origin/main', self.base)
        write(self.repo, 'src/a.zan', b'old\n')
        write(self.repo, 'tests/sdk_wechat.out', b'1\r\n')
        self.remote = commit(self.repo, 'src/a.zan', 'tests/sdk_wechat.out')
        git(self.repo, 'remote', 'add', 'origin', 'https://github.com/joyspinch/zan-sdk-wechat.git')

    def invoke(self, *args, code=0):
        output = io.StringIO()
        real_git = migration.git

        def local_git(root, *cmd):
            if cmd[0] == 'ls-remote':
                return (self.remote + '\trefs/heads/main\n').encode()
            return real_git(root, *cmd)

        with patch.object(Path, 'cwd', return_value=self.source), patch.object(migration, 'git', local_git), \
                patch.object(sys, 'argv', ['migration', *args]), contextlib.redirect_stdout(output), \
                contextlib.redirect_stderr(output):
            result = migration.main()
        self.assertEqual(code, result, output.getvalue())
        return output.getvalue()

    def apply(self, *args, **kwargs):
        return self.invoke('--package', self.package, '--apply', *args, **kwargs)

    def test_discover_package_test_and_ignore_upstream_cutover(self):
        path = 'tests/conformance/example.out'
        write(self.repo, 'zan.pkg', b'name = "Zan.Sdk.Wechat"\n')
        write(self.repo, path, b'one\r\n')
        self.remote = commit(self.repo, 'zan.pkg', path)
        write(self.source, path, b'one\n')
        base = commit(self.source, path)
        write(self.source, path, b'two\n')
        self.assertIn('WRITE', self.apply('--base', base))
        self.assertEqual((self.repo / path).read_bytes(), b'two\r\n')
        (self.source / path).unlink()
        tip = commit(self.source, path)
        git(self.source, 'update-ref', 'refs/remotes/origin/main', tip)
        self.assertIn('No matching package changes', self.invoke('--base', base, '--ref', tip))

    def test_local_commit_and_worktree(self):
        write(self.source, self.file, b'committed\n')
        commit(self.source, self.file)
        write(self.source, self.golden, b'2\n')
        self.assertIn('WRITE', self.invoke())
        self.assertFalse(git(self.repo, 'status', '--porcelain'))
        self.apply()
        self.assertEqual(b'committed\n', (self.repo / 'src/a.zan').read_bytes())
        self.assertEqual(b'2\r\n', (self.repo / 'tests/sdk_wechat.out').read_bytes())
        self.assertEqual(b'2\n', (self.source / self.golden).read_bytes())
        self.assertFalse(git(self.repo, 'diff', '--cached', '--name-only'))

    def test_non_sdk_cutover_not_replayed(self):
        paths = ('packages/Zan.Xml/zan.pkg', 'packages/Zan.Xml/src/Xml.zan')
        for name in paths:
            write(self.source, name, b'old')
        base = commit(self.source, *paths)
        for name in paths:
            (self.source / name).unlink()
        tip = commit(self.source, *paths)
        report = self.invoke('--base', base, '--ref', tip, '--package', 'Zan.Xml')
        self.assertIn('SKIP upstream package removals Zan.Xml', report)
        self.assertNotIn('DELETE', report)

    def test_partial_index_backup_and_untracked(self):
        write(self.source, self.file, b'staged')
        git(self.source, 'add', '--', self.file)
        write(self.source, self.file, b'final')
        extra = 'packages/Zan.Sdk.Wechat/src/新增.bin'
        write(self.source, extra, b'abc\x00\r\n')
        self.assertIn('UNTRACKED', self.apply(code=1))
        self.assertIn('REVIEW index', self.apply('--include-untracked', code=1))
        self.assertFalse(git(self.repo, 'status', '--porcelain'))
        backup = self.source.parent / 'changes.zip'
        self.apply('--backup', str(backup), '--include-untracked')
        with zipfile.ZipFile(backup) as archive:
            self.assertEqual(b'staged', archive.read('index/' + self.file))
            self.assertEqual(b'final', archive.read('source/' + self.file))
            self.assertEqual(2, len(json.loads(archive.read('manifest.json'))['files']))
        self.assertEqual(b'abc\x00\r\n', (self.repo / 'src/新增.bin').read_bytes())
        self.assertEqual('staged', git(self.source, 'show', ':' + self.file))

    def test_conflict_blocks_entire_package(self):
        write(self.repo, 'src/a.zan', b'other computer')
        self.remote = commit(self.repo, 'src/a.zan')
        write(self.source, self.file, b'here')
        write(self.source, self.golden, b'changed')
        self.assertIn('CONFLICT', self.apply(code=1))
        self.assertFalse(git(self.repo, 'status', '--porcelain'))
        write(self.source, self.file, b'other computer')
        self.assertIn('SAME', self.invoke())

    def test_cleaned_sdk_not_replayed(self):
        for path in (self.file, self.golden, self.manifest):
            (self.source / path).unlink()
        commit(self.source, self.file, self.golden, self.manifest)
        write(self.source, self.file, b'unpublished')
        self.assertIn('SKIP', self.apply('--ref', 'HEAD', '--allow-delete'))
        self.assertFalse(git(self.repo, 'status', '--porcelain'))
        self.assertIn('UNTRACKED', self.invoke(code=1))

    def test_stale_or_dirty_target_and_deletion(self):
        (self.source / self.file).unlink()
        self.assertIn('DELETE requires', self.apply(code=1))
        tip = self.remote
        self.remote = '0' * 40
        self.assertIn('未与远端同步', self.apply('--allow-delete', code=1))
        self.remote = tip
        write(self.repo, 'src/a.zan', b'unsaved')
        self.assertIn('干净', self.apply('--allow-delete', code=1))
        self.assertEqual(b'unsaved', (self.repo / 'src/a.zan').read_bytes())
        write(self.repo, 'src/a.zan', b'old\n')
        self.apply('--allow-delete')
        self.assertFalse((self.repo / 'src/a.zan').exists())

    def test_mixed_manual_and_special_paths(self):
        write(self.source, 'tests/conformance/opt_wave34_core.zan', b'mixed')
        self.assertIn('MANUAL mixed', self.invoke(code=1))
        self.assertEqual((self.package, 'tests/wechat_policy.out'),
                         migration.mapping('tests/sdk/wechat_policy.out'))
        self.assertEqual('Zan.Sdk.Jd', migration.mapping('scripts/generate_jd_sdk.py')[0])
        self.assertEqual('Zan.Office.Pdf', migration.mapping('packages/Zan.Office.Pdf/src/a.zan')[0])
        self.assertIsNone(migration.mapping('tests/conformance/sdk_core.zan'))

    def test_committed_backfill_ignores_later_dirty_edits(self):
        write(self.source, self.file, b'published')
        tip = commit(self.source, self.file)
        git(self.source, 'update-ref', 'refs/remotes/origin/main', tip)
        write(self.source, self.file, b'not published')
        self.apply('--base', self.base, '--ref', 'origin/main')
        self.assertEqual(b'published', (self.repo / 'src/a.zan').read_bytes())
        self.assertEqual(b'not published', (self.source / self.file).read_bytes())

    def test_hidden_target_edits_and_wrong_origin(self):
        write(self.source, self.file, b'local')
        git(self.repo, 'update-index', '--assume-unchanged', 'src/a.zan')
        write(self.repo, 'src/a.zan', b'hidden')
        self.assertIn('不一致', self.apply(code=1))
        git(self.repo, 'remote', 'set-url', 'origin', 'https://github.com/joyspinch/zan-xml.git')
        self.assertIn('origin', self.apply(code=1))
        self.assertEqual(b'hidden', (self.repo / 'src/a.zan').read_bytes())


if __name__ == '__main__':
    unittest.main()
