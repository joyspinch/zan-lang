export interface ParsedSvgSymbol {
  viewBox: string;
  innerContent: string;
}

/**
 * Extract viewBox and sanitized inner SVG content from a raw SVG string.
 * Strips <script>, <foreignObject>, and inline on* event handler attributes.
 */
export function parseSvgToSymbolMeta(rawSvg: string): ParsedSvgSymbol | null {
  const source = String(rawSvg || '').trim();
  if (!source) return null;

  const openMatch = /<svg\b([^>]*)>/i.exec(source);
  if (!openMatch) return null;

  const attrs = openMatch[1] || '';
  const viewBoxMatch = /\bviewBox\s*=\s*["']([^"']+)["']/i.exec(attrs);
  let viewBox = viewBoxMatch?.[1]?.trim() || '';
  if (!viewBox) {
    const wMatch = /\bwidth\s*=\s*["'](\d+(?:\.\d+)?)["']/i.exec(attrs);
    const hMatch = /\bheight\s*=\s*["'](\d+(?:\.\d+)?)["']/i.exec(attrs);
    if (wMatch && hMatch) {
      viewBox = `0 0 ${wMatch[1]} ${hMatch[1]}`;
    } else {
      viewBox = '0 0 24 24';
    }
  }

  const startIdx = openMatch.index + openMatch[0].length;
  const endIdx = source.toLowerCase().lastIndexOf('</svg>');
  if (endIdx < startIdx) return null;

  const innerContent = source
    .slice(startIdx, endIdx)
    .replace(/<script\b[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject\b[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .trim();

  return { viewBox, innerContent };
}
