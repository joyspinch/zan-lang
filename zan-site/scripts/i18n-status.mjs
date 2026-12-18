// Offline change detection. No API call, and no writes unless --record is explicit.
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { loadLocales } from './locales.mjs';

const locales = await loadLocales();
const source = locales.find(item => item.source);
const translations = locales.filter(item => !item.source);
const args = process.argv.slice(2);
const record = args.includes('--record');
const requested = args.find(arg => arg.startsWith('--lang='))?.slice(7);
if (requested && !translations.some(item => item.lang === requested)) throw new Error(`Unknown language: ${requested}`);
if (record && !requested) throw new Error('Pass --lang=<locale> to record the source baseline');
const hash = value => createHash('sha256').update(value).digest('hex');
const baseline = {};
for (const key of ['home', 'ui', 't', 'documents', 'platforms', 'differences', 'packageTitles', 'packageDescriptions']) {
  baseline[key === 't' ? 'docs.json' : key] = hash(JSON.stringify(source[key]));
}
const chapters = source.documents.filter(item => !item.generated);
for (const { id } of chapters) {
  const file = `docs/${id}.md`;
  const body = await readFile(new URL(`../${file}`, import.meta.url), 'utf8');
  baseline[file] = hash(body.replace(/\r\n/g, '\n'));
}
for (const { lang, home, ui } of [source, ...translations]) {
  if (requested && lang !== requested) continue;
  console.log(`${lang}: ${Object.keys(home).length} homepage keys, ${Object.keys(ui).length} UI keys, ${chapters.length} Markdown sources`);
  if (lang === source.lang) continue;
  const url = new URL(`../i18n/${lang}/source-hashes.json`, import.meta.url);
  const previous = JSON.parse(await readFile(url, 'utf8').catch(error => {
    if (error.code !== 'ENOENT') throw error;
    return '{}';
  }));
  const changed = Object.keys(baseline).filter(key => baseline[key] !== previous[key]);
  console.log(changed.length ? `Source updates to review: ${changed.join(', ')}` : 'Source baseline matches.');
  if (record) await writeFile(url, JSON.stringify(baseline, null, 2) + '\n');
}
