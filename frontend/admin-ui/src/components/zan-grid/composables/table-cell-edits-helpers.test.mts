import assert from 'node:assert/strict';
import test from 'node:test';
import { collectInferredColumnTypes, resolveRowKey } from './table-cell-edits-helpers.ts';

test('resolveRowKey checks configured key, id, ID, stable object fallback, and primitives', () => {
  assert.equal(resolveRowKey({ code: 'A1', id: 2, ID: 3 }, 'code'), 'A1');
  assert.equal(resolveRowKey({ code: '', id: 2, ID: 3 }, 'code'), 2);
  assert.equal(resolveRowKey({ ID: 3 }, 'code'), 3);

  const keyless = { name: 'no-id' };
  const first = resolveRowKey(keyless, 'code');
  const second = resolveRowKey(keyless, 'code');
  assert.equal(typeof first, 'string');
  assert.match(String(first), /^__row_\d+$/);
  assert.equal(first, second);

  const other = { name: 'no-id' };
  assert.notEqual(resolveRowKey(other, 'code'), first);

  assert.equal(resolveRowKey(null, 'code'), '');
  assert.equal(resolveRowKey('raw', 'code'), 'raw');
});

test('collectInferredColumnTypes infers missing fields and returns null when nothing changes', () => {
  assert.equal(collectInferredColumnTypes([], [{ field: 'price' }], {}), null);
  assert.equal(collectInferredColumnTypes([{ price: 10 }], [], {}), null);

  const inferred = collectInferredColumnTypes(
    [{ price: 10, createdAt: '2026-12-01' }],
    [{ field: 'price' }, { prop: 'createdAt' }],
    {}
  );
  assert.ok(inferred);
  assert.equal(inferred.price, 'number');
  assert.equal(inferred.createdAt, 'date');

  assert.equal(
    collectInferredColumnTypes(
      [{ price: 10, createdAt: '2026-12-01' }],
      [{ field: 'price' }, { prop: 'createdAt' }],
      inferred
    ),
    null
  );
});
