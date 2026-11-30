const BLOCKED_PROP_KEYS = new Set([
  'innerHTML',
  'innerhtml',
  'outerHTML',
  'outerhtml',
  'textContent',
  'textcontent',
  'srcdoc',
  'srcDoc',
  'formaction',
  'formAction',
  'xlink:href',
  '__proto__',
  'constructor',
  'prototype'
]);

const EVENT_HANDLER_RE = /^on[A-Za-z]/;
const VNODE_HOOK_RE = /^onVnode/i;

export function sanitizeFieldProps(rawProps?: Record<string, unknown>): Record<string, unknown> {
  if (!rawProps || typeof rawProps !== 'object') return {};
  const safe: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(rawProps)) {
    if (BLOCKED_PROP_KEYS.has(key)) continue;
    if (EVENT_HANDLER_RE.test(key) || VNODE_HOOK_RE.test(key)) continue;
    safe[key] = value;
  }

  return safe;
}
