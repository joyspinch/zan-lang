import {
  extractFilenameFromHeader,
  extractFilenameFromUrl,
  isSafeDownloadUrl,
  sanitizeDownloadFilename
} from './download-helpers';

/**
 * 在当前窗口静默下载文件，绝不弹出新的浏览器标签页或空白窗口。
 */
export async function downloadUrlInPlace(
  url: string,
  fallbackFilename?: string,
  timeoutMs = 60000
): Promise<boolean> {
  const target = String(url || '').trim();
  if (!isSafeDownloadUrl(target)) {
    if (target) {
      window.$message?.error('不支持的下载链接协议');
    }
    return false;
  }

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
    const fallbackName = fallbackFilename ? sanitizeDownloadFilename(fallbackFilename, '') : '';
    const filename = headerName || fallbackName || extractFilenameFromUrl(target) || 'download';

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
  } catch (err: unknown) {
    if (err instanceof Error && err.name === 'AbortError') {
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
