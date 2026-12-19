import { checkUpdate, limit, verifyRelease } from '../assets/release.js';

const response = (status,body) => Response.json(body,{status,headers:{
  'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'
}});

export async function readJson(request) {
  const reader = request.body?.getReader();
  if (!reader) throw Error('format');
  const bytes = new Uint8Array(limit);
  let length = 0;
  while (true) {
    const {done,value} = await reader.read();
    if (done) break;
    if (value.length>limit-length) {
      await reader.cancel();
      throw Error('size');
    }
    bytes.set(value,length);
    length+=value.length;
  }
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(0,length)));
}

export async function reportId(report) {
  const {name,version,reason,detail} = report;
  if (Object.keys(report).length!==4 || ![name,version,reason,detail].every(v=>typeof v==='string') ||
      !/^[A-Za-z]\w*(?:\.\w+)*$/.test(name) || name.length>127 || !/^\d+\.\d+\.\d+$/.test(version) ||
      !['safety','rights','misleading','other'].includes(reason) ||
      detail.trim()!==detail || !detail || detail.length>800 || /[\x00-\x08\x0b-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(detail)) {
    throw Error('invalid');
  }
  const data = new TextEncoder().encode(JSON.stringify([name,version,reason,detail]));
  const digest = await crypto.subtle.digest('SHA-256',data);
  return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
}

// The inbox is private and separated from the published catalog. No client
// supplied paths, accounts, callbacks or credentials cross this boundary.
export async function submission(request, store) {
  const report = new URL(request.url).pathname==='/api/v1/reports';
  if (request.method==='GET') return response(200,{enabled:!!store});
  if (request.method!=='POST') return response(405,{error:'method'});
  if (!store) return response(503,{error:'offline'});
  if (request.headers.get('content-type')?.split(';')[0].trim()!=='application/json') return response(415,{error:'format'});
  const origin = request.headers.get('origin');
  if (origin && origin!==new URL(request.url).origin) return response(403,{error:'origin'});
  if (Number(request.headers.get('content-length'))>limit) return response(413,{error:'size'});
  let pkg, id;
  try {
    if (!await store.allow()) return response(429,{error:'rate'});
    try {
      pkg = await readJson(request);
      id = report ? await reportId(pkg) : await verifyRelease(pkg);
    } catch (err) {
      return response(err.message==='size'?413:400,{error:'invalid'});
    }
    const packages = await store.catalog();
    try {
      if (report) {
        if (!packages.some(row=>row.name===pkg.name && row.version===pkg.version)) return response(409,{error:'version'});
      } else checkUpdate(pkg,packages);
    }
    catch (err) { return response(409,{error:err.message}); }
    const created = await store.save(`${report?'report-':''}${id}.json`,JSON.stringify(pkg));
    return response(created?202:200,{id,status:'pending',duplicate:!created});
  } catch { return response(503,{error:'offline'}); }
}
