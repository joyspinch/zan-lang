// Runs a WASI command module under node's built-in WASI (preview1) and exits with its code;
// a trap (unreachable, out-of-bounds access, ...) exits 3 with the message on stderr.
//
//   node tests/wasm32/wasi_run.mjs <program.wasm>
import { WASI } from 'node:wasi';
import { readFileSync } from 'node:fs';

const path = process.argv[2];
if (!path) { console.error('usage: wasi_run.mjs <program.wasm>'); process.exit(2); }
const wasi = new WASI({ version: 'preview1', args: [path], env: {}, returnOnExit: true });
const module = await WebAssembly.compile(readFileSync(path));
const instance = await WebAssembly.instantiate(module, wasi.getImportObject());
try {
  process.exitCode = wasi.start(instance) ?? 0;
} catch (e) {
  console.error('wasm trap: ' + (e && e.message ? e.message : e));
  process.exitCode = 3;
}
