"""Protocol tests for self-host artifact comparison and source identity."""
from contextlib import redirect_stderr, redirect_stdout
import hashlib
import importlib.util
import io
import json
import os
import subprocess
from pathlib import Path
import tempfile
import unittest
from unittest import mock


ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location(
    "zanc2_fixedpoint", ROOT / "scripts/zanc2_fixedpoint.py")
FIXEDPOINT = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(FIXEDPOINT)


class FixedPointTests(unittest.TestCase):
    def setUp(self):
        scratch = ROOT / "_scratch"
        scratch.mkdir(exist_ok=True)
        self.temporary = tempfile.TemporaryDirectory(prefix="fixedpoint-", dir=scratch)
        self.addCleanup(self.temporary.cleanup)
        self.directory = Path(self.temporary.name)

    def test_large_difference_count_keeps_only_bounded_offsets(self):
        left = self.directory / "left.bin"
        right = self.directory / "right.bin"
        left.write_bytes(b"a" * (1024 * 1024))
        right.write_bytes(b"b" * (1024 * 1024))

        result = FIXEDPOINT.compare(str(left), str(right))

        self.assertEqual(result["verdict"], "DIFFERENT")
        self.assertEqual(result["differing_offset_count"], 1024 * 1024)
        self.assertEqual(result["differing_offsets"], list(range(64)))

    def test_length_difference_does_not_exceed_offset_limit(self):
        left = self.directory / "short.bin"
        right = self.directory / "long.bin"
        left.write_bytes(b"a" * 64)
        right.write_bytes(b"b" * 65)

        result = FIXEDPOINT.compare(str(left), str(right))

        self.assertEqual(result["differing_offset_count"], 65)
        self.assertEqual(result["differing_offsets"], list(range(64)))

    def test_sparse_offsets_and_length_sentinel_across_blocks(self):
        data = bytes(131073)
        other = bytearray(data + b"extra")
        for i in (65535, 65536, 131072):
            other[i] = 1
        self.assertEqual(FIXEDPOINT._differences(data, other), ([65535, 65536, 131072, -1], 4))
        self.assertEqual(FIXEDPOINT._differences(b"", data), ([-1], 1))

    def test_equal_normalized_hash_does_not_hide_raw_stamp_or_code_changes(self):
        a, b = self.directory / "a", self.directory / "b"
        image = bytearray(512)
        image[:2] = b"MZ"
        image[60] = 128
        image[128:132] = b"PE\0\0"
        a.write_bytes(image)
        for stamp, code in ((0, 0), (1, 0), (1, 1)):
            image[136], image[-1] = stamp, code
            b.write_bytes(image)
            result = FIXEDPOINT.compare(str(a), str(b))
            self.assertEqual(result["raw_equal"], stamp == 0)
            self.assertEqual(result["sha_b"], hashlib.sha256(image).hexdigest())
            self.assertEqual(result["verdict"], "DIFFERENT" if code else "IDENTICAL")
            self.assertEqual(result["differing_offsets"], [511] if code else [])
            image[136] = 0
            self.assertEqual(result["sha_b_normalized"], hashlib.sha256(image).hexdigest())

    def test_read_rejects_replaced_file(self):
        a, b = self.directory / "a", self.directory / "b"
        a.write_bytes(b"first")
        b.write_bytes(b"other")
        with mock.patch.object(FIXEDPOINT.os, "stat", return_value=b.stat()):
            with self.assertRaisesRegex(ValueError, "changed while reading"):
                FIXEDPOINT._read_stable(a)

    def run_chain(self, change=None, *, fail=False):
        root = self.directory
        for name in ("src/compiler/main.zan", "stdlib/lib.zan", "src/runtime/core.zan",
                     "src/accel/unit.zan", "assets/zan.ico", "gen2.exe", "core.obj"):
            path = root / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(b"first")
        (root / "gen1.exe").write_bytes(b"seed")
        (root / "sources.txt").write_bytes(b"# comment\ncompiler/main\n")
        report = root / "report.json"
        report.write_text('[{"verdict":"IDENTICAL"}]', encoding="utf-8")
        args = ["fixedpoint", "--gen1", str(root / "gen1.exe"), "--gen2", str(root / "gen2.exe"),
                "--runtime-obj", str(root / "core.obj"), "--sources", str(root / "sources.txt"),
                "--work", str(root / "work"), "--json", str(report)]
        caches = []

        def compile_generation(cmd, *, env, **kwargs):
            self.assertFalse(report.exists())
            self.assertEqual(cmd[1], str(root / "src/compiler/main.zan"))
            self.assertIn("--no-build-cache", cmd)
            self.assertEqual(env["ZAN_RUNTIME_SRC"], str(root / "src/runtime"))
            self.assertEqual(env["ZAN_ACCEL_SRC"], str(root / "src/accel"))
            cache = Path(env["ZAN_RUNTIME_CACHE_DIR"])
            self.assertNotIn(cache, caches)
            caches.append(cache)
            if change:
                change(root, len(caches))
            if not fail:
                Path(cmd[cmd.index("-o") + 1]).write_bytes(Path(cmd[0]).read_bytes())
            return subprocess.CompletedProcess(cmd, int(fail), "", "")

        errors = io.StringIO()
        with mock.patch.object(FIXEDPOINT, "ROOT", root), \
                mock.patch.object(FIXEDPOINT.sys, "argv", args), \
                mock.patch.object(subprocess, "run", side_effect=compile_generation), \
                redirect_stdout(io.StringIO()), redirect_stderr(errors):
            code = FIXEDPOINT.main()
        for cache in caches:
            self.assertFalse(cache.exists())
        if code == 2:
            self.assertFalse(report.exists())
        return code, errors.getvalue()

    def test_seed_gap_is_informational_and_snapshot_preserves_pair_order(self):
        self.assertEqual(self.run_chain(), (0, ""))
        records = json.loads((self.directory / "report.json").read_text(encoding="utf-8"))
        self.assertEqual([r["kind"] for r in records], ["chain", "chain", "stage-0-gap"])
        self.assertEqual([r["verdict"] for r in records], ["IDENTICAL", "IDENTICAL", "DIFFERENT"])
        self.assertGreaterEqual(records[0]["input_snapshot"]["files"], 8)
        self.assertEqual(len(records[0]["input_snapshot"]["sha256"]), 64)

    def test_changed_bytes_with_same_size_and_timestamp_invalidate_chain(self):
        def change(root, generation):
            if generation == 1:
                path = root / name
                stat = path.stat()
                path.write_bytes(b"other")
                os.utime(path, ns=(stat.st_atime_ns, stat.st_mtime_ns))

        for name in ("src/compiler/main.zan", "stdlib/lib.zan", "src/runtime/core.zan",
                     "src/accel/unit.zan", "core.obj"):
            with self.subTest(name=name):
                code, error = self.run_chain(change)
                self.assertEqual(code, 2)
                self.assertIn("inputs changed", error)
                self.assertIn(Path(name).name, error)

    def test_manifest_change_invalidates_chain_even_with_same_sources(self):
        def change(root, generation):
            (root / "sources.txt").write_bytes(b"compiler/main\n")
        code, error = self.run_chain(change)
        self.assertEqual(code, 2)
        self.assertIn("sources.txt", error)

    def test_added_source_invalidates_chain(self):
        def change(root, generation):
            (root / "stdlib/added.zan").write_bytes(b"new")
        code, error = self.run_chain(change)
        self.assertEqual(code, 2)
        self.assertIn("added.zan", error)

    def test_read_denied_invalidates_old_pass(self):
        with mock.patch.object(FIXEDPOINT, "_read_stable", side_effect=PermissionError("busy")):
            code, error = self.run_chain()
        self.assertEqual(code, 2)
        self.assertIn("busy", error)

    def test_intermediate_compiler_replacement_breaks_chain(self):
        def change(root, generation):
            if generation == 2:
                (root / "work/gen3.exe").write_bytes(b"other")
        code, error = self.run_chain(change)
        self.assertEqual(code, 2)
        self.assertIn("changed between generations", error)

    def test_failed_chain_removes_stale_json_report(self):
        code, error = self.run_chain(fail=True)
        self.assertEqual(code, 2)
        self.assertIn("build failed", error)

    def test_failed_report_write_leaves_no_partial_file(self):
        def fail_write(value, stream, **kwargs):
            stream.write("[")
            raise OSError("write interrupted")
        with mock.patch.object(json, "dump", side_effect=fail_write):
            code, error = self.run_chain()
        self.assertEqual(code, 2)
        self.assertIn("write interrupted", error)
        self.assertEqual(list(self.directory.glob("tmp*")), [])

    def test_compare_returns_one_for_real_difference_and_protects_inputs(self):
        a, b = self.directory / "left", self.directory / "right"
        a.write_bytes(b"a")
        b.write_bytes(b"b")
        report = self.directory / "results/report.json"
        args = ["fixedpoint", "--a", str(a), "--b", str(b), "--json", str(report)]
        with mock.patch.object(FIXEDPOINT.sys, "argv", args), \
                redirect_stdout(io.StringIO()), redirect_stderr(io.StringIO()):
            self.assertEqual(FIXEDPOINT.main(), 1)
            self.assertEqual(json.loads(report.read_text())[0]["verdict"], "DIFFERENT")
            b.unlink()
            self.assertEqual(FIXEDPOINT.main(), 2)
            self.assertFalse(report.exists())
            args[-1] = str(a)
            self.assertEqual(FIXEDPOINT.main(), 2)
            self.assertEqual(a.read_bytes(), b"a")


if __name__ == "__main__":
    unittest.main()
