import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'
import { resolve } from 'path'

export default defineConfig(({ command }) => {
  const sourceAliases = {
    'zan-grid-charts': resolve(__dirname, '../zan-grid-charts/src/index.ts'),
    'zan-charts': resolve(__dirname, '../zan-charts/src/index.ts')
  }
  const sourceResolve = {
    alias: sourceAliases,
    dedupe: ['vue'],
    extensions: ['.ts', '.mts', '.tsx', '.js', '.mjs', '.jsx', '.json', '.vue']
  }

  if (command === 'serve' && process.env.VITEST !== 'true') {
    return {
      plugins: [vue()],
      root: resolve(__dirname, 'demo'),
      resolve: sourceResolve,
      optimizeDeps: {
        exclude: ['zan-grid-charts', 'zan-charts']
      },
      server: {
        port: 3010,
        open: true
      }
    }
  }

  return {
    base: './',
    plugins: [
      {
        name: 'externalize-xlsx-dynamic-import',
        apply: 'build',
        enforce: 'pre',
        resolveId(id) {
          if (id === 'xlsx') {
            return { id: 'xlsx', external: true }
          }
          return null
        },
        resolveDynamicImport(specifier) {
          if (specifier === 'xlsx') {
            return { id: 'xlsx', external: true }
          }
          return null
        }
      },
      vue()
    ],
    test: {
      environment: 'node',
      include: ['src/**/*.spec.ts']
    },
    build: {
      lib: {
        entry: resolve(__dirname, 'src/index.ts'),
        name: 'ZanGrid',
        formats: ['es', 'umd'],
        fileName: (format) => {
          if (format === 'es') {
            return 'zan-grid.es.js'
          }
          if (format === 'umd') {
            return 'zan-grid.umd.js'
          }
          return `zan-grid.${format}.js`
        }
      },
      outDir: 'dist',
      cssCodeSplit: false,
      rollupOptions: {
        external: ['vue', 'xlsx'],
        output: {
          exports: 'named',
          globals: {
            vue: 'Vue',
            xlsx: 'XLSX'
          },
          assetFileNames: (assetInfo) => {
            if (assetInfo.name === 'style.css') {
              return 'style.css'
            }
            return assetInfo.name || 'asset.[ext]'
          }
        }
      }
    }
  }
})
