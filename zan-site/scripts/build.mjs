import { copyFile, lstat, mkdir, readdir, unlink, writeFile } from 'node:fs/promises';
import { generateDocs } from './generate-docs.mjs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = resolve(root, '../build/zan-site');
const entries = ['index.html', 'src', 'assets', 'agent-guide.md', 'llms.txt'];

const cloudflareHeaders = `# Enforce UTF-8 charset on Markdown, plain-text AI exports, JSON manifests and XML.
/*.md
  Content-Type: text/markdown; charset=utf-8
  X-Content-Type-Options: nosniff

/docs/*.md
  Content-Type: text/markdown; charset=utf-8
  X-Content-Type-Options: nosniff

/llms.txt
  Content-Type: text/plain; charset=utf-8
  X-Content-Type-Options: nosniff

/llms-full.txt
  Content-Type: text/plain; charset=utf-8
  X-Content-Type-Options: nosniff

/docs/*.json
  Content-Type: application/json; charset=utf-8
  X-Content-Type-Options: nosniff

/sitemap.xml
  Content-Type: application/xml; charset=utf-8
  X-Content-Type-Options: nosniff

/robots.txt
  Content-Type: text/plain; charset=utf-8
  X-Content-Type-Options: nosniff
`;

const notFoundHtml = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#080d1b">
  <title>404 · 页面未找到 · Zan</title>
  <link rel="icon" type="image/svg+xml" href="/assets/mark.svg">
  <link rel="stylesheet" href="/src/theme.css">
  <style>
    body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 32px; background: var(--zan-bg); color: var(--zan-ink); font-family: var(--zan-font); }
    main { max-width: 560px; width: 100%; padding: 36px; border-radius: var(--zan-radius); border: 1px solid var(--zan-line-strong); background: var(--zan-panel); }
    .eyebrow { margin: 0 0 12px; color: var(--zan-spark); font: 600 12px/1.5 var(--zan-mono); letter-spacing: 1px; }
    h1 { margin: 0 0 14px; font-size: 32px; line-height: 1.3; }
    p { margin: 0 0 24px; color: var(--zan-muted); line-height: 1.8; }
    .actions { display: flex; flex-wrap: wrap; gap: 12px; }
    a { display: inline-flex; align-items: center; gap: 8px; padding: 11px 20px; border-radius: 9px; text-decoration: none; font-size: 14px; font-weight: 500; }
    .primary { background: var(--zan-volt); color: #fff; }
    .ghost { color: var(--zan-link); border: 1px solid var(--zan-line-strong); }
  </style>
</head>
<body>
  <main>
    <p class="eyebrow">HTTP 404 · NOT FOUND</p>
    <h1>找不到这个页面</h1>
    <p>你访问的路径不存在或已迁移。可以返回 Zan 首页，或直接前往文档中心与 88 个扩展包目录检索。</p>
    <div class="actions">
      <a class="primary" href="/index.html">返回 Zan 首页</a>
      <a class="ghost" href="/docs/index.html">进入文档中心</a>
      <a class="ghost" href="/docs/packages.html">查看扩展包目录</a>
    </div>
  </main>
</body>
</html>
`;

async function existingInfo(path) {
  try { return await lstat(path); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}

async function ensureDirectory(path) {
  const info = await existingInfo(path);
  if (info && (!info.isDirectory() || info.isSymbolicLink())) throw new Error(`Refusing to replace an existing non-directory: ${path}`);
  await mkdir(path, { recursive: true });
}

async function copyKnown(source, target) {
  const info = await lstat(source);
  if (info.isDirectory()) {
    await ensureDirectory(target);
    for (const entry of await readdir(source)) await copyKnown(join(source, entry), join(target, entry));
  } else if (info.isFile()) {
    const existing = await existingInfo(target);
    if (existing && (!existing.isFile() || existing.isSymbolicLink())) throw new Error(`Refusing to replace an existing non-file: ${target}`);
    await copyFile(source, target);
  } else throw new Error(`Unsupported build input: ${source}`);
}

await ensureDirectory(resolve(output, '..'));
await ensureDirectory(output);
// Remove stale archive if present so static hosts never publish it.
const staleZip = join(output, 'zan-site.zip');
if (await existingInfo(staleZip)) await unlink(staleZip);

for (const entry of entries) await copyKnown(join(root, entry), join(output, entry));
// The repository VI is the only source for published brand artwork.
const brandAssets = [
  ['logo/zan-mark.svg', 'mark.svg'],
  ['logo/zan-wordmark-white.svg', 'wordmark.svg'],
  ['mascot/zanzi-hero.png', 'zanzi-hero.png'],
  ['banner/zan-banner.png', 'social.png'],
];
for (const [source, target] of brandAssets) {
  await copyKnown(resolve(root, '../assets/brand', source), join(output, 'assets', target));
}
await writeFile(join(output, '_headers'), cloudflareHeaders);
await writeFile(join(output, '404.html'), notFoundHtml);
const result = await generateDocs(root, output);
console.log(`Built Zan site to ${output}: ${result.documents} document pages, ${result.packages} packages, Markdown, _headers, 404.html and llms-full.txt`);
