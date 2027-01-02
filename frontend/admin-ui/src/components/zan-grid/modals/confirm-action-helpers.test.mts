import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildConfirmActionPayload,
  interpolateTemplate,
  isMathGuardAnswerValid,
  isSessionSwitchPayload,
  parseArgsTemplate,
  resolveConfirmActionTarget
} from './confirm-action-helpers.ts';

test('interpolateTemplate and parseArgsTemplate substitute row fields into query params', () => {
  assert.equal(interpolateTemplate('id={id}&name={ name }&missing={none}', { id: 42, name: 'Alpha' }), 'id=42&name=Alpha&missing=');
  assert.deepEqual(
    parseArgsTemplate('tenantId={tenantId}&mode=force', { tenantId: 't-9' }),
    { tenantId: 't-9', mode: 'force' }
  );
  assert.deepEqual(parseArgsTemplate('   ', { id: 1 }), {});
});

test('buildConfirmActionPayload merges context, params, preset payload, template args, and row ids', () => {
  const single = buildConfirmActionPayload({
    chooseRow: [{ customKey: 'k1', code: 'A1' }],
    innerKey: 'customKey',
    contextParams: { tenantId: 't1' },
    params: { filter: 'active' },
    data: { payload: { dryRun: false }, argsTemplate: 'code={code}' }
  });
  assert.equal(single.tenantId, 't1');
  assert.equal(single.filter, 'active');
  assert.equal(single.dryRun, false);
  assert.equal(single.code, 'A1');
  assert.equal(single.ids, 'k1');
  assert.equal(single.id, 'k1');
  assert.equal(single.data.length, 1);

  const multi = buildConfirmActionPayload({
    chooseRow: [{ id: 1 }, { ID: 2 }],
    innerKey: 'id'
  });
  assert.equal(multi.ids, '1,2');
  assert.equal(multi.id, undefined);
});

test('resolveConfirmActionTarget follows explicit URL priority and delete->batch fallback', () => {
  assert.equal(resolveConfirmActionTarget({ actionUrl: ' /custom/run ' }, 'delete'), '/custom/run');
  assert.equal(resolveConfirmActionTarget({ DeleteUrl: 'remove' }, 'delete'), 'remove');
  assert.equal(resolveConfirmActionTarget({}, 'delete'), 'batch');
  assert.equal(resolveConfirmActionTarget({}, 'approve'), 'approve');
});

test('isSessionSwitchPayload detects token or activeTenantId switches', () => {
  assert.equal(isSessionSwitchPayload({ token: 'jwt-123' }), true);
  assert.equal(isSessionSwitchPayload({ activeTenantId: 0 }), true);
  assert.equal(isSessionSwitchPayload({ token: '   ' }), false);
  assert.equal(isSessionSwitchPayload(null), false);
});

test('isMathGuardAnswerValid enforces integer-only match when guard is active', () => {
  assert.equal(isMathGuardAnswerValid('', 5, false), true);
  assert.equal(isMathGuardAnswerValid(' 12 ', 12, true), true);
  assert.equal(isMathGuardAnswerValid('12.0', 12, true), false);
  assert.equal(isMathGuardAnswerValid('11', 12, true), false);
});
