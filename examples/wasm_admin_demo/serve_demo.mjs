// Local server for examples/wasm_admin_demo
// Serves dist/ (published Wasm web app) with COOP/COEP headers + high-frequency mock /api/* endpoints.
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
const PRODUCTS = ['Zan 企业版年付授权', '云端构建加速包 (500h)', '定制技术支持工单包', '多端发布插件订阅', '私有化部署节点'];
const STATUSES = ['已支付', '处理中', '已发货', '已完成', '待审核'];

let nextOrderId = 100501;
let totalWrites = 0;
let totalReads = 0;
const orders = [];
const audits = [];

function nowTime() {
  return new Date().toTimeString().slice(0, 8);
}

function makeOrder(id) {
  const prod = PRODUCTS[id % PRODUCTS.length];
  const st = STATUSES[id % STATUSES.length];
  const amt = 1200 + ((id * 379) % 19800);
  return {
    id: `ORD-${id}`,
    product: prod,
    customer: `企业客户 #${(id % 89) + 10}`,
    amount: amt,
    status: st,
    updatedAt: nowTime(),
  };
}

function pushAudit(action, endpoint, detail) {
  audits.unshift(`${nowTime()}|${action}|${endpoint}|${detail}|成功`);
  if (audits.length > 500) audits.length = 500;
}

// 预置 500 条订单供表格虚拟滚动与压测
for (let i = 100500; i >= 100001; i--) {
  orders.push(makeOrder(i));
}
pushAudit('系统初始化', '/api/orders', `预置 ${orders.length} 条订单`);

async function readBody(req) {
  const chunks = [];
  for await (const ch of req) chunks.push(ch);
  return Buffer.concat(chunks).toString('utf8');
}

function isAuthed(req) {
  return req.headers.authorization === `Bearer ${VALID_TOKEN}`;
}

function formatOrderRow(o) {
  return `${o.id}|${o.product}|${o.customer}|¥${o.amount.toLocaleString('en-US')}|${o.status}|${o.updatedAt}`;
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
        pushAudit('登录', '/api/login', 'admin 登录成功');
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end(`${VALID_TOKEN}|超级管理员`);
        return;
      }
    } catch { /* invalid JSON */ }
    pushAudit('登录失败', '/api/login', '凭据无效');
    res.writeHead(401, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('invalid credentials');
    return;
  }

  if (path === '/api/orders' && req.method === 'GET') {
    if (!isAuthed(req)) {
      res.writeHead(401, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('unauthorized');
      return;
    }
    totalReads++;
    const size = Math.min(2000, Math.max(1, Number(url.searchParams.get('size') || 200)));
    const page = Math.max(1, Number(url.searchParams.get('page') || 1));
    const start = (page - 1) * size;
    const slice = orders.slice(start, start + size);
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(slice.map(formatOrderRow).join('\n'));
    return;
  }

  if (path === '/api/orders/batch' && req.method === 'POST') {
    if (!isAuthed(req)) {
      res.writeHead(401, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('unauthorized');
      return;
    }
    const raw = await readBody(req);
    let count = 50;
    try {
      const d = JSON.parse(raw || '{}');
      if (Number(d.count) > 0) count = Math.min(200, Number(d.count));
    } catch { /* default */ }
    for (let i = 0; i < count; i++) {
      orders.unshift(makeOrder(nextOrderId++));
    }
    if (orders.length > 5000) orders.length = 5000;
    totalWrites += count;
    pushAudit('批量写入', '/api/orders/batch', `+${count} 条（总数 ${orders.length}）`);
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(`${count}|${orders.length}`);
    return;
  }

  if (path === '/api/orders/status' && (req.method === 'PUT' || req.method === 'POST')) {
    if (!isAuthed(req)) {
      res.writeHead(401, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('unauthorized');
      return;
    }
    const raw = await readBody(req);
    let limit = 10;
    try {
      const d = JSON.parse(raw || '{}');
      if (Number(d.count) > 0) limit = Math.min(200, Number(d.count));
    } catch { /* default */ }
    const n = Math.min(limit, orders.length);
    const ts = nowTime();
    for (let i = 0; i < n; i++) {
      const curIdx = STATUSES.indexOf(orders[i].status);
      orders[i].status = STATUSES[(curIdx + 1) % STATUSES.length];
      orders[i].updatedAt = ts;
    }
    totalWrites += n;
    pushAudit('状态变更', '/api/orders/status', `更新 ${n} 条订单状态`);
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(`${n}|${orders.length}`);
    return;
  }

  if (path === '/api/stats' && req.method === 'GET') {
    if (!isAuthed(req)) {
      res.writeHead(401, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('unauthorized');
      return;
    }
    totalReads++;
    let sum = 0;
    for (let i = 0; i < Math.min(orders.length, 500); i++) sum += orders[i].amount;
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end([
      `订单总量|${orders.length} 条|实时内存库`,
      `抽样营收 (前500)|¥${sum.toLocaleString('en-US')}|+18.4%`,
      `累计读请求|${totalReads} 次|GET`,
      `累计写记录|${totalWrites} 条|POST/PUT`,
    ].join('\n'));
    return;
  }

  if (path === '/api/audit' && req.method === 'GET') {
    if (!isAuthed(req)) {
      res.writeHead(401, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('unauthorized');
      return;
    }
    totalReads++;
    const limit = Math.min(300, Math.max(1, Number(url.searchParams.get('limit') || 100)));
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(audits.slice(0, limit).join('\n'));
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
  console.log(`Seeded ${orders.length} orders | Test account: admin / zan123`);
});
