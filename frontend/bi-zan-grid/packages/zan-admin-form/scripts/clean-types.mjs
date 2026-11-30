import fs from 'node:fs';
import path from 'node:path';

const distDir = path.resolve(process.cwd(), 'dist');

function walk(dir) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full);
    } else if (entry.name.endsWith('.d.ts')) {
      const content = fs.readFileSync(full, 'utf8');
      const cleaned = content.replace(/^\s*import\s+['"][^'"]+\.css['"];?\s*$/gm, '');
      if (cleaned !== content) {
        fs.writeFileSync(full, cleaned, 'utf8');
      }
    }
  }
}

walk(distDir);
