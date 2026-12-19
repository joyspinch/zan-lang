import { lstat, readFile, readdir, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { escapeHtml } from './markdown.mjs';
import { alternateLinks } from './locales.mjs';
import { validPurchase } from '../assets/release.js';

const read=path=>readFile(new URL('../'+path,import.meta.url),'utf8');
const json=async path=>JSON.parse(await read(path));
// Values are literal text both in static HTML and in the Zan view compiler.
const h=value=>escapeHtml(value).replaceAll('{','&#123;').replaceAll('}','&#125;');
const external='target="_blank" rel="noopener noreferrer"';
const price=(row,t)=>`<span class="price ${row.pricing}">${t[row.pricing]}</span>`;
const publisherName=(row,t)=>row.publisherId==='official'?t.official:`${t.signed} · ${row.publisherId.slice(0,12)}`;
const home=row=>`../../publishers/${row.publisherId}/`;
const entry=row=>`../../packages/${row.name}/`;
const heading=(text,count)=>`<h2>${text} <span>${count}</span></h2>`;
const field=(label,value)=>`<dt>${label}</dt><dd>${value}</dd>`;
const disclosure=(label,text)=>`<details><summary>${label}</summary><code>${h(text)}</code></details>`;
const publisherKey=/^(official|[0-9a-f]{64})$/;
const packageKey=/^[A-Za-z]\w*(?:\.\w+)*$/;

function courseList(items,t,lang) {
  if(!items.length) return '';
  return heading(t.courses,items.length)+items.map(course=>
    `<a class="row course" href="../../learn/#course-${course.id}"><span><strong>${h(course.title[lang])}</strong>
      <small>${course.lessons.length} ${t.lessons} · ${t[course.pricing]}</small></span>→</a>`).join('');
}

function packageRow(pkg,lang,version,tag='') {
  const older=version!==pkg.version;
  const href=entry(pkg)+(older?'#v'+version:'');
  return `<a class="row package" href="${href}"><span><strong>${h(pkg.name)}</strong>${tag}
    <small>${h(pkg[lang])}</small></span><span class="version-label">v${version} ↗</span></a>`;
}

function publisherPage(group,courses,profile,t,lang) {
  const first=group[0],key=first.publisherId;
  const name=publisherName(first,t);
  const names=new Set(group.map(row=>row.name));
  const related=courses.filter(course=>course.packages.some(pkg=>names.has(pkg)));
  const authors=[...new Set(group.map(row=>row.author))];
  const actions=profile?.website?`<div class="actions"><a href="${h(profile.website)}" ${external}>${t.contact} ↗ ${h(new URL(profile.website).hostname)}</a></div>`:'';
  const body=`<h2>${t.packages} <span id="total" role="status">${group.length}</span></h2>
    <input hidden id="filter" type="search" placeholder="${t.search}" aria-label="${t.search}" maxlength="120">
    <p hidden id="empty">${t.empty}</p>`+group.map(pkg=>
      `<div data-search="${h(pkg.search)}">${packageRow(pkg,lang,pkg.version,price(pkg,t))}</div>`).join('');
  const sidebar=`<h2>${t.author}</h2><p>${authors.map(h).join(' · ')}</p>`+
    (first.publisher?disclosure(t.fingerprint,'sha256:'+key):'')+courseList(related,t,lang);
  return {name,description:profile?.[lang]||t.identity,eyebrow:t.profile,actions,body,sidebar};
}

function packagePage(pkg,lookup,courses,meta,locale,screens,t,lang,assets) {
  const name=pkg.name;
  const description=locale.packageDescriptions[name]||pkg[lang];
  const eyebrow=`<a href="../../packages/">${t.title}</a> / v${pkg.version} ${price(pkg,t)}`;
  const buy=pkg.pricing==='paid'?`<a class="paid" ${external} href="${h(pkg.purchase)}">${t.buy} · ${h(new URL(pkg.purchase).hostname)}</a>`:'';
  const docs=meta?`<a href="../../docs/packages.html#${name.toLowerCase().replace(/[^a-z0-9]+/g,'-')}">${t.readme} →</a>`:
    `<a href="${h(pkg.repository)}/tree/${pkg.gitCommit}#readme" ${external}>README ↗</a>`;
  const actions=`<div class="actions"><a class="primary" href="${h(pkg.download)}">${t.download} ↓</a>${buy}${docs}
    <a href="${h(pkg.repository)}" ${external}>${t.repo} ↗</a><a href="../#${name}">${t.manage}</a></div>`+
    (buy?`<p class="notice">${t.terms}</p>`:'');
  const images=screens.filter(item=>item.name===name && item.gitCommit===pkg.gitCommit && item.publisherId===pkg.publisherId);
  const gallery=images.length?`<h2>${t.screens}</h2>`+images.map(item=>{
    const src=`https://raw.githubusercontent.com/${pkg.repository.slice('https://github.com/'.length)}/${pkg.gitCommit}/${item.path}`;
    return `<a href="${h(src)}" ${external}><img class="screen" src="${h(src)}" alt="${h(item[lang])}" loading="lazy" referrerpolicy="no-referrer"></a>`;
  }).join(''):'';
  const dependencies=pkg.dependencies.map(dep=>{
    const [id,version]=dep.split('@'),target=lookup.get(id);
    if(!target || !(version===target.version || target.history?.some(old=>old.version===version))) return `<p>${h(dep)}</p>`;
    return packageRow(target,lang,version);
  });
  const releases=[pkg,...(pkg.history||[])].map(item=>
    `<div class="version" id="v${item.version}"><a href="${h(pkg.repository)}/archive/${item.gitCommit}.zip">v${item.version} ↓</a>
    ${item===pkg?`<span>${t.current}</span>`:''}${price(item,t)}
    <a href="${h(pkg.repository)}/commit/${item.gitCommit}" ${external}><code>${item.gitCommit.slice(0,9)} ↗</code></a></div>`+
    (item!==pkg?disclosure(t.digest,item.integrity):''));
  const body=`<h2>${t.install}</h2>
    <div class="bar">zan-pm<button hidden class="copy" data-done="${t.copied}" data-fail="${t.failed}">${t.copy}</button></div>
    <pre><code>${h(pkg.command)}</code></pre>${gallery}
    ${heading(t.deps,dependencies.length)}${dependencies.join('')||`<p>${t.none}</p>`}
    ${heading(t.versions,releases.length)}${releases.join('')}`;
  const related=courses.filter(course=>course.packages.includes(name));
  const icon=pkg.publisher?'':`<img alt="" width="38" height="38" src="${assets}/mark.svg">`;
  const namespaces=meta?.namespaces?.length?disclosure(t.namespaces,meta.namespaces.join(' · ')):'';
  const sidebar=`<h2>${t.publisher}</h2><a class="publisher" href="${home(pkg)}">${icon}<span><b>${h(publisherName(pkg,t))}</b>
    <small>${t.profile} →</small></span></a>`+courseList(related,t,lang)+
    `<h2>${t.metadata}</h2><dl>${field(t.author,h(pkg.author))}${field(t.version,'v'+pkg.version)}${field(t.license,h(pkg.license))}
    ${field(t.commit,`<a href="${h(pkg.repository)}/commit/${pkg.gitCommit}" ${external}>${pkg.gitCommit.slice(0,9)} ↗</a>`)}</dl>`+
    namespaces+disclosure(t.digest,pkg.integrity)+(pkg.publisher?disclosure(t.fingerprint,'sha256:'+pkg.publisherId):'');
  return {name,description,eyebrow,actions,body,sidebar};
}

const marker='<!doctype html>\n<!-- Zan catalog view -->';
// Remove only pages owned by this generator. Never traverse a symlink or delete a tree.
async function removeOld(folder,expected,pattern,views=false) {
  for(const item of await readdir(folder,{withFileTypes:true})) {
    if(!pattern.test(item.name) || expected.has(item.name)) continue;
    if(item.isSymbolicLink()) throw Error('Unexpected catalog symlink '+item.name);
    if(views?!item.isFile():!item.isDirectory()) continue;
    const path=join(folder,item.name,views?'':'index.html');
    const info=await lstat(path).catch(error=>{if(error.code!=='ENOENT') throw error;});
    if(!info) continue;
    if(!info.isFile() || !(await readFile(path,'utf8')).startsWith(marker)) throw Error('Unexpected catalog output '+path);
    await unlink(path);
  }
}

export async function buildShowcase({output,languages,releases,courses,catalog,ensureDirectory,site,source}) {
  const {profiles,screens}=source??await json('snapshots/showcase.json');
  const translated=row=>['zh','en'].every(key=>typeof row[key]==='string' && row[key].trim());
  for(const [key,profile] of Object.entries(profiles)) {
    if(!publisherKey.test(key) || !translated(profile) || (profile.website && !validPurchase(profile.website))) throw Error('Invalid publisher profile '+key);
  }
  for(const item of screens) {
    if(!publisherKey.test(item.publisherId) || !packageKey.test(item.name) || !/^[0-9a-f]{40}$/.test(item.gitCommit) ||
      !/^(?:[\w-]+\/)*[\w-]+\.(png|jpe?g|webp)$/.test(item.path) || !translated(item)) throw Error('Invalid package screenshot');
  }
  const template=(await read('views/Showcase.html')).replaceAll('\r\n','\n');
  const lookup=new Map(releases.map(pkg=>[pkg.name,pkg]));
  const metadata=new Map(catalog.map(pkg=>[pkg.name,pkg]));
  const groups=new Map();
  for(const pkg of releases) {
    if(!packageKey.test(pkg.name) || !publisherKey.test(pkg.publisherId)) throw Error('Invalid catalog route');
    if(!groups.has(pkg.publisherId)) groups.set(pkg.publisherId,[]);
    groups.get(pkg.publisherId).push(pkg);
  }
  const views=join(output,'../zan-site-mvc/views'),keys=new Set(),pages=[];
  for (const locale of languages) {
    const {path,lang}=locale,code=lang==='zh-CN'?'zh':'en';
    const t={...await json(`i18n/${lang}/center.json`),...await json(`i18n/${lang}/showcase.json`)};
    const assets=(path?'../../../':'../../')+'assets';
    const base=site && new URL(path,site);
    async function emit(folder,key,stem,parts) {
      const route=`${folder}/${key}/`;
      const alternate=(path?'../../../':'../../zh-cn/')+route;
      const seo=base?`<link rel="canonical" href="${h(new URL(route,base).href)}">\n${alternateLinks(locale,route,base)}`:'';
      const content={...parts,name:h(parts.name),description:h(parts.description),assets,alternate,seo};
      const html=template.replace(/@@(\w+)/g,(_,field)=>{
        if(Object.hasOwn(content,field)) return content[field];
        if(typeof t[field]!=='string') throw Error('Missing showcase label '+field);
        return h(t[field]);
      });
      const dir=join(output,path,folder,key);
      const file=`${stem}.${key}.${code}.html`;
      await ensureDirectory(dir);
      await writeFile(join(dir,'index.html'),html);
      await writeFile(join(views,file),html);
      keys.add(file);
      pages.push(path+route);
    }
    const packages=join(output,path,'packages'),publishers=join(output,path,'publishers');
    await ensureDirectory(packages);
    await ensureDirectory(publishers);
    for(const pkg of releases) {
      await emit('packages',pkg.name,'Package',packagePage(pkg,lookup,courses,metadata.get(pkg.name),locale,screens,t,code,assets));
    }
    for(const [id,group] of groups) {
      await emit('publishers',id,'Publisher',publisherPage(group,courses,profiles[id],t,code));
    }
    await removeOld(packages,lookup,packageKey);
    await removeOld(publishers,groups,publisherKey);
  }
  await removeOld(views,keys,/^(Package|Publisher)\.[\w.]+\.(en|zh)\.html$/,true);
  return pages;
}
