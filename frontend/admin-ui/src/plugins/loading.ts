// @unocss-include
import { getColorPalette, getRgb } from '@sa/color';
import { DARK_CLASS } from '@/constants/app';
import { localStg } from '@/utils/storage';
import { toggleHtmlClass } from '@/utils/common';
import { $t } from '@/locales';

export function setupLoading() {
  const themeColor = localStg.get('themeColor') || '#285ec7';
  const darkMode = localStg.get('darkMode') || false;
  const palette = getColorPalette(themeColor);

  const { r, g, b } = getRgb(themeColor);

  const primaryColor = `--primary-color: ${r} ${g} ${b}`;

  const svgCssVars = Array.from(palette.entries())
    .map(([key, value]) => `--logo-color-${key}: ${value}`)
    .join(';');

  const bgColor = darkMode ? '#202226' : '#f6f7f9';
  const textColor = darkMode ? '#eef0f3' : '#202938';
  const cssVars = `${primaryColor}; ${svgCssVars}; background-color: ${bgColor}; color: ${textColor};`;

  if (darkMode) {
    toggleHtmlClass(DARK_CLASS).add();
  }

  const loading = `
<div class="fixed-center flex-col gap-20px" style="${cssVars}">
  <div class="w-64px h-64px">
    ${getLogoSvg()}
  </div>
  <div class="flex items-center gap-10px">
    <span
      class="inline-block w-16px h-16px rounded-full animate-spin"
      style="border: 2px solid rgba(${r}, ${g}, ${b}, 0.22); border-top-color: rgb(${r}, ${g}, ${b});"
    ></span>
    <span class="text-15px font-500 tracking-0.01em" style="opacity: 0.85;">${$t('system.title')}</span>
  </div>
</div>`;

  const app = document.getElementById('app');

  if (app) {
    app.innerHTML = loading;
  }
}

function getLogoSvg() {
  return `<svg width="100%" height="100%" viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="zan-boot-logo-bg" x1="6" y1="4" x2="58" y2="60" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="var(--logo-color-500)" />
        <stop offset="100%" stop-color="var(--logo-color-700)" />
      </linearGradient>
    </defs>
    <rect x="4" y="4" width="56" height="56" rx="14" fill="url(#zan-boot-logo-bg)" />
    <rect x="4.75" y="4.75" width="54.5" height="54.5" rx="13.25" stroke="rgba(255,255,255,0.18)" stroke-width="1.5" />
    <path
      d="M19 21H45L22.5 43H45"
      stroke="#FFFFFF"
      stroke-width="5.2"
      stroke-linecap="round"
      stroke-linejoin="round"
    />
  </svg>`;
}
