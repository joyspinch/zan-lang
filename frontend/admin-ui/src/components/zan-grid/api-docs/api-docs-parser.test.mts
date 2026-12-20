import assert from 'node:assert/strict';
import test from 'node:test';
import {
  authTagType,
  buildBodyExample,
  buildCurlPreview,
  deriveBlock,
  deriveSection,
  extractOpenApiParams,
  extractOpenApiResponses,
  isApiEndpoint,
  methodTagType,
  parseTextParams,
  sectionSortRank,
  type ApiEndpoint
} from './api-docs-parser.ts';

test('methodTagType and authTagType map HTTP verbs and auth labels to tag tones', () => {
  assert.equal(methodTagType('get'), 'success');
  assert.equal(methodTagType('POST'), 'info');
  assert.equal(methodTagType('PUT'), 'warning');
  assert.equal(methodTagType('PATCH'), 'warning');
  assert.equal(methodTagType('DELETE'), 'error');
  assert.equal(methodTagType('OPTIONS'), 'default');

  assert.equal(authTagType('公开'), 'success');
  assert.equal(authTagType('需要权限'), 'warning');
  assert.equal(authTagType('需要登录'), 'info');
  assert.equal(authTagType('未知'), 'default');
});

test('deriveSection, deriveBlock, sectionSortRank and isApiEndpoint classify paths accurately', () => {
  assert.equal(deriveSection('/api/v1/users'), '/api');
  assert.equal(deriveSection('/health'), '/health');
  assert.equal(deriveSection('/'), '/');

  assert.equal(deriveBlock('/admin/system/users'), '/admin/system');
  assert.equal(deriveBlock('/api/{id}'), '/api');
  assert.equal(deriveBlock('/health'), '/health');

  assert.equal(sectionSortRank('/api'), 0);
  assert.equal(sectionSortRank('/admin'), 1);
  assert.equal(sectionSortRank('/health'), 2);

  assert.equal(isApiEndpoint('GET', '/api/users'), true);
  assert.equal(isApiEndpoint('POST', '/login'), true);
  assert.equal(isApiEndpoint('GET', '/login'), false);
  assert.equal(isApiEndpoint('GET', '/'), false);
  assert.equal(isApiEndpoint('GET', '/.well-known/acme'), false);
  assert.equal(isApiEndpoint('GET', '/assets/app.js'), false);
});

test('parseTextParams parses required markers, types, and default values', () => {
  assert.deepEqual(parseTextParams('—', 'query'), []);
  const params = parseTextParams('page:integer=1  keyword:string*  active:boolean=true', 'query');
  assert.equal(params.length, 3);
  assert.deepEqual(params[0], {
    name: 'page',
    in: 'query',
    type: 'integer',
    required: false,
    defaultVal: '1',
    description: ''
  });
  assert.deepEqual(params[1], {
    name: 'keyword',
    in: 'query',
    type: 'string',
    required: true,
    defaultVal: '',
    description: ''
  });
  assert.equal(params[2].defaultVal, 'true');
});

test('buildBodyExample coerces numeric and boolean defaults for body params only', () => {
  const json = buildBodyExample([
    { name: 'id', in: 'path', type: 'integer', required: true, defaultVal: '1', description: '' },
    { name: 'count', in: 'body', type: 'integer', required: true, defaultVal: '42', description: '' },
    { name: 'enabled', in: 'body', type: 'boolean', required: false, defaultVal: 'true', description: '' },
    { name: 'title', in: 'body', type: 'string', required: false, defaultVal: '', description: '' }
  ]);
  assert.deepEqual(JSON.parse(json), { count: 42, enabled: true, title: '' });
  assert.equal(buildBodyExample([]), '{}');
});

test('extractOpenApiParams and extractOpenApiResponses parse OpenAPI operation objects and fallbacks', () => {
  const op = {
    parameters: [
      { name: 'page', in: 'query', required: false, schema: { type: 'integer', default: 1 }, description: '页码' }
    ],
    requestBody: {
      content: {
        'application/json': {
          schema: {
            required: ['name'],
            properties: {
              name: { type: 'string', description: '名称' },
              age: { type: 'integer', default: 18 }
            }
          }
        }
      }
    },
    responses: {
      '200': {
        description: '成功',
        content: {
          'application/json': {
            example: { code: 0, msg: 'ok' }
          }
        }
      }
    }
  };

  const params = extractOpenApiParams(op);
  assert.equal(params.length, 3);
  assert.equal(params[0].name, 'page');
  assert.equal(params[0].defaultVal, '1');
  assert.equal(params[1].name, 'name');
  assert.equal(params[1].required, true);
  assert.equal(params[2].defaultVal, '18');

  const responses = extractOpenApiResponses(op, '', '');
  assert.equal(responses.length, 1);
  assert.equal(responses[0].status, '200');
  assert.deepEqual(JSON.parse(responses[0].example), { code: 0, msg: 'ok' });

  const fallback = extractOpenApiResponses(null, 'OK', '{"ok":true}');
  assert.equal(fallback.length, 1);
  assert.equal(fallback[0].contentType, 'application/json');
});

test('buildCurlPreview encodes query params, adds session header for protected routes, and includes JSON body', () => {
  const ep: ApiEndpoint = {
    key: 'POST /api/items',
    method: 'POST',
    path: '/api/items',
    title: '创建条目',
    authText: '需要权限',
    section: '/api',
    block: '/api/items',
    action: 'Items.Create',
    params: [
      { name: 'q', in: 'query', type: 'string', required: false, defaultVal: 'a b', description: '' },
      { name: 'name', in: 'body', type: 'string', required: true, defaultVal: 'demo', description: '' }
    ],
    bodyExample: '{\n  "name": "demo"\n}',
    responses: [],
    responsesText: '',
    sample: ''
  };
  const cmd = buildCurlPreview(ep, 'https://example.test');
  assert.match(cmd, /curl -X POST "https:\/\/example\.test\/api\/items\?q=a%20b"/);
  assert.match(cmd, /Cookie: zan_sid=<your_session>/);
  assert.match(cmd, /Content-Type: application\/json/);
  assert.match(cmd, /-d '\{   "name": "demo" \}'/);
  assert.equal(buildCurlPreview(null), '');
});
