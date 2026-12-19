// Publisher-side helper. Keep the key outside the package, SDK and site.
import { createPrivateKey, createPublicKey, sign } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [file, name, version, kind, subject, expiry, directory] = process.argv.slice(2);
if (!file) throw Error('Expected P-256 private key file');
const key = createPrivateKey(readFileSync(file));
if (key.asymmetricKeyType !== 'ec' || key.asymmetricKeyDetails?.namedCurve !== 'prime256v1') throw Error('Expected P-256');
if (!name) {
  const pub = createPublicKey(key).export({format:'jwk'});
  console.log(Buffer.concat([Buffer.from([4]), Buffer.from(pub.x,'base64url'), Buffer.from(pub.y,'base64url')]).toString('hex'));
} else {
  if (!directory || ![name,version,subject].every(v => /^[a-zA-Z0-9_+-][a-zA-Z0-9._+-]{0,127}$/.test(v)) ||
      !['trial','paid'].includes(kind) || !/^\d{1,12}$/.test(expiry) ||
      (Number(expiry) * 1000 <= Date.now() && !(expiry === '0' && kind === 'paid'))) {
    throw Error('Expected name version paid|trial subject future-unix-seconds|0 output-directory');
  }
  const grant = `${kind}\n${subject}\n${expiry}\n`;
  const payload = Buffer.from(`zan-development-v1\n${name}\n${version}\n${grant}`);
  const signature = sign('sha256', payload, { key, dsaEncoding:'ieee-p1363' });
  writeFileSync(join(directory, `${name}@${version}.license`), grant + signature.toString('hex') + '\n', {flag:'wx',mode:0o600});
}
