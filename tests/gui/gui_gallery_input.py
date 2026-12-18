"""Exercise the gallery built by scripts/build_gallery.ps1 without -Publish."""
import json
import os
from pathlib import Path
import subprocess
import tempfile


ROOT = Path(__file__).resolve().parents[2]
EXE = Path(os.environ.get('ZAN_GALLERY_TEST_EXE', ROOT / 'build/GuiGalleryDev.exe')).resolve()


def drive(work, commands, *args):
    script = work / 'gallery.ui'
    script.write_text(f'wait 600\nredraw full\n{commands}\nquit\n', encoding='utf-8')
    env = dict(os.environ, ZAN_UI_SCRIPT=str(script), ZAN_UI_OUT=str(work),
               ZAN_GALLERY_PAGE='', ZAN_GALLERY_SKIN='')
    process = subprocess.run([EXE, *args], cwd=work, env=env, timeout=40,
                             check=True, capture_output=True)
    assert b'runtime error' not in process.stderr.lower(), process.stderr
    assert b'[zan-rt] guard' not in process.stderr, process.stderr[:2048]
    assert not (work / 'zan_crash.log').exists(), process.stderr
    log = (work / 'results.log').read_text(encoding='utf-8')
    assert 'DONE pass=0 fail=0 command_errors=0' in log, log


def visible(node):
    if node['visible']:
        yield node
        for child in node['kids']:
            yield from visible(child)


def tree(work, tag):
    doc = json.loads((work / f'{tag}.json').read_text(encoding='utf-8-sig'))
    return list(visible(doc['root']))


def overlay(work, tag):
    doc = json.loads((work / f'{tag}.json').read_text(encoding='utf-8-sig'))
    return doc['inputTargets']


def point(n):
    assert n['w'] > 0 and n['h'] > 0, n
    return f"{n['x'] + n['w'] // 2} {n['y'] + n['h'] // 2}"


def center(nodes, name):
    return point(next(item for item in nodes if item['name'] == name))


def check_responsive(work):
    sizes = [(1280, 820), (1040, 600), (900, 600), (800, 600), (1280, 820)]
    drive(work, '\n'.join(f'resize {w} {h}\ndump tree layout{i}.json'
                          for i, (w, h) in enumerate(sizes)))
    layouts = [tree(work, f'layout{i}') for i in range(len(sizes))]
    for (w, _), nodes in zip(sizes, layouts):
        by_name = {n['name']: n for n in nodes}
        sub = by_name['gallery-subtitle']
        assert sub['text'].endswith('预览皮肤。') and sub['w'] >= sub['prefW'] > 0, (w, sub)
        assert sub['h'] >= sub['prefH'] > 0, (w, sub)
        appearance = by_name['gallery-appearance']
        assert sub['x'] + sub['w'] <= appearance['x'] or sub['y'] + sub['h'] <= appearance['y'], w
        tokens = next(n for n in nodes if n['kind'] == 'Label' and n['text'] == '语义色彩')
        assert tokens['x'] == by_name['gallery-title']['x'], (w, tokens['x'], by_name['gallery-title']['x'])
    assert center(layouts[0], 'gallery-appearance') == center(layouts[-1], 'gallery-appearance')
    drive(work, f'''resize 800 600
click {center(layouts[3], 'nav-inputs')}
wait 400
dump tree narrow-inputs.json
resize 1280 820
dump tree restored-inputs.json''')
    rows = []
    for tag in ('narrow-inputs', 'restored-inputs'):
        page = tree(work, tag)
        assert any(n['text'].startswith('Input & TextArea') for n in page), tag
        group = next(n for n in page if n['name'] == 'gallery-section')
        strip = next(n for n in group['kids'] if n['kind'] == 'TabsNavStrip')
        headers = controls(strip['kids'], 'Button')
        assert len(headers) == 7, (tag, headers)
        assert all(strip['x'] <= n['x'] < n['x'] + n['w'] <= strip['x'] + strip['w']
                   and strip['y'] <= n['y'] < n['y'] + n['h'] <= strip['y'] + strip['h']
                   for n in headers), (tag, strip, headers)
        for prev, cur in zip(headers, headers[1:]):
            assert prev['x'] + prev['w'] <= cur['x'] or prev['y'] + prev['h'] <= cur['y'], (tag, prev, cur)
        rows.append(len({n['y'] for n in headers}))
    assert rows[0] > rows[1] == 1, rows
    last = point(tab(tree(work, 'narrow-inputs'), 'gallery-section', '结构化表单'))
    drive(work, f'''resize 800 600
click {last}
wait 300
move 1 1
redraw full
dump tree last-tab.json
dump pixels tabs-narrow.zpx
resize 1280 820
dump tree last-tab-restored.json''', 'inputs')
    for tag in ('last-tab', 'last-tab-restored'):
        assert controls(tree(work, tag), 'FormGroup'), tag


def run(work):
    check_responsive(work)
    drive(work, 'dump tree start.json')
    start = tree(work, 'start')
    assert sum(n['name'].startswith('nav-') for n in start) == 10
    tiles = [n for n in start if n['kind'] == 'Card']
    assert len(tiles) == 9
    first_row = [n for n in tiles if n['y'] == tiles[0]['y']]
    assert len(first_row) > 1
    actions = [next(n for n in visible(tile) if n['kind'] == 'Button') for tile in first_row]
    assert len({(n['y'], n['h']) for n in actions}) == 1, actions
    search = center(start, 'gallery-search')
    drive(work, 'clickid gallery-appearance\nwait 440\nredraw full\ndump tree styles.json')
    styles = overlay(work, 'styles')
    skins = [n for n in styles if n['kind'] == 'Button' and n['name'].startswith('theme-skin-')]
    assert len(skins) == 12
    obsidian = next(n['name'] for n in skins if n['text'] == '极夜')
    drive(work, f'''clickid gallery-appearance
wait 440
redraw full
clickid {obsidian}
wait 440
redraw full
clickid theme-drawer-close
wait 440
dump tree dark.json
click {search}
type DatePicker
wait 450
dump tree match.json
type zzz
wait 350
dump tree empty.json''')
    assert next(n for n in tree(work, 'dark') if n['name'] == 'gallery-appearance')['text'] == '外观 · 极夜'
    match = tree(work, 'match')
    assert [n['name'] for n in match if n['name'].startswith('nav-')] == ['nav-inputs']
    assert any(n['text'].startswith('ColorPicker / DatePicker') for n in match)
    assert not any(n['text'].startswith('Input & TextArea') for n in match)
    empty = tree(work, 'empty')
    assert any(n['text'] == '没有匹配的演示' for n in empty)
    drive(work, f'''click {search}
type zzz
wait 400
click {center(empty, '清空搜索')}
wait 400
dump tree clear.json''')
    assert sum(n['name'].startswith('nav-') for n in tree(work, 'clear')) == 10
    drive(work, 'dump tree deep.json', '--page', 'inputs')
    deep = tree(work, 'deep')
    assert next(n for n in deep if n['name'] == 'gallery-appearance')['text'] == '外观 · 浅色'
    assert any(n['text'].startswith('Input & TextArea') for n in deep)
    drive(work, f'''click {point(tab(deep, 'gallery-section', '数字与验证码'))}
wait 350
dump tree second.json
click {point(tab(deep, 'gallery-section', '文本输入'))}
wait 350
dump tree first.json''', 'inputs')
    assert any(n['text'] == 'InputNumber & InputOtp' for n in tree(work, 'second'))
    assert any(n['text'].startswith('Input & TextArea') for n in tree(work, 'first'))
    # Walk the real navigation controls to catch broken callbacks and missing pages.
    pages = [n for n in start if n['name'].startswith('nav-')]
    clicks = [f"click {center(start, item['name'])}\nwait 400\ndump tree {item['name']}.json"
              for item in pages[1:] + pages[:1]]
    drive(work, '\n'.join(clicks))
    for item in pages:
        shown = tree(work, item['name'])
        assert any(n['kind'] == 'Label' and n['name'] == 'gallery-title'
                   and n['text'] == item['text'] for n in shown), item['name']


def controls(nodes, kind):
    return [n for n in nodes if n['kind'] == kind]


def region(n):
    return ' '.join(str(n[k]) for k in ('x', 'y', 'w', 'h'))


def pixels(work, tag):
    return (work / f'{tag}.zpx').read_bytes()[24:]


def check_glass(work):
    drive(work, 'dump tree glass-start.json', 'overview', 'liquid')
    nodes = tree(work, 'glass-start')
    open_motion = 'clickid gallery-appearance\nwait 850\nredraw full\nclickid theme-tab-1\nwait 650\nredraw full'
    title = next(n for n in nodes if n['name'] == 'gallery-title')
    strip = f"{title['x'] + title['w'] // 3} {title['y']} {title['w'] // 2} {title['h']}"
    drive(work, f"""move 1 1
wait 350
dump pixels glass.zpx {strip}
wait 400
dump pixels idle.zpx {strip}
{open_motion}
dump tree motion-options.json
clickid theme-effect--1
wait 350
dump tree playing.json
keydown 27
keyup 27
move 1 1
wait 450
dump pixels playing.zpx
wait 450
dump pixels next.zpx
{open_motion}
clickid theme-static-skin-0
wait 350
keydown 27
keyup 27
move 1 1
wait 450
dump pixels restored.zpx {strip}
{open_motion}
clickid theme-effect--1
wait 400
redraw full
clickid theme-more-effects-0
wait 600
redraw full
dump tree expanded.json""", 'overview', 'liquid')
    assert pixels(work, 'glass') == pixels(work, 'idle') == pixels(work, 'restored')
    assert pixels(work, 'playing') != pixels(work, 'next')
    assert next(n['value'] for n in overlay(work, 'playing')
                if n['name'] == 'theme-animations') == 'true'
    assert all(n['name'] != 'theme-effect-17' for n in overlay(work, 'motion-options'))
    expanded = overlay(work, 'expanded')
    disclosure = next(n for n in expanded if n['name'] == 'theme-more-effects-0')
    assert disclosure['text'] == '收起更多背景'
    assert any(n['name'] == 'theme-effect-17' for n in expanded)


def tab(nodes, group, label):
    tabs = next(n for n in nodes if n['name'] == group)
    return next(n for n in visible(tabs) if n['kind'] == 'Button'
                and any(item['text'] == label for item in n['kids']))


def check_virtual_rows(work):
    drive(work, 'dump tree datasets.json', 'datatable')
    datasets = tree(work, 'datasets')
    assert not any(n['name'] == 'gallery-section' for n in datasets)
    options = [('10k', '10000'), ('100k', '100000'), ('500k', '500000'),
               ('1000k', '1000000'), ('2000k', '2000000'), ('10k', '10000')]
    assert not any(n['text'] == '可编辑样例' for n in datasets)
    assert len(controls(datasets, 'DataTableControl')) == 1
    table = controls(datasets, 'DataTableControl')[0]
    row_h = tab(datasets, 'work-order-dataset', '10k')['h']
    header = f"{table['x']} {table['y']} {table['w'] - 24} {row_h}"
    end = center(datasets, '末行')
    commands = [f"click {point(tab(datasets, 'work-order-dataset', label))}\nwait 220\n"
                f"move 1 1\nredraw full\ndump pixels header-{i}.zpx {header}\n"
                f"dump tree top-{i}.json\nclick {end}\nwait 220\ndump tree end-{i}.json"
                for i, (label, _) in enumerate(options)]
    commands.append(f"click {center(datasets, '新增行')}\nwait 220\ndump tree appended.json")
    drive(work, '\n'.join(commands), 'datatable')
    def layout(nodes):
        widgets = [n for n in nodes if n['kind'] in ('DataTableControl', 'Switch') or
                   n['name'] in ('virtual-row', '新增行', '跳转', '末行')]
        return [(n['id'], n['x'], n['y'], n['w'], n['h']) for n in widgets]
    baseline = layout(tree(work, 'top-0'))
    for i, (_, count) in enumerate(options):
        top = tree(work, f'top-{i}')
        assert pixels(work, f'header-{i}') == pixels(work, 'header-0'), count
        assert next(n for n in top if n['name'] == 'virtual-row')['value'] == '1'
        at_end = tree(work, f'end-{i}')
        assert next(n for n in at_end if n['name'] == 'work-order-count')['text'] == count + ' 行'
        assert next(n for n in at_end if n['name'] == 'virtual-row')['value'] == count
        assert layout(top) == layout(at_end) == baseline, (count, layout(top), baseline)
    appended = tree(work, 'appended')
    assert next(n for n in appended if n['name'] == 'work-order-count')['text'] == '10001 行'
    last = point(tab(datasets, 'work-order-dataset', '2000k'))
    drive(work, f"""click {last}
wait 220
move 1 1
redraw full
dump pixels virtual-first.zpx
click {end}
wait 300
move 1 1
redraw full
dump pixels virtual-last.zpx""", 'datatable')
    assert pixels(work, 'virtual-first') != pixels(work, 'virtual-last')

    # Keep the first task name edited across both growth and shrinkage.
    first = point(tab(datasets, 'work-order-dataset', '10k'))
    x, y = table['x'] + 9 * row_h, table['y'] + row_h + row_h // 2
    strip = f'{x - row_h} {y - row_h // 3} {2 * row_h} {2 * row_h // 3}'
    drive(work, f"""move 1 1
redraw full
dump pixels original-name.zpx {strip}
click {x} {y}
wait 150
type SKU42
wait 200
keydown 13
keyup 13
wait 240
move 1 1
redraw full
dump pixels edited-name.zpx {strip}
click {last}
move 1 1
wait 300
redraw full
dump pixels large-name.zpx {strip}
click {first}
move 1 1
wait 300
redraw full
dump pixels restored-name.zpx {strip}""", 'datatable')
    assert pixels(work, 'original-name') != pixels(work, 'edited-name')
    assert pixels(work, 'edited-name') == pixels(work, 'large-name') == pixels(work, 'restored-name')


def check_table_filter_row(work, skin):
    def run(commands):
        drive(work, commands, 'datatable', skin)

    def value(tag, name):
        return next(n['value'] for n in tree(work, tag) if n['name'] == name)

    def focused(tag, name):
        return any(n['focused'] and n['name'] == name for n in overlay(work, tag))

    start = 'resize 1280 820\nwait 400\nmove 1 1\nredraw full\n'
    run(start + 'dump tree filter-home.json')
    home = tree(work, 'filter-home')
    toggle = center(home, '筛选行')
    start += f'click {toggle}\nwait 300\n'
    run(start + 'dump tree filter-show.json')
    shown = tree(work, 'filter-show')
    field = next(n for n in shown if n['name'] == 'filter:0')
    table = next(n for n in shown if n['name'] == 'work-orders')
    first = point(field)
    x = field['x'] + field['w'] - field['h'] // 2
    header_y = (table['y'] + field['y']) // 2
    esc = 'keydown 27\nkeyup 27\n'
    commands = start + f'click {first}\ntype WO-99\n'
    for tag, action in [
        ('hidden', f'click {toggle}\n'), ('restored', f'click {toggle}\n'),
        ('enter', f'click {first}\nkeydown 13\nkeyup 13\n'),
        ('clear', f'click {first}\n{esc}'), ('escape', esc),
        ('button', f"click {first}\ntype WO-99\nwait 200\nclick {x} {field['y'] + field['h'] // 2}\n"),
    ]:
        commands += f'wait 180\nev 19\n{action}wait 200\nev 19\ndump tree filter-{tag}.json\n'
    menu = (f"click {first}\ntype WO-2\nwait 200\nclick {center(shown, 'filter:1')}\n"
            f'type TEST\nwait 200\nclick {x} {header_y}\nwait 400\n')
    run(commands + menu + 'dump tree filter-menu.json')
    assert not any(n['name'] == 'filter:0' for n in tree(work, 'filter-hidden'))
    assert value('filter-restored', 'filter:0') == value('filter-enter', 'filter:0') == 'WO-99'
    assert value('filter-clear', 'filter:0') == value('filter-button', 'filter:0') == ''
    assert focused('filter-enter', 'work-orders') and focused('filter-clear', 'filter:0')
    assert focused('filter-escape', 'work-orders')
    clear = next(n for n in overlay(work, 'filter-menu') if n['kind'] == 'Button' and n['text'] == '清除筛选')
    run(start + menu + f'click {point(clear)}\nwait 400\ndump tree filter-column.json')
    assert value('filter-column', 'filter:0') == '' and value('filter-column', 'filter:1') == 'TEST'

    # Cancel a broad background query while typing, then verify both extremes of the view.
    large = point(tab(home, 'work-order-dataset', '2000k'))
    end = center(home, '末行')
    run(start + f'click {large}\nwait 500\nclick {first}\ntype WO-1\nwait 50\n{esc}'
        f'type WO-2000000\nwait 2300\nclick {end}\nwait 250\ndump tree filter-one.json\n'
        f'click {first}\n{esc}wait 1500\nclick {end}\nwait 400\ndump tree filter-all.json')
    assert value('filter-one', 'filter:0') == 'WO-2000000'
    assert value('filter-one', 'virtual-row') == '1'
    assert len([n for n in tree(work, 'filter-one') if n['kind'] == 'Checkbox' and not n['name']]) == 2
    assert value('filter-all', 'filter:0') == '' and value('filter-all', 'virtual-row') == '2000000'

    # Search beyond the first 512 choices, refine to no matches, then backspace and clear.
    opened = (start + f'click {large}\nwait 1100\nmove {x} {header_y}\nwait 200\n'
              f'click {x} {header_y}\nwait 5000\n')
    run(opened + 'dump tree id-menu.json')
    search = next(n for n in overlay(work, 'id-menu') if n['kind'] == 'Input' and n['name'] == 'input'
                  and n['y'] > field['y'])
    clear = f"{search['x'] + search['w'] - search['h'] // 2} {search['y'] + search['h'] // 2}"
    run(opened + f'click {point(search)}\ntype WO-\nwait 30\ntype 200\nwait 30\ntype 0000\n'
        'wait 5000\ndump tree id-found.json\ntype 1\nwait 200\ndump tree id-empty.json\n'
        'keydown 8\nev 6 0 0 0 8\nkeyup 8\nwait 200\ndump tree id-back.json\n'
        f'click {clear}\nwait 250\ndump tree id-reset.json')

    def choices(tag):
        return [n['text'] for n in overlay(work, tag) if n['kind'] == 'Checkbox' and n['text'].startswith('WO-')]

    assert choices('id-found') == choices('id-back') == ['WO-2000000']
    assert not choices('id-empty')
    assert choices('id-reset') == choices('id-menu') and choices('id-reset')[0] == 'WO-1'

    # Overflow is paged inside one line. The last column is initially outside the narrow viewport.
    conditions = [(0, 'WO-99'), (4, '1'), (5, '1'), (6, '2')]
    narrow = start + ''.join(f"click {center(shown, f'filter:{col}')}\ntype {text}\nwait 240\n"
                             for col, text in conditions)
    narrow += f"click {center(shown, '筛选面板')}\nwait 350\nresize 800 600\nwait 450\n"
    run(narrow + 'dump tree filter-narrow.json')
    compact = tree(work, 'filter-narrow')
    more = center(compact, 'filter-more')
    assert not any(n['name'] == 'filter:6' for n in compact)
    assert len([n for n in compact if n['name'] == 'filter-open:1:0']) == 1
    second = narrow + f'click {more}\nwait 350\n'
    run(second + 'dump tree filter-second.json')
    page = tree(work, 'filter-second')
    jump = center(page, 'filter-open:1:6')
    remove = center(page, 'filter-remove:1:6')
    clear = center(page, 'filter-clear')
    run(second + f'click {jump}\nwait 350\nev 19\ndump tree filter-jump.json\n'
        f'click {remove}\nwait 350\nev 19\ndump tree filter-removed.json\n'
        f'click {clear}\nwait 350\ndump tree filter-reset.json')
    assert focused('filter-jump', 'filter:6') and value('filter-jump', 'filter:6') == '2'
    assert focused('filter-removed', 'work-orders') and value('filter-removed', 'filter:6') == ''
    assert value('filter-removed', 'filter:0') == 'WO-99'
    assert not any(n['name'].startswith('filter-remove:') for n in tree(work, 'filter-reset'))

    # Menu controls use physical coordinates. Use the actual header hit area and slider geometry.
    cost = next(n for n in shown if n['name'] == 'filter:6')
    regions = sorted((n for n in shown if n['kind'] == 'DataTableInputRegion'
                      and n['y'] == table['y'] and cost['x'] < n['x'] < cost['x'] + cost['w']),
                     key=lambda n: n['x'])
    icon = point(regions[-2])
    opened = start + f'move {icon}\nwait 220\nclick {icon}\nwait 450\n'
    run(opened + 'dump tree cost-menu.json')

    def action(tag, caption):
        return point(next(n for n in overlay(work, tag) if n['kind'] == 'Button' and n['text'] == caption))

    def bounds(tag):
        return sorted((n for n in overlay(work, tag) if n['kind'] == 'Input' and n['name'] == 'input'
                       and n['y'] > cost['y']), key=lambda n: n['x'])

    search = bounds('cost-menu')[0]
    clear_x = search['x'] + search['w'] - search['h'] // 2
    commands = opened + f'click {point(search)}\ntype 17995\nwait 250\ndump tree cost-search.json\n'
    commands += f"click {clear_x} {search['y'] + search['h'] // 2}\nwait 250\ndump tree cost-clear.json\n"
    commands += f"click {action('cost-menu', '数值')}\nwait 300\n"
    run(commands + 'dump tree cost-range.json')
    assert bounds('cost-search')[0]['value'] == '17995' and bounds('cost-clear')[0]['value'] == ''
    initial = bounds('cost-range')
    assert len(initial) == 2
    slider = next(n for n in overlay(work, 'cost-range') if n['kind'] == 'Slider')
    y = slider['y'] + slider['h'] // 2
    begin = f"{slider['x'] + slider['w'] // 8} {y}"
    end_drag = f"{slider['x'] + slider['w'] // 4} {y}"
    commands += f'click {point(initial[1])}\nkeydown 65 1\nkeyup 65 1\ntype 16666.73\nwait 180\n'
    commands += f'move {begin}\nev 2 {begin} 0\nmove {end_drag}\nev 3 {end_drag} 0\nwait 300\n'
    run(commands + f'dump tree cost-drag.json\n{esc}wait 250\ndump tree cost-cancel.json')
    low, high = bounds('cost-drag')
    assert float(initial[0]['value']) < float(low['value']) < float(high['value']) and high['value'] == '16666.73'
    assert not any(n['name'] == 'filter-open:0:6' for n in tree(work, 'cost-drag'))
    assert not any(n['kind'] == 'Slider' for n in overlay(work, 'cost-cancel'))
    assert not any(n['name'] == 'filter-open:0:6' for n in tree(work, 'cost-cancel'))
    commands += f"click {action('cost-drag', '全范围')}\nwait 250\ndump tree cost-reset.json\n"
    commands += f"click {end_drag}\nwait 200\nclick {action('cost-drag', '应用')}\nwait 450\n"
    run(commands + 'dump tree cost-applied.json')
    assert [n['value'] for n in bounds('cost-reset')] == [n['value'] for n in initial]
    assert any(n['name'] == 'filter-open:0:6' for n in tree(work, 'cost-applied'))


def check_table_workspace(work):
    for page, table_id, virtual in (('datatable', 'work-orders', False),
                                    ('datatable', 'work-orders', True),
                                    ('data', 'structured-table', False)):
        prefix = f'{table_id}-{"virtual" if virtual else "default"}'
        section = ''
        if virtual:
            datasets = tree(work, 'datasets')
            section = f"click {point(tab(datasets, 'work-order-dataset', '2000k'))}\nwait 250\n"
        sizes = ((1280, 820), (800, 600), (1280, 820))
        commands = [section] + [f'resize {w} {h}\nredraw full\ndump tree {prefix}-{i}.json'
                                for i, (w, h) in enumerate(sizes)]
        drive(work, '\n'.join(commands), page)
        layout = []
        for i in range(len(sizes)):
            nodes = tree(work, f'{prefix}-{i}')
            table = next(n for n in nodes if n['name'] == table_id)
            footer = next(n for n in nodes if n['kind'] == 'StatusBar')
            header = next(n for n in nodes if n['name'] == 'gallery-title')
            gap = footer['y'] - (table['y'] + table['h'])
            assert table['x'] == header['x'] and 0 <= gap <= 120, (table_id, i, table, gap)
            layout.append((table['x'], table['y'], table['w'], table['h']))
        assert layout[0] == layout[2] and layout[0][3] > layout[1][3] + 100, (table_id, layout)


def check_chat_workspace(work):
    drive(work, 'resize 1280 820\ndump tree chat-tabs.json', 'advanced')
    tabs = tree(work, 'chat-tabs')
    entry = point(tab(tabs, 'gallery-section', '富文本聊天'))
    drive(work, f"""resize 1280 820
click {entry}
wait 350
dump tree chat-wide.json
move 1 1
redraw full
dump pixels chat-aligned.zpx
resize 800 600
dump tree chat-narrow.json
resize 1280 820
dump tree chat-restored.json""", 'advanced')
    widths = []
    for size in ('wide', 'narrow', 'restored'):
        nodes = tree(work, f'chat-{size}')
        named = {n['name']: n for n in nodes}
        chat = named['gallery-chat']
        composer = named['chat-input']
        section = named['gallery-section']
        head = next(n for n in nodes if n['text'].startswith('ChatView 富文本'))
        assert chat['x'] == composer['x'] == head['x'] == section['x'], size
        assert chat['x'] + chat['w'] == section['x'] + section['w'], size
        assert composer['y'] >= chat['y'] + chat['h'], size
        widths.append(chat['w'])
    assert widths[0] == widths[2] > widths[1] > 0, widths


def check_sidebar_alignment(work):
    finishes = ('shanmo', 'zhusha', 'slate')
    for skin in ('porcelain', 'obsidian', 'liquid', *finishes):
        capture = 'move 1 1\nwait 350\nredraw full\ndump pixels surface.zpx\n' if skin in finishes else ''
        drive(work, f'resize 1280 820\ndump tree wide.json\n{capture}resize 800 600\ndump tree narrow.json',
              'overview', skin)
        for size in ('wide', 'narrow'):
            nodes = tree(work, size)
            search = next(n for n in nodes if n['name'] == 'gallery-search')
            nav = [n for n in nodes if n['name'].startswith('nav-')]
            assert len(nav) == 10
            assert all((n['x'], n['w']) == (search['x'], search['w']) for n in nav), (skin, size)
            assert len({n['h'] for n in nav}) == 1
            brand = next(n for n in nodes if any(c['text'] == 'Zan GUI Gallery' for c in n['kids']))
            brand_edges = [c['x'] for c in brand['kids']]
            nav_edges = [c['x'] for c in nav[0]['kids']]
            assert brand_edges == nav_edges, (skin, size, brand_edges, nav_edges)
            gaps = [b['y'] - a['y'] - a['h'] for a, b in zip(nav, nav[1:])]
            assert len(set(gaps)) == 1 and gaps[0] > 0
            title = next(n for n in nodes if n['name'] == 'gallery-title')
            directory = next(n for n in nodes if n['text'] == '组件分类目录')
            tokens = next(n for n in nodes if n['text'] == '语义色彩')
            assert title['x'] == tokens['x'] == directory['x'], (skin, size)
            surfaces = [n for n in controls(nodes, 'Panel') if n['name'] == 'card']
            header, palette = surfaces[1:3]
            grid = controls(nodes, 'Grid')[0]
            tiles = controls(nodes, 'Card')
            assert len(tiles) == 9
            assert len({(n['x'], n['w']) for n in (header, palette, grid)}) == 1, (skin, size)
            assert tiles[0]['x'] == palette['x']
            assert max(n['x'] + n['w'] for n in tiles) == palette['x'] + palette['w']
            gap = palette['y'] - header['y'] - header['h']
            assert gap > 0 and directory['y'] - palette['y'] - palette['h'] == gap, (skin, size, gap)
            assert grid['y'] - directory['y'] - directory['h'] == gap, (skin, size, gap)
            for a, b in zip(tiles, tiles[1:]):
                axis, length = ('x', 'w') if a['y'] == b['y'] else ('y', 'h')
                assert b[axis] - a[axis] - a[length] == gap, (skin, size, axis, gap)
            for tile in tiles:
                button = controls(list(visible(tile)), 'Button')[0]
                assert button['x'] + button['w'] <= tile['x'] + tile['w']
                assert button['x'] > tile['x'] + tile['w'] // 2
            if size == 'wide' and skin in finishes:
                # The blank space below the last nav item used to lose the texture entirely.
                last = nav[-1]
                x, y = last['x'] + 16, last['y'] + last['h'] + 16
                surface = pixels(work, 'surface')
                stride = nodes[0]['w'] * 4
                assert (y + 32) * stride <= len(surface)
                varied = 0
                for row in range(y, y + 32):
                    start = row * stride + 4 * x
                    colors = {surface[i:i+3] for i in range(start, start + 4 * 96, 4)}
                    varied += len(colors) > 1
                assert varied >= 16, (skin, varied)


def check_tab_hover_animation(work, skin, start, nodes):
    active = point(tab(nodes, 'gallery-section', '加载与骨架屏'))
    neighbor = point(tab(nodes, 'gallery-section', '空状态与结果'))
    start += f'\nclick {active}\nmove 1 1\nwait 700\n'
    drive(work, start + 'dump tree loading.json', 'feedback', skin)
    items = [n for n in tree(work, 'loading') if n['kind'] in ('Spin', 'Skeleton')]
    assert {n['kind'] for n in items} == {'Spin', 'Skeleton'}, skin
    commands = [start] + [f'move {active if i % 2 else neighbor}\nwait 37\n' for i in range(9)]
    # Stop on a different tab and let hover transitions finish. No forced repaint
    # here, as it would restart a spinner whose animation request was lost.
    commands.append('wait 650\n')
    for i in range(6):
        commands.append('wait 227\n')
        commands.extend(f'dump pixels hover-{i}-{j}.zpx {region(n)}\n' for j, n in enumerate(items))
    drive(work, ''.join(commands), 'feedback', skin)
    for j, item in enumerate(items):
        frames = {pixels(work, f'hover-{i}-{j}') for i in range(6)}
        assert len(frames) >= (3 if item['kind'] == 'Spin' else 2), (skin, item['kind'], region(item))


def check_message_stack(work, skin='porcelain'):
    start = 'resize 1280 820\nmove 1 1\nwait 400\nredraw full'
    drive(work, f'{start}\ndump tree feedback-start.json', 'feedback', skin)
    nodes = tree(work, 'feedback-start')
    check_tab_hover_animation(work, skin, start, nodes)
    info = center(nodes, '保存草稿')
    success = center(nodes, '底部提示')
    undo = center(nodes, '归档记录')
    notify = center(nodes, '导出通知')
    retry = center(nodes, '重新同步')
    alert = center(nodes, '提示对话框')
    # A native window can lose foreground during a wait. Event 19 replays
    # FocusGained and can only restore a still-valid endpoint saved on blur.
    cards = f'{start}\nclick {notify}\nclick {undo}\nclick {success}\nmove 1 1\nwait 400\nredraw full'
    drive(work, f'''{cards}
ev 19
dump tree messages.json
dump pixels messages.zpx
keydown 117
keyup 117
wait 200
ev 19
dump tree notice-focus.json
ev 9
dump tree notice-blur.json
ev 19
dump tree notice-resume.json
keydown 9
keyup 9
dump tree notice-close.json
keydown 27
keyup 27
dump tree notice-exit.json
resize 800 600
wait 400
redraw full
dump tree notice-small.json
dump pixels notice-small.zpx''', 'feedback', skin)

    def focused(tag):
        return [n['text'] for n in overlay(work, tag) if n['focused']]

    def target(tag, text):
        return next(n for n in overlay(work, tag) if n['text'] == text and n['pointerHit'])

    assert focused('notice-focus') == focused('notice-resume') == ['查看'], skin
    assert not focused('notice-blur'), skin
    assert focused('notice-close') == [''], skin
    assert focused('messages') == focused('notice-exit') == ['底部提示'], skin
    undo_target = target('messages', '撤销')
    assert undo_target['x'] < target('messages', '查看')['x'], skin
    assert target('notice-small', '撤销')['y'] > target('notice-small', '查看')['y'], skin
    drive(work, f'''{cards}
ev 9
click {point(undo_target)}
ev 19
move 1 1
wait 350
ev 19
dump tree undo-complete.json
keydown 117
keyup 117
keydown 13
keyup 13
move 1 1
wait 450
redraw full
dump tree notice-side.json
dump pixels notice-side.zpx
keydown 27
keyup 27
wait 350
ev 19
dump tree notice-return.json
click {retry}
wait 400
dump tree retry-complete.json
click {info}
click {alert}
wait 450
redraw full
dump tree alert-dialog.json
dump pixels alert-dialog.zpx
keydown 27
keyup 27
wait 350
ev 19
dump tree alert-return.json''', 'feedback', skin)
    assert focused('undo-complete') == ['底部提示'], skin
    assert any(n['text'] == '已恢复 3 条记录' for n in tree(work, 'undo-complete')), skin
    assert not any(n['text'] == '撤销' for n in overlay(work, 'undo-complete')), skin
    assert not any(n['text'] in ('查看', '导出通知') for n in overlay(work, 'notice-side')), skin
    assert focused('notice-return') == ['底部提示'], skin
    assert any(n['text'] == '连接已恢复，草稿已同步。' for n in tree(work, 'retry-complete')), skin
    target('alert-dialog', '确定')
    assert focused('alert-return') == ['提示对话框'], skin

    start += f"\nclick {point(tab(nodes, 'gallery-section', 'Layer 弹层'))}\nwait 350\nredraw full"
    drive(work, f'{start}\ndump tree layer-start.json\ndump pixels layer-start.zpx', 'feedback', skin)
    nodes = tree(work, 'layer-start')
    drive(work, f'''{start}
click {center(nodes, '确认提交')}
wait 400
redraw full
dump tree layer-confirm.json
keydown 27
keyup 27
click {center(nodes, '重命名')}
wait 400
redraw full
ev 19
dump tree layer-editor.json
keydown 27
keyup 27
click {center(nodes, '模拟加载')}
wait 300
redraw full
dump tree layer-loading.json
dump pixels layer-loading.zpx
wait 1800
ev 19
dump tree layer-loaded.json
click {center(nodes, '上方提示')}
move 1 1
wait 400
redraw full
dump pixels layer-tip.zpx''', 'feedback', skin)
    target('layer-confirm', '确定')
    target('layer-confirm', '取消')
    assert any(n['kind'] == 'Input' and n['focused'] and n['value'] == '12 月销售报表'
               for n in overlay(work, 'layer-editor')), skin
    assert not overlay(work, 'layer-loading'), skin
    target('layer-loaded', '模拟加载')
    report = center(nodes, '报表详情')
    drive(work, f'''{start}
click {report}
wait 450
redraw full
dump tree layer-page.json
dump pixels layer-page.zpx''', 'feedback', skin)
    def caption(tag, name):
        return next(n for n in overlay(work, tag) if n['name'] == 'layer-' + name and n['pointerHit'])

    maximize = point(caption('layer-page', 'maximize'))
    minimize = point(caption('layer-page', 'minimize'))
    drive(work, f'''{start}
click {report}
wait 450
click {maximize}
move 1 1
wait 400
redraw full
dump tree layer-full.json''', 'feedback', skin)
    restore = caption('layer-full', 'restore')
    assert restore['x'] > caption('layer-page', 'maximize')['x'], skin
    drive(work, f'''{start}
click {report}
wait 450
click {maximize}
wait 400
click {point(restore)}
wait 400
redraw full
dump tree layer-restored.json
click {point(target('layer-page', '完成'))}
wait 350
ev 19
dump tree layer-done.json''', 'feedback', skin)
    assert point(caption('layer-restored', 'maximize')) == maximize, skin
    assert focused('layer-done') == ['报表详情'], skin

    x, y = map(int, minimize.split())
    delta = caption('layer-page', 'minimize')['w']
    x -= 4 * delta
    opened = f'{start}\nclick {report}\nwait 450'
    drive(work, f"""{opened}
ev 2 {x} {y}
move {x+delta} {y+delta}
move {x+2*delta} {y+delta}
ev 3 {x+2*delta} {y+delta}
move 1 1
wait 250
redraw full
dump tree layer-moved.json
click {x+2*delta} {y+delta}
click {x+2*delta} {y+delta}
wait 250
redraw full
dump tree layer-double.json""", 'feedback', skin)
    original = caption('layer-page', 'maximize')
    moved = caption('layer-moved', 'maximize')
    assert (moved['x'] - original['x'], moved['y'] - original['y']) == (2*delta, delta), skin
    assert point(caption('layer-double', 'restore')) == point(restore), skin
    minimized = f'{opened}\nclick {minimize}\nmove 1 1\nwait 250\nredraw full'
    drive(work, f"""{minimized}
dump tree layer-minimized.json
keydown 117
keyup 117
wait 250
redraw full
dump tree layer-f6.json""", 'feedback', skin)
    resume = caption('layer-minimized', 'resume')
    assert resume['text'] == '报表详情' and resume['y'] > moved['y'], skin
    assert point(caption('layer-f6', 'maximize')) == maximize, skin
    drive(work, f"""{minimized}
click {point(resume)}
wait 250
redraw full
dump tree layer-resumed.json""", 'feedback', skin)
    assert point(caption('layer-resumed', 'maximize')) == maximize, skin

    check_layer_examples(work, skin, start, nodes)


def check_layer_examples(work, skin, start, nodes):
    # Read positions from the rendered controls so the same script works at different DPI.
    def click(label):
        return f'click {center(nodes, label)}\n'

    def sample(tag):
        return f'move 1 1\nwait 360\nredraw full\ndump tree {tag}.json\n'

    def single(tag):
        buttons = overlay(work, tag)
        assert len(buttons) == 1 and buttons[0]['pointerHit'], (skin, tag, buttons)
        return buttons[0]

    commands = [start + '\n', click('多条提示'), sample('tip-pair'), 'dump pixels tip-pair.zpx\n',
                click('清空气泡'), sample('tips-clear'), 'dump pixels tips-clear.zpx\n',
                click('常驻操作'), sample('tip-pin'), 'ev 19\nkeydown 117\nkeyup 117\ndump tree tip-focus.json\n',
                'keydown 13\nkeyup 13\n', sample('tip-end')]
    drive(work, ''.join(commands), 'feedback', skin)
    blue = bytes((0xae, 0x56, 0x31, 0xff))
    assert pixels(work, 'tip-pair').count(blue) > pixels(work, 'tips-clear').count(blue) + 300, skin
    assert any(n['text'] == '知道了' and n['focused'] for n in overlay(work, 'tip-focus')), skin
    assert not any(n['text'] == '知道了' for n in overlay(work, 'tip-end')), skin

    # Freeze the gallery clock to distinguish a real transition from a redraw of its end state.
    commands = [start + '\n', 'freeze clock 10000\n', click('旋转'),
                'move 1 1\nredraw full\nfreeze clock 10080\nredraw full\ndump pixels turning.zpx\n',
                'freeze clock 10500\nredraw full\ndump pixels turned.zpx\ndump tree turned.json\nunfreeze clock']
    drive(work, ''.join(commands), 'feedback', skin)
    replay = point(next(n for n in overlay(work, 'turned') if n['text'] == '重播动画'))
    assert pixels(work, 'turning') != pixels(work, 'turned'), skin
    commands = [start + '\n', click('旋转'), 'wait 480\n', f'click {replay}\n', sample('replayed'),
                'keydown 27\nkeyup 27\n', click('无动画'), sample('no-animation'), 'keydown 27\nkeyup 27\n',
                click('撤销操作'), click('成功消息'), click('底部轻提示'), sample('message-kinds'),
                click('清空提示'), sample('no-messages')]
    drive(work, ''.join(commands), 'feedback', skin)
    assert any(n['text'] == '重播动画' for n in overlay(work, 'replayed')), skin
    assert [n['text'] for n in overlay(work, 'no-animation')] == ['', '关闭预览'], skin
    assert any(n['text'] == '撤销' for n in overlay(work, 'message-kinds')), skin
    assert not any(n['text'] == '撤销' for n in overlay(work, 'no-messages')), skin

    commands = [start + '\n']
    for i, label in enumerate(('左上角', '顶部居中', '右上角', '左侧居中', '正中央', '右侧居中',
                               '左下角', '底部居中', '右下角', '从左滑入', '从右滑入', '从上滑入', '从下滑入')):
        commands += [click(label), sample(f'position{i}'), 'keydown 27\nkeyup 27\nwait 100\n']
    commands += [click('多层弹窗'), sample('draft-editor')]
    drive(work, ''.join(commands), 'feedback', skin)
    places = [single(f'position{i}') for i in range(13)]
    for i in range(3):
        row, col = places[3*i:3*i+3], places[i:9:3]
        assert row[0]['x'] < row[1]['x'] < row[2]['x'] and len({b['y'] for b in row}) == 1, (skin, row)
        assert col[0]['y'] < col[1]['y'] < col[2]['y'] and len({b['x'] for b in col}) == 1, (skin, col)
    assert places[9]['x'] < places[10]['x'] and places[11]['y'] < places[12]['y'], skin
    commands = [start + '\n', click('显示遮罩'), sample('no-shade'), click('Esc 关闭'), click('3 秒后关闭'),
                click('正中央'), sample('timed-open'), 'keydown 27\nkeyup 27\n', sample('timed-escape'),
                'wait 3100\n', sample('timed-closed')]
    drive(work, ''.join(commands), 'feedback', skin)
    assert not next(n for n in tree(work, 'no-shade') if n['name'] == '点击遮罩关闭')['enabled'], skin
    assert region(single('timed-open')) == region(single('timed-escape')), skin
    assert any(n['text'] == '正中央' for n in overlay(work, 'timed-closed')), skin
    second = point(next(n for n in overlay(work, 'draft-editor') if n['text'] == '打开第二层'))
    edit = point(next(n for n in overlay(work, 'draft-editor') if n['kind'] == 'Input'))
    commands = [start + '\n', click('多层弹窗'), 'wait 400\n',
                f'click {edit}\nkeydown 65 1\nkeyup 65 1\ntype draft\nclick {second}\n',
                sample('draft-preview'), 'dump pixels draft-preview.zpx\nkeydown 27\nkeyup 27\n',
                sample('draft-return'), 'keydown 27\nkeyup 27\n', click('填写备注'), sample('memo'),
                'keydown 27\nkeyup 27\n', click('选项卡'), sample('layer-tabs'), 'keydown 27\nkeyup 27\n',
                click('固定通知'), click('固定通知'), click('追加通知'), sample('pair'),
                click('关闭固定通知'), sample('remaining'), click('追加通知'), click('关闭最新一条'),
                sample('latest'), click('清空通知'), sample('clear'),
                'resize 800 600\n', sample('layer-small'), 'dump pixels layer-small.zpx']
    drive(work, ''.join(commands), 'feedback', skin)
    assert {'返回第一层', '关闭两层'} <= {n['text'] for n in overlay(work, 'draft-preview')}, skin
    assert any(n['kind'] == 'Input' and n['value'] == 'draft' for n in overlay(work, 'draft-return')), skin
    assert any(n['kind'] == 'TextArea' for n in overlay(work, 'memo')), skin
    assert len(overlay(work, 'layer-tabs')) == 4, skin
    counts = [len(overlay(work, tag)) for tag in ('pair', 'remaining', 'latest', 'clear')]
    assert [count - counts[-1] for count in counts] == [2, 1, 1, 0], (skin, counts)
    small = tree(work, 'layer-small')
    assert center(small, '左上角') and center(small, '从左滑入')
    assert all(n['x'] >= 0 and n['x'] + n['w'] <= small[0]['w'] for n in controls(small, 'Button')), skin
    check_layer_tasks(work, skin)


def check_layer_tasks(work, skin):
    start = 'resize 1280 820\nmove 1 1\nwait 400\nredraw full\n'
    drive(work, start + 'dump tree layer-direct.json', 'layer', skin)
    nodes = tree(work, 'layer-direct')

    def click(label):
        return f'click {center(nodes, label)}\n'

    def sample(tag):
        return f'move 1 1\nwait 400\nredraw full\ndump tree {tag}.json\n'

    escape = 'keydown 27\nkeyup 27\nwait 120\n'
    opened = start + click('多窗口模式') + 'wait 420\n'
    drive(work, opened + sample('stack-three') + escape + sample('stack-two')
          + escape + sample('stack-one') + escape + sample('stack-empty'), 'layer', skin)

    def front(tag):
        return next(n for n in overlay(work, tag) if n['name'] == 'layer-minimize' and n['pointerHit'])

    first, second, third = (front('stack-' + tag) for tag in ('one', 'two', 'three'))
    assert all(first[k] < second[k] < third[k] for k in ('x', 'y')), (skin, first, second, third)
    assert not any(n['name'] == 'layer-minimize' for n in overlay(work, 'stack-empty')), skin
    x, y = map(int, point(first).split())
    drive(work, opened + f"click {x - 4 * first['w']} {y}\n" + sample('stack-raised')
          + escape + sample('stack-next') + escape + sample('stack-last'), 'layer', skin)
    assert point(front('stack-raised')) == point(first), skin
    assert point(front('stack-next')) == point(third), skin
    assert point(front('stack-last')) == point(second), skin

    commands = [start]
    for i, label in enumerate(('旋转指示', '进度条', '环形进度', '仪表进度')):
        commands += [click(label), sample(f'load{i}'), f'dump pixels load{i}.zpx\n', escape]
    commands += [click('密令输入'), sample('masked'), escape, click('自定义按钮'), sample('choices'), escape,
                 click('无标题栏'), sample('untitled'), escape, click('全屏打开'), sample('fullscreen')]
    drive(work, ''.join(commands), 'layer', skin)
    coords = []
    for i in range(4):
        cancel, = overlay(work, f'load{i}')
        assert cancel['text'] == '取消加载' and cancel['pointerHit'], (skin, i, cancel)
        coords.append(point(cancel))
    assert any(n['kind'] == 'Input' for n in overlay(work, 'masked')), skin
    assert {'继续编辑', '放弃修改', '保存草稿'} <= {n['text'] for n in overlay(work, 'choices')}, skin
    assert [n['text'] for n in overlay(work, 'untitled')] == ['返回图库'], skin
    restore = next(n for n in overlay(work, 'fullscreen') if n['name'] == 'layer-restore')
    commands = [start, click('全屏打开'), 'wait 400\n', f'click {point(restore)}\n', sample('normal'), escape,
                click('进度条'), 'wait 450\n', f'click {coords[1]}\n', sample('cancelled'),
                click('环形进度'), 'wait 800\n', sample('still-active'), 'wait 2200\n', sample('finished'),
                click('关闭倒计时'), sample('tick1'), 'wait 1200\n', sample('tick2'), 'wait 3300\n', sample('expired')]
    drive(work, ''.join(commands), 'layer', skin)
    actual = next(n for n in overlay(work, 'normal') if n['name'] == 'layer-maximize')
    assert actual['x'] < restore['x'], skin
    for tag in ('cancelled', 'finished', 'expired'):
        assert any(n['text'] == '环形进度' and n['pointerHit'] for n in overlay(work, tag)), (skin, tag)
    assert [n['text'] for n in overlay(work, 'still-active')] == ['取消加载'], skin
    labels = [next(n['text'] for n in overlay(work, tag) if n['text'].startswith('知道了 ('))
              for tag in ('tick1', 'tick2')]
    assert labels[0] != labels[1], (skin, labels)


def check_choices(work):
    nodes = tree(work, 'deep')
    choice = point(tab(nodes, 'gallery-section', '选择控件'))
    rating_tab = point(tab(nodes, 'gallery-section', '滑块与评分'))
    choices = f'click {choice}\nwait 350'
    drive(work, f"""{choices}
dump tree choices.json
click {rating_tab}
wait 350
dump tree ratings.json""", 'inputs')
    group = controls(tree(work, 'choices'), 'CheckboxGroup')[0]
    items = controls(group['kids'], 'Checkbox')
    assert [n['text'] for n in items] == ['Windows', 'macOS', 'Linux', 'Android', 'iOS']
    rating = controls(tree(work, 'ratings'), 'Rate')[0]
    stars = controls(rating['kids'], 'IconView')
    assert len(stars) == 5
    right = rating['x'] + rating['w'] - 2
    assert right > stars[-1]['x'] + stars[-1]['w']
    drive(work, f"""{choices}
click {point(items[3])}
wait 300
dump tree android.json
click {rating_tab}
wait 300
dump tree fresh.json
click {point(stars[1])}
wait 250
keydown 39
keyup 39
wait 300
dump tree key.json
move {right} {rating['y'] + 5}
wait 350
dump pixels blank.zpx {region(stars[-1])}
move {point(stars[-1])}
wait 350
dump pixels hover.zpx {region(stars[-1])}
move {right} {rating['y'] + 5}
wait 350
dump pixels reset.zpx {region(stars[-1])}""", 'inputs')
    selected = tree(work, 'android')
    group = controls(selected, 'CheckboxGroup')[0]
    assert [n['value'] for n in controls(group['kids'], 'Checkbox')] == ['true'] * 4 + ['false']
    assert any(n['text'] == '已选 4 项' for n in selected)
    assert not any('CheckboxGroup ->' in n['text'] for n in tree(work, 'fresh'))
    key = tree(work, 'key')
    assert controls(key, 'Rate')[0]['value'] == '3'
    assert controls(key, 'Slider')[0]['value'] == '68'
    assert pixels(work, 'blank') == pixels(work, 'reset') != pixels(work, 'hover')


def check_motion(work):
    spring = tree(work, 'nav-advanced')
    step = point(tab(spring, 'gallery-section', 'CSS 关键帧'))
    prev = point(tab(spring, 'gallery-section', '弹簧动效'))
    toggle = center(spring, '往返冲击')
    drive(work, f"""click {toggle}
click {toggle}
wait 1600
dump tree bounce.json
click {center(spring, '弹到 95%')}
click {step}
wait 250
dump tree motion.json
click {prev}
wait 100
dump tree return.json""", 'advanced')
    assert [n['value'] for n in controls(tree(work, 'bounce'), 'Progress')] == ['15', '15']
    assert [n['value'] for n in controls(tree(work, 'return'), 'Progress')] == ['95', '95']
    motion = tree(work, 'motion')
    switch = point(controls(motion, 'Switch')[0])
    tile = next(n for n in controls(motion, 'Panel')
                if any(child['text'] == '@keyframes spin' for child in n['kids']))
    spin = controls(tile['kids'], 'IconView')[0]
    drive(work, f"""click {step}
wait 350
dump pixels start.zpx {region(spin)}
wait 320
dump pixels moved.zpx {region(spin)}
click {switch}
wait 400
dump pixels still.zpx {region(spin)}
wait 320
dump pixels later.zpx {region(spin)}
click {prev}
wait 300
click {center(spring, '弹到 95%')}
wait 120
dump tree reduced.json""", 'advanced')
    assert pixels(work, 'start') != pixels(work, 'moved')
    assert pixels(work, 'still') == pixels(work, 'later')
    assert [n['value'] for n in controls(tree(work, 'reduced'), 'Progress')] == ['95', '95']


def check_chat(work):
    show = 'clickid gallery-search\ntype ChatView\nwait 400\nresize 1280 820\nredraw full'
    drive(work, show + '\ndump tree chat.json', 'advanced')
    nodes = tree(work, 'chat')
    avatars = controls(nodes, 'Avatar')
    assert len(avatars) == 4 and avatars[0]['x'] == avatars[2]['x'] > avatars[1]['x'] == avatars[3]['x']
    mode = next(n for n in nodes if n['name'] == 'chat-mode')
    y = mode['y'] + mode['h'] // 2
    drive(work, f'''{show}
clickid chat-reason-3
redraw full
dump tree expanded.json
resize 800 600
redraw full
dump tree wrapped.json
resize 1280 820
clickid chat-reason-3
clickid chat-input
type draft
click {mode['x'] + 3 * mode['w'] // 4} {y}
redraw full
dump tree record.json
click {mode['x'] + mode['w'] // 4} {y}
resize 800 600
dump tree compact.json
clickid chat-input
keydown 13
char 13
keyup 13
redraw full
dump tree sent.json
type second
clickid chat-send
resize 1280 820
dump tree button.json''', 'advanced')
    expanded = tree(work, 'expanded')
    assert any(n['text'] == '收起思考过程' for n in expanded)
    detail = controls(expanded, 'RichText')[0]
    wrapped = controls(tree(work, 'wrapped'), 'RichText')[0]
    assert wrapped['text'] == detail['text'] and wrapped['text'].startswith('夜间阅读')
    assert wrapped['w'] < detail['w'] and wrapped['h'] > detail['h'], (wrapped, detail)
    assert controls(tree(work, 'record'), 'StyledText')
    for tag, value in [('compact', 'draft'), ('sent', ''), ('button', '')]:
        page = tree(work, tag)
        by_name = {n['name']: n for n in page}
        chat, field, send = (by_name[k] for k in ('gallery-chat', 'chat-input', 'chat-send'))
        assert not controls(page, 'RichText') and field['value'] == value, tag
        assert chat['h'] > 0 and chat['y'] + chat['h'] <= field['y'], tag
        assert field['x'] + field['w'] <= send['x'] and send['y'] + send['h'] <= page[0]['h'], tag
        if tag == 'compact':
            rows = controls(page, 'Avatar')
            assert len(rows) == 4 and rows[0]['y'] >= chat['y']
            toggle = by_name['chat-reason-3']
            assert rows[-1]['y'] < toggle['y'] and toggle['y'] + toggle['h'] <= chat['y'] + chat['h']
        else:
            count = 6 if tag == 'sent' else 8
            assert any(f'当前共 {count} 条' in n['text'] for n in page), tag


if __name__ == '__main__':
    scratch = ROOT / '_scratch'
    scratch.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='gui-gallery-', dir=scratch) as folder:
        run(Path(folder))
        check_glass(Path(folder))
        check_virtual_rows(Path(folder))
        check_table_workspace(Path(folder))
        check_sidebar_alignment(Path(folder))
        check_chat_workspace(Path(folder))
        for skin in ('porcelain', 'obsidian'):
            check_table_filter_row(Path(folder), skin)
            check_message_stack(Path(folder), skin)
        check_choices(Path(folder))
        check_motion(Path(folder))
        check_chat(Path(folder))
    print('GUI gallery input passed')
