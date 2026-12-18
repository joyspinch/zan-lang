"""Exercise the compiled Zan Charts gallery through its normal Form input loop."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import tempfile
import time


ROOT = Path(__file__).resolve().parents[2]
EXE = ROOT / "build/charts_test.exe"


def drive(work, commands, *args):
    script = work / "gallery.ui"
    script.write_text(commands + "\nquit\n", encoding="utf-8")
    env = dict(os.environ, ZAN_UI_SCRIPT=str(script), ZAN_UI_OUT=str(work))
    subprocess.run([str(EXE), *args], cwd=work, env=env, timeout=35, check=True)
    log = (work / "results.log").read_text(encoding="utf-8")
    assert "DONE pass=0 fail=0 command_errors=0" in log, log


def nodes(node):
    yield node
    for child in node["kids"]:
        yield from nodes(child)


def tree(work, tag):
    doc = json.loads((work / f"{tag}.json").read_text(encoding="utf-8-sig"))
    assert doc["root"] and doc["inputTargets"], "gallery has no input root"
    return list(nodes(doc["root"]))


def center(node):
    assert node["w"] > 0 and node["h"] > 0, node
    return f'{node["x"] + node["w"] // 2} {node["y"] + node["h"] // 2}'


def run(work):
    # Resolve physical coordinates from the actual layout, including native title bar and DPI.
    drive(work, "wait 900\nredraw full\ndump tree initial.json")
    initial = tree(work, "initial")
    rows = [n for n in initial if n["kind"] == "ListItem"]
    assert 3 <= len(rows) < 100, len(rows)
    radios = [n for n in initial if n["kind"] == "RadioButton"]
    assert len(radios) == 6, radios
    area = next(n for n in initial if n["kind"] == "ChartView")
    rect = " ".join(str(area[k]) for k in ("x", "y", "w", "h"))
    combo = center(next(row for row in rows if row["text"] == "双轴图 · 销量与退货率"))
    first = center(next(row for row in rows if row["text"] == "折线图 · 订单趋势"))
    drive(work, f"""wait 900
click {combo}
wait 900
redraw full
dump tree selected.json
dump pixels selected.zpx {rect}
click {center(radios[3])}
wait 500
redraw full
dump pixels skin.zpx {rect}
click {center(radios[0])}
wait 500
redraw full
dump tree english.json
scroll {first} -120
wait 500
click {first}
wait 700
redraw full
dump tree scrolled.json""")

    def heading(tag):
        return next(n["text"] for n in tree(work, tag)
                    if n["kind"] == "Label" and "·" in n["text"])

    assert "line-simple" in heading("initial")
    assert "mix-line-bar" in heading("selected")
    assert "Sales and returns" in heading("english")
    assert "mix-line-bar" not in heading("scrolled")
    assert next(r['y'] for r in tree(work, 'scrolled') if r['kind'] == 'ListItem') != rows[0]['y'] or not any(
        r['kind'] == 'ListItem' and r['text'] == 'Trends' for r in tree(work, 'scrolled'))
    before = (work / "selected.zpx").read_bytes()
    after = (work / "skin.zpx").read_bytes()
    assert before[:4] == b"ZPX1" and len(before) == len(after) and before != after, "skin did not repaint the plot"

    # Tabs occupy a second toolbar. Use the actual chart area for these screens.
    drive(work, "wait 900\nredraw full\ndump tree layout.json", "intraday-breaks-1")
    area = next(n for n in tree(work, "layout") if n["kind"] == "ChartView")
    rect = " ".join(str(area[k]) for k in ("x", "y", "w", "h"))
    # An hour on a time axis is 3,600,000 milliseconds. Treating it as a
    # point count locked the multi-day demo at full width. Park the cursor
    # outside the chart before each capture to exclude tooltip changes.
    x = area["x"] + area["w"] // 2
    y = area["y"] + area["h"] * 3 // 10
    drive(work, f"""wait 1200
move 10 10
wait 300
redraw full
dump pixels full.zpx {rect}
scroll {x} {y} 120
wait 550
move 10 10
wait 200
redraw full
dump pixels zoom.zpx {rect}""", "intraday-breaks-1")
    full = (work / "full.zpx").read_bytes()
    zoom = (work / "zoom.zpx").read_bytes()
    assert full[:4] == b"ZPX1" and len(full) == len(zoom)
    assert sum(a != b for a, b in zip(full[24::16], zoom[24::16])) > 500, "intraday zoom locked"

    # A deep link must scroll the selected row into view even before the first native resize.
    x = area["x"] + area["w"] * 55 // 100
    y = area["y"] + area["h"] * 40 // 100
    drive(work, f"""wait 1500
move 10 10
wait 350
redraw full
dump tree pie.json
dump pixels pie.zpx {rect}
move {x} {y}
wait 400
redraw full
dump pixels hover.zpx {rect}""", "pie-simple")
    pie = tree(work, "pie")
    nav = next(n for n in pie if n["kind"] == "ListView")
    row = next(n for n in pie if n["kind"] == "ListItem" and n["text"] == "饼图 · 访客来源")
    assert nav["y"] <= row["y"] and row["y"] + row["h"] <= nav["y"] + nav["h"]
    assert (work / "pie.zpx").read_bytes() != (work / "hover.zpx").read_bytes(), "missing pie hover feedback"

    # All three pies have the same local center. Each must respond in its own column.
    drive(work, "wait 1000\nredraw full\ndump tree columns.json", "pie-alignTo")
    chart = next(n for n in tree(work, "columns") if n["kind"] == "ChartView")
    column_rect = " ".join(str(chart[k]) for k in ("x", "y", "w", "h"))
    commands = ["wait 1500", "move 10 10", "wait 350", "redraw full", f"dump pixels columns.zpx {column_rect}"]
    for i in range(3):
        x = chart["x"] + chart["w"] * (2 * i + 1) // 6 + chart["w"] // 40
        y = chart["y"] + chart["h"] // 2
        commands.extend([f"move {x} {y}", "wait 500", "redraw full", f"dump pixels column{i}.zpx {column_rect}"])
    drive(work, "\n".join(commands), "pie-alignTo")
    frames = [(work / "columns.zpx").read_bytes()]
    frames.extend((work / f"column{i}.zpx").read_bytes() for i in range(3))
    assert len(set(frames)) == 4, "overlapping or inactive pie columns"

    # A retained deep link must open the corresponding curated entry or tab.
    for alias, target in {
        'Basic Line Chart': 'line-simple',
        'area-stack': 'area-stack-gradient',
        'dynamic-data': 'dynamic-data2',
        'pie-doughnut': 'pie-padAngle',
        '某站点用户访问来源': 'pie-simple',
    }.items():
        drive(work, "wait 800\nredraw full\ndump tree alias.json", alias)
        assert heading('alias').split('·')[-1].strip() == target, alias

    # A deep link to a variant must select its parent. Its row must
    # stay selected on language change, and switching tabs must repaint.
    drive(work, "wait 1000\nredraw full\ndump tree tabs.json", "pie-borderRadius")
    tabs = tree(work, 'tabs')
    assert 'pie-padAngle' in heading('tabs')
    rows = [n['text'] for n in tabs if n['kind'] == 'ListItem']
    assert '饼图 · 访客来源' in rows and '环形图 · 访客来源' not in rows
    buttons = [n for n in tabs if n['kind'] == 'RadioButton']
    assert len(buttons) == 9, buttons
    quarterly = center(next(n for n in buttons if n['text'] == '季度对比'))
    drive(work, f"""wait 1000
move 10 10
redraw full
dump pixels ring.zpx {rect}
click {quarterly}
wait 700
move 10 10
redraw full
dump tree quarterly.json
dump pixels quarter.zpx {rect}
click {center(buttons[0])}
wait 400
redraw full
dump tree translated.json""", "pie-borderRadius")
    assert 'pie-alignTo' in heading('quarterly') and 'pie-alignTo' in heading('translated')
    assert any(n['text'] == 'Quarterly' for n in tree(work, 'translated'))
    assert (work / 'ring.zpx').read_bytes() != (work / 'quarter.zpx').read_bytes()


def check_motion(work):
    for name in ('bar-simple', 'scatter-punchCard', 'map-regions'):
        drive(work, 'wait 1100\nredraw full\ndump tree motion.json', name)
        controls = tree(work, 'motion')
        area = next(n for n in controls if n['kind'] == 'ChartView')
        rect = ' '.join(str(area[k]) for k in ('x', 'y', 'w', 'h'))
        replay = center(next(n for n in controls if n['text'] == '重播动效'))
        commands = ['wait 1200', 'move 10 10', 'wait 150', f'dump pixels end.zpx {rect}',
                    f'click {replay}', 'move 10 10', 'wait 95', f'dump pixels early.zpx {rect}',
                    'wait 145', f'dump pixels mid.zpx {rect}', 'wait 850', 'move 10 10', 'wait 75',
                    f'dump pixels final.zpx {rect}']
        if name == 'map-regions':
            reset = center(next(n for n in controls if n['text'] == '复位地图'))
            point = center(area)
            # Locate a point well inside the sampled shape, independent of window DPI.
            drive(work, f'wait 1250\nmove 10 10\nwait 120\ndump pixels map.zpx {rect}', name)
            raw = (work / 'map.zpx').read_bytes()[24:]
            for tag, color in [('zero', 'fff6e2ff'), ('missing', 'f0e8e2ff')]:
                at = raw.find(bytes.fromhex(color) * 40)
                assert at >= 0, tag
                y, x = divmod(at // 4 + 20, area['w'])
                pos = f"{area['x'] + x} {area['y'] + y}"
                commands += [f'click {pos}', 'wait 150', f'dump tree {tag}.json']
            dx, dy = map(int, point.split())
            end = f'{dx + area["w"] // 8} {dy - area["h"] // 10}'
            commands += [f'click {point}', 'wait 200', f'click {point}', 'wait 200', 'dump tree cleared.json',
                         f'click {point}', 'wait 250', 'move 10 10', 'wait 75', 'dump tree region.json',
                         f'dump pixels region.zpx {rect}', f'scroll {point} 120', 'move 10 10',
                         'wait 375', 'move 10 10', 'wait 75', f'dump pixels zoomed.zpx {rect}',
                         f'move {point}', f'ev 2 {point} 0', f'move {end}', f'ev 3 {end} 0',
                         'wait 250', 'move 10 10', 'wait 100', 'dump tree dragged.json',
                         f'dump pixels dragged.zpx {rect}', f'click {reset}',
                         'wait 375', 'move 10 10', 'wait 75', 'dump tree reset.json', f'dump pixels reset.zpx {rect}']
        drive(work, '\n'.join(commands), name)
        def frame(tag):
            return (work / (tag + '.zpx')).read_bytes()
        assert len({frame(t) for t in ('early', 'mid', 'final')}) == 3, name + ' replay stalled'
        assert frame('end') == frame('final'), name + ' replay did not settle'
        if name == 'map-regions':
            assert any(n['text'].endswith('·   0%') for n in tree(work, 'zero'))
            assert any(n['text'].endswith('暂无数据') for n in tree(work, 'missing'))
            assert any(n['text'] == '点击区域查看达成率' for n in tree(work, 'cleared'))
            selected = next(n['text'] for n in tree(work, 'region') if n['kind'] == 'Label' and n['text'].endswith('%'))
            assert any(n['text'] == selected for n in tree(work, 'dragged')), 'drag changed selection'
            assert frame('dragged') != frame('zoomed'), 'map drag did not pan'
            assert len({frame(t) for t in ('final', 'region', 'zoomed')}) == 3, 'map selection or zoom failed'
            assert any(n['text'] == '点击区域查看达成率' for n in tree(work, 'reset'))
            assert frame('reset') == frame('end'), 'map reset failed'
        print('Passed motion and interaction for ' + name)


def check_cadence(work):
    # The UI driver polls during waits, which can hide a lost timer wakeup.
    # Observe native presents without sending input or requiring a GPU.
    if os.name != 'nt':
        return
    env = dict(os.environ, ZAN_PRESENT_LOG='1')
    for key in ('ZAN_UI_SCRIPT', 'ZAN_UI_DUMP'):
        env.pop(key, None)
    for scene in ('dashboard', 'dynamic-data2'):
        folder = work / scene
        folder.mkdir()
        log = folder / 'present_log.txt'
        with subprocess.Popen([str(EXE), scene], cwd=folder, env=env) as process:
            try:
                deadline = time.monotonic() + 10
                while not log.exists() and time.monotonic() < deadline and process.poll() is None:
                    time.sleep(0.05)
                assert log.exists(), f'{scene} did not present'
                time.sleep(1.6)  # let the initial animation settle
                data = log.read_bytes()
                start = len(data)
                gpu = b'backend=gpu' in data
                requested = env.get('ZAN_GUI_BACKEND', 'auto').lower()
                if requested in ('gl', 'cpu'):
                    assert gpu == (requested == 'gl'), f'{scene} did not use {requested}'
                samples = []
                for _ in range(3):
                    time.sleep(1.0)
                    assert process.poll() is None, scene
                    data = log.read_bytes()
                    samples.append(data[start:].count(b'blit t='))
                    start = len(data)
                # A focus or exposure change can briefly repaint a settled window.
                typical = sorted(samples)[1]
                if scene == 'dashboard':
                    assert typical <= 1, f'idle dashboard presents per second: {samples}'
                else:
                    assert 1 < typical <= 16, f'live chart presents per second: {samples}'
                print(f'{scene}: gpu={gpu}, presents per second {samples}')
            finally:
                if process.poll() is None:
                    process.terminate()


def check_live(work):
    entries = json.loads((ROOT / 'examples/gui_charts/charts-registry.json').read_text(encoding='utf-8'))
    live = [e for e in entries if e['cat'] == 'live']
    assert {e['id'] for e in live} == {'dynamic-data2', 'gauge-grade', 'gauge-ring'}
    for entry in live:
        name = entry['id']
        drive(work, 'wait 1100\nredraw full\ndump tree live.json', name)
        items = tree(work, 'live')
        button = center(next(n for n in items if n['kind'] == 'Button' and n['text'] == '暂停'))
        chart = next(n for n in items if n['kind'] == 'ChartView')
        rect = ' '.join(str(chart[k]) for k in ('x', 'y', 'w', 'h'))
        # Moving off the chart excludes tooltip and pointer movement. No forced
        # redraw between captures, so a missing timer or repaint also fails.
        commands = ['move 10 10', 'wait 850']
        # One sampling interval must contain intermediate frames, even with
        # no explicit redraw or pointer movement during the transition.
        for sample in range(13):
            commands += ['wait 70', f'dump pixels step{sample}.zpx {rect}']
        for i in range(6):
            if i in (3, 5):
                commands.extend([f'click {button}', 'move 10 10'])
            if i:
                commands.append('wait 350' if i == 3 else 'wait 1450')
            if i == 3:
                commands.append('dump tree paused.json')
            commands.append(f'dump pixels {name}-{i}.zpx {rect}')
        # A static page must stop the clock. Returning to the live page must
        # restart it even if the previous view was paused before navigating.
        bar = center(next(n for n in items if n['kind'] == 'ListItem' and n['text'] == '柱状图 · 门店营收'))
        back = center(next(n for n in items if n['kind'] == 'ListItem' and n['text'] == entry['zh']))
        commands += [f'click {button}', f'click {bar}', 'move 10 10', 'wait 950', 'dump tree static.json',
                     f'dump pixels still1.zpx {rect}', 'wait 1400', f'dump pixels still2.zpx {rect}',
                     f'click {back}', 'move 10 10', 'wait 500', 'dump tree back.json',
                     f'dump pixels back1.zpx {rect}', 'wait 1450', f'dump pixels back2.zpx {rect}']
        drive(work, '\n'.join(commands), name)
        assert len({(work / f'step{i}.zpx').read_bytes() for i in range(13)}) >= 3, name + ' jumped'
        frames = [(work / f'{name}-{i}.zpx').read_bytes() for i in range(6)]
        assert all(f[:4] == b'ZPX1' and len(f) == 24 + 4 * chart['w'] * chart['h'] for f in frames)
        assert any(n['text'] == '继续' for n in tree(work, 'paused')), name
        assert frames[3] == frames[4], f'{name} changed while paused'
        for a, b in [(0, 1), (1, 2), (4, 5)]:
            assert sum(x != y for x, y in zip(frames[a][24::16], frames[b][24::16])) > 120, (name, a, b)
        assert any(n['text'].endswith('bar-simple') for n in tree(work, 'static')), name
        assert (work / 'still1.zpx').read_bytes() == (work / 'still2.zpx').read_bytes(), name
        assert any(n['text'].endswith(name) for n in tree(work, 'back')), name
        assert (work / 'back1.zpx').read_bytes() != (work / 'back2.zpx').read_bytes(), name
        print(f'Passed live update, pause, resume and navigation for {name}')


def check_dashboard_resize(work):
    sizes = [(1280, 820), (1040, 600), (900, 600), (800, 600), (1280, 820)]
    commands = ['wait 1000']
    for i, (w, h) in enumerate(sizes):
        commands += [f'resize {w} {h}', f'dump tree size{i}.json']
    drive(work, '\n'.join(commands), 'dashboard')
    for i, (w, h) in enumerate(sizes):
        items = tree(work, f'size{i}')
        named = {n['name']: n for n in items}
        metrics = named['dashboard-metrics']
        plots = named['dashboard-plots']
        cards = metrics['kids']
        assert len(cards) == 4
        row_tops = [n['y'] for n in cards]
        assert [row_tops.count(y) for y in sorted(set(row_tops))] == ([4] if w >= 1040 else [2, 2]), w
        assert all(n['w'] > 0 and n['h'] > 0 and n['y'] + n['h'] <= plots['y']
                   and n['x'] + n['w'] <= metrics['x'] + metrics['w'] for n in cards), w
        area, trend, rank = (named['dashboard-' + k] for k in ('map', 'trend', 'ranking'))
        assert rank['y'] >= trend['y'] + trend['h'] and rank['h'] > 0, w
        assert rank['y'] + rank['h'] <= plots['y'] + plots['h'], w
        if w == 800:
            assert area['y'] + area['h'] <= trend['y'], 'narrow dashboard must stack plots'
            content = named['dashboard-content']
            # Scroll over the card padding, outside the map's zoom target.
            scroll = f"scroll {content['x'] + 2} {content['y'] + 8} -120"
            back = center(named['dashboard-back'])
        else:
            assert area['x'] + area['w'] <= trend['x'], w
    drive(work, '\n'.join(['wait 900', 'resize 800 600'] + [scroll] * 32 + [
        'wait 450', 'dump tree bottom.json', 'click ' + back, 'wait 450', 'dump tree returned.json']), 'dashboard')
    bottom = {n['name']: n for n in tree(work, 'bottom')}
    rank, body = bottom['dashboard-ranking'], bottom['dashboard-content']
    assert body['y'] <= rank['y'] and rank['y'] + rank['h'] <= body['y'] + body['h'], 'ranking unreachable'
    assert next(n for n in tree(work, 'returned') if n['name'] == 'charts-preview')['w'] > 0


def check_dashboard(work):
    def button(items, title):
        return center(next(n for n in items if n['kind'] in ('RadioButton', 'Button') and n['text'] == title))

    def rect(n):
        return ' '.join(str(n[k]) for k in ('x', 'y', 'w', 'h'))

    def metrics(tag):
        return [n['value'] for n in tree(work, tag) if n['kind'] == 'Statistic']

    drive(work, 'wait 1200\nmove 10 10\nwait 200\ndump tree dashboard.json', 'dashboard')
    items = tree(work, 'dashboard')
    charts = [n for n in items if n['kind'] == 'ChartView']
    assert len(charts) == 7 and len(metrics('dashboard')) == 4
    for i, n in enumerate(charts):
        assert n['w'] > 0 and n['h'] > 0
        for m in charts[:i]:
            assert (n['x'] + n['w'] <= m['x'] or m['x'] + m['w'] <= n['x'] or
                    n['y'] + n['h'] <= m['y'] or m['y'] + m['h'] <= n['y']), 'overlapping charts'
    area, trend, rank = charts[-3:]
    drive(work, f'wait 1250\nmove 10 10\nwait 200\ndump pixels regions.zpx {rect(area)}', 'dashboard')
    pixels = (work / 'regions.zpx').read_bytes()[24:]

    def region(color):
        at = pixels.find(bytes.fromhex(color) * 32)
        assert at >= 0, color
        y, x = divmod(at // 4 + 16, area['w'])
        return f"{area['x'] + x} {area['y'] + y}"

    west = region('d4ce73ff')
    commands = ['wait 1200']
    for tag, pos in [('total', None), ('west', west), ('west2', button(items, 'Q2')),
                     ('total2', button(items, '重置区域')), ('total1', button(items, 'Q1')),
                     ('total3', button(items, 'Q3')), ('total4', button(items, 'Q4')),
                     ('nothing', region('fff6e2ff')), ('absent', region('f0e8e2ff')),
                     ('deselect', region('f0e8e2ff')), ('gallery', button(items, '返回图表'))]:
        if pos:
            commands.append('click ' + pos)
        commands += ['move 10 10', 'wait 750', f'dump tree {tag}.json']
        if tag in ('total', 'west', 'west2', 'total4', 'deselect'):
            for k, plot in enumerate((area, trend, rank)):
                commands.append(f'dump pixels {tag}-{k}.zpx {rect(plot)}')
    drive(work, '\n'.join(commands), 'dashboard')
    assert metrics('total') == ['5,061.0', '130,452', '388', '82.2%'], metrics('total')
    assert metrics('west') == ['49.5', '1,276', '388', '45.0%'], metrics('west')
    assert all(any(n['text'] == '新疆' for n in tree(work, tag)) for tag in ('west', 'west2'))
    assert metrics('west2') != metrics('west')
    assert [metrics('total' + str(i))[0] for i in range(1, 5)] == ['4,462.3', '4,570.8', '4,736.0', '5,061.0']
    assert metrics('nothing') == ['0.0', '0', '—', '0.0%']
    assert metrics('absent') == ['—'] * 4
    assert metrics('deselect') == metrics('total')
    for k in range(3):
        frames = [(work / f'{tag}-{k}.zpx').read_bytes() for tag in ('total', 'west', 'west2', 'total4', 'deselect')]
        assert len(set(frames[:3])) == 3, f'plot {k} did not follow both filters'
        assert frames[0] == frames[3] == frames[4], f'plot {k} did not return to the original data'

    gallery = tree(work, 'gallery')
    assert any(n['text'].endswith('line-simple') for n in gallery)
    enter = button(gallery, '经营看板')
    leave = button(items, '返回图表')
    drive(work, f'''wait 1100
click {enter}
wait 1200
click {west}
wait 700
click {leave}
wait 600
dump tree live-return.json
click {enter}
move 10 10
wait 1100
dump tree reopened.json''', 'dynamic-data2')
    assert any(n['text'].endswith('dynamic-data2') for n in tree(work, 'live-return'))
    assert metrics('reopened') == metrics('west')
    assert len([n for n in tree(work, 'reopened') if n['kind'] == 'Statistic']) == 4
    print('Passed dashboard layout, all quarters, scoped data, zero, missing, reset and re-entry')


def check_sales_bubbles(work):
    # Read the real map rectangle. It includes the form's DPI-dependent title offset.
    drive(work, 'wait 1000\ndump tree bubble-layout.json', 'dashboard')
    items = tree(work, 'bubble-layout')
    area = max((n for n in items if n['kind'] == 'ChartView'), key=lambda n: n['w'] * n['h'])
    rect = ' '.join(str(area[k]) for k in ('x', 'y', 'w', 'h'))

    def button(text):
        return center(next(n for n in items if n['kind'] in ('RadioButton', 'Button') and n['text'] == text))

    def frame(tag):
        return (work / f'bubble-{tag}.zpx').read_bytes()[24:]

    def capture(tag):
        return f'move 10 10\nwait 700\ndump tree bubble-{tag}.json\ndump pixels bubble-{tag}.zpx {rect}'

    def values(tag):
        return [n['value'] for n in tree(work, 'bubble-' + tag) if n['kind'] == 'Statistic']

    enable = button('叠加销售额')
    steps = '\n'.join(f'wait 45\ndump pixels bubble-step{i}.zpx {rect}' for i in range(5))
    drive(work, f'''wait 1200
{capture('base')}
click {enable}
move 10 10
{steps}
{capture('full')}
wait 300
dump pixels bubble-still.zpx {rect}''', 'dashboard')
    orange = bytes.fromhex('33a3ffff')
    full = frame('full')
    assert frame('base').count(orange) == 0
    sizes = [frame(f'step{i}').count(orange) for i in range(5)]
    assert any(0 < count < full.count(orange) for count in sizes), ('no bubble transition', sizes)
    assert full == frame('still'), 'idle bubble layer still changing'
    # Xinjiang and Heilongjiang are the westernmost and easternmost points.
    # Infer the projection from those two marks to click the overlapping pair
    # in Beijing/Tianjin independently even at different desktop scales.
    spans = []
    for y in range(area['h']):
        row = full[4 * y * area['w']:4 * (y + 1) * area['w']]
        start, end = row.find(orange), row.rfind(orange)
        if start >= 0:
            spans.append((start // 4, end // 4, y))
    assert spans, 'no sales bubbles on the map'
    x0 = min(x for x, _, _ in spans)
    x1 = max(x for _, x, _ in spans)

    def anchor(edge, side):
        ys = [span[2] for span in spans if abs(span[side] - edge) <= 1]
        y = (min(ys) + max(ys)) // 2
        row = full[4 * y * area['w']:4 * (y + 1) * area['w']]
        i = (row.find(orange) if side == 0 else row.rfind(orange)) // 4
        j = i
        while 0 <= j < area['w'] and row[4 * j:4 * j + 4] == orange:
            j += 1 if side == 0 else -1
        return area['x'] + (i + j) // 2, area['y'] + y

    west, north = anchor(x0, 0), anchor(x1, 1)
    scale = (north[0] - west[0]) / (126.54 - 87.62)

    def point(lon, lat):
        return f'{round(west[0] + (lon - 87.62) * scale)} {round(west[1] + (43.83 - lat) * scale)}'

    xinjiang = point(87.62, 43.83)
    drive(work, f'''wait 1000
click {enable}
wait 700
move {xinjiang}
wait 350
dump pixels bubble-tip.zpx {rect}
click {xinjiang}
{capture('pick')}
click {button('Q2')}
{capture('second')}
click {button('Q3')}
click {button('Q1')}
click {button('Q4')}
{capture('again')}
click {point(116.41, 39.90)}
{capture('beijing')}
click {point(117.20, 39.08)}
{capture('tianjin')}
scroll {xinjiang} 120
{capture('zoom')}
click {button('达成率')}
{capture('off')}
click {enable}
{capture('on')}
click {button('重置区域')}
{capture('reset')}
click {button('达成率')}
{capture('final')}''', 'dashboard')
    assert sum(a != b for a, b in zip(frame('tip')[::16], full[::16])) > 350, 'missing bubble tooltip'
    assert values('pick') == values('again') == ['49.5', '1,276', '388', '45.0%']
    assert values('second') == ['106.6', '2,772', '385', '41.0%']
    assert frame('pick') == frame('again') != frame('second')
    for tag, name in [('beijing', '北京'), ('tianjin', '天津'), ('off', '天津'), ('on', '天津')]:
        assert any(n['text'] == name for n in tree(work, 'bubble-' + tag)), tag
    assert frame('zoom') != frame('tianjin') and frame('zoom') == frame('on')
    assert frame('off').count(orange) == 0
    assert frame('reset') == full and frame('final') == frame('base')
    print('Passed bubble motion, hover, dense points, quarter changes, zoom, layer toggle and reset')


def check_groups(work):
    catalog = ROOT / 'examples/gui_charts/charts-registry.json'
    entries = json.loads(catalog.read_text(encoding='utf-8-sig'))
    by_id = {entry['id']: entry for entry in entries}
    groups = {}
    for entry in entries:
        if 'variantOf' in entry:
            groups.setdefault(entry['variantOf'], []).append(entry)

    clicks = 0
    for name, variants in groups.items():
        parent = by_id[name]
        drive(work, 'wait 750\nredraw full\ndump tree group.json', name)
        items = tree(work, 'group')
        nav = next(n for n in items if n['kind'] == 'ListView')
        row = next(n for n in items if n['kind'] == 'ListItem' and n['text'] == parent['zh'])
        assert nav['y'] <= row['y'] and row['y'] + row['h'] <= nav['y'] + nav['h'], name
        buttons = [n for n in items if n['kind'] == 'RadioButton'][6:]
        sequence = variants + [parent]
        assert [n['text'] for n in buttons] == [e['tabZh'] for e in [parent] + variants], name
        commands = ['wait 700']
        for i, button in enumerate(buttons[1:] + buttons[:1]):
            commands.extend([f'click {center(button)}', 'wait 450', 'redraw full', f'dump tree tab{i}.json'])
        drive(work, '\n'.join(commands), name)
        for i, entry in enumerate(sequence):
            nodes_after = tree(work, f'tab{i}')
            title = next(n['text'] for n in nodes_after if n['kind'] == 'Label' and '·' in n['text'])
            assert title.split('·')[-1].strip() == entry['id'], (title, entry['id'])
            assert sum(n['kind'] == 'ChartView' for n in nodes_after) == 1, name
            clicks += 1
    print(f'Passed {clicks} tab clicks across {len(groups)} chart groups')


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--groups', action='store_true', help='also click every variant and return to its parent')
    parser.add_argument('--motion', action='store_true', help='check animated replay, map selection, zoom and reset')
    parser.add_argument('--cadence', action='store_true', help='check Windows idle and live presents without input')
    parser.add_argument('--live', action='store_true', help='also check live sampling and pause/resume')
    parser.add_argument('--dashboard', action='store_true', help='check BI filters, values, plots and navigation')
    args = parser.parse_args()
    scratch = ROOT / "_scratch"
    scratch.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="charts-ui-", dir=scratch) as temp:
        if args.cadence:
            check_cadence(Path(temp))
        run(Path(temp))
        if args.dashboard:
            check_dashboard_resize(Path(temp))
            check_dashboard(Path(temp))
            check_sales_bubbles(Path(temp))
        if args.motion:
            check_motion(Path(temp))
        if args.live:
            check_live(Path(temp))
        if args.groups:
            check_groups(Path(temp))
    print("Charts gallery input passed")
