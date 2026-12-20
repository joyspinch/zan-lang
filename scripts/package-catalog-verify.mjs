import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { checkUpdate, validPurchase, verifyRelease } from '../zan-site/wwwroot/assets/release.js';

const readJson = async relPath =>
  JSON.parse(await readFile(new URL(relPath, import.meta.url), 'utf8'));

const optionalZh = {
  'Zan.Sdk.Wechat': '微信支付、公众号、小程序与企业微信接口',
  'Zan.Sdk.Jd': '京东开放平台接口',
  'Zan.Sdk.OceanEngine': '巨量引擎营销接口',
  'Zan.Sdk.Jushuitan': '聚水潭开放平台接口',
  'Zan.Sdk.Taobao': '淘宝开放平台接口',
};

const ghPrefix = 'https:' + '//github.com/';

export async function loadLocales() {
  const enTitles = await readJson('../zan-site/i18n/en/packages.json');
  const zhTitles = await readJson('../zan-site/i18n/zh-CN/packages.json');
  return [
    { lang: 'en', path: '', packageTitles: enTitles },
    { lang: 'zh-CN', path: 'zh-cn/', packageTitles: zhTitles },
  ];
}

export function releaseIndex(entries, languages, releases = []) {
  const versions = new Set([...entries, ...releases].map(p => `${p.name}@${p.version}`));
  const names = new Set();
  return entries.map(p => {
    const {
      name, version, source, gitCommit, integrity,
      dependencies, author, license, pricing, purchase = '',
    } = p;
    const repo = /^github:([\w-]+)\/([\w.-]+)#main$/.exec(source);
    if (!repo || !/^[A-Za-z]\w*(?:\.\w+)*$/.test(name) || names.has(name.toLowerCase()) ||
        (name.toLowerCase().startsWith('zan.') && repo[1] !== 'joyspinch') ||
        !/^\d+\.\d+\.\d+$/.test(version) || !/^[a-f0-9]{40}$/.test(gitCommit) ||
        !/^sha256:[a-f0-9]{64}$/.test(integrity) || !license || !author ||
        !dependencies.every(d => versions.has(d)) || !['free', 'paid'].includes(pricing) ||
        (pricing === 'paid' ? !validPurchase(purchase) : purchase !== '')) {
      throw Error(`Invalid release ${name}`);
    }
    names.add(name.toLowerCase());
    const repository = `${ghPrefix}${repo[1]}/${repo[2]}`;
    const [en, zh] = ['en', 'zh-CN'].map(lang =>
      languages.find(l => l.lang === lang)?.packageTitles?.[name] ||
      (lang === 'zh-CN' && optionalZh[name]) ||
      p.description);
    const search = [name, en, zh, p.description, author, ...(p.namespaces ?? [])].join(' ').toLowerCase();
    const command = `zan-pm add ${name} "${version}" --source "github:${repo[1]}/${repo[2]}#${gitCommit}"\nzan-pm install --registry github:joyspinch\nzan-pm verify`;
    const provenance = p.publisher
      ? {
          publisher: p.publisher,
          signature: p.signature,
          description: p.description,
          history: releases
            .filter(r => r.name === name && r.version !== version)
            .map(r => ({
              version: r.version,
              gitCommit: r.gitCommit,
              integrity: r.integrity,
              pricing: r.pricing,
            }))
            .reverse(),
        }
      : {};
    const publisherId = p.publisher
      ? createHash('sha256').update(p.publisher, 'hex').digest('hex')
      : (name.startsWith('Zan.') && repo[1] === 'joyspinch' ? 'official' : '');
    return {
      name, version, source, gitCommit, integrity, dependencies, author, license,
      pricing, purchase, publisherId, ...provenance, en, zh, search, command,
      repository, download: `${repository}/archive/${gitCommit}.zip`,
      requires: dependencies.join(', ') || '—',
    };
  }).sort((a, b) => a.name.localeCompare(b.name, 'en'));
}

export async function reviewedIndex(official, releases, languages) {
  const current = new Map();
  for (const pkg of releases) {
    await verifyRelease(pkg);
    const id = pkg.name.toLowerCase();
    const old = checkUpdate(pkg, [...official, ...current.values()]);
    const history = old?.history ?? [];
    if (old) history.push({ version: old.version });
    current.set(id, { ...pkg, history });
  }
  return releaseIndex([...official, ...current.values()], languages, releases);
}

export function requireAppendOnly(previous, next) {
  if (!Array.isArray(previous) || !Array.isArray(next) || next.length < previous.length ||
      previous.some((pkg, i) => JSON.stringify(pkg) !== JSON.stringify(next[i]))) {
    throw Error('Published releases cannot be removed, reordered or edited. Append a new signed version.');
  }
}

export function visibility(packages, releases, events) {
  if (!Array.isArray(events)) throw Error('Invalid moderation history');
  const hidden = new Set();
  const blocked = new Set();
  const dependents = new Map();
  for (const event of events) {
    const { name, version, action, at } = event;
    if (Object.keys(event).length !== 4 || !['hide', 'restore'].includes(action) ||
        !releases.some(p => p.name === name && p.version === version) ||
        typeof at !== 'string' || new Date(at).toISOString() !== at ||
        hidden.has(name) === (action === 'hide')) {
      throw Error('Invalid moderation history');
    }
    if (action === 'hide') hidden.add(name);
    else hidden.delete(name);
  }
  for (const pkg of releases) {
    const key = `${pkg.name}@${pkg.version}`;
    if (hidden.has(pkg.name)) blocked.add(key);
    for (const dep of pkg.dependencies) {
      if (!dependents.has(dep)) dependents.set(dep, []);
      dependents.get(dep).push(key);
    }
  }
  for (const key of blocked) {
    for (const dependent of dependents.get(key) ?? []) blocked.add(dependent);
  }
  const visible = packages
    .filter(pkg => !blocked.has(`${pkg.name}@${pkg.version}`))
    .map(pkg => pkg.history
      ? { ...pkg, history: pkg.history.filter(old => !blocked.has(`${pkg.name}@${old.version}`)) }
      : pkg);
  return { hidden, blocked, visible };
}

export async function catalog(languages, releases, events) {
  languages ??= await loadLocales();
  const pinned = await readJson('../tools/sdk_packages/zan.lock');
  const metadata = new Map(
    (await readJson('../zan-site/snapshots/packages.json')).packages.map(p => [p.name, p]),
  );
  const entries = pinned.packages.map(pin => {
    const pkg = metadata.get(pin.name);
    if (!pkg || pkg.version !== pin.version || pkg.license !== 'MIT') {
      throw Error(`Review SDK metadata for ${pin.name}`);
    }
    return { ...pkg, ...pin, pricing: 'free' };
  });
  const extra = await readJson('../zan-site/snapshots/extensions.json');
  if (extra.some(p => !p.name.startsWith('Zan.') || p.publisher)) {
    throw Error('Use signed releases for third-party packages');
  }
  releases ??= await readJson('../zan-site/snapshots/releases.json');
  events ??= await readJson('../zan-site/snapshots/moderation.json');
  const packages = await reviewedIndex(entries.concat(extra), releases, languages);
  return visibility(packages, releases, events).visible;
}
