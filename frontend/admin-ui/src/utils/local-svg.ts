import { type ParsedSvgSymbol, parseSvgToSymbolMeta } from './local-svg-parser';

export { type ParsedSvgSymbol, parseSvgToSymbolMeta };

const svgModules = import.meta.glob('/src/assets/svg-icon/*.svg', {
  query: '?raw',
  import: 'default'
}) as Record<string, () => Promise<string>>;

const loadedSymbols = new Set<string>();
const pendingLoads = new Map<string, Promise<boolean>>();

const SPRITE_ID = '__SVG_ICON_LOCAL__';

function getOrCreateSpriteContainer(): SVGSVGElement | null {
  if (typeof document === 'undefined') return null;
  const existing = document.getElementById(SPRITE_ID);
  if (existing instanceof SVGSVGElement) return existing;

  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.id = SPRITE_ID;
  svg.setAttribute('aria-hidden', 'true');
  svg.style.position = 'absolute';
  svg.style.width = '0';
  svg.style.height = '0';
  svg.style.overflow = 'hidden';
  document.body.appendChild(svg);
  return svg;
}

function injectSymbolIntoSprite(symbolId: string, meta: ParsedSvgSymbol): boolean {
  const sprite = getOrCreateSpriteContainer();
  if (!sprite) return false;
  if (document.getElementById(symbolId)) return true;

  const wrapped = `<svg xmlns="http://www.w3.org/2000/svg"><symbol id="${symbolId}" viewBox="${meta.viewBox}">${meta.innerContent}</symbol></svg>`;
  const doc = new DOMParser().parseFromString(wrapped, 'image/svg+xml');
  const parsedSymbol = doc.querySelector('symbol');
  if (!parsedSymbol) return false;

  sprite.appendChild(document.importNode(parsedSymbol, true));
  return true;
}

export function resolveLocalSvgSymbolId(iconName: string): string {
  const prefix = import.meta.env.VITE_ICON_LOCAL_PREFIX || 'icon-local';
  const normalized = String(iconName || 'no-icon').trim() || 'no-icon';
  return `${prefix}-${normalized}`;
}

/**
 * Lazily loads a local SVG from src/assets/svg-icon/<name>.svg on first use
 * and registers it as a <symbol> in the shared hidden SVG sprite.
 */
export async function ensureLocalSvgIcon(iconName: string): Promise<boolean> {
  const name = String(iconName || 'no-icon').trim() || 'no-icon';
  const symbolId = resolveLocalSvgSymbolId(name);

  if (loadedSymbols.has(symbolId)) return true;
  const inflight = pendingLoads.get(symbolId);
  if (inflight) return inflight;

  const loader = svgModules[`/src/assets/svg-icon/${name}.svg`];
  if (!loader) {
    if (name !== 'no-icon') {
      return ensureLocalSvgIcon('no-icon');
    }
    return false;
  }

  const task = loader()
    .then(raw => {
      const meta = parseSvgToSymbolMeta(raw);
      if (!meta) return false;
      const ok = injectSymbolIntoSprite(symbolId, meta);
      if (ok) loadedSymbols.add(symbolId);
      return ok;
    })
    .catch(() => false)
    .finally(() => {
      pendingLoads.delete(symbolId);
    });

  pendingLoads.set(symbolId, task);
  return task;
}
