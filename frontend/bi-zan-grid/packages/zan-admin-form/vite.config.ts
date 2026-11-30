import { defineConfig } from 'vitest/config';
import vue from '@vitejs/plugin-vue';
import { resolve } from 'path';

export default defineConfig(({ command }) => {
  if (command === 'serve' && process.env.VITEST !== 'true') {
    return {
      plugins: [vue()],
      root: resolve(__dirname, 'demo'),
      server: {
        port: 3020,
        open: true
      }
    };
  }

  return {
    base: './',
    plugins: [vue()],
    test: {
      environment: 'node',
      include: ['src/**/*.spec.ts']
    },
    build: {
      lib: {
        entry: {
          index: resolve(__dirname, 'src/index.ts'),
          naive: resolve(__dirname, 'src/naive.ts')
        },
        name: 'ZanAdminForm',
        formats: ['es'],
        fileName: (_format, entryName) => `${entryName}.js`
      },
      outDir: 'dist',
      cssCodeSplit: false,
      rollupOptions: {
        external: ['vue', 'naive-ui'],
        output: {
          exports: 'named',
          globals: {
            vue: 'Vue'
          },
          assetFileNames: assetInfo => {
            if (assetInfo.names?.includes('style.css') || assetInfo.name === 'style.css') return 'style.css';
            if (assetInfo.names?.includes('zan-form.css') || assetInfo.name === 'zan-form.css') return 'style.css';
            if (assetInfo.names?.includes('zan-admin-form.css') || assetInfo.name === 'zan-admin-form.css') return 'style.css';
            return assetInfo.name || 'asset.[ext]';
          }
        }
      }
    }
  };
});
