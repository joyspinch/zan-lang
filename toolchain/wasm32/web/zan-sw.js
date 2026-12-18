// WebPwa supplies release and files, including the full SHA-256 of each file.
// Never use a global cache match: another application can share this origin.
const scope = self.registration.scope;
const prefix = `zan-web:${encodeURIComponent(scope)}:`;
const current = prefix + release;
const entry = new URL('index.html', scope).href;
const routes = new Map();
const wasm = files.find(([path]) => path === 'app.wasm');
const resources = files.map(([path, digest]) => {
  const url = new URL(path.split('/').map(encodeURIComponent).join('/'), scope);
  const key = url.href;
  if (key !== entry) {
    routes.set(key, key);
    url.searchParams.set('v', digest.slice(0, 16));
    if (path === 'zan-web.js') url.searchParams.set('wasm', wasm[1].slice(0, 16));
    routes.set(url.href, key);
  }
  return {key, digest, url};
});

async function install() {
  if (!resources.length) return; // Returning to a regular static site.
  const existed = await caches.has(current);
  const cache = await caches.open(current);
  try {
    for (const {key, digest, url} of resources) {
      const response = await fetch(url, {cache: 'no-store', redirect: 'error'});
      if (response.status !== 200) throw new Error(`${url}: HTTP ${response.status}`);
      const hash = await crypto.subtle.digest('SHA-256', await response.clone().arrayBuffer());
      const hex = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
      if (hex !== digest) throw new Error(`Inconsistent Zan Web release: ${url}`);
      await cache.put(key, response);
    }
  } catch (error) {
    if (!existed) await caches.delete(current);
    throw error;
  }
}

// Let the browser wait for existing tabs to close before switching releases.
self.addEventListener('install', event => event.waitUntil(install()));
self.addEventListener('activate', event => event.waitUntil((async () => {
  for (const name of await caches.keys()) {
    if (name.startsWith(prefix) && name !== current) await caches.delete(name);
  }
  if (!resources.length) await self.registration.unregister();
  else await self.clients.claim();
})()));

self.addEventListener('fetch', event => {
  const request = event.request;
  if (!resources.length || request.method !== 'GET' || request.headers.has('range')) return;
  const url = request.url.split('#', 1)[0];
  const key = request.mode === 'navigate' && (url === scope || url === entry)
    ? entry : routes.get(url);
  if (!key) return;
  event.respondWith(caches.open(current).then(cache => cache.match(key))
    .catch(() => undefined).then(hit => hit || fetch(request)));
});
