"""CLI policy checks, plus opt-in Windows MSI lifecycle with an isolated product ID."""
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
import uuid
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
import zan_installer as installer
import zan_mobile_installer as mobile
import zan_windows_installer as windows


class InstallerTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix='Zan installer ')
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve()
        self.source = self.root / 'app.exe'
        self.source.write_bytes(b'example')
        self.config = self.root / 'signing.json'
        self.tag = 'ZanProbe' + uuid.uuid4().hex[:12]
        self.ident = 'org.zan.' + self.tag.lower()
        self.args = installer.options().parse_args(['--target', 'windows', '--id', self.ident,
            '--version', '1.0.0', '--arch', 'x64', '--name', self.tag, '--source', str(self.source),
            '--out-dir', str(self.root / 'release')])

    def test_nullable(self):
        for value in [None, {}]:
            self.config.write_text(json.dumps(value))
            self.assertEqual(installer.read_signing(self.config), {})
        with patch.object(windows, 'get_tool') as tool:
            windows.sign_windows(self.source, {})
            tool.assert_not_called()

    def test_invalid_config(self):
        for value in ['[]', '{"thumbprint":""}', '{"thumbprint":"a","thumbprint":"b"}', 'broken']:
            self.config.write_text(value)
            with self.assertRaises(ValueError):
                installer.read_signing(self.config)
        with self.assertRaises(ValueError):
            windows.sign_windows(self.source, {'password': 'not-a-selector'})

    def test_requested_signature_must_verify(self):
        with patch.object(windows, 'get_tool', return_value='signtool'), patch.object(
                windows, 'run_tool', side_effect=[None, RuntimeError('invalid signature')]) as run:
            with self.assertRaisesRegex(RuntimeError, 'invalid signature'):
                windows.sign_windows(self.source, {'thumbprint': 'a'*40})
            self.assertEqual([call.args[1] for call in run.call_args_list], ['sign', 'verify'])

    def test_invalid_inputs(self):
        with patch.object(self.args, 'desktop_icon', self.source), self.assertRaisesRegex(ValueError, 'Linux'):
            installer.package(self.args)
        for attr, invalid in [('version', '2.0'), ('version', '256.0.1'), ('name', '../bad'),
                              ('id', 'id'), ('extra', [self.source]), ('arch', None)]:
            with self.subTest(attr=attr), patch.object(self.args, attr, invalid), self.assertRaises(ValueError):
                installer.package(self.args)
        with self.assertRaisesRegex(ValueError, 'PE executable'):
            installer.package(self.args)

    def test_failure_never_publishes(self):
        def fail(source, output, *_):
            output.write_bytes(b'unverified')
            raise RuntimeError('failed verification')
        with patch.object(windows, 'build_windows', fail), self.assertRaises(RuntimeError):
            installer.package(self.args)
        self.assertEqual(list(self.args.out_dir.iterdir()), [])
        self.assertEqual(self.source.read_bytes(), b'example')

    def test_mobile_receipt_uses_verified_bytes(self):
        self.args.target = 'android'
        self.args.arch = None
        self.args.source = self.root / 'test.apk'
        self.args.source.write_bytes(b'signed')
        verified = hashlib.sha256(b'signed').hexdigest()

        def stage(target, source, output, signing):
            output.write_bytes(b'change')
            return verified

        with patch.object(mobile, 'build_verified_mobile', side_effect=stage), \
                self.assertRaisesRegex(RuntimeError, 'changed after'):
            installer.package(self.args)
        self.assertEqual(list(self.args.out_dir.iterdir()), [])
        with patch.object(mobile, '_apksigner', return_value=['apksigner']), \
                patch.object(mobile, '_run', return_value=b'Number of signers: 1\n'):
            result = installer.package(self.args)
        self.assertEqual(result.read_bytes(), b'signed')
        self.assertEqual(Path(str(result) + '.sha256').read_text(), f'{verified}  {result.name}\n')

    def test_content_addressed_outputs_do_not_overwrite_conflicts(self):
        def build(source, output, *_):
            output.write_bytes(b'first')

        with patch.object(windows, 'build_windows', build):
            final = installer.package(self.args)
            receipt = Path(str(final) + '.sha256')
            original = receipt.read_bytes()
            self.assertEqual(installer.package(self.args), final)
            final.write_bytes(b'other')
            with self.assertRaisesRegex(RuntimeError, 'conflict'):
                installer.package(self.args)
            self.assertEqual(final.read_bytes(), b'other')
            self.assertEqual(receipt.read_bytes(), original)
            final.unlink()
            receipt.write_bytes(b'in use')
            with self.assertRaisesRegex(RuntimeError, 'conflict'):
                installer.package(self.args)
            self.assertEqual(receipt.read_bytes(), b'in use')
            self.assertFalse(final.exists())
            receipt.write_bytes(original)
            self.assertEqual(installer.package(self.args).read_bytes(), b'first')

    def test_blocked_receipt_does_not_leave_an_installer(self):
        def build(source, output, *_):
            output.write_bytes(b'first')

        with patch.object(windows, 'build_windows', build):
            final = installer.package(self.args)
            receipt = Path(str(final) + '.sha256')
            final.unlink()
            receipt.unlink()
            receipt.mkdir()
            with self.assertRaises((RuntimeError, OSError)):
                installer.package(self.args)
            self.assertEqual(list(self.args.out_dir.iterdir()), [receipt])

    def test_parallel_publish_reuses_identical_pair(self):
        def build(source, output, *_):
            output.write_bytes(b'common')

        with patch.object(windows, 'build_windows', build), ThreadPoolExecutor(4) as pool:
            outputs = list(pool.map(installer.package, [self.args] * 12))
        final, = set(outputs)
        receipt = Path(str(final) + '.sha256')
        self.assertEqual(set(self.args.out_dir.iterdir()), {final, receipt})
        self.assertEqual(final.read_bytes(), b'common')
        self.assertEqual(receipt.read_text(), f'{hashlib.sha256(b"common").hexdigest()}  {final.name}\n')

    @unittest.skipUnless(os.name == 'nt', 'requires Windows file sharing')
    def test_transient_sharing_violation_checks_winner_again(self):
        import ctypes
        from ctypes import wintypes

        kernel = ctypes.WinDLL('kernel32', use_last_error=True)
        create = kernel.CreateFileW
        create.argtypes = [wintypes.LPCWSTR, wintypes.DWORD, wintypes.DWORD, wintypes.LPVOID,
                           wintypes.DWORD, wintypes.DWORD, wintypes.HANDLE]
        create.restype = wintypes.HANDLE
        kernel.CloseHandle.argtypes = [wintypes.HANDLE]
        original = installer._sha256
        target = self.root / 'winner.msi'
        target.write_bytes(b'common')
        for content in (b'common', b'other'):
            digest = hashlib.sha256(content).hexdigest()
            handle = create(str(target), 0x80000000, 0, None, 3, 0, None)
            if handle == wintypes.HANDLE(-1).value:
                raise ctypes.WinError(ctypes.get_last_error())
            blocked = []

            def read(path):
                nonlocal handle
                try:
                    return original(path)
                except PermissionError as error:
                    blocked.append(error.errno)
                    raise
                finally:
                    if handle:
                        kernel.CloseHandle(handle)
                        handle = None

            try:
                with patch.object(installer, '_sha256', read):
                    if content == b'common':
                        self.assertTrue(installer._matches(target, digest))
                    else:
                        with self.assertRaisesRegex(RuntimeError, 'conflict'):
                            installer._matches(target, digest)
            finally:
                if handle:
                    kernel.CloseHandle(handle)
            self.assertEqual(len(blocked), 1)
            self.assertEqual(target.read_bytes(), b'common')

    def test_persistent_read_failure_preserves_existing_pair(self):
        def build(source, output, *_):
            output.write_bytes(b'common')

        with patch.object(windows, 'build_windows', build):
            final = installer.package(self.args)
            receipt = Path(str(final) + '.sha256')
            before = {path: path.read_bytes() for path in (final, receipt)}
            original = installer._sha256
            for blocked in before:
                def read(path):
                    if path == blocked:
                        raise PermissionError(13, 'unavailable')
                    return original(path)

                with patch.object(installer, '_sha256', read), self.assertRaises(PermissionError):
                    installer.package(self.args)
                self.assertEqual({p: p.read_bytes() for p in self.args.out_dir.iterdir()}, before)

    @unittest.skipUnless(os.name == 'nt' and os.getenv('ZAN_TEST_MSI_EXE'), 'requires opt-in Windows MSI test')
    def test_msi_lifecycle(self):
        shutil.copyfile(os.environ['ZAN_TEST_MSI_EXE'], self.source)
        doc = self.root / 'readme.txt'
        self.args.extra = [doc]
        doc.write_text('version 1')
        old = installer.package(self.args)
        self.args.version = '1.1.0'
        doc.write_text('version 2')
        new = installer.package(self.args)
        for path in (old, new):
            digest = hashlib.sha256(path.read_bytes()).hexdigest()
            self.assertEqual(Path(str(path)+'.sha256').read_text().strip(), f'{digest}  {path.name}')
        home = Path(os.environ['LOCALAPPDATA']) / 'Programs' / self.ident
        shortcut = Path(os.environ['APPDATA']) / 'Microsoft/Windows/Start Menu/Programs' / (self.tag + '.lnk')
        self.assertFalse(home.exists() or shortcut.exists())

        def msi(verb, path, expected=0):
            log = self.root / 'msi.log'
            result = subprocess.run(['msiexec', verb, str(path), '/qn', '/norestart', '/l*v', str(log)], timeout=90)
            self.assertEqual(result.returncode, expected, log.read_text(errors='replace')[-2200:])

        installed = None
        try:
            msi('/i', old)
            installed = old
            self.assertEqual((home / doc.name).read_text(), 'version 1')
            self.assertTrue(shortcut.exists())
            msi('/i', new)
            installed = new
            self.assertEqual((home / doc.name).read_text(), 'version 2')
            msi('/i', old, 1603)
            self.assertEqual((home / doc.name).read_text(), 'version 2')
            self.assertEqual((home / self.source.name).read_bytes(), self.source.read_bytes())
        finally:
            if installed:
                msi('/x', installed)
        self.assertFalse(home.exists() or shortcut.exists())


if __name__ == '__main__':
    unittest.main()
