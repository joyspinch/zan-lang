import assert from 'node:assert/strict';
import test from 'node:test';
import {
  extractMediaRows,
  filterMediaItems,
  formatSize,
  isAudioItem,
  isImageItem,
  isVideoItem,
  type MediaItem
} from './media-helpers.ts';

function makeItem(partial: Partial<MediaItem> & { id: number; name: string; ext: string }): MediaItem {
  return {
    path: `/uploads/${partial.name}`,
    url: `/static/${partial.name}`,
    size: 1024,
    ...partial
  };
}

test('isImageItem/isVideoItem/isAudioItem classify extensions and respect explicit isImage flag', () => {
  assert.equal(isImageItem({ ext: 'PNG' }), true);
  assert.equal(isImageItem({ ext: 'pdf', isImage: true }), true);
  assert.equal(isImageItem({ ext: 'png', isImage: false }), false);
  assert.equal(isVideoItem({ ext: 'MP4' }), true);
  assert.equal(isVideoItem({ ext: 'png' }), false);
  assert.equal(isAudioItem({ ext: 'FLAC' }), true);
  assert.equal(isAudioItem({ ext: 'mp4' }), false);
});

test('formatSize formats bytes, kilobytes, megabytes, and invalid values safely', () => {
  assert.equal(formatSize(0), '0 B');
  assert.equal(formatSize(512), '512 B');
  assert.equal(formatSize(Number.NaN), '0 B');
  assert.equal(formatSize(1536), '1.5 KB');
  assert.equal(formatSize(2 * 1024 * 1024), '2.00 MB');
});

test('filterMediaItems filters by kind and case-insensitive name/ext keyword', () => {
  const items: MediaItem[] = [
    makeItem({ id: 1, name: 'banner.png', ext: 'png' }),
    makeItem({ id: 2, name: 'spec.pdf', ext: 'pdf' }),
    makeItem({ id: 3, name: 'demo.mp4', ext: 'mp4' })
  ];

  assert.deepEqual(filterMediaItems(items, 'all', '').map(i => i.id), [1, 2, 3]);
  assert.deepEqual(filterMediaItems(items, 'image', '').map(i => i.id), [1]);
  assert.deepEqual(filterMediaItems(items, 'doc', '').map(i => i.id), [2]);
  assert.deepEqual(filterMediaItems(items, 'other', '').map(i => i.id), [3]);
  assert.deepEqual(filterMediaItems(items, 'all', 'PDF').map(i => i.id), [2]);
  assert.deepEqual(filterMediaItems(items, 'all', '  banner ').map(i => i.id), [1]);
});

test('extractMediaRows supports bare array, Data, data, and non-list fallbacks', () => {
  const row = makeItem({ id: 1, name: 'a.png', ext: 'png' });
  assert.equal(extractMediaRows([row]).length, 1);
  assert.equal(extractMediaRows({ Data: [row] }).length, 1);
  assert.equal(extractMediaRows({ data: [row] }).length, 1);
  assert.deepEqual(extractMediaRows({}), []);
  assert.deepEqual(extractMediaRows(null), []);
});
