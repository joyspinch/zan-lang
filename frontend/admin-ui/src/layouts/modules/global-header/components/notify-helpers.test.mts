import assert from 'node:assert/strict';
import test from 'node:test';
import {
  notifyKindLabel,
  parseSseUnreadCount,
  parseUnreadPayload,
  resolveNotifyNavigation
} from './notify-helpers.ts';

test('notifyKindLabel maps known notification kinds and falls back to 通知', () => {
  assert.equal(notifyKindLabel('assign'), '派工');
  assert.equal(notifyKindLabel('mention'), '提及');
  assert.equal(notifyKindLabel('done'), '流程');
  assert.equal(notifyKindLabel('alert'), '告警');
  assert.equal(notifyKindLabel('message'), '私信');
  assert.equal(notifyKindLabel('unknown'), '通知');
});

test('parseUnreadPayload unwraps enveloped and bare responses and clamps negative counts', () => {
  const enveloped = parseUnreadPayload({
    code: 0,
    data: {
      count: 3,
      items: [{ id: 10, kind: 'alert', content: '  CPU high  ', link: ' /ops/alerts ', createdAt: ' 10:00 ' }]
    }
  });
  assert.equal(enveloped.count, 3);
  assert.deepEqual(enveloped.items, [
    { id: 10, kind: 'alert', content: 'CPU high', link: '/ops/alerts', createdAt: '10:00' }
  ]);

  const bare = parseUnreadPayload({ count: -5, items: [{ content: 'hi' }] });
  assert.equal(bare.count, 0);
  assert.equal(bare.items[0].id, 1);
});

test('parseSseUnreadCount parses valid JSON counts and rejects malformed payloads', () => {
  assert.equal(parseSseUnreadCount('{"count":7}'), 7);
  assert.equal(parseSseUnreadCount('{"count":-2}'), 0);
  assert.equal(parseSseUnreadCount('{"count":"bad"}'), null);
  assert.equal(parseSseUnreadCount('not-json'), null);
});

test('resolveNotifyNavigation routes safe internal paths, opens http(s), and blocks protocol-relative/javascript links', () => {
  assert.deepEqual(resolveNotifyNavigation('/tickets/42'), { mode: 'route', target: '/tickets/42' });
  assert.deepEqual(resolveNotifyNavigation('', '/notify/center'), { mode: 'route', target: '/notify/center' });
  assert.deepEqual(resolveNotifyNavigation('https://example.com/a'), {
    mode: 'external',
    target: 'https://example.com/a'
  });
  assert.deepEqual(resolveNotifyNavigation('//evil.example.com/phish'), { mode: 'none', target: '' });
  assert.deepEqual(resolveNotifyNavigation('javascript:alert(1)'), { mode: 'none', target: '' });
});
