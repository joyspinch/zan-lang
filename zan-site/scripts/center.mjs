import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { escapeHtml } from './markdown.mjs';

const json = async name => JSON.parse(await readFile(new URL(name, import.meta.url), 'utf8'));
const optional = {
  'Zan.Sdk.Wechat': '微信支付、公众号、小程序与企业微信接口',
  'Zan.Sdk.Jd': '京东开放平台接口', 'Zan.Sdk.OceanEngine': '巨量引擎营销接口',
  'Zan.Sdk.Jushuitan': '聚水潭开放平台接口', 'Zan.Sdk.Taobao': '淘宝开放平台接口',
};

// Only reviewed releases enter the download index. Never infer ownership from a local folder.
export function releaseIndex(entries, languages) {
  const versions = new Set(entries.map(p => `${p.name}@${p.version}`));
  const names = new Set();
  return entries.map(p => {
    const {name, version, source, gitCommit, integrity, dependencies, author, license, pricing, purchase = ''} = p;
    const repo = /^github:([\w-]+)\/([\w.-]+)#main$/.exec(source);
    if (!repo || !/^[A-Za-z]\w*(?:\.\w+)*$/.test(name) || names.has(name.toLowerCase()) ||
        (name.toLowerCase().startsWith('zan.') && repo[1] !== 'joyspinch') || !/^\d+\.\d+\.\d+$/.test(version) ||
        !/^[a-f0-9]{40}$/.test(gitCommit) || !/^sha256:[a-f0-9]{64}$/.test(integrity) || !license || !author ||
        !dependencies.every(d => versions.has(d)) || !['free','paid'].includes(pricing) ||
        (pricing === 'paid' ? new URL(purchase).protocol !== 'https:' : purchase !== '')) throw Error(`Invalid release ${name}`);
    names.add(name.toLowerCase());
    const repository = `https://github.com/${repo[1]}/${repo[2]}`;
    const [en, zh] = ['en','zh-CN'].map(lang => languages.find(l => l.lang === lang).packageTitles[name] ||
      (lang === 'zh-CN' && optional[name]) || p.description);
    const search = [name, en, zh, p.description, author, ...(p.namespaces ?? [])].join(' ').toLowerCase();
    const command = `zan-pm add ${name} "${version}" --source "github:${repo[1]}/${repo[2]}#${gitCommit}"\nzan-pm install --registry github:joyspinch\nzan-pm verify`;
    return {name, version, source, gitCommit, integrity, dependencies, author, license, pricing, purchase,
      en, zh, search, command, repository, download: `${repository}/archive/${gitCommit}.zip`, requires: dependencies.join(', ') || '—'};
  }).sort((a,b) => a.name.localeCompare(b.name, 'en'));
}

export async function buildCenter(output, languages, ensureDirectory) {
  const pinned = await json('../../tools/sdk_packages/zan.lock');
  const metadata = new Map((await json('../snapshots/packages.json')).packages.map(p => [p.name,p]));
  const entries = pinned.packages.map(pin => {
    const pkg = metadata.get(pin.name);
    if (!pkg || pkg.version !== pin.version || pkg.license !== 'MIT') throw Error(`Review SDK metadata for ${pin.name}`);
    return {...pkg, ...pin, pricing: 'free'};
  });
  const packages = releaseIndex(entries.concat(await json('../snapshots/extensions.json')), languages);
  const views = join(output, '../zan-site-mvc/views');
  for (const dir of ['api','api/v1','../zan-site-mvc','../zan-site-mvc/views']) await ensureDirectory(join(output, dir));
  await writeFile(join(output, 'api/v1/packages.json'), JSON.stringify({schema: 1, packages}));
  const template = await readFile(new URL('../views/Packages.Index.html', import.meta.url), 'utf8');
  for (const {path,lang} of languages) {
    const locale = lang === 'zh-CN' ? 'zh' : 'en';
    const text = await json(`../i18n/${lang}/center.json`);
    const view = template.replaceAll('@@root', path ? '../../' : '../').replaceAll('@@switchPath', path ? '../../packages/' : '../zh-cn/packages/')
      .replace(/@@(\w+)/g, (_,key) => escapeHtml(text[key] ?? (()=>{throw Error(`Missing ${key}`)})()));
    await writeFile(join(views, `Packages.Index.${locale}.html`), view);
    // Static hosts use the same view and the same release snapshot as the MVC origin.
    const fallback = view.replace('{{total}}', packages.length).replace(/{{#each packages}}([\s\S]*?){{\/each}}/, (_,row) =>
      packages.map(pkg => row.replace(/{{(\w+)}}/g, (_,key) => escapeHtml(key === 'summary' ? pkg[locale] : pkg[key]))).join(''));
    await ensureDirectory(join(output, path));
    await ensureDirectory(join(output, path, 'packages'));
    await writeFile(join(output, path, 'packages/index.html'), fallback);
  }
  return packages.length;
}
