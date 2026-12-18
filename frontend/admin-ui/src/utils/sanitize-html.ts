const BLOCKED_TAGS = new Set([
  'script',
  'style',
  'iframe',
  'object',
  'embed',
  'applet',
  'form',
  'input',
  'button',
  'textarea',
  'select',
  'option',
  'base',
  'meta',
  'link',
  'noscript',
  'template',
  'svg',
  'math'
]);

const URL_ATTRS = new Set(['href', 'src', 'xlink:href', 'action', 'formaction', 'poster']);

const SAFE_URL_PROTOCOLS = new Set(['http:', 'https:', 'mailto:', 'tel:']);

/**
 * Validate whether a URL is safe for navigation / embedding (blocks javascript:, vbscript:, data:text/html, etc.).
 */
export function isSafeUrl(raw: string, options: { allowDataImage?: boolean } = {}): boolean {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return false;

  // Strip ASCII control chars / whitespace used in protocol obfuscation (e.g. "java\nscript:")
  const normalized = trimmed.replace(/[\u0000-\u001F\u007F\s]+/g, '');
  if (!normalized) return false;

  if (normalized.startsWith('#') || (normalized.startsWith('/') && !normalized.startsWith('//'))) {
    return true;
  }

  if (options.allowDataImage && /^data:image\/(?:png|jpeg|jpg|gif|webp);base64,/i.test(normalized)) {
    return true;
  }

  // Relative path without scheme (e.g. "docs/page")
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(normalized) && !normalized.startsWith('//')) {
    return true;
  }

  try {
    const parsed = new URL(normalized);
    return SAFE_URL_PROTOCOLS.has(parsed.protocol.toLowerCase());
  } catch {
    return false;
  }
}

/**
 * Validate whether a URL is safe for an embedded <iframe> (only relative / path or http(s)://).
 */
export function isSafeEmbedUrl(raw: string): boolean {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return false;
  const normalized = trimmed.replace(/[\u0000-\u001F\u007F\s]+/g, '');
  if (normalized.startsWith('/') && !normalized.startsWith('//')) {
    return true;
  }
  try {
    const parsed = new URL(normalized);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function sanitizeViaRegexFallback(html: string): string {
  let out = html;
  // Remove paired dangerous tags and their bodies
  for (const tag of BLOCKED_TAGS) {
    const paired = new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}>`, 'gi');
    const single = new RegExp(`<${tag}\\b[^>]*\\/?>`, 'gi');
    out = out.replace(paired, '').replace(single, '');
  }
  // Remove inline event handlers (on*="..." / on*='...' / on*=unquoted)
  out = out.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  // Neutralize javascript: / vbscript: / data:text/html in href/src/action attributes
  out = out.replace(
    /\b(href|src|action|formaction|poster)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi,
    (match, attr: string, dq?: string, sq?: string, uq?: string) => {
      const val = dq ?? sq ?? uq ?? '';
      const allowDataImage = attr.toLowerCase() === 'src';
      return isSafeUrl(val, { allowDataImage }) ? match : `${attr}=""`;
    }
  );
  return out;
}

/**
 * Sanitize untrusted HTML before binding to `v-html` (wiki prose, revision preview, etc.).
 * Uses native DOMParser in browser environments and falls back to strict regex stripping in non-DOM runtimes.
 */
export function sanitizeHtml(rawHtml: string | null | undefined): string {
  const input = String(rawHtml || '');
  if (!input) return '';

  if (typeof DOMParser === 'undefined') {
    return sanitizeViaRegexFallback(input);
  }

  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(input, 'text/html');
    const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_ELEMENT);
    const toRemove: Element[] = [];

    let node = walker.nextNode() as Element | null;
    while (node) {
      const tag = node.tagName.toLowerCase();
      if (BLOCKED_TAGS.has(tag)) {
        toRemove.push(node);
      } else {
        const attrs = Array.from(node.attributes);
        for (const attr of attrs) {
          const name = attr.name.toLowerCase();
          if (name.startsWith('on') || name === 'srcdoc') {
            node.removeAttribute(attr.name);
            continue;
          }
          if (URL_ATTRS.has(name)) {
            const allowDataImage = name === 'src' && tag === 'img';
            if (!isSafeUrl(attr.value, { allowDataImage })) {
              node.removeAttribute(attr.name);
            }
          }
        }
        if (tag === 'a' && node.getAttribute('target') === '_blank') {
          node.setAttribute('rel', 'noopener noreferrer');
        }
      }
      node = walker.nextNode() as Element | null;
    }

    for (const el of toRemove) {
      el.remove();
    }

    return doc.body.innerHTML;
  } catch {
    return sanitizeViaRegexFallback(input);
  }
}
