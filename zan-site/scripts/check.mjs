import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = fileURLToPath(new URL('../', import.meta.url));
const isBun = typeof process.versions?.bun === 'string';
for (const folder of ['src', 'scripts', 'assets', 'admin']) {
  const files = (await readdir(join(root, folder))).filter(file => /\.m?js$/.test(file)).sort();
  for (const file of files) {
    const full = join(root, folder, file);
    if (isBun) {
      const transpiler = new Bun.Transpiler({ loader: 'js' });
      transpiler.scan(await readFile(full, 'utf8'));
    } else {
      const result = spawnSync(process.execPath, ['--check', full], { encoding: 'utf8' });
      if (result.status !== 0) {
        process.stderr.write(result.stderr || String(result.error));
        process.exit(result.status || 1);
      }
    }
  }
}
console.log('Site JavaScript syntax checks passed');
