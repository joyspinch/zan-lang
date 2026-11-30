const HEIGHT_CLASS_RE = /^(?:!)?(?:h|size)-/;
const TEXT_SIZE_CLASS_RE = /^(?:!)?text-(?:icon|xs|sm|base|lg|xl|\d+xl|\d+px|\[[^\]]+\])$/;

/**
 * Lightweight conflict-aware class merger for ButtonIcon defaults (`h-[36px] text-icon`),
 * avoiding pulling the full 92KB tailwind-merge table into the initial bundle.
 */
export function mergeButtonIconClass(defaultClass: string, extraClass?: string): string {
  const extraTokens = String(extraClass || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (extraTokens.length === 0) return defaultClass;

  const hasHeightOverride = extraTokens.some(token => HEIGHT_CLASS_RE.test(token));
  const hasTextSizeOverride = extraTokens.some(token => TEXT_SIZE_CLASS_RE.test(token));

  const keptDefaults = defaultClass
    .trim()
    .split(/\s+/)
    .filter(token => {
      if (!token) return false;
      if (hasHeightOverride && HEIGHT_CLASS_RE.test(token)) return false;
      if (hasTextSizeOverride && TEXT_SIZE_CLASS_RE.test(token)) return false;
      return true;
    });

  return [...keptDefaults, ...extraTokens].join(' ');
}
