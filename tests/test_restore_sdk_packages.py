"""Exercise cold bootstrap and updates with local-only Git repositories."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch


ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
import restore_sdk_packages as sdk


class RestoreTests(unittest.TestCase):
    def setUp(self):
        (ROOT / '_scratch').mkdir(exist_ok=True)
        tmp = tempfile.TemporaryDirectory(dir=ROOT / '_scratch', prefix='sdk-bootstrap-')
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.project = self.root / 'tools/sdk_packages'
        self.project.mkdir(parents=True)
        self.repo = self.root / 'upstream'
        self.repo.mkdir()
        self.store = self.root / 'store'
        self.dest = self.root / 'packages/Zan.Sample'
        config = self.root / 'config'
        config.write_text(f'[url "{self.repo.as_uri()}"]\n  insteadOf = https://github.com/team/custom.git\n'
                          '[user]\n  name = Test\n  email = test@example.invalid\n[core]\n  autocrlf = false\n')
        env = patch.dict(os.environ, GIT_CONFIG_GLOBAL=str(config), GIT_CONFIG_NOSYSTEM='1',
                         GIT_ALLOW_PROTOCOL='file', GIT_CONFIG_COUNT='0', CI='')
        env.start()
        self.addCleanup(env.stop)
        self.git('init', '-q', '-b', 'main')
        self.source = 'github:team/custom#main'
        (self.project / 'zan.pkg').write_text(
            '[dependencies]\nZan.Sample = { version = "^1.0.0", source = "' + self.source + '" }\n')
        self.pin('first')

    def git(self, *cmd):
        return subprocess.check_output(['git', *cmd], cwd=self.repo, text=True).strip()

    def pin(self, text):
        package = self.repo / 'zan.pkg'
        data = f'name = "Zan.Sample"\nversion = "1.0.0"\n# {text}\n'.encode()
        package.write_bytes(data)
        self.git('add', '--', 'zan.pkg')
        self.git('commit', '-qm', text)
        import hashlib
        digest = hashlib.sha256(b'zan-pkg-tree-v1\nF zan.pkg\0' + str(len(data)).encode() + b'\0' + data + b'\n')
        self.item = dict(name='Zan.Sample', version='1.0.0', source=self.source, dependencies=[],
                         integrity='sha256:' + digest.hexdigest(), gitCommit=self.git('rev-parse', 'HEAD'))
        self.lock()

    def lock(self):
        (self.project / 'zan.lock').write_text(json.dumps(
            dict(lockfileVersion=1, name='Zan.Toolchain.Packages', packages=[self.item])))

    def test_cold_restore_update_and_offline_check(self):
        sdk.restore(self.root, self.store)
        self.assertIn('first', (self.dest / 'zan.pkg').read_text())
        self.pin('second')
        sdk.restore(self.root, self.store)
        self.assertIn('second', (self.dest / 'zan.pkg').read_text())
        with patch.object(sdk, 'fetch', side_effect=AssertionError('unexpected fetch')):
            sdk.restore(self.root, self.store, check=True)
        self.assertFalse(list((self.root / '_scratch').iterdir()))

    def test_preserve_edits_and_block_release(self):
        sdk.restore(self.root, self.store)
        (self.dest / 'zan.pkg').write_text('edited')
        self.pin('second')
        with self.assertRaisesRegex(ValueError, 'local changes'):
            sdk.restore(self.root, self.store)
        (self.project / 'local.txt').write_text('Zan.Sample\n')
        sdk.restore(self.root, self.store, dev=True)
        with self.assertRaisesRegex(ValueError, 'modified'):
            sdk.restore(self.root, self.store, check=True)
        with patch.dict(os.environ, CI='true'), self.assertRaisesRegex(ValueError, 'CI'):
            sdk.restore(self.root, self.store, dev=True)
        self.assertEqual('edited', (self.dest / 'zan.pkg').read_text())

    def test_reject_tampered_tree_and_source(self):
        self.item['integrity'] = 'sha256:' + '0' * 64
        self.lock()
        with self.assertRaisesRegex(ValueError, 'integrity mismatch'):
            sdk.restore(self.root, self.store)
        self.assertFalse(self.dest.exists())
        self.item['source'] = 'github:other/custom#main'
        self.lock()
        with self.assertRaisesRegex(ValueError, 'invalid locked source'):
            sdk.restore(self.root, self.store)


if __name__ == '__main__':
    unittest.main()
