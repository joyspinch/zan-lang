import assert from 'node:assert/strict';
import test from 'node:test';
import { changedFields, createCellSaves } from './cell-edits.ts';

test('changedFields detects field diffs in place and across reordered rows', () => {
  const row1 = { id: 1, name: 'A', qty: 10 };
  const row2 = { id: 2, name: 'B', qty: 20 };
  const getId = (r: { id: number }) => r.id;

  const same = changedFields([row1, row2], [row1, row2], getId);
  assert.deepEqual(same, []);

  const updated1 = { id: 1, name: 'A', qty: 15 };
  const reordered = changedFields([row1, row2], [row2, updated1], getId);
  assert.deepEqual(reordered, [{ row: updated1, field: 'qty', value: 15, previous: 10 }]);
});

test('createCellSaves serializes edits and restores confirmed value only after last failed edit', async () => {
  const restored: Array<{ id: string | number; field: string; value: unknown }> = [];
  const saves = createCellSaves((id, field, value) => {
    restored.push({ id, field, value });
  });

  const order: string[] = [];
  const p1 = saves.save(1, 'qty', 10, 11, async () => {
    order.push('1-start');
    await new Promise(resolve => setTimeout(resolve, 10));
    order.push('1-end');
    return true;
  });
  const p2 = saves.save(1, 'qty', 11, 12, async () => {
    order.push('2-start');
    order.push('2-end');
    return false;
  });
  await Promise.all([p1, p2]);

  assert.deepEqual(order, ['1-start', '1-end', '2-start', '2-end']);
  assert.deepEqual(restored, [{ id: 1, field: 'qty', value: 11 }]);
});

test('createCellSaves handles thrown errors and detach prevents late restores', async () => {
  const restored: unknown[] = [];
  const saves = createCellSaves((_id, _field, value) => restored.push(value));

  await saves.save(1, 'title', 'old', 'bad', async () => {
    throw new Error('network error');
  });
  assert.deepEqual(restored, ['old']);

  const late = saves.save(1, 'title', 'old', 'new', async () => false);
  saves.detach();
  await late;
  assert.deepEqual(restored, ['old']);
});
