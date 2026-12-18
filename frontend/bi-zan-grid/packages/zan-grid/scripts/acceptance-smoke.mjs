import { existsSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'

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

console.log('[zan-grid] smoke acceptance start')

run('npm', ['run', 'build'])

requireFile('dist/zan-grid.es.js')
requireFile('dist/zan-grid.umd.js')
requireFile('dist/style.css')
requireFile('dist/index.d.ts')

console.log('[zan-grid] smoke acceptance passed')

