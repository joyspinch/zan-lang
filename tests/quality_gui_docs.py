"""Compile the desktop quickstart and verify SDK guidance against the locked GUI."""
import argparse
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from restore_sdk_packages import digest

GUI = ROOT / ".agents/skills/gui-design"
QUICKSTART = ROOT / "docs/guides/QUICKSTART_GUI_5MIN.md"


def code(path, language):
    blocks = re.findall(r"^```" + language + r"\n(.*?)^```$", path.read_text(encoding="utf-8"), re.M | re.S)
    if len(blocks) != 1:
        raise ValueError(f"Expected one {language} example in {path}, got {len(blocks)}")
    return blocks[0]


def locked_source(repo, work):
    lock = json.loads((ROOT / "tools/sdk_packages/zan.lock").read_text(encoding="utf-8"))
    package = next(item for item in lock["packages"] if item["name"] == "Zan.Gui")
    rev = package["gitCommit"]
    if not re.fullmatch("[a-f0-9]{40}", rev):
        raise ValueError("Expected a complete Zan.Gui commit id")
    archive = work / "gui.zip"
    subprocess.run(["git", "-C", repo, "archive", "--format=zip", "-0", "-o", archive, rev], check=True)
    gui = work / "zan-gui"
    with zipfile.ZipFile(archive) as bundle:
        bundle.extractall(gui)
    actual = digest(gui)
    if actual != package["integrity"]:
        raise ValueError(f"Zan.Gui {rev} archive digest {actual} differs from lock {package['integrity']}")
    print(f"PASS Zan.Gui {rev[:8]} archive integrity", flush=True)
    return gui


def metrics(path):
    rows = re.findall(r"^\| (xs|sm|md|lg) \| ([\d |]+)\|$", path.read_text(encoding="utf-8"), re.M)
    values = {size: tuple(int(n) for n in data.split("|")) for size, data in rows}
    if len(rows) != 4 or list(values) != ["xs", "sm", "md", "lg"] or any(len(row) != 5 for row in values.values()):
        raise ValueError(f"Missing or malformed control size table: {path}")
    return values


def check_references(gui):
    docs = [*GUI.rglob("*.md"), GUI.parent / "zan-debugging/references/gui-rendering.md"]
    refs = set()
    for doc in docs:
        body = doc.read_text(encoding="utf-8")
        paths = re.findall(r"`((?:tests|src/Zan/Gui|tools/gui_gen|examples/demo)/[\w./-]+\.(?:zan|css|html))`", body)
        if doc.name != "chart-engine.md":
            internal = re.findall(r"`((?:Core|Components|Gpu|Overlay|Runtime|Render|Themes|Widgets)/[\w/-]+\.zan)`", body)
            paths.extend("src/Zan/Gui/" + name for name in internal)
        if doc.name == "gui-verification.md":
            paths.extend("tests/" + name for name in re.findall(r"`(\w+Test\.zan)`", body))
        for path in paths:
            if not (gui / path).is_file():
                raise ValueError(f"{doc}: missing locked Zan.Gui file {path}")
            refs.add(path)
    print(f"PASS {len(refs)} distinct GUI package references", flush=True)


def expectations(gui):
    values = metrics(GUI / "SKILL.md")
    if values != metrics(gui / "docs/COMPONENTS.md"):
        raise ValueError("Control size table differs between gui-design and the locked package")
    materials = (GUI / "references/skin-materials.md").read_text(encoding="utf-8")
    entries = re.findall(r"^\| `([a-z]+)` \| ([^|]+) \|", materials, re.M)
    if not entries or len(dict(entries)) != len(entries):
        raise ValueError("Missing or duplicate theme keys")
    checks = [f'if (keys.Length != {len(entries)} || names.Length != keys.Length) {{ return false; }}']
    for i, (key, name) in enumerate(entries):
        checks.append(f'if (keys[{i}] != "{key}" || names[{i}] != {json.dumps(name, ensure_ascii=False)}) {{ return false; }}')
    for size, row in values.items():
        checks.append(f'if (!Size(th, "{size}", {", ".join(map(str, row))})) {{ return false; }}')
    return "\n        ".join(checks)


# The app remains outside the package namespace. Only the test driver can see internal metrics.
DRIVER = """
using System;
using Zan.Gui;
using Zan.Gui.Core;
using Zan.Gui.Core.Layout;
using Sample;

namespace Zan.Gui.Tests;

public static class GuideCheck {
    static bool Size(Theme th, string size, int h, int fs, int inset, int icon, int gap) {
        Node n = new Node(NodeKind.Button);
        n.LayoutTheme = th;
        n.Size = size;
        return th.ResolveControlH(size) == h && ControlMetrics.Font(n, th, 100) == fs
            && ControlMetrics.Inset(n, false, 100) == inset && ControlMetrics.Inset(n, true, 100) == inset
            && ControlMetrics.Icon(n, 100) == icon && ControlMetrics.IconGap(n, 100) == gap;
    }

    static bool Verify(Theme th, string[] keys, string[] names) {
        EXPECTATIONS
        return true;
    }

    public static int Main() {
        string[] keys = BuiltinThemes.Keys();
        string[] names = BuiltinThemes.Names();
        for (int i = 0; i < keys.Length; i++) {
            Theme? t = BuiltinThemes.Resolve(keys[i]);
            if (t == null || !Verify(t, keys, names)) { Console.WriteLine("FAIL documented metrics or palette " + keys[i]); return 1; }
        }
        if (keys.Length == 0) { return 1; }
        MainWindow w = new MainWindow();
        w.PrepareGuide();
        Node? button = w.ById("confirm");
        Node? label = w.ById("status");
        if (button == null || label == null || label.Text != "待确认") { return 2; }
        NodeStyle? style = button.Style;
        Theme? gold = BuiltinThemes.Resolve("qijin");
        if (style == null || gold == null || style.FlowBorderMs != 6200
            || style.FlowBorderMs != gold.FlowBorderMs || style.FlowBorderA != gold.FlowBorderA
            || style.FlowBorderB != gold.FlowBorderB) {
            Console.WriteLine("FAIL quickstart button border style");
            return 5;
        }
        Action? click = button.OnClick;
        if (click == null) { return 3; }
        click();
        bool ok = label.Text == "已确认" && w.Status == label.Text;
        w.ReleaseTree();
        if (!ok) { return 4; }
        Console.WriteLine("PASS documented sizes, theme directory, local gilding and generated confirmation binding");
        return 0;
    }
}
"""


def verify(repo, compiler, work):
    gui = locked_source(repo, work)
    check_references(gui)
    view = GUI / "references/html-window.md"
    for lang in ("zan", "html"):
        if code(QUICKSTART, lang) != code(view, lang):
            raise ValueError(f"{lang} snippets diverged in {view} and {QUICKSTART}")
    app = work / "MainWindow.zan"
    app.write_text(code(view, "zan"), encoding="utf-8")
    (work / "MainWindow.html").write_text(code(view, "html"), encoding="utf-8")
    (work / "styles.css").write_text(code(QUICKSTART, "css"), encoding="utf-8")
    options = ["--auto-stdlib", "--pkg-dir", gui, "--strict-null", "--arc-guard", "--check-leaks"]
    suffix = ".exe" if os.name == "nt" else ""
    subprocess.run([compiler, app, *options, "-o", work / ("guide" + suffix)], cwd=work, check=True, timeout=180)
    driver = work / "GuideCheck.zan"
    driver.write_text(DRIVER.replace("EXPECTATIONS", expectations(gui)), encoding="utf-8")
    with app.open("a", encoding="utf-8") as out:
        out.write("\npublic partial class MainWindow { public void PrepareGuide() { this.BuildGeneratedView(); this.SyncGeneratedState(); } }\n")
    binary = work / ("verify" + suffix)
    subprocess.run([compiler, app, *options, driver, "-o", binary], cwd=work, check=True, timeout=180)
    subprocess.run([binary], cwd=work, check=True, timeout=30)

    # Compile the alternate view without the test partial class or the quickstart CSS.
    layout = work / "layout"
    layout.mkdir()
    sample = layout / app.name
    sample.write_text(code(view, "zan"), encoding="utf-8")
    template = GUI / "references/screenshot-restore.md"
    sample.with_suffix(".html").write_text(code(template, "html"), encoding="utf-8")
    subprocess.run([compiler, sample, *options, "-o", layout / ("panel" + suffix)],
                   cwd=layout, check=True, timeout=180)
    print("PASS screenshot layout template compilation")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo", type=Path, default=ROOT.parent / "zan-packages-split/zan-gui")
    parser.add_argument("--zanc", type=Path, default=ROOT / "build" / ("zanc.exe" if os.name == "nt" else "zanc"))
    args = parser.parse_args()
    probe = ROOT / "build/_probe"
    probe.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="gui-guide-", dir=probe) as work:
        verify(args.repo.resolve(), args.zanc.resolve(), Path(work))
