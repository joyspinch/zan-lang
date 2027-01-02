import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildDetailGetParams,
  buildDetailSections,
  formatDateValue,
  formatJsonValue,
  isJsonLike,
  normalizeDetailTables
} from './detail-drawer-helpers.ts';

test('isJsonLike and formatJsonValue handle JSON strings, objects, and malformed strings safely', () => {
  assert.equal(isJsonLike({ a: 1 }), true);
  assert.equal(isJsonLike('{"a":1}'), true);
  assert.equal(isJsonLike('  [1, 2]  '), true);
  assert.equal(isJsonLike('plain text'), false);

  assert.equal(formatJsonValue('{"a":1}'), '{\n  "a": 1\n}');
  assert.equal(formatJsonValue('{not-json}'), '{not-json}');
  assert.equal(formatJsonValue({ ok: true }), '{\n  "ok": true\n}');
});

test('formatDateValue converts unix seconds and milliseconds and preserves non-timestamp strings', () => {
  assert.equal(formatDateValue(null), '-');
  assert.equal(formatDateValue(''), '-');
  assert.equal(formatDateValue('2026-01-01'), '2026-01-01');
  const secResult = formatDateValue(1_700_000_000);
  const msResult = formatDateValue(1_700_000_000_000);
  assert.equal(secResult, msResult);
  assert.notEqual(secResult, '1700000000');
});

test('buildDetailSections supports explicit sections and infers dict/json/extra fields from columns', () => {
  const explicit = buildDetailSections({
    sections: [{ title: '概览', columns: 3, items: [{ label: 'ID', value: 1 }] }]
  });
  assert.equal(explicit.length, 1);
  assert.equal(explicit[0].title, '概览');
  assert.equal(explicit[0].columns, 3);

  const inferred = buildDetailSections(
    {
      status: '1',
      meta: '{"env":"prod"}',
      note: 'short',
      __internal: 'skip'
    },
    [
      {
        field: 'status',
        headerName: '状态',
        options: [{ Label: '启用', Value: '1' }]
      },
      { field: 'meta', headerName: '元数据' },
      { field: 'act', type: 'button' }
    ]
  );

  assert.equal(inferred.length, 1);
  const items = inferred[0].items;
  assert.equal(items.length, 3);
  assert.equal(items[0].type, 'dict');
  assert.equal(items[0].option?.label, '启用');
  assert.equal(items[1].type, 'json');
  assert.equal(items[1].span, 2);
  assert.equal(items[2].label, 'note');
  assert.equal(items[2].value, 'short');
});

test('normalizeDetailTables and buildDetailGetParams normalize single/multi tables and interpolate templates', () => {
  const tables = normalizeDetailTables({
    table: {
      title: '日志',
      columns: [{ headerName: '时间', field: 'ts', width: '120' }],
      data: [{ ts: '10:00' }]
    }
  });
  assert.equal(tables.length, 1);
  assert.equal(tables[0].title, '日志');
  assert.deepEqual(tables[0].columns, [{ title: '时间', key: 'ts', width: 120 }]);
  assert.deepEqual(tables[0].rows, [{ ts: '10:00' }]);

  const params = buildDetailGetParams(
    { id: 42, tenantCode: 'acme', emptyVal: '' },
    'tenant={tenantCode}&missing={emptyVal}&static=yes'
  );
  assert.deepEqual(params, { id: 42, tenant: 'acme', static: 'yes' });
});
