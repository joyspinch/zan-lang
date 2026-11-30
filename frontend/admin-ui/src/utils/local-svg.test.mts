import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSvgToSymbolMeta } from './local-svg-parser';

test('parseSvgToSymbolMeta extracts viewBox and strips dangerous SVG content', () => {
  const raw = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 80"><script>alert(1)</script><path d="M0 0" onclick="evil()" /><foreignObject><div>x</div></foreignObject></svg>`;
  const parsed = parseSvgToSymbolMeta(raw);

  assert.ok(parsed);
  assert.equal(parsed.viewBox, '0 0 120 80');
  assert.ok(parsed.innerContent.includes('<path d="M0 0"'));
  assert.ok(!parsed.innerContent.includes('<script'));
  assert.ok(!parsed.innerContent.includes('onclick'));
  assert.ok(!parsed.innerContent.includes('foreignObject'));
});

test('parseSvgToSymbolMeta falls back to width/height or 0 0 24 24 when viewBox is omitted', () => {
  const withDims = parseSvgToSymbolMeta('<svg width="32" height="16"><rect width="32" height="16"/></svg>');
  assert.equal(withDims?.viewBox, '0 0 32 16');

  const noDims = parseSvgToSymbolMeta('<svg><circle cx="12" cy="12" r="10"/></svg>');
  assert.equal(noDims?.viewBox, '0 0 24 24');

  assert.equal(parseSvgToSymbolMeta(''), null);
  assert.equal(parseSvgToSymbolMeta('<div>not svg</div>'), null);
});
