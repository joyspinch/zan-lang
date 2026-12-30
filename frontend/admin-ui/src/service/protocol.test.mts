import assert from 'node:assert/strict';
import test from 'node:test';
import { cleanApiBasePath, resolveCrudActionUrl, shellEndpoints } from './protocol.ts';

test('cleanApiBasePath strips query/hash/trailing slashes and ensures leading slash', () => {
  assert.equal(cleanApiBasePath(''), '');
  assert.equal(cleanApiBasePath('   '), '');
  assert.equal(cleanApiBasePath('/api/users///?page=1#top'), '/api/users');
  assert.equal(cleanApiBasePath('admin/orders?tab=pending'), '/admin/orders');
  assert.equal(cleanApiBasePath('/api/v1/items/#section'), '/api/v1/items');
});

test('resolveCrudActionUrl joins relative actions and preserves absolute paths', () => {
  assert.equal(resolveCrudActionUrl('/api/users', 'list'), '/api/users/list');
  assert.equal(resolveCrudActionUrl('/api/users/?dept=2', 'edit'), '/api/users/edit');
  assert.equal(resolveCrudActionUrl('/api/users', '/api/custom/export'), '/api/custom/export');
  assert.equal(resolveCrudActionUrl('', 'options'), '/options');
  assert.equal(resolveCrudActionUrl('/api/users/', ''), '/api/users');
});

test('shellEndpoints declares all required Zan.Mvc shell contract routes', () => {
  assert.equal(shellEndpoints.login, '/api/shell/login');
  assert.equal(shellEndpoints.forgotCode, '/api/shell/forgot/code');
  assert.equal(shellEndpoints.forgotReset, '/api/shell/forgot/reset');
  assert.equal(shellEndpoints.logout, '/api/shell/logout');
  assert.equal(shellEndpoints.refreshToken, '/api/shell/refresh');
  assert.equal(shellEndpoints.userInfo, '/api/shell/me');
  assert.equal(shellEndpoints.userConfig, '/api/shell/prefs');
  assert.equal(shellEndpoints.menu, '/api/shell/menu');
  assert.equal(shellEndpoints.dict, '/api/shell/dict');
  assert.equal(shellEndpoints.meta, '/api/shell/meta');
});
