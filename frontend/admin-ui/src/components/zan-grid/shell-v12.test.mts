import assert from 'node:assert/strict';
import test from 'node:test';
import {
  matchesRowSelectableRule,
  normalizeTableConfResponse
} from './protocol-normalizer.ts';
import {
  buildZanFormFields,
  normalizeLegacyFormItem
} from './forms/schema-adapter.ts';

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
