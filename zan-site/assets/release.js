// Shared by the publisher CLI, browser, intake and catalog build. Only the
// fixed set of public fields below belongs in a signed release request.
export const limit = 16384;
const fields = ['name','version','source','gitCommit','integrity','dependencies',
  'author','license','description','pricing','purchase','publisher'];
const encoder = new TextEncoder();
const bytes = hex => Uint8Array.from(hex.match(/../g), pair => parseInt(pair,16));
const version = /^(?:0|[1-9]\d{0,8})(?:\.(?:0|[1-9]\d{0,8})){2}$/;
const name = /^[A-Za-z]\w*(?:\.\w+)*$/;
const invalid = code => { throw Error(code); };

export function validPurchase(value) {
  if (typeof value !== 'string' || !/^https:\/\/[^@\\\s]{1,1024}$/.test(value)) return false;
  try {
    const url = new URL(value);
    return !!url.hostname && !url.username && !url.password;
  } catch { return false; }
}

export function validateIdentity(pkg) {
  if (!name.test(pkg.name) || pkg.name.length>127 || !pkg.name.includes('.') ||
      /^(zan|con|prn|aux|nul|com[1-9]|lpt[1-9])\./i.test(pkg.name)) invalid('name');
  if (!version.test(pkg.version)) invalid('version');
  if (!/^github:[a-zA-Z0-9][a-zA-Z0-9-]{0,38}\/[\w][\w.-]{0,99}#main$/.test(pkg.source) ||
      pkg.source.includes('..') || pkg.source.endsWith('.#main') ||
      !/^[0-9a-f]{40}$/.test(pkg.gitCommit)) invalid('source');
  if (pkg.pricing==='paid' ? !validPurchase(pkg.purchase) : pkg.pricing!=='free' || pkg.purchase!=='') invalid('pricing');
}

export function validateRelease(pkg) {
  if (!pkg || typeof pkg !== 'object' || Object.keys(pkg).some(k=>!fields.includes(k) && k!=='signature') ||
      fields.some(k=>k!=='dependencies' && (typeof pkg[k]!=='string' || pkg[k].trim()!==pkg[k] ||
        /[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(pkg[k])))) invalid('format');
  validateIdentity(pkg);
  if (!/^sha256:[0-9a-f]{64}$/.test(pkg.integrity)) invalid('source');
  if (!pkg.author || pkg.author.length>96 || !pkg.license || pkg.license.length>128 ||
      !pkg.description || pkg.description.length>512) invalid('format');
  if (!/^04[0-9a-f]{128}$/.test(pkg.publisher)) invalid('publisher');
  if (!Array.isArray(pkg.dependencies) || pkg.dependencies.length>64) invalid('dependencies');
  const seen = new Set([pkg.name.toLowerCase()]);
  for (const dep of pkg.dependencies) {
    if (typeof dep!=='string') invalid('dependencies');
    const parts = dep.split('@');
    if (parts.length!==2 || !name.test(parts[0]) || parts[0].length>127 ||
        !version.test(parts[1]) || seen.has(parts[0].toLowerCase())) invalid('dependencies');
    seen.add(parts[0].toLowerCase());
  }
  if (encoder.encode(JSON.stringify(pkg)).length>limit) invalid('format');
}

export function payload(pkg) {
  validateRelease(pkg);
  return encoder.encode('zan-package-release-v1\n'+JSON.stringify(fields.map(k=>pkg[k])));
}

async function receipt(data) {
  // Re-signing the same metadata must not create another queue entry.
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  return Array.from(digest,n=>n.toString(16).padStart(2,'0')).join('');
}

export async function verifyRelease(pkg) {
  const data = payload(pkg);
  if (typeof pkg.signature!=='string' || !/^[a-f0-9]{128}$/.test(pkg.signature)) invalid('signature');
  const key = await crypto.subtle.importKey('raw', bytes(pkg.publisher), {name:'ECDSA',namedCurve:'P-256'},false,['verify'])
    .catch(()=>invalid('publisher'));
  const valid = await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'}, key, bytes(pkg.signature), data);
  if (!valid) invalid('signature');
  return receipt(data);
}

export function catalogReceipt(row) {
  return receipt(payload(Object.fromEntries(fields.map(k=>[k,row[k]]))));
}

export function newer(next, current) {
  const a = next.split('.').map(Number), b = current.split('.').map(Number);
  for (let i=0;i<3;i++) if (a[i]!==b[i]) return a[i]>b[i];
  return false;
}

export function checkUpdate(pkg, packages) {
  const prior = packages.find(row=>row.name.toLowerCase()===pkg.name.toLowerCase());
  if (prior) {
    if (prior.name!==pkg.name || prior.publisher!==pkg.publisher || prior.source!==pkg.source) invalid('owner');
    if (!newer(pkg.version,prior.version)) invalid('version');
  }
  for (const dep of pkg.dependencies) {
    const [name, version] = dep.split('@');
    const row = packages.find(item=>item.name===name);
    if (!row || (row.version!==version && !row.history?.some(old=>old.version===version))) invalid('dependencies');
  }
  return prior;
}
