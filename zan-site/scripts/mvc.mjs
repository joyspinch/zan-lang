import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';
import { once } from 'node:events';

const cwd = fileURLToPath(new URL('../../', import.meta.url));
const ext = process.platform === 'win32' ? '.exe' : '';
const exe = `build/zan-site-mvc/site${ext}`;
const port = Number(process.env.MVC_PORT || 4174);
const run = (bin,args) => spawn(bin,args,{cwd,windowsHide:true,stdio:'inherit'});
const compiler = run(process.env.ZANC_PATH || `build/zanc${ext}`, ['zan-site/mvc','--auto-stdlib','-o',exe]);
if ((await once(compiler,'exit'))[0] !== 0) throw Error('MVC build failed');
if (!process.argv.includes('--build')) {
  const server = run(exe, [String(port)]);
  const origin = `http://127.0.0.1:${port}`;
  process.on('exit', () => server.kill());
  for (const signal of ['SIGINT','SIGTERM']) process.on(signal, () => process.exit());
  server.once('exit', code => process.exit(code || 1));
  for (let attempt = 0; attempt < 50; attempt++) {
    const response = await fetch(`${origin}/api/v1/packages.json?pricing=paid`, {signal:AbortSignal.timeout(1000)}).catch(()=>null);
    if (response?.ok && (await response.json()).schema === 1) break;
    if (attempt === 49) throw Error('MVC service unavailable');
    await wait(100);
  }
  process.env.ZAN_MVC_ORIGIN = origin;
  await import('./serve.mjs');
}
