import assert from 'node:assert/strict';
import test from 'node:test';
import { createPageQuery } from './page-query.ts';

test('createPageQuery deduplicates identical active queries unless forced', () => {
  const query = createPageQuery<{ page: number; q: string }>();

  const first = query.start({ page: 1, q: 'abc' });
  assert.ok(first);
  assert.equal(first.signal.aborted, false);

  const dup = query.start({ page: 1, q: 'abc' });
  assert.equal(dup, undefined);
  assert.equal(first.signal.aborted, false);

  const forced = query.start({ page: 1, q: 'abc' }, true);
  assert.ok(forced);
  assert.equal(first.signal.aborted, true);
  assert.equal(forced.signal.aborted, false);
  assert.equal(first.finish(), false);
  assert.equal(forced.finish(), true);
});

test('createPageQuery aborts superseded query and supports explicit cancel', () => {
  const query = createPageQuery<{ id: number }>();

  const q1 = query.start({ id: 1 });
  assert.ok(q1);

  const q2 = query.start({ id: 2 });
  assert.ok(q2);
  assert.equal(q1.signal.aborted, true);
  assert.equal(q2.signal.aborted, false);

  const canceled = query.cancel();
  assert.deepEqual(canceled, { id: 2 });
  assert.equal(q2.signal.aborted, true);
  assert.equal(q2.finish(), false);
  assert.equal(query.cancel(), undefined);
});

test('createPageQuery allows re-running the same query after finish', () => {
  const query = createPageQuery<{ page: number }>();

  const first = query.start({ page: 3 });
  assert.ok(first);
  assert.equal(first.finish(), true);
  assert.equal(first.finish(), false);

  const second = query.start({ page: 3 });
  assert.ok(second);
  assert.equal(second.signal.aborted, false);
});
