import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const rootDir = path.dirname(fileURLToPath(new URL('../package.json', import.meta.url)))

const args = new Set(process.argv.slice(2))
const dryRun = args.has('--dry-run')
const tagArg = [...args].find(arg => arg.startsWith('--tag='))
const tag = tagArg ? tagArg.slice('--tag='.length) : 'latest'
const registryArg = [...args].find(arg => arg.startsWith('--registry='))
const registry = registryArg ? registryArg.slice('--registry='.length) : 'https://registry.npmjs.org'
const otpArg = [...args].find(arg => arg.startsWith('--otp='))
const otp = otpArg ? otpArg.slice('--otp='.length) : ''
const onlyArg = [...args].find(arg => arg.startsWith('--only='))
const onlyNames = onlyArg
  ? new Set(onlyArg.slice('--only='.length).split(',').map(item => item.trim()).filter(Boolean))
  : null

const packages = [
  {
    name: 'zan-charts',
    dir: path.join(rootDir, 'packages', 'zan-charts'),
    verifyUi: false
  },
  {
    name: 'zan-grid-charts',
    dir: path.join(rootDir, 'packages', 'zan-grid-charts'),
    verifyUi: false
  },
  {
    name: 'zan-admin-form',
    dir: path.join(rootDir, 'packages', 'zan-admin-form'),
    verifyUi: false
  },
  {
    name: 'zan-grid',
    dir: path.join(rootDir, 'packages', 'zan-grid'),
    verifyUi: true
  },
  {
    name: 'zan-layer',
    dir: path.join(rootDir, 'packages', 'zan-layer'),
    verifyUi: false
  }
]

const filteredPackages = onlyNames
  ? packages.filter(pkg => onlyNames.has(pkg.name))
  : packages

if (onlyNames && filteredPackages.length === 0) {
  console.error(`No package matched --only=${onlyArg?.slice('--only='.length) || ''}`)
  process.exit(1)
}

const run = (command, commandArgs, cwd) => {
  console.log(`\n> ${command} ${commandArgs.join(' ')} (${path.relative(rootDir, cwd) || '.'})`)
  execFileSync(command, commandArgs, {
    cwd,
    stdio: 'inherit',
    shell: process.platform === 'win32'
  })
}

const getPackageScripts = (cwd) => {
  const packageJsonPath = path.join(cwd, 'package.json')
  const packageJson = JSON.parse(readFileSync(packageJsonPath, 'utf8'))
  return packageJson.scripts || {}
}

const getPackageMeta = (cwd) => {
  const packageJsonPath = path.join(cwd, 'package.json')
  return JSON.parse(readFileSync(packageJsonPath, 'utf8'))
}

const versionExists = (name, version) => {
  try {
    execFileSync('npm', ['view', `${name}@${version}`, 'version', '--registry', registry], {
      cwd: rootDir,
      stdio: 'ignore',
      shell: process.platform === 'win32'
    })
    return true
  } catch {
    return false
  }
}

if (!dryRun) {
  try {
    run('npm', ['whoami', '--registry', registry], rootDir)
  } catch (error) {
    console.error(`\nPublish blocked: npm is not logged in for ${registry}. Run \`npm login --registry ${registry}\` first, then retry \`npm run release\`.`)
    process.exit(typeof error?.status === 'number' ? error.status : 1)
  }
}

for (const pkg of filteredPackages) {
  const meta = getPackageMeta(pkg.dir)
  const scripts = getPackageScripts(pkg.dir)

  if (scripts.test) {
    run('npm', ['run', 'build'], pkg.dir)
    run('npm', ['test'], pkg.dir)
  } else if (scripts['acceptance:smoke']) {
    run('npm', ['run', 'acceptance:smoke'], pkg.dir)
  } else {
    run('npm', ['run', 'build'], pkg.dir)
    console.log(`\n> skip tests (${pkg.name})`)
  }

  if (pkg.verifyUi) {
    run('npx', ['playwright', 'test', 'tests/ui/grid-api-regression.spec.ts'], pkg.dir)
  }

  if (dryRun && versionExists(meta.name, meta.version)) {
    console.log(`\n> skip publish dry-run (${meta.name}@${meta.version} already exists on ${registry})`)
    continue
  }

  const publishArgs = ['publish', '--tag', tag, '--registry', registry]
  if (meta.name.startsWith('@')) {
    publishArgs.push('--access', 'public')
  }
  if (otp) {
    publishArgs.push('--otp', otp)
  }
  if (dryRun) {
    publishArgs.push('--dry-run')
  }
  run('npm', publishArgs, pkg.dir)
}

console.log(`\nRelease flow finished (${dryRun ? 'dry-run' : tag}).`)
