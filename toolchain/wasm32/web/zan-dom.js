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
  const {instance} = await WebAssembly.instantiate(bytes, {wasi_snapshot_preview1: wasi});
  app = instance.exports;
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
  if (prop === 'visible' || prop === 'element-visible') el.hidden = !flag;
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

export async function mount(root, bytes) {
  const edited = new WeakSet();
  const remember = e => {
    edited.add(e.target);
    const group = e.target.closest('radio-group');
    if (group) edited.add(group);
  };
  root.addEventListener('input', remember, true);
  let app;
  try {
    app = await instantiate(await bytes);
  } finally {
    root.removeEventListener('input', remember, true);
  }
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
  async function getText(slot, url) {
    let status = 0, body = '';
    try {
      const response = await fetch(url);
      body = await response.text();
      status = response.status;
    } catch {
      // Network/CORS failure or unreadable response. HTTP errors keep their body.
    }
    dispatch(slot, body, status);
    render();
  }
  function render() {
    for (let slot; (slot = app.zan_next()) !== 0;) {
      const ptr = app.zan_read();
      const size = app.zan_length();
      const value = decode.decode(new Uint8Array(app.memory.buffer, ptr, size));
      if (slot < 0) {
        // Even a synchronous fetch failure must complete after this batch.
        Promise.resolve().then(() => getText(slot, value)).catch(console.error);
        continue;
      }
      for (const item of bindings.get(slot) ?? []) {
        if (item.prop === 'items') updateRows(item, app.zan_row(), value);
        else update(item.el, item.prop, value);
      }
    }
  }
  for (const el of root.querySelectorAll('*')) {
    for (const {name, value} of el.attributes) {
      if (!name.startsWith('data-zweb-')) continue;
      const prop = name.slice(10), slot = Number(value);
      if (prop.startsWith('on-')) {
        const type = prop.slice(3);
        const enter = type === 'submit' && el.localName === 'input';
        handlersFor(el, enter ? 'keydown' : type).push(e => {
          if (enter && e.key !== 'Enter') return;
          if (type === 'submit') e.preventDefault();
          const arg = el.getAttribute('data-arg');
          dispatch(slot, arg !== null ? arg : (enter ? valueOf(el) : e.key || valueOf(el)));
        });
      } else {
        if (!bindings.has(slot)) bindings.set(slot, []);
        bindings.get(slot).push({el, prop});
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
      el.addEventListener(type, e => {
        if (e.isComposing) return;
        if ((type === 'input' || type === 'change') && inputs.has(el) &&
            (el.type !== 'radio' || el.checked)) dispatch(inputs.get(el), valueOf(el));
        for (const handle of handlers) handle(e);
        render();
      });
    }
  }
  render();
}

if (typeof document !== 'undefined') {
  const bytes = (async () => {
    const url = new URL('./app.wasm', import.meta.url);
    const version = new URL(import.meta.url).searchParams.get('wasm');
    if (version) url.searchParams.set('v', version);
    const response = await fetch(url);
    if (!response.ok) throw new Error(`app.wasm: HTTP ${response.status}`);
    return response.arrayBuffer();
  })();
  mount(document, bytes).then(() => {
    document.documentElement.dataset.zan = 'ready';
  }).catch(error => {
    document.documentElement.dataset.zan = 'error';
    console.error('Zan Web startup failed', error);
  });
}
