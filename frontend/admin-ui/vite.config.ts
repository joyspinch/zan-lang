import process from 'node:process';
import { shellIcons } from './build/config/shell-icons';
import { URL, fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import { setupVitePlugins } from './build/plugins';
import { createViteProxy, getBuildTime } from './build/config';

export default defineConfig(configEnv => {
  const viteEnv = loadEnv(configEnv.mode, process.cwd()) as unknown as Env.ImportMeta;

  const buildTime = getBuildTime();

  const enableProxy = configEnv.command === 'serve' && !configEnv.isPreview;

  return {
    base: viteEnv.VITE_BASE_URL,
    resolve: {
      dedupe: ['vue', 'naive-ui', 'date-fns', 'lodash-es'],
      alias: {
        '~': fileURLToPath(new URL('./', import.meta.url)),
        '@': fileURLToPath(new URL('./src', import.meta.url)),
        vue: fileURLToPath(new URL('./node_modules/vue/dist/vue.runtime.esm-bundler.js', import.meta.url)),
        'naive-ui': fileURLToPath(new URL('./node_modules/naive-ui', import.meta.url)),
        'zan-charts': fileURLToPath(new URL('../bi-zan-grid/packages/zan-charts/src/index.ts', import.meta.url)),
        'zan-grid-charts': fileURLToPath(new URL('../bi-zan-grid/packages/zan-grid-charts/src/index.ts', import.meta.url)),
        'zan-grid/style': fileURLToPath(new URL('../bi-zan-grid/packages/zan-grid/dist/style.css', import.meta.url)),
        'zan-grid': fileURLToPath(new URL('../bi-zan-grid/packages/zan-grid/src/index.ts', import.meta.url)),
        'zan-layer/lib/index.css': fileURLToPath(new URL('../bi-zan-grid/packages/zan-layer/lib/index.css', import.meta.url)),
        'zan-layer/style': fileURLToPath(new URL('../bi-zan-grid/packages/zan-layer/lib/index.css', import.meta.url)),
        'zan-layer': fileURLToPath(new URL('../bi-zan-grid/packages/zan-layer/lib/zan-layer.js', import.meta.url)),
        'zan-admin-form/style': fileURLToPath(new URL('../bi-zan-grid/packages/zan-admin-form/src/styles/index.css', import.meta.url)),
        'zan-admin-form/naive': fileURLToPath(new URL('../bi-zan-grid/packages/zan-admin-form/src/naive.ts', import.meta.url)),
        'zan-admin-form': fileURLToPath(new URL('../bi-zan-grid/packages/zan-admin-form/src/index.ts', import.meta.url))
      }
    },
    css: {
      preprocessorOptions: {
        scss: {
          api: 'modern-compiler',
          additionalData: `@use "@/styles/scss/global.scss" as *;`
        }
      }
    },
    plugins: setupVitePlugins(viteEnv, buildTime),
    define: {
      BUILD_TIME: JSON.stringify(buildTime),
      ZAN_SHELL_ICONS: JSON.stringify(shellIcons())
    },
    server: {
      host: '0.0.0.0',
      port: 9527,
      open: true,
      proxy: createViteProxy(viteEnv, enableProxy)
    },
    preview: {
      port: 9725
    },
    build: {
      reportCompressedSize: false,
      sourcemap: viteEnv.VITE_SOURCE_MAP === 'Y',
      commonjsOptions: {
        ignoreTryCatch: false
      },
      // 使用 esbuild 压缩（比 terser 快 20-40 倍）
      minify: 'esbuild',
      target: 'es2020',
      cssCodeSplit: true,
      rollupOptions: {
        output: {
          // 分包策略：
          // 1) vue-core / naive-ui / vendor 承载首屏外壳核心运行时；
          // 2) naive-date 与 naive-extra (data-table/tree/upload/color-picker 等)
          //    以及 zan-grid / zan-charts / zan-admin-form 仅在异步路由/业务页按需加载，不进入首屏 modulepreload
          manualChunks(id) {
            const normalizedId = id.replace(/\\/g, '/');
            if (
              normalizedId.includes('vite/preload-helper') ||
              normalizedId.includes('plugin-vue:export-helper')
            ) {
              return 'vue-core';
            }
            if (normalizedId.includes('node_modules')) {
              // The workspace path contains "zan-grid" even for its optional Excel exporter.
              if (normalizedId.includes('/node_modules/xlsx/')) return 'xlsx';
              const isDateFnsLocaleHelper =
                /\/date-fns\/(?:locale\/|(?:_lib\/(?:defaultOptions|normalizeDates)|constants|constructFrom|isSameWeek|startOfWeek|toDate)\.[cm]?js$)/.test(
                  normalizedId
                );
              if (
                (!isDateFnsLocaleHelper &&
                  (normalizedId.includes('/date-fns/') ||
                    normalizedId.includes('/.pnpm/date-fns@') ||
                    normalizedId.includes('/date-fns-tz/') ||
                    normalizedId.includes('/.pnpm/date-fns-tz@'))) ||
                /\/naive-ui\/es\/(date-picker|time-picker|calendar)\/src\//.test(normalizedId)
              ) {
                return 'naive-date';
              }
              // The password and external login forms share a small subset of the advanced controls.
              if (/\/naive-ui\/es\/(form|grid|alert|collapse|tabs|spin)\/src\//.test(normalizedId) || normalizedId.includes('/async-validator/')) {
                return 'naive-form';
              }
              const isNaiveCoreInterface = /\/naive-ui\/es\/drawer\/src\/interface\.mjs$/.test(normalizedId);
              if (
                !isNaiveCoreInterface &&
                /\/naive-ui\/es\/(data-table|table|pagination|tree|tree-select|cascader|upload|color-picker|transfer|input-number|slider|switch|radio|descriptions|drawer|progress|skeleton|image|steps|timeline|rate|statistic|flex|divider|auto-complete|dynamic-input|dynamic-tags|mention|code|log|carousel|avatar|list|popconfirm|popselect)\/src\//.test(
                  normalizedId
                )
              ) {
                return 'naive-extra';
              }
              if (normalizedId.includes('naive-ui')) return 'naive-ui';
              if (
                /node_modules\/(@vue\/|vue\/|vue-router\/|pinia\/|vue-i18n\/|@vueuse\/|@intlify\/|vue-demi\/)/.test(normalizedId) ||
                normalizedId.includes('/.pnpm/vue@') ||
                normalizedId.includes('/.pnpm/@vue+') ||
                normalizedId.includes('/.pnpm/vue-router@') ||
                normalizedId.includes('/.pnpm/pinia@') ||
                normalizedId.includes('/.pnpm/vue-i18n@') ||
                normalizedId.includes('/.pnpm/@intlify+') ||
                normalizedId.includes('/.pnpm/vue-demi@') ||
                normalizedId.includes('/.pnpm/@vueuse+')
              ) {
                return 'vue-core';
              }
              if (normalizedId.includes('zan-layer')) return 'zan-layer';
              if (normalizedId.includes('zan-charts') || normalizedId.includes('zan-grid-charts')) return 'zan-charts';
              if (normalizedId.includes('zan-admin-form')) return 'zan-admin-form';
              if (normalizedId.includes('zan-grid')) return 'zan-grid';
              if (normalizedId.includes('/lodash-es/') || normalizedId.includes('/.pnpm/lodash-es@')) {
                return 'lodash-es';
              }
              return 'vendor';
            }
            if (normalizedId.includes('/bi-zan-grid/packages/zan-layer/')) return 'zan-layer';
            if (
              normalizedId.includes('/bi-zan-grid/packages/zan-charts/') ||
              normalizedId.includes('/bi-zan-grid/packages/zan-grid-charts/')
            ) {
              return 'zan-charts';
            }
            if (normalizedId.includes('/bi-zan-grid/packages/zan-admin-form/')) return 'zan-admin-form';
            if (normalizedId.includes('/bi-zan-grid/packages/zan-grid/')) return 'zan-grid';
            return undefined;
          },
          // 分离 CSS
          assetFileNames: assetInfo => {
            const info = assetInfo.name?.split('.');
            let extType = info?.[info.length - 1];
            if (/\.(png|jpe?g|gif|svg|webp|ico)$/i.test(assetInfo.name || '')) {
              extType = 'images';
            } else if (/\.(woff2?|eot|ttf|otf)$/i.test(assetInfo.name || '')) {
              extType = 'fonts';
            }
            return `assets/${extType}/[name]-[hash][extname]`;
          },
          // 分离 JS
          chunkFileNames: 'assets/js/[name]-[hash].js',
          entryFileNames: 'assets/js/[name]-[hash].js'
        }
      },
      // 提高 chunk 大小警告阈值
      chunkSizeWarningLimit: 1000
    }
  };
});
