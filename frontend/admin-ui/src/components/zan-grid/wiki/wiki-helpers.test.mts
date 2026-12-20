import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildDeptOptions,
  buildEditDocForm,
  buildNewDocForm,
  buildSpaceModalState,
  normalizeHistoryResponse,
  resolveInitialActiveSpaceId
} from './wiki-helpers';

test('buildDeptOptions prepends default space option and normalizes department entries', () => {
  assert.deepEqual(buildDeptOptions(null), [{ label: '通用空间', value: 0 }]);
  assert.deepEqual(
    buildDeptOptions([
      { id: '12', name: '研发部' },
      { id: 3, name: '产品部' }
    ]),
    [
      { label: '通用空间', value: 0 },
      { label: '研发部', value: 12 },
      { label: '产品部', value: 3 }
    ]
  );
});

test('resolveInitialActiveSpaceId preserves active space or picks first available', () => {
  const spaces = [{ id: 10 }, { id: 20 }] as any[];
  assert.equal(resolveInitialActiveSpaceId(5, spaces), 5);
  assert.equal(resolveInitialActiveSpaceId(0, spaces), 10);
  assert.equal(resolveInitialActiveSpaceId(0, []), 0);
});

test('buildNewDocForm and buildEditDocForm initialize document form states', () => {
  assert.deepEqual(buildNewDocForm(7), {
    id: 0,
    spaceId: 7,
    title: '',
    tags: '',
    body: '',
    note: '',
    status: 1
  });

  assert.deepEqual(
    buildEditDocForm({
      id: 42,
      spaceId: 7,
      title: '规范',
      status: 0
    } as any),
    {
      id: 42,
      spaceId: 7,
      title: '规范',
      tags: '',
      body: '',
      note: '',
      status: 0
    }
  );
});

test('buildSpaceModalState handles create defaults and edit overrides including status 0', () => {
  assert.deepEqual(buildSpaceModalState(), {
    visible: true,
    id: 0,
    name: '',
    description: '',
    icon: 'mdi:folder-outline',
    departmentId: 0,
    sortOrder: 1,
    status: 1
  });

  assert.deepEqual(
    buildSpaceModalState({
      id: 9,
      name: '运维手册',
      description: 'SLA',
      icon: 'mdi:server',
      departmentId: 2,
      sortOrder: 5,
      status: 0
    } as any),
    {
      visible: true,
      id: 9,
      name: '运维手册',
      description: 'SLA',
      icon: 'mdi:server',
      departmentId: 2,
      sortOrder: 5,
      status: 0
    }
  );
});

test('normalizeHistoryResponse validates revision arrays and rollback flags', () => {
  assert.deepEqual(normalizeHistoryResponse(null), { revisions: [], canRollback: false });
  assert.deepEqual(normalizeHistoryResponse({ revisions: 'bad', canRollback: 1 }), {
    revisions: [],
    canRollback: true
  });
  const revs = [{ rev: 3 }];
  assert.deepEqual(normalizeHistoryResponse({ revisions: revs, canRollback: false }), {
    revisions: revs,
    canRollback: false
  });
});
