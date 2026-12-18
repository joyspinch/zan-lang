function extractFilenameFromHeader(disposition: string | null): string {
  if (!disposition) return '';
  const utf8Match = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(disposition);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1].trim());
    } catch {
      return utf8Match[1].trim();
    }
  }
  const plainMatch = /filename\s*=\s*"?([^";]+)"?/i.exec(disposition);
  return plainMatch?.[1]?.trim() || '';
}

function extractFilenameFromUrl(url: string): string {
  const clean = url.split('#')[0].split('?')[0];
  const seg = clean.split('/').filter(Boolean).pop() || '';
  try {
    return decodeURIComponent(seg);
  } catch {
    return seg;
  }
}

/**
 * 在当前窗口静默下载文件，绝不弹出新的浏览器标签页或空白窗口。
 */
export async function downloadUrlInPlace(
  url: string,
  fallbackFilename?: string,
  timeoutMs = 60000
): Promise<boolean> {
  const target = String(url || '').trim();
  if (!target) return false;

  const controller = new AbortController();
  const timer = timeoutMs > 0 ? setTimeout(() => controller.abort(), timeoutMs) : null;

  try {
    const resp = await fetch(target, { credentials: 'same-origin', signal: controller.signal });
    if (!resp.ok) {
      window.$message?.error(`下载失败（HTTP ${resp.status}）`);
      return false;
    }
    const blob = await resp.blob();
    const headerName = extractFilenameFromHeader(resp.headers.get('content-disposition'));
    const filename = headerName || fallbackFilename || extractFilenameFromUrl(target) || 'download';

    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = filename;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
    return true;
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      window.$message?.error('下载请求超时，请重试');
      return false;
    }
    console.error('[downloadUrlInPlace] failed:', err);
    window.$message?.error('下载请求失败，请重试');
    return false;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
