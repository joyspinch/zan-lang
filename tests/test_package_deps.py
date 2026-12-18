"""Manifest scope checks used by the package dependency gate."""
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from package_deps_check import build_graph, check_namespace_root, namespace_settings


class NamespaceRootTests(unittest.TestCase):
    def test_only_explicit_header_contract_applies(self):
        legacy = 'name = "Shop.Pay"\n[dependencies]\nnamespace_root = "ignored"'
        self.assertEqual(namespace_settings(legacy), ('', ''))
        self.assertIsNone(check_namespace_root('namespace Legacy;', namespace_settings(legacy)[0]))
        manifest = '# namespace_root = "ignored"\nnamespace_root = "Shop.Pay" # root\n' + legacy
        self.assertEqual(namespace_settings(manifest), ('Shop.Pay', ''))

    def test_dot_boundary_and_all_declarations(self):
        for name in ('Shop.Pay', 'Shop.Pay.Models'):
            self.assertIsNone(check_namespace_root(f'namespace {name};', 'Shop.Pay'))
        for name in ('Shop', 'Shop.Payment', 'shop.Pay'):
            with self.subTest(name=name):
                error = check_namespace_root('namespace Shop.Pay {} namespace ' + name + ' {}', 'Shop.Pay')
                self.assertIn(f'namespace {name} outside', error)

    def test_comments_and_literals_are_not_declarations(self):
        text = ('// namespace Other;\n/* namespace Other; */\n'
                'class X { string s = "namespace Other;"; string t = """\nnamespace Other;\n"""; }')
        self.assertIn('no namespace', check_namespace_root(text, 'Shop'))
        self.assertIsNone(check_namespace_root('namespace Shop;\n' + text, 'Shop'))

    def test_directory_layout_checks_every_declaration_and_path_segment(self):
        for directory in [('Shop', 'Pay'), ('Shop', 'Pay', 'Models')]:
            self.assertIsNone(check_namespace_root('namespace Shop.Pay;', 'Shop', directory))
        for directory in [('Shop.Pay',), ('Shop', 'pay'), ('Shop', 'Pay', 'Models', 'Other'), ()]:
            self.assertIn('requires', check_namespace_root('namespace Shop.Pay;', 'Shop', directory))
        text = 'namespace Shop.Pay {} namespace Shop /* gap */ . Other {}'
        self.assertIn('Shop.Other', check_namespace_root(text, 'Shop', ('Shop', 'Pay')))

    def test_directory_layout_requires_header_opt_in(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            package = root / 'packages' / 'Acme'
            source = package / 'src' / 'Shared'
            source.mkdir(parents=True)
            (source / 'A.zan').write_text('namespace Shop.Pay;', encoding='utf-8')
            for header, message in [('[deps]\nnamespace_layout = "directory"', ''),
                                    ('namespace_layout = "directory"', 'requires namespace_root'),
                                    ('namespace_root = "Shop"\nnamespace_layout = "typo"', 'unknown'),
                                    ('namespace_root = "Shop"\nnamespace_layout = "directory"', 'Shared/A.zan')]:
                (package / 'zan.pkg').write_text(header, encoding='utf-8')
                errors = build_graph(root)[3]
                if message:
                    self.assertIn(message, errors[0])
                else:
                    self.assertFalse(errors)

    def test_sibling_packages_can_share_a_namespace_root(self):
        for name in ('Shop.Plugins.View', 'Shop.Plugins.Storage'):
            manifest = f'name = "{name}"\nnamespace_root = "Shop.Plugins"'
            root, _ = namespace_settings(manifest)
            self.assertIsNone(check_namespace_root('namespace Shop.Plugins.Shared;', root))
            self.assertTrue(check_namespace_root('namespace Shop.Other;', root))


if __name__ == '__main__':
    unittest.main()
