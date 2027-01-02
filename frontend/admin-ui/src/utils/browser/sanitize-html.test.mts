import test from 'node:test';
import assert from 'node:assert/strict';
import { isSafeEmbedUrl, isSafeUrl, sanitizeHtml } from './sanitize-html';
import { unwrapListPayload } from '../payload';

test('sanitizeHtml strips scripts, iframes, inline event handlers, and javascript: URIs', () => {
  const dirty = [
    '<h1>Title</h1>',
    '<script>alert("xss")</script>',
    '<iframe src="https://evil.test"></iframe>',
    '<img src="https://example.com/a.png" onerror="alert(1)" />',
    '<a href="javascript:alert(2)" onclick="steal()">Click</a>',
    '<a href="https://example.com/doc" target="_blank">External</a>',
    '<p data-x="1">Safe <strong>body</strong></p>'
  ].join('');

  const clean = sanitizeHtml(dirty);

  assert.ok(clean.includes('<h1>Title</h1>'));
  assert.ok(clean.includes('<strong>body</strong>'));
  assert.ok(!clean.includes('<script'));
  assert.ok(!clean.includes('alert("xss")'));
  assert.ok(!clean.includes('<iframe'));
  assert.ok(!clean.toLowerCase().includes('onerror'));
  assert.ok(!clean.toLowerCase().includes('onclick'));
  assert.ok(!clean.toLowerCase().includes('javascript:'));
  assert.ok(clean.includes('https://example.com/doc'));
  assert.ok(clean.includes('rel="noopener noreferrer"'));
});

test('sanitizeHtml enforces strict allowlist against CSS injection, DOM clobbering, srcset, and svg/math', () => {
  const dirty = [
    '<div style="position:fixed;inset:0;background:url(javascript:alert(1))" id="location" name="cookie">Overlay</div>',
    '<img src="/assets/ok.png" srcset="javascript:alert(1) 1x" alt="pic" />',
    '<svg onload="alert(1)"><circle cx="10" cy="10" r="5" /></svg>',
    '<math><mi xlink:href="javascript:alert(1)">x</mi></math>',
    '<form action="/submit"><input name="pwd" /></form>',
    '<a href="/docs/guide" target="_parent" id="clobber">Link</a>'
  ].join('');

  const clean = sanitizeHtml(dirty);

  assert.ok(clean.includes('<div>Overlay</div>'));
  assert.ok(clean.includes('src="/assets/ok.png"'));
  assert.ok(clean.includes('alt="pic"'));
  assert.ok(!clean.includes('style='));
  assert.ok(!clean.includes('position:fixed'));
  assert.ok(!clean.includes('id="location"'));
  assert.ok(!clean.includes('name="cookie"'));
  assert.ok(!clean.includes('srcset'));
  assert.ok(!clean.includes('<svg'));
  assert.ok(!clean.includes('<math'));
  assert.ok(!clean.includes('<form'));
  assert.ok(!clean.includes('<input'));
  assert.ok(!clean.includes('target="_parent"'));
  assert.ok(!clean.includes('id="clobber"'));
});

test('isSafeUrl and isSafeEmbedUrl reject dangerous protocols and allow safe paths', () => {
  assert.equal(isSafeUrl('/admin/users'), true);
  assert.equal(isSafeUrl('https://example.com/a'), true);
  assert.equal(isSafeUrl('mailto:test@example.com'), true);
  assert.equal(isSafeUrl('javascript:alert(1)'), false);
  assert.equal(isSafeUrl('  \tJAVASCRIPT:alert(1)'), false);
  assert.equal(isSafeUrl('vbscript:msgbox(1)'), false);
  assert.equal(isSafeUrl('data:text/html,<script>alert(1)</script>'), false);

  assert.equal(isSafeEmbedUrl('/admin/report/preview'), true);
  assert.equal(isSafeEmbedUrl('https://reports.example.com/view'), true);
  assert.equal(isSafeEmbedUrl('http://127.0.0.1:8099/preview'), true);
  assert.equal(isSafeEmbedUrl('//evil.example.com/phish'), false);
  assert.equal(isSafeEmbedUrl('javascript:alert(1)'), false);
  assert.equal(isSafeEmbedUrl('data:text/html,<svg onload=alert(1)>'), false);
  assert.equal(isSafeEmbedUrl(''), false);
});

test('unwrapListPayload handles bare arrays and common wrapper keys', () => {
  assert.deepEqual(unwrapListPayload([1, 2]), [1, 2]);
  assert.deepEqual(unwrapListPayload({ data: ['a'] }), ['a']);
  assert.deepEqual(unwrapListPayload({ items: [{ id: 1 }] }), [{ id: 1 }]);
  assert.deepEqual(unwrapListPayload({ rows: [10, 20] }), [10, 20]);
  assert.deepEqual(unwrapListPayload({ list: ['x'] }), ['x']);
  assert.deepEqual(unwrapListPayload(null), []);
  assert.deepEqual(unwrapListPayload({}), []);
});
