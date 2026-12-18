"""Check data marks in 1160 x 760 default-skin charts_test --sweep frames."""
from pathlib import Path
import hashlib
import json
import struct
import sys
from itertools import groupby


CATALOG = Path(__file__).resolve().parents[2] / 'examples/gui_charts/charts-registry.json'


FIXTURES = Path(__file__).resolve().parents[1] / 'fixtures/gui_charts'


def inspect_catalog():
    # Keep IDs and legacy names unambiguous. Each variant must be reachable
    # in one step, even when its parent follows it in the registry.
    entries = json.loads(CATALOG.read_text(encoding='utf-8-sig'))
    by_id = {e['id']: e for e in entries}
    assert len(entries) == len(by_id), 'duplicate ID'
    keys = set(by_id) | {e[k] for e in entries for k in ('en', 'zh', 'cat')}
    parents = {e['variantOf'] for e in entries if 'variantOf' in e}
    for lang in ('zh', 'en'):
        titles = [e[lang] for e in entries if 'variantOf' not in e]
        assert len(set(titles)) == len(titles), f'duplicate {lang} menu title'
    tabs = set()
    for entry in entries:
        name = entry['id']
        for alias in entry.get('aliases', []):
            assert alias and alias not in keys, alias
            keys.add(alias)
        parent = entry.get('variantOf', name)
        if parent in parents:
            assert parent in by_id and 'variantOf' not in by_id[parent], name
            assert entry['ready'], name
            for key in ('tabZh', 'tabEn'):
                label = entry[key]
                assert label.strip() and (parent, key, label) not in tabs, name
                tabs.add((parent, key, label))
    # Everything under options is shipped with the program.
    files = {p.relative_to(CATALOG.parent / 'options').with_suffix('').as_posix()
             for p in (CATALOG.parent / 'options').rglob('*.json')}
    assert files == by_id.keys() and all(e['ready'] for e in entries), 'missing, unlisted or pending demos'
    for name in ('dynamic-data2', 'mix-line-bar', 'line-simple', 'area-basic', 'area-stack-gradient',
                 'bar-simple', 'bar-stack', 'bar-waterfall2', 'boxplot-light-velocity'):
        option = series_option(name)
        count = len(option['xAxis']['data'])
        assert all(len(s['data']) == count for s in option['series']), f'{name} category mismatch'
    assert series_option('heatmap-cartesian')['series'][0]['data'] == series_option('scatter-punchCard')['series'][0]['data']
    assert sum(v['value'] for v in series_option('pie-simple')['series'][0]['data']) == 10000
    return by_id


def series_option(name):
    return json.loads((CATALOG.parent / 'options' / (name + '.json')).read_text(encoding='utf-8-sig'))


def inspect_frames(folder):
    failures = []
    entries = inspect_catalog()
    manifest = (folder / 'manifest.txt').read_text(encoding='utf-8-sig').splitlines()
    extras = json.loads((FIXTURES / 'visual.json').read_text(encoding='utf-8'))
    assert len(extras) == len(set(extras)) and not set(extras).intersection(entries)
    regression = any(row.split('\t')[0] in extras for row in manifest)
    if regression:
        entries.update({name: {'ready': True} for name in extras})
    expected = {name for name, entry in entries.items() if entry['ready']}
    menu_frames = {}
    exported = set()

    def read_frame(name):
        raw = (folder / (name.replace('/', '__') + '.zpx')).read_bytes()
        if (len(raw) != 24 + 1160 * 760 * 4 or raw[:4] != b'ZPX1'
                or struct.unpack_from('<II', raw, 12) != (1160, 760)):
            raise ValueError('unexpected ZPX frame')
        return memoryview(raw)[24:].cast('I')

    for row in manifest:
        name, ready, phase, *_ = row.split('\t')
        if name in exported or name not in entries or ready != str(entries[name]['ready']).lower():
            failures.append(name + ' (unexpected catalog entry)')
        exported.add(name)
        if name in expected:
            if phase != 'ok':
                failures.append(name)
            try:
                frame = read_frame(name)
                if name not in extras:
                    digest = hashlib.sha256(frame).digest()
                    if digest in menu_frames:
                        failures.append(f'{name} duplicates {menu_frames[digest]} in the menu')
                    menu_frames[digest] = name
                if all(pixel == frame[0] for pixel in frame):
                    failures.append(name + ' (solid frame)')
            except (OSError, ValueError) as exc:
                failures.append(f'{name} ({exc})')
    failures.extend(sorted(entries.keys() - exported))
    if failures:
        raise AssertionError('Invalid gallery exports: ' + ', '.join(failures))
    checked = set()

    def require(condition, name):
        if not condition:
            failures.append(name)

    def pixels(name):
        checked.add(name)
        return read_frame(name)

    def saturated(p):
        r, g, b = (p >> 16) & 255, (p >> 8) & 255, p & 255
        return max(r, g, b) - min(r, g, b) > 50

    def widths(frame):
        return [sum(saturated(p) for p in frame[y * 1160:(y + 1) * 1160:3]) for y in range(760)]

    # A title, legend or axis alone must not qualify as a data plot. Sample
    # the interior, excluding the top and bottom toolbars and both axes.
    for name in ('line-simple', 'area-basic', 'area-stack-gradient', 'dynamic-data2', 'mix-line-bar',
                 'bar-simple', 'bar-stack', 'scatter-weight', 'heatmap-cartesian',
                 'pie-simple', 'pie-padAngle', 'candlestick-sh'):
        frame = pixels(name)
        marks = [sum(saturated(p) for y in range(95, 640, 3)
                     for p in frame[y * 1160 + x:y * 1160 + x + 230:2]) for x in (120, 350, 580, 810)]
        require(min(marks) > 12, f'{name} plot coverage {marks}')
        if name in ('pie-simple', 'pie-padAngle'):
            center = sum(saturated(p) for y in range(355, 405)
                         for p in frame[y * 1160 + 550:y * 1160 + 610])
            require(center > 2000 if name == 'pie-simple' else center == 0, f'{name} center')
    frame = pixels('map-regions')
    # Distinguish empty areas from actual zero. Require multiple broad regions
    # across the plot so a color bar alone cannot satisfy the map checks.
    from collections import Counter
    colors = Counter(p & 0xffffff for y in range(100, 690, 2)
                     for p in frame[y * 1160 + 120:y * 1160 + 1100:2])
    require(colors[0xe2e8f0] > 1000 and colors[0xe2f6ff] > 800, 'map missing vs zero')
    require(sum(n > 500 and saturated(c) for c, n in colors.items()) >= 8, 'map filled regions')
    # Both radar profiles are centered on the grid, clear of its outer labels.
    frame = pixels('radar')
    for top in (135, 390):
        for left in (320, 580):
            require(sum(saturated(p) for y in range(top, top + 230)
                        for p in frame[y * 1160 + left:y * 1160 + left + 260]) > 120, 'radar quadrant')
    # A valid inline array should render five separate boxes, not just a title.
    frame = pixels('boxplot-light-velocity')
    # With 13..234 on the y axis, the whisker caps, quartiles and median
    # are solid blue. Sample off-center to avoid the vertical whiskers.
    for i, values in enumerate(series_option('boxplot-light-velocity')['series'][0]['data']):
        for j, value in enumerate(values):
            x = 261 + 174 * i + (10 if j in (0, 4) else 30)
            y = round(656 - (value - 13) * 622 / 221)
            require(any((frame[row * 1160 + x] & 0xffffff) == 0x366ad3 for row in range(y - 2, y + 3)),
                    f'boxplot {i} statistic {j}')
    # Each row should contain a visible bar, including the negative values.
    bars = widths(pixels('bar-negative2'))
    require(sum(1 for ink, run in groupby(bars, key=lambda v: v > 10)
                if ink and len(list(run)) > 5) == 10, 'bar-negative2')
    frame = pixels('bar-negative2')
    for color in (0xda6468, 0x0a9c94):
        require(sum((p & 0xffffff) == color for p in frame[::5]) > 2000, f'budget color {color:x}')
    if regression:
        half = widths(pixels('pie-half-donut'))
        require(sum(half[260:510]) > 9000 and sum(half[590:]) < 100, 'pie-half-donut')
    # Check the actual width of each successive conversion stage.
    frame = pixels('funnel')
    funnel = [sum(min((p >> 16) & 255, p & 255) < 205 for p in frame[y * 1160 + 70:y * 1160 + 1070])
              for y in range(760)]
    bands = [max(funnel[y:y + 30]) for y in (105, 235, 365, 495, 625)]
    require(all(a > b > 0 for a, b in zip(bands, bands[1:])), 'funnel')
    if regression:
        # A previous demo's dataZoom must not narrow the next value-axis plot.
        curve = pixels('line-function')
        require(sum(saturated(p) for y in range(180, 530)
                    for p in curve[y * 1160 + 880:y * 1160 + 1100]) > 120, 'line-function')
    # The intraday demos share a time axis. Overnight closures leave three
    # narrow gaps, while the zero-width lunch break should place minute 152
    # (the minimum price) at 152/240 of the single-day plot.
    frame = pixels('intraday-breaks-1')
    row = frame[466 * 1160 + 175:466 * 1160 + 1040]
    sessions = [len(list(run)) for ink, run in groupby(row, key=lambda p: (p & 255) - ((p >> 16) & 255) > 27) if ink]
    require(len(sessions) == 4 and min(sessions) > 195, 'intraday-breaks-1 sessions')
    frame = pixels('intraday-breaks-2')
    require(all(any(saturated(frame[y * 1160 + x]) for y in range(70, 625))
                for x in range(185, 1040, 10)), 'intraday-breaks-2 width')
    require(any(saturated(frame[y * 1160 + x]) for y in range(592, 601) for x in range(721, 731)),
            'intraday-breaks-2 minimum after lunch')

    def near(x, y, color):
        return any((frame[j * 1160 + i] & 0xffffff) == color
                   for j in range(round(y) - 2, round(y) + 3) for i in range(round(x) - 2, round(x) + 3))

    def series_for(name):
        if name in extras:
            return json.loads((FIXTURES / (name + '.json')).read_text(encoding='utf-8-sig'))['series']
        return series_option(name)['series']

    if regression:
        # Each weekday must contain a cloud, with empty gutters between days.
        for name in ('scatter-jitter', 'doc-example/scatter-jitter-avoidOverlap'):
            frame = pixels(name)
            for day in range(7):
                center = 113 + 160 * day
                occupied = sum(any(saturated(frame[y * 1160 + x]) for y in range(125, 365, 2))
                               for x in range(center - 63, center + 64))
                require(occupied > 78, f'{name} spread {day}')
                if day < 6:
                    require(not any(saturated(frame[y * 1160 + center + 80]) for y in range(75, 710)),
                            f'{name} gutter {day}')

    # Verify all 168 cells including zeroes. Area should follow count, even for 1.
    frame = pixels('scatter-punchCard')
    for hour, weekday, value in series_for('scatter-punchCard')[0]['data']:
        x, y = 70 + 46 * hour, round(680 - weekday * 584 / 6)
        area = sum(saturated(p) for row in range(y - 20, y + 21)
                   for p in frame[row * 1160 + x - 20:row * 1160 + x + 21])
        require(55 * value <= area <= 110 * value, f'punch card {weekday}/{hour}')

    # Check both edges of every local pie and the gap between columns/rows.
    for name in (['pie-alignTo'] + (['doc-example/pie-label-bleedMargin',
                 'doc-example/pie-label-margin', 'doc-example/pie-label-distanceToLabelLine'] if regression else [])):
        frame = pixels(name)
        columns = len(series_for(name))
        for i in range(columns):
            x = round((i + 0.5) * 1160 / columns)
            for dx in (-60, 60):
                require(sum(saturated(frame[y * 1160 + x + dx]) for y in range(355, 415)) > 45,
                        f'{name} pie {i} side {dx}')
            if i:
                require(sum(saturated(frame[y * 1160 + round(i * 1160 / columns)])
                            for y in range(310, 450)) < 6, f'{name} gutter {i}')
    if regression:
        frame = pixels('pie-labelLine-adjust')
        for y in (150, 388, 625):
            # The grey remainder has low chroma. Sample both sides across a strip,
            # so a one-pixel separator between slices cannot hide the ring.
            for x0 in (512, 606):
                require(sum(((p >> 16) & 255) < 200 for row in range(y - 7, y + 8)
                            for p in frame[row * 1160 + x0:row * 1160 + x0 + 42]) > 360,
                        f'reading ring at {x0}/{y}')

    for name, top in [('gauge-grade', 586)] + ([('gauge-barometer', 526)] if regression else []):
        frame = pixels(name)
        require(sum((p & 255) < 130 for y in range(top, top + 44)
                    for p in frame[y * 1160 + 450:y * 1160 + 710]) > 460, name + ' reading')
    for name in ['gauge-ring'] + (['gauge-multi-title'] if regression else []):
        frame = pixels(name)
        for color in (0x316cc5, 0x099c90, 0xdf8932):
            require(sum((p & 0xffffff) == color for p in frame) > 80, f'{name} {color:x}')

    # Readings must stay inside the hub, clear of the progress bands.
    frame = pixels('gauge-ring')
    for y, color in zip((322, 380, 438), (0x316cc5, 0x099c90, 0xdf8932)):
        require(sum((p & 0xffffff) == color for row in range(y - 15, y + 16)
                    for p in frame[row * 1160 + 585:row * 1160 + 685]) > 30, f'ring reading {y}')

    if regression:
        # Check the caps against the source values, independently of the renderer.
        # This zoom window covers categories 49..69. The last bar is subpixel.
        frame = pixels('custom-error-bar')
        bars, ranges = series_for('custom-error-bar')
        for index, low, high in ranges['data'][49:70]:
            x = 174 + (index - 49 + 0.5) * 870 / 21
            require(all(near(x + 4, 628 - v * 563 / 1200, 0x244970) for v in (low, high)),
                    f'custom-error-bar caps {index}')
            if bars['data'][index] > 5:
                require(near(x - 9, 628 - bars['data'][index] * 563 / 2400, 0x77bef7), f'bar {index}')
        frame = pixels('custom-error-scatter')
        for name, y, x, left, right, low, high in series_for('custom-error-scatter')[1]['data']:
            cx, cy = 48 + x * 1104 / 800, 677 - y * 642 / 1000
            require(near(cx, cy, 0x2682d8), 'scatter center ' + name)
            require(all(near(48 + v * 1104 / 800, cy + 4, 0x38597b) for v in (left, right))
                    and all(near(cx + 4, 677 - v * 642 / 1000, 0x38597b) for v in (low, high)),
                    'scatter caps ' + name)
    # The tick labels and the legend must occupy separate rows.
    for name in ('line-stack', 'line-log', 'line-step', 'multiple-x-axis', 'bar-waterfall2',
                 'bar-y-category', 'bar-negative', 'bar-y-category-stack', 'bar-rich-text'):
        if name in extras and not regression:
            continue
        frame = pixels(name)
        rows = [sum(min((p >> 16) & 255, (p >> 8) & 255, p & 255) < 161
                    for p in frame[y * 1160:(y + 1) * 1160]) for y in range(600, 745)]
        # The log chart also reserves space for its axis name. Other demos
        # have their tick text between rows 698 and 714 in this skin.
        labels = rows[105:115]
        horizontal = name in ('bar-y-category', 'bar-negative', 'bar-y-category-stack', 'bar-rich-text')
        if name == 'line-log':
            labels = rows[20:35]
        elif horizontal:
            labels = rows[98:107]
        require(sum(v > 3 for v in labels) >= 7 and max(rows[126:]) > 30 and max(rows[119:125]) <= 3
                and (not horizontal or max(rows[81:85]) <= 3),
                name + ' bottom legend spacing')
    if regression:
        trees = {}
        for kind in ('basic', 'legend', 'orient-bottom-top', 'orient-right-left', 'polyline', 'radial', 'vertical'):
            name = 'tree-' + kind
            rows = widths(pixels(name))
            trees[kind] = rows
            require(sum(rows[:250]) > 25 and sum(rows[510:]) > 25, name)
        require(trees['orient-bottom-top'] != trees['vertical'], 'tree orientation')
        # Rows contain 17 columns, but only 15 have declared axes. The category
        # legend has its own column to the left of the horizontal axes.
        frame = pixels('parallel-nutrients')

        def bright(pixel):
            return min((pixel >> 16) & 255, (pixel >> 8) & 255, pixel & 255) >= 210

        axes = []
        for y in range(760):
            row = frame[y * 1160:(y + 1) * 1160]
            axes.append(sum(map(bright, row)) > 500)
            if axes[-1] and sum(map(bright, row[:180])) >= 100:
                failures.append('parallel legend overlaps axes')
                break
        require(sum(1 for axis, _ in groupby(axes) if axis) == 15, 'parallel-nutrients')
        require(sum(bright(p) for y in range(60, 600)
                    for p in frame[y * 1160 + 20:y * 1160 + 200]) > 400, 'parallel legend contrast')
        for name in ('calendar-simple', 'calendar-heatmap', 'calendar-horizontal', 'calendar-vertical'):
            frame = pixels(name)
            counts = {}
            for p in frame[::3]:
                if saturated(p):
                    counts[p] = counts.get(p, 0) + 1
            require(sum(v > 30 for v in counts.values()) >= 4, name)
        for name in ('themeRiver-basic', 'themeRiver-lastfm'):
            # A single series contains several named bands. Magnitude alone must
            # not determine their color, and the bands need distinct fill colors.
            frame = pixels(name)
            counts = {}
            for p in frame[::9]:
                if saturated(p):
                    counts[p] = counts.get(p, 0) + 1
            require(sum(v > 150 for v in counts.values()) >= 4, name)
        for name in ('matrix-correlation-scatter', 'matrix-covariance'):
            require(sum(saturated(p) for p in pixels(name)[::4]) > 900, name)
        for kind in ('text-block-fragment', 'text-fregment-align', 'text-options', 'title-block'):
            name = 'doc-example/' + kind
            require(sum((p & 255) < 150 for p in pixels(name)[::3]) > 280, name)
        # Adjacent tutorial steps used to repeat the same two pictures six times.
        steps = [pixels(f'doc-example/tutorial-styling-step{i}') for i in range(6)]
        for index, (prev, cur) in enumerate(zip(steps, steps[1:]), 1):
            require(sum(a != b for a, b in zip(prev[::16], cur[::16])) > 150,
                    f'pie styling step {index} unchanged')
    if failures:
        raise AssertionError('Missing or distorted chart content: ' + ', '.join(failures))
    assert checked == expected, sorted(expected - checked)
    return len(expected), len(checked)


if __name__ == '__main__':
    count, checks = inspect_frames(Path(sys.argv[1]) if len(sys.argv) > 1 else Path('_scratch/sweep'))
    print(f'Charts gallery passed export checks for {count} frames and targeted pixel checks for {checks} demos')
