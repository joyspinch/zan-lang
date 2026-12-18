// WebPwa supplies release and files, including the full SHA-256 of each file.
// Never use a global cache match: another application can share this origin.
const scope = self.registration.scope;
const prefix = `zan-web:${encodeURIComponent(scope)}:`;
const current = prefix + release;
const entry = new URL('index.html', scope).href;
const routes = new Map();
const deferred = new Map();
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
  const resource = {key, digest, url};
  if (path.startsWith('modules/')) deferred.set(key, resource);
  return resource;
});

async function verified({url, digest}) {
  const response = await fetch(url, {cache: 'no-store', redirect: 'error'});
  if (response.status !== 200) throw new Error(`${url}: HTTP ${response.status}`);
  const hash = await crypto.subtle.digest('SHA-256', await response.clone().arrayBuffer());
  const hex = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
  if (hex !== digest) throw new Error(`Inconsistent Zan Web release: ${url}`);
  return response;
}

async function install() {
  if (!resources.length) return; // Returning to a regular static site.
  const existed = await caches.has(current);
  const cache = await caches.open(current);
  try {
    for (const resource of resources) {
      if (!deferred.has(resource.key)) await cache.put(resource.key, await verified(resource));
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
  event.respondWith((async () => {
    const cache = await caches.open(current).catch(() => null);
    const hit = cache && await cache.match(key).catch(() => undefined);
    if (hit) return hit;
    if (!deferred.has(key)) return fetch(request);
    // Never fall back to unchecked bytes on a version mismatch. A failed
    // fetch leaves the cache empty so an explicit retry can succeed.
    let response;
    try {
      response = await verified(deferred.get(key));
    } catch (error) {
      // A rejected respondWith promise surfaces as an uncaught page error
      // in WebKit. Report the failure to the component's retry path instead.
      console.warn('Zan Web module unavailable', error);
      return new Response(null, {status: 502, headers: {'Cache-Control': 'no-store'}});
    }
    if (cache) await cache.put(key, response.clone()).catch(() => {});
    return response;
  })());
});
