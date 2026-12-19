import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { lessonTargets, publicCourses, topics } from './courses.mjs';
import { escapeHtml } from './markdown.mjs';
import { alternateLinks } from './locales.mjs';

const read=path=>readFile(new URL('../'+path,import.meta.url),'utf8');
const html=value=>escapeHtml(value).replaceAll('{','&#123;').replaceAll('}','&#125;');
const external='target="_blank" rel="noopener noreferrer"';
const number=i=>String(i+1).padStart(2,'0');
function renderArticle(row,t,lang,root) {
  const {id,topic,pricing,lessons,packages,cover,video,sample}=row;
  const art=cover || (topic==='start'?root+'assets/zanzi-hero.png':'');
  const image=art?`<img class="${cover?'cover':'mascot'}" alt="" loading="lazy" referrerpolicy="no-referrer" src="${html(art)}">`:'';
  const watch=video?`<div class="provider"><a ${external} href="${html(video)}">${html(pricing==='paid'?t.subscribe:t.watch)} ↗</a>
    <span>${html(new URL(video).hostname)} · ${html(t.offsite)}</span></div>`:'';
  const items=lessons.map((lesson,n)=>{
    const href=lesson.href[lang];
    const offsite=href.startsWith('https:');
    const key=createHash('sha256').update(JSON.stringify(lesson)).digest('hex').slice(0,20);
    return `<li><span>${number(n)}</span><a href="${html(href)}" ${offsite?external:''}>${html(lesson[lang])}${offsite?' · '+html(new URL(href).hostname)+' ↗':' →'}</a>
      <input type="checkbox" hidden data-key="${key}" title="${html(t.complete)}" aria-label="${html(t.complete+' · '+lesson[lang])}"></li>`;
  }).join('\n');
  const source=sample?`<div class="resource"><h3>${html(t.source)}</h3><code>${html(sample)}</code><a href="https://github.com/joyspinch/zanlang" ${external}>${html(t.getSdk)} ↗</a></div>`:'';
  const related=packages.length?`<div class="resource"><h3>${html(t.related)}</h3>${packages.map(name=>`<a href="../packages/${html(name)}/">${html(name)} →</a>`).join('')}</div>`:'';
  return `<article id="course-${id}" data-id="${id}" data-topic="${topic}" data-price="${pricing}">
    <div class="banner"><div><span>${html(t.topics[topic])} &nbsp;/&nbsp; ${html(video?t.video:t.guide)} &nbsp;/&nbsp; ${html(t[pricing])}</span>
    <h2>${html(row.title[lang])}</h2><p>${html(row.intro[lang])}</p></div>${image}</div>${watch}
    <div class="heading"><h3>${html(t.outline)}</h3><small aria-live="polite"></small></div>
    <ol>${items}</ol>${source}${related}</article>`;
}

export function renderLearning(template,rows,t,lang,seo='') {
  const root=lang==='zh'?'../../':'../';
  const parts={seo,assets:root+'assets',alternate:lang==='zh'?'../../learn/':'../zh-cn/learn/',total:rows.length,
    options:topics.map(topic=>`<option value="${topic}">${html(t.topics[topic])}</option>`).join(''),
    index:rows.map((row,i)=>`<a href="#course-${row.id}"><span>${number(i)}</span><div><strong>${html(row.title[lang])}</strong>
      <small>${html(t.topics[row.topic])} · ${row.lessons.length} ${html(t.units)} · ${html(t[row.pricing])}</small></div></a>`).join('\n'),
    articles:rows.map(row=>renderArticle(row,t,lang,root)).join('\n')};
  return template.replace(/@@(\w+)/g,(_,key)=>{
    if (Object.hasOwn(parts,key)) return parts[key];
    if (typeof t[key]!=='string') throw Error('Missing learning label '+key);
    return html(t[key]);
  });
}

export async function buildLearning(output,languages,chapters,ensureDirectory,site) {
  const {packages}=JSON.parse(await readFile(join(output,'api/v1/packages.json'),'utf8'));
  const rows=JSON.parse(await read('snapshots/courses.json'));
  const courses=publicCourses(rows,lessonTargets(chapters),packages.map(row=>row.name));
  await writeFile(join(output,'api/v1/courses.json'),JSON.stringify({schema:1,courses}));
  const template=await read('views/Learn.Index.html');
  for (const {lang,path} of languages) {
    const t=JSON.parse(await read(`i18n/${lang}/learn.json`));
    const locale=lang==='zh-CN'?'zh':'en';
    const base=site && new URL(path,site);
    const seo=base?`<link rel="canonical" href="${html(new URL('learn/',base).href)}">\n${alternateLinks({path},'learn/',base)}`:'';
    const page=renderLearning(template,courses,t,locale,seo);
    const dest=join(output,path,'learn');
    await ensureDirectory(dest);
    await writeFile(join(dest,'index.html'),page);
    await writeFile(join(output,`../zan-site-mvc/views/Learn.Index.${locale}.html`),page);
  }
  return courses;
}
