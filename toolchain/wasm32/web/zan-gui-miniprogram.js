// zan-gui-miniprogram.js — Host-driven, zero-SharedArrayBuffer runtime adapter for:
//   - WeChat Mini-Program (<canvas type="2d"> + WXWebAssembly)
//   - WeChat Mini-Game (wx.createCanvas() + WXWebAssembly)
//   - Douyin Mini-Program (<canvas type="2d"> + tt.WebAssembly)
//   - Douyin Mini-Game (tt.createCanvas() + tt.WebAssembly)
//   - Standard Web Browser (main-thread Canvas 2D / HTML+SVG fallback without COOP/COEP)
//
// Features:
//   - Crash isolation around _start() and zan_gui_step() with onCrash(err, app) and hot restart()
//   - Concurrent async HTTP bridge (fetch + AbortController on Web; wx/tt.request + abort on mini-program)
//   - Persistent KV storage bridge (localStorage/sessionStorage on Web; wx/tt storageSync on mini-program)
//   - Browser URL hash routing bridge (location.hash <-> REC.HASH_CHANGE)
//   - Subpixel wheel accumulation, background visibility hibernation & native mini-game keyboard bridge

import { ZanGuiWorkerRuntime } from './zan-gui-worker.js';
import { renderDrawBatchToCanvas2D } from './zan-gui-canvas2d.js';

const EV = { MOVE: 1, DOWN: 2, UP: 3, KEY_DOWN: 4, KEY_UP: 5, CHAR: 6, RESIZE: 7, CLOSE: 8, BLUR: 9, WHEEL: 13 };
const REC = {
  FRAME: 1001, DPI: 1002, FOCUS: 1003, VISIBILITY: 1004, CLIPBOARD: 1005, COMPOSITION: 1006,
  THEME: 1010, TEXT: 1011, HOST_DRIVEN: 1012,
  HTTP_RESP: 1020, STORAGE_RESP: 1021, HASH_CHANGE: 1022,
};

function detectHostApi() {
  if (typeof wx !== 'undefined' && wx) return wx;
  if (typeof tt !== 'undefined' && tt) return tt;
  return null;
}

function parseHeadersText(raw) {
  const out = {};
  if (!raw) return out;
  for (const line of raw.split(/\r?\n/)) {
    const idx = line.indexOf(':');
    if (idx <= 0) continue;
    const k = line.slice(0, idx).trim();
    const v = line.slice(idx + 1).trim();
    if (k) out[k] = v;
  }
  return out;
}

function normalizeHash(h) {
  if (!h) return '';
  return h.startsWith('#') ? h : '#' + h;
}

async function compileOrLoadWasm(opts, cache) {
  if (typeof WXWebAssembly !== 'undefined' && WXWebAssembly && typeof opts.wasmPath === 'string') {
    return { kind: 'wx', path: opts.wasmPath };
  }
  if (typeof tt !== 'undefined' && tt && tt.WebAssembly && typeof opts.wasmPath === 'string') {
    return { kind: 'tt', path: opts.wasmPath };
  }
  if (cache.module) return { kind: 'module', module: cache.module };
  let bytes = opts.wasmBytes;
  if (!bytes && typeof opts.wasmPath === 'string' && typeof fetch === 'function') {
    const resp = await fetch(opts.wasmPath);
    if (!resp.ok) throw new Error(`Failed to fetch ${opts.wasmPath}: HTTP ${resp.status}`);
    bytes = await resp.arrayBuffer();
  }
  if (!bytes) throw new Error('startZanMiniProgram requires wasmPath or wasmBytes');
  cache.module = await WebAssembly.compile(bytes);
  return { kind: 'module', module: cache.module };
}

async function instantiateFromSource(src, imports) {
  if (src.kind === 'wx') {
    const res = await WXWebAssembly.instantiate(src.path, imports);
    return res.instance || res;
  }
  if (src.kind === 'tt') {
    const res = await tt.WebAssembly.instantiate(src.path, imports);
    return res.instance || res;
  }
  return WebAssembly.instantiate(src.module, imports);
}

export async function startZanMiniProgram(opts) {
  const canvas = opts.canvas;
  const customRender = typeof opts.renderDrawBatch === 'function' ? opts.renderDrawBatch : null;
  const ctx = customRender ? null : (opts.ctx || (canvas ? canvas.getContext('2d') : null));
  const hostApi = opts.hostApi || detectHostApi();
  const fetchFn = opts.fetch || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
  const storagePrefix = opts.storagePrefix
    || ('zan-gui:' + (typeof location !== 'undefined' && location.pathname ? location.pathname : '/') + ':');
  const memLocal = new Map();
  const memSession = new Map();

  let dpr = opts.dpr || (hostApi && hostApi.getSystemInfoSync ? hostApi.getSystemInfoSync().pixelRatio : 1) || 1;
  let cssW = opts.width || (canvas && canvas.width) || 375;
  let cssH = opts.height || (canvas && canvas.height) || 667;
  let devW = Math.max(1, Math.round(cssW * dpr));
  let devH = Math.max(1, Math.round(cssH * dpr));
  if (!customRender && canvas) {
    if (canvas.width !== devW) canvas.width = devW;
    if (canvas.height !== devH) canvas.height = devH;
  }

  const offscreenCanvas = customRender ? null : (opts.offscreenCanvas || (
    hostApi && typeof hostApi.createOffscreenCanvas === 'function'
      ? hostApi.createOffscreenCanvas({ type: '2d', width: 64, height: 64 })
      : (typeof document !== 'undefined' ? document.createElement('canvas') : null)
  ));
  const raf = opts.requestAnimationFrame
    || (canvas && typeof canvas.requestAnimationFrame === 'function' ? (cb) => canvas.requestAnimationFrame(cb) : null)
    || (typeof requestAnimationFrame === 'function' ? (cb) => requestAnimationFrame(cb) : (cb) => setTimeout(() => cb(Date.now()), 16));

  const wasmCache = { module: null };
  const pendingHttp = new Map();
  let stopped = false;
  let crashed = false;
  let stepScheduled = false;
  let timerId = null;
  let runtime = null;
  let instance = null;
  let epoch = 0;
  let wheelRemX = 0, wheelRemY = 0, wheelDirX = 0, wheelDirY = 0;
  let kbActive = false;
  let kbValue = '';

  const resetWheel = () => { wheelRemX = 0; wheelRemY = 0; wheelDirX = 0; wheelDirY = 0; };

  const cancelAllHttp = () => {
    for (const [, entry] of pendingHttp) {
      if (entry.timerId !== null) clearTimeout(entry.timerId);
      try { entry.abort(); } catch (_) {}
    }
    pendingHttp.clear();
  };

  const deliverHttp = (myEpoch, reqId, status, body) => {
    if (myEpoch !== epoch || stopped || crashed || !runtime) return;
    runtime.pushRecord(REC.HTTP_RESP, reqId, 0, 0, status, 0, 0, body || '');
    pump();
  };

  const startHttpRequest = (msg) => {
    const reqId = msg.reqId | 0;
    const timeoutMs = msg.timeoutMs | 0;
    const method = (msg.method || 'GET').toUpperCase();
    const url = msg.url || '';
    const headers = parseHeadersText(msg.headers);
    const body = msg.body || '';
    const myEpoch = epoch;

    if (pendingHttp.has(reqId)) {
      const prev = pendingHttp.get(reqId);
      if (prev.timerId !== null) clearTimeout(prev.timerId);
      try { prev.abort(); } catch (_) {}
      pendingHttp.delete(reqId);
    }

    let settled = false;
    const finish = (status, text) => {
      if (settled) return;
      settled = true;
      const entry = pendingHttp.get(reqId);
      if (entry && entry.timerId !== null) clearTimeout(entry.timerId);
      pendingHttp.delete(reqId);
      deliverHttp(myEpoch, reqId, status, text);
    };

    if (hostApi && typeof hostApi.request === 'function' && !opts.fetch) {
      let timedOut = false;
      let aborted = false;
      const task = hostApi.request({
        url,
        method,
        header: headers,
        data: (method === 'GET' || method === 'HEAD') ? undefined : body,
        timeout: timeoutMs > 0 ? timeoutMs : undefined,
        dataType: 'text',
        responseType: 'text',
        success: (res) => finish(res.statusCode || 200, typeof res.data === 'string' ? res.data : JSON.stringify(res.data ?? '')),
        fail: () => finish(timedOut ? -2 : (aborted ? -1 : 0), ''),
      });
      const entry = {
        timerId: null,
        abort: () => { aborted = true; if (task && typeof task.abort === 'function') task.abort(); },
      };
      if (timeoutMs > 0) {
        entry.timerId = setTimeout(() => { timedOut = true; entry.abort(); finish(-2, ''); }, timeoutMs);
      }
      pendingHttp.set(reqId, entry);
      return;
    }

    if (!fetchFn) {
      Promise.resolve().then(() => finish(0, ''));
      return;
    }

    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    let timedOut = false;
    let cancelled = false;
    const entry = {
      timerId: null,
      abort: () => { cancelled = true; if (ctrl) ctrl.abort(); },
    };
    if (timeoutMs > 0) {
      entry.timerId = setTimeout(() => {
        timedOut = true;
        if (ctrl) ctrl.abort();
        finish(-2, '');
      }, timeoutMs);
    }
    pendingHttp.set(reqId, entry);

    const init = { method, headers };
    if (ctrl) init.signal = ctrl.signal;
    if (method !== 'GET' && method !== 'HEAD' && body.length > 0) init.body = body;

    Promise.resolve().then(() => fetchFn(url, init)).then(async (resp) => {
      const text = typeof resp.text === 'function' ? await resp.text() : '';
      finish(resp.status | 0, text);
    }).catch(() => {
      if (timedOut) finish(-2, '');
      else if (cancelled) finish(-1, '');
      else finish(0, '');
    });
  };

  const cancelHttpRequest = (reqId) => {
    const entry = pendingHttp.get(reqId | 0);
    if (!entry) return;
    if (entry.timerId !== null) clearTimeout(entry.timerId);
    pendingHttp.delete(reqId | 0);
    try { entry.abort(); } catch (_) {}
    deliverHttp(epoch, reqId | 0, -1, '');
  };

  const handleStorageOp = (msg) => {
    const reqId = msg.reqId | 0;
    const isSession = msg.store === 1;
    const action = msg.action | 0;
    const fullKey = storagePrefix + (msg.key || '');
    const myEpoch = epoch;
    let status = 200;
    let value = '';

    try {
      const customStore = opts.storage;
      if (customStore) {
        const bag = isSession ? (customStore.session || customStore) : (customStore.local || customStore);
        if (action === 1) {
          const v = bag.getItem(fullKey);
          if (v === null || v === undefined) status = 404; else value = String(v);
        } else if (action === 2) {
          bag.setItem(fullKey, msg.value || '');
        } else if (action === 3) {
          bag.removeItem(fullKey);
        }
      } else if (!isSession && hostApi && typeof hostApi.getStorageSync === 'function') {
        if (action === 1) {
          const v = hostApi.getStorageSync(fullKey);
          if (v === '' || v === null || v === undefined) {
            const info = typeof hostApi.getStorageInfoSync === 'function' ? hostApi.getStorageInfoSync() : null;
            if (info && Array.isArray(info.keys) && info.keys.includes(fullKey)) value = '';
            else status = 404;
          } else {
            value = String(v);
          }
        } else if (action === 2) {
          hostApi.setStorageSync(fullKey, msg.value || '');
        } else if (action === 3) {
          hostApi.removeStorageSync(fullKey);
        }
      } else {
        const webStore = typeof globalThis !== 'undefined'
          ? (isSession ? globalThis.sessionStorage : globalThis.localStorage)
          : null;
        if (webStore) {
          if (action === 1) {
            const v = webStore.getItem(fullKey);
            if (v === null) status = 404; else value = v;
          } else if (action === 2) {
            webStore.setItem(fullKey, msg.value || '');
          } else if (action === 3) {
            webStore.removeItem(fullKey);
          }
        } else {
          const map = isSession ? memSession : memLocal;
          if (action === 1) {
            if (!map.has(fullKey)) status = 404; else value = map.get(fullKey);
          } else if (action === 2) {
            map.set(fullKey, msg.value || '');
          } else if (action === 3) {
            map.delete(fullKey);
          }
        }
      }
    } catch (e) {
      const name = e && e.name ? String(e.name) : '';
      status = (name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED') ? 507 : 503;
      value = '';
    }

    Promise.resolve().then(() => {
      if (myEpoch !== epoch || stopped || crashed || !runtime) return;
      runtime.pushRecord(REC.STORAGE_RESP, reqId, 0, 0, status, 0, 0, value);
      pump();
    });
  };

  const handleSetHash = (hashText) => {
    const next = normalizeHash(hashText || '');
    if (typeof opts.onSetHash === 'function') {
      opts.onSetHash(next);
    } else if (typeof location !== 'undefined' && location.hash !== next) {
      location.hash = next;
    }
  };

  const handleCrash = (err) => {
    if (crashed) return;
    crashed = true;
    if (timerId !== null) { clearTimeout(timerId); timerId = null; }
    stepScheduled = false;
    cancelAllHttp();
    const error = err instanceof Error ? err : new Error(String(err));
    if (typeof opts.onCrash === 'function') {
      try { opts.onCrash(error, api); } catch (_) {}
    } else if (typeof opts.onExit === 'function') {
      try { opts.onExit(-1, error); } catch (_) {}
    }
  };

  const scheduleStep = (delayMs = 0) => {
    if (stopped || crashed || stepScheduled) return;
    stepScheduled = true;
    const myEpoch = epoch;
    const run = () => {
      stepScheduled = false;
      timerId = null;
      if (myEpoch !== epoch || stopped || crashed || !instance || typeof instance.exports.zan_gui_step !== 'function') return;
      let nextMs;
      try {
        nextMs = instance.exports.zan_gui_step();
      } catch (err) {
        handleCrash(err);
        return;
      }
      if (nextMs < 0) {
        destroy();
        if (opts.onExit) opts.onExit(0);
        return;
      }
      if (nextMs <= 16) scheduleStep(0);
      else scheduleStep(nextMs);
    };
    if (delayMs <= 16) raf(run);
    else timerId = setTimeout(() => raf(run), delayMs);
  };

  const pump = () => {
    if (stopped || crashed) return;
    if (timerId !== null) { clearTimeout(timerId); timerId = null; stepScheduled = false; }
    scheduleStep(0);
  };

  const touchPoint = (t) => {
    const x = t.x !== undefined ? t.x : (t.clientX !== undefined ? t.clientX : 0);
    const y = t.y !== undefined ? t.y : (t.clientY !== undefined ? t.clientY : 0);
    const id = t.identifier !== undefined ? (t.identifier | 0) : (t.pointerId !== undefined ? (t.pointerId | 0) : 0);
    return [Math.round(x * dpr), Math.round(y * dpr), id];
  };
  const changedTouchesOf = (e) => {
    if (e && e.changedTouches && e.changedTouches.length > 0) return e.changedTouches;
    if (e && e.touches && e.touches.length > 0) return e.touches;
    return e ? [e] : [];
  };

  const onHostKeyboardInput = (res) => {
    if (!kbActive || stopped || crashed || !runtime) return;
    const next = res && typeof res.value === 'string' ? res.value : '';
    let common = 0;
    const minLen = Math.min(kbValue.length, next.length);
    while (common < minLen && kbValue.charCodeAt(common) === next.charCodeAt(common)) common++;
    const dels = Array.from(kbValue.slice(common)).length;
    const ins = next.slice(common);
    kbValue = next;
    for (let i = 0; i < dels; i++) runtime.pushRecord(EV.KEY_DOWN, 0, 0, 0, 8, 0);
    if (ins) runtime.pushRecord(REC.TEXT, 0, 0, 0, 0, 0, 0, ins);
    if (dels > 0 || ins) pump();
  };
  const onHostKeyboardConfirm = (res) => {
    if (!kbActive || stopped || crashed || !runtime) return;
    if (res && typeof res.value === 'string' && res.value !== kbValue) onHostKeyboardInput(res);
    runtime.pushRecord(EV.KEY_DOWN, 0, 0, 0, 13, 0);
    pump();
  };
  const onHostKeyboardComplete = () => {
    kbActive = false;
    kbValue = '';
  };
  if (hostApi) {
    if (typeof hostApi.onKeyboardInput === 'function') hostApi.onKeyboardInput(onHostKeyboardInput);
    if (typeof hostApi.onKeyboardConfirm === 'function') hostApi.onKeyboardConfirm(onHostKeyboardConfirm);
    if (typeof hostApi.onKeyboardComplete === 'function') hostApi.onKeyboardComplete(onHostKeyboardComplete);
  }

  const setVisibility = (visible) => {
    if (stopped || crashed || !runtime) return;
    resetWheel();
    runtime.pushRecord(REC.VISIBILITY, 0, 0, 0, visible ? 1 : 0);
    pump();
  };
  const onHostShow = () => setVisibility(true);
  const onHostHide = () => setVisibility(false);
  if (hostApi) {
    if (typeof hostApi.onShow === 'function') hostApi.onShow(onHostShow);
    if (typeof hostApi.onHide === 'function') hostApi.onHide(onHostHide);
  }
  const onDocVisibility = () => {
    if (typeof document !== 'undefined') setVisibility(!document.hidden);
  };
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', onDocVisibility);
  }

  const onBrowserHashChange = () => {
    if (stopped || crashed || !runtime || typeof location === 'undefined') return;
    runtime.pushRecord(REC.HASH_CHANGE, 0, 0, 0, 0, 0, 0, location.hash || '');
    pump();
  };
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('hashchange', onBrowserHashChange);
  }

  const destroy = () => {
    if (stopped) return;
    stopped = true;
    if (timerId !== null) { clearTimeout(timerId); timerId = null; }
    cancelAllHttp();
    if (hostApi) {
      if (typeof hostApi.offKeyboardInput === 'function') hostApi.offKeyboardInput(onHostKeyboardInput);
      if (typeof hostApi.offKeyboardConfirm === 'function') hostApi.offKeyboardConfirm(onHostKeyboardConfirm);
      if (typeof hostApi.offKeyboardComplete === 'function') hostApi.offKeyboardComplete(onHostKeyboardComplete);
      if (typeof hostApi.offShow === 'function') hostApi.offShow(onHostShow);
      if (typeof hostApi.offHide === 'function') hostApi.offHide(onHostHide);
    }
    if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
      document.removeEventListener('visibilitychange', onDocVisibility);
    }
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener('hashchange', onBrowserHashChange);
    }
    if (!crashed && instance && typeof instance.exports.zan_gui_shutdown === 'function') {
      try { instance.exports.zan_gui_shutdown(); } catch (_) {}
    }
  };

  const bootInstance = async () => {
    epoch += 1;
    stopped = false;
    crashed = false;
    stepScheduled = false;
    resetWheel();
    kbActive = false;
    kbValue = '';
    if (timerId !== null) { clearTimeout(timerId); timerId = null; }
    cancelAllHttp();

    runtime = new ZanGuiWorkerRuntime({
      args: opts.args || ['app.wasm'],
      env: opts.env || {},
      files: opts.files || {},
      post: (msg) => {
        if (msg.t === 'draw_batch') {
          if (customRender) {
            customRender(msg);
          } else if (ctx) {
            renderDrawBatchToCanvas2D(ctx, msg.buf, msg.width || devW, msg.height || devH, {
              fontFamily: opts.fontFamily,
              offscreenCanvas,
            });
          }
          if (opts.onPresent) opts.onPresent(msg);
        } else if (msg.t === 'op') {
          if (msg.op === 'http_req') { startHttpRequest(msg); return; }
          if (msg.op === 'http_cancel') { cancelHttpRequest(msg.reqId); return; }
          if (msg.op === 'storage_op') { handleStorageOp(msg); return; }
          if (msg.op === 'set_hash') { handleSetHash(msg.text); return; }
          if (opts.onOp) opts.onOp(msg);
          if (msg.op === 'set_title') {
            if (opts.onTitle) opts.onTitle(msg.text);
            else if (hostApi && typeof hostApi.setNavigationBarTitle === 'function') {
              hostApi.setNavigationBarTitle({ title: msg.text });
            }
          } else if (msg.op === 'clipboard_set') {
            if (hostApi && typeof hostApi.setClipboardData === 'function') {
              hostApi.setClipboardData({ data: msg.text });
            } else if (typeof navigator !== 'undefined' && navigator.clipboard) {
              navigator.clipboard.writeText(msg.text).catch(() => {});
            }
          } else if (msg.op === 'ime_open' && hostApi) {
            if (msg.a) {
              kbActive = true;
              kbValue = '';
              if (typeof hostApi.showKeyboard === 'function') {
                hostApi.showKeyboard({ defaultValue: '', maxLength: 4096, multiple: false, confirmHold: false, confirmType: 'done' });
              }
            } else {
              kbActive = false;
              kbValue = '';
              if (typeof hostApi.hideKeyboard === 'function') {
                hostApi.hideKeyboard();
              }
            }
          } else if (msg.op === 'close') {
            destroy();
            if (opts.onExit) opts.onExit(0);
          }
        } else if (msg.t === 'download') {
          if (opts.onDownload) opts.onDownload(msg);
        }
      },
    });

    // Seed host-driven non-blocking flag + initial DPI + refresh rate + size + focus + current hash BEFORE _start().
    runtime.pushRecord(REC.HOST_DRIVEN, 0, 0, 0, 1);
    runtime.pushRecord(REC.DPI, 0, 0, 0, Math.round(dpr * 100));
    if (opts.refreshRateHz >= 30 && opts.refreshRateHz <= 480) {
      runtime.pushRecord(REC.FRAME, 0, 0, 0, Math.round(opts.refreshRateHz * 100));
    }
    runtime.pushRecord(EV.RESIZE, devW, devH);
    runtime.pushRecord(REC.FOCUS, 0, 0, 0, 1);
    const initialHash = typeof opts.initialHash === 'string'
      ? opts.initialHash
      : (typeof location !== 'undefined' && location.hash ? location.hash : '');
    if (initialHash) {
      runtime.pushRecord(REC.HASH_CHANGE, 0, 0, 0, 0, 0, 0, initialHash);
    }

    const src = await compileOrLoadWasm(opts, wasmCache);
    instance = await instantiateFromSource(src, runtime.imports());
    runtime.memory = instance.exports.memory;
    api.runtime = runtime;
    api.instance = instance;

    if (typeof instance.exports._start === 'function') {
      try {
        instance.exports._start();
      } catch (err) {
        if (!(err && err.isZanHostYield)) {
          handleCrash(err);
          return;
        }
      }
    }
    if (!crashed && !stopped) {
      scheduleStep(16);
    }
  };

  const api = {
    runtime: null,
    instance: null,
    pump,
    isCrashed() { return crashed; },
    cancelAllHttp,
    onShow() { setVisibility(true); },
    onHide() { setVisibility(false); },
    async restart() {
      if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
        window.removeEventListener('hashchange', onBrowserHashChange);
        window.addEventListener('hashchange', onBrowserHashChange);
      }
      await bootInstance();
    },
    pushRecord(kind, x = 0, y = 0, button = 0, code = 0, mods = 0, flag = 0, text = '') {
      if (stopped || crashed || !runtime) return;
      if (kind === EV.RESIZE && !customRender && canvas && x > 0 && y > 0) {
        devW = x; devH = y;
        if (canvas.width !== devW) canvas.width = devW;
        if (canvas.height !== devH) canvas.height = devH;
      } else if (kind === REC.DPI && code >= 50) {
        dpr = code / 100;
      } else if (kind === EV.BLUR || (kind === REC.FOCUS && code === 0)) {
        resetWheel();
      }
      runtime.pushRecord(kind, x, y, button, code, mods, flag, text);
      pump();
    },
    onTouchStart(e) {
      if (stopped || crashed || !runtime) return;
      const list = changedTouchesOf(e);
      for (let i = 0; i < list.length; i++) {
        const [x, y, id] = touchPoint(list[i]);
        runtime.pushRecord(EV.DOWN, x, y, 0, id, 0, 1);
      }
      if (list.length > 0) pump();
    },
    onTouchMove(e) {
      if (stopped || crashed || !runtime) return;
      const list = changedTouchesOf(e);
      for (let i = 0; i < list.length; i++) {
        const [x, y, id] = touchPoint(list[i]);
        runtime.pushRecord(EV.MOVE, x, y, 0, id, 0, 1);
      }
      if (list.length > 0) pump();
    },
    onTouchEnd(e) {
      if (stopped || crashed || !runtime) return;
      const list = changedTouchesOf(e);
      for (let i = 0; i < list.length; i++) {
        const [x, y, id] = touchPoint(list[i]);
        runtime.pushRecord(EV.UP, x, y, 0, id, 0, 1);
      }
      if (list.length > 0) pump();
    },
    onTouchCancel(e) {
      if (stopped || crashed || !runtime) return;
      const list = changedTouchesOf(e);
      if (list.length > 0) {
        for (let i = 0; i < list.length; i++) {
          const [x, y, id] = touchPoint(list[i]);
          runtime.pushRecord(EV.UP, x, y, 0, id, 0, 2);
        }
      } else {
        runtime.pushRecord(EV.UP, 0, 0, 0, 0, 0, 2);
      }
      pump();
    },
    onPointerDown(xCss, yCss, button = 0, mods = 0) {
      if (stopped || crashed || !runtime) return;
      const x = Math.round(xCss * dpr), y = Math.round(yCss * dpr);
      runtime.pushRecord(EV.MOVE, x, y, 0, 0, mods);
      runtime.pushRecord(EV.DOWN, x, y, button, 0, mods);
      pump();
    },
    onPointerMove(xCss, yCss, mods = 0) {
      if (stopped || crashed || !runtime) return;
      runtime.pushRecord(EV.MOVE, Math.round(xCss * dpr), Math.round(yCss * dpr), 0, 0, mods);
      pump();
    },
    onPointerUp(xCss, yCss, button = 0, mods = 0) {
      if (stopped || crashed || !runtime) return;
      runtime.pushRecord(EV.UP, Math.round(xCss * dpr), Math.round(yCss * dpr), button, 0, mods);
      pump();
    },
    onWheel(xCss, yCss, deltaY, mods = 0, deltaX = 0) {
      if (stopped || crashed || !runtime) return;
      const x = Math.round(xCss * dpr), y = Math.round(yCss * dpr);
      let pushed = false;
      if (deltaY) {
        const rawY = deltaY * dpr;
        const dirY = rawY > 0 ? 1 : -1;
        if (wheelDirY !== 0 && wheelDirY !== dirY) wheelRemY = 0;
        wheelDirY = dirY;
        wheelRemY += rawY;
        const dy = Math.round(wheelRemY) | 0;
        if (dy !== 0) {
          wheelRemY -= dy;
          runtime.pushRecord(EV.WHEEL, x, y, 0, dy, mods);
          pushed = true;
        }
      }
      if (deltaX) {
        const rawX = deltaX * dpr;
        const dirX = rawX > 0 ? 1 : -1;
        if (wheelDirX !== 0 && wheelDirX !== dirX) wheelRemX = 0;
        wheelDirX = dirX;
        wheelRemX += rawX;
        const dx = Math.round(wheelRemX) | 0;
        if (dx !== 0) {
          wheelRemX -= dx;
          runtime.pushRecord(EV.WHEEL, x, y, 1, dx, mods);
          pushed = true;
        }
      }
      if (pushed) pump();
    },
    onKeyDown(vk, mods = 0) {
      if (stopped || crashed || !runtime) return;
      runtime.pushRecord(EV.KEY_DOWN, 0, 0, 0, vk, mods);
      pump();
    },
    onKeyUp(vk, mods = 0) {
      if (stopped || crashed || !runtime) return;
      runtime.pushRecord(EV.KEY_UP, 0, 0, 0, vk, mods);
      pump();
    },
    onTextInput(text) {
      if (stopped || crashed || !runtime) return;
      if (text) { runtime.pushRecord(REC.TEXT, 0, 0, 0, 0, 0, 0, text); pump(); }
    },
    onResize(newCssW, newCssH, newDpr = dpr) {
      cssW = newCssW; cssH = newCssH; dpr = newDpr;
      devW = Math.max(1, Math.round(cssW * dpr));
      devH = Math.max(1, Math.round(cssH * dpr));
      if (!customRender && canvas) {
        if (canvas.width !== devW) canvas.width = devW;
        if (canvas.height !== devH) canvas.height = devH;
      }
      if (stopped || crashed || !runtime) return;
      runtime.pushRecord(REC.DPI, 0, 0, 0, Math.round(dpr * 100));
      runtime.pushRecord(EV.RESIZE, devW, devH);
      pump();
    },
    readFile(path) {
      if (!runtime) return null;
      const node = runtime.fs.lookup(path);
      return node && node.type === 'file' ? node.data.slice(0, node.size) : null;
    },
    writeFile(path, data) {
      if (!runtime) return;
      const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
      const { parent, name } = runtime.fs.parentOf(path, true);
      parent.children.set(name, { type: 'file', data: bytes.slice(), size: bytes.length, mtime: Date.now() });
    },
    destroy,
  };

  await bootInstance();
  return api;
}
