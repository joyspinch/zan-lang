// Node worker entry for gui_webgl_smoke.mjs: installs the WebGL2 mock in this worker thread,
// then starts the real toolchain/wasm32/web/zan-gui-worker.js.
import { workerData } from 'node:worker_threads';
import { installWebGlMock } from './webgl_mock.mjs';

installWebGlMock(globalThis, (workerData && workerData.mode) || 'webgl2');
await import('../../toolchain/wasm32/web/zan-gui-worker.js');
