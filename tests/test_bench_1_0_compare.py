"""Benchmark protocol and CI reporting contracts. No external toolchains required."""
import sys
import unittest
import xml.etree.ElementTree as ET
from pathlib import Path
from unittest.mock import Mock, patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
import bench_1_0_compare as bench
from ci_ctest_summary import failure_summary


class BenchmarkTests(unittest.TestCase):
    def test_reject_invalid_responses(self):
        for status, body, closes in ((503, b'{"ok":true}', False), (200, b'{}', False),
                                     (200, b'{"ok":true}', True)):
            with self.subTest(status=status, body=body, closes=closes):
                conn = Mock()
                res = conn.getresponse.return_value
                res.status, res.read.return_value, res.will_close = status, body, closes
                with self.assertRaises(RuntimeError):
                    bench.request_json(conn)

    @patch.object(bench.subprocess, 'Popen')
    @patch.object(bench.http.client, 'HTTPConnection')
    def test_percentile_excludes_warmup(self, client, popen):
        server = popen.return_value.__enter__.return_value
        server.poll.return_value = None
        response = client.return_value.getresponse.return_value
        response.status, response.will_close = 200, False
        response.read.return_value = b'{"ok":true}'
        times = [0]
        for i in range(100, 0, -1):
            times.extend([times[-1], times[-1] + i * 1000000])
        times.append(times[-1])
        with patch.object(bench.time, 'perf_counter_ns', side_effect=times):
            stats = bench.measure_http('test', 100)
        self.assertEqual(stats['p99_ms'], 99)
        self.assertEqual(stats['qps'], round(100 / 5.05, 2))
        self.assertEqual(client.return_value.request.call_count, 130)
        client.return_value.connect.assert_called_once()
        client.return_value.close.assert_called_once()
        server.terminate.assert_called_once()
        server.wait.assert_called_once()

    @patch.object(bench.subprocess, 'Popen')
    @patch.object(bench.http.client, 'HTTPConnection')
    def test_failed_validation_reaps_server(self, client, popen):
        server = popen.return_value.__enter__.return_value
        server.poll.return_value = None
        client.return_value.getresponse.side_effect = TimeoutError()
        with self.assertRaises(TimeoutError):
            bench.measure_http('test', 100)
        client.return_value.close.assert_called_once()
        server.terminate.assert_called_once()
        server.wait.assert_called_once()

    def test_annotation_omits_output_and_escapes_names(self):
        suite = ET.fromstring('<testsuite><testcase name="good"/>'
                              '<testcase name="a%&#10;b"><failure>detail</failure></testcase>'
                              '<testcase name="c"><error/></testcase></testsuite>')
        self.assertEqual(failure_summary(suite), '::error title=CTest::2 failed tests. a%25%0Ab, c')
        self.assertEqual(failure_summary(ET.fromstring('<testsuite/>')), '')


if __name__ == '__main__':
    unittest.main()
