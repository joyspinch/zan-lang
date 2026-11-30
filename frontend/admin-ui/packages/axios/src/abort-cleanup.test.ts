import test from 'node:test';
import assert from 'node:assert/strict';
import type { AxiosAdapter, InternalAxiosRequestConfig } from 'axios';
import { createFlatRequest } from './index';
import { serializeQueryParams } from './options';

test('abortControllerMap cleans up on success, error, and onRequest failure', async () => {
  let activeRequests = 0;

  const mockAdapter: AxiosAdapter = async (config: InternalAxiosRequestConfig) => {
    activeRequests += 1;
    if (config.url === '/fail') {
      const err: any = new Error('Server 500');
      err.config = config;
      err.response = { status: 500, data: { msg: 'boom' } };
      throw err;
    }
    return {
      data: { code: 0, data: { ok: true } },
      status: 200,
      statusText: 'OK',
      headers: {},
      config
    };
  };

  let shouldThrowInHook = false;
  const req = createFlatRequest(
    {
      adapter: mockAdapter
    },
    {
      onRequest(config) {
        if (shouldThrowInHook) {
          throw new Error('hook failed');
        }
        return config;
      },
      isBackendSuccess() {
        return true;
      },
      async onBackendFail() {
        return null;
      },
      transformBackendResponse(res) {
        return res.data;
      }
    }
  );

  // 1. Successful request cleans up abortControllerMap
  const ok = await req({ url: '/ok' });
  assert.equal(ok.error, null);
  assert.equal(activeRequests, 1);

  // 2. Failed response cleans up abortControllerMap
  const fail = await req({ url: '/fail' });
  assert.ok(fail.error !== null);
  assert.equal(activeRequests, 2);

  // 3. Throwing inside onRequest hook also cleans up abortControllerMap
  shouldThrowInHook = true;
  const hookErr = await req({ url: '/hook-fail' });
  assert.ok(hookErr.error !== null);
  shouldThrowInHook = false;

  // cancelAllRequest should be a no-op with zero leaked controllers (must not throw or abort anything new)
  let abortedCount = 0;
  const origAbort = AbortController.prototype.abort;
  AbortController.prototype.abort = function patchedAbort(...args) {
    abortedCount += 1;
    return origAbort.apply(this, args);
  };
  try {
    req.cancelAllRequest();
    assert.equal(abortedCount, 0, 'no leaked AbortController entries should remain after settled requests');
  } finally {
    AbortController.prototype.abort = origAbort;
  }
});

test('serializeQueryParams handles primitives, arrays, nested objects, Dates, null, and undefined', () => {
  assert.equal(serializeQueryParams(null), '');
  assert.equal(serializeQueryParams({ page: 1, q: 'hello world', skip: undefined, empty: null }), 'page=1&q=hello%20world&empty=');
  assert.equal(
    serializeQueryParams({ ids: [10, 20], filter: { status: 'active', active: true } }),
    'ids%5B0%5D=10&ids%5B1%5D=20&filter%5Bstatus%5D=active&filter%5Bactive%5D=true'
  );
  const d = new Date('2026-01-02T03:04:05.000Z');
  assert.equal(serializeQueryParams({ at: d }), `at=${encodeURIComponent(d.toISOString())}`);
});
