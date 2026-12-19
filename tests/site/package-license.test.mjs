import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { resolve, join } from 'node:path';

const ext = process.platform === 'win32' ? '.exe' : '';
const compiler = resolve(process.env.ZANC_PATH || `build/zanc${ext}`);
const pm = resolve(process.env.ZAN_PM_PATH || `build/zan-pm${ext}`);
test('development, debug and publish validate only imported publisher grants', t => {
  mkdirSync('_scratch',{recursive:true});
  const root = mkdtempSync(resolve('_scratch','paid-package-'));
  t.after(() => rmSync(root,{recursive:true,force:true}));
  const pkg = join(root,'.zan-packages','Demo.Charts');
  mkdirSync(join(pkg,'src'), {recursive:true});
  const {publicKey, privateKey} = generateKeyPairSync('ec',{namedCurve:'prime256v1'});
  const key = publicKey.export({type:'spki',format:'der'}).subarray(-65).toString('hex');
  const signingKey = join(root,'vendor.pem');
  writeFileSync(signingKey,privateKey.export({type:'pkcs8',format:'pem'}),{mode:0o600});
  const manifest = `name = "Demo.Charts"\nversion = "1.0.0"\npricing = "paid"\nlicense_key = "${key}"\n`;
  writeFileSync(join(pkg,'zan.pkg'),manifest);
  writeFileSync(join(pkg,'src','Chart.zan'),'namespace Demo.Charts;\npublic class Chart { public static int Count() { return 7; } }\n');
  const main = join(root,'main.zan');
  const run = (bin,args,success=true) => {
    const out = spawnSync(bin,args,{encoding:'utf8',env:{...process.env,ZAN_LICENSE_DIR:root}});
    const text = out.stdout + out.stderr;
    assert.equal(out.error,undefined);
    assert.doesNotMatch(text,/memory leak detected/i);
    if (success) assert.equal(out.status,0,text);
    else { assert.notEqual(out.status,0); assert.match(text,/D0013/,text); }
    return text;
  };
  const check = (success,flags=['--check-only']) => run(compiler,[main,'--package-project',root,'--no-pkg-gen',...flags,'-o',join(root,'app'+ext)],success);
  const grant = (kind,expiry,version='1.0.0') => {
    const data = `${kind}\nbuyer-42\n${expiry}\n`;
    const signature = sign('sha256', Buffer.from(`zan-development-v1\nDemo.Charts\n${version}\n${data}`), {key:privateKey,dsaEncoding:'ieee-p1363'});
    writeFileSync(join(root,'Demo.Charts@1.0.0.license'),data+signature.toString('hex')+'\n');
  };
  writeFileSync(main,'class Program { static void Main() {} }');
  check(true);
  writeFileSync(main,'using Demo.Charts;\nclass Program { static int Main() { return Chart.Count() - 7; } }');
  check(false); check(false,['--debug']);
  grant('paid',1); assert.match(check(false),/expired/);
  grant('paid',0,'2.0.0'); check(false);
  grant('trial',Math.floor(Date.now()/1000)+600); check(true); check(false,['--publish']);
  assert.equal(run(process.execPath,['scripts/package-license.mjs',signingKey]).trim(),key);
  rmSync(join(root,'Demo.Charts@1.0.0.license'));
  run(process.execPath,['scripts/package-license.mjs',signingKey,'Demo.Charts','1.0.0','paid','buyer42','0',root]);
  check(true,['--debug']); run(join(root,'app'+ext),[]);
  check(true,['--publish']);
  run(pm,['add','Demo.Other','^1.0.0','--project',pkg]);
  const saved = readFileSync(join(pkg,'zan.pkg'),'utf8');
  assert.ok(saved.includes(key) && saved.includes('pricing = "paid"'));
});
