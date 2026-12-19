import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile, readdir, stat } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import worker from './worker.mjs';
import { loadLocales } from './locales.mjs';
import { siteBase } from './generate-docs.mjs';

const root = new URL('../../build/zan-site/', import.meta.url);
const languages = await loadLocales();
const site = siteBase(process.env.SITE_URL);
const read = path => readFile(new URL(path, root), 'utf8');
const json = async path => JSON.parse(await read(path));
const sources = (await readdir(new URL('../src/', import.meta.url))).filter(name => name.endsWith('.js'));
assert.equal(languages.find(item => item.path === '').lang, 'en');
assert.equal(languages.find(item => item.lang === 'zh-CN').path, 'zh-cn/');
const ids = ['index', ...languages[0].documents.map(item => item.id)];
const releases=(await json('api/v1/packages.json')).packages;
const pages = ['', 'learn/', ...ids.map(id => `docs/${id}.html`),
  ...releases.map(pkg=>`packages/${pkg.name}/`), ...new Set(releases.map(pkg=>`publishers/${pkg.publisherId}/`))];
const sitemap=site && await read('sitemap.xml');
const markup = new Map();
const examples = new Map();
let count = 0;

for (const { lang, path, ui, home, documents } of languages) {
  for (const name of sources) {
    const script = await read(`${path}src/${name}`);
    for (const [, key] of script.matchAll(/\bmsg\.(\w+)/g)) assert.ok(Object.hasOwn(ui, key), `${lang}/${name}: missing ${key}`);
  }
  const manifest = await json(`${path}docs/manifest.json`);
  const search = await json(`${path}docs/search.json`);
  const bundle = await read(`${path}llms-full.txt`);
  const { packages } = await json(`${path}docs/packages.json`);
  assert.equal(manifest.lang, lang);
  assert.deepEqual(manifest.documents.map(item => item.id), ids);
  assert.deepEqual(search.map(item => item.id), documents.map(item => item.id));
  for (const { id, markdown, sha256, generated } of manifest.documents) {
    const text = await read(path + markdown);
    assert.equal(createHash('sha256').update(text).digest('hex'), sha256, markdown);
    assert.ok(bundle.includes(`Source: ${markdown}\n`), `Missing ${markdown} in ${lang} bundle`);
    if (id !== 'index') assert.equal(search.find(item => item.id === id).text, text, `Stale index: ${markdown}`);
    if (lang === 'en') assert.doesNotMatch(text, /\p{Script=Han}/u, `Unexpected Chinese in ${markdown}`);
    if (!generated) {
      const code = [...text.matchAll(/^```(zan(?:-fragment)?)\n([\s\S]*?)^```/gm)].map(([, type, body]) => [type, body.replace(/\/\/.*$/gm, '')]);
      if (examples.has(id)) assert.deepEqual(code, examples.get(id), `Zan code changed in ${lang}/${id}`);
      else examples.set(id, code);
    }
  }
  for (const page of pages) {
    const file = path + (page.endsWith('.html') ? page : page + 'index.html');
    const html = await read(file);
    markup.set(file, html);
    assert.ok(html.includes(`<html lang="${lang}">`), file);
    assert.doesNotMatch(html, /{{\w+}}|\$\{msg\.|<!-- (languages|fragments) -->/, file);
    if (page.endsWith('/')) {
      const alternate=html.match(/id="(?:switch|other)" href="([^"]+)"/)?.[1];
      assert.equal(new URL(alternate,new URL(file,root)).href,new URL((path?'':'zh-cn/')+page,root).href,file);
    } else {
      assert.ok(html.includes('class="languages"'), file);
      assert.equal(html.includes(' data-default '), !path, file);
      const regionUrl = html.match(/data-region-url="([^"]+)"/)?.[1];
      assert.equal(new URL(regionUrl, new URL(file, root)).href, new URL('api/region', root).href, file);
    }
    if (site) {
      const canonical = new URL(path + page, site).href;
      assert.ok(html.includes(`rel="canonical" href="${canonical}"`), file);
      assert.ok(sitemap.includes(`<loc>${canonical}</loc>`), canonical);
      for (const alt of [...languages, { lang: 'x-default', path: '' }]) {
        assert.ok(html.includes(`hreflang="${alt.lang}" href="${new URL(alt.path + page, site).href}"`), `${file} → ${alt.lang}`);
      }
    }
  }
  const listing = markup.get(path + 'docs/packages.html');
  for (const item of packages) {
    const slug = item.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    assert.ok(item.status && listing.includes(`id="${slug}"`), `${lang}: ${item.name}`);
  }
  console.log(`${lang}: ${Object.keys(home).length} homepage keys, ${Object.keys(ui).length} UI keys, ${ids.length} chapters, ${packages.length} packages`);
}

// Resolve relative links exactly as a browser would, including cross-language links.
for (const [file, html] of markup) {
  for (const [, href] of html.matchAll(/\b(?:href|src)="([^"]+)"/g)) {
    if (/^[a-z]+:/i.test(href)) continue;
    const target = new URL(href, new URL(file, root));
    assert.ok(target.pathname.startsWith(root.pathname), `${file}: ${href}`);
    const path = decodeURIComponent(target.pathname.slice(root.pathname.length));
    const key = path.endsWith('/') || !path ? path + 'index.html' : path;
    if (!markup.has(key)) assert.ok((await stat(new URL(key, root))).isFile(), `${file}: ${href}`);
    if (target.hash && markup.has(key)) {
      const id = decodeURIComponent(target.hash.slice(1));
      assert.ok(markup.get(key).includes(`id="${id}"`), `${file}: ${href}`);
    }
    count++;
  }
}
console.log(`${markup.size} HTML pages and ${count} local references checked`);

// Exercise the edge handler offline, including Cloudflare's unknown and Tor codes.
for (const country of ['CN', 'US', 'XX', 'T1', undefined]) {
  const response = worker.fetch({ url: 'https://example.org/api/region', cf: country && { country } });
  assert.match(response.headers.get('Cache-Control'), /no-store/);
  assert.deepEqual(await response.json(), { country: ['CN', 'US'].includes(country) ? country : null });
}
for (const suffix of ['', '/', '/docs/quickstart.html?q=abc']) {
  const response = worker.fetch({ url: `https://example.org/en${suffix}` });
  assert.equal(response.status, 301);
  assert.equal(response.headers.get('Location'), `https://example.org${suffix || '/'}`);
}

// The archive can run independently, but do not skip the parent repository suite when present.
const tests = new URL('../../tests/site/docs.test.mjs', import.meta.url);
if (process.argv.includes('--repository') && existsSync(tests)) {
  const result = spawnSync(process.execPath, ['--test', '../tests/site/docs.test.mjs'], { stdio: 'inherit' });
  process.exitCode = result.status ?? 1;
}
