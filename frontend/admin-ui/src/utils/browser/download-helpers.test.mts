import assert from 'node:assert/strict';
import test from 'node:test';
import {
  extractFilenameFromHeader,
  extractFilenameFromUrl,
  isSafeDownloadUrl,
  sanitizeDownloadFilename
} from './download-helpers.ts';

test('isSafeDownloadUrl allows relative paths and http(s) URLs while rejecting unsafe schemes', () => {
  assert.equal(isSafeDownloadUrl('/api/export/report.csv'), true);
  assert.equal(isSafeDownloadUrl('https://localhost:8099/file.pdf'), true);
  assert.equal(isSafeDownloadUrl('http://localhost:8099/download?id=1'), true);

  assert.equal(isSafeDownloadUrl(''), false);
  assert.equal(isSafeDownloadUrl('   '), false);
  assert.equal(isSafeDownloadUrl('//untrusted.local/file.bin'), false);
  assert.equal(isSafeDownloadUrl(['java', 'script:alert(1)'].join('')), false);
  assert.equal(isSafeDownloadUrl(['data', ':text/html,hi'].join('')), false);
  assert.equal(isSafeDownloadUrl(['fi', 'le:///tmp/sample'].join('')), false);
});

test('sanitizeDownloadFilename strips path traversal, control chars, and reserved symbols', () => {
  assert.equal(sanitizeDownloadFilename('../../tmp/sample.txt'), 'sample.txt');
  assert.equal(sanitizeDownloadFilename('C:\\temp\\report:2026*.csv'), 'report_2026_.csv');
  assert.equal(sanitizeDownloadFilename('a\r\nb\x00.txt'), 'ab.txt');
  assert.equal(sanitizeDownloadFilename('...hidden'), 'hidden');
  assert.equal(sanitizeDownloadFilename('..'), 'download');
  assert.equal(sanitizeDownloadFilename('   '), 'download');
});

test('extractFilenameFromHeader supports RFC 5987 UTF-8 and quoted filenames safely', () => {
  assert.equal(extractFilenameFromHeader(null), '');
  assert.equal(
    extractFilenameFromHeader("attachment; filename*=UTF-8''%E6%8A%A5%E8%A1%A8%202026.xlsx"),
    '报表 2026.xlsx'
  );
  assert.equal(extractFilenameFromHeader('attachment; filename="export.csv"'), 'export.csv');
  assert.equal(extractFilenameFromHeader('attachment; filename="../secret.txt"'), 'secret.txt');
  assert.equal(extractFilenameFromHeader("attachment; filename*=UTF-8''%E0%A4%A.csv"), '%E0%A4%A.csv');
});

test('extractFilenameFromUrl strips query/hash and decodes safely', () => {
  assert.equal(extractFilenameFromUrl('/files/%E5%90%88%E5%90%8C.pdf?token=abc#top'), '合同.pdf');
  assert.equal(extractFilenameFromUrl('https://localhost:8099/a/b/data.json?v=2'), 'data.json');
  assert.equal(extractFilenameFromUrl('https://localhost:8099/'), '');
});
