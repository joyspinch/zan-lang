import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildInitialSubmitBase,
  collectInitialVisibleValues,
  extractSelectedRowIds,
  hasSectionFields,
  interpolateArgsTemplate,
  isSuccessfulResponse,
  parseArgsTemplate
} from './general-form-loader-helpers';

test('hasSectionFields detects fields in top-level sections and tabs', () => {
  assert.equal(hasSectionFields({} as any), false);
  assert.equal(hasSectionFields({ sections: [{ fields: [] }] } as any), false);
  assert.equal(hasSectionFields({ sections: [{ fields: [{ field: 'name' }] }] } as any), true);
  assert.equal(hasSectionFields({ tabs: [{ sections: [{ fields: [{ field: 'age' }] }] }] } as any), true);
});

test('isSuccessfulResponse checks truthy result without error field', () => {
  assert.equal(isSuccessfulResponse(null), false);
  assert.equal(isSuccessfulResponse({ error: new Error('boom') }), false);
  assert.equal(isSuccessfulResponse({ data: { ok: true } }), true);
});

test('interpolateArgsTemplate and parseArgsTemplate substitute placeholders and parse query pairs', () => {
  assert.equal(interpolateArgsTemplate('id={id}&empty={missing}', { id: 42 }), 'id=42&empty=');
  assert.deepEqual(parseArgsTemplate('id={id}&mode=quick', { id: 7 }), { id: '7', mode: 'quick' });
  assert.deepEqual(parseArgsTemplate('', { id: 7 }), {});
  assert.deepEqual(parseArgsTemplate('   ', { id: 7 }), {});
});

test('extractSelectedRowIds checks id, ID, Id, and custom innerKey while dropping blanks', () => {
  const rows = [
    { id: 1 },
    { ID: '2' },
    { Id: 3 },
    { code: 'A-4' },
    { code: '  ' },
    {}
  ];
  assert.deepEqual(extractSelectedRowIds(rows, 'code'), ['1', '2', '3', 'A-4']);
});

test('collectInitialVisibleValues prioritizes single-edit row values over defaults', () => {
  const schema = {
    sections: [
      {
        fields: [
          { field: 'div', component: 'divider' },
          { field: 'name', defaultValue: 'default-name' },
          { field: 'tags', defaultValue: ['a'] }
        ]
      }
    ]
  } as any;

  const addValues = collectInitialVisibleValues(schema, { formItems: [] } as any, [], 'add');
  assert.deepEqual(addValues, { name: 'default-name', tags: ['a'] });

  const editValues = collectInitialVisibleValues(schema, { formItems: [] } as any, [{ name: 'Alice' }], 'edit');
  assert.deepEqual(editValues, { name: 'Alice', tags: ['a'] });

  const legacyValues = collectInitialVisibleValues(
    {} as any,
    {
      formItems: [
        { field: 'hidden', show: false, defaultValue: 'skip' },
        { field: 'count', component: 'input-number', defaultValue: '5' }
      ]
    } as any,
    [],
    'add'
  );
  assert.equal(legacyValues.hidden, undefined);
  assert.equal(legacyValues.count, 5);
});

test('buildInitialSubmitBase sets id for edit/customEdit and ids for batch non-edit actions', () => {
  const batchBase = buildInitialSubmitBase({
    contextParams: { tenant: 't1' },
    propParams: { from: 'list' },
    presetPayload: { preset: true },
    templateArgs: { src: 'row' },
    data: { Action: 'batchAssign' },
    chooseRow: [{ id: 10 }, { id: 20 }],
    innerKey: 'id'
  });
  assert.equal(batchBase.id, undefined);
  assert.equal(batchBase.ids, '10,20');
  assert.equal(batchBase.tenant, 't1');
  assert.equal(batchBase.preset, true);

  const editBase = buildInitialSubmitBase({
    contextParams: {},
    propParams: {},
    presetPayload: {},
    templateArgs: {},
    data: { Action: 'edit' },
    chooseRow: [{ id: 10 }],
    innerKey: 'id'
  });
  assert.equal(editBase.id, 10);
  assert.equal(editBase.ids, undefined);
});
