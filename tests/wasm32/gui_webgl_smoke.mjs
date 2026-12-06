// Headless check of the wasm32 WebGL2 backend (toolchain/wasm32/web zan-webgl + the Zan side in
// packages/Zan.Gui/src/Gui/Platform/Wasm/WebGl*.zan). Runs the same program as
// gui_present_smoke (tests/wasm32/gui_present_smoke.zan) in a node worker_thread through the
// real worker runtime and page host, with a recording WebGL2 mock (webgl_mock.mjs) in place of
// OffscreenCanvas — node has no GPU.
//
//   build/zanc2 tests/wasm32/gui_present_smoke.zan --auto-stdlib --target wasm32 -o smoke.wasm
//   build/zanc2 tests/wasm32/gui_webgl_scene.zan --auto-stdlib --target wasm32 -o scene.wasm
//   node tests/wasm32/gui_webgl_smoke.mjs smoke.wasm scene.wasm
// (registered as ctest case_zanc2_wasm32_gui_webgl_smoke)
//
// Checks: (1) with WebGL2 the App's Auto backend picks the GPU: frames arrive as transferred
// bitmaps at the surface size (no putImageData), shaders are GLSL ES 3.00 and link, a resize
// re-presents at the new size, input still flows, and the program exits 0 with no command-stream
// errors (a wasm call_indirect signature mismatch would trap here); the drawing scene
// (gui_webgl_scene.zan) issues GPU draws every frame and stays at a few batches per frame;
// (2) getContext('webgl2') → null falls back to CPU putImageData; (3) startZanGui({ webgl: false })
// forces the CPU backend. Pixels are not checked: that needs a real browser (see the README).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { Worker } from 'node:worker_threads';

const here = dirname(fileURLToPath(import.meta.url));
const web = join(here, '..', '..', 'toolchain', 'wasm32', 'web');
const { ZanGuiHost } = await import(join(web, 'zan-gui-page.js'));

if (process.argv.length < 4) { console.error('usage: gui_webgl_smoke.mjs <smoke.wasm> <scene.wasm>'); process.exit(2); }
const smokeWasm = readFileSync(process.argv[2]);
const sceneWasm = readFileSync(process.argv[3]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function session(name, wasm, mode, startOpts, body) {
  const puts = [];
  const draws = [];
  const canvas = { width: 0, height: 0, style: {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 320, height: 200 }) };
  const ctx = {
    putImageData: (img, x, y) => puts.push({ x, y, w: img.width, h: img.height }),
    drawImage: (bmp, x, y) => draws.push({ w: bmp.width, h: bmp.height, x, y }),
  };
  const stdout = [];
  const presents = [];
  let exitInfo = null;
  const host = new ZanGuiHost({
    canvas, context: ctx, devicePixelRatio: 1,
    requestAnimationFrame: (cb) => setTimeout(() => cb(performance.now()), 16),
    log: (stream, text) => { if (stream === 'stdout') stdout.push(text); else console.error('[wasm ' + name + '] ' + text); },
    onPresent: (msg) => presents.push({ width: msg.width, height: msg.height, gpu: !!msg.gpu, stats: msg.stats || null }),
    onExit: (code, error) => { exitInfo = { code, error }; },
  });
  const worker = new Worker(join(here, 'gui_webgl_worker.mjs'), { workerData: { mode } });
  worker.on('message', (m) => host.handleMessage(m));
  worker.on('error', (e) => { exitInfo = { code: -1, error: String(e && e.stack || e) }; });
  host.start(worker, wasm, Object.assign({ width: 320, height: 200 }, startOpts));
  const fail = async (msg) => {
    console.error('FAIL [' + name + ']: ' + msg);
    console.error('stdout: ' + stdout.join('\n'));
    console.error('presents: ' + JSON.stringify(presents.slice(-3)));
    if (exitInfo) console.error('exit: ' + JSON.stringify(exitInfo));
    await worker.terminate();
    process.exit(1);
  };
  const until = async (pred, what, ms = 60000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (pred()) return;
      if (exitInfo && !what.startsWith('exit')) break;
      await sleep(10);
    }
    await fail('timed out waiting for ' + what);
  };
  const check = async (cond, msg) => { if (!cond) await fail(msg); };
  await body({ host, puts, draws, presents, stdout, until, check, exit: () => exitInfo });
  host.push(8); // close
  await until(() => exitInfo !== null, 'exit after close');
  await check(exitInfo.code === 0 && !exitInfo.error, 'clean exit, got ' + JSON.stringify(exitInfo));
  await worker.terminate();
}

// (1) WebGL2 available → GPU backend
await session('webgl2', smokeWasm, 'webgl2', {}, async ({ host, puts, draws, presents, stdout, until, check }) => {
  await until(() => presents.length > 0, 'first present');
  const first = presents[0];
  await check(first.gpu, 'first frame should come from WebGL2 (got a CPU present)');
  await check(first.width === 320 && first.height === 200, 'first present size ' + first.width + 'x' + first.height);
  await check(draws.length > 0 && draws[0].w === 320 && draws[0].h === 200, 'bitmap drawn at surface size');
  await check(puts.length === 0, 'no putImageData on the GPU path');
  const s = first.stats;
  await check(s && s.errors === 0, 'command stream errors: ' + JSON.stringify(s));
  console.log('ok webgl2 first frame 320x200 as bitmap (init + frame: batches ' + s.batches + ', commands ' + s.commands + ', syncs ' + s.syncs + ')');
  host.setDeviceSize(400, 260);
  await until(() => presents.some((p) => p.width === 400 && p.height === 260), 'present after resize');
  const resized = presents.find((p) => p.width === 400 && p.height === 260);
  await check(resized.gpu && draws.some((d) => d.w === 400 && d.h === 260), 'resized frame is a 400x260 bitmap');
  host.sendKey(65, 0);
  host.push(5, 0, 0, 0, 65, 0);
  await until(() => stdout.includes('key 65'), 'key event in program');
  const last = presents[presents.length - 1].stats;
  await check(last.errors === 0, 'command stream errors after resize/input: ' + JSON.stringify(last));
  console.log('ok webgl2 resize + input (presents ' + last.presents + ')');
});

// (1b) drawing scene: GPU draws every frame, few batch boundaries per frame
await session('webgl2-scene', sceneWasm, 'webgl2', {}, async ({ presents, puts, stdout, until, check }) => {
  await until(() => presents.length >= 12, '12 presents');
  await check(presents.every((p) => p.gpu) && puts.length === 0, 'scene stays on the GPU path');
  const a = presents[1].stats;
  const b = presents[presents.length - 1].stats;
  await check(b.errors === 0, 'command stream errors: ' + JSON.stringify(b));
  const frames = b.presents - a.presents;
  const drawsPerFrame = (b.draws - a.draws) / frames;
  const batchesPerFrame = (b.batches - a.batches) / frames;
  await check(drawsPerFrame >= 1, 'scene draws per frame ' + drawsPerFrame);
  // batches are flushed only at presents and synchronous points (uploads / queries)
  await check(batchesPerFrame <= 8, 'batch boundaries per frame ' + batchesPerFrame.toFixed(1) + ' (stream not batching?)');
  console.log('ok webgl2 scene: ' + frames + ' frames, draws/frame ' + drawsPerFrame.toFixed(1) + ', batches/frame ' + batchesPerFrame.toFixed(1) + ', commands/frame ' + ((b.commands - a.commands) / frames).toFixed(0));
});

// (2) no WebGL2 → CPU fallback
await session('no-webgl2', smokeWasm, 'none', {}, async ({ presents, puts, until, check }) => {
  await until(() => presents.length > 0, 'first present');
  await check(!presents[0].gpu && puts.length > 0 && puts[0].w === 320, 'falls back to CPU putImageData');
  console.log('ok getContext(webgl2)=null falls back to CPU presents');
});

// (3) page opt-out → CPU backend even though WebGL2 exists
await session('webgl-off', smokeWasm, 'webgl2', { webgl: false }, async ({ presents, puts, until, check }) => {
  await until(() => presents.length > 0, 'first present');
  await check(!presents[0].gpu && puts.length > 0, 'webgl:false forces CPU presents');
  console.log('ok webgl:false forces the CPU backend');
});
console.log('PASS');
