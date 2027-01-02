/**
 * Zan AdminUI 纯原生色彩与色板引擎（零外部色彩库依赖）
 * 支持 Hex (#rgb/#rgba/#rrggbb/#rrggbbaa)、rgb()/rgba()、常用命名色与 11 阶 HSV 色板派生。
 */

export type ColorPaletteNumber = 50 | 100 | 200 | 300 | 400 | 500 | 600 | 700 | 800 | 900 | 950;

export interface RgbColor {
  r: number;
  g: number;
  b: number;
  a?: number;
}

export interface HsvColor {
  h: number;
  s: number;
  v: number;
  a?: number;
}

export type ColorInput = string | RgbColor | HsvColor;

const NAMED_COLORS: Record<string, [number, number, number, number?]> = {
  black: [0, 0, 0],
  white: [255, 255, 255],
  transparent: [0, 0, 0, 0],
  gray: [128, 128, 128],
  grey: [128, 128, 128],
  red: [255, 0, 0],
  green: [0, 128, 0],
  blue: [0, 0, 255],
  yellow: [255, 255, 0]
};

function clampByte(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.min(255, Math.max(0, Math.round(n)));
}

function clampAlpha(a: number | undefined): number {
  if (a === undefined || !Number.isFinite(a)) return 1;
  return Math.min(1, Math.max(0, a));
}

function hsvToRgb({ h, s, v, a }: HsvColor): RgbColor {
  const hue = ((h % 360) + 360) % 360;
  const sat = Math.min(100, Math.max(0, s)) / 100;
  const val = Math.min(100, Math.max(0, v)) / 100;
  const c = val * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = val - c;
  let r1 = 0;
  let g1 = 0;
  let b1 = 0;

  if (hue < 60) {
    r1 = c; g1 = x;
  } else if (hue < 120) {
    r1 = x; g1 = c;
  } else if (hue < 180) {
    g1 = c; b1 = x;
  } else if (hue < 240) {
    g1 = x; b1 = c;
  } else if (hue < 300) {
    r1 = x; b1 = c;
  } else {
    r1 = c; b1 = x;
  }

  return {
    r: clampByte((r1 + m) * 255),
    g: clampByte((g1 + m) * 255),
    b: clampByte((b1 + m) * 255),
    a: clampAlpha(a)
  };
}

function parseAlphaToken(raw: string | undefined): number {
  if (!raw) return 1;
  const trimmed = raw.trim();
  if (!trimmed) return 1;
  if (trimmed.endsWith('%')) {
    return clampAlpha(Number.parseFloat(trimmed.slice(0, -1)) / 100);
  }
  return clampAlpha(Number.parseFloat(trimmed));
}

function parseColorString(raw: string): RgbColor | null {
  const str = raw.trim().toLowerCase();
  if (!str) return null;

  const named = NAMED_COLORS[str];
  if (named) {
    return { r: named[0], g: named[1], b: named[2], a: named[3] ?? 1 };
  }

  if (str.startsWith('#')) {
    const hex = str.slice(1);
    if (/^[0-9a-f]{3}$/.test(hex) || /^[0-9a-f]{4}$/.test(hex)) {
      const r = Number.parseInt(hex[0] + hex[0], 16);
      const g = Number.parseInt(hex[1] + hex[1], 16);
      const b = Number.parseInt(hex[2] + hex[2], 16);
      const a = hex.length === 4 ? Number.parseInt(hex[3] + hex[3], 16) / 255 : 1;
      return { r, g, b, a };
    }
    if (/^[0-9a-f]{6}$/.test(hex) || /^[0-9a-f]{8}$/.test(hex)) {
      const r = Number.parseInt(hex.slice(0, 2), 16);
      const g = Number.parseInt(hex.slice(2, 4), 16);
      const b = Number.parseInt(hex.slice(4, 6), 16);
      const a = hex.length === 8 ? Number.parseInt(hex.slice(6, 8), 16) / 255 : 1;
      return { r, g, b, a };
    }
    return null;
  }

  const rgbMatch = str.match(/^rgba?\(\s*([^)]+)\s*\)$/);
  if (rgbMatch) {
    const inner = rgbMatch[1].trim();
    let rgbPart = inner;
    let alphaPart: string | undefined;
    if (inner.includes('/')) {
      const segments = inner.split('/');
      if (segments.length !== 2) return null;
      rgbPart = segments[0].trim();
      alphaPart = segments[1].trim();
    }
    const tokens = rgbPart.includes(',')
      ? rgbPart.split(',').map(item => item.trim())
      : rgbPart.split(/\s+/).filter(Boolean);
    if (tokens.length < 3 || tokens.length > 4) return null;
    if (tokens.length === 4 && alphaPart !== undefined) return null;
    const parseChannel = (token: string) => {
      if (token.endsWith('%')) {
        return clampByte((Number.parseFloat(token.slice(0, -1)) / 100) * 255);
      }
      return clampByte(Number.parseFloat(token));
    };
    const nums = tokens.slice(0, 3).map(parseChannel);
    if (nums.some(n => Number.isNaN(n))) return null;
    const a = alphaPart !== undefined ? parseAlphaToken(alphaPart) : parseAlphaToken(tokens[3]);
    return { r: nums[0], g: nums[1], b: nums[2], a };
  }

  return null;
}

function resolveRgb(input: ColorInput): RgbColor | null {
  if (typeof input === 'string') {
    return parseColorString(input);
  }
  if (input && typeof input === 'object') {
    if ('r' in input && 'g' in input && 'b' in input) {
      return {
        r: clampByte(input.r),
        g: clampByte(input.g),
        b: clampByte(input.b),
        a: clampAlpha(input.a)
      };
    }
    if ('h' in input && 's' in input && 'v' in input) {
      return hsvToRgb(input);
    }
  }
  return null;
}

function toHexByte(n: number): string {
  return clampByte(n).toString(16).padStart(2, '0');
}

export function isValidColor(color: ColorInput): boolean {
  return resolveRgb(color) !== null;
}

export function getRgb(color: ColorInput): RgbColor {
  const parsed = resolveRgb(color);
  if (!parsed) return { r: 0, g: 0, b: 0, a: 1 };
  return parsed;
}

export function getHex(color: ColorInput): string {
  const { r, g, b, a = 1 } = getRgb(color);
  const base = `#${toHexByte(r)}${toHexByte(g)}${toHexByte(b)}`;
  if (a < 1) {
    return `${base}${toHexByte(a * 255)}`;
  }
  return base;
}

export function getHsv(color: ColorInput): HsvColor {
  const { r, g, b, a = 1 } = getRgb(color);
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;

  let h = 0;
  if (d !== 0) {
    if (max === rn) {
      h = ((gn - bn) / d + (gn < bn ? 6 : 0)) * 60;
    } else if (max === gn) {
      h = ((bn - rn) / d + 2) * 60;
    } else {
      h = ((rn - gn) / d + 4) * 60;
    }
  }
  const s = max === 0 ? 0 : (d / max) * 100;
  const v = max * 100;

  return {
    h: Math.round(h),
    s: Math.round(s),
    v: Math.round(v),
    a
  };
}

export function addColorAlpha(color: ColorInput, alpha: number): string {
  const rgb = getRgb(color);
  return getHex({ ...rgb, a: clampAlpha(alpha) });
}

export function mixColor(firstColor: ColorInput, secondColor: ColorInput, ratio: number): string {
  const c1 = getRgb(firstColor);
  const c2 = getRgb(secondColor);
  const weight = clampAlpha(ratio);
  return getHex({
    r: c1.r + (c2.r - c1.r) * weight,
    g: c1.g + (c2.g - c1.g) * weight,
    b: c1.b + (c2.b - c1.b) * weight,
    a: 1
  });
}

export function transformColorWithOpacity(color: ColorInput, alpha: number, bgColor: ColorInput = '#ffffff'): string {
  const fg = getRgb(color);
  const bg = getRgb(bgColor);
  const al = clampAlpha(alpha);
  return getHex({
    r: bg.r + (fg.r - bg.r) * al,
    g: bg.g + (fg.g - bg.g) * al,
    b: bg.b + (fg.b - bg.b) * al,
    a: 1
  });
}

const HUE_STEP = 2;
const SATURATION_STEP_LIGHT = 16;
const SATURATION_STEP_DARK = 5;
const BRIGHTNESS_STEP_LIGHT = 5;
const BRIGHTNESS_STEP_DARK = 15;
const LIGHT_COLOR_COUNT = 5;
const DARK_COLOR_COUNT = 4;

const PALETTE_NUMBERS: readonly ColorPaletteNumber[] = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];

function stepHue(hsv: HsvColor, distance: number, isLight: boolean): number {
  const baseHue = Math.round(hsv.h);
  let hue =
    baseHue >= 60 && baseHue <= 240
      ? isLight
        ? baseHue - HUE_STEP * distance
        : baseHue + HUE_STEP * distance
      : isLight
        ? baseHue + HUE_STEP * distance
        : baseHue - HUE_STEP * distance;
  if (hue < 0) hue += 360;
  if (hue >= 360) hue -= 360;
  return hue;
}

function stepSaturation(hsv: HsvColor, distance: number, isLight: boolean): number {
  if (hsv.h === 0 && hsv.s === 0) return hsv.s;
  let sat = isLight
    ? hsv.s - SATURATION_STEP_LIGHT * distance
    : distance === DARK_COLOR_COUNT
      ? hsv.s + SATURATION_STEP_LIGHT
      : hsv.s + SATURATION_STEP_DARK * distance;
  if (sat > 100) sat = 100;
  if (isLight && distance === LIGHT_COLOR_COUNT && sat > 10) sat = 10;
  if (sat < 6) sat = 6;
  return sat;
}

function stepValue(hsv: HsvColor, distance: number, isLight: boolean): number {
  const val = isLight ? hsv.v + BRIGHTNESS_STEP_LIGHT * distance : hsv.v - BRIGHTNESS_STEP_DARK * distance;
  return Math.min(100, Math.max(0, val));
}

function getPaletteStepHex(color: ColorInput, stepIndex: number): string {
  if (!isValidColor(color)) {
    throw new Error('invalid input color value');
  }
  if (stepIndex === 6) {
    return getHex({ ...getRgb(color), a: 1 });
  }
  const isLight = stepIndex < 6;
  const hsv = getHsv(color);
  const distance = isLight ? LIGHT_COLOR_COUNT + 1 - stepIndex : stepIndex - LIGHT_COLOR_COUNT - 1;
  return getHex({
    h: stepHue(hsv, distance, isLight),
    s: stepSaturation(hsv, distance, isLight),
    v: stepValue(hsv, distance, isLight)
  });
}

export function getColorPalette(color: ColorInput): Map<ColorPaletteNumber, string> {
  const colorMap = new Map<ColorPaletteNumber, string>();
  for (let i = 0; i < PALETTE_NUMBERS.length; i += 1) {
    colorMap.set(PALETTE_NUMBERS[i], getPaletteStepHex(color, i + 1));
  }
  return colorMap;
}

export function getPaletteColorByNumber(color: ColorInput, number: ColorPaletteNumber): string {
  return getColorPalette(color).get(number)!;
}
