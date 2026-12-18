<template>
  <div class="app-logo" aria-hidden="true">
    <svg width="100%" height="100%" viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="zan-logo-bg" x1="6" y1="4" x2="58" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="var(--logo-color-500)" />
          <stop offset="100%" stop-color="var(--logo-color-700)" />
        </linearGradient>
      </defs>
      <rect x="4" y="4" width="56" height="56" rx="14" fill="url(#zan-logo-bg)" />
      <rect x="4.75" y="4.75" width="54.5" height="54.5" rx="13.25" stroke="rgba(255,255,255,0.18)" stroke-width="1.5" />
      <path
        d="M19 21H45L22.5 43H45"
        stroke="#FFFFFF"
        stroke-width="5.2"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </svg>
  </div>
</template>

<style scoped>
.app-logo {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  --logo-color-500: rgb(var(--primary-500-color));
  --logo-color-700: rgb(var(--primary-700-color));
}
</style>
