import assert from 'node:assert/strict';
import test from 'node:test';
import { handleSaveShortcut, mergeLiveValues, patchTabValues } from './form-interaction.ts';
import {
  applyDynamicFieldRules,
  collectAllSchemaFields,
  decorateSchemaLabels,
  expandBatchRowsSchema,
  hasCountPlaceholder,
  normalizeFormSubmitData
} from './general-form-schema.ts';

test('handleSaveShortcut invokes submit on Ctrl/Cmd+S, respects composing/repeat/allowEnter', () => {
  let calls = 0;
  let prevented = false;
  const makeEvent = (overrides: Record<string, any> = {}) => ({
    key: 's',
    ctrlKey: true,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    repeat: false,
    isComposing: false,
    keyCode: 83,
    defaultPrevented: false,
    preventDefault: () => {
      prevented = true;
    },
    ...overrides
  });

  handleSaveShortcut(makeEvent(), () => {
    calls += 1;
  });
  assert.equal(calls, 1);
  assert.equal(prevented, true);

  // Repeat should still preventDefault but not re-trigger submit
  prevented = false;
  handleSaveShortcut(makeEvent({ repeat: true }), () => {
    calls += 1;
  });
  assert.equal(calls, 1);
  assert.equal(prevented, true);

  // Composing IME event is ignored
  prevented = false;
  handleSaveShortcut(makeEvent({ isComposing: true }), () => {
    calls += 1;
  });
  assert.equal(calls, 1);
  assert.equal(prevented, false);

  // Ctrl+Enter only triggers when allowEnter is true
  handleSaveShortcut(makeEvent({ key: 'Enter' }), () => {
    calls += 1;
  }, false);
  assert.equal(calls, 1);
  handleSaveShortcut(makeEvent({ key: 'Enter' }), () => {
    calls += 1;
  }, true);
  assert.equal(calls, 2);
});

test('patchTabValues removes omitted keys within tab scope and mergeLiveValues scopes updates', () => {
  const target: Record<string, unknown> = { a: 1, b: 2, other: 9 };
  patchTabValues(target, new Set(['a', 'b']), { a: 10 });
  assert.deepEqual(target, { a: 10, other: 9 });

  const mergedAll = mergeLiveValues({ a: 1, b: 2 }, { b: 20, c: 30 });
  assert.deepEqual(mergedAll, { a: 1, b: 20, c: 30 });

  const mergedSubset = mergeLiveValues({ a: 1, b: 2 }, { a: 10, b: 20, c: 30 }, new Set(['a']));
  assert.deepEqual(mergedSubset, { a: 10, b: 2 });
});

test('decorateSchemaLabels replaces {count} placeholders without mutating original schema', () => {
  const schema: any = {
    sections: [
      {
        id: 'main',
        title: '批量操作（已选 {count} 项）',
        fields: [{ field: 'reason', label: '修改 {count} 条原因', component: 'input' }]
      }
    ]
  };
  assert.equal(hasCountPlaceholder(schema), true);
  const decorated = decorateSchemaLabels(schema, 5);
  assert.equal(decorated.sections?.[0].title, '批量操作（已选 5 项）');
  assert.equal(decorated.sections?.[0].fields?.[0].label, '修改 5 条原因');
  assert.equal(schema.sections[0].title, '批量操作（已选 {count} 项）');
});

test('expandBatchRowsSchema and normalizeFormSubmitData round-trip batch rows and join primitive arrays', () => {
  const schema: any = {
    sections: [
      {
        id: 'main',
        fields: [
          {
            field: 'items',
            label: '新名称',
            component: 'batch-rows',
            props: { idField: 'id', sourceField: 'name', targetField: 'name' }
          },
          { field: 'tags', label: '标签', component: 'select' },
          { field: '__divider_1', component: 'divider' }
        ]
      }
    ]
  };

  const rows = [
    { id: 101, name: 'Alpha' },
    { id: 102, name: 'Beta' }
  ];
  const expanded = expandBatchRowsSchema(schema, rows, 'id');
  assert.equal(expanded.metas.length, 1);
  assert.equal(expanded.metas[0].entries.length, 2);

  const [e0, e1] = expanded.metas[0].entries;
  const submitted = normalizeFormSubmitData(
    { baseFlag: 1, staleField: 'old' },
    {
      [e0.sourceFormField]: 'Alpha',
      [e0.targetFormField]: 'Alpha-2',
      [e1.sourceFormField]: 'Beta',
      [e1.targetFormField]: 'Beta-2',
      tags: ['a', 'b'],
      __divider_1: 'ignore'
    },
    expanded.schema,
    expanded.metas
  );

  assert.deepEqual(submitted.items, [
    { id: 101, name: 'Alpha-2' },
    { id: 102, name: 'Beta-2' }
  ]);
  assert.equal(submitted.tags, 'a,b');
  assert.equal(submitted.__divider_1, undefined);
  assert.equal(submitted[e0.sourceFormField], undefined);
  assert.equal(submitted[e0.targetFormField], undefined);
});

test('applyDynamicFieldRules and collectAllSchemaFields evaluate optionsWhen and propsWhen stably', () => {
  const schema: any = {
    sections: [
      {
        id: 'main',
        fields: [
          { field: 'mode', component: 'select' },
          {
            field: 'target',
            label: '目标',
            component: 'select',
            optionsWhen: [
              {
                when: { field: 'mode', equals: 'cloud' },
                options: [{ Label: '云端节点', Value: 'c1' }]
              }
            ],
            propsWhen: [
              {
                when: { field: 'mode', equals: 'cloud' },
                label: '云端目标',
                placeholder: '请选择云端节点'
              }
            ]
          }
        ]
      }
    ]
  };

  assert.equal(collectAllSchemaFields(schema, true).length, 2);

  const unchanged = applyDynamicFieldRules(schema, { mode: 'local' });
  assert.equal(unchanged, schema);

  const matched = applyDynamicFieldRules(schema, { mode: 'cloud' });
  const targetField: any = matched.sections?.[0].fields?.[1];
  assert.equal(targetField.label, '云端目标');
  assert.equal(targetField.placeholder, '请选择云端节点');
  assert.deepEqual(targetField.options, [{ Label: '云端节点', Value: 'c1', label: '云端节点', value: 'c1', disabled: false }]);
});
