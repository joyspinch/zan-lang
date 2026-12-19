import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { catalogReceipt, checkUpdate, payload, verifyRelease, limit } from '../../zan-site/assets/release.js';
import { review, verifyDependencies } from '../../scripts/package-release.mjs';
import { reviewedIndex, requireAppendOnly, visibility } from '../../zan-site/scripts/center.mjs';
import { buildShowcase } from '../../zan-site/scripts/showcase.mjs';
import { desk } from '../../zan-site/scripts/reviews.mjs';
import { reportId } from '../../zan-site/scripts/submissions.mjs';
import { loadLocales } from '../../zan-site/scripts/locales.mjs';
import worker from '../../zan-site/scripts/worker.mjs';

const base = {name:'Demo.Charts',version:'1.0.0',source:'github:demo/charts#main',gitCommit:'a'.repeat(40),
  integrity:'sha256:'+'b'.repeat(64),dependencies:[],author:'Demo',license:'LicenseRef-Demo',
  description:'Charts 图表',pricing:'paid',purchase:'https://example.org/buy'};
function author() {
  const {privateKey,publicKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
  const publisher=publicKey.export({type:'spki',format:'der'}).subarray(-65).toString('hex');
  return changes=>{
    const pkg={...base,publisher,...changes};
    pkg.signature=sign('sha256',payload(pkg),{key:privateKey,dsaEncoding:'ieee-p1363'}).toString('hex');
    return pkg;
  };
}

test('signed release history preserves identity and publishes only the newest row per name', async()=>{
  const issue=author(), first=issue(), second=issue({version:'1.2.0'}), latest=issue({version:'1.10.0'});
  const langs=await loadLocales();
  const catalog=history=>reviewedIndex([],history,langs);
  const rows=await catalog([first,second,latest]);
  requireAppendOnly([first],[first,second]);
  assert.throws(()=>requireAppendOnly([first,second],[second,first]));
  assert.throws(()=>requireAppendOnly([first],[]));
  assert.throws(()=>requireAppendOnly([first],[author()()]));
  assert.equal(rows.length,1);
  assert.equal(rows[0].version,'1.10.0');
  assert.deepEqual(rows[0].history.map(p=>p.version),['1.2.0','1.0.0']);
  assert.equal(rows[0].publisher,first.publisher);
  assert.equal(await catalogReceipt(rows[0]),await verifyRelease(issue({version:'1.10.0'})));
  const consumer=issue({name:'Demo.Dashboard',dependencies:['Demo.Charts@1.0.0']});
  assert.doesNotThrow(()=>checkUpdate(consumer,rows));
  await catalog([first,second,latest,consumer]);
  await assert.rejects(catalog([consumer,first,second,latest]),/dependencies/);
  await assert.rejects(catalog([issue({dependencies:['Unknown@1.0.0']}),second]),/dependencies/);
  for (const wrong of [first,author()({version:'2.0.0'}),issue({version:'2.0.0',source:'github:another/charts#main'}),
    issue({version:'2.0.0',name:'demo.charts'}),issue({version:'2.0.0',dependencies:['Unknown@1.0.0']})]) {
    await assert.rejects(catalog([first,wrong]));
    assert.throws(()=>checkUpdate(wrong,[first]));
  }
  for(const invalid of [{name:'Zan.Example'},{name:'NUL.Chart'},{version:'1.02.0'},{purchase:'https://user@example.org'},
    {purchase:'http://example.org'},{dependencies:['Demo.Charts@2.0.0']},{customer:'private'}]) assert.throws(()=>issue(invalid));
  for (const changes of [{pricing:'free',purchase:''},{author:'Another'},{gitCommit:'b'.repeat(40)},
    {description:'Modified'}, {purchase:'https://another.example.org'}, {dependencies:['Zan.Json@1.0.0']}]) {
    await assert.rejects(verifyRelease({...first,...changes}),/signature/);
  }
});

test('review checks nested package sources, commits and content against approved history',async()=>{
  const issue=author(), first=issue(), latest=issue({version:'1.1.0',gitCommit:'c'.repeat(40)});
  const grid=issue({name:'Demo.Grid',dependencies:['Demo.Charts@1.0.0']});
  const app=issue({name:'Demo.App',dependencies:['Demo.Grid@1.0.0']});
  const catalog=await reviewedIndex([],[first,latest,grid],await loadLocales());
  const check=changes=>verifyDependencies(app,[app,grid,{...first,...changes}],catalog);
  check({source:'github:demo/charts#'+first.gitCommit});
  for(const changes of [{source:'github:other/charts#main'},{gitCommit:latest.gitCommit},
    {integrity:'sha256:'+'0'.repeat(64)},{resolvedPath:'file'}]) assert.throws(()=>check(changes),/differs/);
  assert.throws(()=>verifyDependencies(app,[app,grid],catalog),/differs/);
});

test('delisting hides affected version chains without losing publisher history',async()=>{
  const issue=author();
  const releases=[issue(),issue({name:'Demo.Widget',dependencies:['Demo.Charts@1.0.0']}),
    issue({name:'Demo.Widget',version:'2.0.0'}),issue({name:'Demo.App',dependencies:['Demo.Widget@1.0.0']}),
    issue({name:'Demo.Live',dependencies:['Demo.Widget@2.0.0']})];
  const rows=await reviewedIndex([],releases,await loadLocales());
  const event={name:base.name,version:base.version,action:'hide',at:new Date().toISOString()};
  const view=events=>visibility(rows,releases,events).visible;
  assert.deepEqual(view([event]).map(row=>row.name),['Demo.Live','Demo.Widget']);
  assert.deepEqual(view([event])[1].history,[]);
  assert.deepEqual(view([event,{...event,action:'restore'}]),rows);
  assert.throws(()=>view([event,event]));
  assert.throws(()=>view([{...event,name:'Zan.Json'}]));
  assert.throws(()=>view([{...event,note:'private'}]));
});

test('detail pages keep signed identities separate and incremental builds remove delisted releases and profiles',async t=>{
  mkdirSync('_scratch',{recursive:true});
  const root=mkdtempSync(resolve('_scratch','showcase-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const output=join(root,'public'),views=join(root,'zan-site-mvc/views');
  const ensureDirectory=dir=>mkdirSync(dir,{recursive:true});
  ensureDirectory(views);
  const issue=author(),other=author(),languages=await loadLocales();
  const entries=[issue(),issue({version:'2.0.0',description:'<img> {{total}}'}),
    issue({name:'Demo.Dashboard',dependencies:['Demo.Charts@1.0.0']}),
    other({name:'Demo.Solo',author:'Demo',pricing:'free',purchase:''})];
  const packages=await reviewedIndex([],entries,languages);
  const [charts,dashboard,solo]=packages;
  assert.equal(charts.publisherId,dashboard.publisherId);
  assert.notEqual(charts.publisherId,solo.publisherId);
  const screen={name:charts.name,publisherId:charts.publisherId,gitCommit:charts.gitCommit,path:'docs/example.png',zh:'图表',en:'Chart'};
  const source={profiles:{[charts.publisherId]:{zh:'开发者简介',en:'Developer profile',website:'https://example.org'}},screens:[screen]};
  const build=releases=>buildShowcase({output,languages,releases,source,catalog:[],courses:[],ensureDirectory});
  await build(packages);
  const page=name=>join(output,'packages',name,'index.html');
  const profile=id=>join(output,'publishers',id,'index.html');
  const read=file=>readFileSync(file,'utf8');
  const detail=read(page(charts.name));
  assert.match(detail,/&lt;img&gt; &#123;&#123;total&#125;&#125;/);
  assert.ok(detail.includes(`href="${base.purchase}"`));
  assert.ok(detail.includes(`raw.githubusercontent.com/demo/charts/${charts.gitCommit}/docs/example.png`));
  assert.match(detail,/id="v1\.0\.0"/);
  assert.match(read(page(dashboard.name)),/Demo.Charts\/#v1\.0\.0/);
  assert.doesNotMatch(read(page(solo.name)),/example.org\/buy|class="screen"/);
  assert.match(read(profile(charts.publisherId)),/Developer profile/);
  assert.doesNotMatch(read(profile(charts.publisherId)),/Demo.Solo/);
  assert.doesNotMatch(read(profile(solo.publisherId)),/Demo.Charts|Developer profile/);
  const visible=visibility(packages,entries,[{name:charts.name,version:'2.0.0',action:'hide',at:new Date().toISOString()}]).visible;
  await build(visible);
  for(const file of [page(charts.name),page(dashboard.name),profile(charts.publisherId),
    join(output,'zh-cn/packages/Demo.Charts/index.html'),join(views,'Package.Demo.Charts.en.html'),
    join(views,`Publisher.${charts.publisherId}.zh.html`)]) assert.equal(existsSync(file),false,file);
  assert.ok(existsSync(page(solo.name)));
  screen.path='../image.png';
  await assert.rejects(build(packages),/screenshot/);
});

test('review desk separates public files, corrupt items and interrupted decisions',async t=>{
  mkdirSync('_scratch',{recursive:true});
  const root=mkdtempSync(resolve('_scratch','private-review-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  assert.throws(()=>desk(resolve('zan-site/assets')),/private inbox/);
  for(const file of ['moderation.json','releases.json']) writeFileSync(join(root,file),'[]');
  const panel=desk(root,root), pkg=author()();
  const {id}=await panel.importItem(pkg);
  const corrupt='0'.repeat(64)+'.json';
  writeFileSync(join(root,corrupt),JSON.stringify(pkg));
  const before=await panel.state();
  assert.deepEqual(before.invalid,[corrupt]);
  assert.equal(before.queue.length,1);
  const request={action:'reject',revision:before.revision,id,note:'Missing terms'};
  await assert.rejects(panel.decide({...request,note:''}),/处理说明/);
  writeFileSync(join(root,'decisions.pending'),'[]');
  assert.equal((await panel.state()).interrupted,true);
  await assert.rejects(panel.decide(request),/恢复/);
  assert.equal((await panel.state()).queue.length,1);
});

test('worker accepts only signed public metadata into a separate write-once review inbox', async()=>{
  const issue=author(), pkg=issue(), id=await verifyRelease(pkg);
  const saved=new Map(), packages=[{name:'Zan.Json',version:'1.0.0'}];
  const env={RELEASE_LIMITER:{limit:async()=>({success:true})},
    RELEASE_INBOX:{async put(path,body,opts){
      assert.equal(opts.onlyIf.etagDoesNotMatch,'*');
      if(saved.has(path)) return null;
      saved.set(path,body);return {};
    }}, ASSETS:{fetch:async()=>Response.json({schema:1,packages})}};
  const url='https://site.example.org/api/v1/submissions';
  const submit=(data,headers={},settings=env)=>worker.fetch(new Request(url,{method:'POST',
    headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(data)}),settings);
  assert.deepEqual(await (await worker.fetch(new Request(url),{})).json(),{enabled:false});
  assert.equal((await submit(pkg,{},{})).status,503);
  assert.equal((await submit(pkg,{'Content-Type':'text/plain'})).status,415);
  assert.equal((await submit(pkg,{Origin:'https://other.example.org'})).status,403);
  assert.equal((await submit(pkg,{}, {...env,RELEASE_LIMITER:{limit:async()=>({success:false})}})).status,429);
  assert.equal((await submit('x'.repeat(limit))).status,413);
  assert.equal((await submit({...pkg,extra:'private'})).status,400);
  assert.equal((await submit({...pkg,version:'2.0.0'})).status,400);
  assert.equal((await submit(issue({dependencies:['Zan.Unknown@1.0.0']}))).status,409);
  assert.equal(saved.size,0);
  const reply=await submit(pkg);
  assert.equal(reply.status,202);
  assert.deepEqual(await reply.json(),{id,duplicate:false,status:'pending'});
  assert.deepEqual(JSON.parse(saved.get(`pending/${id}.json`)),pkg);
  assert.deepEqual(await (await submit(issue())).json(),{id,duplicate:true,status:'pending'});
  assert.equal(packages.length,1);
  packages.push(pkg);
  assert.equal((await submit(pkg)).status,409);
  assert.equal((await submit(author()({version:'1.1.0'}))).status,409);
  assert.equal(saved.size,1);
  const report={name:pkg.name,version:pkg.version,reason:'rights',detail:'Private report'};
  const flag=data=>worker.fetch(new Request('https://site.example.org/api/v1/reports',{method:'POST',
    headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}),env);
  for(const change of [{email:'private'},{detail:' '},{detail:'x'.repeat(801)},{reason:'unknown'}]) {
    assert.equal((await flag({...report,...change})).status,400);
  }
  assert.equal((await flag({...report,version:'2.0.0'})).status,409);
  assert.equal((await flag(report)).status,202);
  assert.equal((await flag(report)).status,200);
  assert.deepEqual(JSON.parse(saved.get(`reports/report-${await reportId(report)}.json`)),report);
});

for (const pricing of ['free','paid']) test(`publisher and reviewer verify the same ${pricing} package using zan-pm`,async t=>{
  mkdirSync('_scratch',{recursive:true});
  const root=mkdtempSync(resolve('_scratch','release verification '));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const project=join(root,'consumer'), name=base.name;
  const origins=join(root,'origins'), repo=join(origins,'demo','charts.git');
  const inbox=join(root,'inbox');
  mkdirSync(inbox);
  mkdirSync(join(repo,'src'),{recursive:true});
  const env={...process.env,GIT_CONFIG_GLOBAL:join(root,'gitconfig'),GIT_CONFIG_NOSYSTEM:'1',
    GIT_CONFIG_COUNT:'0',GIT_ALLOW_PROTOCOL:'file',GIT_TERMINAL_PROMPT:'0'};
  writeFileSync(env.GIT_CONFIG_GLOBAL,`[url "${pathToFileURL(origins).href}/"]\n    insteadOf = https://github.com/\n`);
  const key=join(root,'author.pem'), output=join(root,'release.json');
  const exec=(exe,args,success=true)=>{
    const result=spawnSync(exe,args,{env,encoding:'utf8',timeout:30000,windowsHide:true});
    assert.ifError(result.error);
    assert.equal(result.status,success?0:1,result.stderr+result.stdout);
    return (result.stdout+result.stderr).trim();
  };
  const run=(args,success=true)=>exec(process.execPath,['scripts/package-release.mjs',...args],success);
  const publisher=run(['init',key]);
  assert.match(publisher,/^04[a-f0-9]{128}$/);
  run(['init',key],false);
  const files={'src/Chart.zan':'namespace Demo.Charts; public class Chart {}',
    'zan.pkg':`name = "${name}"\nversion = "1.0.0"\nauthor = "Demo"\nlicense = "MIT"\ndescription = "Charts"\npricing = "${pricing}"\n`};
  if(pricing==='free') files['publisher.pub']=publisher+'\n';
  else files['zan.pkg']+=`license_key = "${publisher}"\n`;
  for(const [path,data] of Object.entries(files)) writeFileSync(join(repo,path),data);
  const git=(...args)=>exec('git',['-C',repo,...args]);
  git('init','-q');
  if(pricing==='paid') {
    const core=join(root,'Core.zan'), raw=join(root,'core.zmod');
    writeFileSync(core,'public class Core { public static int Value() { return 7; } }');
    exec(process.env.ZANC_PATH||resolve(process.platform==='win32'?'build/zanc.exe':'build/zanc'),
      [core,'--emit-zmod','--publish','-o',raw]);
    exec(process.execPath,['scripts/package-license.mjs',key,name,base.version,'protect',raw,repo]);
    git('add','--','protected-zmod');
  }
  git('add','--',...Object.keys(files));
  git('-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','-qm','public release');
  const commit=git('rev-parse','HEAD');
  function install(dir) {
    mkdirSync(dir,{recursive:true});
    const pm=(...args)=>exec(process.env.ZAN_PM_PATH||resolve(process.platform==='win32'?'build/zan-pm.exe':'build/zan-pm'),
      [...args,'--project',dir,'--store',join(dir,'store')]);
    pm('init','Release.Check');
    pm('add',name,base.version,'--source',`github:demo/charts#${commit}`);
    pm('install','--registry','github:joyspinch');
  }
  install(project);
  const cmd=['sign',key,project,name,output,...(pricing==='paid'?[base.purchase]:[])];
  const id=run(cmd);
  const reviewer=join(inbox,'checks',id);
  install(reviewer);
  const pkg=JSON.parse(readFileSync(output,'utf8'));
  assert.equal(await verifyRelease(pkg),id);
  assert.equal(pkg.publisher,publisher);
  assert.equal(pkg.pricing,pricing);
  assert.equal(pkg.gitCommit,commit);
  assert.equal(JSON.parse(run(['review',output,reviewer])).receipt,id);
  const ledger=join(root,'reviewed.json');
  writeFileSync(join(root,'moderation.json'),'[]\n');
  writeFileSync(ledger,'[]\n');
  await review(output,reviewer,true,ledger);
  await assert.rejects(review(output,reviewer,true,ledger),/version/);
  assert.deepEqual(JSON.parse(readFileSync(ledger,'utf8')),[pkg]);
  const published=join(root,'releases.json');
  writeFileSync(published,'[]\n');
  writeFileSync(join(inbox,id+'.json'),JSON.stringify(pkg));
  const panel=desk(inbox,root);
  const {revision,queue}=await panel.state();
  assert.equal(queue.length,1);
  const decision={action:'approve',revision,id,note:'Internal review',verified:true,evidence:'https://github.com/demo/charts/issues/12'};
  await panel.decide({...decision,action:'verify'});
  await assert.rejects(panel.decide({...decision,verified:false}),/核对仓库/);
  await assert.rejects(panel.decide({...decision,evidence:'https://github.com/another/charts/issues/12'}),/核对仓库/);
  await panel.decide(decision);
  await assert.rejects(panel.decide(decision),/刷新/);
  assert.deepEqual(JSON.parse(readFileSync(published,'utf8')),[pkg]);
  for (const action of ['hide','restore']) {
    const state=await panel.state();
    assert.equal(state.queue.length,0);
    await panel.decide({id:state.packages[0].id,revision:state.revision,action,note:'Internal note'});
    assert.equal((await panel.state()).packages[0].hidden,action==='hide');
  }
  assert.doesNotMatch(readFileSync(join(root,'moderation.json'),'utf8'),/Internal/);
  assert.equal((await desk(inbox,root).state()).history.length,3);
  run(cmd,false);
  const stray=join(reviewer,'.zan-packages',name,'private.license');
  writeFileSync(stray,'fixture');
  assert.match(run(['review',output,reviewer],false),/private key or license/);
  rmSync(stray);
  writeFileSync(join(reviewer,'.zan-packages',name,'src','Chart.zan'),'modified');
  assert.match(run(['review',output,reviewer],false),/verify failed/);
});
