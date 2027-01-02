// zan-gui-worker.js — Worker side of the Zan wasm32 GUI host.
//
// Runs a Zan wasm32 (WASI command) program synchronously inside a Web Worker (or a Node
// worker_thread). Everything the program needs comes through wasi_snapshot_preview1:
//   * a small WASI shim (args/env/clock/random/stdio + an in-memory file system), and
//   * the GUI device: a preopened handle named "/dev/zan-gui" (see
//     packages/Zan.Gui/src/Gui/Platform/Wasm/WasmHostProtocol.zan — keep both in sync).
// The program blocks in poll_oneoff while it waits for input; the worker then sleeps in
// Atomics.wait on the shared input ring that the page thread (zan-gui-page.js) fills from
// DOM events and requestAnimationFrame. Frames go back to the page with postMessage.
//
// Single file on purpose: some hosts (mini-game runtimes) only load the worker entry file.

const ERRNO = { SUCCESS: 0, AGAIN: 6, BADF: 8, EXIST: 20, INVAL: 28, ISDIR: 31, NOENT: 44, NOSYS: 52, NOTDIR: 54, NOTEMPTY: 55, SPIPE: 70 };
const FILETYPE = { UNKNOWN: 0, CHAR: 2, DIR: 3, FILE: 4 };
const DEVICE_PATH = '/dev/zan-gui';
const HEADER = 32;
const OP = { HELLO: 1, PRESENT_RECT: 2, PRESENT_COMMIT: 3, REQUEST_FRAME: 4, SET_TITLE: 5, CLIPBOARD_SET: 6,
  SET_CURSOR: 7, CURSOR_VISIBLE: 8, POINTER_LOCK: 9, IME_OPEN: 10, IME_CARET: 11, WINDOW_SIZE: 12, CLOSE: 13,
  GL_INIT: 14, GL_BATCH: 15, GL_DESTROY: 16 };
OP.FILE_DIALOG = 20; OP.FILE_IMPORT = 21; // Gui.Dialogs (WasmFileDialog)
OP.DRAW_BATCH = 30; // HostVectorBackend (HTML/SVG DOM)
OP.HOST_YIELD = 31; // Host-driven mode: unwind _start() keeping static state alive
OP.HTTP_REQ = 40; OP.HTTP_CANCEL = 41; // Concurrent async HTTP bridge
OP.STORAGE_OP = 42; // Persistent KV storage bridge (local/session)
OP.SET_HASH = 43; // Browser URL hash routing bridge
const OP_NAMES = Object.fromEntries(Object.entries(OP).map(([k, v]) => [v, k.toLowerCase()]));
// Shared ring layout (Int32 slots): [0] wake sequence, [1] tail (write), [2] head (read), [3] capacity.
const RING_DATA = 64;

class ExitSignal extends Error {
  constructor(code) { super('exit ' + code); this.code = code; }
}

// ---- in-memory file system -------------------------------------------------------------

function makeDir() { return { type: 'dir', children: new Map(), mtime: Date.now() }; }
function makeFile(bytes) { return { type: 'file', data: bytes || new Uint8Array(0), size: bytes ? bytes.length : 0, mtime: Date.now() }; }

class MemFs {
  constructor(files) {
    this.root = makeDir();
    this.ino = new WeakMap();
    this.nextIno = 1;
    for (const d of ['/home', '/tmp', '/fonts', '/assets', '/downloads', '/picked']) this.mkdirp(d);
    for (const [p, data] of Object.entries(files || {})) {
      const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
      const { parent, name } = this.parentOf(p, true);
      parent.children.set(name, makeFile(bytes.slice()));
    }
  }
  inode(node) { if (!this.ino.has(node)) this.ino.set(node, this.nextIno++); return this.ino.get(node); }
  split(path) { return path.split('/').filter((s) => s.length > 0 && s !== '.'); }
  mkdirp(path) {
    let cur = this.root;
    for (const part of this.split(path)) {
      let next = cur.children.get(part);
      if (!next) { next = makeDir(); cur.children.set(part, next); }
      cur = next;
    }
    return cur;
  }
  resolve(base, rel) {
    const parts = this.split(base).concat(this.split(rel));
    const out = [];
    for (const p of parts) { if (p === '..') out.pop(); else out.push(p); }
    return '/' + out.join('/');
  }
  lookup(path) {
    let cur = this.root;
    for (const part of this.split(path)) {
      if (cur.type !== 'dir') return null;
      cur = cur.children.get(part);
      if (!cur) return null;
    }
    return cur;
  }
  parentOf(path, create) {
    const parts = this.split(path);
    const name = parts.pop() || '';
    const parent = create ? this.mkdirp('/' + parts.join('/')) : this.lookup('/' + parts.join('/'));
    return { parent, name };
  }
}

// ---- WASI + GUI device -----------------------------------------------------------------

// Seed records (no SharedArrayBuffer) arrive concatenated; deviceRead hands out whole records,
// so split them up front instead of treating the whole seed as one record.
export function splitRecords(buf) {
  const out = [];
  let at = 0;
  while (at + HEADER <= buf.length) {
    const payloadLen = new DataView(buf.buffer, buf.byteOffset + at, HEADER).getInt32(28, true);
    const size = HEADER + ((Math.max(0, payloadLen) + 3) & ~3);
    if (at + size > buf.length) break;
    out.push(buf.subarray(at, at + size));
    at += size;
  }
  return out;
}

export class ZanGuiWorkerRuntime {
  constructor(opts) {
    this.post = opts.post;                 // (msg, transfer?) => void
    this.args = opts.args && opts.args.length ? opts.args : ['app.wasm'];
    this.env = opts.env || {};
    this.fs = new MemFs(opts.files);
    this.ring = opts.ring ? new Int32Array(opts.ring) : null;
    this.ringBytes = opts.ring ? new Uint8Array(opts.ring) : null;
    this.seedQueue = opts.seed ? splitRecords(new Uint8Array(opts.seed)) : []; // fallback when no SharedArrayBuffer
    this.sleepCell = typeof SharedArrayBuffer !== 'undefined' ? new Int32Array(new SharedArrayBuffer(4)) : null;
    this.memory = null;
    this.fds = new Map();
    this.fds.set(0, { kind: 'stdio' });
    this.fds.set(1, { kind: 'stdio', out: 'stdout', buf: '' });
    this.fds.set(2, { kind: 'stdio', out: 'stderr', buf: '' });
    this.fds.set(3, { kind: 'dir', path: '/', preopen: '/' });
    this.fds.set(4, { kind: 'device', preopen: DEVICE_PATH });
    this.nextFd = ZanAudioDevice.install(this, 5); // zan-audio: claims fd 5 when SharedArrayBuffer exists
    this.pendingRects = [];
    this.webglAllowed = opts.webgl !== false;     // zan-webgl: page may force the CPU backend
    this.webglCanvas = opts.webglCanvas || null;  // zan-webgl: test hook (w, h) => OffscreenCanvas-like
    this.webgl = null;
    this.decoder = new TextDecoder();
    this.encoder = new TextEncoder();
  }

  view() { return new DataView(this.memory.buffer); }
  bytes(ptr, len) { return new Uint8Array(this.memory.buffer, ptr, len); }
  str(ptr, len) { return this.decoder.decode(this.bytes(ptr, len).slice()); }

  imports() {
    const self = this;
    const impl = {
      args_sizes_get(argcPtr, bufSizePtr) {
        const dv = self.view();
        dv.setUint32(argcPtr, self.args.length, true);
        dv.setUint32(bufSizePtr, self.args.reduce((n, a) => n + self.encoder.encode(a).length + 1, 0), true);
        return ERRNO.SUCCESS;
      },
      args_get(argvPtr, bufPtr) { return self.writeStrings(self.args, argvPtr, bufPtr); },
      environ_sizes_get(countPtr, bufSizePtr) {
        const list = Object.entries(self.env).map(([k, v]) => k + '=' + v);
        const dv = self.view();
        dv.setUint32(countPtr, list.length, true);
        dv.setUint32(bufSizePtr, list.reduce((n, a) => n + self.encoder.encode(a).length + 1, 0), true);
        return ERRNO.SUCCESS;
      },
      environ_get(envPtr, bufPtr) { return self.writeStrings(Object.entries(self.env).map(([k, v]) => k + '=' + v), envPtr, bufPtr); },
      clock_res_get(id, outPtr) { self.view().setBigUint64(outPtr, 1000n, true); return ERRNO.SUCCESS; },
      clock_time_get(id, precision, outPtr) { self.view().setBigUint64(outPtr, self.now(id), true); return ERRNO.SUCCESS; },
      random_get(ptr, len) {
        for (let off = 0; off < len; off += 65536) crypto.getRandomValues(self.bytes(ptr + off, Math.min(65536, len - off)));
        return ERRNO.SUCCESS;
      },
      sched_yield() { return ERRNO.SUCCESS; },
      proc_exit(code) { throw new ExitSignal(code); },
      fd_write(fd, iovs, iovsLen, outPtr) { return self.fdWrite(fd, iovs, iovsLen, outPtr); },
      fd_read(fd, iovs, iovsLen, outPtr) { return self.fdRead(fd, iovs, iovsLen, outPtr); },
      fd_close(fd) {
        if (fd <= 4 || ZanAudioDevice.owns(self, fd)) return ERRNO.SUCCESS;
        const f = self.fds.get(fd);
        if (f && f.kind === 'file' && f.path && f.path.startsWith('/downloads/')) self.offerDownload(f);
        return self.fds.delete(fd) ? ERRNO.SUCCESS : ERRNO.BADF;
      },
      fd_seek(fd, offset, whence, outPtr) { return self.fdSeek(fd, offset, whence, outPtr); },
      fd_tell(fd, outPtr) { return self.fdSeek(fd, 0n, 1, outPtr); },
      fd_sync() { return ERRNO.SUCCESS; },
      fd_datasync() { return ERRNO.SUCCESS; },
      fd_advise() { return ERRNO.SUCCESS; },
      fd_fdstat_get(fd, outPtr) { return self.fdStat(fd, outPtr); },
      fd_fdstat_set_flags() { return ERRNO.SUCCESS; },
      fd_filestat_get(fd, outPtr) {
        const f = self.fds.get(fd);
        if (!f) return ERRNO.BADF;
        if (f.kind === 'file') return self.writeFilestat(outPtr, f.node);
        if (f.kind === 'dir') return self.writeFilestat(outPtr, self.fs.lookup(f.path));
        self.writeFilestat(outPtr, null, FILETYPE.CHAR);
        return ERRNO.SUCCESS;
      },
      fd_filestat_set_size(fd, size) {
        const f = self.fds.get(fd);
        if (!f || f.kind !== 'file') return ERRNO.BADF;
        self.resizeFile(f.node, Number(size));
        return ERRNO.SUCCESS;
      },
      fd_prestat_get(fd, outPtr) {
        const f = self.fds.get(fd);
        if (!f || !f.preopen) return ERRNO.BADF;
        const dv = self.view();
        dv.setUint8(outPtr, 0);
        dv.setUint32(outPtr + 4, self.encoder.encode(f.preopen).length, true);
        return ERRNO.SUCCESS;
      },
      fd_prestat_dir_name(fd, pathPtr, pathLen) {
        const f = self.fds.get(fd);
        if (!f || !f.preopen) return ERRNO.BADF;
        self.bytes(pathPtr, pathLen).set(self.encoder.encode(f.preopen).subarray(0, pathLen));
        return ERRNO.SUCCESS;
      },
      fd_readdir(fd, bufPtr, bufLen, cookie, outPtr) { return self.readDir(fd, bufPtr, bufLen, Number(cookie), outPtr); },
      path_open(dirfd, dirflags, pathPtr, pathLen, oflags, rightsBase, rightsInh, fdflags, outFdPtr) {
        return self.pathOpen(dirfd, self.str(pathPtr, pathLen), oflags, fdflags, outFdPtr);
      },
      path_filestat_get(dirfd, flags, pathPtr, pathLen, outPtr) {
        const p = self.absPath(dirfd, self.str(pathPtr, pathLen));
        if (p === null) return ERRNO.BADF;
        const node = self.fs.lookup(p);
        if (!node) return ERRNO.NOENT;
        return self.writeFilestat(outPtr, node);
      },
      path_create_directory(dirfd, pathPtr, pathLen) {
        const p = self.absPath(dirfd, self.str(pathPtr, pathLen));
        if (p === null) return ERRNO.BADF;
        if (self.fs.lookup(p)) return ERRNO.EXIST;
        self.fs.mkdirp(p);
        return ERRNO.SUCCESS;
      },
      path_unlink_file(dirfd, pathPtr, pathLen) { return self.removePath(dirfd, self.str(pathPtr, pathLen), 'file'); },
      path_remove_directory(dirfd, pathPtr, pathLen) { return self.removePath(dirfd, self.str(pathPtr, pathLen), 'dir'); },
      path_rename(fd, oldPtr, oldLen, newFd, newPtr, newLen) {
        const from = self.absPath(fd, self.str(oldPtr, oldLen));
        const to = self.absPath(newFd, self.str(newPtr, newLen));
        if (from === null || to === null) return ERRNO.BADF;
        const src = self.fs.parentOf(from, false);
        const node = src.parent && src.parent.children.get(src.name);
        if (!node) return ERRNO.NOENT;
        const dst = self.fs.parentOf(to, true);
        src.parent.children.delete(src.name);
        dst.parent.children.set(dst.name, node);
        return ERRNO.SUCCESS;
      },
      path_readlink() { return ERRNO.INVAL; },
      path_symlink() { return ERRNO.NOSYS; },
      path_filestat_set_times() { return ERRNO.SUCCESS; },
      fd_filestat_set_times() { return ERRNO.SUCCESS; },
      poll_oneoff(inPtr, outPtr, nsubs, outCountPtr) { return self.pollOneoff(inPtr, outPtr, nsubs, outCountPtr); },
    };
    const wasi = new Proxy(impl, {
      get(target, name) { return name in target ? target[name] : () => ERRNO.NOSYS; },
    });
    return { wasi_snapshot_preview1: wasi };
  }

  now(id) {
    if (id === 0) return BigInt(Date.now()) * 1000000n;
    return BigInt(Math.round(performance.now() * 1000)) * 1000n;
  }

  writeStrings(list, ptrsPtr, bufPtr) {
    const dv = this.view();
    let off = bufPtr;
    list.forEach((s, i) => {
      const b = this.encoder.encode(s);
      dv.setUint32(ptrsPtr + i * 4, off, true);
      this.bytes(off, b.length).set(b);
      dv.setUint8(off + b.length, 0);
      off += b.length + 1;
    });
    return ERRNO.SUCCESS;
  }

  gather(iovs, iovsLen) {
    const dv = this.view();
    const parts = [];
    for (let i = 0; i < iovsLen; i++) {
      const ptr = dv.getUint32(iovs + i * 8, true);
      const len = dv.getUint32(iovs + i * 8 + 4, true);
      if (len > 0) parts.push({ ptr, len });
    }
    return parts;
  }

  // ---- stdio / files ----

  fdWrite(fd, iovs, iovsLen, outPtr) {
    const f = this.fds.get(fd);
    if (!f) return ERRNO.BADF;
    const parts = this.gather(iovs, iovsLen);
    const total = parts.reduce((n, p) => n + p.len, 0);
    if (f.kind === 'device') {
      this.deviceCommand(parts, total);
    } else if (f.kind === 'audio') {
      f.dev.command(parts, total);
    } else if (f.kind === 'stdio') {
      if (!f.out) return ERRNO.BADF;
      for (const p of parts) f.buf += this.decoder.decode(this.bytes(p.ptr, p.len).slice(), { stream: true });
      let nl;
      while ((nl = f.buf.indexOf('\n')) >= 0) {
        this.post({ t: f.out, text: f.buf.slice(0, nl) });
        f.buf = f.buf.slice(nl + 1);
      }
    } else if (f.kind === 'file') {
      if (f.append) f.pos = f.node.size;
      this.resizeFile(f.node, Math.max(f.node.size, f.pos + total));
      for (const p of parts) { f.node.data.set(this.bytes(p.ptr, p.len), f.pos); f.pos += p.len; }
      f.node.mtime = Date.now();
      f.dirty = true;
    } else {
      return ERRNO.ISDIR;
    }
    this.view().setUint32(outPtr, total, true);
    return ERRNO.SUCCESS;
  }

  fdRead(fd, iovs, iovsLen, outPtr) {
    const f = this.fds.get(fd);
    if (!f) return ERRNO.BADF;
    const parts = this.gather(iovs, iovsLen);
    let n = 0;
    if (f.kind === 'device') {
      n = this.deviceRead(parts);
    } else if (f.kind === 'audio') {
      n = f.dev.status(parts);
    } else if (f.kind === 'file') {
      for (const p of parts) {
        const take = Math.max(0, Math.min(p.len, f.node.size - f.pos));
        this.bytes(p.ptr, take).set(f.node.data.subarray(f.pos, f.pos + take));
        f.pos += take;
        n += take;
        if (take < p.len) break;
      }
    } else if (f.kind === 'dir') {
      return ERRNO.ISDIR;
    }
    this.view().setUint32(outPtr, n, true);
    return ERRNO.SUCCESS;
  }

  fdSeek(fd, offset, whence, outPtr) {
    const f = this.fds.get(fd);
    if (!f) return ERRNO.BADF;
    if (f.kind !== 'file') return ERRNO.SPIPE;
    const off = Number(offset);
    const base = whence === 0 ? 0 : whence === 1 ? f.pos : f.node.size;
    if (base + off < 0) return ERRNO.INVAL;
    f.pos = base + off;
    this.view().setBigUint64(outPtr, BigInt(f.pos), true);
    return ERRNO.SUCCESS;
  }

  fdStat(fd, outPtr) {
    const f = this.fds.get(fd);
    if (!f) return ERRNO.BADF;
    const dv = this.view();
    const type = f.kind === 'file' ? FILETYPE.FILE : (f.kind === 'dir' || f.kind === 'device' || f.kind === 'audio') ? FILETYPE.DIR : FILETYPE.CHAR;
    dv.setUint8(outPtr, type);
    dv.setUint16(outPtr + 2, f.append ? 1 : 0, true);
    dv.setBigUint64(outPtr + 8, 0xffffffffffffffffn, true);
    dv.setBigUint64(outPtr + 16, 0xffffffffffffffffn, true);
    return ERRNO.SUCCESS;
  }

  writeFilestat(outPtr, node, forcedType) {
    const dv = this.view();
    for (let i = 0; i < 64; i += 8) dv.setBigUint64(outPtr + i, 0n, true);
    const type = forcedType !== undefined ? forcedType : node.type === 'dir' ? FILETYPE.DIR : FILETYPE.FILE;
    dv.setBigUint64(outPtr + 8, BigInt(node ? this.fs.inode(node) : 0), true);
    dv.setUint8(outPtr + 16, type);
    dv.setBigUint64(outPtr + 24, 1n, true);
    dv.setBigUint64(outPtr + 32, BigInt(node && node.type === 'file' ? node.size : 0), true);
    const t = BigInt(node ? node.mtime : Date.now()) * 1000000n;
    dv.setBigUint64(outPtr + 40, t, true);
    dv.setBigUint64(outPtr + 48, t, true);
    dv.setBigUint64(outPtr + 56, t, true);
    return ERRNO.SUCCESS;
  }

  resizeFile(node, size) {
    if (size > node.data.length) {
      const grown = new Uint8Array(Math.max(size, node.data.length * 2, 256));
      grown.set(node.data.subarray(0, node.size));
      node.data = grown;
    } else if (size < node.size) {
      node.data.fill(0, size, node.size);
    }
    node.size = size;
  }

  absPath(dirfd, rel) {
    const d = this.fds.get(dirfd);
    if (!d || d.kind !== 'dir') return null;
    return rel.startsWith('/') ? this.fs.resolve('/', rel) : this.fs.resolve(d.path, rel);
  }

  pathOpen(dirfd, rel, oflags, fdflags, outFdPtr) {
    const p = this.absPath(dirfd, rel);
    if (p === null) return ERRNO.BADF;
    let node = this.fs.lookup(p);
    if (node && (oflags & 4) && (oflags & 1)) return ERRNO.EXIST;
    if (!node) {
      if (!(oflags & 1)) return ERRNO.NOENT;
      const { parent, name } = this.fs.parentOf(p, false);
      if (!parent || parent.type !== 'dir') return ERRNO.NOENT;
      node = makeFile();
      parent.children.set(name, node);
    }
    if ((oflags & 2) && node.type !== 'dir') return ERRNO.NOTDIR;
    const fd = this.nextFd++;
    if (node.type === 'dir') {
      this.fds.set(fd, { kind: 'dir', path: p });
    } else {
      if (oflags & 8) this.resizeFile(node, 0);
      this.fds.set(fd, { kind: 'file', node, pos: 0, append: (fdflags & 1) !== 0, path: p, wrote: (oflags & 9) !== 0 });
    }
    this.view().setUint32(outFdPtr, fd, true);
    return ERRNO.SUCCESS;
  }

  removePath(dirfd, rel, type) {
    const p = this.absPath(dirfd, rel);
    if (p === null) return ERRNO.BADF;
    const { parent, name } = this.fs.parentOf(p, false);
    const node = parent && parent.children.get(name);
    if (!node) return ERRNO.NOENT;
    if (type === 'file' && node.type === 'dir') return ERRNO.ISDIR;
    if (type === 'dir' && node.type !== 'dir') return ERRNO.NOTDIR;
    if (type === 'dir' && node.children.size > 0) return ERRNO.NOTEMPTY;
    parent.children.delete(name);
    return ERRNO.SUCCESS;
  }

  readDir(fd, bufPtr, bufLen, cookie, outPtr) {
    const f = this.fds.get(fd);
    if (!f || f.kind !== 'dir') return ERRNO.BADF;
    const node = this.fs.lookup(f.path);
    const entries = [['.', node], ['..', node]].concat([...node.children.entries()]);
    const out = new Uint8Array(bufLen);
    let used = 0;
    for (let i = cookie; i < entries.length && used < bufLen; i++) {
      const [name, child] = entries[i];
      const nb = this.encoder.encode(name);
      const rec = new Uint8Array(24 + nb.length);
      const rv = new DataView(rec.buffer);
      rv.setBigUint64(0, BigInt(i + 1), true);
      rv.setBigUint64(8, BigInt(this.fs.inode(child)), true);
      rv.setUint32(16, nb.length, true);
      rv.setUint8(20, child.type === 'dir' ? FILETYPE.DIR : FILETYPE.FILE);
      rec.set(nb, 24);
      const take = Math.min(rec.length, bufLen - used);
      out.set(rec.subarray(0, take), used);
      used += take;
    }
    this.bytes(bufPtr, used).set(out.subarray(0, used));
    this.view().setUint32(outPtr, used, true);
    return ERRNO.SUCCESS;
  }

  // ---- GUI device: commands (program -> host) ----

  deviceCommand(parts, total) {
    if (total < HEADER) return;
    // Fast path: header and payload arrive as two iovecs (WasiGuiDevice.Send).
    let head;
    let payload = null;
    if (parts[0].len >= HEADER) {
      head = new DataView(this.memory.buffer, parts[0].ptr, HEADER);
      if (parts[0].len > HEADER) payload = this.bytes(parts[0].ptr + HEADER, parts[0].len - HEADER);
      else if (parts.length > 1) payload = this.bytes(parts[1].ptr, parts[1].len);
    } else {
      const all = new Uint8Array(total);
      let off = 0;
      for (const p of parts) { all.set(this.bytes(p.ptr, p.len), off); off += p.len; }
      head = new DataView(all.buffer, 0, HEADER);
      payload = all.subarray(HEADER);
    }
    const h = [];
    for (let i = 0; i < 8; i++) h.push(head.getInt32(i * 4, true));
    const [op, a, b, c, d, e, f, payloadLen] = h;
    if (payload && payload.length > payloadLen) payload = payload.subarray(0, payloadLen);
    if (op === OP.GL_BATCH) {                     // zan-webgl
      if (this.webgl && payload) this.webgl.execute(payload, a >>> 0);
      return;
    }
    if (op === OP.GL_INIT) {
      if (!this.webgl && this.webglAllowed && b === 1) this.webgl = ZanWebGl.create(this, this.webglCanvas);
      const dv = this.view();
      dv.setInt32(a >>> 0, this.webgl ? 1 : 0, true);
      dv.setInt32((a >>> 0) + 4, this.webgl ? this.webgl.maxTexture : 0, true);
      return;
    }
    if (op === OP.GL_DESTROY) {
      if (this.webgl) { this.webgl.destroy(); this.webgl = null; }
      return;
    }
    if (op === OP.PRESENT_RECT) {
      const pixels = new Uint8ClampedArray(payload.length);
      pixels.set(payload);
      this.pendingRects.push({ x: a, y: b, w: c, h: d, pixels });
      return;
    }
    if (op === OP.PRESENT_COMMIT) {
      const rects = this.pendingRects;
      this.pendingRects = [];
      this.post({ t: 'present', width: a, height: b, rects }, rects.map((r) => r.pixels.buffer));
      return;
    }
    if (op === OP.DRAW_BATCH) {
      const copy = new Uint8Array(payload ? payload.length : 0);
      if (payload && payload.length) copy.set(payload);
      this.post({ t: 'draw_batch', width: a, height: b, count: c, scale: d || 100, buf: copy }, [copy.buffer]);
      return;
    }
    if (op === OP.HOST_YIELD) {
      const err = new Error('zan_host_yield');
      err.isZanHostYield = true;
      throw err;
    }
    if (op === OP.FILE_IMPORT) { this.importPicked(payload, a >>> 0); return; }
    if (op === OP.HTTP_REQ) {
      const raw = payload ? payload.slice() : new Uint8Array(0);
      const mEnd = Math.min(Math.max(0, d), raw.length);
      const uEnd = Math.min(mEnd + Math.max(0, e), raw.length);
      const hEnd = Math.min(uEnd + Math.max(0, f), raw.length);
      this.post({
        t: 'op', op: 'http_req', reqId: a, timeoutMs: b,
        method: this.decoder.decode(raw.subarray(0, mEnd)) || 'GET',
        url: this.decoder.decode(raw.subarray(mEnd, uEnd)),
        headers: this.decoder.decode(raw.subarray(uEnd, hEnd)),
        body: this.decoder.decode(raw.subarray(hEnd)),
      });
      return;
    }
    if (op === OP.HTTP_CANCEL) {
      this.post({ t: 'op', op: 'http_cancel', reqId: a });
      return;
    }
    if (op === OP.STORAGE_OP) {
      const raw = payload ? payload.slice() : new Uint8Array(0);
      const kEnd = c === 2 ? Math.min(Math.max(0, d), raw.length) : raw.length;
      this.post({
        t: 'op', op: 'storage_op', reqId: a, store: b, action: c,
        key: this.decoder.decode(raw.subarray(0, kEnd)),
        value: c === 2 ? this.decoder.decode(raw.subarray(kEnd)) : '',
      });
      return;
    }
    const text = payload && payload.length ? this.decoder.decode(payload.slice()) : '';
    this.post({ t: 'op', op: OP_NAMES[op] || String(op), a, b, c, d, e, f, text });
  }

  // Gui.Dialogs: the page picked files and handed blob: URLs; copy one into MemFs synchronously
  // (sync XHR is allowed in dedicated workers). Payload = url \n path; result cell = 1 ok / 0 failed.
  importPicked(payload, cell) {
    let ok = 0;
    try {
      const [url, path] = this.decoder.decode(payload.slice()).split('\n');
      if (typeof XMLHttpRequest !== 'undefined' && url && path) {
        const x = new XMLHttpRequest();
        x.open('GET', url, false);
        x.responseType = 'arraybuffer';
        x.send();
        if ((x.status === 200 || x.status === 0) && x.response) {
          const { parent, name } = this.fs.parentOf(path, true);
          parent.children.set(name, makeFile(new Uint8Array(x.response)));
          ok = 1;
        }
      }
    } catch (e) { ok = 0; }
    if (cell) this.view().setInt32(cell, ok, true);
  }

  // Gui.Dialogs: files written under /downloads/ (FileDialog.SaveFile on the web) become browser downloads on close.
  offerDownload(f) {
    if (!f.wrote && !f.dirty) return;
    const bytes = f.node.data.slice(0, f.node.size);
    this.post({ t: 'download', name: f.path.split('/').pop(), bytes }, [bytes.buffer]);
  }

  // ---- GUI device: records (host -> program) ----

  pushRecord(kind, x = 0, y = 0, button = 0, code = 0, mods = 0, flag = 0, text = '') {
    let payload = null;
    if (text) {
      if (typeof TextEncoder !== 'undefined') {
        payload = new TextEncoder().encode(text);
      } else {
        const bytes = [];
        for (let i = 0; i < text.length; i++) {
          let cp = text.charCodeAt(i);
          if (cp < 0x80) bytes.push(cp);
          else if (cp < 0x800) bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
          else if (cp >= 0xd800 && cp <= 0xdbff && i + 1 < text.length) {
            const lo = text.charCodeAt(++i);
            cp = 0x10000 + (((cp - 0xd800) << 10) | (lo - 0xdc00));
            bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
          } else {
            bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
          }
        }
        payload = new Uint8Array(bytes);
      }
    }
    const plen = payload ? payload.length : 0;
    const rec = new Uint8Array(HEADER + ((plen + 3) & ~3));
    const dv = new DataView(rec.buffer);
    dv.setInt32(0, kind | 0, true);
    dv.setInt32(4, x | 0, true);
    dv.setInt32(8, y | 0, true);
    dv.setInt32(12, button | 0, true);
    dv.setInt32(16, code | 0, true);
    dv.setInt32(20, mods | 0, true);
    dv.setInt32(24, flag | 0, true);
    dv.setInt32(28, plen | 0, true);
    if (payload) rec.set(payload, HEADER);
    this.seedQueue.push(rec);
  }

  ringAvailable() {
    if (this.ring) return Atomics.load(this.ring, 1) !== Atomics.load(this.ring, 2);
    return this.seedQueue.length > 0;
  }

  ringRead(off, len, out, outOff) {
    const cap = this.ring[3];
    for (let i = 0; i < len; i++) out[outOff + i] = this.ringBytes[RING_DATA + ((off + i) % cap)];
  }

  deviceRead(parts) {
    if (parts.length === 0) return 0;
    const dst = this.bytes(parts[0].ptr, parts[0].len); // WasiGuiDevice reads with a single iovec
    let used = 0;
    if (!this.ring) {
      while (this.seedQueue.length) {
        const rec = this.seedQueue[0];
        if (rec.length > dst.length) { this.seedQueue.shift(); continue; } // can never fit: drop, don't stall
        if (used + rec.length > dst.length) break;
        dst.set(rec, used);
        used += rec.length;
        this.seedQueue.shift();
      }
      return used;
    }
    const cap = this.ring[3];
    let head = Atomics.load(this.ring, 2);
    const tail = Atomics.load(this.ring, 1);
    const hdr = new Uint8Array(HEADER);
    while (head !== tail) {
      this.ringRead(head, HEADER, hdr, 0);
      const payloadLen = new DataView(hdr.buffer).getInt32(28, true);
      const size = HEADER + ((payloadLen + 3) & ~3);
      if (size > dst.length) { head = (head + size) % cap; continue; } // can never fit: skip, don't spin
      if (used + size > dst.length) break;
      this.ringRead(head, size, dst, used);
      used += size;
      head = (head + size) % cap;
    }
    Atomics.store(this.ring, 2, head);
    return used;
  }

  sleepUntil(deadlineMs, watchDevice) {
    for (;;) {
      if (watchDevice && this.ringAvailable()) return true;
      const left = deadlineMs - performance.now();
      if (left <= 0) return false;
      if (watchDevice && this.ring) {
        const seq = Atomics.load(this.ring, 0);
        if (this.ringAvailable()) return true;
        Atomics.wait(this.ring, 0, seq, Math.min(left, 1000));
      } else if (this.sleepCell) {
        Atomics.wait(this.sleepCell, 0, 0, Math.min(left, 1000));
      } else {
        // No SharedArrayBuffer: input cannot reach a busy worker anyway; bounded spin keeps pacing.
        const until = performance.now() + Math.min(left, 16);
        while (performance.now() < until) { /* spin */ }
      }
    }
  }

  pollOneoff(inPtr, outPtr, nsubs, outCountPtr) {
    const dv = this.view();
    const subs = [];
    let deadline = Infinity;
    for (let i = 0; i < nsubs; i++) {
      const s = inPtr + i * 48;
      const userdata = dv.getBigUint64(s, true);
      const tag = dv.getUint8(s + 8);
      if (tag === 0) {
        const id = dv.getUint32(s + 16, true);
        const timeout = Number(dv.getBigUint64(s + 24, true)) / 1e6;
        const abs = (dv.getUint16(s + 40, true) & 1) !== 0;
        const nowMs = id === 0 ? Date.now() : performance.now();
        const rel = abs ? timeout - nowMs : timeout;
        const at = performance.now() + Math.max(0, rel);
        subs.push({ userdata, tag, at });
        deadline = Math.min(deadline, at);
      } else {
        subs.push({ userdata, tag, fd: dv.getUint32(s + 16, true) });
      }
    }
    const watchDevice = subs.some((s) => s.tag === 1 && this.fds.get(s.fd) && this.fds.get(s.fd).kind === 'device');
    const immediate = subs.some((s) => s.tag !== 0 && !(this.fds.get(s.fd) && this.fds.get(s.fd).kind === 'device'));
    if (!immediate) {
      if (deadline === Infinity && !watchDevice) return ERRNO.INVAL;
      this.sleepUntil(deadline === Infinity ? performance.now() + 1e9 : deadline, watchDevice);
    }
    const nowMs = performance.now();
    let n = 0;
    for (const s of subs) {
      let ready = false;
      if (s.tag === 0) ready = nowMs >= s.at;
      else {
        const f = this.fds.get(s.fd);
        ready = !f ? true : f.kind === 'device' ? this.ringAvailable() : true;
      }
      if (!ready) continue;
      const e = outPtr + n * 32;
      for (let k = 0; k < 32; k += 8) dv.setBigUint64(e + k, 0n, true);
      dv.setBigUint64(e, s.userdata, true);
      dv.setUint16(e + 8, this.fds.get(s.fd) || s.tag === 0 ? 0 : ERRNO.BADF, true);
      dv.setUint8(e + 10, s.tag);
      n++;
    }
    dv.setUint32(outCountPtr, n, true);
    return ERRNO.SUCCESS;
  }

  flushStdio() {
    for (const fd of [1, 2]) {
      const f = this.fds.get(fd);
      if (f.buf) { this.post({ t: f.out, text: f.buf }); f.buf = ''; }
    }
  }

  async run(module) {
    const instance = await WebAssembly.instantiate(module, this.imports());
    this.memory = instance.exports.memory;
    let code = 0;
    try {
      instance.exports._start();
    } catch (err) {
      if (err instanceof ExitSignal) code = err.code;
      else { this.flushStdio(); this.post({ t: 'exit', code: -1, error: String(err && err.stack || err) }); return; }
    }
    this.flushStdio();
    this.post({ t: 'exit', code });
  }
}

// ==== zan-audio: WebAudio output device "/dev/zan-audio" =====================================
// Owned by the audio backend (packages/Zan.Desktop/src/System/Media/AudioEngine/
// AudioDevice.Wasm.zan — keep the protocol in sync). Commands use the same 32-byte header as
// the GUI device: [op, a, b, c, d, e, f, payloadLen].
//   1 OPEN a=rate b=channels c=format(1=f32) d=bufferFrames e=bufferCount
//   2 WRITE a=frames, payload = interleaved float32
//   3 START   4 STOP (pause + drop queued)   5 CLOSE
// A read returns one 32-byte status record [100, queuedFrames, capacityFrames, sampleRate,
// readCounter, 0, 0, 0]. PCM goes into a SharedArrayBuffer ring that zan-audio-worklet.js
// drains on the audio thread; the page (zan-audio-page.js) only wires the AudioWorkletNode.
// Without SharedArrayBuffer the device is not offered and the program falls back to no audio.

const AUDIO_DEVICE_PATH = '/dev/zan-audio';
const AUDIO_OP = { OPEN: 1, WRITE: 2, START: 3, STOP: 4, CLOSE: 5 };
const AUDIO_STATUS = 100;
const AUDIO_RING_HEADER = 64; // matches ZAN_AUDIO_RING_HEADER in zan-audio-worklet.js

export class ZanAudioDevice {
  static install(rt, fd) {
    if (typeof SharedArrayBuffer === 'undefined') return fd;
    rt.fds.set(fd, { kind: 'audio', preopen: AUDIO_DEVICE_PATH, dev: new ZanAudioDevice(rt) });
    return fd + 1;
  }

  static owns(rt, fd) {
    const f = rt.fds.get(fd);
    return !!f && f.kind === 'audio';
  }

  constructor(rt) {
    this.rt = rt;
    this.sab = null;
    this.ring = null;
    this.data = null;
    this.channels = 0;
    this.sampleRate = 0;
  }

  // Header + payload, gathered from the program's iovecs.
  command(parts, total) {
    if (total < HEADER) return;
    const all = new Uint8Array(total);
    let off = 0;
    for (const p of parts) { all.set(this.rt.bytes(p.ptr, p.len), off); off += p.len; }
    const dv = new DataView(all.buffer);
    const h = [];
    for (let i = 0; i < 8; i++) h.push(dv.getInt32(i * 4, true));
    const [op, a, b, c, d, e] = h;
    const payload = all.subarray(HEADER, HEADER + Math.min(h[7], total - HEADER));
    if (op === AUDIO_OP.OPEN) this.open(a, b, c, d, e);
    else if (op === AUDIO_OP.WRITE) this.write(a, payload);
    else if (op === AUDIO_OP.START) this.setRunning(true);
    else if (op === AUDIO_OP.STOP) this.setRunning(false);
    else if (op === AUDIO_OP.CLOSE) this.close();
  }

  open(rate, channels, format, bufferFrames, bufferCount) {
    if (format !== 1 || channels < 1 || rate < 8000) return;
    // Room for half a second or four device leads, whichever is larger, as a power of two.
    let cap = 1024;
    const want = Math.max(rate >> 1, bufferFrames * bufferCount * 4);
    while (cap < want) cap <<= 1;
    this.sab = new SharedArrayBuffer(AUDIO_RING_HEADER + cap * channels * 4);
    this.ring = new Int32Array(this.sab, 0, 16);
    this.data = new Float32Array(this.sab, AUDIO_RING_HEADER);
    this.ring[2] = cap;
    this.ring[3] = channels;
    this.ring[7] = rate;
    this.channels = channels;
    this.sampleRate = rate;
    this.rt.post({ t: 'audio', op: 'open', ring: this.sab, sampleRate: rate, channels });
  }

  readCounter() {
    return Atomics.load(this.ring, 5) === 1 ? Atomics.load(this.ring, 8) : Atomics.load(this.ring, 1);
  }

  write(frames, payload) {
    if (!this.ring || frames <= 0) return;
    const ch = this.channels;
    const cap = this.ring[2];
    const mask = cap - 1;
    const w = Atomics.load(this.ring, 0);
    const free = cap - ((w - this.readCounter()) | 0);
    const n = Math.max(0, Math.min(frames, free, Math.floor(payload.length / (ch * 4))));
    const src = new Float32Array(payload.buffer, payload.byteOffset, n * ch);
    for (let i = 0; i < n; i++) {
      const dst = ((w + i) & mask) * ch;
      for (let c = 0; c < ch; c++) this.data[dst + c] = src[i * ch + c];
    }
    Atomics.store(this.ring, 0, (w + n) | 0);
  }

  setRunning(on) {
    if (!this.ring) return;
    if (!on) {
      // Drop what is queued: the worklet moves its read counter to this target.
      Atomics.store(this.ring, 8, Atomics.load(this.ring, 0));
      Atomics.store(this.ring, 5, 1);
    }
    Atomics.store(this.ring, 4, on ? 1 : 0);
    this.rt.post({ t: 'audio', op: on ? 'start' : 'stop' });
  }

  close() {
    if (!this.ring) return;
    Atomics.store(this.ring, 4, 0);
    this.rt.post({ t: 'audio', op: 'close' });
    this.sab = null;
    this.ring = null;
    this.data = null;
  }

  status(parts) {
    if (parts.length === 0 || parts[0].len < HEADER) return 0;
    const dv = new DataView(this.rt.memory.buffer, parts[0].ptr, HEADER);
    const queued = this.ring ? (Atomics.load(this.ring, 0) - this.readCounter()) | 0 : 0;
    const vals = [AUDIO_STATUS, queued, this.ring ? this.ring[2] : 0, this.sampleRate, this.ring ? this.readCounter() : 0, 0, 0, 0];
    vals.forEach((v, i) => dv.setInt32(i * 4, v | 0, true));
    return HEADER;
  }
}
// ==== end zan-audio ===========================================================================

// ==== zan-webgl: WebGL2 command stream (GPU backend for 2D GUI + 3D) ===========================
// The other half of packages/Zan.Gui/src/Gui/Platform/Wasm/WebGlBridge.zan / WebGlProcs.zan —
// keep GL_OP and the argument layouts in sync. The program's GL entry points encode each call as
// int32 words [op | argc << 8, args...] into a command buffer in linear memory and hand it over
// with fd_write on /dev/zan-gui (OP.GL_BATCH, a = result cell). Commands that read or write the
// program's memory (uploads, read-backs, queries) are flushed at once and run synchronously here;
// object names are allocated by the program and passed inline. The context lives on this
// worker's own OffscreenCanvas; a present blits to its default framebuffer and the frame goes to
// the page as a transferred ImageBitmap (no CPU read-back, no putImageData copy).
// WebGL2 lacks texture swizzles and BGRA uploads; both are emulated (R/B swapped on upload), and
// a texture bound to an active sampler unit while attached to the draw framebuffer is unbound
// for that draw (WebGL rejects such feedback loops outright; desktop/ES drivers tolerate them).

const GL_OP = {
  ENABLE: 1, DISABLE: 2, BLEND_FUNC: 3, BLEND_FUNC_SEPARATE: 4, BLEND_EQUATION: 5, VIEWPORT: 6, SCISSOR: 7,
  CLEAR_COLOR: 8, CLEAR: 9, PIXEL_STOREI: 10, FLUSH: 11, FINISH: 12, GET_ERROR: 13, GET_STRING: 14,
  GET_INTEGERV: 15, DRAW_ARRAYS: 16, DRAW_ARRAYS_INSTANCED: 17, DRAW_ELEMENTS: 18, DRAW_ELEMENTS_INSTANCED: 19,
  DEPTH_FUNC: 20, DEPTH_MASK: 21, COLOR_MASK: 22, CULL_FACE: 23, FRONT_FACE: 24, POLYGON_OFFSET: 25,
  STENCIL_FUNC: 26, STENCIL_OP: 27, STENCIL_MASK: 28, CLEAR_STENCIL: 29, READ_PIXELS: 30,
  CREATE_SHADER: 31, SHADER_SOURCE: 32, COMPILE_SHADER: 33, GET_SHADERIV: 34, GET_SHADER_INFO_LOG: 35,
  DELETE_SHADER: 36, CREATE_PROGRAM: 37, ATTACH_SHADER: 38, LINK_PROGRAM: 39, GET_PROGRAMIV: 40,
  GET_PROGRAM_INFO_LOG: 41, USE_PROGRAM: 42, DELETE_PROGRAM: 43, GET_UNIFORM_LOCATION: 44,
  GET_ATTRIB_LOCATION: 45, UNIFORM1I: 46, UNIFORM1F: 47, UNIFORM2F: 48, UNIFORM3FV: 49, UNIFORM4F: 50,
  UNIFORM4FV: 51, UNIFORM_MATRIX4FV: 52, GEN_BUFFERS: 53, DELETE_BUFFERS: 54, BIND_BUFFER: 55,
  BUFFER_DATA: 56, BUFFER_SUB_DATA: 57, GEN_VERTEX_ARRAYS: 58, DELETE_VERTEX_ARRAYS: 59,
  BIND_VERTEX_ARRAY: 60, ENABLE_VERTEX_ATTRIB_ARRAY: 61, VERTEX_ATTRIB_POINTER: 62,
  VERTEX_ATTRIB_DIVISOR: 63, GEN_TEXTURES: 64, DELETE_TEXTURES: 65, BIND_TEXTURE: 66, ACTIVE_TEXTURE: 67,
  TEX_PARAMETERI: 68, TEX_IMAGE_2D: 69, TEX_SUB_IMAGE_2D: 70, GEN_FRAMEBUFFERS: 71,
  DELETE_FRAMEBUFFERS: 72, BIND_FRAMEBUFFER: 73, FRAMEBUFFER_TEXTURE_2D: 74, GEN_RENDERBUFFERS: 75,
  DELETE_RENDERBUFFERS: 76, BIND_RENDERBUFFER: 77, RENDERBUFFER_STORAGE: 78,
  RENDERBUFFER_STORAGE_MULTISAMPLE: 79, FRAMEBUFFER_RENDERBUFFER: 80, CHECK_FRAMEBUFFER_STATUS: 81,
  BLIT_FRAMEBUFFER: 82, INVALIDATE_FRAMEBUFFER: 83, GENERATE_MIPMAP: 84, CANVAS_SIZE: 100, PRESENT: 101,
};
const GLE = {
  TEXTURE_2D: 0x0DE1, TEXTURE0: 0x84C0, RGBA: 0x1908, BGRA: 0x80E1, RED: 0x1903, BLUE: 0x1905, RGBA8: 0x8058,
  R8: 0x8229, UNSIGNED_BYTE: 0x1401, DEPTH_COMPONENT: 0x1902, DEPTH_STENCIL: 0x84F9, DEPTH_COMPONENT16: 0x81A5,
  DEPTH_COMPONENT24: 0x81A6, DEPTH_COMPONENT32F: 0x8CAC, DEPTH24_STENCIL8: 0x88F0, UNSIGNED_SHORT: 0x1403,
  UNSIGNED_INT: 0x1405, FLOAT: 0x1406, FRAMEBUFFER: 0x8D40, READ_FRAMEBUFFER: 0x8CA8, DRAW_FRAMEBUFFER: 0x8CA9,
  SWIZZLE_R: 0x8E42, SWIZZLE_G: 0x8E43, SWIZZLE_B: 0x8E44, SWIZZLE_A: 0x8E45, MAX_ANISOTROPY: 0x84FE,
  UNPACK_ROW_LENGTH: 0x0CF2, UNPACK_SKIP_ROWS: 0x0CF3, UNPACK_SKIP_PIXELS: 0x0CF4, UNPACK_ALIGNMENT: 0x0CF5,
  PACK_ALIGNMENT: 0x0D05, COMPILE_STATUS: 0x8B81, LINK_STATUS: 0x8B82, INFO_LOG_LENGTH: 0x8B84,
  INVALID_ENUM: 0x0500,
};
// glEnable/glDisable capabilities WebGL2 accepts (desktop-only caps are dropped, not errored)
const GL_CAPS = new Set([0x0BE2, 0x0B44, 0x0B71, 0x0BD0, 0x8037, 0x809E, 0x80A0, 0x0C11, 0x0B90, 0x8C89]);
const GL_TYPED = { 0x1400: Int8Array, 0x1401: Uint8Array, 0x1402: Int16Array, 0x1403: Uint16Array, 0x1404: Int32Array,
  0x1405: Uint32Array, 0x1406: Float32Array, 0x140B: Uint16Array, 0x84FA: Uint32Array, 0x8363: Uint16Array,
  0x8033: Uint16Array, 0x8034: Uint16Array, 0x8368: Uint32Array, 0x8C3B: Uint32Array, 0x8C3E: Uint32Array };

export class ZanWebGl {
  // canvasFactory(w, h) → OffscreenCanvas-like (tests inject one); default: OffscreenCanvas.
  static create(rt, canvasFactory) {
    try {
      const make = canvasFactory || ((w, h) => (typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : null));
      const canvas = make(1, 1);
      if (!canvas || typeof canvas.transferToImageBitmap !== 'function') return null;
      const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false,
        premultipliedAlpha: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' });
      if (!gl) return null;
      return new ZanWebGl(rt, canvas, gl);
    } catch (err) {
      return null;
    }
  }

  constructor(rt, canvas, gl) {
    this.rt = rt;
    this.canvas = canvas;
    this.gl = gl;
    this.objs = new Map();             // program-side name -> WebGL object
    this.names = new WeakMap();        // WebGL object -> name (glGet* of bindings)
    this.locs = [];                    // uniform location id -> WebGLUniformLocation
    this.locCache = new Map();         // "program/name" -> location id
    this.unpack = { rowLength: 0, skipRows: 0, skipPixels: 0 };
    this.packAlignment = 4;
    this.swizzled = new Set();         // textures sampled with R/B swapped (TEXTURE_SWIZZLE emulation)
    this.activeUnit = 0;
    this.units = new Array(32).fill(0); // TEXTURE_2D binding per unit (names)
    this.drawFbo = 0;
    this.readFbo = 0;
    this.attach = new Map();           // fbo name -> Map(attachment -> texture name)
    this.pendingError = 0;
    this.aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    gl.getExtension('EXT_color_buffer_float');
    gl.getExtension('EXT_color_buffer_half_float');
    gl.getExtension('OES_texture_float_linear');
    this.maxSamples = gl.getParameter(0x8D57) | 0;
    this.maxTexture = gl.getParameter(0x0D33) | 0;
    this.stats = { batches: 0, commands: 0, draws: 0, syncs: 0, presents: 0, errors: 0 };
    this.warned = false;
    this.encoder = new TextEncoder();
    this.decoder = new TextDecoder();
  }

  destroy() {
    const ext = this.gl.getExtension('WEBGL_lose_context');
    if (ext) ext.loseContext();
    this.objs.clear();
  }

  mem() { return this.rt.memory.buffer; }
  u8(ptr, len) { return new Uint8Array(this.mem(), ptr, len); }
  obj(name) { return name ? (this.objs.get(name >>> 0) || null) : null; }
  put(name, o) { if (o) { this.objs.set(name >>> 0, o); this.names.set(o, name >>> 0); } }
  cstr(ptr) {
    const all = new Uint8Array(this.mem());
    let end = ptr;
    while (end < all.length && all[end] !== 0) end++;
    return this.decoder.decode(all.slice(ptr, end));
  }
  // UTF-8 into [ptr, ptr+cap) with a NUL; returns bytes written (without NUL).
  writeStr(ptr, cap, text) {
    if (!ptr || cap <= 0) return 0;
    const b = this.encoder.encode(text || '');
    const n = Math.min(b.length, cap - 1);
    const dst = this.u8(ptr, n + 1);
    dst.set(b.subarray(0, n));
    dst[n] = 0;
    return n;
  }
  typedView(type, ptr) {
    const T = GL_TYPED[type] || Uint8Array;
    const buf = this.mem();
    if (ptr % T.BYTES_PER_ELEMENT !== 0) return new T(buf.slice(ptr)); // unaligned: copy (rare)
    return new T(buf, ptr, Math.floor((buf.byteLength - ptr) / T.BYTES_PER_ELEMENT));
  }
  floats(base, idx, ptr, inline, count) {
    if (inline) return new Float32Array(base.buffer, base.byteOffset + idx * 4, count);
    if (ptr % 4 !== 0) return new Float32Array(this.mem().slice(ptr, ptr + count * 4));
    return new Float32Array(this.mem(), ptr, count);
  }

  // Run one batch. payload: Uint8Array over the command words (normally a view into linear memory).
  execute(payload, resultPtr) {
    const n = payload.length >> 2;
    const i32 = new Int32Array(payload.buffer, payload.byteOffset, n);
    const f32 = new Float32Array(payload.buffer, payload.byteOffset, n);
    let result = 0;
    let i = 0;
    this.stats.batches++;
    try {
      while (i < n) {
        const hdr = i32[i];
        const op = hdr & 0xff;
        const argc = hdr >>> 8;
        const r = this.exec(op, i + 1, i32, f32, payload);
        if (r !== undefined) result = r | 0;
        i += 1 + argc;
        this.stats.commands++;
      }
    } catch (err) {
      this.stats.errors++;
      if (!this.warned) { this.warned = true; this.rt.post({ t: 'stderr', text: 'zan-webgl: ' + String(err && err.stack || err) }); }
    }
    if (resultPtr) new DataView(this.mem()).setInt32(resultPtr, result, true);
  }

  exec(op, a, I, F, payload) {
    const gl = this.gl;
    switch (op) {
      case GL_OP.ENABLE: if (GL_CAPS.has(I[a])) gl.enable(I[a]); return;
      case GL_OP.DISABLE: if (GL_CAPS.has(I[a])) gl.disable(I[a]); return;
      case GL_OP.BLEND_FUNC: gl.blendFunc(I[a], I[a + 1]); return;
      case GL_OP.BLEND_FUNC_SEPARATE: gl.blendFuncSeparate(I[a], I[a + 1], I[a + 2], I[a + 3]); return;
      case GL_OP.BLEND_EQUATION: gl.blendEquation(I[a]); return;
      case GL_OP.VIEWPORT: gl.viewport(I[a], I[a + 1], I[a + 2], I[a + 3]); return;
      case GL_OP.SCISSOR: gl.scissor(I[a], I[a + 1], I[a + 2], I[a + 3]); return;
      case GL_OP.CLEAR_COLOR: gl.clearColor(F[a], F[a + 1], F[a + 2], F[a + 3]); return;
      case GL_OP.CLEAR: gl.clear(I[a]); return;
      case GL_OP.PIXEL_STOREI: return this.pixelStore(I[a], I[a + 1]);
      case GL_OP.FLUSH: gl.flush(); return;
      case GL_OP.FINISH: gl.finish(); this.stats.syncs++; return;
      case GL_OP.GET_ERROR: { this.stats.syncs++; const e = this.pendingError || gl.getError(); this.pendingError = 0; return e; }
      case GL_OP.GET_STRING: this.stats.syncs++; return this.writeStr(I[a + 1] >>> 0, I[a + 2], this.glString(I[a]));
      case GL_OP.GET_INTEGERV: this.stats.syncs++; this.getIntegerv(I[a], I[a + 1] >>> 0); return;
      case GL_OP.DRAW_ARRAYS: return this.draw(() => gl.drawArrays(I[a], I[a + 1], I[a + 2]));
      case GL_OP.DRAW_ARRAYS_INSTANCED: return this.draw(() => gl.drawArraysInstanced(I[a], I[a + 1], I[a + 2], I[a + 3]));
      case GL_OP.DRAW_ELEMENTS: return this.draw(() => gl.drawElements(I[a], I[a + 1], I[a + 2], I[a + 3]));
      case GL_OP.DRAW_ELEMENTS_INSTANCED: return this.draw(() => gl.drawElementsInstanced(I[a], I[a + 1], I[a + 2], I[a + 3], I[a + 4]));
      case GL_OP.DEPTH_FUNC: gl.depthFunc(I[a]); return;
      case GL_OP.DEPTH_MASK: gl.depthMask(I[a] !== 0); return;
      case GL_OP.COLOR_MASK: gl.colorMask(I[a] !== 0, I[a + 1] !== 0, I[a + 2] !== 0, I[a + 3] !== 0); return;
      case GL_OP.CULL_FACE: gl.cullFace(I[a]); return;
      case GL_OP.FRONT_FACE: gl.frontFace(I[a]); return;
      case GL_OP.POLYGON_OFFSET: gl.polygonOffset(F[a], F[a + 1]); return;
      case GL_OP.STENCIL_FUNC: gl.stencilFunc(I[a], I[a + 1], I[a + 2] >>> 0); return;
      case GL_OP.STENCIL_OP: gl.stencilOp(I[a], I[a + 1], I[a + 2]); return;
      case GL_OP.STENCIL_MASK: gl.stencilMask(I[a] >>> 0); return;
      case GL_OP.CLEAR_STENCIL: gl.clearStencil(I[a]); return;
      case GL_OP.READ_PIXELS: this.stats.syncs++; this.readPixels(I[a], I[a + 1], I[a + 2], I[a + 3], I[a + 4], I[a + 5], I[a + 6] >>> 0); return;
      case GL_OP.CREATE_SHADER: this.put(I[a + 1], gl.createShader(I[a])); return;
      case GL_OP.SHADER_SOURCE: this.stats.syncs++; this.shaderSource(I[a], I[a + 1], I[a + 2] >>> 0, I[a + 3] >>> 0); return;
      case GL_OP.COMPILE_SHADER: { const s = this.obj(I[a]); if (s) gl.compileShader(s); return; }
      case GL_OP.GET_SHADERIV: this.stats.syncs++; this.getObjectiv(true, I[a], I[a + 1], I[a + 2] >>> 0); return;
      case GL_OP.GET_SHADER_INFO_LOG: this.stats.syncs++; this.infoLog(true, I[a], I[a + 1], I[a + 2] >>> 0, I[a + 3] >>> 0); return;
      case GL_OP.DELETE_SHADER: { const s = this.obj(I[a]); if (s) { gl.deleteShader(s); this.objs.delete(I[a] >>> 0); } return; }
      case GL_OP.CREATE_PROGRAM: this.put(I[a], gl.createProgram()); return;
      case GL_OP.ATTACH_SHADER: { const p = this.obj(I[a]); const s = this.obj(I[a + 1]); if (p && s) gl.attachShader(p, s); return; }
      case GL_OP.LINK_PROGRAM: { const p = this.obj(I[a]); if (p) gl.linkProgram(p); return; }
      case GL_OP.GET_PROGRAMIV: this.stats.syncs++; this.getObjectiv(false, I[a], I[a + 1], I[a + 2] >>> 0); return;
      case GL_OP.GET_PROGRAM_INFO_LOG: this.stats.syncs++; this.infoLog(false, I[a], I[a + 1], I[a + 2] >>> 0, I[a + 3] >>> 0); return;
      case GL_OP.USE_PROGRAM: gl.useProgram(this.obj(I[a])); return;
      case GL_OP.DELETE_PROGRAM: { const p = this.obj(I[a]); if (p) { gl.deleteProgram(p); this.objs.delete(I[a] >>> 0); } return; }
      case GL_OP.GET_UNIFORM_LOCATION: this.stats.syncs++; return this.uniformLocation(I[a], I[a + 1] >>> 0);
      case GL_OP.GET_ATTRIB_LOCATION: { this.stats.syncs++; const p = this.obj(I[a]); return p ? gl.getAttribLocation(p, this.cstr(I[a + 1] >>> 0)) : -1; }
      case GL_OP.UNIFORM1I: if (I[a] >= 0) gl.uniform1i(this.locs[I[a]], I[a + 1]); return;
      case GL_OP.UNIFORM1F: if (I[a] >= 0) gl.uniform1f(this.locs[I[a]], F[a + 1]); return;
      case GL_OP.UNIFORM2F: if (I[a] >= 0) gl.uniform2f(this.locs[I[a]], F[a + 1], F[a + 2]); return;
      case GL_OP.UNIFORM4F: if (I[a] >= 0) gl.uniform4f(this.locs[I[a]], F[a + 1], F[a + 2], F[a + 3], F[a + 4]); return;
      case GL_OP.UNIFORM3FV:
      case GL_OP.UNIFORM4FV: {
        const comps = op === GL_OP.UNIFORM3FV ? 3 : 4;
        const inline = I[a + 2] === 0;
        if (!inline) this.stats.syncs++;
        if (I[a] < 0) return;
        const v = this.floats(payload, a + 3, I[a + 3] >>> 0, inline, I[a + 1] * comps);
        if (comps === 3) gl.uniform3fv(this.locs[I[a]], v); else gl.uniform4fv(this.locs[I[a]], v);
        return;
      }
      case GL_OP.UNIFORM_MATRIX4FV: {
        const inline = I[a + 3] === 0;
        if (!inline) this.stats.syncs++;
        if (I[a] < 0) return;
        gl.uniformMatrix4fv(this.locs[I[a]], I[a + 2] !== 0, this.floats(payload, a + 4, I[a + 4] >>> 0, inline, I[a + 1] * 16));
        return;
      }
      case GL_OP.GEN_BUFFERS: return this.gen(a, I, () => gl.createBuffer());
      case GL_OP.GEN_VERTEX_ARRAYS: return this.gen(a, I, () => gl.createVertexArray());
      case GL_OP.GEN_TEXTURES: return this.gen(a, I, () => gl.createTexture());
      case GL_OP.GEN_FRAMEBUFFERS: return this.gen(a, I, () => gl.createFramebuffer());
      case GL_OP.GEN_RENDERBUFFERS: return this.gen(a, I, () => gl.createRenderbuffer());
      case GL_OP.DELETE_BUFFERS: return this.del(a, I, (o) => gl.deleteBuffer(o));
      case GL_OP.DELETE_VERTEX_ARRAYS: return this.del(a, I, (o) => gl.deleteVertexArray(o));
      case GL_OP.DELETE_TEXTURES: return this.del(a, I, (o, name) => {
        gl.deleteTexture(o);
        this.swizzled.delete(name);
        for (let u = 0; u < this.units.length; u++) if (this.units[u] === name) this.units[u] = 0;
      });
      case GL_OP.DELETE_FRAMEBUFFERS: return this.del(a, I, (o, name) => {
        gl.deleteFramebuffer(o);
        this.attach.delete(name);
        if (this.drawFbo === name) this.drawFbo = 0;
        if (this.readFbo === name) this.readFbo = 0;
      });
      case GL_OP.DELETE_RENDERBUFFERS: return this.del(a, I, (o) => gl.deleteRenderbuffer(o));
      case GL_OP.BIND_BUFFER: gl.bindBuffer(I[a], this.obj(I[a + 1])); return;
      case GL_OP.BUFFER_DATA:
      case GL_OP.BUFFER_SUB_DATA: return this.bufferUpload(op, a, I, payload);
      case GL_OP.BIND_VERTEX_ARRAY: gl.bindVertexArray(this.obj(I[a])); return;
      case GL_OP.ENABLE_VERTEX_ATTRIB_ARRAY: gl.enableVertexAttribArray(I[a]); return;
      case GL_OP.VERTEX_ATTRIB_POINTER: gl.vertexAttribPointer(I[a], I[a + 1], I[a + 2], I[a + 3] !== 0, I[a + 4], I[a + 5]); return;
      case GL_OP.VERTEX_ATTRIB_DIVISOR: gl.vertexAttribDivisor(I[a], I[a + 1]); return;
      case GL_OP.BIND_TEXTURE:
        gl.bindTexture(I[a], this.obj(I[a + 1]));
        if (I[a] === GLE.TEXTURE_2D) this.units[this.activeUnit] = I[a + 1] >>> 0;
        return;
      case GL_OP.ACTIVE_TEXTURE: gl.activeTexture(I[a]); this.activeUnit = (I[a] - GLE.TEXTURE0) & 31; return;
      case GL_OP.TEX_PARAMETERI: return this.texParameter(I[a], I[a + 1], I[a + 2]);
      case GL_OP.TEX_IMAGE_2D:
      case GL_OP.TEX_SUB_IMAGE_2D: return this.texUpload(op === GL_OP.TEX_SUB_IMAGE_2D, a, I);
      case GL_OP.GENERATE_MIPMAP: gl.generateMipmap(I[a]); return;
      case GL_OP.BIND_FRAMEBUFFER: {
        const t = I[a];
        const name = I[a + 1] >>> 0;
        gl.bindFramebuffer(t, this.obj(name));
        if (t === GLE.FRAMEBUFFER || t === GLE.DRAW_FRAMEBUFFER) this.drawFbo = name;
        if (t === GLE.FRAMEBUFFER || t === GLE.READ_FRAMEBUFFER) this.readFbo = name;
        return;
      }
      case GL_OP.FRAMEBUFFER_TEXTURE_2D: {
        gl.framebufferTexture2D(I[a], I[a + 1], I[a + 2], this.obj(I[a + 3]), I[a + 4]);
        this.noteAttachment(I[a], I[a + 1], I[a + 3] >>> 0);
        return;
      }
      case GL_OP.BIND_RENDERBUFFER: gl.bindRenderbuffer(I[a], this.obj(I[a + 1])); return;
      case GL_OP.RENDERBUFFER_STORAGE: gl.renderbufferStorage(I[a], this.sizedRenderbuffer(I[a + 1]), I[a + 2], I[a + 3]); return;
      case GL_OP.RENDERBUFFER_STORAGE_MULTISAMPLE: {
        const samples = Math.max(0, Math.min(I[a + 1], this.maxSamples));
        const fmt = this.sizedRenderbuffer(I[a + 2]);
        if (samples > 0) gl.renderbufferStorageMultisample(I[a], samples, fmt, I[a + 3], I[a + 4]);
        else gl.renderbufferStorage(I[a], fmt, I[a + 3], I[a + 4]);
        return;
      }
      case GL_OP.FRAMEBUFFER_RENDERBUFFER:
        gl.framebufferRenderbuffer(I[a], I[a + 1], I[a + 2], this.obj(I[a + 3]));
        this.noteAttachment(I[a], I[a + 1], 0);
        return;
      case GL_OP.CHECK_FRAMEBUFFER_STATUS: this.stats.syncs++; return gl.checkFramebufferStatus(I[a]);
      case GL_OP.BLIT_FRAMEBUFFER:
        gl.blitFramebuffer(I[a], I[a + 1], I[a + 2], I[a + 3], I[a + 4], I[a + 5], I[a + 6], I[a + 7], I[a + 8], I[a + 9]);
        return;
      case GL_OP.INVALIDATE_FRAMEBUFFER: {
        const list = [];
        for (let k = 0; k < I[a + 1]; k++) list.push(I[a + 2 + k]);
        gl.invalidateFramebuffer(I[a], list);
        return;
      }
      case GL_OP.CANVAS_SIZE:
        if (this.canvas.width !== I[a]) this.canvas.width = I[a];
        if (this.canvas.height !== I[a + 1]) this.canvas.height = I[a + 1];
        return;
      case GL_OP.PRESENT: return this.present(I[a], I[a + 1]);
      default:
        throw new Error('unknown GL op ' + op);
    }
  }

  draw(fn) {
    this.stats.draws++;
    const att = this.drawFbo ? this.attach.get(this.drawFbo) : null;
    if (!att || att.size === 0) { fn(); return; }
    // WebGL refuses draws whose program samples a texture attached to the draw framebuffer.
    const gl = this.gl;
    const unbound = [];
    for (const tex of att.values()) {
      if (!tex) continue;
      for (let u = 0; u < this.units.length; u++) {
        if (this.units[u] === tex) { gl.activeTexture(GLE.TEXTURE0 + u); gl.bindTexture(GLE.TEXTURE_2D, null); unbound.push(u); }
      }
    }
    if (unbound.length) gl.activeTexture(GLE.TEXTURE0 + this.activeUnit);
    fn();
    if (unbound.length) {
      for (const u of unbound) { gl.activeTexture(GLE.TEXTURE0 + u); gl.bindTexture(GLE.TEXTURE_2D, this.obj(this.units[u])); }
      gl.activeTexture(GLE.TEXTURE0 + this.activeUnit);
    }
  }

  noteAttachment(target, attachment, tex) {
    const fbo = target === GLE.READ_FRAMEBUFFER ? this.readFbo : this.drawFbo;
    if (!fbo) return;
    let m = this.attach.get(fbo);
    if (!m) { m = new Map(); this.attach.set(fbo, m); }
    if (tex) m.set(attachment, tex); else m.delete(attachment);
  }

  gen(a, I, make) {
    const n = I[a];
    for (let k = 0; k < n; k++) this.put(I[a + 1 + k], make());
  }

  del(a, I, kill) {
    const n = I[a];
    for (let k = 0; k < n; k++) {
      const name = I[a + 1 + k] >>> 0;
      const o = this.objs.get(name);
      if (o) { kill(o, name); this.objs.delete(name); }
    }
  }

  pixelStore(pname, v) {
    if (pname === GLE.UNPACK_ROW_LENGTH) this.unpack.rowLength = v;
    else if (pname === GLE.UNPACK_SKIP_ROWS) this.unpack.skipRows = v;
    else if (pname === GLE.UNPACK_SKIP_PIXELS) this.unpack.skipPixels = v;
    else if (pname === GLE.PACK_ALIGNMENT) this.packAlignment = v;
    this.gl.pixelStorei(pname, v);
  }

  glString(name) {
    const gl = this.gl;
    switch (name) {
      case 0x1F00: return 'WebGL';
      case 0x1F01: return String(gl.getParameter(0x1F01) || 'WebGL2');
      case 0x1F02: return 'OpenGL ES 3.0 (' + String(gl.getParameter(0x1F02) || 'WebGL 2.0') + ')';
      case 0x8B8C: return 'OpenGL ES GLSL ES 3.00';
      case 0x1F03: return (gl.getSupportedExtensions() || []).map((e) => 'GL_' + e).join(' ');
      default: this.pendingError = GLE.INVALID_ENUM; return '';
    }
  }

  getIntegerv(pname, ptr) {
    const dv = new DataView(this.mem());
    let v = this.gl.getParameter(pname);
    if (v === null || v === undefined) { dv.setInt32(ptr, 0, true); return; }
    if (typeof v === 'boolean') v = v ? 1 : 0;
    if (typeof v === 'number') { dv.setInt32(ptr, v | 0, true); return; }
    if (ArrayBuffer.isView(v) || Array.isArray(v)) {
      for (let k = 0; k < v.length; k++) dv.setInt32(ptr + k * 4, Number(v[k]) | 0, true);
      return;
    }
    dv.setInt32(ptr, this.names.get(v) || 0, true);
  }

  readPixels(x, y, w, h, format, type, ptr) {
    const swap = format === GLE.BGRA;
    const fmt = swap ? GLE.RGBA : format;
    if (type === GLE.UNSIGNED_BYTE) {
      const bpp = fmt === GLE.RGBA ? 4 : fmt === GLE.RED ? 1 : 4;
      const align = this.packAlignment || 4;
      const stride = Math.ceil((w * bpp) / align) * align;
      const total = h > 0 ? stride * (h - 1) + w * bpp : 0;
      const dst = this.u8(ptr, total);
      this.gl.readPixels(x, y, w, h, fmt, type, dst);
      if (swap) {
        for (let row = 0; row < h; row++) {
          for (let p = row * stride, e = p + w * 4; p < e; p += 4) { const t = dst[p]; dst[p] = dst[p + 2]; dst[p + 2] = t; }
        }
      }
      return;
    }
    this.gl.readPixels(x, y, w, h, fmt, type, this.typedView(type, ptr));
  }

  shaderSource(shader, count, strs, lens) {
    const s = this.obj(shader);
    if (!s) return;
    const dv = new DataView(this.mem());
    let src = '';
    for (let k = 0; k < count; k++) {
      const p = dv.getUint32(strs + k * 4, true);
      const len = lens ? dv.getInt32(lens + k * 4, true) : -1;
      src += len < 0 ? this.cstr(p) : this.decoder.decode(this.u8(p, len).slice());
    }
    this.gl.shaderSource(s, src);
  }

  getObjectiv(isShader, name, pname, ptr) {
    const gl = this.gl;
    const o = this.obj(name);
    const dv = new DataView(this.mem());
    if (!o) { this.pendingError = 0x0501; return; }
    let v;
    if (pname === GLE.INFO_LOG_LENGTH) {
      const log = isShader ? gl.getShaderInfoLog(o) : gl.getProgramInfoLog(o);
      v = log ? this.encoder.encode(log).length + 1 : 0;
    } else {
      v = isShader ? gl.getShaderParameter(o, pname) : gl.getProgramParameter(o, pname);
    }
    dv.setInt32(ptr, typeof v === 'boolean' ? (v ? 1 : 0) : (Number(v) | 0), true);
  }

  infoLog(isShader, name, maxLen, lenPtr, buf) {
    const o = this.obj(name);
    const log = o ? ((isShader ? this.gl.getShaderInfoLog(o) : this.gl.getProgramInfoLog(o)) || '') : '';
    const n = this.writeStr(buf, maxLen, log);
    if (lenPtr) new DataView(this.mem()).setInt32(lenPtr, n, true);
  }

  uniformLocation(program, namePtr) {
    const p = this.obj(program);
    if (!p) return -1;
    const name = this.cstr(namePtr);
    const key = program + '/' + name;
    const hit = this.locCache.get(key);
    if (hit !== undefined) return hit;
    const loc = this.gl.getUniformLocation(p, name);
    let id = -1;
    if (loc) { id = this.locs.length; this.locs.push(loc); }
    this.locCache.set(key, id);
    return id;
  }

  bufferUpload(op, a, I, payload) {
    const gl = this.gl;
    const target = I[a];
    const size = I[a + 2];
    const inline = I[a + 4] === 0;
    let data = null;
    if (inline) data = new Uint8Array(payload.buffer, payload.byteOffset + (a + 5) * 4, size);
    else if (I[a + 5]) { data = this.u8(I[a + 5] >>> 0, size); this.stats.syncs++; }
    if (op === GL_OP.BUFFER_DATA) {
      if (data) gl.bufferData(target, data, I[a + 3]); else gl.bufferData(target, size, I[a + 3]);
    } else if (data) {
      gl.bufferSubData(target, I[a + 1], data);
    }
  }

  texParameter(target, pname, param) {
    if (pname === GLE.SWIZZLE_R) {
      const tex = this.units[this.activeUnit];
      if (tex) { if (param === GLE.BLUE) this.swizzled.add(tex); else this.swizzled.delete(tex); }
      return;
    }
    if (pname === GLE.SWIZZLE_G || pname === GLE.SWIZZLE_B || pname === GLE.SWIZZLE_A) return;
    if (pname === GLE.MAX_ANISOTROPY) {
      if (this.aniso) this.gl.texParameterf(target, pname, param); else this.pendingError = GLE.INVALID_ENUM;
      return;
    }
    this.gl.texParameteri(target, pname, param);
  }

  sizedTexture(internal, format, type) {
    if (internal === GLE.BGRA) return GLE.RGBA8;
    if (internal === GLE.RED && type === GLE.UNSIGNED_BYTE) return GLE.R8;
    if (internal === GLE.DEPTH_COMPONENT) {
      return type === GLE.FLOAT ? GLE.DEPTH_COMPONENT32F : type === GLE.UNSIGNED_SHORT ? GLE.DEPTH_COMPONENT16 : GLE.DEPTH_COMPONENT24;
    }
    if (internal === GLE.DEPTH_STENCIL) return GLE.DEPTH24_STENCIL8;
    return internal;
  }

  sizedRenderbuffer(fmt) {
    if (fmt === GLE.DEPTH_COMPONENT) return GLE.DEPTH_COMPONENT24;
    if (fmt === GLE.DEPTH_STENCIL) return GLE.DEPTH24_STENCIL8;
    if (fmt === GLE.RGBA || fmt === GLE.BGRA) return GLE.RGBA8;
    return fmt;
  }

  // Tight RGBA copy of a w×h upload with R and B swapped (honours the unpack row length / skips).
  swappedRgba(ptr, w, h) {
    const src = new Uint8Array(this.mem());
    const rowLen = this.unpack.rowLength > 0 ? this.unpack.rowLength : w;
    const base = ptr + (this.unpack.skipRows * rowLen + this.unpack.skipPixels) * 4;
    const out = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) {
      let s = base + y * rowLen * 4;
      let d = y * w * 4;
      for (let x = 0; x < w; x++, s += 4, d += 4) {
        out[d] = src[s + 2]; out[d + 1] = src[s + 1]; out[d + 2] = src[s]; out[d + 3] = src[s + 3];
      }
    }
    return out;
  }

  texUpload(sub, a, I) {
    const gl = this.gl;
    const target = I[a];
    const level = I[a + 1];
    let format = I[a + 6];
    const type = I[a + 7];
    const ptr = I[a + 8] >>> 0;
    const tex = target === GLE.TEXTURE_2D ? this.units[this.activeUnit] : 0;
    let swap = false;
    if (type === GLE.UNSIGNED_BYTE) {
      const bgra = format === GLE.BGRA;
      swap = bgra !== (tex !== 0 && this.swizzled.has(tex) && (format === GLE.RGBA || bgra));
      if (bgra) format = GLE.RGBA;
    }
    if (ptr) this.stats.syncs++;
    if (sub) {
      const [x, y, w, h] = [I[a + 2], I[a + 3], I[a + 4], I[a + 5]];
      if (swap) {
        const data = this.swappedRgba(ptr, w, h);
        this.withTightUnpack(() => gl.texSubImage2D(target, level, x, y, w, h, format, type, data));
      } else {
        gl.texSubImage2D(target, level, x, y, w, h, format, type, this.typedView(type, ptr));
      }
      return;
    }
    const internal = this.sizedTexture(I[a + 2], format, type);
    const [w, h] = [I[a + 3], I[a + 4]];
    if (!ptr) { gl.texImage2D(target, level, internal, w, h, 0, format, type, null); return; }
    if (swap) {
      const data = this.swappedRgba(ptr, w, h);
      this.withTightUnpack(() => gl.texImage2D(target, level, internal, w, h, 0, format, type, data));
    } else {
      gl.texImage2D(target, level, internal, w, h, 0, format, type, this.typedView(type, ptr));
    }
  }

  withTightUnpack(fn) {
    const gl = this.gl;
    const u = this.unpack;
    const dirty = u.rowLength || u.skipRows || u.skipPixels;
    if (dirty) { gl.pixelStorei(GLE.UNPACK_ROW_LENGTH, 0); gl.pixelStorei(GLE.UNPACK_SKIP_ROWS, 0); gl.pixelStorei(GLE.UNPACK_SKIP_PIXELS, 0); }
    fn();
    if (dirty) { gl.pixelStorei(GLE.UNPACK_ROW_LENGTH, u.rowLength); gl.pixelStorei(GLE.UNPACK_SKIP_ROWS, u.skipRows); gl.pixelStorei(GLE.UNPACK_SKIP_PIXELS, u.skipPixels); }
  }

  present(w, h) {
    if (this.gl.isContextLost && this.gl.isContextLost()) return;
    const bitmap = this.canvas.transferToImageBitmap();
    this.stats.presents++;
    const stats = Object.assign({}, this.stats);
    const transfer = typeof ImageBitmap !== 'undefined' && bitmap instanceof ImageBitmap ? [bitmap] : [];
    this.rt.post({ t: 'present_bitmap', width: w, height: h, bitmap, stats }, transfer);
  }
}
// ==== end zan-webgl ==========================================================================

// ---- bootstrap: browser Worker or Node worker_thread ----

async function bootstrap() {
  let post;
  let onStart;
  const startPromise = new Promise((resolve) => { onStart = resolve; });
  if (typeof self !== 'undefined' && typeof self.postMessage === 'function' && typeof window === 'undefined') {
    post = (msg, transfer) => self.postMessage(msg, transfer || []);
    self.onmessage = (ev) => { if (ev.data && ev.data.t === 'start') onStart(ev.data); };
  } else if (typeof process !== 'undefined' && process.versions && process.versions.node) {
    const wt = await import('node:worker_threads');
    if (wt.isMainThread || !wt.parentPort) return;
    post = (msg, transfer) => wt.parentPort.postMessage(msg, transfer || []);
    wt.parentPort.on('message', (msg) => { if (msg && msg.t === 'start') onStart(msg); });
  } else {
    return;
  }
  const start = await startPromise;
  // ---- font preload (Zan side: Gui.Engine.Font.SystemFontCatalog scans /fonts) ----
  // start.fonts: font URLs fetched before _start and mounted as /fonts/<file name>. A file
  // named ui.* becomes the primary UI font; every font in /fonts also joins the per-codepoint
  // fallback chain (CJK / emoji / symbols), loaded lazily on the first missing glyph.
  const files = Object.assign({}, start.files || {});
  for (const url of start.fonts || []) {
    try {
      const res = await fetch(url);
      if (res.ok) files['/fonts/' + String(url).split('?')[0].split('/').pop()] = new Uint8Array(await res.arrayBuffer());
      else post({ t: 'stderr', text: 'font preload failed: ' + url + ' (' + res.status + ')\n' });
    } catch (err) { post({ t: 'stderr', text: 'font preload failed: ' + url + '\n' }); }
  }
  // ---- end font preload ----
  const runtime = new ZanGuiWorkerRuntime({ post, args: start.args, env: start.env, files, ring: start.ring, seed: start.seed,
    webgl: start.webgl, webglCanvas: globalThis.zanWebGlCanvasFactory || null });
  try {
    const module = start.module instanceof WebAssembly.Module ? start.module : await WebAssembly.compile(start.wasm);
    await runtime.run(module);
  } catch (err) {
    post({ t: 'exit', code: -1, error: String(err && err.stack || err) });
  }
}

bootstrap();
