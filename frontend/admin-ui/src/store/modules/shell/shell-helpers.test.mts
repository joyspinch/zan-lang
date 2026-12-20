import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildActiveBlockingState,
  normalizeContextOptions,
  normalizeExternalAuthConfig,
  normalizeHeaderBadges,
  normalizeNotifyConfig,
  normalizeTenantSwitcherConfig,
  resolveDisplayBrand,
  resolvePreferredContextValue,
  sanitizeMetaText
} from './shell-helpers.ts';

test('sanitizeMetaText and resolveDisplayBrand strip placeholder tokens and prioritize tenant company', () => {
  assert.equal(sanitizeMetaText('  {{NAME}}  '), '');
  assert.equal(sanitizeMetaText('  Zan Admin  '), 'Zan Admin');
  assert.equal(sanitizeMetaText(null), '');

  assert.equal(resolveDisplayBrand(12, true, 'Platform Title', 'Acme Corp'), 'Acme Corp');
  assert.equal(resolveDisplayBrand(0, false, 'Platform Title', 'Acme Corp'), 'Acme Corp');
  assert.equal(resolveDisplayBrand(0, true, '  Platform Title  ', 'Acme Corp'), 'Platform Title');
  assert.equal(resolveDisplayBrand(0, true, '{{NAME}}', 'Acme Corp'), 'Acme Corp');
  assert.equal(resolveDisplayBrand(0, true, '{{NAME}}', ''), '');
});

test('normalizeContextOptions and resolvePreferredContextValue support wrapped arrays and fallbacks', () => {
  const opts = normalizeContextOptions({
    items: [
      'alpha',
      42,
      { code: 'c1', name: 'Shop One' },
      { id: 'i2', title: 'Shop Two' },
      { value: '   ', label: 'Ignored' }
    ]
  });
  assert.equal(opts.length, 4);
  assert.deepEqual(opts[0], { label: 'alpha', value: 'alpha' });
  assert.deepEqual(opts[1], { label: '42', value: '42' });
  assert.equal(opts[2].value, 'c1');
  assert.equal(opts[2].label, 'Shop One');
  assert.equal(opts[3].value, 'i2');
  assert.equal(opts[3].label, 'Shop Two');

  assert.deepEqual(normalizeContextOptions({ data: [{ value: 'v1' }] }).map(o => o.label), ['v1']);
  assert.deepEqual(normalizeContextOptions(null), []);

  assert.equal(resolvePreferredContextValue(opts, 'c1', 'alpha'), 'c1');
  assert.equal(resolvePreferredContextValue(opts, 'missing', 'i2'), 'i2');
  assert.equal(resolvePreferredContextValue(opts, 'missing', 'also-missing'), 'alpha');
  assert.equal(resolvePreferredContextValue([], '', 'fallback'), 'fallback');
});

test('normalizeHeaderBadges, normalizeNotifyConfig, normalizeExternalAuthConfig and normalizeTenantSwitcherConfig', () => {
  assert.deepEqual(normalizeHeaderBadges(null), []);
  assert.deepEqual(
    normalizeHeaderBadges([
      null,
      { text: '   ' },
      { id: 7, text: ' Beta ', route: ' /beta ', hideOnMobile: 1 }
    ]),
    [{ id: '7', text: 'Beta', type: 'info', route: '/beta', hideOnMobile: true }]
  );

  assert.equal(normalizeNotifyConfig({}), null);
  assert.deepEqual(
    normalizeNotifyConfig({
      pagePath: ' /notify ',
      unreadUrl: ' /api/unread ',
      streamUrl: '  ',
      readUrl: ' /api/read '
    }),
    {
      pagePath: '/notify',
      unreadUrl: '/api/unread',
      streamUrl: undefined,
      readUrl: '/api/read'
    }
  );

  assert.equal(normalizeExternalAuthConfig({ enabled: false }), null);
  assert.deepEqual(
    normalizeExternalAuthConfig({
      enabled: true,
      provider: ' qianniu ',
      containerBridges: [' qn ', '', '  ding  '],
      agentLogin: { enabled: true, url: '/agent' }
    }),
    {
      enabled: true,
      provider: 'qianniu',
      modeLabel: undefined,
      primaryButtonText: undefined,
      authorizeEndpoint: undefined,
      authorizeUrl: undefined,
      exchangeUrl: undefined,
      autoRedirect: false,
      mockMode: false,
      containerBridges: ['qn', 'ding'],
      qianniuLoginUrl: undefined,
      qianniuAppxBridge: false,
      qianniuHint: false,
      agentLogin: { enabled: true, url: '/agent' },
      mockQuickLogin: undefined
    }
  );

  assert.equal(normalizeTenantSwitcherConfig({ options: [] }, 5), null);
  assert.deepEqual(
    normalizeTenantSwitcherConfig(
      {
        switchUrl: ' /switch ',
        exitUrl: ' /exit ',
        options: [{ value: '3', label: 'Tenant 3', code: 't3' }]
      },
      9
    ),
    {
      label: '管理视角',
      switchUrl: '/switch',
      exitUrl: '/exit',
      currentId: 9,
      options: [{ value: 3, label: 'Tenant 3', code: 't3' }]
    }
  );
});

test('buildActiveBlockingState merges payload overrides and rejects empty code or missing rule', () => {
  assert.equal(buildActiveBlockingState('', { title: 'X' }), null);
  assert.equal(buildActiveBlockingState('EXPIRED', undefined), null);
  assert.deepEqual(
    buildActiveBlockingState(
      ' EXPIRED ',
      {
        title: 'Default Title',
        description: 'Default Desc',
        actionText: 'Renew',
        actionUrl: '/renew-default',
        recheckUrl: '/recheck',
        recheckText: 'Recheck'
      },
      undefined,
      { msg: 'Payload Desc', renewUrl: '/renew-override' }
    ),
    {
      code: 'EXPIRED',
      title: 'Default Title',
      description: 'Payload Desc',
      actionText: 'Renew',
      actionUrl: '/renew-override',
      recheckUrl: '/recheck',
      recheckText: 'Recheck'
    }
  );
});
