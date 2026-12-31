// zan-platform-bridge.js — Unified multi-platform runtime bridge for Zan wasm32 apps.
// Supports: web, wx-minigame, wx-miniprogram, tt-minigame, tt-miniprogram.
// Handles remote asset loading + versioned local cache, platform auth -> WASI env,
// save persistence, and platform hooks (share / pay / rewarded ad).

export function detectPlatform(hint) {
  if (hint && typeof hint === 'string') return hint;
  if (typeof wx !== 'undefined' && wx) {
    return typeof wx.createCanvas === 'function' ? 'wx-minigame' : 'wx-miniprogram';
  }
  if (typeof tt !== 'undefined' && tt) {
    return typeof tt.createCanvas === 'function' ? 'tt-minigame' : 'tt-miniprogram';
  }
  return 'web';
}

export function getHostApi(platform) {
  if (platform.startsWith('wx-') && typeof wx !== 'undefined') return wx;
  if (platform.startsWith('tt-') && typeof tt !== 'undefined') return tt;
  return null;
}

function joinUrl(base, rel) {
  if (!base) return rel;
  const b = base.endsWith('/') ? base.slice(0, -1) : base;
  const r = rel.startsWith('/') ? rel.slice(1) : rel;
  return `${b}/${r}`;
}

function miniRequestJson(api, url) {
  return new Promise((resolve, reject) => {
    api.request({
      url,
      method: 'GET',
      dataType: 'json',
      success: (res) => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          const data = typeof res.data === 'string' ? JSON.parse(res.data) : res.data;
          resolve(data);
        } else {
          reject(new Error(`HTTP ${res.statusCode} fetching ${url}`));
        }
      },
      fail: (err) => reject(new Error((err && err.errMsg) || `request failed: ${url}`)),
    });
  });
}

function miniDownloadBytes(api, url, cachePath, onProgress) {
  return new Promise((resolve, reject) => {
    const fs = api.getFileSystemManager();
    if (cachePath) {
      try {
        fs.accessSync(cachePath);
        const buf = fs.readFileSync(cachePath);
        if (buf && buf.byteLength > 0) {
          resolve(new Uint8Array(buf));
          return;
        }
      } catch (_miss) {
        // Cache miss; fall through to download.
      }
    }
    const task = api.downloadFile({
      url,
      filePath: cachePath || undefined,
      success: (res) => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          const filePath = cachePath || res.tempFilePath;
          try {
            const buf = fs.readFileSync(filePath);
            resolve(new Uint8Array(buf));
          } catch (readErr) {
            reject(readErr);
          }
        } else {
          reject(new Error(`HTTP ${res.statusCode} downloading ${url}`));
        }
      },
      fail: (err) => reject(new Error((err && err.errMsg) || `download failed: ${url}`)),
    });
    if (task && typeof task.onProgressUpdate === 'function' && onProgress) {
      task.onProgressUpdate((p) => onProgress(p.progress / 100));
    }
  });
}

function ensureMiniDir(api, dirPath) {
  const fs = api.getFileSystemManager();
  try {
    fs.accessSync(dirPath);
  } catch (_missing) {
    try {
      fs.mkdirSync(dirPath, true);
    } catch (_ignore) {
      // Ignore concurrent creation.
    }
  }
}

export class ZanPlatformBridge {
  constructor(config = {}) {
    this.platform = detectPlatform(config.platform);
    this.api = getHostApi(this.platform);
    this.appId = config.appId || '';
    this.cdnBase = config.cdnBase || '';
    this.authUrl = config.authUrl || '';
    this.version = config.version || '1.0.0';
    this.title = config.title || 'Zan App';
    this.remoteAssets = Array.isArray(config.remoteAssets) ? config.remoteAssets : [];
    this.authState = { code: '', token: '', openId: '' };
  }

  async login() {
    if (!this.api || typeof this.api.login !== 'function') {
      return this.authState;
    }
    const loginRes = await new Promise((resolve, reject) => {
      this.api.login({
        success: (res) => resolve(res || {}),
        fail: (err) => reject(new Error((err && err.errMsg) || 'platform login failed')),
      });
    });
    this.authState.code = loginRes.code || '';
    if (this.authUrl && this.authState.code) {
      const exchanged = await new Promise((resolve, reject) => {
        this.api.request({
          url: this.authUrl,
          method: 'POST',
          header: { 'content-type': 'application/json' },
          data: {
            platform: this.platform,
            appId: this.appId,
            code: this.authState.code,
          },
          success: (res) => {
            if (res.statusCode >= 200 && res.statusCode < 300) {
              const body = typeof res.data === 'string' ? JSON.parse(res.data) : (res.data || {});
              resolve(body);
            } else {
              reject(new Error(`auth exchange HTTP ${res.statusCode}`));
            }
          },
          fail: (err) => reject(new Error((err && err.errMsg) || 'auth exchange failed')),
        });
      });
      this.authState.token = exchanged.token || '';
      this.authState.openId = exchanged.openId || exchanged.openid || '';
    }
    return this.authState;
  }

  buildEnv(extra = {}) {
    return Object.assign({
      ZAN_PLATFORM: this.platform,
      ZAN_APPID: this.appId,
      ZAN_VERSION: this.version,
      ZAN_CDN_BASE: this.cdnBase,
      ZAN_AUTH_CODE: this.authState.code,
      ZAN_AUTH_TOKEN: this.authState.token,
      ZAN_OPENID: this.authState.openId,
    }, extra);
  }

  async loadRemoteAssets(onProgress) {
    const files = {};
    if (!this.cdnBase && this.remoteAssets.length === 0) {
      return files;
    }
    let manifestAssets = this.remoteAssets;
    if (this.cdnBase) {
      const manifestUrl = joinUrl(this.cdnBase, 'manifest.json');
      try {
        const manifest = this.api
          ? await miniRequestJson(this.api, manifestUrl)
          : await fetch(manifestUrl).then((r) => {
              if (!r.ok) throw new Error(`HTTP ${r.status}`);
              return r.json();
            });
        if (manifest && Array.isArray(manifest.assets)) {
          manifestAssets = manifest.assets;
        }
      } catch (err) {
        if (manifestAssets.length === 0) throw err;
      }
    }
    if (manifestAssets.length === 0) return files;

    const total = manifestAssets.length;
    const cacheRoot = this.api && this.api.env && this.api.env.USER_DATA_PATH
      ? `${this.api.env.USER_DATA_PATH}/zan_cache`
      : '';
    if (this.api && cacheRoot) {
      ensureMiniDir(this.api, cacheRoot);
    }

    for (let i = 0; i < total; i += 1) {
      const item = manifestAssets[i];
      const name = typeof item === 'string' ? item : item.name;
      const mount = (typeof item === 'object' && item.mount) ? item.mount : `/${name}`;
      const tag = (typeof item === 'object' && item.sha256) ? item.sha256.slice(0, 12) : this.version;
      const url = joinUrl(this.cdnBase || '.', name);
      let bytes = null;
      if (this.api) {
        const safeName = `${tag}_${name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
        const cachePath = cacheRoot ? `${cacheRoot}/${safeName}` : '';
        bytes = await miniDownloadBytes(this.api, url, cachePath, (p) => {
          if (onProgress) onProgress((i + p) / total, name);
        });
      } else {
        const resp = await fetch(url);
        if (!resp.ok) throw new Error(`Failed to fetch remote asset ${url}: HTTP ${resp.status}`);
        bytes = new Uint8Array(await resp.arrayBuffer());
        if (onProgress) onProgress((i + 1) / total, name);
      }
      files[mount] = bytes;
    }
    return files;
  }

  loadSavedFiles(paths = []) {
    const out = {};
    if (!Array.isArray(paths) || paths.length === 0) return out;
    if (this.api && this.api.env && this.api.env.USER_DATA_PATH) {
      const fs = this.api.getFileSystemManager();
      const base = `${this.api.env.USER_DATA_PATH}/zan_saves`;
      for (const p of paths) {
        const key = p.replace(/^\/+/, '').replace(/[^a-zA-Z0-9._-]/g, '_');
        try {
          const buf = fs.readFileSync(`${base}/${key}`);
          if (buf && buf.byteLength > 0) out[p] = new Uint8Array(buf);
        } catch (_miss) {
          // No saved file yet.
        }
      }
    } else if (typeof localStorage !== 'undefined') {
      for (const p of paths) {
        const b64 = localStorage.getItem(`zan_save:${this.appId || this.title}:${p}`);
        if (b64) {
          const bin = atob(b64);
          const arr = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i += 1) arr[i] = bin.charCodeAt(i);
          out[p] = arr;
        }
      }
    }
    return out;
  }

  flushSavedFiles(app, paths = []) {
    if (!app || typeof app.readFile !== 'function' || !Array.isArray(paths)) return;
    if (this.api && this.api.env && this.api.env.USER_DATA_PATH) {
      const fs = this.api.getFileSystemManager();
      const base = `${this.api.env.USER_DATA_PATH}/zan_saves`;
      ensureMiniDir(this.api, base);
      for (const p of paths) {
        const data = app.readFile(p);
        if (!data) continue;
        const key = p.replace(/^\/+/, '').replace(/[^a-zA-Z0-9._-]/g, '_');
        try {
          fs.writeFileSync(`${base}/${key}`, data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
        } catch (_err) {
          // Ignore transient storage write errors.
        }
      }
    } else if (typeof localStorage !== 'undefined') {
      for (const p of paths) {
        const data = app.readFile(p);
        if (!data) continue;
        let bin = '';
        for (let i = 0; i < data.length; i += 1) bin += String.fromCharCode(data[i]);
        try {
          localStorage.setItem(`zan_save:${this.appId || this.title}:${p}`, btoa(bin));
        } catch (_err) {
          // Ignore quota errors.
        }
      }
    }
  }

  share(opts = {}) {
    if (this.api && typeof this.api.shareAppMessage === 'function') {
      this.api.shareAppMessage({
        title: opts.title || this.title,
        imageUrl: opts.imageUrl || '',
        query: opts.query || '',
      });
    }
  }
}
