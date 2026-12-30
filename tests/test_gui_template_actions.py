"""Compile and invoke GUI template event handlers on the generated project."""
from pathlib import Path
import os
import re
import runpy
import subprocess
import tempfile
import unittest


ROOT = Path(__file__).resolve().parents[1]
RUNNER = ROOT / "scripts/test_all_templates.py"

CASES = {
    "empty": """
        Node row = root.Children[2];
        Node button = row.Children[1];
        Action<string>? change = row.Children[0].OnChange;
        Action? click = button.OnClick;
        if (change == null || click == null || !IconCatalog.Has(button.Icon)) { return 2; }
        change("Zan");
        click();
        click();
        if (!root.Children[1].Text.Contains("Zan") || !root.Children[1].Text.Contains("2")) { return 3; }
    """,
    "tabform": """
        Node form = root.Children[1];
        Action<int>? select = root.Children[0].OnSelect;
        if (select == null || !form.Children[1].Visible || form.Children[3].Visible) { return 2; }
        select(1);
        if (form.Children[1].Visible || !form.Children[3].Visible || !form.Children[4].Visible) { return 3; }
        select(0);
        if (!form.Children[1].Visible || form.Children[3].Visible) { return 4; }
    """,
    "wechat": """
        Node list = root.Children[1].Children[1];
        Action<int>? select = root.Children[0].OnSelect;
        if (select == null || list.Items.Count == 0) { return 2; }
        Node input = root.Children[1].Children[2].Children[0];
        Action<string>? change = input.OnChange;
        Action? send = input.OnSubmit;
        if (change == null || send == null) { return 5; }
        change("未发送草稿");
        list.Items.Add("chat-0");
        select(1);
        if (input.Text != "") { return 6; }
        change("仅限第二个会话");
        send();
        if (!list.Items[list.Items.Count - 1].Contains("仅限第二个会话") || input.Text != "") { return 7; }
        if (list.Items.Contains("chat-0")) { return 3; }
        list.Items.Add("chat-1");
        select(0);
        if (!list.Items.Contains("chat-0") || list.Items.Contains("chat-1")) { return 4; }
        if (input.Text != "未发送草稿") { return 8; }
    """,
    "toolbar": """
        Node edit = root.Children[1];
        Action? fresh = root.Children[0].Children[0].OnClick;
        Action<string>? change = edit.OnChange;
        if (fresh == null || change == null) { return 2; }
        edit.ScrollX = 15;
        edit.UndoText = "旧文档";
        fresh();
        if (edit.Text != "" || edit.ScrollX != 0 || edit.UndoText != "") { return 3; }
        edit.Text = "草稿";
        change(edit.Text);
        fresh();
        if (edit.Text != "草稿" || !root.Children[2].Text.Contains("尚未保存")) { return 4; }
        Layer.CloseAll(this);
    """,
    "components": """
        Node controls = root.Children[1];
        Action<int>? slide = controls.Children[1].OnSelect;
        Action<bool>? toggle = controls.Children[0].Children[0].OnToggle;
        if (slide == null || toggle == null) { return 2; }
        slide(82);
        if (controls.Children[2].Value != 82 || !root.Children[3].Text.Contains("82%")) { return 3; }
        toggle(false);
        if (!root.Children[3].Text.Contains("已关闭")) { return 4; }
    """,
    "dashboard": """
        Action? sample = root.Children[0].Children[1].OnClick;
        Action? palette = root.Children[0].Children[2].OnClick;
        if (sample == null || palette == null) { return 2; }
        sample();
        if (!root.Children[3].Text.Contains("已采样 1 次")) { return 3; }
        palette();
        if (!root.Children[3].Text.Contains("macarons")) { return 4; }
        root.Layout(0, 0, 800, 540, 100);
        if (root.Children[1].Children[0].Children[1].Style!.FontSize != 14) { return 5; }
        root.Layout(0, 0, 1280, 800, 100);
        if (root.Children[1].Children[0].Children[1].Style!.FontSize != 20) { return 6; }
    """,
    "hmi": """
        Node bar = root.Children[1];
        Action? step = bar.Children[0].OnClick;
        Action? toggle = bar.Children[1].OnClick;
        Action? ack = bar.Children[2].OnClick;
        if (step == null || toggle == null || ack == null) { return 2; }
        toggle();
        step();
        if (bar.Children[1].Text != "启动" || this.plant.Flow.Raw() != 0) { return 3; }
        toggle();
        step();
        if (bar.Children[1].Text != "停机" || this.plant.Flow.Raw() <= 0) { return 4; }
        for (int i = 0; i < 60; i = i + 1) { step(); }
        ack();
        if (this.alarms.UnackedCount() != 0) { return 5; }
    """,
    "html-responsive": """
        Action? refresh = root.Children[0].Children[1].OnClick;
        if (refresh == null || root.Children[1].Items.Count != 80) { return 2; }
        string first = root.Children[1].Items[0];
        refresh();
        if (root.Children[1].Items.Count != 80 || first == root.Children[1].Items[0]) { return 3; }
    """,
    "ribbon": """
        Action<int>? select = root.Children[0].OnSelect;
        if (select == null) { return 2; }
        select(1001);
        if (root.Children[2].Text != "视图") { return 3; }
        select(1000);
        if (root.Children[2].Text != "编辑") { return 4; }
    """,
    "sidebar": """
        Node main = root.Children[1];
        Node tools = main.Children[1];
        Action? add = tools.Children[2].OnClick;
        Action? undo = tools.Children[3].OnClick;
        Action? redo = tools.Children[4].OnClick;
        if (add == null || undo == null || redo == null) { return 2; }
        int size = this.gridModel.Rows.Count;
        add();
        if (this.gridModel.Rows.Count != size + 1) { return 3; }
        undo();
        if (this.gridModel.Rows.Count != size) { return 4; }
        redo();
        if (this.gridModel.Rows.Count != size + 1) { return 5; }
    """,
    "flow-standard": """
        Node cards = root.Children[1];
        if (cards.Children.Count != 6) { return 2; }
        for (int i = 0; i < cards.Children.Count; i = i + 1) {
            Action? show = cards.Children[i].Children[1].OnClick;
            if (show == null) { return 3; }
            show();
            Layer.CloseAll(this);
        }
    """,
    "canvas-local": """
        LocalCanvasWidget canvas = new LocalCanvasWidget();
        canvas.OnMouseMove(135, 78, 600, 480, false, 0);
        canvas.OnClick(135, 78, 600, 480);
        if (canvas.hoverX != 135 || canvas.hoverY != 78 || canvas.clicks != 1) { return 2; }
    """,
    "watch": """
        WatchFaceWidget clock = new WatchFaceWidget();
        if (!clock.OnTick(59000L, 1000) || clock.seconds != 59) { return 2; }
        if (!clock.OnTick(60000L, 1000) || clock.seconds != 0) { return 3; }
        if (clock.OnTick(60400L, 400)) { return 4; }
    """,
    "hud-anchor": """
        if (root.Children[0].Widget == null || root.Children[0].W != root.W || root.Children[0].H != root.H) { return 2; }
    """,
    "workbench": """
        if (this.gridModel.Rows.Count != 2) { return 2; }
        Node body = root.Children[1];
        if (body.Children[0].Items.Count != 3 || body.Children[1].Widget == null) { return 3; }
        if (body.Children[0].X + body.Children[0].W > body.Children[1].X) { return 4; }
    """,
    "free": """
        FreeBoardWidget card = new FreeBoardWidget();
        card.OnMouseDown(100, 100, 600, 400, 0, 0);
        card.OnMouseMove(990, 555, 600, 400, true, 0);
        if (card.cardX != 400 || card.cardY != 290) { return 2; }
        card.ClampPosition(450, 300);
        if (card.cardX != 250 || card.cardY != 190) { return 3; }
        card.OnMouseMove(-100, -200, 450, 300, true, 0);
        if (card.cardX != 0 || card.cardY != 0) { return 4; }
    """,
}

PROBE = """
using System;
using Zan.Gui;
using Zan.Gui.Core;
using Zan.Gui.Render;
using Zan.Gui.Overlay;
public class TemplateActions : TplProbe {
    public static int Main() {
        TemplateActions window = new TemplateActions();
        return window.Check();
    }
    public int Check() {
        this.BuildGeneratedView();
        Node? root = this.RootNode;
        if (root == null) { return 1; }
        int[] scales = new int[] { 100, 125, 150, 200 };
        for (int i = 0; i < scales.Length; i = i + 1) {
            int dpi = scales[i];
            root.Layout(0, 0, 8 * dpi, 6 * dpi, dpi);
            if (root.W != 8 * dpi || root.H != 6 * dpi) { return 10; }
        }
        ACTIONS
        return 0;
    }
}
"""


SCENES = """
using System;
using Zan.Game.Foundation.Gui;
using Zan.Game.Kit;
public class SceneChecks {
    public static int Main() {
        DemoState state = new DemoState();
        SceneRouter router = SceneRouter.Create("test", 1280, 720);
        PlayScene play = new PlayScene(state);
        router.Register("menu", new MenuScene(state));
        router.Register("play", play);
        router.Register("over", new OverScene(state));
        router.Go("menu");
        router.ApplyPending();
        router.Event(router.Host(), 2, 0);
        router.ApplyPending();
        if (router.CurrentName() != "play") { return 1; }
        router.Host().mouseX = 640;
        play.bx = 640.0;
        play.by = 665.0;
        play.Update(16);
        if (play.vy >= 0.0 || state.score != 1) { return 2; }
        play.Event(4, 32);
        double paused = play.by;
        play.Update(16);
        if (!state.paused || play.by != paused) { return 3; }
        play.Event(4, 32);
        play.by = 755.0;
        play.vy = 320.0;
        play.Update(16);
        router.ApplyPending();
        if (router.CurrentName() != "over" || state.rounds != 1 || state.best != 1) { return 4; }
        router.Event(router.Host(), 2, 0);
        router.ApplyPending();
        if (router.CurrentName() != "play" || state.score != 0 || play.by != 200.0) { return 5; }
        play.Event(4, 27);
        router.ApplyPending();
        if (router.CurrentName() != "menu") { return 6; }
        return 0;
    }
}
"""


class GuiTemplateActions(unittest.TestCase):
    def test_handlers(self):
        runner = runpy.run_path(str(RUNNER))
        probes = ROOT / "build/_probe"
        probes.mkdir(exist_ok=True)
        icons = set()
        for manifest in (ROOT / "templates/gui").glob("*/template.manifest"):
            icons.add(runner["manifest_value"](manifest.read_text(encoding="utf-8"), "icon"))
            for source in (manifest.parent / "src").rglob("*.zan"):
                text = source.read_text(encoding="utf-8")
                icons.update(re.findall(r'[.]Icon = "([^"]+)"', text))
                icons.update(re.findall(r'ribbon[.]Items[.]Add[(]"[0-9]:[^:]+:([^:]+):', text))
        for name, actions in list(CASES.items()) + [("scene-router", SCENES)]:
            if name == "empty":
                actions += "".join(
                    f'\n        if (!IconCatalog.Has("{icon}")) {{ Console.WriteLine("{icon}"); return 5; }}'
                    for icon in sorted(icons)
                )
            with self.subTest(name=name), tempfile.TemporaryDirectory(dir=probes) as tmp:
                project = Path(tmp) / "app"
                runner["scaffold"](ROOT / "templates/gui" / ("gui-" + name), project, True)
                self.assertFalse((project / ".zan-cache").exists())
                source = project / ("src/main.zan" if name == "scene-router" else "src/TplProbe.zan")
                body = source.read_text(encoding="utf-8")
                self.assertIn("static void Main()", body)
                source.write_text(body.replace("static void Main()", "static void DemoMain()"), encoding="utf-8")
                probe = project / "TemplateActions.zan"
                program = SCENES if name == "scene-router" else PROBE.replace("ACTIONS", actions)
                probe.write_text(program, encoding="utf-8")
                cmd, exe = runner["build_command"]((project / "zan.proj").read_text(), str(project))
                compiler = ROOT / "build" / ("zanc.exe" if os.name == "nt" else "zanc")
                cmd[0] = str(compiler)
                cmd.insert(1, str(probe))
                compilation = subprocess.run(cmd, cwd=project, capture_output=True, text=True, timeout=120)
                self.assertEqual(compilation.returncode, 0, compilation.stdout + compilation.stderr)
                subprocess.run([exe], cwd=project, check=True, timeout=20)


if __name__ == "__main__":
    unittest.main()
