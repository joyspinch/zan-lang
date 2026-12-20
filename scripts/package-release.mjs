// Keep the signing key and any commercial implementation outside the public
// distribution. Reviewers run this tool on their own independent installation.
import { createPrivateKey, createPublicKey, generateKeyPairSync, sign } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, realpathSync, statSync, renameSync, unlinkSync, readdirSync, lstatSync } from 'node:fs';
import { dirname, join, resolve, relative, isAbsolute, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkUpdate, limit, payload, verifyRelease } from '../zan-site/wwwroot/assets/release.js';

const sdk = fileURLToPath(new URL('../',import.meta.url));
const pm = resolve(process.env.ZAN_PM_PATH || join(sdk,'build',process.platform==='win32'?'zan-pm.exe':'zan-pm'));
const ledger = join(sdk,'zan-site/snapshots/releases.json');
const read = path => readFileSync(path,'utf8').replace(/^\uFEFF/,'');
const json = path => JSON.parse(read(path));
const exclusive = {flag:'wx',mode:0o600};
const fail = reason => { throw Error(reason); };
function publicKey(key) {
  if (key.asymmetricKeyType!=='ec' || key.asymmetricKeyDetails?.namedCurve!=='prime256v1') fail('Expected a P-256 key');
  const {x,y} = createPublicKey(key).export({format:'jwk'});
  return '04'+Buffer.from(x,'base64url').toString('hex')+Buffer.from(y,'base64url').toString('hex');
}

export function manifest(folder) {
  const file = join(folder,'zan.pkg');
  if (!existsSync(file)) return json(join(folder,'zan.json'));
  const text = read(file).trim();
  if (text.startsWith('{')) return JSON.parse(text);
  // Restrict public metadata to the top-level string fields used by zan-pm.
  const pkg = Object.create(null);
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line==='[package]') continue;
    if (line.startsWith('[')) break;
    const field = /^(name|version|description|author|license|pricing|license_key)\s*=\s*(.*)$/.exec(line);
    if (!field) continue;
    const match = /^("(?:[^"\\]|\\.)*")\s*(?:#.*)?$/.exec(field[2]);
    if (!match || Object.hasOwn(pkg,field[1])) fail(`Expected one quoted ${field[1]} in zan.pkg`);
    pkg[field[1]] = JSON.parse(match[1]);
  }
  return pkg;
}

function packageManager(...args) {
  const result = spawnSync(pm,args,{encoding:'utf8',windowsHide:true,timeout:120000});
  if (result.status!==0) fail(`zan-pm ${args[0]} failed. Check ZAN_PM_PATH and the installed package.`);
  return result.stdout;
}

function checkFiles(folder) {
  if (lstatSync(folder).isSymbolicLink()) fail('Unexpected link in release');
  for (const entry of readdirSync(folder,{withFileTypes:true})) {
    if (entry.isDirectory()) checkFiles(join(folder,entry.name));
    else if (!entry.isFile() || /\.(?:pem|license|key|pfx|p12)$/i.test(entry.name)) {
      fail('Remove links and private key or license files from the public package');
    }
  }
}

function checkModules(folder,pkg) {
  const modules=join(folder,'protected-zmod');
  if (!existsSync(modules)) return;
  const files=readdirSync(modules);
  if (pkg.pricing!=='paid' || !files.length) fail('Expected protected modules for a paid package');
  for (const file of files) {
    if (!/^[\w+-]+\.zmod$/.test(file)) fail('Unexpected protected module filename');
    const info=packageManager('verify',join(modules,file)).trim().split(/\r?\n/);
    if (info.length!==2 || !info[0].startsWith(`ZMOD v2 ${pkg.name}@${pkg.version} ${file.slice(0,-5)} `) ||
        !info[1].endsWith(`: ${pkg.publisher}`)) fail('Module does not match publisher, package, version or target');
  }
}

function verifiedPackage(project,name,purchase) {
  if (!/^[A-Za-z]\w*(?:\.\w+)+$/.test(name) || name.length>127) fail('Invalid package name');
  const root = realpathSync(project);
  const lock = json(join(root,'zan.lock'));
  const pins = lock.packages.filter(row=>row.name===name);
  if (lock.lockfileVersion!==1 || pins.length!==1) fail('Expected one matching package in zan.lock');
  const pin = pins[0];
  const [repo,ref,...extra] = pin.source.split('#');
  if (!repo.startsWith('github:') || pin.resolvedPath || extra.length || ref!==pin.gitCommit) {
    fail('Install from github:OWNER/REPO#FULL_COMMIT in a separate verification project');
  }
  const folder = join(root,'.zan-packages',name);
  checkFiles(folder);
  if (!statSync(join(folder,'src')).isDirectory()) fail('Missing public src directory');
  packageManager('verify','--project',root);
  packageManager('publish','--project',folder);
  const pkg = manifest(folder);
  if (pkg.name!==name || pkg.version!==pin.version) fail('Installed manifest and lock disagree');
  const pricing = pkg.pricing ?? 'free';
  const publisher = pricing==='paid' ? pkg.license_key : read(join(folder,'publisher.pub')).trim();
  const release = {name,version:pin.version,source:repo+'#main',gitCommit:pin.gitCommit,
    integrity:pin.integrity,dependencies:pin.dependencies,author:pkg.author,license:pkg.license,
    description:pkg.description,pricing,purchase,publisher};
  payload(release);
  checkModules(folder,release);
  return {release,pins:lock.packages};
}

// A name and version alone cannot establish the origin of an installed dependency.
export function verifyDependencies(pkg, pins, catalog) {
  const installed = new Map(pins.map(pin=>[`${pin.name}@${pin.version}`,pin]));
  if (installed.size!==pins.length) fail('Duplicate packages in review lock');
  const seen = new Set();
  const remaining = [...pkg.dependencies];
  while (remaining.length) {
    const dep = remaining.pop();
    if (seen.has(dep)) continue;
    seen.add(dep);
    const pin = installed.get(dep);
    const current = catalog.find(row=>row.name===pin?.name);
    const reviewed = current?.version===pin?.version ? current : current?.history?.find(row=>row.version===pin.version);
    if (!reviewed || pin.resolvedPath || pin.source.split('#')[0]!==current.source.split('#')[0] ||
        pin.gitCommit!==reviewed.gitCommit || pin.integrity!==reviewed.integrity) {
      fail(`Dependency differs from the reviewed catalog: ${dep}`);
    }
    remaining.push(...pin.dependencies);
  }
  if (seen.size+1!==pins.length) fail('Use an isolated review project with only the requested package');
}

export function appendRecord(path,original,record) {
  const tmp = path+'.pending';
  writeFileSync(tmp,JSON.stringify([...JSON.parse(original),record],null,2)+'\n',exclusive);
  try {
    if (read(path)!==original) fail('Review ledger changed. Repeat verification.');
    renameSync(tmp,path);
  } catch (error) { unlinkSync(tmp); throw error; }
}

export async function review(file, project, approve, ledgerPath=ledger, options={}) {
  if (statSync(file).size>limit) fail('Oversized release request');
  const pkg = json(file);
  const receipt = await verifyRelease(pkg);
  if (options.receipt && receipt!==options.receipt) fail('Request changed. Repeat verification.');
  const {release:actual,pins} = verifiedPackage(project,pkg.name,pkg.purchase);
  if (!Buffer.from(payload(actual)).equals(payload(pkg))) fail('Request differs from verified installation');
  const {catalog,visibility} = await import('./package-catalog-verify.mjs');
  const {loadLocales} = await import('./package-catalog-verify.mjs');
  const languages = await loadLocales();
  const original = read(ledgerPath);
  const releases = JSON.parse(original);
  const moderation = join(dirname(ledgerPath),'moderation.json');
  const snapshot = read(moderation);
  const events = JSON.parse(snapshot);
  const all = await catalog(languages,releases,[]);
  const {visible:published,hidden} = visibility(all,releases,events);
  const prior = checkUpdate(pkg,all);
  if (hidden.has(pkg.name)) fail('Package is delisted');
  checkUpdate(pkg,published);
  verifyDependencies(pkg,pins,published);
  await catalog(languages,[...releases,pkg],events);
  if (!options.receipt) console.log(JSON.stringify({receipt,previous:prior?.version ?? null,release:pkg},null,2));
  if (approve) {
    if (read(moderation)!==snapshot) fail('Moderation changed. Repeat verification.');
    appendRecord(ledgerPath,original,pkg);
    if (!options.receipt) console.log('Appended to the local review ledger. Inspect and commit the diff before publication.');
  }
}

async function main([action,file,project,name,output,purchase='',...extra]) {
  if (action==='init' && file && process.argv.length===4) {
    const {privateKey} = generateKeyPairSync('ec',{namedCurve:'prime256v1'});
    writeFileSync(file,privateKey.export({type:'pkcs8',format:'pem'}),exclusive);
    console.log(publicKey(privateKey));
    return;
  }
  if (action==='sign' && output && !extra.length) {
    const rel = relative(realpathSync(project),realpathSync(file));
    if (!isAbsolute(rel) && rel!=='..' && !rel.startsWith('..'+sep)) fail('Keep the key outside the project');
    const {release:pkg} = verifiedPackage(project,name,purchase);
    const key = createPrivateKey(readFileSync(file));
    if (publicKey(key)!==pkg.publisher) fail('Signer does not match public package key');
    pkg.signature = sign('sha256',payload(pkg),{key,dsaEncoding:'ieee-p1363'}).toString('hex');
    const id = await verifyRelease(pkg);
    writeFileSync(output,JSON.stringify(pkg),exclusive);
    console.log(id);
    return;
  }
  if (action==='review' && project && (process.argv.length===5 || (process.argv.length===6 && name==='--approve'))) {
    return review(file,project,name==='--approve');
  }
  fail('Expected init <key.pem> | sign <key.pem> <verification-project> <name> <release.json> [purchase-url] | review <release.json> <verification-project> [--approve]');
}
if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) main(process.argv.slice(2)).catch(err=>{
  console.error(err instanceof SyntaxError ? 'Invalid JSON or quoted manifest field' : err.message);
  process.exitCode = 1;
});
