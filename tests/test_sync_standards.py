"""Mirror safety and completeness tests, isolated from the user's installed skills."""
import contextlib
import io
from pathlib import Path
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import sync_standards as sync


class SyncStandardsTest(unittest.TestCase):
    def setUp(self):
        probe = ROOT / "build/_probe"
        probe.mkdir(parents=True, exist_ok=True)
        tmp = tempfile.TemporaryDirectory(dir=probe)
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name) / "repo"
        self.source = self.root / ".agents/skills"
        self.sdk = self.root / "tools/ai_pack/skills"
        self.installed = self.root.parent / "global"
        for name in sync.STANDARDS:
            self.write(self.root / "docs/standards" / name, "standard")
        self.write(self.source / "SKILLS_GOVERNANCE.md",
                   "| gui | GUI | 是 |\n| local | Workspace | 否（仅工作区） |\n")
        for name in ("gui", "local"):
            self.write(self.source / name / "SKILL.md", f"---\nname: {name}\ndescription: Example\n---\n")
        self.write(self.source / "gui/references/layout.md", "layout")
        self.output = io.StringIO()

    def write(self, path, data):
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(data, encoding="utf-8")

    def run_sync(self, check):
        with contextlib.redirect_stdout(self.output), contextlib.redirect_stderr(self.output):
            return sync.synchronize(self.root, self.installed, check)

    def test_missing_sdk_and_global_are_compared_to_source(self):
        self.assertEqual(self.run_sync(True), 1)
        self.assertFalse(self.sdk.exists())
        self.assertFalse(self.installed.exists())
        self.assertEqual(self.run_sync(False), 0)
        self.assertEqual(self.run_sync(True), 0)
        self.assertFalse((self.installed / "local").exists())
        rel = "gui/references/layout.md"
        self.write(self.source / rel, "new")
        self.assertEqual(self.run_sync(True), 1)
        self.assertIn(str(self.installed / rel), self.output.getvalue())
        self.assertEqual((self.sdk / rel).read_text(), "layout")

    def test_retired_file_is_reported_but_not_copied_or_deleted(self):
        self.write(self.sdk / "gui/stale.md", "review")
        self.write(self.installed / "gui/custom.md", "user")
        self.assertEqual(self.run_sync(False), 1)
        self.assertEqual(self.run_sync(True), 1)
        self.assertFalse((self.installed / "gui/stale.md").exists())
        self.assertEqual((self.sdk / "gui/stale.md").read_text(), "review")
        self.assertEqual((self.installed / "gui/custom.md").read_text(), "user")

    def test_broken_reference_stops_before_writes(self):
        for target in ("../../local/SKILL.md", "missing.md"):
            self.write(self.source / "gui/references/layout.md", f"[link]({target})")
            with self.assertRaisesRegex(ValueError, "not published"):
                self.run_sync(False)
            self.assertFalse(self.sdk.exists())

    def test_unknown_skill_requires_explicit_catalog_entry(self):
        self.write(self.source / "new/SKILL.md", "---\nname: new\n---\n")
        with self.assertRaisesRegex(ValueError, "directories"):
            self.run_sync(False)

    def test_invalid_header_fails_before_sync(self):
        for header in ("name: local\ndescription: Example", "name: gui\ndescription: "):
            self.write(self.source / "gui/SKILL.md", f"---\n{header}\n---\n")
            with self.assertRaisesRegex(ValueError, "skill (name|description)"):
                self.run_sync(False)
            self.assertFalse(self.sdk.exists())

    def test_missing_standard_fails_before_sync(self):
        (self.root / "docs/standards" / sync.STANDARDS[0]).unlink()
        with self.assertRaisesRegex(ValueError, "missing canonical"):
            self.run_sync(False)
        self.assertFalse(self.installed.exists())


if __name__ == "__main__":
    unittest.main()
