// Publisher-side helper. Keep the key directory outside packages, SDKs and sites.
import { createCipheriv, createPrivateKey, createPublicKey, randomBytes, sign } from 'node:crypto';
import { dirname, isAbsolute, join, relative, sep } from 'node:path';
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';

const args = process.argv.slice(2);
const [file, name, version, kind, subject, expiry, directory, option] = args;
if (!file) throw Error('Expected P-256 private key file');
const key = createPrivateKey(readFileSync(file));
if (key.asymmetricKeyType !== 'ec' || key.asymmetricKeyDetails?.namedCurve !== 'prime256v1') throw Error('Expected P-256');
const pub = createPublicKey(key).export({format:'jwk'});
const publisher = Buffer.concat([Buffer.from([4]), Buffer.from(pub.x,'base64url'), Buffer.from(pub.y,'base64url')]).toString('hex');
const token = v => typeof v === 'string' && /^[a-zA-Z0-9_+-][a-zA-Z0-9._+-]{0,127}$/.test(v);
const signature = data => sign('sha256', data, {key, dsaEncoding:'ieee-p1363'});
const privateDir = dirname(realpathSync(file));
const exclusive = {flag:'wx', mode:0o600};

function contentKey(create) {
  const path = join(privateDir, `${name}@${version}.key`);
  if (create && !existsSync(path)) writeFileSync(path, randomBytes(32), exclusive);
  const bytes = readFileSync(path);
  if (bytes.length !== 32) throw Error('Expected a 32-byte module key');
  return bytes;
}

// Accept only the current compiler's canonical v1 output. Never forward META or DEPS.
function readModule(path) {
  const raw = readFileSync(path);
  if (raw.length < 60 || raw.toString('hex',0,12) !== '5a4d4f440100000004000000') throw Error('Expected --emit-zmod output');
  const sections = {};
  let cursor = 60;
  for (const [i,tag] of ['MODK','META','DEPS','OBJ0'].entries()) {
    const offset = 12 + i * 12;
    const end = cursor + raw.readUInt32LE(offset + 8);
    if (raw.toString('utf8',offset,offset+4) !== tag || raw.readUInt32LE(offset+4) !== cursor || end > raw.length)
      throw Error('Invalid module sections');
    sections[tag] = raw.subarray(cursor,end);
    cursor = end;
  }
  if (cursor !== raw.length || !sections.OBJ0.length) throw Error('Invalid module object');
  const meta = JSON.parse(sections.META.toString('utf8'));
  if (!token(meta.moduleTarget) || !token(meta.moduleTriple) || meta.publish !== true)
    throw Error('Rebuild the private module with current zanc --emit-zmod --publish');
  return {target:meta.moduleTarget, triple:meta.moduleTriple, obj:sections.OBJ0};
}

function protect(input, packageDir) {
  const root = realpathSync(packageDir);
  const modules = join(root, 'protected-zmod');
  const outside = (base, path) => {
    const rel = relative(base, path);
    return isAbsolute(rel) || rel === '..' || rel.startsWith('..' + sep);
  };
  if (!outside(root, privateDir) || !outside(root, realpathSync(input)))
    throw Error('Keep keys and unprotected modules outside the public package');
  const {target, triple, obj} = readModule(input);
  mkdirSync(modules, {recursive:true});
  if (outside(root, realpathSync(modules))) throw Error('Invalid module output directory');
  const fields = Buffer.from([name,version,target,triple,publisher].join('\n'));
  const header = Buffer.alloc(12);
  header.write('ZMOD');
  header.writeUInt32LE(2,4);
  header.writeUInt32LE(fields.length,8);
  const aad = Buffer.concat([header,fields]);
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm',contentKey(true),nonce);
  cipher.setAAD(aad);
  const encrypted = Buffer.concat([cipher.update(obj),cipher.final()]);
  const body = Buffer.concat([aad,nonce,cipher.getAuthTag(),encrypted]);
  const output = join(modules,`${target}.zmod`);
  writeFileSync(output,Buffer.concat([body,signature(body)]),{flag:'wx'});
  console.log(output);
}

if (args.length === 1) {
  console.log(publisher);
} else if (!token(name) || !token(version)) {
  throw Error('Expected name and version');
} else if (kind === 'protect' && args.length === 6) {
  protect(args[4],args[5]);
} else {
  if (!directory || !token(subject) || !(args.length === 7 || (args.length === 8 && option === '--module')) ||
      !['trial','paid'].includes(kind) || !/^\d{1,12}$/.test(expiry) ||
      (Number(expiry) * 1000 <= Date.now() && !(expiry === '0' && kind === 'paid'))) {
    throw Error('Expected name version paid|trial subject future-unix-seconds|0 output-directory [--module]');
  }
  const moduleGrant = option === '--module';
  const grant = `${kind}\n${subject}\n${expiry}\n` + (moduleGrant ? contentKey(false).toString('hex') + '\n' : '');
  const payload = Buffer.from(`zan-development-v${moduleGrant ? 2 : 1}\n${name}\n${version}\n${grant}`);
  writeFileSync(join(directory, `${name}@${version}.license`), grant + signature(payload).toString('hex') + '\n', exclusive);
}
