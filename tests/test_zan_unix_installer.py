"""Run with python -B tests/test_zan_unix_installer.py on the packaging host."""
import os
from pathlib import Path
import platform
import plistlib
import shutil
import struct
import subprocess
import sys
import tempfile
import unittest
import zlib
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
import zan_unix_installer as installer
sys.path.pop(0)


HAS_DEB = sys.platform.startswith('linux') and bool(shutil.which('dpkg-deb'))
IDENTITY = 'Developer ID Installer: Example, Inc. (ABCDEFGHIJ)'


class InstallerTests(unittest.TestCase):
    def setUp(self):
        scratch = ROOT / '_scratch'
        scratch.mkdir(exist_ok=True)
        temporary = tempfile.TemporaryDirectory(dir=scratch)
        self.addCleanup(temporary.cleanup)
        self.base = Path(temporary.name)
        self.script = self.base / 'hello'
        self.script.write_bytes(b'#!/bin/sh\necho hello\n')
        self.script.chmod(0o755)
        self.doc = self.base / 'Getting Started.txt'
        self.doc.write_bytes(b'hello docs\n')
        self.deb = self.base / 'out.deb'
        self.pkg = self.base / 'out.pkg'
        self.app = self.base / 'Hello World.app'

    def build(self, target='linux', **kwargs):
        linux = target == 'linux'
        args = dict(source=self.script if linux else self.app, output=self.deb if linux else self.pkg,
                    signing={}, app_id='org.example.hello', name='Hello World', version='1.2.3',
                    arch='x64', extras=[self.doc])
        return installer.build_unix(target, **{**args, **kwargs})

    def make_app(self):
        contents = self.app / 'Contents'
        binary = contents / 'MacOS' / 'hello'
        binary.parent.mkdir(parents=True)
        shutil.copy2(self.script, binary)
        info = dict(CFBundleExecutable='hello', CFBundleIdentifier='org.example.hello',
                    CFBundlePackageType='APPL', CFBundleVersion='1.2.3')
        (contents / 'Info.plist').write_bytes(plistlib.dumps(info))
        return binary

    def make_icon(self):
        def chunk(kind, data):
            return struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data))

        png = (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>2I5B', 32, 32, 8, 6, 0, 0, 0))
               + chunk(b'IDAT', zlib.compress(bytes((32 * 4 + 1) * 32))) + chunk(b'IEND', b''))
        icon = self.base / 'hello.ico'
        icon.write_bytes(struct.pack('<HHH4BHHII', 0, 1, 1, 32, 32, 0, 0, 1, 32, len(png), 22) + png)
        return icon, png

    def test_icon_validation(self):
        icon, png = self.make_icon()
        self.assertEqual(installer._desktop_png(icon), (32, png))
        ico = icon.read_bytes()
        icon.write_bytes(png)
        self.assertEqual(installer._desktop_png(icon), (32, png))
        with patch.object(installer.subprocess, 'run') as run:
            for invalid in (ico[:-1], ico[:6] + b'\x10\x10' + ico[8:], png[:-1] + b'!', b'not PNG'):
                icon.write_bytes(invalid)
                with self.assertRaises(ValueError):
                    self.build(desktop_icon=icon)
            icon.write_bytes(png)
            for invalid in ('hello world', 'hello%F', 'hello;other'):
                program = self.base / invalid
                shutil.copy2(self.script, program)
                with self.assertRaises(ValueError):
                    self.build(source=program, desktop_icon=icon)
            with self.assertRaises(ValueError):
                self.build(target='macos', desktop_icon=icon)
            run.assert_not_called()

    @unittest.skipUnless(HAS_DEB, 'requires Linux with dpkg-deb')
    def test_real_deb_launcher(self):
        icon, png = self.make_icon()
        self.build(desktop_icon=icon)
        dest = self.base / 'gui'
        subprocess.run(['dpkg-deb', '-x', self.deb, dest], check=True)
        entry = dest / 'usr/share/applications/org.example.hello.desktop'
        self.assertEqual(entry.read_text().splitlines(), [
            '[Desktop Entry]', 'Type=Application', 'Name=Hello World', 'Exec=/usr/bin/hello',
            'Icon=org.example.hello', 'Terminal=false', 'Categories=Utility;'])
        self.assertEqual((dest / 'usr/share/icons/hicolor/32x32/apps/org.example.hello.png').read_bytes(), png)
        if shutil.which('desktop-file-validate'):
            subprocess.run(['desktop-file-validate', entry], check=True)

    def test_reject_invalid_inputs_before_running_tools(self):
        other = self.base / 'other'
        other.mkdir()
        duplicate = other / self.doc.name.upper()
        duplicate.touch()
        with patch.object(installer.subprocess, 'run') as run:
            for options in [
                dict(target='windows'), dict(arch='x86'), dict(output=self.pkg),
                dict(app_id='../outside'), dict(name='Title\nDepends: injected'),
                dict(version='1\nSection: injected'), dict(extras=[self.doc, duplicate]),
                dict(extras=[other]), dict(extras=[self.base / 'missing']),
                dict(source=other), dict(target='macos', source=self.script),
                dict(target='macos', source=other),
            ]:
                with self.subTest(options=options), self.assertRaises(ValueError):
                    self.build(**options)
            run.assert_not_called()

    def test_reject_malformed_or_secret_signing_options(self):
        with patch.object(installer.subprocess, 'run') as run:
            for target, signing in [
                ('linux', None), ('linux', {'gpg_fingerprint': '12345678'}),
                ('linux', {'gpg_fingerprint': 'A' * 40, 'passphrase': 'secret'}),
                ('linux', {'gpg_fingerprint': 'A' * 40, 'notary_profile': 'zan-notary'}),
                ('macos', {'installer_identity': ''}),
                ('macos', {'installer_identity': 'name\nsecret'}),
                ('macos', {'installer_identity': IDENTITY, 'password': 'secret'}),
                ('macos', {'notary_profile': 'zan-notary'}),
                ('macos', {'installer_identity': IDENTITY, 'notary_profile': ''}),
                ('macos', {'installer_identity': IDENTITY, 'notary_profile': '-bad'}),
                ('macos', {'gpg_fingerprint': 'A' * 40}),
            ]:
                with self.subTest(target=target), self.assertRaises(ValueError) as error:
                    self.build(target, signing=signing)
                self.assertNotIn('secret', str(error.exception))
            run.assert_not_called()

    def test_bad_arch_and_malformed_bundle(self):
        self.script.write_bytes(b'\x7fELF\x02\x01' + bytes(10) + b'\x02\x00\xb7\x00' + bytes(44))
        with self.assertRaises(ValueError):
            self.build(arch='x64')
        self.make_app()
        with self.assertRaises(ValueError):
            self.build('macos', output=self.app / 'nested.pkg')
        for data in (b'<plist>', plistlib.dumps({'CFBundleExecutable': '../hello'})):
            (self.app / 'Contents' / 'Info.plist').write_bytes(data)
            with self.assertRaises(ValueError):
                self.build('macos')

    def test_missing_tool_and_nonzero_exit_preserve_output(self):
        self.deb.write_bytes(b'original')
        with patch.object(installer.subprocess, 'run', side_effect=FileNotFoundError('dpkg-deb')):
            with self.assertRaises(RuntimeError):
                self.build()
        with patch.object(installer.subprocess, 'run', return_value=subprocess.CompletedProcess(
                [], 1, b'', b'build failed')):
            with self.assertRaisesRegex(RuntimeError, 'build failed'):
                self.build()
        self.assertEqual(self.deb.read_bytes(), b'original')

    def test_sign_deb_checks_embedded_signature_and_fingerprint(self):
        fingerprint = 'A' * 40
        calls = []

        def run(tool, *args, **kwargs):
            calls.append((tool, *args))
            if tool == 'ar' and args[0] == 't':
                return b'debian-binary\ncontrol.tar.gz\ndata.tar.gz\n' + (
                    b'_gpgorigin\n' if ('ar', 'q', self.deb, self.base / '_gpgorigin') in calls else b'')
            if tool == 'ar' and args[-1] == '_gpgorigin':
                return b'embedded signature'
            if tool == 'gpg' and '--verify' in args:
                self.assertEqual(args[-2].read_bytes(), b'embedded signature')
                return b'[GNUPG:] VALIDSIG ' + b'B' * 40 + b' 2026-12-01 0 0 4 0 1 8 00 ' + b'C' * 40

        with patch.object(installer, '_run', side_effect=run):
            with self.assertRaisesRegex(RuntimeError, 'GPG key'):
                installer._sign_deb(self.deb, self.base, fingerprint)
        self.assertIn(fingerprint, calls[2])
        self.assertIn('--detach-sign', calls[2])
        self.assertIn('--verify', calls[-1])

    def test_mac_layout_signing_and_verification(self):
        binary = self.make_app()
        report = f'   Status: signed by a certificate trusted by macOS\n   Certificate Chain:\n    1. {IDENTITY}\n'
        calls = []

        def run(tool, *args):
            calls.append(tool)
            if tool == 'lipo':
                self.assertEqual(args, (binary.resolve(), '-verify_arch', 'arm64'))
            elif tool == 'ditto':
                self.assertEqual(args[1].parts[-2:], ('Applications', self.app.name))
                shutil.copytree(*args)
            elif tool == 'pkgbuild':
                root = args[args.index('--root') + 1]
                self.assertEqual(args[args.index('--identifier') + 1], 'org.example.hello')
                self.assertEqual(args[args.index('--version') + 1], '1.2.3')
                self.assertEqual(args[args.index('--install-location') + 1], '/')
                docs = root / 'Library' / 'Application Support' / 'org.example.hello' / 'Documentation'
                self.assertEqual((docs / self.doc.name).read_bytes(), self.doc.read_bytes())
                if signed:
                    self.assertEqual(args[args.index('--sign') + 1], IDENTITY)
                else:
                    self.assertNotIn('--sign', args)
                args[-1].write_bytes(b'pkg')
            elif tool == 'pkgutil':
                self.assertEqual(args[0], '--check-signature')
                self.assertEqual(args[-1].read_bytes(), b'pkg')
                return report.encode()

        with patch.object(installer, '_run', side_effect=run):
            for signed in (False, True):
                calls.clear()
                signing = {'installer_identity': IDENTITY} if signed else {}
                self.build('macos', arch='arm64', signing=signing)
                self.assertEqual(calls, ['lipo', 'ditto', 'pkgbuild'] + (['pkgutil'] if signed else []))
                self.assertEqual(self.pkg.read_bytes(), b'pkg')
            self.pkg.write_bytes(b'previous')
            for report in (f'Status: invalid signature\n1. {IDENTITY}',
                           report.replace(f'1. {IDENTITY}', f'1. Wrong signer\n2. {IDENTITY}')):
                with self.assertRaisesRegex(RuntimeError, 'certificate'):
                    self.build('macos', arch='arm64', signing=signing)
                self.assertEqual(self.pkg.read_bytes(), b'previous')

    @unittest.skipUnless(HAS_DEB, 'requires Linux with dpkg-deb')
    def test_native_elf_without_extras(self):
        arch = {'x86_64': 'x64', 'aarch64': 'arm64'}.get(platform.machine())
        source = Path('/bin/true')
        if not arch or not source.is_file():
            self.skipTest('requires a supported native /bin/true')
        self.build(source=source, arch=arch, extras=[])
        dest = self.base / 'extracted'
        subprocess.run(['dpkg-deb', '-x', self.deb, dest], check=True)
        self.assertEqual((dest / 'usr/bin/true').read_bytes(), source.read_bytes())
        self.assertFalse((dest / 'usr/share/doc').exists())
        self.assertFalse((dest / 'usr/share/applications').exists())

    @unittest.skipUnless(HAS_DEB, 'requires Linux with dpkg-deb')
    def test_real_deb_metadata_ownership_modes_and_extraction(self):
        for arch, expected in [('x64', 'amd64'), ('arm64', 'arm64')]:
            with self.subTest(arch=arch), patch.dict(os.environ, ZAN_DEB_EMAIL='support@example.org'):
                self.assertIsNone(self.build(arch=arch))
                fields = subprocess.check_output(['dpkg-deb', '-f', self.deb], text=True)
                self.assertIn('Package: org.example.hello\n', fields)
                self.assertIn('Description: Hello World\n', fields)
                self.assertIn('Maintainer: Hello World <support@example.org>\n', fields)
                self.assertIn('Version: 1.2.3\n', fields)
                self.assertIn(f'Architecture: {expected}\n', fields)
                listing = subprocess.check_output(['dpkg-deb', '-c', self.deb], text=True)
                self.assertRegex(listing, r'-rwxr-xr-x root/root .*usr/bin/hello\n')
                self.assertRegex(listing, r'-rw-r--r-- root/root .*Getting Started.txt\n')
                dest = self.base / arch
                subprocess.run(['dpkg-deb', '-x', self.deb, dest], check=True)
                binary = dest / 'usr/bin/hello'
                self.assertEqual(binary.read_bytes(), self.script.read_bytes())
                doc = dest / 'usr/share/doc/org.example.hello' / self.doc.name
                self.assertEqual(doc.read_bytes(), self.doc.read_bytes())

    @unittest.skipUnless(HAS_DEB and all(shutil.which(t) for t in ('ar', 'gpg', 'gpgconf')),
                         'requires dpkg-deb, ar and GnuPG')
    def test_real_signed_deb_and_tampering(self):
        with tempfile.TemporaryDirectory() as home, patch.dict(os.environ, GNUPGHOME=home):
            try:
                subprocess.run(['gpg', '--batch', '--pinentry-mode', 'loopback', '--passphrase-fd', '0',
                                '--quick-generate-key', 'Zan Test <test@example.invalid>', 'ed25519',
                                'sign', '1d'], input=b'\n', check=True, capture_output=True)
                keys = subprocess.check_output(['gpg', '--with-colons', '--list-secret-keys'], text=True)
                fingerprint = next(row.split(':')[9] for row in keys.splitlines() if row.startswith('fpr:'))
                self.build(signing={'gpg_fingerprint': fingerprint.lower()})
                signature = self.base / 'origin.sig'
                signature.write_bytes(subprocess.check_output(['ar', 'p', self.deb, '_gpgorigin']))
                data = b''.join(subprocess.check_output(['ar', 'p', self.deb, member])
                                for member in ('debian-binary', 'control.tar.gz', 'data.tar.gz'))
                verify = ['gpg', '--batch', '--verify', signature, '-']
                subprocess.run(verify, input=data, check=True, capture_output=True)
                bad = subprocess.run(verify, input=data + b'!', capture_output=True)
                self.assertNotEqual(bad.returncode, 0)
                previous = self.deb.read_bytes()
                with self.assertRaises(RuntimeError):
                    self.build(signing={'gpg_fingerprint': 'F' * 40})
                self.assertEqual(self.deb.read_bytes(), previous)
            finally:
                subprocess.run(['gpgconf', '--kill', 'gpg-agent'], check=True)

    def test_mac_notarization_and_stapling(self):        
        self.make_app()
        report = f'   Status: signed by a certificate trusted by macOS\n   Certificate Chain:\n    1. {IDENTITY}\n'
        notary_status = b'Processing complete\n  id: 1234\n  status: Accepted\n'
        calls = []

        def run(tool, *args):
            calls.append((tool, args[0] if args else ''))
            if tool == 'ditto':
                shutil.copytree(*args)
            elif tool == 'pkgbuild':
                args[-1].write_bytes(b'pkg-notarized')
            elif tool == 'pkgutil':
                return report.encode()
            elif tool == 'xcrun' and args[0] == 'notarytool':
                self.assertIn('--keychain-profile', args)
                self.assertIn('zan-release-profile', args)
                self.assertIn('--wait', args)
                return notary_status
            elif tool == 'xcrun' and args[0] == 'stapler':
                return b'The staple and validate action worked!\n'

        signing = {'installer_identity': IDENTITY, 'notary_profile': 'zan-release-profile'}
        with patch.object(installer, '_run', side_effect=run):
            self.build('macos', arch='arm64', signing=signing)
            self.assertEqual(calls, [
                ('lipo', self.app.resolve() / 'Contents' / 'MacOS' / 'hello'),
                ('ditto', self.app.resolve()),
                ('pkgbuild', '--root'),
                ('pkgutil', '--check-signature'),
                ('xcrun', 'notarytool'),
                ('xcrun', 'stapler'),
                ('xcrun', 'stapler'),
            ])
            self.assertEqual(self.pkg.read_bytes(), b'pkg-notarized')
            self.pkg.write_bytes(b'previous')
            notary_status = b'Processing complete\n  id: 1234\n  status: Invalid\n'
            with self.assertRaisesRegex(RuntimeError, 'notarization'):
                self.build('macos', arch='arm64', signing=signing)
            self.assertEqual(self.pkg.read_bytes(), b'previous')

    @unittest.skipUnless(sys.platform == 'darwin', 'requires macOS packaging tools')
    def test_native_unsigned_pkg(self):
        shutil.copy(Path(sys.executable).resolve(), self.make_app())
        self.build('macos', arch='arm64' if platform.machine() == 'arm64' else 'x64')
        files = subprocess.check_output(['pkgutil', '--payload-files', self.pkg], text=True)
        self.assertIn('Applications/Hello World.app/Contents/MacOS/hello', files)
        self.assertIn('Library/Application Support/org.example.hello/Documentation/Getting Started.txt', files)


if __name__ == '__main__':
    unittest.main()
