"""Regression tests for the incremental Zan naming and method-size checks."""
import contextlib
import io
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
import check_code_standards as standards
import gui_layer_rules
import staged_files


def source(size, name='Run', body='', owner='Example'):
    method = f'public static void {name}(\n    int value)\n{{\n{body}'
    return f'class {owner} {{\n' + method + '\n' * (size - 1 - method.count('\n')) + '}\n}\n'


class SourceNames(unittest.TestCase):
    def test_package_namespace_is_manifest_driven(self):
        path = 'packages/NewVendor.Widget/src/Other/Example.zan'
        check = standards.check_new_package_namespace_alignment
        with patch.object(standards, 'package_namespace_root', return_value='NewVendor'):
            self.assertIn('NewVendor', check(path, ['namespace Other;']))
        with patch.object(standards, 'package_namespace_root', return_value='Other'):
            self.assertIsNone(check(path, ['namespace Other;']))

    def test_only_namespace_level_types_count(self):
        text = ('/* class Wrong {} */ namespace Shop { [Route("x{y}")] public sealed class Orders<T> { '
                'class Wrong {} string label = "class Wrong {}"; } struct Helper {} }')
        self.assertEqual(standards.extract_top_level_types([text]),
                         [('Orders', 'class', False), ('Helper', 'struct', False)])
        for name in ('Wrong', 'Helper', 'orders'):
            self.assertIn('Orders.zan', standards.filename_issue(f'src/Shop/{name}.zan', text))
        self.assertIsNone(standards.filename_issue('src/Shop/Orders.zan', text))

    def test_internal_implementation_with_multiple_facades(self):
        text = 'internal class Core {} public class Draw {} public class Clip {}'
        self.assertIsNone(standards.filename_issue('src/Core.zan', text))
        self.assertTrue(standards.filename_issue('src/Unknown.zan', text))

    def test_partial_and_grouped_declarations(self):
        path = 'packages/Shop/src/Shop/Orders.Save.zan'
        self.assertIsNone(standards.filename_issue(path, 'public partial class Orders {}'))
        self.assertTrue(standards.filename_issue(path, 'public class Orders {}'))
        self.assertTrue(standards.filename_issue(path, 'public partial class Order {}'))
        self.assertIsNone(standards.filename_issue('stdlib/JobDelegates.zan', 'public delegate int Job<T>(T x);'))
        self.assertIsNone(standards.filename_issue('packages/P/src/P/Models/ApiModels.zan', 'class A {} class B {}'))
        self.assertIsNone(standards.filename_issue('templates/gui/demo/src/App.zan', 'partial class {{NAME}} {} class Row {}'))
        self.assertIsNone(standards.filename_issue('tools/Box.zan', 'public delegate void Tick(); static class Box {}'))

    def test_production_scope_and_entries(self):
        for path in ('src/compiler/Bad.zan', 'stdlib/Bad.zan', 'tools/Bad.zan', 'packages/P/src/Bad.zan',
                     'templates/game/a/src/Bad.zan', 'examples/demo/Bad.zan'):
            self.assertTrue(standards.naming_violations(path, 'public class Good {}'), path)
        for path in ('tests/a.zan', 'packages/P/tests/a.zan', 'templates/console/a/src/main.zan',
                     'templates/library/a/src/lib.zan', 'tools/fixtures/input.zan', 'build/a.zan'):
            self.assertFalse(standards.naming_violations(path, 'class Program {}'), path)

    def test_incremental_paths_types_and_namespaces(self):
        path = 'packages/Shop/src/Shop/Orders.zan'
        valid = 'namespace Shop; public class Orders {}'
        wrong = 'namespace Shop; public class Shipments {}'
        moved = '/* namespace Shop; */ namespace NewShop; public class Orders {}'
        for kind, after, before, expected in [('A', wrong, '', 1), ('R', wrong, wrong, 1),
                ('M', wrong, valid, 1), ('M', valid, wrong, 0), ('M', wrong + ' // note', wrong, 0),
                ('M', moved, valid, 1), ('M', moved + ' // note', moved, 0), ('M', wrong, wrong.replace('Shipments', 'Bills'), 1)]:
            old = 'packages/Shop/src/Shop/Shipments.zan' if kind == 'R' else None
            data = {':' + path: after.encode(), 'HEAD:' + (old or path): before.encode(),
                    ':packages/Shop/zan.pkg': b'namespace_root = "Shop"'}
            with self.subTest(kind=kind, after=after), \
                 patch.object(standards, 'parse_staged_diff', return_value={}), \
                 patch.object(staged_files, 'staged_entries', return_value=[(kind, path, old)]), \
                 patch.object(staged_files, 'git_batch_read', side_effect=lambda specs: {s: data[s] for s in specs}), \
                 patch.object(gui_layer_rules, 'check_staged', return_value=[]), \
                 patch('builtins.open', side_effect=AssertionError('read working tree')), \
                 contextlib.redirect_stderr(io.StringIO()):
                self.assertEqual(standards.check_staged(), expected)

    def test_audit_uses_index_and_reports_each_file_once(self):
        raw = b'100644 abc 0\tpackages/P/src/P/Old.zan\0' + b'100644 def 0\ttests/bad.zan\0'
        with patch.object(staged_files, 'git', return_value=raw), \
             patch.object(staged_files, 'git_batch_read', return_value={'abc': b'namespace Q; class New {}'}), \
             contextlib.redirect_stdout(io.StringIO()) as output:
            self.assertEqual(standards.audit_names([]), 0)
        self.assertIn('New.zan', output.getvalue())
        self.assertIn('Total: files=1 affected=1 filename=1 namespace=1', output.getvalue())


class MethodLengths(unittest.TestCase):
    def test_boundary_and_start_line(self):
        self.assertEqual(standards.oversized_methods(source(400)), [])
        self.assertEqual(standards.oversized_methods(source(401))[0][2:], (2, 401))
        self.assertTrue(standards.function_violations('a.zan', source(401), source(400)))

    def test_literals_comments_and_nested_braces(self):
        body = '''/* }
        } */ if (true) { // }
            char c = '}';
            string a = "\\" }";
            string b = @""" } "" }";
            string raw = """
            }}} {{
            """;
        }
'''
        self.assertEqual(standards.oversized_methods(source(401, body=body))[0][2:], (2, 401))

    def test_conditional_branches(self):
        body = '#if WINDOWS\nif (a) {\n#elif LINUX\nif (b) {\n#else\nif (c) {\n#endif\n}\n'
        self.assertEqual(standards.oversized_methods(source(401, body=body))[0][2:], (2, 401))
        separate = '#if X\n' + source(401) + '#else\n' + source(399) + '#endif\n'
        self.assertEqual(len(standards.oversized_methods(separate)), 1)

    def test_do_not_count_properties_or_initializers(self):
        text = 'class C { int P { get {\n' + '\n' * 402 + '} }\n'
        text += 'object x = new Item() {\n' + '\n' * 402 + '}; }\n'
        self.assertEqual(standards.oversized_methods(text), [])

    def test_attributes_constructor_and_block_namespace(self):
        text = 'namespace Demo {\nclass Foo {\n[Entry]\npublic Foo() {\n' + '\n' * 399 + '}\n}\n}'
        self.assertEqual(standards.oversized_methods(text), [('Demo.Foo', 'publicFoo()', 4, 401)])
        self.assertEqual(standards.extract_top_level_types(text.splitlines()), [('Foo', 'class', False)])

    def test_existing_methods_can_only_shrink(self):
        base = source(402)
        for size in [400, 401, 402]:
            self.assertFalse(standards.function_violations('a.zan', source(size), base))
        for changed in [source(403), source(401, name='Other'), source(401, owner='Other')]:
            self.assertTrue(standards.function_violations('a.zan', changed, base))

    def test_index_contents_and_rename(self):
        for kind, size, expected in [('A', 400, 0), ('A', 401, 1), ('R', 401, 0), ('R', 403, 1)]:
            blobs = {':new.zan': source(size).encode(), 'HEAD:old.zan': source(402).encode()}
            def read(specs):
                return {s: blobs[s] for s in specs}
            with patch.object(standards, 'parse_staged_diff', return_value={}), \
                 patch.object(staged_files, 'staged_entries', return_value=[(kind, 'new.zan', 'old.zan')]), \
                 patch.object(staged_files, 'git_batch_read', side_effect=read), \
                 patch.object(gui_layer_rules, 'check_staged', return_value=[]), \
                 patch('builtins.open', side_effect=AssertionError('read working tree')), \
                 contextlib.redirect_stderr(io.StringIO()):
                self.assertEqual(standards.check_staged(), expected)


if __name__ == '__main__':
    unittest.main()
