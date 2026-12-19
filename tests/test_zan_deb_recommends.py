"""Linux package recommendations, including an actual dpkg-deb round trip."""
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
import zan_installer as cli
import zan_unix_installer as unix


class DebianRecommendations(unittest.TestCase):
    def test_names_and_alternatives(self):
        self.assertEqual(unix._recommendations([]), '')
        self.assertEqual(unix._recommendations(['fonts-noto-cjk| fonts-wqy-microhei', 'libstdc++6']),
                         'Recommends: fonts-noto-cjk | fonts-wqy-microhei, libstdc++6\n')
        for value in (None, 'ab', [2], [''], ['x'], ['ab\n'], ['ab\r\nDepends: cd'], ['ab | '],
                      ['ab||cd'], ['ab, cd'], ['Bad'], ['-ab'], ['a b'], ['ab (>= 1.0)']):
            with self.subTest(value=value), self.assertRaises(ValueError):
                unix._recommendations(value)

    def package(self, root, target, *options):
        script = root / 'sample'
        script.write_bytes(b'#!/bin/sh\nexit 0\n')
        script.chmod(0o755)
        args = cli.options().parse_args(['--target', target, '--name', 'Sample', '--id', 'org.example.sample',
            '--version', '1.2.3', '--arch', 'x64', '--source', str(script), '--out-dir', str(root / 'out'),
            *options])
        return cli.package(args)

    def test_wrong_target(self):
        with tempfile.TemporaryDirectory() as tmp:
            for target in ('macos', 'windows', 'android', 'ios', 'ohos'):
                with self.subTest(target=target), self.assertRaisesRegex(ValueError, '--deb-recommends'):
                    self.package(Path(tmp), target, '--deb-recommends', 'fonts-noto-cjk')
            self.assertFalse((Path(tmp) / 'out').exists())

    @unittest.skipUnless(sys.platform == 'linux' and shutil.which('dpkg-deb'), 'requires Linux with dpkg-deb')
    def test_real_control(self):
        with tempfile.TemporaryDirectory() as tmp:
            def control(*options):
                deb = self.package(Path(tmp), 'linux', *options)
                return subprocess.check_output(['dpkg-deb', '-f', deb], text=True).splitlines()

            before = control()
            self.assertFalse(any(line.startswith('Recommends:') for line in before))
            after = control('--deb-recommends', 'fonts-noto-cjk|fonts-wqy-microhei', '--deb-recommends', 'libx11-6')
            after.remove('Recommends: fonts-noto-cjk | fonts-wqy-microhei, libx11-6')
            self.assertEqual(after, before)


if __name__ == '__main__':
    unittest.main()
