import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'

const root = process.cwd()

const run = (label, cwd, command, args) => {
  console.log(`[acceptance:all] ${label}`)
  const result = spawnSync(command, args, {
    cwd,
    stdio: 'inherit',
    shell: true
  })

  if (result.status !== 0) {
    throw new Error(`[acceptance:all] failed: ${label}`)
  }
}

run(
  'zan-charts build & test',
  resolve(root, 'packages/zan-charts'),
  'npm',
  ['run', 'build']
)
run(
  'zan-charts test',
  resolve(root, 'packages/zan-charts'),
  'npm',
  ['test']
)

run(
  'zan-grid-charts build & test',
  resolve(root, 'packages/zan-grid-charts'),
  'npm',
  ['run', 'build']
)
run(
  'zan-grid-charts test',
  resolve(root, 'packages/zan-grid-charts'),
  'npm',
  ['test']
)

run(
  'zan-admin-form build',
  resolve(root, 'packages/zan-admin-form'),
  'npm',
  ['run', 'build']
)
run(
  'zan-admin-form smoke',
  resolve(root, 'packages/zan-admin-form'),
  'npm',
  ['run', 'acceptance:smoke']
)

run(
  'zan-grid smoke & test',
  resolve(root, 'packages/zan-grid'),
  'npm',
  ['run', 'acceptance:smoke']
)
run(
  'zan-grid test',
  resolve(root, 'packages/zan-grid'),
  'npm',
  ['test']
)

run(
  'zan-layer smoke',
  resolve(root, 'packages/zan-layer'),
  'npm',
  ['run', 'acceptance:smoke']
)

console.log('[acceptance:all] all passed')
