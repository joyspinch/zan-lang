import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildZanFormFields,
  hasZanFormSchema,
  hydrateDictOptions,
  normalizeFieldValue,
  normalizeFormConfig,
  normalizeZanFormSchema
} from './schema-adapter.ts';

test('normalizeFormConfig parses JSON strings, PascalCase aliases, and drops empty non-divider fields', () => {
  const cfg = normalizeFormConfig(
    JSON.stringify({
      Title: 'User Form',
      Cols: '24',
      FormItems: [
        { Field: 'username', Label: 'Username', Component: 'INPUT', Required: '1', Span: '12' },
        { Field: '', Label: 'Divider', Component: 'divider' },
        { Field: '   ', Label: 'Skipped', Component: 'input' }
      ]
    }),
    'Fallback'
  );

  assert.equal(cfg.title, 'User Form');
  assert.equal(cfg.cols, 24);
  assert.equal(cfg.formItems.length, 2);
  assert.equal(cfg.formItems[0].field, 'username');
  assert.equal(cfg.formItems[0].component, 'input');
  assert.equal(cfg.formItems[0].required, true);
  assert.equal(cfg.formItems[1].component, 'divider');
});

test('hasZanFormSchema and normalizeZanFormSchema detect schema, sections, and tabs', () => {
  assert.equal(hasZanFormSchema({}), false);
  assert.equal(hasZanFormSchema({ Sections: [{ title: 'Basic', fields: [] }] }), true);
  assert.equal(hasZanFormSchema({ tabs: [{ name: 't1', title: 'Tab 1', fields: [] }] }), true);

  const schema = normalizeZanFormSchema(
    {
      Title: 'Order Schema',
      LabelWidth: '120',
      Cols: 12,
      Sections: [{ title: 'Main', fields: [] }]
    },
    'Default'
  );
  assert.equal(schema.title, 'Order Schema');
  assert.equal(schema.layout?.labelWidth, 120);
  assert.equal(schema.layout?.columns, 12);
  assert.equal(schema.sections?.length, 1);
});

test('hydrateDictOptions populates dictOptions without mutating input items', () => {
  const items = [
    {
      field: 'status',
      label: 'Status',
      component: 'select' as const,
      dataSource: { type: 'dict' as const, dictKey: 'order_status' }
    }
  ];
  const hydrated = hydrateDictOptions(items, key =>
    key === 'order_status'
      ? [
          { label: 'Pending', value: 0 },
          { label: 'Paid', value: 1 }
        ]
      : undefined
  );
  assert.equal(items[0].dataSource.dictOptions, undefined);
  assert.deepEqual(hydrated[0].dataSource?.dictOptions, [
    { label: 'Pending', value: 0, disabled: false },
    { label: 'Paid', value: 1, disabled: false }
  ]);
});

test('normalizeFieldValue coerces switches, numbers, and multi-select arrays', () => {
  assert.equal(normalizeFieldValue({ field: 'a', label: 'A', component: 'switch' }, 'yes'), true);
  assert.equal(normalizeFieldValue({ field: 'a', label: 'A', component: 'switch' }, '0'), false);
  assert.equal(normalizeFieldValue({ field: 'n', label: 'N', component: 'input-number' }, ''), null);
  assert.equal(normalizeFieldValue({ field: 'n', label: 'N', component: 'input-number' }, '42.5'), 42.5);
  assert.deepEqual(
    normalizeFieldValue({ field: 'c', label: 'C', component: 'checkbox-group' }, '["x","y"]'),
    ['x', 'y']
  );
  assert.deepEqual(
    normalizeFieldValue({ field: 'c', label: 'C', component: 'checkbox-group' }, 'a, b , '),
    ['a', 'b']
  );
});

test('buildZanFormFields maps legacy widgets, placeholders, and password/date/custom props', () => {
  const fields = buildZanFormFields(
    [
      { field: 'pwd', label: '密码', component: 'password', rules: [{ required: true, pattern: /^[a-z]+$/ }] },
      { field: 'dt', label: '时间', component: 'datetime-picker' },
      { field: 'mx', label: '排班', component: 'matrix-7x24' as any },
      { field: '', label: '分割线', component: 'divider' },
      { field: 'hidden', label: '隐藏', component: 'input', show: false }
    ],
    { forceReadonly: true }
  );

  assert.equal(fields.length, 4);
  assert.equal(fields[0].placeholder, '请输入密码');
  assert.equal(fields[0].required, true);
  assert.equal(fields[0].readonly, true);
  assert.equal(fields[0].props?.type, 'password');
  assert.equal(fields[0].rules?.[0].pattern, '^[a-z]+$');
  assert.equal(fields[1].component, 'date');
  assert.equal(fields[1].placeholder, '请选择时间');
  assert.equal(fields[1].props?.valueFormat, 'yyyy-MM-dd HH:mm:ss');
  assert.equal(fields[2].component, 'custom');
  assert.equal(fields[2].customType, 'matrix-7x24');
  assert.equal(fields[3].field, '__divider_3');
});
