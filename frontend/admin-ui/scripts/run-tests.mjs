import { readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { spawnSync } from 'node:child_process';
import process from 'node:process';

const rootDir = process.cwd();
const srcDir = join(rootDir, 'src');

function collectTests(dir, acc = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      collectTests(full, acc);
    } else if (entry.isFile() && entry.name.endsWith('.test.mts')) {
      acc.push(relative(rootDir, full).replace(/\\/g, '/'));
    }
  }
  return acc;
}

const files = collectTests(srcDir).sort();
if (files.length === 0) {
  console.error('[run-tests] No *.test.mts files found under src/.');
  process.exit(1);
}

const result = spawnSync(process.execPath, ['--import', 'tsx', '--test', ...files], {
  cwd: rootDir,
  stdio: 'inherit'
});

process.exit(result.status ?? 1);
