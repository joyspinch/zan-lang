import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const root = process.cwd()
const distDir = resolve(root, 'dist')
const typesSource = resolve(root, 'src/types.ts')

mkdirSync(distDir, { recursive: true })
writeFileSync(resolve(distDir, 'types.d.ts'), readFileSync(typesSource, 'utf8'), 'utf8')

writeFileSync(
  resolve(distDir, 'index.d.ts'),
  [
    "import type { DefineComponent } from 'vue'",
    "import type { GridApi, GridEmits, GridProps } from './types'",
    "export * from './types'",
    "declare const Grid: DefineComponent<GridProps, GridApi, {}, {}, {}, {}, {}, GridEmits>",
    "export { Grid }",
    "export default Grid",
    ''
  ].join('\n'),
  'utf8'
)
