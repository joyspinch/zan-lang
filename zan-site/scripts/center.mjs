import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { escapeHtml } from './markdown.mjs';
import { checkUpdate, validPurchase, verifyRelease } from '../assets/release.js';

const json = async name => JSON.parse(await readFile(new URL(name, import.meta.url), 'utf8'));
const optional = {
  'Zan.Sdk.Wechat': '微信支付、公众号、小程序与企业微信接口',
  'Zan.Sdk.Jd': '京东开放平台接口', 'Zan.Sdk.OceanEngine': '巨量引擎营销接口',
  'Zan.Sdk.Jushuitan': '聚水潭开放平台接口', 'Zan.Sdk.Taobao': '淘宝开放平台接口',
};

// Only reviewed releases enter the download index. Never infer ownership from a local folder.
export function releaseIndex(entries, languages, releases = []) {
  const versions = new Set([...entries,...releases].map(p => `${p.name}@${p.version}`));
  const names = new Set();
  return entries.map(p => {
    const {name, version, source, gitCommit, integrity, dependencies, author, license, pricing, purchase = ''} = p;
    const repo = /^github:([\w-]+)\/([\w.-]+)#main$/.exec(source);
    if (!repo || !/^[A-Za-z]\w*(?:\.\w+)*$/.test(name) || names.has(name.toLowerCase()) ||
        (name.toLowerCase().startsWith('zan.') && repo[1] !== 'joyspinch') || !/^\d+\.\d+\.\d+$/.test(version) ||
        !/^[a-f0-9]{40}$/.test(gitCommit) || !/^sha256:[a-f0-9]{64}$/.test(integrity) || !license || !author ||
        !dependencies.every(d => versions.has(d)) || !['free','paid'].includes(pricing) ||
        (pricing === 'paid' ? !validPurchase(purchase) : purchase !== '')) throw Error(`Invalid release ${name}`);
    names.add(name.toLowerCase());
    const repository = `https://github.com/${repo[1]}/${repo[2]}`;
    const [en, zh] = ['en','zh-CN'].map(lang => languages.find(l => l.lang === lang).packageTitles[name] ||
      (lang === 'zh-CN' && optional[name]) || p.description);
    const search = [name, en, zh, p.description, author, ...(p.namespaces ?? [])].join(' ').toLowerCase();
    const command = `zan-pm add ${name} "${version}" --source "github:${repo[1]}/${repo[2]}#${gitCommit}"\nzan-pm install --registry github:joyspinch\nzan-pm verify`;
    const provenance = p.publisher ? {publisher:p.publisher, signature:p.signature, description:p.description,
      history:releases.filter(r=>r.name===name && r.version!==version).map(r=>({
        version:r.version, gitCommit:r.gitCommit, integrity:r.integrity, pricing:r.pricing
      })).reverse()} : {};
    const publisherId = p.publisher ? createHash('sha256').update(p.publisher,'hex').digest('hex') :
      (name.startsWith('Zan.') && repo[1]==='joyspinch' ? 'official' : '');
    return {name, version, source, gitCommit, integrity, dependencies, author, license, pricing, purchase, publisherId, ...provenance,
      en, zh, search, command, repository, download: `${repository}/archive/${gitCommit}.zip`, requires: dependencies.join(', ') || '—'};
  }).sort((a,b) => a.name.localeCompare(b.name, 'en'));
}

// Keep the consumer API at one current row per name. All historical rows are
// independently signed and must retain the original repository and publisher.
export async function reviewedIndex(official, releases, languages) {
  const current = new Map();
  for (const pkg of releases) {
    await verifyRelease(pkg);
    const id = pkg.name.toLowerCase();
    const old = checkUpdate(pkg,[...official,...current.values()]);
    const history = old?.history ?? [];
    if (old) history.push({version:old.version});
    current.set(id,{...pkg,history});
  }
  return releaseIndex([...official,...current.values()],languages,releases);
}

export function requireAppendOnly(previous, next) {
  if (!Array.isArray(previous) || !Array.isArray(next) || next.length<previous.length ||
      previous.some((pkg,i)=>JSON.stringify(pkg)!==JSON.stringify(next[i]))) {
    throw Error('Published releases cannot be removed, reordered or edited. Append a new signed version.');
  }
}

// Delisting preserves the signed history and the owner's claim on the name.
// Follow exact version edges so older archives cannot reintroduce a hidden dependency.
export function visibility(packages,releases,events) {
  if (!Array.isArray(events)) throw Error('Invalid moderation history');
  const hidden = new Set(), blocked = new Set();
  const dependents = new Map();
  for (const event of events) {
    const {name,version,action,at} = event;
    if (Object.keys(event).length!==4 || !['hide','restore'].includes(action) ||
        !releases.some(p=>p.name===name && p.version===version) ||
        typeof at!=='string' || new Date(at).toISOString()!==at ||
        hidden.has(name)===(action==='hide')) throw Error('Invalid moderation history');
    if (action==='hide') hidden.add(name);
    else hidden.delete(name);
  }
  for (const pkg of releases) {
    const key = `${pkg.name}@${pkg.version}`;
    if (hidden.has(pkg.name)) blocked.add(key);
    for (const dep of pkg.dependencies) {
      if (!dependents.has(dep)) dependents.set(dep,[]);
      dependents.get(dep).push(key);
    }
  }
  for (const key of blocked) {
    for (const dependent of dependents.get(key) ?? []) blocked.add(dependent);
  }
  const visible = packages.filter(pkg=>!blocked.has(`${pkg.name}@${pkg.version}`)).map(pkg=>
    pkg.history ? {...pkg,history:pkg.history.filter(old=>!blocked.has(`${pkg.name}@${old.version}`))} : pkg);
  return {hidden,blocked,visible};
}

export async function catalog(languages, releases, events) {
  const pinned = await json('../../tools/sdk_packages/zan.lock');
  const metadata = new Map((await json('../snapshots/packages.json')).packages.map(p => [p.name,p]));
  const entries = pinned.packages.map(pin => {
    const pkg = metadata.get(pin.name);
    if (!pkg || pkg.version !== pin.version || pkg.license !== 'MIT') throw Error(`Review SDK metadata for ${pin.name}`);
    return {...pkg, ...pin, pricing: 'free'};
  });
  const extra = await json('../snapshots/extensions.json');
  if (extra.some(p=>!p.name.startsWith('Zan.') || p.publisher)) throw Error('Use signed releases for third-party packages');
  releases ??= await json('../snapshots/releases.json');
  events ??= await json('../snapshots/moderation.json');
  const packages = await reviewedIndex(entries.concat(extra), releases, languages);
  return visibility(packages,releases,events).visible;
}

export async function buildCenter(output, languages, ensureDirectory) {
  const packages = await catalog(languages);
  const views = join(output, '../zan-site-mvc/views');
  for (const dir of ['api','api/v1','../zan-site-mvc','../zan-site-mvc/views']) await ensureDirectory(join(output, dir));
  await writeFile(join(output, 'api/v1/packages.json'), JSON.stringify({schema: 1, packages}));
  const template = await readFile(new URL('../views/Packages.Index.html', import.meta.url), 'utf8');
  const publish = await readFile(new URL('../views/Developers.Index.html', import.meta.url), 'utf8');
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
    const labels = await json(`../i18n/${lang}/developers.json`);
    const developer = publish.replaceAll('@@root', path ? '../../' : '../')
      .replaceAll('@@switchPath', path ? '../../developers/' : '../zh-cn/developers/')
      .replace(/@@(\w+)/g, (_,key) => escapeHtml(labels[key] ?? text[key] ?? (()=>{throw Error(`Missing ${key}`)})()));
    await writeFile(join(views, `Developers.Index.${locale}.html`),developer);
    await ensureDirectory(join(output,path,'developers'));
    await writeFile(join(output,path,'developers/index.html'),developer.replace('{{total}}',packages.length));
  }
  return packages;
}
