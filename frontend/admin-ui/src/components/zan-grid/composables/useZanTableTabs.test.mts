import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getTabField,
  getTabIndex,
  replaceApiController,
  resolveTabMode,
  splitApiObj
} from './model/table-tab-helpers.ts';

test('splitApiObj and replaceApiController preserve query strings and hash fragments', () => {
  assert.deepEqual(splitApiObj(' /api/v1/users?active=1#top '), {
    path: '/api/v1/users',
    query: 'active=1',
    hash: '#top'
  });

  assert.equal(replaceApiController('/api/v1/users?active=1#top', 'roles'), '/api/v1/roles?active=1#top');
  assert.equal(replaceApiController('/api/v1/users', 'audit'), '/api/v1/audit');
  assert.equal(replaceApiController('', 'roles'), '');
});

test('getTabIndex and getTabField resolve PascalCase, camelCase, and fallback defaults', () => {
  assert.equal(getTabIndex({ Index: 'pending' }), 'pending');
  assert.equal(getTabIndex({ index: 'active' }), 'active');
  assert.equal(getTabIndex({ Value: 1 }), '1');
  assert.equal(getTabIndex({ value: 2 }), '2');
  assert.equal(getTabIndex({}), '');

  assert.equal(getTabField({ Field: 'status' }), 'status');
  assert.equal(getTabField({ field: 'category' }), 'category');
  assert.equal(getTabField({}), 'tab');
});

test('resolveTabMode handles explicit aliases and implicit page-tab fallback', () => {
  assert.equal(resolveTabMode({ Conf: { tabMode: 'pages' } }), 'pages');
  assert.equal(resolveTabMode({ Conf: { TabMode: '1' } }), 'pages');
  assert.equal(resolveTabMode({ Conf: { tabsMode: 'views' } }), 'pages');
  assert.equal(resolveTabMode({ Conf: { tabMode: 'filter' } }), 'tags');
  assert.equal(resolveTabMode({ tabMode: '0' }), 'tags');
  assert.equal(resolveTabMode({ Tabs: [{ Index: 'a' }], Columns: [] }), 'pages');
  assert.equal(resolveTabMode({ Tabs: [{ Index: 'a' }], Columns: [{ field: 'id' }] }), 'tags');
});
