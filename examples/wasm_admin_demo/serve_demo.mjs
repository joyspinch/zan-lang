// Local server for examples/wasm_admin_demo
// Serves dist/ (published Wasm web app) with COOP/COEP headers + mock /api/* endpoints.
// Usage: node examples/wasm_admin_demo/serve_demo.mjs [port]
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { dirname, extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const demoDir = dirname(fileURLToPath(import.meta.url));
const distDir = resolve(demoDir, 'dist');
const shellDir = resolve(demoDir, '../../toolchain/wasm32/web');
const port = Number(process.argv[2] || 8088);

const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.wasm': 'application/wasm',
  '.gz': 'application/gzip',
  '.json': 'application/json; charset=utf-8',
  '.ttf': 'font/ttf',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

const VALID_TOKEN = 'tok_zan_admin_2027';

async function readBody(req) {
  const chunks = [];
  for await (const ch of req) chunks.push(ch);
  return Buffer.concat(chunks).toString('utf8');
}

async function pickStatic(rel) {
  for (const root of [distDir, shellDir]) {
    const p = normalize(join(root, rel));
    if (!p.startsWith(root)) continue;
    try {
      if ((await stat(p)).isFile()) return p;
    } catch { /* try next root */ }
  }
  return null;
}

createServer(async (req, res) => {
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
  res.setHeader('Cache-Control', 'no-store');

  const url = new URL(req.url, `http://127.0.0.1:${port}`);
  const path = url.pathname;

  if (path === '/api/login' && req.method === 'POST') {
    const raw = await readBody(req);
    try {
      const data = JSON.parse(raw || '{}');
      if (data.username === 'admin' && data.password === 'zan123') {
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end(`${VALID_TOKEN}|超级管理员`);
        return;
      }
    } catch { /* invalid JSON */ }
    res.writeHead(401, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('invalid credentials');
    return;
  }

  if (path === '/api/orders' && req.method === 'GET') {
    if (req.headers.authorization !== `Bearer ${VALID_TOKEN}`) {
      res.writeHead(401, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('unauthorized');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end([
      'ORD-202701|Zan 企业版年付授权|¥12,800|已支付',
      'ORD-202702|云端构建加速包 (500h)|¥3,600|处理中',
      'ORD-202703|定制技术支持工单包|¥8,000|已支付',
      'ORD-202704|多端发布插件订阅|¥1,290|已发货',
    ].join('\n'));
    return;
  }

  if (path === '/api/stats' && req.method === 'GET') {
    if (req.headers.authorization !== `Bearer ${VALID_TOKEN}`) {
      res.writeHead(401, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('unauthorized');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end([
      '今日营收|¥25,690|+18.4%',
      '活跃管理员|12 人|+3',
      '待处理工单|4 项|-2',
    ].join('\n'));
    return;
  }

  const rel = decodeURIComponent(path).replace(/^\/+/, '') || 'index.html';
  const file = await pickStatic(rel);
  if (!file) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('not found');
    return;
  }
  res.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream' });
  res.end(await readFile(file));
}).listen(port, '127.0.0.1', () => {
  console.log(`Zan Admin Wasm Demo: http://127.0.0.1:${port}/index.html?wasm=app.wasm`);
  console.log(`Test account: admin / zan123`);
});
