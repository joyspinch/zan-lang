import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { setTimeout as wait } from 'node:timers/promises';
import { releaseIndex } from '../../zan-site/scripts/center.mjs';
import { loadLocales } from '../../zan-site/scripts/locales.mjs';
import { catalogResponse } from '../../zan-site/scripts/worker.mjs';

const read = path => readFile(`build/zan-site/${path}`, 'utf8');
test('release metadata requires explicit pricing, pinned commits and reviewed dependencies', async () => {
  const langs = await loadLocales();
  const pkg = { name:'Demo.Grid', version:'1.0.0', source:'github:demo/grid#main', author:'Demo', license:'Commercial',
    gitCommit:'a'.repeat(40), integrity:'sha256:'+'b'.repeat(64), pricing:'paid', purchase:'https://example.com/buy',
    description:'Data grid', dependencies:[] };
  const [entry] = releaseIndex([pkg],langs);
  assert.equal(entry.purchase,pkg.purchase);
  assert.ok(entry.download.includes(pkg.gitCommit));
  for (const invalid of [{pricing:''},{purchase:'javascript:void(0)'},{gitCommit:'main'},{name:'Zan.Grid'},
    {dependencies:['Missing@1.0.0']},{integrity:''}]) assert.throws(()=> releaseIndex([{...pkg,...invalid}],langs));
  assert.throws(()=>releaseIndex([pkg,pkg],langs));
});

test('MVC delivers the same releases as static hosts, with language, query and pricing filters', async t => {
  const listener = createServer();
  listener.listen(0,'127.0.0.1'); await once(listener,'listening');
  const {port} = listener.address(); listener.close(); await once(listener,'close');
  const origin = `http://127.0.0.1:${port}`;
  const server = spawn(`build/zan-site-mvc/site${process.platform === 'win32' ? '.exe' : ''}`,[String(port)],{windowsHide:true});
  t.after(()=>server.kill());
  const alive = once(server,'spawn');
  await alive;
  const route = '/api/v1/packages.json';
  const request = path => catalogResponse(new URL(path,origin),origin,'GET');
  const snapshot = JSON.parse(await read('api/v1/packages.json'));
  for(let i=0;i<50;i++) {
    if(await request('/').catch(()=>null)) break;
    await wait(100);
  }
  assert.equal(snapshot.schema,1);
  assert.deepEqual(await (await request(route)).json(),snapshot);
  const courses=JSON.parse(await read('api/v1/courses.json'));
  assert.deepEqual(await (await request('/api/v1/courses.json')).json(),courses);
  for(const path of ['/','/zh-cn/']) {
    const home = await (await request(path)).text();
    assert.ok(home.includes(`(${snapshot.packages.length})`));
    assert.ok(home.includes('href="./learn/"'));
    const learn=await (await request(path+'learn/')).text();
    assert.equal(learn.trim(),(await read(path.slice(1)+'learn/index.html')).trim());
    assert.equal(learn.match(/<article /g)?.length||0,courses.courses.length);
    const page = await (await request(path+'packages/')).text();
    assert.equal(page.match(/<details /g).length,snapshot.packages.length);
    assert.ok(page.includes(path==='/'?'Package center':'包中心'));
    assert.doesNotMatch(page,/{{|@@/);
    assert.ok(page.includes('../developers/'));
    for(const route of ['packages/Zan.Gui.Charts/','publishers/official/']) {
      assert.ok(page.includes(`href="${route.startsWith('packages')?'./Zan.Gui.Charts/':'../publishers/official/'}"`));
      const response=await request(path+route);
      assert.equal(response.status,200);
      assert.equal((await response.text()).trim(),(await read(path.slice(1)+route+'index.html')).trim());
    }
    for(const route of ['packages/Demo.Missing/','publishers/'+'0'.repeat(64)+'/']) {
      assert.equal((await request(path+route)).status,404);
    }
    const developers = await (await request(path+'developers/')).text();
    assert.ok(developers.includes(path==='/'?'Developer publishing center':'开发者发布中心'));
    assert.ok(developers.includes(`(${snapshot.packages.length})`));
    assert.doesNotMatch(developers,/{{|@@/);
    assert.equal(developers.trim(),(await read(path.slice(1)+'developers/index.html')).trim());
  }
  const results = await (await request(`${route}?q=WeChat&pricing=free`)).json();
  assert.ok(results.packages.some(p=>p.name==='Zan.Sdk.Wechat'));
  assert.deepEqual((await (await request(`${route}?pricing=paid`)).json()).packages,snapshot.packages.filter(p=>p.pricing==='paid'));
  assert.equal((await request(`${route}?pricing=other`)).status,400);
  assert.equal(request('/private'),null);
  assert.equal(request('/packages/Zan.Gui/private/'),null);
  assert.equal(request('/publishers/test/'),null);
  assert.equal(catalogResponse(new URL(route,origin),origin,'POST'),null);
});
