import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildApiDocsSectionTabs,
  extractApiDocsListRows,
  filterApiDocsEndpoints,
  groupApiDocsEndpoints,
  mergeApiDocsEndpoints
} from './api-docs-catalog-helpers';

test('extractApiDocsListRows handles nested and flat response envelopes', () => {
  assert.deepEqual(extractApiDocsListRows({ data: { data: [{ path: '/api/a' }] } }), [{ path: '/api/a' }]);
  assert.deepEqual(extractApiDocsListRows({ data: [{ path: '/api/b' }] }), [{ path: '/api/b' }]);
  assert.deepEqual(extractApiDocsListRows(null), []);
});

test('mergeApiDocsEndpoints merges list rows with OpenAPI fallback and detects path placeholders', () => {
  const merged = mergeApiDocsEndpoints(
    [
      {
        method: 'get',
        path: '/api/users/{id}',
        title: '—',
        params: 'page:number=1'
      }
    ],
    {
      paths: {
        '/api/users/{id}': {
          get: {
            summary: '获取用户详情',
            'x-login': true,
            operationId: 'getUser'
          }
        },
        '/admin/roles': {
          post: {
            summary: '新增角色',
            'x-auth': true
          }
        }
      }
    }
  );

  assert.equal(merged.length, 2);
  const userEp = merged.find(e => e.key === 'GET /api/users/{id}');
  assert.ok(userEp);
  assert.equal(userEp.title, '获取用户详情');
  assert.equal(userEp.authText, '需要登录');
  assert.equal(userEp.action, 'getUser');
  assert.equal(userEp.params[0].name, 'id');
  assert.equal(userEp.params[0].in, 'path');
  assert.equal(userEp.params[0].required, true);

  const roleEp = merged.find(e => e.key === 'POST /admin/roles');
  assert.ok(roleEp);
  assert.equal(roleEp.authText, '需要权限');
  assert.equal(roleEp.section, '/admin');
});

test('buildApiDocsSectionTabs, filterApiDocsEndpoints, and groupApiDocsEndpoints handle section buckets and keywords', () => {
  const endpoints = [
    { key: 'GET /api/a', method: 'GET', path: '/api/a', title: 'Alpha', authText: '公开', section: '/api', block: 'b1', action: 'a', params: [{ name: 'q' }] },
    { key: 'POST /admin/b', method: 'POST', path: '/admin/b', title: 'Beta', authText: '需要权限', section: '/admin', block: 'b2', action: 'b', params: [] },
    { key: 'GET /health', method: 'GET', path: '/health', title: 'Health', authText: '公开', section: '/health', block: 'b1', action: 'h', params: [] }
  ] as any[];

  assert.deepEqual(buildApiDocsSectionTabs(endpoints), [
    { value: '', label: '全部接口', count: 3 },
    { value: '/api', label: '/api 开放与壳接口', count: 1 },
    { value: '/admin', label: '/admin 管理后台接口', count: 1 },
    { value: '__other__', label: '认证与健康探针', count: 1 }
  ]);

  const otherOnly = filterApiDocsEndpoints(endpoints, { keyword: '', section: '__other__', method: 'ALL', auth: 'ALL' });
  assert.deepEqual(otherOnly.map(e => e.key), ['GET /health']);

  const byParamKw = filterApiDocsEndpoints(endpoints, { keyword: 'q', section: '/api', method: 'GET', auth: '公开' });
  assert.deepEqual(byParamKw.map(e => e.key), ['GET /api/a']);

  const grouped = groupApiDocsEndpoints(endpoints);
  assert.equal(grouped.length, 2);
  assert.equal(grouped[0].block, 'b1');
  assert.equal(grouped[0].items.length, 2);
  assert.equal(grouped[1].block, 'b2');
  assert.equal(grouped[1].items.length, 1);
});
