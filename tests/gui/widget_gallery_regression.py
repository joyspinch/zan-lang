"""Native gallery regression. Run after scripts/build_gallery.ps1 with python -B."""
from pathlib import Path
import tempfile

from gui_gallery_input import ROOT, controls, drive, overlay, pixels, point, region, tab, tree


WIDE = 'resize 1280 820\nmove 1 1\nwait 400\nredraw full'
NARROW = 'resize 800 600\nmove 1 1\nwait 400\nredraw full'


def headers(nodes):
    tabs = next((n for n in nodes if n['name'] == 'gallery-section'), None)
    if not tabs:
        return []
    strip = controls(tabs['kids'], 'TabsNavStrip')[0]
    buttons = controls(strip['kids'], 'Button')
    for i, b in enumerate(buttons):
        assert b['w'] > 0 and b['h'] > 0, b
        assert strip['x'] <= b['x'] and b['x'] + b['w'] <= strip['x'] + strip['w'], b
        assert strip['y'] <= b['y'] and b['y'] + b['h'] <= strip['y'] + strip['h'], b
        for prev in buttons[:i]:
            assert (prev['x'] + prev['w'] <= b['x'] or prev['y'] + prev['h'] <= b['y']), (prev, b)
    return buttons


def check_pages(work, skin):
    drive(work, f'{WIDE}\ndump tree catalog.json', 'overview', skin)
    pages = [n['name'][4:] for n in tree(work, 'catalog') if n['name'].startswith('nav-')]
    assert {'inputs', 'feedback', 'navigation', 'data', 'datatable', 'charts'} <= set(pages)
    kinds = set()
    visited = 0
    for page in pages:
        drive(work, f'{WIDE}\ndump tree wide.json\n{NARROW}\ndump tree small.json\n'
              f'{WIDE}\ndump tree restored.json', page, skin)
        wide, narrow, restored = [tree(work, tag) for tag in ('wide', 'small', 'restored')]
        buttons = headers(wide)
        assert len(buttons) == len(headers(narrow)), (skin, page)
        assert list(map(region, buttons)) == list(map(region, headers(restored))), (skin, page)
        kinds.update(n['kind'] for n in wide)
        if buttons:
            commands = [WIDE]
            for i, b in enumerate(buttons):
                commands.append(f'click {point(b)}\nwait 300\nmove 1 1\nredraw full\ndump tree section{i}.json')
            drive(work, '\n'.join(commands), page, skin)
            for i in range(len(buttons)):
                nodes = tree(work, f'section{i}')
                assert len(headers(nodes)) == len(buttons), (skin, page, i)
                section = next(n for n in nodes if n['name'] == 'gallery-section')
                assert section['value'] == str(i), (skin, page, i, section['value'])
                kinds.update(n['kind'] for n in nodes)
        visited += max(1, len(buttons))
    print(skin, visited, 'sections, visible control kinds', sorted(kinds), flush=True)
    assert {'Input', 'InputNumber', 'TextArea', 'SelectBox', 'Slider', 'DatePicker',
            'TreeView', 'VirtualList', 'DataTableControl'} <= kinds, kinds


def check_editing(work, skin):
    drive(work, f'{WIDE}\ndump tree fields.json', 'inputs', skin)
    nodes = tree(work, 'fields')
    area = controls(nodes, 'TextArea')[0]
    text = next(n for n in controls(nodes, 'Input') if n['x'] == area['x'])
    numbers = point(tab(nodes, 'gallery-section', '数字与验证码'))
    drive(work, f'''{WIDE}
click {point(text)}
type abc
keydown 65 1
keyup 65 1
char 20013
wait 250
dump tree replaced.json
keydown 90 1
keyup 90 1
wait 250
dump tree undone.json
keydown 89 1
keyup 89 1
wait 250
dump tree redone.json
click {point(area)}
keydown 65 1
keyup 65 1
char 25991
char 13
type 42
wait 300
dump tree multiline.json
click {numbers}
wait 400
dump tree digits.json''', 'inputs', skin)
    for tag, expected in [('replaced', '中'), ('undone', 'abc'), ('redone', '中')]:
        assert any(n['text'] == f'实时输入: {expected}' for n in tree(work, tag)), (skin, tag)
    assert any(n['text'] == '字数: 4' for n in tree(work, 'multiline')), skin
    otp = controls(tree(work, 'digits'), 'InputOtp')[0]
    drive(work, f'''{WIDE}
click {numbers}
wait 400
click {point(otp['kids'][0])}
type 123456
wait 350
dump tree full-code.json
keydown 36
keyup 36
keydown 39
keyup 39
type 9
wait 350
dump tree corrected-code.json''', 'inputs', skin)
    for tag, expected in [('full-code', '123456'), ('corrected-code', '193456')]:
        assert any(n['text'] == f'已输入: 6 / 6 ({expected})' for n in tree(work, tag)), (skin, tag)


def check_dialogs(work, skin):
    drive(work, f'{WIDE}\ndump tree feedback.json', 'feedback', skin)
    page = tree(work, 'feedback')
    modals = point(tab(page, 'gallery-section', '对话框与浮层'))
    drawers = point(tab(page, 'gallery-section', '抽屉与子窗口'))
    start = f'{WIDE}\nclick {modals}\nwait 400\nmove 1 1\nredraw full'
    drive(work, f'''{start}
dump tree modals.json
click {drawers}
wait 400
dump tree drawers.json''', 'feedback', skin)
    popover = controls(tree(work, 'modals'), 'Popover')[0]
    stack = '多层嵌套 Modal 栈'
    inner = '压入第二层 Modal (Layer #2)'
    side = '右侧滑出'
    left = '左侧滑出'

    def button(tag, text):
        return point(next(n for n in controls(tree(work, tag), 'Button') if n['text'] == text))

    def focused(tag):
        return [n['text'] for n in overlay(work, tag) if n['focused']]

    enter = 'keydown 13\nkeyup 13\nwait 500\nredraw full'
    escape = 'keydown 27\nkeyup 27\nwait 500\nredraw full'
    # Re-activate after waits before comparing focus across native windows.
    drive(work, f'''{start}
click {button('modals', stack)}
move 1 1
wait 500
redraw full
ev 19
dump tree outer.json
dump pixels outer.zpx
{enter}
ev 19
dump tree inner.json
dump pixels inner.zpx
{escape}
ev 19
dump tree returned.json
dump pixels returned.zpx
{escape}
ev 19
dump tree page.json
click {point(popover)}
move 1 1
wait 500
redraw full
dump pixels popover.zpx
{escape}
ev 19
dump tree popover-closed.json
dump pixels popover-closed.zpx
{enter}
dump pixels popover-keyboard.zpx
{escape}
click {drawers}
wait 400
click {button('drawers', side)}
move 1 1
wait 500
redraw full
ev 19
dump tree side.json
dump pixels side.zpx
{escape}
ev 19
dump tree side-closed.json
click {button('drawers', left)}
move 1 1
wait 500
redraw full
ev 19
dump tree left-side.json
dump pixels left-side.zpx
{escape}
ev 19
dump tree left-closed.json''', 'feedback', skin)
    assert focused('popover-closed') == [popover['text']], skin
    assert pixels(work, 'popover') == pixels(work, 'popover-keyboard') != pixels(work, 'popover-closed'), skin
    assert focused('outer') == focused('returned') == [inner], skin
    assert any(n['text'] == '返回上一层' for n in overlay(work, 'inner')), skin
    assert focused('page') == [stack] and focused('side-closed') == [side], skin
    assert any(n['text'] == '应用配置' for n in overlay(work, 'side')), skin
    assert focused('left-closed') == [left], skin
    for tag, expected in [('side', 'demo-right'), ('left-side', 'demo-left')]:
        inputs = [n for n in overlay(work, tag) if n['focused']]
        assert len(inputs) == 1 and inputs[0]['kind'] == 'Input' and inputs[0]['value'] == expected, (skin, tag)
        assert (inputs[0]['x'] < page[0]['w'] // 2) == (tag == 'left-side'), (skin, tag)
        assert next(n for n in overlay(work, tag) if n['text'] == '应用配置')['pointerHit'], (skin, tag)
    assert pixels(work, 'outer') == pixels(work, 'returned') != pixels(work, 'inner'), skin


def check_search(work, skin):
    drive(work, f'{WIDE}\ndump tree inputs.json', 'inputs', skin)
    button = tab(tree(work, 'inputs'), 'gallery-section', '选择与下拉')
    select = f'{WIDE}\nclick {point(button)}\nwait 400\nmove 1 1\nredraw full'
    drive(work, f'{select}\ndump tree choices.json', 'inputs', skin)
    box = controls(tree(work, 'choices'), 'SelectBox')[0]
    drive(work, f'''{select}
dump pixels normal.zpx {region(box)}
move {box['x'] + 8} {box['y'] + 8}
redraw full
wait 130
move {point(box)}
redraw full
wait 130
redraw full
dump pixels hover.zpx {region(box)}
move 1 1
wait 450
redraw full
dump pixels reset.zpx {region(box)}
click {point(box)}
wait 450
redraw full
dump tree opened.json
dump pixels opened.zpx
type vuL
wait 400
redraw full
dump tree filtered.json
dump pixels filtered.zpx
keydown 13
keyup 13
wait 450
dump tree committed.json
{NARROW}
dump tree narrow.json
{WIDE}
dump tree again.json''', 'inputs', skin)
    assert pixels(work, 'normal') == pixels(work, 'reset') != pixels(work, 'hover'), skin
    assert pixels(work, 'opened') != pixels(work, 'filtered'), skin
    assert len(controls(overlay(work, 'opened'), 'Button')) == 5, skin
    matched = controls(overlay(work, 'filtered'), 'Button')
    assert [n['text'] for n in matched] == ['Vulkan 1.3'], skin
    assert controls(overlay(work, 'filtered'), 'Input')[0]['text'] == 'vuL', skin
    for tag in ('committed', 'narrow', 'again'):
        assert any(n['text'] == '已选: Vulkan 1.3' for n in tree(work, tag)), (skin, tag)
    assert region(controls(tree(work, 'again'), 'SelectBox')[0]) == region(box)


def check_hierarchy(work, skin):
    drive(work, f'{WIDE}\ndump tree hierarchy-inputs.json', 'inputs', skin)
    entry = tab(tree(work, 'hierarchy-inputs'), 'gallery-section', '选择与下拉')
    select = f'{WIDE}\nclick {point(entry)}\nwait 400\nmove 1 1\nredraw full'
    drive(work, f'{select}\ndump tree hierarchy-ready.json', 'inputs', skin)
    nodes = tree(work, 'hierarchy-ready')
    area, module = controls(nodes, 'SelectBox')[-2:]
    drive(work, f'''{select}
click {point(area)}
wait 400
keydown 40
keyup 40
keydown 39
keyup 39
keydown 39
keyup 39
move 1 1
wait 500
redraw full
dump tree hierarchy-area.json
dump pixels cascade-{skin}.zpx
keydown 13
keyup 13
wait 400
redraw full
click {point(module)}
wait 500
keydown 35
keyup 35
move 1 1
wait 350
redraw full
dump tree hierarchy-tree.json
dump pixels treeview-{skin}.zpx
keydown 13
keyup 13
wait 400
redraw full
dump tree hierarchy-done.json''', 'inputs', skin)
    columns = controls(overlay(work, 'hierarchy-area'), 'CascadePanelColumn')
    assert len(columns) == 3 and all(c['h'] == 2 * area['h'] for c in columns), (skin, columns)
    assert all(a['x'] + a['w'] == b['x'] for a, b in zip(columns, columns[1:])), skin
    assert columns[0]['x'] >= 0 and columns[-1]['x'] + columns[-1]['w'] <= nodes[0]['x'] + nodes[0]['w'], skin
    assert len(controls(overlay(work, 'hierarchy-tree'), 'TreeView')) == 1, skin
    selected = controls(tree(work, 'hierarchy-done'), 'SelectBox')[-2:]
    assert [n['text'] for n in selected] == ['浙江省 / 杭州市 / 西湖区', 'Collab'], skin


def check_lists(work, skin):
    drive(work, f'{WIDE}\ndump tree catalog.json', 'data', skin)
    catalog = tree(work, 'catalog')
    lists = point(tab(catalog, 'gallery-section', '列表与虚拟列表'))
    trees = point(tab(catalog, 'gallery-section', '树视图'))
    drive(work, f'{WIDE}\nclick {lists}\nwait 400\ndump tree lists.json\n'
          f'click {trees}\nwait 400\ndump tree nodes.json', 'data', skin)
    views = tree(work, 'lists')
    body = controls(views, 'ListView')[0]['kids'][0]
    entry = controls(views, 'VirtualList')[0]['kids'][0]
    branch = controls(tree(work, 'nodes'), 'TreeView')[0]['kids'][0]
    drive(work, f'''{WIDE}
click {lists}
wait 400
click {body['x'] + 40} {body['y'] + 12}
move 1 1
wait 400
redraw full
dump pixels first.zpx {region(body)}
keydown 35
keyup 35
wait 400
redraw full
dump tree end.json
dump pixels last.zpx {region(body)}
keydown 36
keyup 36
wait 400
redraw full
dump pixels home.zpx {region(body)}
keydown 35
keyup 35
click {point(entry)}
move 1 1
keydown 35
keyup 35
wait 400
dump tree focused.json
keydown 13
keyup 13
wait 400
redraw full
dump tree selected.json
dump pixels selected.zpx
click {trees}
wait 400
click {branch['x'] + 110} {branch['y'] + 12}
move 1 1
keydown 39
keyup 39
keydown 35
keyup 35
wait 400
redraw full
dump tree tail.json
dump pixels tail.zpx
keydown 37
keyup 37
wait 400
dump tree parent.json''', 'data', skin)
    assert pixels(work, 'first') == pixels(work, 'home') != pixels(work, 'last'), skin
    for tag, expected in [('end', '选中: 许安然 · 质量保障'), ('focused', '已选: #1'),
                          ('selected', '已选: #200'), ('tail', '已选中节点: skins'),
                          ('parent', '已选中节点: Zan.Gui')]:
        assert any(n['text'] == expected for n in tree(work, tag)), (skin, tag, expected)


def check_navigation(work, skin):
    drive(work, f'{WIDE}\ndump tree nav.json', 'navigation', skin)
    nodes = tree(work, 'nav')
    pages = point(tab(nodes, 'gallery-section', '步骤与分页'))
    menus = point(tab(nodes, 'gallery-section', '菜单'))
    drive(work, f'''{WIDE}
click {menus}
wait 350
dump tree menu.json
click {pages}
move 1 1
wait 500
redraw full
dump tree pager.json
dump pixels wide-pager.zpx
{NARROW}
dump tree compact.json
{WIDE}
dump tree restored-pager.json
dump pixels restored-pager.zpx''', 'navigation', skin)
    pager = controls(tree(work, 'pager'), 'Pagination')[0]
    compact = controls(tree(work, 'compact'), 'Pagination')[0]
    restored = controls(tree(work, 'restored-pager'), 'Pagination')[0]
    assert [c['kind'] for c in compact['kids']] == ['Button', 'Label', 'Button'], skin
    assert compact['kids'][1]['text'] == '2 / 12', skin
    assert pixels(work, 'wide-pager') == pixels(work, 'restored-pager'), skin
    assert list(map(region, pager['kids'])) == list(map(region, restored['kids'])), skin
    for row in [pager, compact, controls(tree(work, 'pager'), 'Steps')[0]]:
        end = row['x']
        for child in row['kids']:
            assert end <= child['x'] and child['w'] > 0, (skin, row['kind'], region(child))
            end = child['x'] + child['w']
        assert end <= row['x'] + row['w'], (skin, row['kind'], end, region(row))
    editor = controls(pager['kids'], 'Input')[0]
    buttons = controls(pager['kids'], 'Button')
    menu = controls(tree(work, 'menu'), 'Menu')[0]
    drive(work, f'''{WIDE}
click {pages}
wait 350
click {point(buttons[2])}
keydown 39
keyup 39
wait 300
dump tree advanced.json
click {point(editor)}
type 8
keydown 13
char 13
keyup 13
wait 450
move 1 1
redraw full
dump tree jumped.json
dump pixels navigation-{skin}.zpx
click {menus}
wait 350
click {point(menu['kids'][1])}
wait 250
keydown 35
keyup 35
wait 350
dump tree menu-focus.json
keydown 13
keyup 13
move 1 1
wait 400
redraw full
dump tree menu-selected.json
dump pixels menu-{skin}.zpx''', 'navigation', skin)
    assert controls(tree(work, 'advanced'), 'Pagination')[0]['value'] == '3', skin
    jumped = controls(tree(work, 'jumped'), 'Pagination')[0]
    assert jumped['value'] == '8', skin
    assert [n['kind'] for n in overlay(work, 'jumped') if n['focused']] == ['Input'], skin
    focused = tree(work, 'menu-focus')
    last = controls(focused, 'Menu')[0]['kids'][-1]
    assert [region(n) for n in overlay(work, 'menu-focus') if n['focused']] == [region(last)], skin
    assert any(n['text'] == '当前: 项目管理' for n in focused), skin
    assert any(n['text'] == '当前: 系统设置' for n in tree(work, 'menu-selected')), skin


def check_actions(work, skin):
    drive(work, f'{WIDE}\ndump tree basic.json', 'basic', skin)
    group = controls(tree(work, 'basic'), 'ButtonGroup')[0]
    middle = controls(group['kids'], 'Button')[1]
    drive(work, f'''{WIDE}
click {point(middle)}
move 1 1
wait 300
keydown 35
keyup 35
wait 3000
redraw full
dump tree group-focus.json
dump pixels group-{skin}.zpx
keydown 13
keyup 13
wait 450
dump tree group-commit.json''', 'basic', skin)
    last = controls(tree(work, 'group-focus'), 'ButtonGroup')[0]['kids'][-1]
    assert [region(n) for n in overlay(work, 'group-focus') if n['focused']] == [region(last)], skin
    assert any(n['text'] == '当前激活: 居中对齐' for n in tree(work, 'group-focus')), skin
    assert any(n['text'] == '当前激活: 两端对齐' for n in tree(work, 'group-commit')), skin
    # Keep focus on the same button for both captures so only selection changes.
    selected = controls(tree(work, 'group-focus'), 'ButtonGroup')[0]['kids'][1]
    drive(work, f'''{WIDE}
click {point(middle)}
move 1 1
wait 350
keydown 35
keyup 35
wait 500
redraw full
dump pixels selected.zpx {region(selected)}
keydown 13
keyup 13
wait 500
redraw full
dump tree group-after.json
dump pixels unselected.zpx {region(selected)}''', 'basic', skin)
    assert region(controls(tree(work, 'group-after'), 'ButtonGroup')[0]['kids'][1]) == region(selected), skin
    assert pixels(work, 'selected') != pixels(work, 'unselected'), skin

    drive(work, f'{WIDE}\ndump tree options.json', 'inputs', skin)
    select = point(tab(tree(work, 'options'), 'gallery-section', '选择与下拉'))
    start = f'{WIDE}\nclick {select}\nwait 400\nmove 1 1\nredraw full'
    drive(work, f'{start}\ndump tree trigger.json', 'inputs', skin)
    trigger = controls(tree(work, 'trigger'), 'Dropdown')[0]
    drive(work, f'''{start}
click {point(trigger)}
move 1 1
wait 400
keydown 35
keyup 35
wait 400
redraw full
dump tree popup-end.json
dump pixels dropdown-{skin}.zpx
keydown 13
keyup 13
wait 400
dump tree committed.json
keydown 40
keyup 40
wait 350
dump tree reopened.json
keydown 27
keyup 27
wait 400
dump tree canceled.json''', 'inputs', skin)
    for tag in ('popup-end', 'reopened'):
        rows = controls(overlay(work, tag), 'RichMenuRow')
        assert len(rows) == 4 and rows[-1]['focused'], (skin, tag)
    for tag in ('committed', 'canceled'):
        assert any(n['text'].startswith('预设: 平板横屏') for n in tree(work, tag)), (skin, tag)
        assert [n['kind'] for n in overlay(work, tag) if n['focused']] == ['Dropdown'], (skin, tag)

    drive(work, f'{WIDE}\ndump tree nav-tools.json', 'navigation', skin)
    tools = point(tab(tree(work, 'nav-tools'), 'gallery-section', '工具栏'))
    start = f'{WIDE}\nclick {tools}\nwait 400\nmove 1 1\nredraw full'
    drive(work, f'{start}\ndump tree tools.json', 'navigation', skin)
    bar = controls(tree(work, 'tools'), 'ToolStrip')[0]
    buttons = controls(bar['kids'], 'Button')
    drive(work, f'''{start}
click {point(buttons[2])}
move 1 1
wait 350
keydown 39
keyup 39
wait 3000
redraw full
dump tree tools-focus.json
dump pixels tools-{skin}.zpx
{NARROW}
{WIDE}
dump tree tools-restored.json''', 'navigation', skin)
    assert [region(n) for n in overlay(work, 'tools-focus') if n['focused']] == [region(buttons[4])], skin
    restored = controls(tree(work, 'tools-restored'), 'ToolStrip')[0]
    assert list(map(region, bar['kids'])) == list(map(region, restored['kids'])), skin


def check_transfer(work, skin):
    drive(work, f'{WIDE}\ndump tree initial-transfer.json', 'data', skin)
    entry = point(tab(tree(work, 'initial-transfer'), 'gallery-section', '穿梭框与图像'))
    start = f'{WIDE}\nclick {entry}\nwait 450\nmove 1 1\nredraw full'
    drive(work, f'{start}\ndump tree transfer-ready.json', 'data', skin)
    control = controls(tree(work, 'transfer-ready'), 'Transfer')[0]
    left = controls(control['kids'], 'TransferRegion')[0]
    search = controls(control['kids'], 'Input')[0]
    row = controls(left['kids'], 'ChoiceListRow')[1]
    drive(work, f'''{start}
dump pixels transfer-before.zpx {region(row)}
click {point(row)}
move 1 1
wait 450
redraw full
dump tree transfer-checked.json
dump pixels transfer-after.zpx {region(row)}
dump pixels transfer-{skin}.zpx
click {point(search)}
type Chart
wait 400
redraw full
dump tree transfer-filtered.json
click {point(controls(control['kids'], 'Checkbox')[0])}
wait 350
redraw full
dump tree transfer-all.json
click {point(controls(controls(control['kids'], 'Flex')[0]['kids'], 'Button')[0])}
wait 450
redraw full
dump tree transfer-moved.json
{NARROW}
dump tree transfer-compact.json''', 'data', skin)
    assert pixels(work, 'transfer-before') != pixels(work, 'transfer-after'), skin
    def texts(tag):
        return {n['text'] for n in controls(tree(work, 'transfer-' + tag), 'Label')}
    assert '已选 1/5' in texts('checked'), skin
    assert 'Zan.Gui.DataTable' not in texts('filtered') and 'Zan.Gui.Charts' in texts('filtered'), skin
    assert '已选 1/1' in texts('all'), skin
    assert {'无数据', '共 3'} <= texts('moved'), skin
    compact = controls(tree(work, 'transfer-compact'), 'Transfer')[0]
    a, b = controls(compact['kids'], 'TransferRegion')
    assert compact['x'] <= a['x'] < a['x'] + a['w'] <= b['x'] < b['x'] + b['w'] <= compact['x'] + compact['w'], skin


def check_choice_controls(work, skin):
    drive(work, f'{WIDE}\ndump tree initial-choices.json', 'inputs', skin)
    choices = point(tab(tree(work, 'initial-choices'), 'gallery-section', '选择控件'))
    start = f'{WIDE}\nclick {choices}\nwait 450\nmove 1 1\nredraw full'
    drive(work, f'{start}\ndump tree options.json', 'inputs', skin)
    nodes = tree(work, 'options')
    boxes = {n['text']: n for n in controls(nodes, 'Checkbox')}
    mixed = boxes['半选状态']
    mark = region(mixed['kids'][0])
    toggle = controls(nodes, 'Switch')[0]
    radio = controls(nodes, 'Radio')[0]
    button = controls(nodes, 'RadioButton')[1]
    drive(work, f'''{start}
dump pixels mixed.zpx {mark}
click {point(mixed['kids'][1])}
move 1 1
wait 450
redraw full
dump pixels confirmed.zpx {mark}
keydown 32 1
keyup 32 1
click {point(boxes['禁用已选'])}
click {point(boxes['Android']['kids'][1])}
click {point(toggle['kids'][0])}
keydown 32 1
keyup 32 1
click {point(radio['kids'][1])}
keydown 35
keyup 35
click {point(button['kids'][0])}
keydown 39
keyup 39
move 1 1
wait 600
redraw full
dump tree choices-key.json
dump pixels choices-{skin}.zpx
{NARROW}
dump tree choices-small.json
{WIDE}
dump tree choices-restored.json''', 'inputs', skin)
    assert pixels(work, 'mixed') != pixels(work, 'confirmed'), skin
    for tag in ('choices-key', 'choices-small', 'choices-restored'):
        nodes = tree(work, tag)
        values = {n['text']: n['value'] for n in controls(nodes, 'Checkbox')}
        assert all(values[key] == 'true' for key in ('半选状态', '禁用已选', 'Android')), (skin, tag, values)
        assert controls(nodes, 'Switch')[0]['value'] == 'false', (skin, tag)
        assert [n['value'] for n in controls(nodes, 'RadioGroup')] == ['2', '2'], (skin, tag)
        assert {'已选 4 项', '选中: 紧凑密度', '自动保存: 关'} <= {n['text'] for n in nodes}, (skin, tag)
    drive(work, f'{WIDE}\ndump tree modes.json', 'navigation', skin)
    seg = controls(tree(work, 'modes'), 'Segmented')[0]
    slots = seg['kids'][1:]
    assert len(slots) == 4 and all(len(s['kids']) == 2 for s in slots), skin
    last = point(slots[-1]['kids'][0])
    drive(work, f'''{WIDE}
dump pixels segment-idle.zpx {region(seg)}
move {last}
wait 400
redraw full
dump pixels segment-hover.zpx {region(seg)}
move 1 1
wait 400
redraw full
dump pixels segment-clear.zpx {region(seg)}
click {last}
move 1 1
wait 750
redraw full
dump tree source-mode.json
keydown 36 1
keyup 36 1
keydown 37
keyup 37
wait 850
redraw full
dump tree table-mode.json
dump pixels segment-{skin}.zpx
{NARROW}
dump tree segment-small.json
{WIDE}
dump tree segment-restored.json
wait 450
redraw full
dump pixels segment-focus.zpx {region(seg)}
keydown 9
keyup 9
wait 450
redraw full
dump tree segment-blur.json
dump pixels segment-blur.zpx {region(seg)}''', 'navigation', skin)
    assert any(n['kind'] == 'Segmented' and n['focused'] for n in overlay(work, 'segment-restored')), skin
    assert not any(n['kind'] == 'Segmented' and n['focused'] for n in overlay(work, 'segment-blur')), skin
    assert pixels(work, 'segment-focus') != pixels(work, 'segment-blur'), skin
    assert pixels(work, 'segment-idle') != pixels(work, 'segment-hover'), skin
    assert pixels(work, 'segment-idle') == pixels(work, 'segment-clear'), skin
    for tag, index, mode in [('source-mode', 3, '源码'), ('table-mode', 2, '表格'),
                             ('segment-small', 2, '表格'), ('segment-restored', 2, '表格')]:
        nodes = tree(work, tag)
        assert any(n['text'] == f'视图模式: {mode}' for n in nodes), (skin, tag)
        seg = controls(nodes, 'Segmented')[0]
        pill, *slots = seg['kids']
        assert region(pill) == region(slots[index]), (skin, tag, region(pill), region(slots[index]))
        end = seg['x']
        for slot in slots:
            assert end <= slot['x'] and slot['w'] > 0, (skin, tag)
            end = slot['x'] + slot['w']
        assert end <= seg['x'] + seg['w'], (skin, tag)



def check_direct_inputs(work, skin):
    drive(work, f'{WIDE}\ndump tree direct-fields.json', 'inputs', skin)
    tabs = tree(work, 'direct-fields')
    sliders = point(tab(tabs, 'gallery-section', '滑块与评分'))
    colors = point(tab(tabs, 'gallery-section', '颜色与日期'))
    start = f'{WIDE}\nclick {sliders}\nwait 400\nmove 1 1\nredraw full'
    drive(work, f'{start}\ndump tree range.json\nclick {colors}\nwait 400\ndump tree picker.json', 'inputs', skin)
    nodes = tree(work, 'range')
    slider = controls(nodes, 'Slider')[0]
    rating = controls(nodes, 'Rate')[0]
    stars = controls(rating['kids'], 'IconView')
    picker = controls(tree(work, 'picker'), 'ColorPicker')[0]
    drive(work, f'''{start}
click {point(slider)}
keydown 35
keyup 35
keydown 37
keyup 37
move 1 1
wait 450
redraw full
dump tree slider-key.json
click {point(stars[1])}
keydown 39
keyup 39
move 1 1
wait 450
redraw full
dump tree rating-key.json
dump pixels direct-{skin}.zpx
dump pixels rating-off.zpx {region(stars[4])}
move {point(stars[4])}
wait 400
redraw full
dump tree rating-preview.json
dump pixels rating-on.zpx {region(stars[4])}
move 1 1
wait 400
redraw full
dump pixels rating-clear.zpx {region(stars[4])}
{NARROW}
dump tree rating-small.json
{WIDE}
dump tree rating-restored.json
click {colors}
wait 400
click {point(picker)}
wait 400
keydown 27
keyup 27
wait 400
keydown 115
keyup 115
wait 450
dump tree palette-open.json
keydown 113
keyup 113
wait 400
dump tree palette-hex.json
keydown 65 1
keyup 65 1
type #invalid
char 13
move 1 1
wait 400
redraw full
dump tree palette-error.json
dump pixels invalid-{skin}.zpx
keydown 65 1
keyup 65 1
type #3266CC80
char 13
wait 400
redraw full
dump tree palette-fixed.json
dump pixels corrected-{skin}.zpx
keydown 27
keyup 27
wait 400
dump tree palette-closed.json''', 'inputs', skin)
    for tag in ('slider-key', 'rating-key', 'rating-preview', 'rating-small', 'rating-restored'):
        page = tree(work, tag)
        current = controls(page, 'Slider')[0]
        assert current['value'] == '99', (skin, tag)
        captions = controls(current['kids'], 'Label')
        assert [n['text'] for n in captions] == ['0%', '50%', '100%'], (skin, tag)
        thumb = controls(current['kids'], 'SliderThumb')[0]
        edge = current['x']
        for caption in captions:
            assert caption['x'] >= edge and caption['w'] > 0, (skin, tag, caption)
            assert caption['y'] >= thumb['y'] + thumb['h'], (skin, tag, caption)
            edge = caption['x'] + caption['w']
        assert edge <= current['x'] + current['w'], (skin, tag)
        if tag != 'slider-key':
            assert controls(page, 'Rate')[0]['value'] == '3', (skin, tag)
    assert pixels(work, 'rating-off') == pixels(work, 'rating-clear') != pixels(work, 'rating-on'), skin
    for tag in ('palette-open', 'palette-hex', 'palette-error'):
        focused = [n['kind'] for n in overlay(work, tag) if n['focused']]
        assert focused == ['Input'], (skin, tag, focused)
        assert controls(tree(work, tag), 'ColorPicker')[0]['value'] == picker['value'], (skin, tag)
    for tag, text in [('palette-hex', '#3B82F6FF'), ('palette-error', '#invalid'), ('palette-fixed', '#3266CC80')]:
        assert [n['text'] for n in overlay(work, tag) if n['focused']] == [text], (skin, tag)
    assert [n['kind'] for n in overlay(work, 'palette-closed') if n['focused']] == ['ColorPicker'], skin
    for tag in ('palette-fixed', 'palette-closed'):
        assert any(n['text'] == '#3266CC80' for n in tree(work, tag)), (skin, tag)



def check_dates(work, skin):
    drive(work, f'{WIDE}\ndump tree date-fields.json', 'inputs', skin)
    section = point(tab(tree(work, 'date-fields'), 'gallery-section', '颜色与日期'))
    start = f'{WIDE}\nclick {section}\nwait 400\nmove 1 1\nredraw full'
    drive(work, f'{start}\ndump tree dates.json', 'inputs', skin)
    picker = controls(tree(work, 'dates'), 'DatePicker')[0]
    editor = controls(picker['kids'], 'Input')[0]
    trigger = controls(picker['kids'], 'Button')[0]
    # Keep today, selection and keyboard cursor on distinct days, even near month end.
    edge, step = (36, 39) if int(picker['text'][-2:]) > 3 else (35, 37)
    drive(work, f'''{start}
click {point(trigger)}
move 1 1
wait 400
keydown {edge}
keyup {edge}
keydown 13
keyup 13
wait 400
dump tree date-chosen.json
keydown 115
keyup 115
wait 450
redraw full
dump tree date-reopened.json
keydown {step}
keyup {step}
wait 450
redraw full
dump tree date-focus.json
dump pixels dates-{skin}.zpx
keydown 27
keyup 27
wait 400
dump tree date-escape.json
click {point(editor)}
keydown 65 1
keyup 65 1
type 2024-01-31
dump tree date-typed.json
keydown 115
keyup 115
wait 350
dump tree date-opened.json
keydown 34
keyup 34
wait 350
dump tree date-paged.json
keydown 13
keyup 13
wait 400
dump tree date-leap.json
{NARROW}
{WIDE}
dump tree date-restored.json''', 'inputs', skin)
    def value(tag):
        return controls(tree(work, tag), 'DatePicker')[0]['text']
    chosen = value('date-chosen')
    assert chosen != picker['text'] and chosen[:7] == picker['text'][:7], (skin, chosen)
    for tag in ('date-reopened', 'date-focus'):
        assert [n['kind'] for n in overlay(work, tag) if n['focused']] == ['Calendar'], (skin, tag)
        assert value(tag) == chosen, (skin, tag)
    for tag in ('date-chosen', 'date-escape'):
        assert [region(n) for n in overlay(work, tag) if n['focused']] == [region(trigger)], (skin, tag)
        assert value(tag) == chosen, (skin, tag)
    for tag, kind in (('date-typed', 'Input'), ('date-opened', 'Calendar'), ('date-paged', 'Calendar')):
        assert value(tag) == '2024-01-31', (skin, tag)
        assert [n['kind'] for n in overlay(work, tag) if n['focused']] == [kind], (skin, tag)
    assert value('date-leap') == value('date-restored') == '2024-02-29', skin
    assert [n['kind'] for n in overlay(work, 'date-leap') if n['focused']] == ['Input'], skin
    calendar = controls(overlay(work, 'date-focus'), 'Calendar')[0]
    drive(work, f'''{start}
click {point(trigger)}
move 1 1
wait 500
redraw full
dump pixels cursor-start.zpx {region(calendar)}
keydown {edge}
keyup {edge}
wait 500
redraw full
dump pixels cursor-moved.zpx {region(calendar)}
keydown 27
keyup 27''', 'inputs', skin)
    assert pixels(work, 'cursor-start') != pixels(work, 'cursor-moved'), skin


if __name__ == '__main__':
    scratch = ROOT / '_scratch'
    scratch.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='gui-controls-', dir=scratch) as folder:
        for theme in ('porcelain', 'obsidian'):
            check_editing(Path(folder), theme)
            check_search(Path(folder), theme)
            check_hierarchy(Path(folder), theme)
            check_dialogs(Path(folder), theme)
            check_lists(Path(folder), theme)
            check_navigation(Path(folder), theme)
            check_actions(Path(folder), theme)
            check_transfer(Path(folder), theme)
            check_choice_controls(Path(folder), theme)
            check_direct_inputs(Path(folder), theme)
            check_dates(Path(folder), theme)
            check_pages(Path(folder), theme)
