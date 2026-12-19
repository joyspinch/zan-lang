// Run after build:mvc with puppeteer-core and CHROME_PATH.
const test=require('node:test');
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const {mkdirSync,mkdtempSync,readFileSync,writeFileSync,rmSync}=require('node:fs');
const {resolve,join}=require('node:path');
const puppeteer=require('puppeteer-core');

test('learners can filter, follow chapter links and retain progress across languages; editors can publish and archive',async t=>{
  const {startAdmin}=await import('../../zan-site/scripts/admin.mjs');
  mkdirSync('_scratch',{recursive:true});
  const root=mkdtempSync(resolve('_scratch','learn-browser-'));
  const inbox=join(root,'inbox');mkdirSync(inbox);
  for(const name of ['releases','moderation','courses']) writeFileSync(join(root,name+'.json'),'[]');
  const admin=await startAdmin(inbox,root);
  const env={...process.env,PORT:'0',HOST:'127.0.0.1',ZAN_RELEASE_INBOX:'',ZAN_MVC_ORIGIN:''};
  const server=spawn(process.execPath,['zan-site/scripts/serve.mjs','--preview'],{env,windowsHide:true});
  let browser;
  t.after(async()=>{await browser?.close();admin.server.close();server.kill();rmSync(root,{recursive:true,force:true});});
  const [line]=await once(server.stdout,'data',{signal:AbortSignal.timeout(10000)});
  const origin=line.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0];
  browser=await puppeteer.launch({headless:true,executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
  const page=await browser.newPage(),errors=[];
  page.setDefaultTimeout(8000);
  page.on('pageerror',error=>errors.push(error.message));
  const fits=()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth);
  const shot=async name=>{
    if(process.env.ZAN_LEARN_SHOTS) await page.screenshot({path:join(process.env.ZAN_LEARN_SHOTS,name+'.png'),fullPage:true});
  };
  await page.setViewport({width:1320,height:950});
  await page.goto(origin+'/zh-cn/learn/');
  await page.waitForSelector('#query',{visible:true});
  await page.evaluate(()=>Promise.all([...document.querySelectorAll('article:not([hidden]) img')].map(img=>img.decode())));
  await shot('learn');
  const visible='article:not([hidden])';
  assert.equal((await page.$$(visible)).length,1);
  await page.click(visible+' li input');
  await Promise.all([page.waitForNavigation(),page.click('#switch')]);
  assert.ok(await page.$eval(visible+' li input',node=>node.checked));
  await page.select('#topic','gui');
  assert.equal(await page.$eval(visible,node=>node.id),'course-charts');
  await page.type('#query','Zan.Gui.Charts');
  assert.match(await page.$eval(visible+' .resource:last-child',node=>node.textContent),/Zan.Gui.Charts/);
  await page.select('#price','paid');
  await page.type('#query',' does-not-exist');await page.waitForSelector('#empty',{visible:true});
  await page.click('#query',{clickCount:3});await page.keyboard.press('Backspace');
  await page.select('#price','free');
  await Promise.all([page.waitForNavigation(),page.click(visible+' li a')]);
  assert.ok(await page.evaluate(()=>!!document.getElementById(decodeURIComponent(location.hash.slice(1)))));
  await page.setViewport({width:360,height:780});
  await page.goto(origin+'/zh-cn/learn/');await page.waitForSelector('#query',{visible:true});
  assert.ok(await fits());await shot('learn-mobile');
  await page.click('#index a[href="#course-web-counter"]');
  assert.equal(await page.$eval(visible,node=>node.id),'course-web-counter');
  assert.ok(await fits());
  for(const path of ['/','/zh-cn/']) {
    await page.goto(origin+path);
    for(const width of [901,1024,1051,1120,1221,1301,1320]) {
      await page.setViewport({width,height:860});
      const issues=await page.evaluate(()=>{
        const nav=document.querySelector('.desktop-nav'),right=document.querySelector('.nav-actions').getBoundingClientRect();
        const problems=[];
        if(right.right>innerWidth) problems.push('actions');
        if(!nav.offsetWidth) return problems;
        if(nav.getBoundingClientRect().right>right.left+1) problems.push('right overlap');
        if(nav.getBoundingClientRect().left<document.querySelector('.brand').getBoundingClientRect().right-1) problems.push('left overlap');
        for(const a of nav.children) {
          const text=document.createRange();
          text.selectNodeContents(a.firstChild);
          if(new Set([...text.getClientRects()].map(r=>Math.round(r.top))).size>1) problems.push(a.textContent);
        }
        return problems;
      });
      assert.deepEqual(issues,[],`navigation fits ${path} at ${width}: ${issues}`);
    }
  }
  assert.equal((await fetch(origin+'/catalog')).status,404);
  assert.equal((await fetch(new URL('/catalog',admin.url))).status,403);
  await page.goto(admin.url);await page.waitForSelector('#list p');
  await Promise.all([page.waitForNavigation(),page.click('a[href="/courses"]')]);
  await page.waitForSelector('#create:enabled');
  for(const [key,value] of Object.entries({id:'web-demo','title-zh':'示例视频课','title-en':'Web example',
    'intro-zh':'从网页计数器开始。','intro-en':'Start with a web counter.',video:'https://school.example.org/class',
    sample:'examples/web_counter',packages:'Zan.Gui.Markup'})) await page.type('#'+key,value);
  await page.select('#topic','web');await page.select('#state','published');await page.select('#pricing','paid');
  for (const [i,link] of ['https://school.example.org/unit-1','https://school.example.org/unit-2'].entries()) {
    await page.click('#add');
    for(const [key,value] of Object.entries({zh:`第 ${i+1} 讲`,en:`Part ${i+1}`,url:link})) await page.type(`fieldset:last-child [data-field=${key}]`,value);
  }
  await page.click('fieldset:last-child [data-move=up]');
  const save=async()=>{
    await page.click('button[type=submit]');
    await page.waitForFunction(()=>document.getElementById('message').textContent.includes('已保存'));
  };
  await save();
  const read=()=>JSON.parse(readFileSync(join(root,'courses.json'),'utf8'))[0];
  assert.equal(read().lessons[0].en,'Part 2');
  assert.equal(read().state,'published');
  await page.setViewport({width:360,height:780});assert.ok(await fits());
  await page.select('#state','archived');page.once('dialog',dialog=>dialog.accept());await save();
  assert.equal(read().state,'archived');assert.deepEqual(errors,[]);
});
