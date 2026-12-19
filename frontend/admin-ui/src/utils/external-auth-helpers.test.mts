import assert from 'node:assert/strict';
import test from 'node:test';
import {
  extractExternalToken,
  isAdminLoginMode,
  isSafeExternalRedirectUrl,
  parseExternalAuthQuery,
  parseQianniuContext,
  stripQueryParamsFromUrl
} from './external-auth-helpers.ts';

test('isAdminLoginMode detects admin mode query param safely', () => {
  assert.equal(isAdminLoginMode('?mode=admin'), true);
  assert.equal(isAdminLoginMode('?foo=1&mode=admin'), true);
  assert.equal(isAdminLoginMode('?mode=user'), false);
  assert.equal(isAdminLoginMode(''), false);
});

test('extractExternalToken supports PascalCase, camelCase, and token aliases', () => {
  assert.equal(extractExternalToken({ AccessToken: '  tok-a  ' }), 'tok-a');
  assert.equal(extractExternalToken({ accessToken: 'tok-b' }), 'tok-b');
  assert.equal(extractExternalToken({ token: 'tok-c' }), 'tok-c');
  assert.equal(extractExternalToken({ AccessToken: 123 }), '');
  assert.equal(extractExternalToken(null), '');
});

test('isSafeExternalRedirectUrl permits relative paths and http(s) while blocking unsafe targets', () => {
  assert.equal(isSafeExternalRedirectUrl('/oauth/authorize?client_id=1'), true);
  assert.equal(isSafeExternalRedirectUrl('https://localhost:8099/sso'), true);
  assert.equal(isSafeExternalRedirectUrl('http://localhost:8099/sso'), true);

  assert.equal(isSafeExternalRedirectUrl(''), false);
  assert.equal(isSafeExternalRedirectUrl('//untrusted.local/sso'), false);
  assert.equal(isSafeExternalRedirectUrl(['java', 'script:alert(1)'].join('')), false);
  assert.equal(isSafeExternalRedirectUrl(['data', ':text/html,x'].join('')), false);
});

test('parseExternalAuthQuery and stripQueryParamsFromUrl extract and clean callback params', () => {
  assert.deepEqual(parseExternalAuthQuery('?oauth_code=abc123&state=1'), {
    authError: '',
    oauthCode: 'abc123'
  });
  assert.deepEqual(parseExternalAuthQuery('?error_description=access_denied'), {
    authError: 'access_denied',
    oauthCode: ''
  });

  assert.equal(
    stripQueryParamsFromUrl('https://localhost:8099/login?oauth_code=abc&keep=1#hash', ['oauth_code']),
    'https://localhost:8099/login?keep=1#hash'
  );
  assert.equal(stripQueryParamsFromUrl('https://localhost:8099/login?keep=1', ['oauth_code']), null);
});

test('parseQianniuContext extracts nick, subNick, and sessionKey from search, hash, UA, or bridge', () => {
  assert.deepEqual(
    parseQianniuContext('?nick=alice&sub_nick=alice_sub&sessionkey=s1', '', 'Mozilla/5.0', false),
    { inQianniu: true, userNick: 'alice', subuserNick: 'alice_sub', sessionKey: 's1' }
  );

  assert.deepEqual(
    parseQianniuContext('', '#/home?nick=bob&top_session=s2', 'AliApp(QN/1.0)', false),
    { inQianniu: true, userNick: 'bob', subuserNick: 'bob', sessionKey: 's2' }
  );

  assert.deepEqual(
    parseQianniuContext('', '', 'Mozilla/5.0', true),
    { inQianniu: true, userNick: '', subuserNick: '', sessionKey: '' }
  );

  assert.deepEqual(
    parseQianniuContext('', '', 'Mozilla/5.0', false),
    { inQianniu: false, userNick: '', subuserNick: '', sessionKey: '' }
  );
});
