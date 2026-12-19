type Rgb = { r: number; g: number; b: number };

function luminance({ r, g, b }: Rgb) {
  function linear(channel: number) {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  }

  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

/** Pick the higher contrast foreground for a solid sRGB control. */
export function controlForeground(color: Rgb) {
  const value = luminance(color) + 0.05;
  return value / 0.05 > 1.05 / value ? '#000' : '#fff';
}

export function contrastRatio(a: Rgb, b: Rgb) {
  const x = luminance(a) + 0.05;
  const y = luminance(b) + 0.05;
  return Math.max(x, y) / Math.min(x, y);
}

/** Keep the chosen hue for text while accounting for the selection tint beneath it. */
export function accentText(primary: Rgb, ink: Rgb, surface: Rgb) {
  function mix(a: Rgb, b: Rgb, weight: number) {
    const channel = (key: keyof Rgb) => Math.round(a[key] + (b[key] - a[key]) * weight);
    return { r: channel('r'), g: channel('g'), b: channel('b') };
  }
  const selected = mix(surface, primary, 0.1);
  for (let step = 0; step <= 20; step++) {
    const candidate = mix(primary, ink, step / 20);
    if (contrastRatio(candidate, surface) >= 4.5 && contrastRatio(candidate, selected) >= 4.5) return candidate;
  }
  return ink;
}
