import { catalogReceipt, checkUpdate, limit, validateIdentity, verifyRelease } from './release.js';

const el = id=>document.getElementById(id);
const text = el('messages').dataset;
const api = document.querySelector('aside').dataset.api;
const wizard = el('wizard');
const input = el('file');
const send = el('send');
const paid = ()=>el('pricing').value==='paid';
const value = id=>el(id).value.trim();
const message = code=>Object.hasOwn(text,code)?text[code]:text.invalid;

function resetCommands() {
  el('purchase').required = paid();
  el('purchase').disabled = !paid();
  for (const field of ['purchase','encrypted']) el(field).closest('label').hidden = !paid();
  el('error').textContent = '';
  el('result').hidden = true;
  el('hint').hidden = false;
}
wizard.addEventListener('input',resetCommands);
resetCommands();
wizard.addEventListener('submit',event=>{
  event.preventDefault();
  const name = value('pkg'), version = value('version'), repo = value('repo'), gitCommit = value('commit');
  const purchase = paid()?value('purchase'):'';
  try {
    validateIdentity({name,version,source:`github:${repo}#main`,gitCommit,pricing:value('pricing'),purchase});
    // PowerShell also accepts typographic quotes as string delimiters.
    if (purchase && !/^[\x21-\x7e]+$/.test(purchase)) throw Error('pricing');
  } catch (err) {
    el('error').textContent = message(err.message);
    const field = {name:'pkg',version:'version',pricing:'purchase',source:'repo'}[err.message];
    el(field||'pkg').focus();
    return;
  }
  const urlArg = purchase ? ` '${purchase.replaceAll("'","''")}'` : '';
  el('commands').textContent = [
    '$key = "$HOME/zan-publisher.pem"',
    'New-Item -ItemType Directory -Force -Path _scratch -ErrorAction Stop | Out-Null',
    '$verify = New-Item -ItemType Directory -Path "_scratch/release-$([guid]::NewGuid())" -ErrorAction Stop',
    `./build/zan-pm init Release.Check --project $verify.FullName &&`,
    `./build/zan-pm add ${name} ${version} --source 'github:${repo}#${gitCommit}' --project $verify.FullName &&`,
    `./build/zan-pm install --registry github:joyspinch --project $verify.FullName &&`,
    `node scripts/package-release.mjs sign $key $verify.FullName ${name} (Join-Path $verify.FullName release.json)${urlArg} &&`,
    'Write-Output (Join-Path $verify.FullName release.json)'
  ].join('\n');
  const tool = `node scripts/package-license.mjs $key ${name} ${version}`;
  const protect = el('encrypted').checked;
  const flag = protect?' --module':'';
  el('grants').hidden = !paid();
  el('examples').textContent = [
    ...(protect ? ['./build/zanc ./private/Core.zan --emit-zmod --publish -o ./private/core.zmod',
      `${tool} protect ./private/core.zmod ./public-package`,''] : []),
    '$expires = [DateTimeOffset]::UtcNow.AddDays(7).ToUnixTimeSeconds()',
    `${tool} trial tester9 $expires ./private/trial${flag}`,
    `${tool} paid buyer42 0 ./private/paid${flag}`
  ].join('\n');
  el('result').hidden = false;
  el('hint').hidden = true;
  el('sign').focus();
});
const copy = document.querySelector('.copy');
const copyLabel = copy.textContent;
copy.onclick = async()=>{
  try { await navigator.clipboard.writeText(el('commands').textContent); copy.textContent = copy.dataset.done; }
  catch { copy.textContent = copy.dataset.fail; }
  setTimeout(()=>{copy.textContent=copyLabel;},2500);
};

let selected, generation=0;
function status(content,failed=false) {
  el('status').textContent=content;
  el('status').dataset.failed=String(failed);
}
async function get(path) {
  const res = await fetch(api+path,{cache:'no-store',signal:AbortSignal.timeout(10000)});
  if (!res.ok) throw Error('error');
  return res.json();
}
input.onchange = async()=>{
  const epoch = ++generation;
  const file = input.files[0];
  selected=null;
  send.hidden=el('preview').hidden=el('alternative').hidden=true;
  status('');
  if (!file) return;
  try {
    if (!/\.json$/i.test(file.name) || file.size>limit) throw Error('invalid');
    status(text.loading);
    const pkg=JSON.parse(await file.text());
    const id=await verifyRelease(pkg);
    const [catalog,intake] = await Promise.all([get('packages.json').catch(()=>null),get('submissions').catch(()=>null)]);
    if (generation!==epoch) return;
    if (!Array.isArray(catalog?.packages)) throw Error('error');
    const current=catalog.packages.find(row=>row.name===pkg.name && row.version===pkg.version);
    if (current?.publisher && await catalogReceipt(current)===id) {status(`${text.current} · ${pkg.name} ${pkg.version}`);return;}
    checkUpdate(pkg,catalog.packages);
    el('identity').textContent=`${pkg.name} · v${pkg.version}`;
    el('description').textContent=pkg.description;
    el('source').textContent=pkg.source.slice(7,-5);
    el('revision').textContent=pkg.gitCommit;
    el('author').textContent=`${pkg.author} · ${pkg.license}`;
    el('terms').textContent=pkg.purchase?`${text.paid} · ${pkg.purchase}`:text.free;
    el('depends').textContent=pkg.dependencies.join(', ')||'—';
    el('fingerprint').textContent=pkg.publisher;
    el('github').search='?'+new URLSearchParams({title:`[Package] ${pkg.name} ${pkg.version}`});
    selected={pkg,id};
    el('preview').hidden=false;
    send.hidden=intake?.enabled!==true;
    el('alternative').hidden=!send.hidden;
    status(text.ready);
  } catch (err) { if (generation===epoch) status(message(err.message),true); }
};
send.onclick=async()=>{
  if (!selected || send.disabled || send.hidden) return;
  const {pkg,id}=selected;
  input.disabled=send.disabled=true;
  status(text.loading);
  try {
    const res=await fetch(api+'submissions',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify(pkg),redirect:'error',signal:AbortSignal.timeout(15000)});
    const result=await res.json();
    if (!res.ok || result.id!==id || result.status!=='pending') {
      status(Object.hasOwn(text,result.error)?text[result.error]:text.error,true);
      return;
    }
    status(`${result.duplicate?text.duplicate:text.pending} · ${id}`);
    send.hidden=true;
    selected=null;
  } catch {status(text.error,true);}
  finally {input.disabled=send.disabled=false;}
};
