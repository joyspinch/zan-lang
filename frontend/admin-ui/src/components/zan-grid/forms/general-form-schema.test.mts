import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyDynamicFieldRules,
  buildFallbackFormConfig,
  collectAllSchemaFields,
  decorateSchemaLabels,
  expandBatchRowsSchema,
  hasCountPlaceholder,
  normalizeFormSubmitData,
  resolveFallbackComponent,
  shouldSkipFallbackColumn
} from './general-form-schema.ts';

test('collectAllSchemaFields walks sections, tabs, nested options, and conditional optionsWhen', () => {
  const schema = {
    sections: [
      {
        fields: [
          {
            field: 'mode',
            component: 'select',
            options: [{ label: 'A', value: 'a', fields: [{ field: 'subA', component: 'input' }] }],
            optionsWhen: [
              {
                when: { mode: 'b' },
                options: [{ label: 'B', value: 'b', sections: [{ fields: [{ field: 'subB', component: 'input' }] }] }]
              }
            ]
          }
        ]
      }
    ],
    tabs: [
      {
        name: 't1',
        title: 'Tab',
        sections: [{ fields: [{ field: 'tabField', component: 'input' }] }]
      }
    ]
  } as any;

  assert.deepEqual(
    collectAllSchemaFields(schema, false).map(f => f.field),
    ['mode', 'subA', 'tabField']
  );
  assert.deepEqual(
    collectAllSchemaFields(schema, true).map(f => f.field),
    ['mode', 'subA', 'subB', 'tabField']
  );
});

test('hasCountPlaceholder and decorateSchemaLabels replace {count} without mutating original schema', () => {
  const schema = {
    sections: [{ title: '已选 {count} 项', fields: [{ field: 'note', label: '为 {count} 条添加备注', component: 'input' }] }],
    tabs: [{ name: 't', title: 'T', sections: [{ title: '共 {count} 条', fields: [] }] }]
  } as any;

  assert.equal(hasCountPlaceholder(schema), true);
  assert.equal(hasCountPlaceholder({ sections: [{ title: 'Plain', fields: [] }] } as any), false);

  const decorated = decorateSchemaLabels(schema, 5);
  assert.equal(decorated.sections?.[0].title, '已选 5 项');
  assert.equal(decorated.sections?.[0].fields?.[0].label, '为 5 条添加备注');
  assert.equal(decorated.tabs?.[0].sections?.[0].title, '共 5 条');
  assert.equal(schema.sections[0].title, '已选 {count} 项');
});

test('expandBatchRowsSchema and normalizeFormSubmitData round-trip batch rows and clean keys', () => {
  const baseSchema = {
    sections: [
      {
        fields: [
          {
            field: 'items',
            label: '批量改价',
            component: 'batch-rows',
            props: { idField: 'skuId', sourceField: 'price', targetField: 'newPrice', targetComponent: 'input-number' }
          },
          { field: 'tags', label: '标签', component: 'checkbox-group' },
          { field: 'matrix', label: '时段', component: 'custom' },
          { field: 'staleField', label: '旧字段', component: 'input' }
        ]
      }
    ]
  } as any;

  const { schema, metas } = expandBatchRowsSchema(baseSchema, [
    { skuId: 101, price: 20 },
    { skuId: 102, price: 35 }
  ]);
  assert.equal(metas.length, 1);
  assert.equal(metas[0].entries.length, 2);
  assert.equal(schema.sections?.[0].fields?.[0].disabled, true);
  assert.equal(schema.sections?.[0].fields?.[1].defaultValue, 20);

  const submitData = normalizeFormSubmitData(
    { staleField: 'old', __divider_0: 'x', keepMeta: 'ok' },
    {
      __batch_src_0_0: '20',
      __batch_dst_0_0: 25,
      __batch_src_0_1: '35',
      __batch_dst_0_1: 40,
      tags: ['hot', 'new'],
      matrix: [1, 2, 3]
    },
    baseSchema,
    metas,
    { activeValues: { tags: ['hot', 'new'], matrix: [1, 2, 3] } }
  );

  assert.equal('staleField' in submitData, false);
  assert.equal('__divider_0' in submitData, false);
  assert.equal('__batch_src_0_0' in submitData, false);
  assert.equal('__batch_dst_0_0' in submitData, false);
  assert.equal(submitData.keepMeta, 'ok');
  assert.equal(submitData.tags, 'hot,new');
  assert.deepEqual(submitData.matrix, [1, 2, 3]);
  assert.deepEqual(submitData.items, [
    { skuId: 101, newPrice: 25 },
    { skuId: 102, newPrice: 40 }
  ]);
});

test('fallback column helpers skip system/id/button columns and map types accurately', () => {
  assert.equal(resolveFallbackComponent({ type: 'decimal' }), 'input-number');
  assert.equal(resolveFallbackComponent({ type: 'dict' }), 'select');
  assert.equal(resolveFallbackComponent({ type: 'bool' }), 'switch');
  assert.equal(resolveFallbackComponent({ type: 'datetime' }), 'datetime-picker');

  assert.equal(shouldSkipFallbackColumn({ field: 'userId', type: 'int' }, 0), true);
  assert.equal(shouldSkipFallbackColumn({ field: 'createAt', type: 'text' }, 1), true);
  assert.equal(shouldSkipFallbackColumn({ field: 'logo', type: 'image' }, 1), true);
  assert.equal(shouldSkipFallbackColumn({ field: 'status', headerName: '状态', type: 'dict' }, 1), false);

  const cfg = buildFallbackFormConfig(
    [
      { field: 'id', type: 'int' },
      { field: 'status', headerName: '状态', type: 'dict', dictKey: 'order_status' },
      { field: 'note', headerName: '备注', type: 'textarea' }
    ],
    { title: '编辑订单' }
  );
  assert.equal(cfg.formItems.length, 2);
  assert.equal(cfg.formItems[0].dataSource?.dictKey, 'order_status');
  assert.equal(cfg.formItems[1].placeholder, '请输入备注');
});

test('applyDynamicFieldRules preserves reference equality when no rule matches and patches when matched', () => {
  const schema = {
    sections: [
      {
        fields: [
          {
            field: 'target',
            label: '目标',
            component: 'select',
            options: [{ label: 'Default', value: 'd' }],
            optionsWhen: [
              {
                when: { field: 'kind', equals: 'vip' },
                options: [{ Name: undefined, Label: 'VIP Option', Value: 'v', disabled: 0 }]
              }
            ],
            propsWhen: [
              {
                when: { field: 'kind', equals: 'vip' },
                label: 'VIP 目标',
                placeholder: '请选择 VIP 目标',
                props: { clearable: true }
              }
            ]
          }
        ]
      }
    ]
  } as any;

  assert.equal(applyDynamicFieldRules(schema, { kind: 'normal' }), schema);

  const patched = applyDynamicFieldRules(schema, { kind: 'vip' });
  assert.notEqual(patched, schema);
  const target = patched.sections?.[0].fields?.[0] as any;
  assert.equal(target.label, 'VIP 目标');
  assert.equal(target.placeholder, '请选择 VIP 目标');
  assert.equal(target.props.clearable, true);
  assert.deepEqual(target.options, [
    { Name: undefined, Label: 'VIP Option', Value: 'v', disabled: false, label: 'VIP Option', value: 'v' }
  ]);
});
