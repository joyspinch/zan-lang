import { realpathSync, statSync } from 'node:fs';
import { isAbsolute, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export function privateInbox(path) {
  if (!path || !isAbsolute(path)) throw Error('Set ZAN_RELEASE_INBOX to an absolute private directory');
  const inbox=realpathSync(path);
  const root=realpathSync(fileURLToPath(new URL('../../',import.meta.url)));
  const local=relative(root,inbox);
  if (!statSync(inbox).isDirectory() || local==='..' ||
      (!isAbsolute(local) && !local.startsWith('..'+sep) && !local.startsWith('_scratch'+sep))) {
    throw Error('Use a private inbox outside the repository or a test directory under _scratch');
  }
  return inbox;
}
