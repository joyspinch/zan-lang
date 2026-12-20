import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildExternalLoginToken,
  extractRefreshToken,
  shouldClearWorkspaceTabs,
  shouldRedirectAfterAuth
} from './auth-helpers.ts';

test('extractRefreshToken trims PascalCase and camelCase variants', () => {
  assert.equal(extractRefreshToken({ RefreshToken: '  rt-pascal  ' }), 'rt-pascal');
  assert.equal(extractRefreshToken({ refreshToken: '  rt-camel ' }), 'rt-camel');
  assert.equal(extractRefreshToken({ RefreshToken: '   ' }), '');
  assert.equal(extractRefreshToken(null), '');
});

test('buildExternalLoginToken normalizes numeric and string fields with explicit accessToken', () => {
  assert.deepEqual(
    buildExternalLoginToken(
      {
        UserID: '15',
        RoleID: '2',
        NickName: 'Alice',
        UserName: 'alice',
        CreateAt: '2026-12-19',
        Expires: '3600'
      },
      'ext-token-1'
    ),
    {
      UserID: 15,
      RoleID: 2,
      NickName: 'Alice',
      UserName: 'alice',
      CreateAt: '2026-12-19',
      AccessToken: 'ext-token-1',
      Expires: 3600
    }
  );
  assert.deepEqual(buildExternalLoginToken({}, 'tok'), {
    UserID: 0,
    RoleID: 0,
    NickName: '',
    UserName: '',
    CreateAt: '',
    AccessToken: 'tok',
    Expires: 0
  });
});

test('shouldClearWorkspaceTabs and shouldRedirectAfterAuth enforce user switch rules', () => {
  assert.equal(shouldClearWorkspaceTabs('10', 0), false);
  assert.equal(shouldClearWorkspaceTabs(null, 10), true);
  assert.equal(shouldClearWorkspaceTabs('10', 11), true);
  assert.equal(shouldClearWorkspaceTabs('10', 10), false);

  assert.equal(shouldRedirectAfterAuth(true, true), false);
  assert.equal(shouldRedirectAfterAuth(true, false), true);
  assert.equal(shouldRedirectAfterAuth(false, false), false);
});
