import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';
import { once } from 'node:events';

const cwd = fileURLToPath(new URL('../../', import.meta.url));
const ext = process.platform === 'win32' ? '.exe' : '';
const outDir = join(cwd, 'build', 'zan-site-mvc');
const exe = join(outDir, `site${ext}`);
const port = Number(process.env.PORT || process.env.MVC_PORT || 4174);

const zanc = process.env.ZANC_PATH || join(cwd, `build/zanc${ext}`);
const zanMvc = process.env.ZAN_MVC_PATH || join(cwd, `build/zan-mvc${ext}`);

function resolvePkgDir() {
  if (process.env.ZAN_PKG_DIR) return resolve(process.env.ZAN_PKG_DIR);
  if (existsSync(join(cwd, 'packages', 'Zan.Mvc'))) return null;
  const splitDir = resolve(cwd, '..', 'zan-packages-split');
  if (existsSync(join(splitDir, 'zan-mvc'))) return splitDir;
  return null;
}

const run = (bin, args, opts = {}) =>
  spawn(bin, args, { cwd, windowsHide: true, stdio: 'inherit', ...opts });

mkdirSync(outDir, { recursive: true });
const pkgDir = resolvePkgDir();
const buildArgs = [
  zanc,
  'framework',
  'zan-site/mvc',
  ...(pkgDir ? ['--pkg-dir', pkgDir] : []),
  '--auto-stdlib',
  '-o',
  `build/zan-site-mvc/site${ext}`,
];

const compiler = run(zanMvc, buildArgs);
if ((await once(compiler, 'exit'))[0] !== 0) throw Error('MVC build failed');

// Stage runtime config into build/zan-site-mvc/config/app.json so runtime data/ and logs/
// stay under build/zan-site-mvc/ and never pollute zan-site/mvc/.
const cfgDir = join(outDir, 'config');
mkdirSync(cfgDir, { recursive: true });
const srcCfg = JSON.parse(readFileSync(join(cwd, 'zan-site/mvc/config/app.json'), 'utf8'));
srcCfg.server = { ...(srcCfg.server || {}), port };
writeFileSync(join(cfgDir, 'app.json'), JSON.stringify(srcCfg, null, 2) + '\n', 'utf8');

if (!process.argv.includes('--build')) {
  const spaDir = process.env.ZAN_SPA_DIR || join(cwd, 'frontend/admin-ui/dist');
  const frontendDir = process.env.ZAN_FRONTEND_DIR || join(cwd, 'build/zan-site');
  const env = {
    ...process.env,
    ...(existsSync(spaDir) ? { ZAN_SPA_DIR: spaDir } : {}),
    ...(existsSync(frontendDir) ? { ZAN_FRONTEND_DIR: frontendDir } : {}),
    ZAN_SITE_SNAPSHOTS_DIR: process.env.ZAN_SITE_SNAPSHOTS_DIR || join(cwd, 'zan-site/snapshots'),
  };
  const server = run(exe, [], { cwd: outDir, env });
  const origin = `http://127.0.0.1:${port}`;
  process.on('exit', () => server.kill());
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit());
  server.once('exit', code => process.exit(code || 1));
  for (let attempt = 0; attempt < 50; attempt++) {
    const response = await fetch(`${origin}/health`, { signal: AbortSignal.timeout(1000) }).catch(() => null);
    if (response?.ok) break;
    if (attempt === 49) throw Error('MVC service unavailable');
    await wait(100);
  }
  console.log(`\n[zan-site] Zan.Mvc single-track server ready:`);
  console.log(`  Frontend : ${origin}/`);
  console.log(`  AdminUI  : ${origin}/ui`);
  console.log(`  OpenAPI  : ${origin}/api/docs.json\n`);
  await new Promise(() => {});
}
