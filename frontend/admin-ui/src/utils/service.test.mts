import assert from 'node:assert/strict';
import test from 'node:test';
import { createServiceConfig, getServiceBaseURL } from './service.ts';

test('createServiceConfig builds default and secondary service entries with proxy patterns', () => {
  const env = {
    VITE_SERVICE_BASE_URL: 'https://localhost:8099/api',
    VITE_OTHER_SERVICE_BASE_URL: JSON.stringify({
      demo: 'https://localhost:9001',
      bi: 'https://localhost:9002'
    })
  } as Env.ImportMeta;

  const config = createServiceConfig(env);
  assert.equal(config.baseURL, 'https://localhost:8099/api');
  assert.equal(config.proxyPattern, '/proxy-default');
  assert.deepEqual(config.other, [
    { key: 'demo', baseURL: 'https://localhost:9001', proxyPattern: '/proxy-demo' },
    { key: 'bi', baseURL: 'https://localhost:9002', proxyPattern: '/proxy-bi' }
  ]);
});

test('getServiceBaseURL switches between direct URLs and proxy patterns based on isProxy', () => {
  const env = {
    VITE_SERVICE_BASE_URL: 'https://localhost:8099/api',
    VITE_OTHER_SERVICE_BASE_URL: `{ demo: 'https://localhost:9001' }`
  } as Env.ImportMeta;

  assert.deepEqual(getServiceBaseURL(env, false), {
    baseURL: 'https://localhost:8099/api',
    otherBaseURL: { demo: 'https://localhost:9001' }
  });

  assert.deepEqual(getServiceBaseURL(env, true), {
    baseURL: '/proxy-default',
    otherBaseURL: { demo: '/proxy-demo' }
  });
});

test('createServiceConfig handles empty VITE_OTHER_SERVICE_BASE_URL safely', () => {
  const env = {
    VITE_SERVICE_BASE_URL: '/api',
    VITE_OTHER_SERVICE_BASE_URL: '   '
  } as Env.ImportMeta;

  const config = createServiceConfig(env);
  assert.equal(config.baseURL, '/api');
  assert.equal(config.proxyPattern, '/proxy-default');
  assert.deepEqual(config.other, []);
});
