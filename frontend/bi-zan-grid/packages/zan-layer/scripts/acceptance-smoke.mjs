import { existsSync, readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import vm from 'node:vm'
import ts from 'typescript'

const root = process.cwd()

const run = (command, args) => {
  const result = spawnSync(command, args, { stdio: 'inherit', cwd: root, shell: true })
  if (result.status !== 0) {
    throw new Error(`Command failed: ${command} ${args.join(' ')}`)
  }
}

const requireFile = (filePath) => {
  const absolutePath = resolve(root, filePath)
  if (!existsSync(absolutePath)) {
    throw new Error(`Missing file: ${filePath}`)
  }
}

const loadSourceUtils = () => {
  const source = readFileSync(resolve(root, 'src/utils/index.ts'), 'utf8')
  const helperStart = source.indexOf('function normalizeAreaValue')
  const nextExport = source.indexOf('export function calculateType', helperStart)
  if (helperStart < 0 || nextExport < 0) {
    throw new Error('Missing calculateOffset source block')
  }

  const sourceBlock = source.slice(helperStart, nextExport)
  const { outputText } = ts.transpileModule(sourceBlock, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
    },
  })
  const context = {
    exports: {},
    window: { innerWidth: 1200, innerHeight: 800, NotifiyQueen: [] },
    Image: class {},
    document: { getElementsByClassName: () => [] },
    getComputedStyle: () => ({ width: '0px', height: '0px' }),
  }
  vm.runInNewContext(outputText, context)
  return context.exports
}

const requireTypeDefinition = (content, pattern, message) => {
  if (!pattern.test(content)) {
    throw new Error(message)
  }
}

console.log('[zan-layer] smoke acceptance start')

run('npm', ['run', 'build'])

requireFile('lib/zan-layer.js')
requireFile('lib/zan-layer.umd.js')
requireFile('lib/index.css')
requireFile('types/index.d.ts')

const bundle = readFileSync(resolve(root, 'lib/zan-layer.js'), 'utf8')
if (bundle.includes('M(lt(')) {
  throw new Error('Built bundle still resolves render content as a dynamic component')
}

const esm = await import(pathToFileURL(resolve(root, 'lib/zan-layer.js')).href)
if (typeof esm.default?.install !== 'function') {
  throw new Error('ESM default export is not an installable Vue plugin object')
}

if (!esm.zanLayer || esm.zanLayer !== esm.layer) {
  throw new Error('ESM named layer exports are missing or inconsistent')
}

const typeDefinition = readFileSync(resolve(root, 'types/index.d.ts'), 'utf8')
requireTypeDefinition(
  typeDefinition,
  /declare const ZanLayerPlugin: \{\s*install\(app: unknown, options\?: InstallOptions\): void;/m,
  'Default plugin declaration still exposes a Vue-version-bound install signature'
)
requireTypeDefinition(
  typeDefinition,
  /export default ZanLayerPlugin;/,
  'Default plugin export declaration is missing'
)
if (/\.css['"]/.test(typeDefinition)) {
  throw new Error('types/index.d.ts still contains dead CSS side-effect imports')
}

const { calculateOffset } = loadSourceUtils()
if (typeof calculateOffset !== 'function') {
  throw new Error('Missing calculateOffset source utility')
}

let nullAreaResult
try {
  nullAreaResult = calculateOffset('auto', null, 1)
} catch (error) {
  throw new Error(`calculateOffset still crashes on null area: ${error.message}`)
}

if (!Array.isArray(nullAreaResult) || nullAreaResult.length !== 2) {
  throw new Error('Built bundle did not return a valid offset array for null area')
}

const autoAreaResult = calculateOffset('auto', ['auto', 'auto'], 1)
if (autoAreaResult.some((v) => String(v).includes('auto'))) {
  throw new Error(`calculateOffset emitted invalid calc with auto: ${JSON.stringify(autoAreaResult)}`)
}

try {
  calculateOffset(null, ['600px', '400px'], 1)
} catch (error) {
  throw new Error(`calculateOffset still crashes on null offset: ${error.message}`)
}

// Verify SSR safety of layer.open / layer.closeAll
if (esm.layer.open({ title: 'ssr' }) !== '') {
  throw new Error('Expected layer.open to return empty string in SSR without document')
}

console.log('[zan-layer] smoke acceptance passed')
