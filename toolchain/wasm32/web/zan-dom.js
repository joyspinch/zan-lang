// Single-threaded browser host for the Zan Web reactor. No worker, shared
// memory or cross-origin isolation. A failed boot leaves the static DOM intact.
const decode = new TextDecoder();
const encode = new TextEncoder();

async function instantiate(bytes) {
  let app;
  const view = () => new DataView(app.memory.buffer);
  const empty = (count, size) => {
    view().setUint32(count, 0, true);
    view().setUint32(size, 0, true);
    return 0;
  };
  // wasi-libc probes for preopened descriptors during initialization. There
  // is no filesystem. Unknown imports fail to link instead of feigning success.
  const badFd = () => 8;
  const wasi = {
    // Async handlers yield to the browser via the cooperative idle hook.
    // WASI libc may link its blocking sleep path, which must never run here.
    sched_yield: () => 0,
    poll_oneoff() { throw new Error('Blocking WASI waits are unavailable in a browser'); },
    args_sizes_get: empty, args_get: () => 0,
    environ_sizes_get: empty, environ_get: () => 0,
    fd_prestat_get: badFd, fd_prestat_dir_name: badFd, fd_close: badFd,
    fd_read: badFd, fd_seek: badFd, fd_fdstat_set_flags: badFd, path_open: badFd,
    fd_fdstat_get(fd, ptr) {
      if (fd > 2) return 8;
      new Uint8Array(app.memory.buffer, ptr, 24).fill(0);
      view().setUint8(ptr, 2); // character device
      return 0;
    },
    fd_write(fd, iov, count, written) {
      if (fd !== 1 && fd !== 2) return 8;
      const data = view();
      let size = 0, text = '';
      const decoder = new TextDecoder();
      for (let i = 0; i < count; ++i, iov += 8) {
        const len = data.getUint32(iov + 4, true);
        text += decoder.decode(new Uint8Array(data.buffer, data.getUint32(iov, true), len), {stream: true});
        size += len;
      }
      (fd === 2 ? console.error : console.log)(text + decoder.decode());
      data.setUint32(written, size, true);
      return 0;
    },
    clock_time_get(id, precision, ptr) {
      const ms = id === 1 ? performance.now() : Date.now();
      view().setBigUint64(ptr, BigInt(Math.trunc(ms * 1e6)), true);
      return 0;
    },
    random_get(ptr, size) {
      for (let i = 0; i < size; i += 65536) {
        crypto.getRandomValues(new Uint8Array(app.memory.buffer, ptr + i, Math.min(size - i, 65536)));
      }
      return 0;
    },
    proc_exit(code) { throw new Error(`Zan exited with status ${code}`); },
  };
  const imports = {wasi_snapshot_preview1: wasi};
  if (typeof webCanvas === 'function') {
    // Offscreen controls may probe for fonts. No host filesystem is mounted.
    wasi.fd_readdir = wasi.path_filestat_get = wasi.path_readlink = badFd;
  }
  // Decide before consuming the body. Generic static hosts often send
  // octet-stream. A real compile/link error must not cause a second startup.
  const response = typeof bytes.arrayBuffer === 'function';
  const stream = response && typeof WebAssembly.instantiateStreaming === 'function' &&
    bytes.headers.get('content-type')?.toLowerCase() === 'application/wasm';
  const result = stream
    ? await WebAssembly.instantiateStreaming(bytes, imports)
    : await WebAssembly.instantiate(response ? await bytes.arrayBuffer() : bytes, imports);
  app = (result.instance || result).exports;
  // Initialize once per instance, after WASI callbacks can access its memory.
  app.__wasm_call_ctors();
  const code = app.main(0, 0);
  if (code !== 0 || app.zan_length() === -2) throw new Error('Zan Main did not show a Form');
  return app;
}

function valueOf(el) {
  if (el.localName === 'radio-group') return el.querySelector('input:checked')?.value ?? '';
  if (el.type === 'checkbox') return String(el.checked);
  return 'value' in el ? el.value : el.textContent;
}

function update(el, prop, value) {
  const flag = value.toLowerCase() === 'true';
  if (prop.startsWith('param-')) el.setAttribute(prop, value);
  else if (prop === 'visible' || prop === 'element-visible') el.hidden = !flag;
  else if (prop === 'disabled' || prop === 'checked') el[prop] = flag;
  else if (prop === 'class') el.setAttribute('class', value);
  else if (prop === 'text') el.textContent = value;
  else if (el.localName === 'radio-group') {
    for (const option of el.querySelectorAll('input')) option.checked = option.value === value;
  } else if (el.type === 'checkbox') el.checked = flag;
  else if (el.type === 'radio') el.checked = el.value === value;
  else if ('value' in el) {
    if (el.value !== value) el.value = value;
  } else el.textContent = value;
}

function updateRows(item, row, value) {
  const {el} = item;
  if (row < 0) {
    if (!item.initialized) {
      el.textContent = '';
      item.initialized = true;
    }
    while (el.children.length > Number(value)) el.lastElementChild.remove();
    return;
  }
  let li = el.children[row];
  if (!li) {
    li = el.ownerDocument.createElement('li');
    el.appendChild(li);
  }
  li.textContent = value;
}

function apply(item, value) {
  if (item.prop !== 'if') return update(item.el, item.prop, value);
  if (!item.anchor) item.anchor = item.el.ownerDocument.createComment('if');
  if (value.toLowerCase() === 'true') item.anchor.replaceWith(item.el);
  else item.el.replaceWith(item.anchor);
}

// Keep a stable DOM subtree and event handlers for each key. Reorder after the
// whole batch, since a swap can transiently put the same key at two indices.
function repeat(template, invoke) {
  const nodes = new Map(), order = [];
  let current, dirty = false;
  function create(key) {
    const content = template.content;
    if (content.childElementCount !== 1) throw new Error('A row template needs one root element');
    const root = content.firstElementChild.cloneNode(true);
    const cells = [];
    const row = {root, cells, node: root};
    for (const el of [root, ...root.querySelectorAll('*')]) {
      for (const {name, value} of el.attributes) {
        if (name.startsWith('data-zweb-cell-')) {
          const prop = name.slice(15);
          const cell = {el, prop};
          if (prop === 'if' && el === root) cell.row = row;
          cells[Number(value)] = cell;
        } else if (name.startsWith('data-zweb-on-')) {
          const type = name.slice(13);
          el.addEventListener(type, e => {
            if (e.isComposing) return;
            if (type === 'submit') e.preventDefault();
            invoke(Number(value), type === 'message' ? e.detail : el.getAttribute('data-arg') ?? key);
          });
        }
      }
    }
    return row;
  }
  return {
    change(code, value) {
      if (code === -1) {
        order.length = Number(value);
        dirty = true;
      } else if (code < -1) {
        const index = -2 - code;
        if (!nodes.has(value)) nodes.set(value, create(value));
        current = nodes.get(value);
        if (order[index] !== value) dirty = true;
        order[index] = value;
      } else {
        const cell = current.cells[code];
        if (cell.row) {
          if (!cell.anchor) cell.anchor = template.ownerDocument.createComment('if');
          const node = value.toLowerCase() === 'true' ? current.root : cell.anchor;
          if (node !== current.node) {
            current.node.replaceWith(node);
            current.node = node;
          }
        } else apply(cell, value);
      }
    },
    finish() {
      if (!dirty) return;
      dirty = false;
      const live = new Set(order);
      for (const [key, row] of nodes) {
        if (!live.has(key)) { row.node.remove(); nodes.delete(key); }
      }
      let before = template;
      for (let i = order.length - 1; i >= 0; --i) {
        const {node} = nodes.get(order[i]);
        if (node.nextSibling !== before) before.parentNode.insertBefore(node, before);
        before = node;
      }
    },
  };
}

function requests(complete, scope) {
  const pending = new Map();
  scope?.cleanup.push(() => {
    for (const item of pending.values()) {
      clearTimeout(item.timer);
      item.controller.abort();
    }
    pending.clear();
  });
  function finish(slot, status, body) {
    const request = pending.get(slot);
    if (!request) return;
    pending.delete(slot);
    clearTimeout(request.timer);
    if (status < 0) request.controller.abort();
    complete(slot, body, status);
  }
  async function send(slot, url, request) {
    let status = 0, body = '';
    try {
      const {method, headers, controller} = request;
      const response = await fetch(url, {method, headers, signal: controller.signal, body: request.body});
      body = await response.text();
      status = response.status;
    } catch {
      // HTTP errors keep their status and text. CORS/network errors return 0.
    }
    finish(slot, status, body);
  }
  return (slot, code, value) => {
    if (code === -2) {
      // Complete outside the current WASM batch, even for a same-turn cancel.
      queueMicrotask(() => finish(slot, -1, ''));
      return;
    }
    if (!pending.has(slot)) pending.set(slot, {method: 'GET', headers: [], controller: new AbortController()});
    const request = pending.get(slot);
    if (code === -3) request.name = value;
    if (code === -4) request.headers.push([request.name, value]);
    if (code === -5) request.method = value;
    if (code === -6) request.body = value;
    if (code === -7) request.timeout = Number(value);
    if (code === -1) {
      if (request.timeout) request.timer = setTimeout(() => finish(slot, -2, ''), request.timeout);
      Promise.resolve().then(() => send(slot, value, request)).catch(console.error);
    }
  };
}

// Keep independent deployments on the same origin separate. Never probe a
// storage getter at boot: privacy policies can make even the getter throw.
function storage(view, complete, scope) {
  const values = new Map();
  let database;
  scope?.cleanup.push(() => database?.then(db => db.close(), () => {}));
  function open(name) {
    if (database) return database;
    database = new Promise((resolve, reject) => {
      const request = view.indexedDB.open(name, 1);
      let expired = false;
      const fail = () => {
        expired = true;
        clearTimeout(timer);
        reject(request.readyState === 'done' ? request.error : null);
      };
      const timer = setTimeout(fail, 5000);
      request.onerror = request.onblocked = fail;
      request.onupgradeneeded = () => {
        if (expired) request.transaction.abort();
        else request.result.createObjectStore('items');
      };
      request.onsuccess = () => {
        clearTimeout(timer);
        const db = request.result;
        if (expired) { db.close(); return; }
        db.onclose = db.onversionchange = () => { database = undefined; db.close(); };
        resolve(db);
      };
    }).catch(error => { database = undefined; throw error; });
    return database;
  }
  async function indexed(name, key, value, remove) {
    const db = await open(name);
    const read = !remove && value === undefined;
    return new Promise((resolve, reject) => {
      const tx = db.transaction('items', read ? 'readonly' : 'readwrite');
      const items = tx.objectStore('items');
      const request = read ? items.get(key) : remove ? items.delete(key) : items.put(value, key);
      // A successful request can still be rolled back at transaction commit.
      tx.oncomplete = () => resolve(read ? request.result : '');
      tx.onabort = () => reject(tx.error);
    });
  }
  async function run(slot, code, key, value) {
    let status = 200, result = '';
    try {
      const path = view.location.pathname;
      const prefix = 'zan-web:' + path.slice(0, path.lastIndexOf('/') + 1) + ':';
      const remove = code <= -14;
      const area = (remove ? -14 : -11) - code;
      if (area === 2) result = await indexed(prefix + 'v1', key, value, remove);
      else {
        const store = area === 0 ? view.localStorage : view.sessionStorage;
        if (remove) store.removeItem(prefix + key);
        else if (value === undefined) result = store.getItem(prefix + key);
        else store.setItem(prefix + key, value);
      }
      if (result == null) status = 404;
      else if (typeof result !== 'string') status = 422;
    } catch (error) {
      status = error?.name === 'QuotaExceededError' ? 507 : 503;
    }
    complete(slot, status === 200 ? result : '', status);
  }
  return (slot, code, text) => {
    if (code === -10) { values.set(slot, text); return; }
    const value = values.get(slot);
    values.delete(slot);
    // Return control to WASM only after its current change batch is drained.
    queueMicrotask(() => run(slot, code, text, value).catch(console.error));
  };
}

function routePath(route) {
  const path = route.split('?', 1)[0];
  try { return decodeURI(path); } catch { return path; }
}

function router(view, panels, links, notify) {
  let previous;
  function sync() {
    const hash = view.location.hash;
    const route = hash.startsWith('#/') ? hash.slice(1) : '/';
    if (route === previous) return;
    previous = route;
    const path = routePath(route);
    const active = panels.has(path) ? path : '*';
    for (const [key, elements] of panels) {
      for (const el of elements) el.toggleAttribute('data-zweb-inactive', key !== active);
    }
    for (const [el, key] of links) {
      if (key === path) el.setAttribute('aria-current', 'page');
      else el.removeAttribute('aria-current');
    }
    notify(route);
  }
  view.addEventListener('hashchange', sync);
  sync();
}

export async function mount(root, bytes, scope) {
  const edited = new WeakSet();
  const remember = e => {
    edited.add(e.target);
    const group = e.target.closest('radio-group');
    if (group) edited.add(group);
  };
  root.addEventListener('input', remember, true);
  let app;
  try {
    const source = await bytes;
    if (scope?.dead) return;
    app = await instantiate(source);
  } finally {
    root.removeEventListener('input', remember, true);
  }
  if (scope?.dead) return;
  const view = root.defaultView || root.ownerDocument?.defaultView;
  const bindings = new Map();
  const inputs = new Map();
  const events = new Map();
  const handlersFor = (el, type) => {
    if (!events.has(el)) events.set(el, new Map());
    const listeners = events.get(el);
    if (!listeners.has(type)) listeners.set(type, []);
    return listeners.get(type);
  };
  const dispatch = (slot, text, status = 0) => {
    const data = encode.encode(text);
    if (data.length) {
      const ptr = app.zan_buffer(data.length);
      if (!ptr) throw new Error('Zan input buffer allocation failed');
      new Uint8Array(app.memory.buffer, ptr, data.length).set(data);
    }
    app.zan_dispatch(slot, data.length, status);
  };
  const invoke = (slot, text, status) => {
    if (scope?.dead) return;
    dispatch(slot, text, status);
    render();
  };
  const request = requests(invoke, scope);
  const store = storage(view, invoke, scope);
  const repeats = new Map();
  const panels = new Map(), links = new Map();
  let onRoute = false;
  let timer;
  function render() {
    if (scope?.dead) return;
    clearTimeout(timer);
    for (let slot; (slot = app.zan_next()) !== 0;) {
      const ptr = app.zan_read();
      const size = app.zan_length();
      const value = decode.decode(new Uint8Array(app.memory.buffer, ptr, size));
      if (slot < 0) {
        const code = app.zan_row();
        if (code === -8) timer = setTimeout(render, Math.min(Number(value), 2147483647));
        else if (code === -9) view.location.hash = '#' + value;
        else if (code === -17) scope?.emit(value);
        else if (code <= -10 && code >= -16) store(slot, code, value);
        else request(slot, code, value);
        continue;
      }
      if (repeats.has(slot)) {
        repeats.get(slot).change(app.zan_row(), value);
        continue;
      }
      for (const item of bindings.get(slot) ?? []) {
        if (item.prop === 'items') updateRows(item, app.zan_row(), value);
        else if (item.surface) item.surface();
        else apply(item, value);
      }
    }
    for (const rows of repeats.values()) rows.finish();
  }
  for (const el of root.querySelectorAll('*')) {
    for (const {name, value} of el.attributes) {
      if (el.localName === 'a' && name === 'href' && value.startsWith('#/')) {
        links.set(el, routePath(value.slice(1)));
      }
      if (!name.startsWith('data-zweb-')) continue;
      const prop = name.slice(10), slot = Number(value);
      if (prop === 'routing') {
        onRoute = true;
      } else if (prop === 'route') {
        const path = routePath(value);
        if (!panels.has(path)) panels.set(path, []);
        panels.get(path).push(el);
      } else if (prop === 'repeat') {
        repeats.set(slot, repeat(el, invoke));
      } else if (prop.startsWith('on-')) {
        const type = prop.slice(3);
        const enter = type === 'submit' && el.localName === 'input';
        handlersFor(el, enter ? 'keydown' : type).push(e => {
          if (enter && e.key !== 'Enter') return;
          if (type === 'submit') e.preventDefault();
          const arg = el.getAttribute('data-arg');
          dispatch(slot, type === 'message' ? e.detail : arg !== null ? arg : (enter ? valueOf(el) : e.key || valueOf(el)));
        });
      } else {
        if (!bindings.has(slot)) bindings.set(slot, []);
        const item = {el, prop};
        if (prop === 'surface' && typeof webCanvas === 'function') item.surface = webCanvas(el, slot, app, scope);
        bindings.get(slot).push(item);
        if (prop === 'bind' || (prop === 'element' && 'value' in el && !inputs.has(el))) {
          inputs.set(el, slot);
        }
      }
    }
  }
  // Preserve edits made during download. Never reset the caret on unchanged
  // values, and defer IME composition until the final input event.
  for (const [el, slot] of inputs) {
    // Browsers synthesize values for e.g. ranges even when defaultValue is
    // empty. Only text controls can use this comparison before module load.
    if (edited.has(el) || (el.type === 'checkbox' && el.checked !== el.defaultChecked) ||
        (['text', 'email', 'search', 'tel', 'url', 'password', 'textarea'].includes(el.type) &&
         el.value !== el.defaultValue)) {
      dispatch(slot, valueOf(el));
    }
    handlersFor(el, 'input');
    handlersFor(el, 'change');
  }
  for (const [el, listeners] of events) {
    for (const [type, handlers] of listeners) {
      const listen = e => {
        if (e.isComposing) return;
        if ((type === 'input' || type === 'change') && inputs.has(el) &&
            (el.type !== 'radio' || el.checked)) dispatch(inputs.get(el), valueOf(el));
        for (const handle of handlers) handle(e);
        render();
      };
      el.addEventListener(type, listen);
      scope?.cleanup.push(() => el.removeEventListener(type, listen));
    }
  }
  if (scope) {
    scope.cleanup.push(() => clearTimeout(timer));
    scope.attach(dispatch, render);
  } else if (onRoute || panels.size) {
    router(view, panels, links, route => {
      if (onRoute) dispatch(0, route);
      render();
    });
  } else render();
}

if (typeof document !== 'undefined') {
  const bytes = (async () => {
    const url = new URL('./app.wasm', import.meta.url);
    const version = new URL(import.meta.url).searchParams.get('wasm');
    if (version) url.searchParams.set('v', version);
    const response = await fetch(url);
    if (!response.ok) throw new Error(`app.wasm: HTTP ${response.status}`);
    return response;
  })();
  mount(document, bytes).then(() => {
    if (typeof registerWebComponents === 'function') registerWebComponents(document);
    document.documentElement.dataset.zan = 'ready';
  }).catch(error => {
    document.documentElement.dataset.zan = 'error';
    console.error('Zan Web startup failed', error);
  });
}
