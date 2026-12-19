export interface MediaItem {
  id: number;
  name: string;
  path: string;
  url: string;
  ext: string;
  size: number;
  sizeText?: string;
  isImage?: boolean;
  uploadedBy?: string;
  createdAt?: string;
}

export type MediaFilterKind = 'all' | 'image' | 'doc' | 'other';
export type MediaViewMode = 'grid' | 'list';

const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'ico', 'bmp']);
const DOC_EXTS = new Set(['pdf', 'txt', 'md', 'csv', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'json']);
const VIDEO_EXTS = new Set(['mp4', 'webm', 'ogg', 'mov']);
const AUDIO_EXTS = new Set(['mp3', 'wav', 'ogg', 'm4a', 'flac']);

export function isImageItem(item: Pick<MediaItem, 'ext' | 'isImage'>): boolean {
  if (typeof item.isImage === 'boolean') return item.isImage;
  return IMAGE_EXTS.has(String(item.ext || '').toLowerCase());
}

export function isDocItem(item: Pick<MediaItem, 'ext'>): boolean {
  return DOC_EXTS.has(String(item.ext || '').toLowerCase());
}

export function isVideoItem(item: Pick<MediaItem, 'ext'>): boolean {
  return VIDEO_EXTS.has(String(item.ext || '').toLowerCase());
}

export function isAudioItem(item: Pick<MediaItem, 'ext'>): boolean {
  return AUDIO_EXTS.has(String(item.ext || '').toLowerCase());
}

export function formatSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function filterMediaItems(
  items: readonly MediaItem[],
  filterKind: MediaFilterKind,
  keyword: string
): MediaItem[] {
  const kw = keyword.trim().toLowerCase();
  return items.filter(it => {
    if (filterKind === 'image' && !isImageItem(it)) return false;
    if (filterKind === 'doc' && !isDocItem(it)) return false;
    if (filterKind === 'other' && (isImageItem(it) || isDocItem(it))) return false;
    if (kw && !String(it.name || '').toLowerCase().includes(kw) && !String(it.ext || '').toLowerCase().includes(kw)) {
      return false;
    }
    return true;
  });
}

export function extractMediaRows(data: unknown): MediaItem[] {
  if (Array.isArray(data)) return data as MediaItem[];
  if (data && typeof data === 'object') {
    const rec = data as Record<string, unknown>;
    if (Array.isArray(rec.Data)) return rec.Data as MediaItem[];
    if (Array.isArray(rec.data)) return rec.data as MediaItem[];
  }
  return [];
}
