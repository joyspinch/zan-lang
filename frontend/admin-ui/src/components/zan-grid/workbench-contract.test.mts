import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { applySkin, makeSkin, matchesSkin } from '../../theme/skins.ts';
import { getRgb } from '../../theme/color.ts';
import { accentText, contrastRatio, controlForeground } from '../../theme/contrast.ts';
import { workbenchTheme } from '../../theme/workbench.ts';
import { dictTone } from '../../utils/dict-color.ts';
import { indexDictColumn } from './table-core/legacy-column-compat-core.ts';
import { formatCellValue } from './table-core/column-helpers.ts';
import { mergeThemeSettings, resolveGridRowHeight, themeSettings } from '../../theme/settings.ts';
import { changedFields, createCellSaves } from './table-core/cell-edits.ts';
import { createPageQuery } from './protocol/page-query.ts';
import { handleSaveShortcut, mergeLiveValues, patchTabValues } from './forms/form-interaction.ts';
import { actionField, restoreTablePreferences, showDataColumns, tablePreferences, tableScopeKey } from './table-core/table-preferences.ts';
import {
  matchesRowSelectableRule,
  normalizeSummaryCards,
  normalizeTableConfResponse
} from './protocol/protocol-normalizer.ts';
import {
  buildZanFormFields,
  normalizeLegacyFormItem
} from './forms/schema-adapter.ts';

const skins = ['porcelain', 'graphite', 'obsidian', 'linen', 'luxe', 'compact'].map(id => {
  const source = JSON.parse(readFileSync(new URL(`../../theme/preset/${id}.json`, import.meta.url), 'utf8'));
  return makeSkin(id, source);
});

test('dictionary labels match complete states, with explicit tones taking precedence', () => {
  for (const label of ['未启用', '未完成', 'inactive', '2026年度', '订单10', 'not approved', 'constructor']) {
    assert.equal(dictTone(1, label), 'default', label);
  }
  assert.equal(dictTone(1, '未通过'), 'error');
  assert.equal(dictTone(1, '审核未通过'), 'error');
  assert.equal(dictTone(0, '待审核'), 'warning');
  assert.equal(dictTone(0, ' APPROVED '), 'success');
  assert.equal(dictTone(1, '启用', 'default'), 'default');
  assert.equal(dictTone(0, '未通过', 'info'), 'info');
  assert.equal(dictTone(1, '失败', 'unknown'), 'error');
  assert.equal(dictTone(1, undefined, undefined, 'Product'), 'default');
  assert.equal(dictTone(1, '2026年度', undefined, 'Status'), 'default');
  assert.equal(dictTone(20, '自定义', undefined, 'OrderStatus'), 'success');
  assert.equal(dictTone(20, '自定义', undefined, 'MoneyStatus'), 'error');
  assert.equal(dictTone(0, undefined, undefined, 'On'), 'error');
});

test('dictionary option index preserves explicit label, type and legacy key precedence', () => {
  const dict = indexDictColumn({ Options: [
    { Value: 0, Label: '停用', Type: 'warning' }, { value: '0', label: '重复' }, { value: 1, label: '启用' }
  ] });
  assert.deepEqual(dict.byValue.get('0'), { value: 0, label: '停用', type: 'warning' });
  assert.equal(dict.byValue.get('1')?.label, '启用');
  const column = { prop: 'state', Component: 'dict' };
  assert.equal(formatCellValue(column, { state: 0 }, dict.byValue), '停用');
  assert.equal(formatCellValue(column, { state: '1' }, dict.byValue), '启用');
  assert.equal(formatCellValue(column, { state: 7 }, dict.byValue), '7');
  assert.equal(formatCellValue(column, { state: null }, dict.byValue), '-');
  assert.equal(dict.dictKey, '');
  assert.equal(indexDictColumn({ context: { dict: 'OrderStatus' } }).dictKey, 'OrderStatus');
  assert.equal(indexDictColumn({ options: { 0: '否' } }).byValue.get('0')?.label, '否');
});

test('tab input drops inactive branches and preserves unrelated drafts and metadata', () => {
  const model = { mode: 'manual', amount: 100, company: '草稿', id: 15 };
  patchTabValues(model, new Set(['mode', 'amount']), { mode: 'auto' });
  assert.deepEqual(model, { mode: 'auto', company: '草稿', id: 15 });
  const payload = {};
  patchTabValues(payload, new Set(['company']), { company: '新公司' });
  assert.deepEqual(payload, { company: '新公司' });
});

test('save refresh updates only submitted fields and respects explicit cleared values', () => {
  const current = { phone: '草稿', company: '新公司', active: true, suffix: '旧值', id: 2 };
  const data = { phone: '旧号码', company: '新公司有限公司', active: false, suffix: null };
  const saved = mergeLiveValues(current, data, new Set(['company', 'active', 'suffix', 'id']));
  assert.deepEqual(saved, { ...data, phone: '草稿', id: 2 });
  assert.deepEqual(mergeLiveValues(current, data), { ...data, id: 2 });
  assert.equal(current.company, '新公司');
});

test('save shortcuts accept Ctrl and Command once and leave IME and other shortcuts alone', () => {
  let saves = 0;
  let prevented = 0;
  const key = (options: Partial<KeyboardEvent>, enter = false) => handleSaveShortcut({
    key: 's', ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, keyCode: 83,
    repeat: false, isComposing: false, defaultPrevented: false, preventDefault: () => { prevented++; },
    ...options
  }, () => { saves++; }, enter);
  key({});
  key({ key: 'S', ctrlKey: false, metaKey: true });
  key({ key: 'Enter' }, true);
  key({ repeat: true });
  key({ key: 'Enter' });
  key({ isComposing: true });
  key({ keyCode: 229 });
  key({ ctrlKey: false });
  key({ defaultPrevented: true });
  key({ shiftKey: true });
  key({ altKey: true });
  assert.equal(saves, 3);
  assert.equal(prevented, 4);
});

test('table scope separates operators, tenants, contexts and subpages without storing URL parameters', () => {
  const scope = {
    userId: 12, tenantId: 3, companyCode: 'HQ', context: { site: 'a' },
    api: '/admin/orders/open?key=secret#private', table: 'orders', tab: 'day'
  };
  const key = tableScopeKey(scope);
  assert.equal(key, tableScopeKey({ ...scope, api: '/admin/orders/open' }));
  for (const change of [
    { userId: 13 }, { tenantId: 4 }, { companyCode: 'branch' }, { context: { site: 'b' } },
    { api: '/admin/orders/done' }, { table: 'audit' }, { tab: 'month' }
  ]) {
    assert.notEqual(tableScopeKey({ ...scope, ...change }), key);
  }
});

test('showing matches preserves pinning, order and action visibility, and ignores empty matches', () => {
  const layout = [
    { field: 'name', hide: false },
    { field: actionField, hide: true },
    { field: 'phone', pinned: 'left' as const, width: 140, hide: true }
  ];
  assert.equal(showDataColumns(layout, ['deleted', actionField]), layout);
  assert.deepEqual(showDataColumns(layout, ['phone', actionField]), [
    { field: 'name', hide: true }, layout[1], { field: 'phone', pinned: 'left', width: 140, hide: false }
  ]);
  assert.equal(layout[2].hide, true);
});

test('table layout saves only deliberate overrides and restores against the current server schema', () => {
  const columns = [
    { field: 'name', pinned: 'left' as const, width: 150 },
    { field: 'amount', width: 120 }, { field: 'status', hide: true }
  ];
  const initial = restoreTablePreferences(columns, null);
  assert.deepEqual(tablePreferences(columns, initial.layout, []), {});
  const saved = tablePreferences(columns, [
    { field: 'amount', width: 208 }, { field: 'name', width: 150 }, { field: 'status', hide: false }
  ], [{ field: 'amount', sort: 'desc' }]);
  assert.deepEqual(saved.overrides, [
    { field: 'amount', width: 208 }, { field: 'name', pinned: null }, { field: 'status', hide: false }
  ]);
  const updated = restoreTablePreferences([
    { ...columns[0], width: 180 }, { field: 'created' }, columns[1], columns[2]
  ], saved);
  assert.deepEqual(updated.layout.map(item => item.field), ['amount', 'created', 'name', 'status']);
  assert.equal(updated.layout[2].width, 180);
  assert.equal(updated.layout[2].pinned, undefined);
  assert.equal(updated.layout[3].hide, false);
  assert.deepEqual(updated.sort, saved.sort);
});

test('corrupt preferences cannot inject removed fields, hide all data or sort a disabled column', () => {
  const columns = [{ field: 'a', width: 140 }, { field: 'b', sortable: false }, { field: actionField, sortable: false }];
  const { layout, sort } = restoreTablePreferences(columns, {
    order: ['deleted', 'a', 'a'],
    overrides: [null, { field: 'deleted' }, { field: 'a', hide: true, width: 1e8, pinned: 'none' }, { field: 'b', hide: true }],
    sort: [null, { field: 'deleted', sort: 'desc' }, { field: 'b', sort: 'asc' }, { field: 'a', sort: 'up' },
      { field: 'a', sort: 'desc' }, { field: 'a', sort: 'asc' }]
  });
  assert.deepEqual(layout.map(item => item.field), ['a', 'b', actionField]);
  assert.equal(layout[0].width, 140);
  assert.equal(layout[0].hide, false);
  assert.deepEqual(sort, [{ field: 'a', sort: 'desc' }]);
  assert.deepEqual(restoreTablePreferences(columns, { sort: {}, overrides: 1 }), restoreTablePreferences(columns, null));
});

test('solid controls keep readable labels across all skins and custom primary colors', () => {
  for (const skin of skins) {
    const [r, g, b] = skin.settings.themeColor.match(/[a-f0-9]{2}/gi)!.map(channel => parseInt(channel, 16));
    assert.equal(controlForeground({ r, g, b }), skin.dark ? '#000' : '#fff', skin.id);
  }
  assert.equal(controlForeground({ r: 255, g: 220, b: 12 }), '#000');
  assert.equal(controlForeground({ r: 30, g: 10, b: 65 }), '#fff');
});

test('workbench controls share surfaces and keep readable text on selected items', () => {
  for (const skin of skins) {
    const { tokens, themeColor, compactLayout } = skin.settings;
    const colors = { ...tokens.light.colors, ...(skin.dark ? tokens.dark?.colors : {}) };
    const surface = getRgb(colors.container);
    const ink = getRgb(colors['base-text']);
    const theme = workbenchTheme(colors.container, colors['base-text'], themeColor, compactLayout);
    for (const background of [
      theme.Drawer.color, theme.Modal.color, theme.Dialog.color, theme.Input.color, theme.TreeSelect.menuColor,
      theme.DatePicker.panelColor, theme.TimePicker.panelColor, theme.InternalSelectMenu.color
    ]) assert.equal(background, colors.container, skin.id);
    assert.equal(theme.Tree.nodeColorActive, theme.Pagination.itemColorActive);
    assert.equal(theme.Tree.nodeHeight, compactLayout ? '28px' : '34px');
    assert.equal(theme.DatePicker.itemTextColorActive, theme.Checkbox.checkMarkColor);
    assert.ok(contrastRatio(getRgb(theme.Empty.textColor), surface) >= 4.5);
    assert.ok(contrastRatio(getRgb(theme.DatePicker.itemTextColorActive), getRgb(themeColor)) >= 4.5);
    for (const primary of [themeColor, ...Object.values(skin.settings.otherColor), '#ffffff', '#000000', '#ffe000', '#34d399'].map(getRgb)) {
      const accent = accentText(primary, ink, surface);
      const channel = (key: 'r' | 'g' | 'b') => Math.round(surface[key] * 0.9 + primary[key] * 0.1);
      assert.ok(contrastRatio(accent, surface) >= 4.5, skin.id);
      assert.ok(contrastRatio(accent, { r: channel('r'), g: channel('g'), b: channel('b') }) >= 4.5, skin.id);
    }
  }
});

test('page reads merge in-flight duplicates without caching completed results', () => {
  const query = createPageQuery<{ page: number; filter: string }>();
  const input = { page: 1, filter: '上海' };
  const first = query.start(input)!;
  assert.equal(query.start({ ...input }), undefined);
  assert.equal(first.signal.aborted, false);
  assert.equal(first.finish(), true);
  const refresh = query.start(input)!;
  const afterSave = query.start(input, true)!;
  assert.equal(refresh.signal.aborted, true);
  assert.equal(refresh.finish(), false);
  assert.equal(afterSave.finish(), true);
  assert.equal(query.cancel(), undefined);
});

test('interrupted reads resume the submitted parameters and ignore late completion', () => {
  const query = createPageQuery<{ api: string; page: number }>();
  const first = query.start({ api: '/customers', page: 1 })!;
  const next = query.start({ api: '/customers', page: 2 })!;
  assert.equal(first.signal.aborted, true);
  assert.equal(first.finish(), false);
  const submitted = query.cancel()!;
  assert.deepEqual(submitted, { api: '/customers', page: 2 });
  assert.equal(next.signal.aborted, true);
  const resumed = query.start(submitted)!;
  assert.equal(next.finish(), false);
  const other = query.start({ ...submitted, api: '/orders' })!;
  assert.equal(resumed.signal.aborted, true);
  assert.equal(other.finish(), true);
});

test('grid edits compare by row identity, even when rows were reordered', () => {
  const before = [{ id: '0', name: '甲', active: true }, { id: '__proto__', name: '乙', active: true }];
  const edited = { ...before[1], active: false };
  const next = [edited, { ...before[0] }, { ...before[0], id: 'new' }];
  assert.deepEqual(changedFields(before, next, row => row.id), [{ row: edited, field: 'active', value: false, previous: true }]);
  assert.equal(before[1].active, true);
});

test('grid edits preserve primary key types and ignore unchanged copies', () => {
  const rows = [{ id: 1, score: 0 }, { id: '1', score: 1 }, { id: 2, score: NaN }];
  const next = rows.map(row => ({ ...row }));
  next[0].score = 2;
  assert.deepEqual(changedFields(rows, next, row => row.id), [
    { row: next[0], field: 'score', previous: 0, value: 2 }
  ]);
});

test('rapid saves restore the latest confirmed value only after the last failure', async () => {
  const restored: unknown[] = [];
  const edits = createCellSaves((id, field, value) => restored.push([id, field, value]));
  let finish!: (ok: boolean) => void;
  const first = new Promise<boolean>(resolve => { finish = resolve; });
  const calls: number[] = [];
  edits.save(1, 'score', 0, 1, async () => { calls.push(1); return first; });
  edits.save(1, 'score', 1, 2, async () => { calls.push(2); return true; });
  const last = edits.save(1, 'score', 2, 3, async () => { calls.push(3); throw new Error('offline'); });
  await Promise.resolve();
  assert.deepEqual(calls, [1]);
  finish(false);
  await last;
  assert.deepEqual(calls, [1, 2, 3]);
  assert.deepEqual(restored, [[1, 'score', 2]]);
});

test('consecutive failures restore the original value, late responses cannot change a new result', async () => {
  const restored: unknown[] = [];
  const edits = createCellSaves((_id, _field, value) => restored.push(value));
  edits.save(0, 'name', '初始', '甲', async () => false);
  await edits.save(0, 'name', '甲', '乙', async () => false);
  edits.save(0, 'name', '初始', '丙', async () => false);
  edits.detach();
  await edits.save(0, 'name', '新结果', '丁', async () => false);
  assert.deepEqual(restored, ['初始', '新结果']);
});

test('invalid summary entries never shift BI navigation or trend metadata onto another card', () => {
  const cards = normalizeSummaryCards([null, { route: '/wrong' },
    { Label: '客户', Value: 0, Suffix: '家', route: '/customers', trend: '+8%', subtitle: '本月' }]);
  assert.deepEqual(cards, [
    { label: '客户', value: 0, suffix: '家', tone: 'default', route: '/customers', trend: '+8%', subtitle: '本月' }
  ]);
});

test('each Zan skin has one active match and retains user preferences across switches', () => {
  let current = mergeThemeSettings({ grayscale: true });
  current.layout.mode = 'horizontal';
  current.header.globalSearch.visible = false;
  current.watermark.text = 'team';
  for (const skin of [...skins, skins[0]]) {
    current = applySkin(current, skin);
    assert.deepEqual(skins.filter(item => matchesSkin(current, item)).map(item => item.id), [skin.id]);
    assert.equal(current.grayscale, true);
    assert.equal(current.layout.mode, 'horizontal');
    assert.equal(current.header.globalSearch.visible, false);
    assert.equal(current.watermark.text, 'team');
    assert.equal(current.footer.visible, skin.id !== 'compact');
    assert.equal(current.header.height, skin.id === 'compact' ? 44 : 52);
    assert.equal('i18nkey' in current, false);
  }
  assert.equal(themeSettings.watermark.text, '');
});

test('legacy compact layouts migrate once and later header edits leave table density intact', () => {
  const migrated = mergeThemeSettings({ header: { ...themeSettings.header, height: 44 } });
  assert.equal(resolveGridRowHeight(migrated), 30);
  migrated.header.height = 60;
  assert.equal(resolveGridRowHeight(mergeThemeSettings(migrated)), 30);
  assert.equal(resolveGridRowHeight(applySkin(migrated, skins[0])), 36);
  assert.equal(resolveGridRowHeight(mergeThemeSettings({ gridDensity: 'invalid' as any })), 36);
});

test('table density survives skin changes and explicit protocol heights keep priority', () => {
  let settings = mergeThemeSettings({ gridDensity: 'comfortable' });
  for (const skin of skins) {
    settings = applySkin(settings, skin);
    assert.equal(resolveGridRowHeight(settings), 42);
    assert.ok(matchesSkin(settings, skin));
  }
  settings.gridDensity = 'auto';
  assert.equal(resolveGridRowHeight(settings), 30);
  const { conf } = normalizeTableConfResponse({ Conf: { RowHeight: 48 } });
  assert.equal(conf?.rowHeight ?? resolveGridRowHeight(settings), 48);
});

test('editing a skin cannot change the preset or reset defaults', () => {
  const customized = applySkin(themeSettings, skins[1]);
  customized.otherColor.error = '#fff000';
  customized.tokens.light.colors.layout = 'black';
  assert.equal(matchesSkin(customized, skins[1]), false);
  assert.notEqual(skins[1].settings.tokens.light.colors.layout, 'black');
  const restored = applySkin(customized, skins[1]);
  assert.equal(matchesSkin(restored, skins[1]), true);
  assert.notEqual(restored.otherColor.error, '#fff000');
});

test('table density only supplies missing row heights and honors both protocol spellings', () => {
  const height = (Conf: Record<string, number>) => normalizeTableConfResponse({ Conf }).conf?.rowHeight;
  assert.equal(height({}), undefined);
  assert.equal(height({ rowHeight: 36 }), 36);
  assert.equal(height({ RowHeight: 48 }), 48);
  assert.equal(height({ rowHeight: 21 }), 28);
});

test('normalizeTableConfResponse parses v1.2 columnPresets, charts, summary and selectableWhen', () => {
  const normalized = normalizeTableConfResponse({
    Conf: {
      showPages: true,
      pageSize: 50,
      selectableWhen: { field: 'status', equals: 'pending' }
    },
    Columns: [
      { field: 'id', headerName: 'ID' },
      { field: 'cost', headerName: '消耗' },
      { field: 'roi', headerName: 'ROI' }
    ],
    Summary: [{ label: '总消耗', value: 1280, suffix: '元', tone: 'primary' }],
    ColumnPresets: [
      { key: 'core', label: '核心效果', fields: ['id', 'cost', 'roi'] },
      { key: 'brief', label: '精简', fields: ['id', 'cost'] }
    ],
    Charts: [
      {
        title: '趋势图',
        type: 'combo',
        xField: 'date',
        valueFields: ['cost', 'roi'],
        metrics: [
          { label: '消耗', valueFields: ['cost'] },
          { label: 'ROI', valueFields: ['roi'] }
        ]
      }
    ]
  });

  assert.equal(normalized.conf?.pageSize, 50);
  assert.deepEqual(normalized.conf?.selectableWhen, { field: 'status', equals: 'pending' });
  assert.equal(normalized.summary.length, 1);
  assert.equal(normalized.columnPresets.length, 2);
  assert.deepEqual(normalized.columnPresets[1].fields, ['id', 'cost']);
  assert.equal(normalized.charts.length, 1);
  assert.equal(normalized.charts[0].categoryField, 'date');
  assert.equal(normalized.charts[0].metrics?.length, 2);
});

test('matchesRowSelectableRule evaluates equals, notEquals, in and notIn', () => {
  assert.equal(matchesRowSelectableRule({ status: 'pending' }, { field: 'status', equals: 'pending' }), true);
  assert.equal(matchesRowSelectableRule({ status: 'done' }, { field: 'status', equals: 'pending' }), false);
  assert.equal(matchesRowSelectableRule({ status: 1 }, { field: 'status', in: [1, 2] }), true);
  assert.equal(matchesRowSelectableRule({ status: 3 }, { field: 'status', in: [1, 2] }), false);
  assert.equal(matchesRowSelectableRule({ status: 'locked' }, { field: 'status', notIn: ['locked'] }), false);
  assert.equal(matchesRowSelectableRule({ status: 'ok' }, null), true);
});

test('schema-adapter preserves custom widgets, option.fields and children branches for zan-admin-form', () => {
  const items = [
    normalizeLegacyFormItem({
      field: 'schedule',
      label: '分时权重',
      component: 'matrix-7x24' as any
    }),
    normalizeLegacyFormItem({
      field: 'regions',
      label: '投放地域',
      component: 'custom',
      customType: 'region-grid'
    }),
    normalizeLegacyFormItem({
      field: 'picked',
      label: '挑选商品',
      component: 'table-picker' as any,
      props: { url: '/api/items' }
    }),
    normalizeLegacyFormItem({
      field: 'scene',
      label: '场景',
      component: 'select',
      options: [
        {
          label: '拉新',
          value: 'new',
          fields: [{ field: 'budget', label: '预算', component: 'input-number' }]
        } as any
      ],
      children: [
        {
          values: ['new'],
          fields: [{ field: 'bid', label: '出价', component: 'input-number' }]
        }
      ]
    })
  ];

  const fields = buildZanFormFields(items);
  assert.equal(fields[0].component, 'custom');
  assert.equal(fields[0].customType, 'matrix-7x24');
  assert.equal(fields[1].component, 'custom');
  assert.equal(fields[1].customType, 'region-grid');
  assert.equal(fields[2].component, 'custom');
  assert.equal(fields[2].customType, 'table-picker');
  assert.equal(fields[3].options?.[0].fields?.[0].field, 'budget');
  assert.equal(fields[3].children?.[0].fields?.[0].field, 'bid');
});
