// Minimal static server for trying a Zan wasm32 GUI program in a browser.
//   build/zanc2 app.zan --auto-stdlib --target wasm32 -o <app-dir>/app.wasm
//   node toolchain/wasm32/web/serve.mjs [app-dir] [port]
// Serves this shell directory plus app-dir (where app.wasm lives) on http://localhost:8080,
// with COOP/COEP headers so the page is cross-origin isolated (SharedArrayBuffer for input).
// Any other server must send the same two headers (Cross-Origin-Opener-Policy: same-origin,
// Cross-Origin-Embedder-Policy: require-corp), or input after start never reaches the program.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { dirname, extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const shellDir = dirname(fileURLToPath(import.meta.url));
const appDir = resolve(process.argv[2] || '.');
const port = Number(process.argv[3] || 8080);
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.wasm': 'application/wasm', '.json': 'application/json', '.ttf': 'font/ttf', '.png': 'image/png' };

async function pick(rel) {
  for (const root of [shellDir, appDir]) {
    const p = normalize(join(root, rel));
    if (!p.startsWith(root)) continue;
    try { if ((await stat(p)).isFile()) return p; } catch { /* try next root */ }
  }
  return null;
}

createServer(async (req, res) => {
  const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/+/, '') || 'index.html';
  const file = await pick(rel);
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
  if (!file) { res.writeHead(404); res.end('not found'); return; }
  res.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  res.end(await readFile(file));
}).listen(port, '127.0.0.1', () => {
  console.log(`Zan wasm32 GUI shell: http://localhost:${port}/index.html?wasm=app.wasm  (app dir: ${appDir})`);
});
