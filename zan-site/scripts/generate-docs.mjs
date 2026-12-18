import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { documentationDate } from '../src/documentation.js';
import { renderMarkdown, escapeHtml, rebaseMarkdownLinks } from './markdown.mjs';
import { alternateLinks, switcher } from './locales.mjs';

const read = path => readFile(path, 'utf8');
const hash = text => createHash('sha256').update(text).digest('hex');

export function siteBase(value = '') {
  if (!value) return null;
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol) || url.search || url.hash || url.username || url.password) throw new Error('SITE_URL must be an HTTP(S) deployment URL without credentials, query or fragment');
  if (!url.pathname.endsWith('/')) url.pathname += '/';
  return url;
}

function page(document, rendered, locale, base) {
  const { documents, t } = locale;
  const current = documents.findIndex(item => item.id === document.id);
  const groups = [...new Set(documents.map(item => item.group))];
  const navigation = groups.map(group => `<p>${escapeHtml(group)}</p>${documents.filter(item => item.group === group).map(item => `<a href="./${item.id}.html"${item.id === document.id ? ' aria-current="page"' : ''}>${escapeHtml(item.title)}</a>`).join('')}`).join('');
  const next = documents[current + 1];
  const previous = documents[current - 1];
  const canonical = base ? new URL(`docs/${document.id}.html`, base).href : '';
  const assets = locale.path ? '../../assets' : '../assets';
  const socialImage = base ? new URL(locale.path ? '../assets/social.png' : 'assets/social.png', base).href : `${assets}/social.png`;
  return `<!doctype html>
<html lang="${locale.lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="description" content="${escapeHtml(document.description)}">
<meta name="theme-color" content="#080d1b">
<title>${escapeHtml(document.title)} · ${escapeHtml(t.siteTitle)}</title>
<meta property="og:title" content="${escapeHtml(document.title)} · ${escapeHtml(t.siteTitle)}">
<meta property="og:description" content="${escapeHtml(document.description)}">
<meta property="og:type" content="article">
<meta property="og:site_name" content="Zan">
<meta property="og:locale" content="${locale.og}">
<meta property="og:image" content="${escapeHtml(socialImage)}">
<meta property="og:image:width" content="1500">
<meta property="og:image:height" content="500">
<meta property="og:image:alt" content="${escapeHtml(t.banner)}">
${canonical ? `<link rel="canonical" href="${escapeHtml(canonical)}">\n<meta property="og:url" content="${escapeHtml(canonical)}">` : ''}
<link rel="icon" href="${assets}/mark.svg" type="image/svg+xml">
<link rel="stylesheet" href="../src/theme.css">
<link rel="stylesheet" href="../src/docs.css">
<link rel="stylesheet" href="../src/controls.css">
<link rel="alternate" type="text/markdown" href="./${document.id}.md" title="${escapeHtml(t.markdown)}">
<link rel="alternate" type="text/plain" href="../llms-full.txt" title="${escapeHtml(t.bundle)}">
<script type="module" src="../src/docs.js"></script>
${alternateLinks(locale, `docs/${document.id}.html`, base)}
<link rel="stylesheet" href="../src/language.css">
<!-- fragments -->
<script type="module" src="../src/language.js"></script>
</head>
<body>
<a class="doc-skip" href="#content">${escapeHtml(t.skip)}</a>
<header class="doc-header">
  <div class="doc-header-inner">
    <a class="doc-brand" href="../index.html" aria-label="${escapeHtml(t.home)}"><img class="doc-brand-mark" src="${assets}/mark.svg" width="34" height="34" alt=""><img class="doc-brand-wordmark" src="${assets}/wordmark.svg" width="65" height="33" alt="Zan"><span class="doc-brand-label">${escapeHtml(t.docs)}</span></a>
    <nav aria-label="${escapeHtml(t.tools)}"><a href="./index.html"${document.id === 'index' ? ' aria-current="page"' : ''}>${escapeHtml(t.indexLink)}</a><a href="../llms.txt">${escapeHtml(t.ai)}</a><a href="../llms-full.txt">${escapeHtml(t.full)}</a></nav>
    ${switcher(locale, `docs/${document.id}.html`)}
  </div>
</header>
<div class="doc-layout">
<details class="doc-sidebar" open><summary>${escapeHtml(t.contents)}</summary><nav aria-label="${escapeHtml(t.chapters)}">${navigation}</nav></details>
<main id="content" class="doc-article" tabindex="-1"><p class="doc-eyebrow">ZAN DOCUMENTATION / ${escapeHtml(document.group)}</p><div class="doc-meta"><span>${escapeHtml(t.reviewed)}${documentationDate}</span><a href="./${document.id}.md">${escapeHtml(t.read)}</a></div>
${rendered.html}
<nav class="doc-pager" aria-label="${escapeHtml(t.pager)}">${previous ? `<a href="./${previous.id}.html">← ${escapeHtml(previous.title)}</a>` : `<a href="./index.html">← ${escapeHtml(t.index)}</a>`}${next ? `<a href="./${next.id}.html">${escapeHtml(next.title)} →</a>` : `<a href="./index.html">${escapeHtml(t.back)} →</a>`}</nav>
</main>
<aside class="doc-toc" aria-label="${escapeHtml(t.toc)}"><p>${escapeHtml(t.onPage)}</p>${rendered.headings.filter(item => item.level === 2).map(item => `<a href="#${item.id}">${escapeHtml(item.title)}</a>`).join('')}</aside>
</div>
<footer class="doc-footer"><p>${escapeHtml(t.notice)}</p><div class="doc-footer-links"><a href="../agent-guide.md">AI development guide</a><a href="https://github.com/joyspinch/zanlang">${escapeHtml(t.sdk)}</a></div></footer>
</body></html>\n`;
}

export async function loadPackages(root) {
  const directory = join(root, '../packages');
  const entries = (await readdir(directory, { withFileTypes: true })).filter(item => item.isDirectory() && item.name.startsWith('Zan.')).sort((a, b) => a.name.localeCompare(b.name, 'en'));
  const packages = [];
  for (const entry of entries) {
    const source = `packages/${entry.name}/zan.pkg`;
    let text;
    try { text = await read(join(root, '..', source)); }
    catch (error) { if (error.code === 'ENOENT') continue; throw error; }
    const clean = text.replace(/^\uFEFF/, '').trim();
    const metadata = ['name', 'version', 'description', 'author', 'license'];
    const raw = clean.startsWith('{') ? JSON.parse(clean) : Object.fromEntries(
      [...clean.split(/^\s*\[/m)[0].matchAll(/^\s*(\w+)\s*=\s*"([^"\r\n]*)"/gm)].map(match => [match[1], match[2]]),
    );
    const fields = Object.fromEntries(metadata.filter(key => typeof raw[key] === 'string').map(key => [key, raw[key]]));
    if (!fields.name || !fields.description) throw new Error(`Invalid package metadata: ${source}`);
    const status = /\[migration-in-progress\]/i.test(fields.description) ? '迁移中' : /\[experimental\]/i.test(fields.description) ? '实验性' : /\[frozen\]/i.test(fields.description) ? '冻结' : '源码可用';
    const namespaces = new Set();
    async function scanNamespaces(path) {
      let children;
      try { children = await readdir(path, { withFileTypes: true }); }
      catch (error) { if (error.code === 'ENOENT') return; throw error; }
      for (const child of children) {
        if (child.isDirectory()) await scanNamespaces(join(path, child.name));
        else if (child.isFile() && child.name.endsWith('.zan')) {
          const sourceText = await read(join(path, child.name));
          for (const match of sourceText.matchAll(/^\s*namespace\s+([A-Za-z_][\w.]*)\s*[;{]/gm)) namespaces.add(match[1]);
        }
      }
    }
    await scanNamespaces(join(directory, entry.name, 'src'));
    packages.push({ ...fields, namespaces: [...namespaces].sort(), source, status });
  }
  return packages;
}

function packagesMarkdown(packages, { t, packageTitles, packageDescriptions }) {
  const result = [`# ${t.packagesTitle}`, '', t.packagesIntro.replace('{count}', packages.length).replace('{date}', documentationDate), '', t.packagesUsage, '', t.packagesStatus, '', t.packagesNote, ''];
  const field = (key, value) => `${t[key]}${t.separator}${value}`;
  for (const item of packages) {
    result.push(`## ${item.name}`, '', `**${packageTitles[item.name] || item.name}**`, '');
    if (packageDescriptions[item.name]) result.push(field('guide', packageDescriptions[item.name]), '');
    result.push(field('manifest', item.description), '',
      '- ' + field('status', item.status), '- ' + field('version', item.version || t.unknown),
      '- ' + field('namespaces', item.namespaces.map(name => `\`${name}\``).join(t.list) || t.checkSource),
      '- ' + field('license', item.license || t.checkLicense), '- ' + field('source', `\`${item.source}\``), '');
  }
  return [...result, `## ${t.sources}`, '', t.packageSource, '', t.packageBack, ''].join('\n');
}

function platformsMarkdown({ t, platforms }) {
  const result = [`# ${t.platformTitle}`, '', t.platformIntro.replace('{date}', documentationDate), '', t.platformCli, ''];
  for (const item of platforms) {
    result.push(`## ${item.title}`, '', `**${item.status}** · ${item.arch}`, '', item.description, '');
    ['compile', 'run', 'gui', 'ship', 'limit'].forEach((key, i) => result.push(`- ${t.fields[i]}${t.separator}${item[key]}`));
    result.push('');
  }
  const targets = 'win-x64 win-arm64 linux-x64 linux-musl linux-arm64 macos-x64 macos-arm64 wasm32 linux-riscv64 riscv64 riscv32 esp32c3 android-x64 android-arm64 ohos-x64 ohos-arm64 ios-arm64';
  return [...result, `## ${t.riscv}`, '', t.riscvNote, '', t.targets + t.separator + targets.split(' ').map(name => `\`${name}\``).join(t.list), '', t.platformLinks, '', `## ${t.sources}`, '', t.platformSource, ''].join('\n');
}

function indexMarkdown({ t, documents }) {
  const links = ['../llms.txt', '../llms-full.txt', '../agent-guide.md', './manifest.json', './packages.json'];
  return [`# ${t.indexHeading}`, '', t.introduction, '', `## ${t.startHere}`, '', t.order, '',
    ...documents.map(item => `- [${item.title}](${item.id}.md)${t.separator}${item.description}`), '', `## ${t.resources}`, '',
    ...links.map((href, i) => `- [${href.split('/').pop()}](${href})${t.separator}${t.links[i]}`), '', t.indexNote, '', `## ${t.lookup}`, '', t.searchNote, ''].join('\n');
}

export async function generateDocs(root, output, { locale, base, catalog, source }) {
  const { documents, t, lang } = locale;
  const directory = join(output, 'docs');
  await mkdir(directory, { recursive: true });
  const packages = catalog.map(item => ({ ...item, status: t.statuses[item.status] }));
  await writeFile(join(output, 'src/package-catalog.js'), `// Generated from ${source}.\nexport const packageCatalog = ${JSON.stringify(packages, null, 2)};\n`);
  const generated = { packages: packagesMarkdown(packages, locale), platforms: platformsMarkdown(locale), index: indexMarkdown(locale) };
  const records = [];
  const pages = [{ id: 'index', title: t.indexTitle, description: t.indexDescription, group: t.start, icon: 'spark' }, ...documents];
  const chapters = {};
  for (const document of pages) {
    const { id } = document;
    const file = (locale.source ? 'docs/' : `i18n/${lang}/docs/`) + id + '.md';
    const markdown = generated[id] || (await read(join(root, file))).replace(/\r\n/g, '\n');
    const rendered = renderMarkdown(markdown, t.table);
    if (id === 'index') rendered.html += `<label class="doc-search-label" for="docs-query">${escapeHtml(t.search)}</label><input class="doc-search" id="docs-query" type="search" placeholder="${escapeHtml(t.example)}" autocomplete="off" spellcheck="false" aria-describedby="docs-search-count"><p id="docs-search-count" class="doc-search-count" role="status">${escapeHtml(t.noScript)}</p><ul id="docs-results" class="doc-search-results"></ul>`;
    await writeFile(join(directory, `${id}.md`), markdown);
    chapters[id] = { headings: rendered.headings, html: page(document, rendered, locale, base) };
    records.push({ ...document, html: `docs/${id}.html`, markdown: `docs/${id}.md`, source: generated[id] ? (id === 'packages' ? source : 'generated from site catalog') : `zan-site/${file}`, sha256: hash(markdown), text: markdown });
  }
  const manifest = { schemaVersion: 1, lang, reviewedAt: documentationDate, documents: records.map(({ text, ...record }) => record) };
  await writeFile(join(directory, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  await writeFile(join(directory, 'packages.json'), JSON.stringify({ reviewedAt: documentationDate, packages }, null, 2) + '\n');
  await writeFile(join(directory, 'search.json'), JSON.stringify(records.filter(item => item.id !== 'index')) + '\n');
  const guide = await read(join(root, 'agent-guide.md'));
  const full = [`# Zan — ${t.bundle}`, '', `Reviewed: ${documentationDate}. Match APIs to the installed SDK; do not assume C#/.NET semantics.`, '', guide, ...records.map(item => `\n---\n\nSource: ${item.markdown}\n\n${rebaseMarkdownLinks(item.text, item.markdown)}`)].join('\n');
  await writeFile(join(output, 'llms-full.txt'), full);
  return { chapters, pages: records.map(item => item.html) };
}
