import { buildCenter } from './center.mjs';
import { buildLearning } from './learning.mjs';
import { buildShowcase } from './showcase.mjs';
import { copyFile, readFile, lstat, mkdir, readdir, unlink, writeFile } from 'node:fs/promises';
import { loadLocales, switcher, alternateLinks } from './locales.mjs';
import { documentationDate } from '../src/documentation.js';
import { escapeHtml } from './markdown.mjs';
import { generateDocs, siteBase, loadPackages } from './generate-docs.mjs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = resolve(root, '../build/zan-site');
const entries = ['src', 'agent-guide.md'];

const cloudflareHeaders = paths => `# Enforce UTF-8 charset on Markdown, plain-text AI exports, JSON manifests and XML.
${paths.map(path => `/${path}*.md
  Content-Type: text/markdown; charset=utf-8
  X-Content-Type-Options: nosniff

/${path}docs/*.md
  Content-Type: text/markdown; charset=utf-8
  X-Content-Type-Options: nosniff

/${path}llms.txt
  Content-Type: text/plain; charset=utf-8
  X-Content-Type-Options: nosniff

/${path}llms-full.txt
  Content-Type: text/plain; charset=utf-8
  X-Content-Type-Options: nosniff

/${path}docs/*.json
  Content-Type: application/json; charset=utf-8
  X-Content-Type-Options: nosniff`).join('\n\n')}

/sitemap.xml
  Content-Type: application/xml; charset=utf-8
  X-Content-Type-Options: nosniff

/robots.txt
  Content-Type: text/plain; charset=utf-8
  X-Content-Type-Options: nosniff
`;

const notFoundHtml = ({ lang, path, t }, prefix) => `<!doctype html>
<html lang="${lang}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#080d1b">
  <title>404 · ${escapeHtml(t.notFound)} · Zan</title>
  <link rel="icon" type="image/svg+xml" href="${path ? prefix + '../' : prefix}assets/mark.svg">
  <link rel="stylesheet" href="${prefix}src/theme.css">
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
    <h1>${escapeHtml(t.notFound)}</h1>
    <p>${escapeHtml(t.missing)}</p>
    <div class="actions">
      <a class="primary" href="${prefix}index.html">${escapeHtml(t.backHome)}</a>
      <a class="ghost" href="${prefix}docs/index.html">${escapeHtml(t.openDocs)}</a>
      <a class="ghost" href="${prefix}docs/packages.html">${escapeHtml(t.openPackages)}</a>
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
await copyKnown(join(root, 'ads.txt'), join(output, 'ads.txt'));
// Remove stale archive if present so static hosts never publish it.
const staleZip = join(output, 'zan-site.zip');
if (await existingInfo(staleZip)) await unlink(staleZip);

const brandAssets = [
  ['logo/zan-mark.svg', 'mark.svg'],
  ['logo/zan-wordmark-white.svg', 'wordmark.svg'],
  ['mascot/zanzi-hero.png', 'zanzi-hero.png'],
  ['banner/zan-banner.png', 'social.png'],
];
const languages = await loadLocales();
const releases = await buildCenter(output, languages, ensureDirectory);

const site = siteBase(process.env.SITE_URL);
const brand = resolve(root, '../assets/brand');
const hasBrand = await existingInfo(brand);
const hasPackages = await existingInfo(resolve(root, '../packages'));
const source = hasPackages ? 'packages/*/zan.pkg and source namespaces' : 'zan-site/snapshots/packages.json';
const snapshot = hasPackages ? null : JSON.parse(await readFile(join(root, 'snapshots/packages.json'), 'utf8'));
if (snapshot && snapshot.reviewedAt !== documentationDate) throw new Error('Package snapshot is out of date. Update it or use the full repository.');
const catalog = snapshot ? snapshot.packages : await loadPackages(root);
if (!catalog.length) throw new Error('No packages found');
console.log(`Brand: ${hasBrand ? brand : 'snapshots/'}; ${catalog.length} packages from ${source}`);
const template = await readFile(join(root, 'index.html'), 'utf8');
const aiIndex = await readFile(join(root, 'llms.txt'), 'utf8');
await copyKnown(join(root, 'assets'), join(output, 'assets'));
for (const [file, target] of brandAssets) {
  await copyKnown(hasBrand ? join(brand, file) : join(root, 'snapshots', target), join(output, 'assets', target));
}
const urls = [];
const chapters = {};
for (const locale of languages) {
  const { lang, path, home, ui, documents, platforms, differences, packageTitles, packageDescriptions } = locale;
  const dest = join(output, path);
  for (const { name } of catalog) {
    if (!packageTitles[name] || !packageDescriptions[name]) throw new Error(`Missing ${lang} package guide: ${name}`);
  }
  const base = site && new URL(path, site);
  await ensureDirectory(dest);
  for (const entry of entries) await copyKnown(join(root, entry), join(dest, entry));
  const links = languages.map(item => `- [${item.name}](${path ? '../' : './'}${item.path}llms-full.txt)`).join('\n');
  await writeFile(join(dest, 'llms.txt'), `${aiIndex.trimEnd()}\n\n## Languages\n\n${links}\n`);
  const moduleFile = (name, values) => writeFile(join(dest, `src/${name}.js`),
    Object.entries(values).map(([key, value]) => `export const ${key} = ${JSON.stringify(value, null, 2)};\n`).join(''));
  await moduleFile('messages', { msg: ui });
  if (!locale.source) {
    await moduleFile('capabilities', { differences, platforms });
    await moduleFile('package-guide', { packageTitles, packageDescriptions });
    await moduleFile('documentation', { documentationDate, documents });
  }
  const values = { ...home, lang, sdkCount: String(catalog.length), releaseCount: '{{releaseCount}}', assets: path ? '../assets' : './assets' };
  let html = template.replace(/{{(\w+)}}/g, (_, key) => {
    if (!Object.hasOwn(values, key)) throw new Error(`Unknown homepage key: ${key}`);
    return escapeHtml(values[key].replaceAll('{count}', String(catalog.length)));
  }).replace('<!-- languages -->', switcher(locale, ''));
  html = html.replace(/<\/code> +(?=[.,)])/g, '</code>').replace(/([(\/]) +<code>/g, '$1<code>');
  const meta = [`<meta property="og:locale" content="${locale.og}">`];
  if (base) {
    html = html.replace(`content="${values.assets}/social.png"`, `content="${escapeHtml(new URL('assets/social.png', site).href)}"`);
    meta.push(`<link rel="canonical" href="${escapeHtml(base.href)}">`, `<meta property="og:url" content="${escapeHtml(base.href)}">`, alternateLinks(locale, '', base));
  }
  html = html.replace('</head>', meta.join('\n') + '\n</head>');
  await writeFile(join(output, `../zan-site-mvc/views/Home.Index.${path ? 'zh' : 'en'}.html`), html);
  await writeFile(join(dest, 'index.html'), html.replaceAll('{{releaseCount}}', String(releases.length)));
  await writeFile(join(dest, '404.html'), notFoundHtml(locale, base?.pathname || `/${path}`));
  const result = await generateDocs(root, dest, { locale, base, catalog, source });
  chapters[lang] = result.chapters;
  if (site) for (const page of ['', 'packages/', 'developers/', 'learn/', ...result.pages]) urls.push(new URL(page, base).href);
  console.log(`${lang}: homepage and ${result.pages.length} chapters`);
}
// Pair translated headings against the source even when another language owns /.
const sourceLang = languages.find(locale => locale.source).lang;
for (const [id, original] of Object.entries(chapters[sourceLang])) {
  const byLanguage = {};
  for (const { lang } of languages) {
    const { headings } = chapters[lang][id];
    if (headings.length !== original.headings.length || headings.some((h, i) => h.level !== original.headings[i].level)) throw new Error(`Heading mismatch in ${lang}/${id}`);
    byLanguage[lang] = headings.map(h => h.id);
  }
  // Embed only the differing slugs. No network request is needed on menu open.
  for (const { lang, path } of languages) {
    const file = join(output, path, 'docs', `${id}.html`);
    const map = Object.create(null);
    byLanguage[lang].forEach((slug, i) => {
      for (const [target, ids] of Object.entries(byLanguage)) {
        if (ids[i] !== slug) (map[slug] ??= {})[target] = ids[i];
      }
    });
    const { html } = chapters[lang][id];
    await writeFile(file, html.replace('<!-- fragments -->', `<script type="application/json" id="fragments">${JSON.stringify(map)}</script>`));
  }
}
const courses = await buildLearning(output,languages,chapters,ensureDirectory,site);
const pages = await buildShowcase({output,languages,releases,courses,catalog,ensureDirectory,site});
if (site) for (const page of pages) urls.push(new URL(page,site).href);
await writeFile(join(output, '_headers'), cloudflareHeaders(languages.map(locale => locale.path)));
await writeFile(join(output, 'robots.txt'), `User-agent: *\nAllow: /\n${site ? `\nSitemap: ${new URL('sitemap.xml', site).href}\n` : ''}`);
const sitemap = join(output, 'sitemap.xml');
if (site) {
  await writeFile(sitemap, `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(url => `  <url><loc>${escapeHtml(url)}</loc></url>`).join('\n')}\n</urlset>\n`);
} else if (await existingInfo(sitemap)) {
  if (!(await readFile(sitemap, 'utf8')).startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<urlset ')) throw new Error('Unexpected sitemap output');
  await unlink(sitemap);
}
