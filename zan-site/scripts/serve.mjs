import { siteResponse, catalogResponse } from './worker.mjs';
import { submission } from './submissions.mjs';
import { privateInbox } from './inbox.mjs';
import { Readable } from 'node:stream';
import { locales } from './locales.mjs';
import { createServer } from 'node:http';
import { readFile, realpath, stat, writeFile } from 'node:fs/promises';
import { extname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const preview = process.argv.includes('--preview');
const root = resolve(fileURLToPath(new URL('../../build/zan-site/', import.meta.url)));
const realRoot = await realpath(root);
const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT || 4173);
const contentTypes = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.md': 'text/markdown; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };

function isWithin(base, target) {
  const path = relative(base, target);
  return path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path);
}

let inbox;
if (process.env.ZAN_RELEASE_INBOX) {
  const folder = privateInbox(process.env.ZAN_RELEASE_INBOX);
  if (host!=='127.0.0.1' || isWithin(realRoot,folder) || !(await stat(folder)).isDirectory()) {
    throw Error('Local inbox requires a private directory outside the site and HOST=127.0.0.1');
  }
  let requests = [];
  inbox = {
    allow() {
      requests = requests.filter(time=>time>Date.now()-60000);
      return requests.length<10 && requests.push(Date.now());
    },
    async catalog() { return JSON.parse(await readFile(resolve(root,'api/v1/packages.json'),'utf8')).packages; },
    async save(name,body) {
      try { await writeFile(resolve(folder,name),body,{flag:'wx',mode:0o600}); return true; }
      catch (err) { if (err.code==='EEXIST') return false; throw err; }
    }
  };
}

function httpError(status) { return Object.assign(new Error(), { status }); }

function safePath(requestPath) {
  if (!requestPath || !requestPath.startsWith('/') || requestPath.startsWith('//') || /[\u0000-\u0020\u007f#]/.test(requestPath)) throw httpError(400);
  let pathname;
  try {
    decodeURIComponent(requestPath);
    pathname = decodeURIComponent(requestPath.split('?')[0]);
  } catch { throw httpError(400); }
  if (/[\u0000-\u001f\u007f:]/.test(pathname)) throw httpError(400);
  if (pathname.includes('\\')) throw httpError(403);
  const candidate = resolve(root, `.${pathname}`);
  if (!isWithin(root, candidate)) throw httpError(403);
  return candidate;
}

async function resolveFile(candidate) {
  let target = await realpath(candidate);
  if (!isWithin(realRoot, target)) throw httpError(403);
  let info = await stat(target);
  const directory = info.isDirectory();
  if (directory) {
    target = await realpath(resolve(target, 'index.html'));
    if (!isWithin(realRoot, target)) throw httpError(403);
    info = await stat(target);
  }
  if (!info.isFile()) throw httpError(404);
  return { target, info, directory };
}

const server = createServer(async (request, response) => {
  const sendError = (status, message, headers = {}) => {
    response.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Length': Buffer.byteLength(message), ...headers });
    response.end(request.method === 'HEAD' ? undefined : message);
  };
  try {
    const candidate = safePath(request.url);
    const url = new URL(request.url, `http://${request.headers.host}`);
    if (['/api/v1/submissions','/api/v1/reports'].includes(url.pathname) && ['GET','POST'].includes(request.method)) {
      if (inbox && !['127.0.0.1','localhost'].includes(url.hostname)) throw httpError(403);
      const body = request.method==='POST' ? Readable.toWeb(request) : undefined;
      const result = await submission(new Request(url,{method:request.method,headers:request.headers,body,duplex:'half'}),inbox);
      response.writeHead(result.status,Object.fromEntries(result.headers));
      response.end(await result.text());
      return;
    }
    if (!['GET', 'HEAD'].includes(request.method)) { sendError(405, 'Method not allowed', { Allow: 'GET, HEAD' }); return; }
    const route = siteResponse(url, process.env.ZAN_COUNTRY) ?? await catalogResponse(url, process.env.ZAN_MVC_ORIGIN, request.method);
    if (route) {
      const headers = Object.fromEntries(route.headers);
      for (const name of ['connection','transfer-encoding','content-encoding','content-length']) delete headers[name];
      response.writeHead(route.status, headers);
      response.end(request.method === 'HEAD' ? undefined : await route.text());
      return;
    }
    const { target, info, directory } = await resolveFile(candidate);
    const pathname = request.url.split('?')[0];
    if (directory && !pathname.endsWith('/')) {
      response.writeHead(308, { Location: pathname + '/' + request.url.slice(pathname.length) });
      response.end();
      return;
    }
    const body = request.method === 'HEAD' ? null : await readFile(target);
    response.writeHead(200, { 'Content-Type': contentTypes[extname(target).toLowerCase()] || 'application/octet-stream', 'Content-Length': body ? body.length : info.size, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
    response.end(body);
  } catch (error) {
    const status = error.status || (['ENOENT', 'ENOTDIR', 'ELOOP'].includes(error.code) ? 404 : ['EACCES', 'EPERM'].includes(error.code) ? 403 : 500);
    if (status === 404 && request.headers.accept?.includes('text/html')) {
      const prefix = locales.find(item => item.path && request.url.startsWith(`/${item.path}`))?.path || '';
      const page = await readFile(resolve(root, prefix, '404.html')).catch(() => null);
      if (page) return sendError(404, page, { 'Content-Type': contentTypes['.html'] });
    }
    sendError(status, { 400: 'Bad request', 403: 'Forbidden', 404: 'Not found', 500: 'Internal server error' }[status]);
  }
});

server.listen(port, host, () => {
  const address = server.address();
  console.log(`Zan site ${preview ? 'preview' : 'development'} server running at http://${host.includes(':') ? `[${host}]` : host}:${address.port}`);
});
