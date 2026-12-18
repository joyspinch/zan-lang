import { readFile } from 'node:fs/promises';
import { documents } from '../src/documentation.js';
import { platforms, differences } from '../src/capabilities.js';
import { packageTitles, packageDescriptions } from '../src/package-guide.js';
import { escapeHtml } from './markdown.mjs';

const json = async name => JSON.parse(await readFile(new URL(`../i18n/${name}.json`, import.meta.url), 'utf8'));
export const locales = await json('locales');
const primary = locales.find(item => item.path === '');
if (!primary || locales.filter(item => item.source).length !== 1) throw new Error('Expected a default route and one source language');

// A missing translation is a build error, not a silent switch to the source language.
const placeholders = text => (text.match(/\{(?:count|date)\}/g) || []).sort().join();
function checkKeys(source, translation, path) {
  for (const [key, value] of Object.entries(source)) {
    const translated = translation?.[key];
    if (typeof value === 'object') checkKeys(value, translated, `${path}.${key}`);
    else if (typeof translated !== 'string' || !translated) throw new Error(`Missing translation: ${path}.${key}`);
    else if (placeholders(value) !== placeholders(translated)) throw new Error(`Placeholder mismatch: ${path}.${key}`);
  }
}

export async function loadLocales() {
  const result = [];
  for (const config of locales) {
    const { lang, path } = config;
    if (Intl.getCanonicalLocales(lang)[0] !== lang) throw new Error(`Invalid language: ${lang}`);
    const validPath = config === primary ? path === '' : /^[a-z0-9-]+\/$/.test(path);
    if (!validPath || ['assets/', 'src/', 'docs/', 'api/', 'en/'].includes(path) || result.some(item => item.path === path || item.lang === lang)) {
      throw new Error(`Invalid locale: ${lang}`);
    }
    const load = file => json(`${lang}/${file}`);
    const locale = { ...config, home: await load('home'), ui: await load('ui'), t: await load('docs') };
    if (config.source) {
      Object.assign(locale, { documents, platforms, differences, packageTitles, packageDescriptions });
    } else {
      const caps = await load('capabilities');
      const translate = (items, texts, id, fields) => items.map(item => {
        const text = texts[item[id]];
        const schema = Object.fromEntries(fields.map(field => [field, item[field]]));
        checkKeys(schema, text, `${lang}.${item[id]}`);
        return { ...item, ...Object.fromEntries(fields.map(field => [field, text[field]])) };
      });
      locale.documents = translate(documents, await load('documents'), 'id', ['title', 'group', 'description', 'keywords']);
      locale.platforms = translate(platforms, caps.platforms, 'id', ['status', 'arch', 'description', 'compile', 'run', 'gui', 'ship', 'limit']);
      locale.differences = translate(differences, caps.differences, 'label', ['title', 'description', 'detail', 'linkLabel']);
      locale.packageTitles = await load('packages');
      checkKeys(packageTitles, locale.packageTitles, `${lang}.packages`);
      locale.packageDescriptions = await load('package-descriptions');
      checkKeys(packageDescriptions, locale.packageDescriptions, `${lang}.package-descriptions`);
    }
    result.push(locale);
  }
  const source = result.find(item => item.source);
  for (const locale of result) {
    if (locale.source) continue;
    for (const file of ['home', 'ui', 't']) checkKeys(source[file], locale[file], `${locale.lang}.${file}`);
  }
  const choices = result.map(({ lang, name, path, t }) => ({ lang, name, path, suggestion: t.suggest }));
  return result.map(locale => ({ ...locale, choices }));
}

export function alternateLinks(locale, page, base) {
  if (!base) return '';
  const root = new URL(locale.path ? '../' : './', base);
  return [...locales, { lang: 'x-default', path: primary.path }].map(({ lang, path }) =>
    `<link rel="alternate" hreflang="${lang}" href="${escapeHtml(new URL(path + page, root).href)}">`).join('\n');
}

export function switcher(locale, page) {
  const root = (locale.path ? '../' : '') + (page ? '../' : '');
  const links = locale.choices.map(({ lang, name, path, suggestion }) => {
    const href = root + path + page || './';
    return `<a data-suggest="${escapeHtml(suggestion)}" lang="${lang}" hreflang="${lang}" href="${href}"${lang === locale.lang ? ' aria-current="page"' : ''}>${escapeHtml(name)}</a>`;
  });
  return `<details class="languages"${locale.path ? '' : ' data-default'} data-region-url="${root}api/region" data-dismiss="${escapeHtml(locale.t.dismiss)}"><summary aria-label="${escapeHtml(locale.t.language)}" title="${escapeHtml(locale.t.language)}"><svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="12" r="10"/><ellipse cx="12" cy="12" rx="4.4" ry="10"/><path d="M2 12h20"/></svg><span>${escapeHtml(locale.name)}</span></summary><div>${links.join('')}<small hidden>${escapeHtml(locale.t.region)}<bdi></bdi></small></div></details>`;
}
