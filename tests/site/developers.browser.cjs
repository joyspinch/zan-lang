// Run after npm --prefix zan-site run build:mvc with puppeteer-core and CHROME_PATH.
const test=require('node:test');
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const {mkdirSync,mkdtempSync,readFileSync,writeFileSync,readdirSync,rmSync}=require('node:fs');
const {resolve,join}=require('node:path');
const {generateKeyPairSync,sign}=require('node:crypto');
const puppeteer=require('puppeteer-core');

test('developer wizard generates commands, verifies locally and receives a private queue receipt',async t=>{
  const {payload,verifyRelease}=await import('../../zan-site/assets/release.js');
  mkdirSync('_scratch',{recursive:true});
  const root=mkdtempSync(resolve('_scratch','publisher-browser-'));
  const inbox=join(root,'queue');mkdirSync(inbox);
  const env={...process.env,PORT:'0',HOST:'127.0.0.1',ZAN_RELEASE_INBOX:inbox,ZAN_MVC_ORIGIN:''};
  const server=spawn(process.execPath,['zan-site/scripts/serve.mjs','--preview'],{env,windowsHide:true});
  let browser;
  t.after(async()=>{
    await browser?.close();server.kill();rmSync(root,{recursive:true,force:true});
  });
  const [line]=await once(server.stdout,'data',{signal:AbortSignal.timeout(8000)});
  const origin=line.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0];
  const {privateKey,publicKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
  const pkg={name:'Demo.Charts',version:'1.2.0',source:'github:demo/charts#main',gitCommit:'a'.repeat(40),
    integrity:'sha256:'+'b'.repeat(64),dependencies:[],author:'Demo',license:'LicenseRef-Demo',
    description:'图表 <img src=x>',pricing:'paid',purchase:'https://example.org/buy',
    publisher:publicKey.export({type:'spki',format:'der'}).subarray(-65).toString('hex')};
  pkg.signature=sign('sha256',payload(pkg),{key:privateKey,dsaEncoding:'ieee-p1363'}).toString('hex');
  const id=await verifyRelease(pkg);
  const file=join(root,'release.json'), invalid=join(root,'invalid.json');
  writeFileSync(file,JSON.stringify(pkg));writeFileSync(invalid,JSON.stringify({...pkg,author:'Other'}));
  browser=await puppeteer.launch({headless:true,executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
  const page=await browser.newPage(), errors=[];
  page.setDefaultTimeout(7000);
  page.on('pageerror',error=>errors.push(error.message));
  await page.setViewport({width:1320,height:922});
  await page.goto(origin+'/zh-cn/packages/');
  await page.click('a[href="../developers/"]');
  await page.waitForSelector('#wizard');
  const read=selector=>page.$eval(selector,node=>node.textContent);
  const choose=async path=>(await page.$('#file')).uploadFile(path);
  for(const [field,value] of Object.entries({pkg:pkg.name,version:pkg.version,repo:'demo/charts',commit:pkg.gitCommit})) await page.type('#'+field,value);
  await page.select('#pricing','paid');await page.type('#purchase',pkg.purchase);await page.click('#encrypted');
  await page.click('#wizard button');
  assert.match(await read('#commands'),/github:demo\/charts#a{40}/);
  assert.match(await read('#examples'),/buyer42.*--module/);
  if(process.env.ZAN_SITE_SHOT) {
    await page.setViewport({width:1320,height:1100});
    await page.evaluate(()=>scrollTo(0,0));
    await page.screenshot({path:process.env.ZAN_SITE_SHOT});
  }
  await choose(invalid);
  await page.waitForFunction(()=>document.getElementById('status').dataset.failed==='true');
  assert.deepEqual(readdirSync(inbox),[]);
  await choose(file);
  await page.waitForSelector('#send',{visible:true});
  assert.equal(await page.$('#description img'),null);
  assert.deepEqual(readdirSync(inbox),[]);
  await page.click('#send');
  await page.waitForFunction(id=>document.getElementById('status').textContent.includes(id),{},id);
  assert.deepEqual(JSON.parse(readFileSync(join(inbox,id+'.json'),'utf8')),pkg);
  assert.equal((await fetch(origin+'/'+id+'.json')).status,404);
  await page.setViewport({width:360,height:780});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await page.goto(origin+'/developers/');
  assert.match(await read('h1'),/Developer/);
  await choose(file);await page.waitForSelector('#send',{visible:true});await page.click('#send');
  await page.waitForFunction(()=>document.getElementById('status').textContent.includes('Already submitted'));
  assert.equal(readdirSync(inbox).length,1);
  await page.setRequestInterception(true);
  const previous='c'.repeat(40);
  const snapshot=JSON.parse(readFileSync('build/zan-site/api/v1/packages.json','utf8'));
  snapshot.packages.find(row=>row.name==='Zan.Json').history=[{version:'0.0.1',gitCommit:previous,integrity:pkg.integrity}];
  page.on('request',request=>{
    const path=new URL(request.url()).pathname;
    if(path==='/api/v1/submissions') return request.respond({contentType:'application/json',body:'{"enabled":false}'});
    if(path==='/api/v1/packages.json') return request.respond({contentType:'application/json',body:JSON.stringify(snapshot)});
    return request.continue();
  });
  await page.reload();
  await choose(file);
  await page.waitForSelector('#alternative',{visible:true});
  assert.equal(await page.$eval('#send',button=>button.hidden),true);
  assert.match(await page.$eval('#github',link=>link.href),/issues\/new\?title=.*Demo.Charts/);
  await page.goto(origin+'/packages/');
  const selector='details[id="Zan.Json"]';
  await page.click(selector+' summary');await page.click(selector+' button[aria-pressed]');
  await page.waitForSelector(selector+` a[href$="/archive/${previous}.zip"]`,{visible:true});
  await page.evaluate(()=>localStorage.setItem('zan.watch.Zan.Json','0.0.1'));
  await page.reload();await page.waitForSelector(selector+' .update',{visible:true});
  await page.click(selector+' summary');await page.waitForSelector(selector+' .update',{hidden:true});
  assert.deepEqual(errors,[]);
});
