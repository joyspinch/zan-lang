import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import { resolve } from 'path';

export default defineConfig(({ command }) => {
  if (command === 'serve') {
    return {
      plugins: [vue()],
      root: resolve(__dirname, 'demo'),
      server: {
        port: 3000,
        open: true,
      },
    };
  } else {
    return {
      plugins: [vue()],
      build: {
        lib: {
          entry: resolve(__dirname, 'src/index.ts'),
          name: 'ZanLayer',
          fileName: (format) => {
            if (format === 'es') return 'zan-layer.js';
            if (format === 'umd') return 'zan-layer.umd.js';
            return `zan-layer.${format}.js`;
          },
          formats: ['es', 'umd'],
        },
        rollupOptions: {
          external: ['vue'],
          output: {
            exports: 'named',
            globals: {
              vue: 'Vue',
            },
            assetFileNames: (assetInfo) => {
              if (assetInfo.name === 'style.css') return 'index.css';
              return assetInfo.name || '';
            },
          },
        },
        outDir: 'lib',
        cssCodeSplit: false,
      },
    };
  }
});
