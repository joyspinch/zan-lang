// zan-gui-miniprogram.js — Host-driven, zero-SharedArrayBuffer runtime adapter for:
//   - WeChat Mini-Program (<canvas type="2d"> + WXWebAssembly)
//   - WeChat Mini-Game (wx.createCanvas() + WXWebAssembly)
//   - Douyin Mini-Program (<canvas type="2d"> + tt.WebAssembly)
//   - Douyin Mini-Game (tt.createCanvas() + tt.WebAssembly)
//   - Standard Web Browser (main-thread Canvas 2D fallback without COOP/COEP)
//
// Usage (WeChat Mini-Program page.js):
//   import { startZanMiniProgram } from './zan-gui-miniprogram.js';
//   const app = await startZanMiniProgram({
//     canvas, wasmPath: '/app.wasm.br', width: cssW, height: cssH, dpr: pixelRatio,
//   });
//   // Forward <canvas bindtouchstart="onTS" bindtouchmove="onTM" bindtouchend="onTE" />
//   // to app.onTouchStart(e) / app.onTouchMove(e) / app.onTouchEnd(e), and app.destroy() in onUnload.

import { ZanGuiWorkerRuntime } from './zan-gui-worker.js';
import { renderDrawBatchToCanvas2D } from './zan-gui-canvas2d.js';

const EV = { MOVE: 1, DOWN: 2, UP: 3, KEY_DOWN: 4, KEY_UP: 5, CHAR: 6, RESIZE: 7, CLOSE: 8, BLUR: 9, WHEEL: 13 };
const REC = { FRAME: 1001, DPI: 1002, FOCUS: 1003, VISIBILITY: 1004, CLIPBOARD: 1005, COMPOSITION: 1006, THEME: 1010, TEXT: 1011, HOST_DRIVEN: 1012 };

function detectHostApi() {
  if (typeof wx !== 'undefined' && wx) return wx;
  if (typeof tt !== 'undefined' && tt) return tt;
  return null;
}

async function instantiateWasm(opts, imports) {
  // 1) WeChat Mini-Program / Mini-Game: WXWebAssembly.instantiate('/app.wasm.br', imports)
  if (typeof WXWebAssembly !== 'undefined' && WXWebAssembly && typeof opts.wasmPath === 'string') {
    const res = await WXWebAssembly.instantiate(opts.wasmPath, imports);
    return res.instance || res;
  }
  // 2) Douyin Mini-Program / Mini-Game: tt.WebAssembly.instantiate('/app.wasm.br', imports)
  if (typeof tt !== 'undefined' && tt && tt.WebAssembly && typeof opts.wasmPath === 'string') {
    const res = await tt.WebAssembly.instantiate(opts.wasmPath, imports);
    return res.instance || res;
  }
  // 3) Standard WebAssembly (Browser / Node): ArrayBuffer, Uint8Array, or URL
  let bytes = opts.wasmBytes;
  if (!bytes && typeof opts.wasmPath === 'string' && typeof fetch === 'function') {
    const resp = await fetch(opts.wasmPath);
    if (!resp.ok) throw new Error(`Failed to fetch ${opts.wasmPath}: HTTP ${resp.status}`);
    bytes = await resp.arrayBuffer();
  }
  if (!bytes) throw new Error('startZanMiniProgram requires wasmPath or wasmBytes');
  const res = await WebAssembly.instantiate(bytes, imports);
  return res.instance || res;
}

export async function startZanMiniProgram(opts) {
  const canvas = opts.canvas;
  const customRender = typeof opts.renderDrawBatch === 'function' ? opts.renderDrawBatch : null;
  const ctx = customRender ? null : (opts.ctx || canvas.getContext('2d'));
  const hostApi = opts.hostApi || detectHostApi();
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

  let stopped = false;
  let stepScheduled = false;
  let timerId = null;
  let instance = null;

  const runtime = new ZanGuiWorkerRuntime({
    args: opts.args || ['app.wasm'],
    env: opts.env || {},
    files: opts.files || {},
    post: (msg) => {
      if (msg.t === 'draw_batch') {
        if (customRender) {
          customRender(msg);
        } else {
          renderDrawBatchToCanvas2D(ctx, msg.buf, msg.width || devW, msg.height || devH, {
            fontFamily: opts.fontFamily,
            offscreenCanvas,
          });
        }
        if (opts.onPresent) opts.onPresent(msg);
      } else if (msg.t === 'op') {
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
        } else if (msg.op === 'ime_open' && hostApi && typeof hostApi.showKeyboard === 'function') {
          hostApi.showKeyboard({ defaultValue: '', maxLength: 4096, multiple: false, confirmHold: false, confirmType: 'done' });
        } else if (msg.op === 'close') {
          destroy();
          if (opts.onExit) opts.onExit(0);
        }
      } else if (msg.t === 'download') {
        if (opts.onDownload) opts.onDownload(msg);
      }
    },
  });

  // Seed host-driven non-blocking flag + initial DPI + size + focus BEFORE _start().
  runtime.pushRecord(REC.HOST_DRIVEN, 0, 0, 0, 1);
  runtime.pushRecord(REC.DPI, 0, 0, 0, Math.round(dpr * 100));
  runtime.pushRecord(EV.RESIZE, devW, devH);
  runtime.pushRecord(REC.FOCUS, 0, 0, 0, 1);

  instance = await instantiateWasm(opts, runtime.imports());
  runtime.memory = instance.exports.memory;
  if (typeof instance.exports._start === 'function') {
    try {
      instance.exports._start();
    } catch (err) {
      if (!(err && err.isZanHostYield)) throw err;
    }
  }

  const scheduleStep = (delayMs = 0) => {
    if (stopped || stepScheduled) return;
    stepScheduled = true;
    const run = () => {
      stepScheduled = false;
      timerId = null;
      if (stopped || !instance || typeof instance.exports.zan_gui_step !== 'function') return;
      const nextMs = instance.exports.zan_gui_step();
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
    if (timerId !== null) { clearTimeout(timerId); timerId = null; stepScheduled = false; }
    scheduleStep(0);
  };

  const touchXY = (e) => {
    const t = (e.touches && e.touches[0]) || (e.changedTouches && e.changedTouches[0]) || e;
    const x = t.x !== undefined ? t.x : (t.clientX !== undefined ? t.clientX : 0);
    const y = t.y !== undefined ? t.y : (t.clientY !== undefined ? t.clientY : 0);
    return [Math.round(x * dpr), Math.round(y * dpr)];
  };

  const destroy = () => {
    if (stopped) return;
    stopped = true;
    if (timerId !== null) { clearTimeout(timerId); timerId = null; }
    if (instance && typeof instance.exports.zan_gui_shutdown === 'function') {
      try { instance.exports.zan_gui_shutdown(); } catch (_) {}
    }
  };

  // Start idle/animation heartbeat
  scheduleStep(16);

  return {
    runtime,
    instance,
    pump,
    pushRecord(kind, x = 0, y = 0, button = 0, code = 0, mods = 0, flag = 0, text = '') {
      if (kind === EV.RESIZE && !customRender && canvas && x > 0 && y > 0) {
        devW = x; devH = y;
        if (canvas.width !== devW) canvas.width = devW;
        if (canvas.height !== devH) canvas.height = devH;
      } else if (kind === REC.DPI && code >= 50) {
        dpr = code / 100;
      }
      runtime.pushRecord(kind, x, y, button, code, mods, flag, text);
      pump();
    },
    onTouchStart(e) {
      const [x, y] = touchXY(e);
      runtime.pushRecord(EV.MOVE, x, y);
      runtime.pushRecord(EV.DOWN, x, y, 0);
      pump();
    },
    onTouchMove(e) {
      const [x, y] = touchXY(e);
      runtime.pushRecord(EV.MOVE, x, y);
      pump();
    },
    onTouchEnd(e) {
      const [x, y] = touchXY(e);
      runtime.pushRecord(EV.UP, x, y, 0);
      pump();
    },
    onTouchCancel() {
      runtime.pushRecord(REC.FOCUS, 0, 0, 0, 0);
      pump();
    },
    onPointerDown(xCss, yCss, button = 0, mods = 0) {
      const x = Math.round(xCss * dpr), y = Math.round(yCss * dpr);
      runtime.pushRecord(EV.MOVE, x, y, 0, 0, mods);
      runtime.pushRecord(EV.DOWN, x, y, button, 0, mods);
      pump();
    },
    onPointerMove(xCss, yCss, mods = 0) {
      runtime.pushRecord(EV.MOVE, Math.round(xCss * dpr), Math.round(yCss * dpr), 0, 0, mods);
      pump();
    },
    onPointerUp(xCss, yCss, button = 0, mods = 0) {
      runtime.pushRecord(EV.UP, Math.round(xCss * dpr), Math.round(yCss * dpr), button, 0, mods);
      pump();
    },
    onWheel(xCss, yCss, deltaY, mods = 0) {
      runtime.pushRecord(EV.WHEEL, Math.round(xCss * dpr), Math.round(yCss * dpr), 0, Math.round(deltaY), mods);
      pump();
    },
    onKeyDown(vk, mods = 0) {
      runtime.pushRecord(EV.KEY_DOWN, 0, 0, 0, vk, mods);
      pump();
    },
    onKeyUp(vk, mods = 0) {
      runtime.pushRecord(EV.KEY_UP, 0, 0, 0, vk, mods);
      pump();
    },
    onTextInput(text) {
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
      runtime.pushRecord(REC.DPI, 0, 0, 0, Math.round(dpr * 100));
      runtime.pushRecord(EV.RESIZE, devW, devH);
      pump();
    },
    readFile(path) {
      const node = runtime.fs.lookup(path);
      return node && node.type === 'file' ? node.data.slice(0, node.size) : null;
    },
    writeFile(path, data) {
      const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
      const { parent, name } = runtime.fs.parentOf(path, true);
      parent.children.set(name, { type: 'file', data: bytes.slice(), size: bytes.length, mtime: Date.now() });
    },
    destroy,
  };
}
