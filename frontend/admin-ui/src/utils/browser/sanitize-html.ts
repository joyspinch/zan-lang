const ALLOWED_TAGS = new Set([
  'a',
  'abbr',
  'b',
  'blockquote',
  'br',
  'caption',
  'code',
  'col',
  'colgroup',
  'dd',
  'del',
  'details',
  'div',
  'dl',
  'dt',
  'em',
  'figcaption',
  'figure',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'hr',
  'i',
  'img',
  'ins',
  'kbd',
  'li',
  'mark',
  'ol',
  'p',
  'pre',
  'q',
  's',
  'samp',
  'small',
  'span',
  'strong',
  'sub',
  'summary',
  'sup',
  'table',
  'tbody',
  'td',
  'tfoot',
  'th',
  'thead',
  'time',
  'tr',
  'u',
  'ul'
]);

/** Tags whose inner content must be completely dropped (never unwrapped into text). */
const DROP_WITH_CONTENT_TAGS = new Set([
  'script',
  'style',
  'iframe',
  'object',
  'embed',
  'applet',
  'noscript',
  'template',
  'svg',
  'math',
  'title',
  'textarea'
]);

const GLOBAL_ALLOWED_ATTRS = new Set(['class', 'title', 'dir', 'lang', 'role']);

const TAG_ALLOWED_ATTRS: Record<string, Set<string>> = {
  a: new Set(['href', 'target', 'rel']),
  img: new Set(['src', 'alt', 'width', 'height', 'loading']),
  td: new Set(['colspan', 'rowspan', 'align']),
  th: new Set(['colspan', 'rowspan', 'align', 'scope']),
  col: new Set(['span']),
  colgroup: new Set(['span']),
  ol: new Set(['start', 'reversed']),
  li: new Set(['value']),
  details: new Set(['open']),
  time: new Set(['datetime'])
};

const URL_ATTRS = new Set(['href', 'src']);

const SAFE_URL_PROTOCOLS = new Set(['http:', 'https:', 'mailto:', 'tel:']);

const ALLOWED_TARGETS = new Set(['_blank', '_self']);

function isAllowedAttr(tag: string, attrName: string): boolean {
  const lower = attrName.toLowerCase();
  if (lower.startsWith('on') || lower === 'style' || lower === 'srcdoc' || lower === 'srcset' || lower === 'id' || lower === 'name') {
    return false;
  }
  if (GLOBAL_ALLOWED_ATTRS.has(lower)) return true;
  if (/^data-[a-z0-9-]+$/.test(lower)) return true;
  if (/^aria-[a-z0-9-]+$/.test(lower)) return true;
  return Boolean(TAG_ALLOWED_ATTRS[tag]?.has(lower));
}

function escapeAttrValue(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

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

function sanitizeAttrsFallback(tag: string, rawAttrs: string): string {
  if (!rawAttrs.trim()) return '';
  const kept: string[] = [];
  let hasBlankTarget = false;
  const attrRe = /([a-zA-Z_:][a-zA-Z0-9_.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let match = attrRe.exec(rawAttrs);
  while (match) {
    const rawName = match[1];
    const lower = rawName.toLowerCase();
    const rawVal = match[2] ?? match[3] ?? match[4] ?? '';
    if (isAllowedAttr(tag, lower)) {
      if (URL_ATTRS.has(lower)) {
        const allowDataImage = lower === 'src' && tag === 'img';
        if (isSafeUrl(rawVal, { allowDataImage })) {
          kept.push(`${lower}="${escapeAttrValue(rawVal)}"`);
        }
      } else if (tag === 'a' && lower === 'target') {
        const normalizedTarget = rawVal.trim().toLowerCase();
        if (ALLOWED_TARGETS.has(normalizedTarget)) {
          kept.push(`target="${normalizedTarget}"`);
          if (normalizedTarget === '_blank') hasBlankTarget = true;
        }
      } else if (tag === 'a' && lower === 'rel') {
        // Defer rel emission when target=_blank is set so we enforce noopener noreferrer
        if (!hasBlankTarget) {
          kept.push(`rel="${escapeAttrValue(rawVal)}"`);
        }
      } else if (match[2] !== undefined || match[3] !== undefined || match[4] !== undefined) {
        kept.push(`${lower}="${escapeAttrValue(rawVal)}"`);
      } else {
        kept.push(lower);
      }
    }
    match = attrRe.exec(rawAttrs);
  }
  if (tag === 'a' && hasBlankTarget) {
    const filtered = kept.filter(item => !item.startsWith('rel='));
    filtered.push('rel="noopener noreferrer"');
    return filtered.length ? ` ${filtered.join(' ')}` : '';
  }
  return kept.length ? ` ${kept.join(' ')}` : '';
}

function sanitizeViaAllowlistFallback(html: string): string {
  let out = html.replace(/<!--[\s\S]*?-->/g, '');
  // Drop dangerous container tags together with their inner contents
  for (const tag of DROP_WITH_CONTENT_TAGS) {
    const paired = new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}\\s*>`, 'gi');
    const single = new RegExp(`<${tag}\\b[^>]*\\/?>`, 'gi');
    out = out.replace(paired, '').replace(single, '');
  }
  // Filter every remaining tag against ALLOWED_TAGS and ALLOWED_ATTRS
  out = out.replace(/<(\/?)([a-zA-Z][a-zA-Z0-9:-]*)([^>]*?)(\/?)>/g, (_m, closing: string, rawTag: string, rawAttrs: string, selfClose: string) => {
    const tag = rawTag.toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) {
      return '';
    }
    if (closing) {
      return `</${tag}>`;
    }
    const cleanAttrs = sanitizeAttrsFallback(tag, rawAttrs || '');
    return `<${tag}${cleanAttrs}${selfClose ? ' /' : ''}>`;
  });
  return out;
}

/**
 * Sanitize untrusted HTML before binding to `v-html` (wiki prose, revision preview, etc.).
 * Enforces strict tag and attribute allowlists (blocking style/CSS injection, srcset,
 * DOM clobbering id/name, scripts, svg/math, and unsafe URL schemes).
 */
export function sanitizeHtml(rawHtml: string | null | undefined): string {
  const input = String(rawHtml || '');
  if (!input) return '';

  if (typeof DOMParser === 'undefined') {
    return sanitizeViaAllowlistFallback(input);
  }

  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(input, 'text/html');
    const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_ELEMENT);
    const elements: Element[] = [];

    let node = walker.nextNode() as Element | null;
    while (node) {
      elements.push(node);
      node = walker.nextNode() as Element | null;
    }

    // Traverse bottom-up so unwrapping disallowed non-dangerous tags preserves safe children
    for (let i = elements.length - 1; i >= 0; i -= 1) {
      const el = elements[i];
      const tag = el.tagName.toLowerCase();

      if (DROP_WITH_CONTENT_TAGS.has(tag)) {
        el.remove();
        continue;
      }

      if (!ALLOWED_TAGS.has(tag)) {
        // Unwrap unknown/disallowed formatting wrapper without keeping dangerous attributes
        const parent = el.parentNode;
        if (parent) {
          while (el.firstChild) {
            parent.insertBefore(el.firstChild, el);
          }
          el.remove();
        } else {
          el.remove();
        }
        continue;
      }

      const attrs = Array.from(el.attributes);
      for (const attr of attrs) {
        const lower = attr.name.toLowerCase();
        if (!isAllowedAttr(tag, lower)) {
          el.removeAttribute(attr.name);
          continue;
        }
        if (URL_ATTRS.has(lower)) {
          const allowDataImage = lower === 'src' && tag === 'img';
          if (!isSafeUrl(attr.value, { allowDataImage })) {
            el.removeAttribute(attr.name);
          }
        } else if (tag === 'a' && lower === 'target') {
          const normalizedTarget = attr.value.trim().toLowerCase();
          if (!ALLOWED_TARGETS.has(normalizedTarget)) {
            el.removeAttribute(attr.name);
          } else {
            el.setAttribute('target', normalizedTarget);
          }
        }
      }

      if (tag === 'a' && el.getAttribute('target') === '_blank') {
        el.setAttribute('rel', 'noopener noreferrer');
      }
    }

    return doc.body.innerHTML;
  } catch {
    return sanitizeViaAllowlistFallback(input);
  }
}
