// The private inbox, reviewer projects and notes never enter the public build.
import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { userInfo } from 'node:os';
import { appendRecord, review } from '../../scripts/package-release.mjs';
import { catalogReceipt, checkUpdate, limit, verifyRelease } from '../assets/release.js';
import { catalog, visibility } from './center.mjs';
import { loadLocales } from './locales.mjs';
import { reportId } from './submissions.mjs';
import { privateInbox } from './inbox.mjs';

const snapshots=fileURLToPath(new URL('../snapshots/',import.meta.url));
const read=path=>{
  if (!lstatSync(path).isFile()) throw Error('需要普通文件');
  return readFileSync(path,'utf8').replace(/^\uFEFF/,'');
};
const json=path=>JSON.parse(read(path));
const key=p=>`${p.name}@${p.version}`;
const fail=message=>{throw Error(message);};
const validNote=note=>typeof note==='string' && note.trim() && note.length<=500 && !/[\x00-\x09\x0b-\x1f]/.test(note);

export function desk(path,dir=snapshots) {
  const inbox=privateInbox(path);
  const ledger=join(dir,'releases.json'), moderation=join(dir,'moderation.json');
  const log=join(inbox,'decisions.json'), pending=join(inbox,'decisions.pending');
  const languages=loadLocales();
  let busy=false;

  async function importItem(item) {
    const body=JSON.stringify(item);
    if (Buffer.byteLength(body)>limit) fail('文件过大');
    const id=Object.hasOwn(item,'signature')?await verifyRelease(item):'report-'+await reportId(item);
    try { writeFileSync(join(inbox,id+'.json'),body,{flag:'wx',mode:0o600}); }
    catch(error) { if(error.code==='EEXIST') return {id,duplicate:true};throw error; }
    return {id,duplicate:false};
  }

  async function state() {
    const releases=json(ledger), events=json(moderation);
    const all=await catalog(await languages,releases,[]);
    const {visible,hidden,blocked}=visibility(all,releases,events);
    const published=new Set();
    for (const release of releases) published.add(await catalogReceipt(release));
    const history=existsSync(log)?json(log):[];
    const done=new Set(history.map(row=>row.id));
    const packages=all.filter(row=>row.publisher).map(row=>({
      ...row,id:key(row),hidden:hidden.has(row.name),blocked:blocked.has(key(row)),
    }));
    const queue=[], reports=[], invalid=[];
    for (const file of readdirSync(inbox).sort()) {
      const match=/^(report-)?([0-9a-f]{64})\.json$/.exec(file);
      if (!match) continue;
      const id=file.slice(0,-5);
      if (done.has(id) || published.has(id)) continue;
      try {
        const path=join(inbox,file);
        if (lstatSync(path).size>limit) fail('size');
        const data=json(path);
        if (match[1]) {
          if (await reportId(data)!==match[2]) fail('report');
          reports.push({...data,id});
        } else {
          if (await verifyRelease(data)!==id) fail('signature');
          let conflict='';
          try {
            checkUpdate(data,all);
            checkUpdate(data,visible);
            if (hidden.has(data.name)) conflict='hidden';
          } catch (error) { conflict=error.message; }
          const previous=packages.find(row=>row.name===data.name)?.version;
          queue.push({...data,id,previous,conflict});
        }
      } catch { invalid.push(file); }
    }
    const revision=`${releases.length}/${events.length}/${history.length}`;
    return {queue,reports,packages,history:history.reverse(),invalid,revision,interrupted:existsSync(pending)};
  }

  async function decide(input) {
    if (busy) fail('正在处理另一条记录，请稍后刷新');
    busy=true;
    try {
      const {action,id,note,evidence,verified,revision}=input;
      const current=await state();
      if (current.interrupted) fail('请先检查并恢复未完成的审核记录');
      if (current.revision!==revision) fail('记录已变化，请刷新后重新审核');
      const submission=['approve','reject','verify'].includes(action);
      const change=['hide','restore'].includes(action);
      if (!submission && !change && action!=='close') fail('不支持此操作');
      const list=submission?current.queue:change?current.packages:current.reports;
      const item=list.find(row=>row.id===id);
      if (!item) fail('记录不存在或已处理');
      if (action!=='verify' && !validNote(note)) fail('请填写处理说明，最多 500 字');
      const {name,version}=item;
      const at=new Date().toISOString();
      const record={action,id,name,version,at,reviewer:userInfo().username,note:note?.trim()};
      let commit;
      if (action==='approve' || action==='verify') {
        if (item.conflict) fail('请先解决包名、版本、依赖或下架冲突');
        const project=join(inbox,'checks',id);
        if (!existsSync(project) || relative(project,realpathSync(project))!=='') fail('请先在指定目录独立安装待审提交');
        const verify=approve=>review(join(inbox,id+'.json'),project,approve,ledger,{receipt:id});
        if (action==='verify') return await verify(false);
        const repo=item.source.slice(7,-5);
        if (verified!==true || typeof evidence!=='string' || !evidence.startsWith(`https://github.com/${repo}/`) ||
            !/^(issues\/\d+|pull\/\d+|commit\/[0-9a-f]{40}|releases\/tag\/[\w.-]+)(#[-\w]+)?$/.test(evidence.slice(`https://github.com/${repo}/`.length))) {
          fail('请核对仓库归属和内容，并提供该仓库的议题、PR、提交或发行页作为核验依据');
        }
        Object.assign(record,{evidence,source:item.source,publisher:item.publisher,gitCommit:item.gitCommit});
        commit=()=>verify(true);
      } else if (action==='close') {
        record.reason=item.reason;
      } else if (change) {
        if (item.hidden!==(action==='restore')) fail('上架状态已变化');
        const original=read(moderation), events=JSON.parse(original);
        const event={name,version,action,at};
        if (events.length!==Number(revision.split('/')[1])) fail('记录已变化');
        visibility(current.packages,json(ledger),[...events,event]);
        commit=()=>appendRecord(moderation,original,event);
      }
      // Persist the audit intent first. After a crash keep it for reconciliation,
      // never silently overwrite or guess whether a public change succeeded.
      const old=existsSync(log)?json(log):[];
      if (old.length!==current.history.length) fail('记录已变化');
      writeFileSync(pending,JSON.stringify([...old,record],null,2)+'\n',{flag:'wx',mode:0o600});
      try { await commit?.(); } catch (error) { unlinkSync(pending); throw error; }
      renameSync(pending,log);
    } finally { busy=false; }
  }
  return {state,decide,importItem};
}
