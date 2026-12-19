const SAFE_DOWNLOAD_URL_RE = /^(?:\/(?!\/)|https?:\/\/)/i;

/**
 * Only allow relative same-origin paths (excluding protocol-relative `//`) and http(s) URLs.
 */
export function isSafeDownloadUrl(url: string): boolean {
  const target = String(url || '').trim();
  if (!target) return false;
  return SAFE_DOWNLOAD_URL_RE.test(target);
}

/**
 * Strip directory segments, control characters, and reserved filename symbols.
 */
export function sanitizeDownloadFilename(raw: string, fallback = 'download'): string {
  const cleaned = String(raw || '')
    .replace(/[\x00-\x1f\x7f]/g, '')
    .split(/[\\/]/)
    .pop() || '';
  const safe = cleaned
    .replace(/[<>:"|?*]/g, '_')
    .replace(/^\.+/, '')
    .trim();
  return safe && safe !== '.' && safe !== '..' ? safe : fallback;
}

export function extractFilenameFromHeader(disposition: string | null): string {
  if (!disposition) return '';
  const utf8Match = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(disposition);
  if (utf8Match?.[1]) {
    const raw = utf8Match[1].trim();
    try {
      return sanitizeDownloadFilename(decodeURIComponent(raw), '');
    } catch {
      return sanitizeDownloadFilename(raw, '');
    }
  }
  const plainMatch = /filename\s*=\s*"?([^";]+)"?/i.exec(disposition);
  return plainMatch?.[1] ? sanitizeDownloadFilename(plainMatch[1].trim(), '') : '';
}

export function extractFilenameFromUrl(url: string): string {
  const raw = String(url || '').trim();
  if (!raw) return '';
  let pathname = raw.split('#')[0].split('?')[0];
  try {
    pathname = new URL(raw, 'http://localhost').pathname;
  } catch {
    pathname = pathname.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]*/i, '');
  }
  const seg = pathname.split('/').filter(Boolean).pop() || '';
  if (!seg) return '';
  try {
    return sanitizeDownloadFilename(decodeURIComponent(seg), '');
  } catch {
    return sanitizeDownloadFilename(seg, '');
  }
}
