// Recording WebGL2 stand-in for the headless wasm32 GUI tests (no GPU in node). Installs
// globalThis.zanWebGlCanvasFactory, the test hook zan-gui-worker.js uses instead of
// OffscreenCanvas. Every GL call is counted; queries return plausible values (shaders compile,
// programs link, framebuffers are complete). It checks the command stream, the wasm-side entry
// points and the backend's control flow — not pixels: those need a real browser.
//
// mode 'webgl2' (default): a working context.  mode 'none': getContext('webgl2') returns null.
export function installWebGlMock(scope, mode = 'webgl2') {
  const calls = Object.create(null);
  const state = { calls, programs: 0, links: 0, textures: 0, uploads: 0, bitmaps: 0, lastBitmap: null, errors: [] };
  let nextObj = 1;
  const params = { 0x0D33: 8192, 0x8D57: 4, 0x1F00: 'mock', 0x1F01: 'mock renderer', 0x1F02: 'WebGL 2.0 (mock)', 0x0BA2: new Int32Array([0, 0, 1, 1]) };
  function makeContext(canvas) {
    const impl = {
      canvas,
      isContextLost: () => false,
      getExtension: () => null,
      getSupportedExtensions: () => [],
      getParameter: (p) => (p in params ? params[p] : 0),
      getError: () => 0,
      checkFramebufferStatus: () => 0x8CD5,
      createShader: () => ({ id: nextObj++, kind: 'shader' }),
      createProgram: () => { state.programs++; return { id: nextObj++, kind: 'program' }; },
      createTexture: () => { state.textures++; return { id: nextObj++, kind: 'texture' }; },
      createBuffer: () => ({ id: nextObj++ }),
      createVertexArray: () => ({ id: nextObj++ }),
      createFramebuffer: () => ({ id: nextObj++ }),
      createRenderbuffer: () => ({ id: nextObj++ }),
      getShaderParameter: (s, p) => (p === 0x8B81 ? true : 0),
      getProgramParameter: (s, p) => (p === 0x8B82 ? true : 0),
      getShaderInfoLog: () => '',
      getProgramInfoLog: () => '',
      linkProgram: () => { state.links++; },
      getUniformLocation: (p, name) => ({ name }),
      getAttribLocation: () => 0,
      readPixels: (x, y, w, h, f, t, dst) => { if (dst && dst.fill) dst.fill(0xff); },
      texImage2D: (...args) => { if (args[8]) state.uploads++; },
      texSubImage2D: () => { state.uploads++; },
      shaderSource: (s, src) => { if (!/^#version 300 es/.test(src)) throw new Error('shader is not GLSL ES 3.00: ' + src.slice(0, 40)); },
    };
    return new Proxy(impl, {
      get(target, name) {
        if (typeof name !== 'string') return undefined;
        if (name in target && typeof target[name] !== 'function') return target[name];
        return (...args) => {
          calls[name] = (calls[name] || 0) + 1;
          return name in target ? target[name](...args) : undefined;
        };
      },
    });
  }
  class MockOffscreenCanvas {
    constructor(w, h) { this.width = w; this.height = h; this.ctx = null; }
    getContext(kind) {
      if (kind !== 'webgl2' || mode === 'none') return null;
      if (!this.ctx) this.ctx = makeContext(this);
      return this.ctx;
    }
    transferToImageBitmap() {
      state.bitmaps++;
      const bmp = { width: this.width, height: this.height }; // plain data: structured-cloned to the page
      state.lastBitmap = bmp;
      return bmp;
    }
  }
  scope.zanWebGlCanvasFactory = (w, h) => new MockOffscreenCanvas(w, h);
  scope.zanWebGlMockState = state;
  return state;
}
