import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createPageTypeResolver,
  listRegisteredPageTypes,
  normalizePageType,
  resolvePageTypeDescriptor
} from './page-type-registry.ts';

test('normalizePageType defaults to table and normalizes case/whitespace', () => {
  assert.equal(normalizePageType(null), 'table');
  assert.equal(normalizePageType(undefined), 'table');
  assert.equal(normalizePageType({}), 'table');
  assert.equal(normalizePageType({ PageType: '  Workflow ' }), 'workflow');
  assert.equal(normalizePageType({ pageType: 'BI' }), 'bi');
  assert.equal(normalizePageType({ PageType: 'CRUD', pageType: 'form' }), 'crud');
});

test('resolvePageTypeDescriptor maps all canonical types and aliases cleanly', () => {
  assert.equal(resolvePageTypeDescriptor('crud')?.canonical, 'table');
  assert.equal(resolvePageTypeDescriptor('table')?.kind, 'table');
  assert.equal(resolvePageTypeDescriptor('vlist')?.canonical, 'table');
  assert.equal(resolvePageTypeDescriptor('workflow')?.canonical, 'workflow');
  assert.equal(resolvePageTypeDescriptor('canvas')?.canonical, 'workflow');
  assert.equal(resolvePageTypeDescriptor('bi')?.canonical, 'bi');
  assert.equal(resolvePageTypeDescriptor('form')?.canonical, 'form');
  assert.equal(resolvePageTypeDescriptor('media')?.canonical, 'media');
  assert.equal(resolvePageTypeDescriptor('dashboard')?.canonical, 'dashboard');
  assert.equal(resolvePageTypeDescriptor('wiki')?.canonical, 'wiki');
  assert.equal(resolvePageTypeDescriptor('coder')?.canonical, 'coder');
  assert.equal(resolvePageTypeDescriptor('apidocs')?.canonical, 'apidocs');
  assert.equal(resolvePageTypeDescriptor('unknown-type'), null);
});

test('createPageTypeResolver caches async component per canonical type across aliases', () => {
  let factoryCalls = 0;
  const resolvePageTypeComponent = createPageTypeResolver(loader => {
    factoryCalls += 1;
    return { id: factoryCalls, loader };
  });

  const crudEntry = resolvePageTypeComponent('crud');
  const tableEntry = resolvePageTypeComponent('table');
  const vlistEntry = resolvePageTypeComponent('vlist');
  assert.ok(crudEntry);
  assert.ok(tableEntry);
  assert.ok(vlistEntry);
  assert.equal(crudEntry.component, tableEntry.component);
  assert.equal(tableEntry.component, vlistEntry.component);
  assert.equal(factoryCalls, 1);

  const workflowEntry = resolvePageTypeComponent('workflow');
  const canvasEntry = resolvePageTypeComponent('canvas');
  assert.ok(workflowEntry);
  assert.ok(canvasEntry);
  assert.equal(workflowEntry.component, canvasEntry.component);
  assert.equal(factoryCalls, 2);
  assert.equal(resolvePageTypeComponent('nonexistent'), null);
});

test('listRegisteredPageTypes covers all 12 supported page type aliases', () => {
  const types = new Set(listRegisteredPageTypes());
  for (const expected of [
    'table',
    'crud',
    'vlist',
    'bi',
    'form',
    'media',
    'dashboard',
    'wiki',
    'coder',
    'apidocs',
    'workflow',
    'canvas'
  ]) {
    assert.ok(types.has(expected), `missing page type: ${expected}`);
  }
});
