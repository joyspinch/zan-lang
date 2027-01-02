// @unocss-include
import { getRgb } from '@/theme/color';
import { DARK_CLASS } from '@/constants/app';
import { localStg } from '@/utils/storage';
import { toggleHtmlClass } from '@/utils/common';
import { $t } from '@/locales';

export function setupLoading() {
  const themeColor = localStg.get('themeColor') || '#2b5cff';
  const darkMode = localStg.get('darkMode') || false;
  const { r, g, b } = getRgb(themeColor);

  const bgColor = darkMode ? '#202226' : '#f5f7fc';
  const textColor = darkMode ? '#eef0f3' : '#0f1428';
  const cssVars = `background-color: ${bgColor}; color: ${textColor};`;

  if (darkMode) {
    toggleHtmlClass(DARK_CLASS).add();
  }

  const loading = `
<div class="fixed-center flex-col gap-20px" style="${cssVars}">
  <div class="w-64px h-64px">
    <img src="${import.meta.env.BASE_URL}favicon.svg" width="64" height="64" alt="" />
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
