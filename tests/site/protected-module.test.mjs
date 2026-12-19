import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { resolve, join, basename } from 'node:path';

const ext = process.platform === 'win32' ? '.exe' : '';
const compiler = resolve(process.env.ZANC_PATH || `build/zanc${ext}`);
const pm = resolve(process.env.ZAN_PM_PATH || `build/zan-pm${ext}`);

test('encrypted publisher modules link from an interface-only package and enforce grants offline', t => {
  mkdirSync('_scratch',{recursive:true});
  const root = mkdtempSync(resolve('_scratch','protected-module-'));
  t.after(() => rmSync(root,{recursive:true,force:true}));
  const release = join(root,'release');
  const pkg = join(root,'.zan-packages','Demo.Charts');
  const keys = join(root,'keys');
  const grants = join(root,'grants');
  const cache = join(root,'cache');
  for (const dir of [join(release,'src'),keys,grants,cache]) mkdirSync(dir,{recursive:true});
  const run = (bin,args,error) => {
    const out = spawnSync(bin,args,{encoding:'utf8',env:{...process.env,ZAN_LICENSE_DIR:grants,ZAN_CACHE_DIR:cache,ZAN_BUILD_CACHE:'1',ZAN_DUMP_OPT_IR:''}});
    const text = out.stdout + out.stderr;
    assert.equal(out.error,undefined);
    assert.doesNotMatch(text,/memory leak detected/i);
    if (error) { assert.notEqual(out.status,0); assert.match(text,error); }
    else assert.equal(out.status,0,text);
    return text.trim();
  };
  const {privateKey} = generateKeyPairSync('ec',{namedCurve:'prime256v1'});
  const pem = join(keys,'vendor.pem');
  writeFileSync(pem,privateKey.export({type:'pkcs8',format:'pem'}),{mode:0o600});
  const vendor = args => run(process.execPath,['scripts/package-license.mjs',pem,...args]);
  const key = vendor([]);
  const info = ['Demo.Charts','1.0.0'];
  const manifest = `name = "Demo.Charts"\nversion = "1.0.0"\npricing = "paid"\nlicense_key = "${key}"\n`;
  const manifestPath = join(pkg,'zan.pkg');
  writeFileSync(join(release,'zan.pkg'),manifest);
  const core = join(root,'PrivateCore.zan');
  const raw = join(root,'private.zmod');
  writeFileSync(core,`namespace ImplementationOnly;
public class PrivateCore {
    [UnmanagedCallersOnly(EntryPoint = "demo_secret_sum")]
    public static int Sum(int a, int b) { return a + b; }
}`);
  run(compiler,[core,'--emit-zmod','--publish','-o',raw]);
  run(process.execPath,['scripts/package-license.mjs',pem,...info,'protect',raw,root],/outside the public package/);
  const output = vendor([...info,'protect',raw,release]);
  const mod = join(pkg,'protected-zmod',basename(output));
  const encrypted = readFileSync(output);
  for (const text of ['PrivateCore','ImplementationOnly','demo_secret_sum','OBJ0','DEPS',root])
    assert.equal(encrypted.includes(Buffer.from(text)),false);
  rmSync(core); rmSync(raw);
  assert.match(run(pm,['inspect-zmod',output]),/Demo.Charts@1.0.0/);
  assert.ok(run(pm,['verify',output]).includes(key));
  const main = join(root,'main.zan');
  let app = join(root,'app'+ext);
  const grant = join(grants,'Demo.Charts@1.0.0.license');
  const build = (flags,error) => run(compiler,[main,'--auto-stdlib','--package-project',root,'--no-pkg-gen',...flags,'-o',app],error);
  const iface = join(pkg,'src','Chart.zan');
  writeFileSync(join(release,'src','Chart.zan'),`namespace Demo.Charts;
public class Chart {
    [DllImport("c", EntryPoint = "demo_secret_sum")]
    private static extern int Add(int a, int b);
    public static int Count() { return Add(19, 23); }
}`);
  run(compiler,['--package-install',release,'--package-name',info[0],'--package-project',root]);
  assert.deepEqual(readFileSync(mod),encrypted);
  writeFileSync(main,'class Program { static void Main() {} }');
  build(['--check-only']);
  build(['--check-only','--zmod',mod],/D0013.*requires a publisher license/);
  writeFileSync(main,'using Demo.Charts;\nclass Program { static int Main() { return Chart.Count() - 42; } }');
  build(['--debug'],/D0013/);
  vendor([...info,'paid','client42','0',grants]);
  build(['--check-only'],/requires a module license/);
  rmSync(grant);
  vendor([...info,'trial','client42',String(Math.floor(Date.now()/1000)+900),grants,'--module']);
  build(['--debug']); run(app,[]);
  build(['--publish'],/trial cannot authorize/);
  build(['--release'],/trial cannot authorize/);
  build(['--emit=lib'],/cannot archive/);
  build(['--check-only','--target',basename(mod).startsWith('win')?'linux-x64':'win-x64',mod],/target mismatch/);
  const trial = readFileSync(grant,'utf8');
  const incoming = join(root,'author grant.license');
  const manage = (args,status) => {
    const text = run(compiler,['--package-license',pkg,...args],['trial','paid'].includes(status) ? undefined : /"ok":false/);
    const reply = JSON.parse(text);
    assert.equal(reply.status,status);
    assert.deepEqual(Object.keys(reply).sort(),['existing','expires','name','ok','status','version']);
    assert.ok(!text.includes('client42') && !text.includes(trial.split('\n')[3]));
    return reply;
  };
  assert.equal(manage([],'trial').expires,Number(trial.split('\n')[2]));
  rmSync(grant);
  assert.equal(manage([],'missing').existing,false);
  writeFileSync(incoming,trial);
  const apply = ['--import-license',incoming];
  manage(apply,'trial');
  manage(apply,'exists');
  writeFileSync(incoming,trial.replace('trial','paid'));
  manage([...apply,'--replace'],'invalid');
  assert.equal(readFileSync(grant,'utf8'),trial);
  writeFileSync(grant,trial.replace('trial','paid'));
  build(['--check-only'],/invalid publisher license/);
  const signed = (expiry,contentKey) => {
    const body = `paid\nclient42\n${expiry}\n${contentKey}\n`;
    const sig = sign('sha256', Buffer.from(`zan-development-v2\nDemo.Charts\n1.0.0\n${body}`), {key:privateKey,dsaEncoding:'ieee-p1363'});
    writeFileSync(grant,body + sig.toString('hex') + '\n');
  };
  signed(1,trial.split('\n')[3]);
  build(['--check-only'],/expired publisher license/);
  manage([],'expired');
  signed(0,randomBytes(32).toString('hex'));
  build(['--check-only'],/module authentication failed/);
  manage([],'module');
  rmSync(grant);
  vendor([...info,'paid','client42','0',grants,'--module']);
  writeFileSync(incoming,readFileSync(grant));
  writeFileSync(grant,trial);
  if (process.platform === 'win32') {
    chmodSync(grant,0o400);
    try {
      manage([...apply,'--replace'],'io');
      assert.equal(readFileSync(grant,'utf8'),trial);
    } finally { chmodSync(grant,0o600); }
  }
  manage([...apply,'--replace'],'paid');
  assert.equal(manage([],'paid').expires,0);
  assert.deepEqual(readdirSync(grants),[basename(grant)]);
  const secret = readFileSync(grant,'utf8').split('\n')[3];
  assert.equal(encrypted.includes(Buffer.from(secret,'hex')),false);
  writeFileSync(manifestPath,manifest.replace('1.0.0','1.0.1'));
  build(['--check-only'],/does not match package identity/);
  writeFileSync(manifestPath,manifest);
  const tampered = Buffer.from(encrypted);
  tampered[tampered.length-65] ^= 1;
  writeFileSync(mod,tampered);
  run(pm,['verify',mod],/invalid protected module/);
  build(['--check-only'],/invalid protected module/);
  writeFileSync(mod,encrypted.subarray(0,32));
  build(['--check-only'],/invalid protected module/);
  writeFileSync(mod,encrypted);
  build(['--publish','--zmod',mod]);
  assert.match(build(['--publish','--zmod',mod,'--timings']),/object 1 hit/);
  for (const text of ['client42',secret]) assert.equal(readFileSync(app).includes(Buffer.from(text)),false);
  assert.equal(readFileSync(app).includes(Buffer.from(secret,'hex')),false);
  const published = app;
  app = join(root,'invalid'+ext);
  rmSync(grant);
  build(['--publish','--zmod',mod,'--timings'],/requires a publisher license/);
  vendor([...info,'paid','client42','0',grants,'--module']);
  writeFileSync(iface,readFileSync(iface,'utf8').replace('demo_secret_sum','missing_symbol'));
  build(['--debug'],/K0001/);
  assert.deepEqual(readdirSync(root).filter(f => f.includes('.zmod-')),[]);
  writeFileSync(main,`class Program {
    [DllImport("c", EntryPoint = "demo_secret_sum")]
    private static extern int Add(int a, int b);
    static int Main() { return Add(1, 41) - 42; }
  }`);
  app = join(root,'explicit'+ext);
  build(['--zmod',mod]);
  rmSync(grant); rmSync(mod);
  run(published,[]); run(app,[]);
  writeFileSync(main,'using Demo.Charts;\nclass Program { static int Main() { return Chart.Count() - 42; } }');
  build(['--check-only'],/missing protected module/);
});
