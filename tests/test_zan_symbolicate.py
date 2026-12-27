#!/usr/bin/env python3
"""Unit tests for scripts/zan_symbolicate.py (Phase 1.4)."""

from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

REPO_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO_ROOT / "scripts"))
import zan_symbolicate as sym  # noqa: E402


class ZanSymbolicateTests(unittest.TestCase):
    def test_parse_hex_and_relative_offset(self) -> None:
        self.assertEqual(sym.parse_hex("0x104000000"), 0x104000000)
        self.assertEqual(sym.parse_hex("0x0"), 0)
        self.assertEqual(sym.compute_relative_offset(0x104001234, 0x104000000), 0x1234)
        self.assertEqual(sym.compute_relative_offset(0x1234, 0), 0x1234)

    def test_resolve_dsym_bundle(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            dsym = Path(tmp) / "app.dSYM"
            dwarf = dsym / "Contents" / "Resources" / "DWARF" / "app"
            dwarf.parent.mkdir(parents=True)
            dwarf.write_bytes(b"fake")
            self.assertEqual(sym.resolve_dsym_dwarf(dsym), dwarf)

    def test_load_json_and_text_crash(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            jp = Path(tmp) / "crash.json"
            payload = {
                "schema": "zan-crash-v1",
                "kind": "signal",
                "signal_name": "SIGSEGV",
                "image_base": "0x100000000",
                "frames": ["0x100001010", "0x100002020"],
            }
            jp.write_text(json.dumps(payload), encoding="utf-8")
            loaded = sym.load_crash_input(jp)
            self.assertEqual(loaded["image_base"], "0x100000000")
            self.assertEqual(len(loaded["frames"]), 2)

            tp = Path(tmp) / "crash.log"
            tp.write_text("backtrace:\n  # 0x100001010\n  # 0x100002020\n", encoding="utf-8")
            loaded_txt = sym.load_crash_input(tp)
            self.assertEqual(loaded_txt["frames"], ["0x100001010", "0x100002020"])

    def test_symbolicate_with_mocked_llvm_symbolizer(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            dbg = Path(tmp) / "app.debug"
            dbg.write_bytes(b"elf")
            fake_proc = mock.Mock(returncode=0, stdout="App_Main\n/src/main.zan:42:5\nCore_Run\n/src/core.zan:18:1\n")
            with mock.patch.object(sym, "find_symbolizer_tool", return_value=("llvm-symbolizer", "/usr/bin/llvm-symbolizer")):
                with mock.patch("subprocess.run", return_value=fake_proc) as run_mock:
                    out = sym.symbolicate_frames(
                        ["0x555555555234", "0x555555556100"],
                        dbg,
                        0x555555554000,
                    )
                    self.assertEqual(len(out), 2)
                    self.assertEqual(out[0]["offset"], "0x1234")
                    self.assertEqual(out[0]["function"], "App_Main")
                    self.assertEqual(out[0]["location"], "/src/main.zan:42:5")
                    self.assertEqual(out[1]["offset"], "0x2100")
                    self.assertIn("0x1234\n0x2100\n", run_mock.call_args.kwargs["input"])


if __name__ == "__main__":
    unittest.main()
