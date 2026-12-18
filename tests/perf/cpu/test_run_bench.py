"""Regression coverage for the cross-language benchmark driver, no compiler required."""
import contextlib
import io
import os
import sys
import unittest
from unittest import mock

import run_bench


class BenchTests(unittest.TestCase):
    def invoke(self, results):
        calls = []

        def run(cmd, size):
            calls.append(cmd[0])
            return 1., 2., 0.5, next(results)

        args = ['run_bench.py', '--lang', 'c', '--lang', 'zan', '--bench', 'nbody', '--runs', '2']
        with contextlib.ExitStack() as stack:
            stack.enter_context(mock.patch.object(sys, 'argv', args))
            stack.enter_context(mock.patch.object(run_bench, 'toolchains', return_value={'c': 'cc', 'zan': 'zanc'}))
            stack.enter_context(mock.patch.object(run_bench, 'build', side_effect=lambda b, lang, tool: [lang]))
            stack.enter_context(mock.patch.object(run_bench, 'run_once', side_effect=run))
            stack.enter_context(mock.patch.object(run_bench, 'version', return_value='test'))
            stack.enter_context(contextlib.redirect_stdout(io.StringIO()))
            stack.enter_context(contextlib.redirect_stderr(io.StringIO()))
            return run_bench.main(), calls

    def test_rotates_order(self):
        self.assertEqual(self.invoke(iter(['ok'] * 4)), (0, ['c', 'zan', 'zan', 'c']))

    def test_first_mismatch_is_fatal(self):
        self.assertEqual(self.invoke(iter(['ok', 'bad', 'ok', 'ok'])), (1, ['c', 'zan']))

    def test_empty_output_is_fatal(self):
        self.assertEqual(self.invoke(iter(['\n'])), (1, ['c']))

    @unittest.skipUnless(os.name == 'nt', 'Windows process counters')
    def test_short_process(self):
        _, peak, cpu, text = run_bench.run_once([sys.executable, '-c', 'print(42)'], 1)
        self.assertGreater(peak, 0)
        self.assertGreaterEqual(cpu, 0)
        self.assertEqual(text, '42\n')


if __name__ == '__main__':
    unittest.main()
