import { createHash } from 'node:crypto';
import { existsSync, statSync, readFileSync, writeFileSync, renameSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { documents } from '../src/documentation.js';
import { renderMarkdown } from './markdown.mjs';
import { catalog } from './center.mjs';
import { loadLocales } from './locales.mjs';

const site=fileURLToPath(new URL('../',import.meta.url));
export const topics=['start','language','gui','web','data','game','ai'];
const fail=reason=>{ throw Error(reason); };
const text=(s,size)=>typeof s==='string' && s.length>0 && s.length<=size && s.trim()===s && !/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(s);
const shape=(row,keys)=>row && typeof row==='object' && !Array.isArray(row) && Object.keys(row).length===keys.length && keys.every(k=>Object.hasOwn(row,k));
const bilingual=(row,max)=>shape(row,['zh','en']) && text(row.zh,max) && text(row.en,max);
function external(link) {
  if (!text(link,1024) || !/^https:\/\/[^/\\\s]/.test(link) || /[\\\s]/.test(link)) return false;
  try {
    const url=new URL(link);
    return !!url.hostname && !url.username && !url.password;
  } catch { return false; }
}

// Course references use the English document slug as a stable key. Resolve each
// language against the actual generated heading list rather than guessing a slug.
export function lessonTargets(chapters) {
  const links=new Map();
  for(const doc of documents.filter(doc=>!doc.generated)) {
    const headings=(lang,path)=>chapters ? chapters[lang][doc.id].headings :
      renderMarkdown(readFileSync(join(site,path,'docs',doc.id+'.md'),'utf8').replace(/\r\n/g,'\n')).headings;
    const en=headings('en','i18n/en'),zh=headings('zh-CN','');
    for (const [i,heading] of en.entries()) {
      if(heading.level!==2) continue;
      if(zh[i]?.level!==heading.level) fail('文档章节不匹配 '+doc.id);
      const key=doc.id+'#'+heading.id,base=`../docs/${doc.id}.html#`;
      links.set(key,{en:base+heading.id,zh:base+zh[i].id,label:doc.title+' / '+zh[i].title});
    }
  }
  return links;
}

export function validateCourse(row,links) {
  if (!shape(row,['id','topic','pricing','state','title','intro','cover','video','sample','lessons','packages']) ||
      typeof row.id!=='string' || !/^[a-z][a-z0-9-]{0,47}$/.test(row.id)) fail('课程标识须以小写字母开头，最多 48 位，仅限小写字母、数字和短横线');
  if (!topics.includes(row.topic) || !['free','paid'].includes(row.pricing) || !['draft','published','archived'].includes(row.state)) fail('无效的分类、收费方式或发布状态');
  if (!bilingual(row.title,100) || !bilingual(row.intro,480)) fail('请填写双语标题和简介，标题最多 100 字，简介最多 480 字');
  if ([row.cover,row.video].some(link=>link!=='' && !external(link))) fail('封面和课程地址须为不含登录信息的 HTTPS 链接');
  if (row.state==='published' && row.pricing==='paid' && !row.video) fail('付费课程发布前须填写外部订阅地址');
  if (row.sample!=='') {
    if (!text(row.sample,140) || !/^(examples|templates)(\/[a-zA-Z0-9_-]+)+$/.test(row.sample)) fail('请填写 examples/ 或 templates/ 下的项目目录');
    const sample=join(site,'..',row.sample);
    if (row.state==='published' && existsSync(join(site,'..','src','compiler')) &&
        !statSync(sample,{throwIfNoEntry:false})?.isDirectory()) fail('找不到示例目录 '+row.sample);
  }
  if (!Array.isArray(row.packages) || row.packages.length>12 || new Set(row.packages).size!==row.packages.length ||
      row.packages.some(pkg=>!text(pkg,127) || !/^[A-Za-z]\w*(\.\w+)*$/.test(pkg))) fail('请检查关联包名称，最多 12 个且不能重复');
  if (!Array.isArray(row.lessons) || row.lessons.length>40 || (!row.lessons.length && row.state==='published')) fail('发布课程需要 1 至 40 个章节');
  const seen=new Set();
  for(const lesson of row.lessons) {
    if(!shape(lesson,['zh','en','link']) || !text(lesson.zh,120) || !text(lesson.en,120)) fail('请填写双语章节标题，每个标题最多 120 字');
    const oldDoc=row.state!=='published' && text(lesson.link,1024) && /^[a-z0-9-]+#[a-z0-9-]+$/.test(lesson.link);
    if(!links.has(lesson.link) && !oldDoc && !external(lesson.link)) fail('请选择有效的文档章节或填写公开 HTTPS 地址');
    const key=JSON.stringify([lesson.zh,lesson.en,lesson.link]);
    if(seen.has(key)) fail('同一课程中不能重复添加完全相同的章节');
    seen.add(key);
  }
  if(Buffer.byteLength(JSON.stringify(row))>15000) fail('课程内容过长，请缩短链接或拆分课程');
}

export function publicCourses(rows,links,packages) {
  const ids=new Set();
  const published=[];
  for (const row of rows) {
    validateCourse(row,links);
    if (ids.has(row.id)) fail('课程标识重复 '+row.id);
    ids.add(row.id);
    if (row.state!=='published') continue;
    const {state,lessons,...course}=row;
    course.packages=row.packages.filter(name=>packages.includes(name));
    course.lessons=lessons.map(({zh,en,link})=>{
      const target=links.get(link);
      return {zh,en,href:target?{zh:target.zh,en:target.en}:{zh:link,en:link}};
    });
    published.push(course);
  }
  return published;
}

// Only the loopback console writes the editable source. Reject stale editors.
export function courseEditor(dir=join(site,'snapshots')) {
  const path=join(dir,'courses.json');
  const read=()=>readFileSync(path,'utf8');
  const version=raw=>createHash('sha256').update(raw).digest('hex');
  async function load() {
    const raw=read();
    const packages=(await catalog(await loadLocales())).map(row=>row.name);
    const links=Array.from(lessonTargets(),([key,{label}])=>({key,label}));
    return {rows:JSON.parse(raw),revision:version(raw),packages,links,topics};
  }
  async function save({revision,course,create}) {
    const current=await load();
    const links=lessonTargets();
    if(current.revision!==revision) fail('课程目录已变更，请刷新后重新编辑');
    validateCourse(course,links);
    const missing=course.packages.find(name=>!current.packages.includes(name));
    if(missing && course.state==='published') fail('包中心未收录或已下架 '+missing);
    const index=current.rows.findIndex(row=>row.id===course.id);
    if(create===true && index===-1) current.rows.push(course);
    else if(create===false && index!==-1) current.rows[index]=course;
    else fail('课程标识已占用或找不到原课程');
    publicCourses(current.rows,links,current.packages);
    const tmp=path+'.pending';
    writeFileSync(tmp,JSON.stringify(current.rows,null,2)+'\n',{flag:'wx'});
    try {
      if(version(read())!==revision) fail('课程目录已变更，请刷新后重新编辑');
      renameSync(tmp,path);
    } catch(error) { unlinkSync(tmp); throw error; }
  }
  return {load,save};
}
