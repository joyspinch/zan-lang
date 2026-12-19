import { checkUpdate, limit, verifyRelease } from '../assets/release.js';

const response = (status,body) => Response.json(body,{status,headers:{
  'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'
}});

async function readJson(request) {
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

// The inbox is private and separated from the published catalog. No client
// supplied paths, accounts, callbacks or credentials cross this boundary.
export async function submission(request, store) {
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
      id = await verifyRelease(pkg);
    } catch (err) {
      return response(err.message==='size'?413:400,{error:'invalid'});
    }
    const packages = await store.catalog();
    try { checkUpdate(pkg,packages); }
    catch (err) { return response(409,{error:err.message}); }
    const created = await store.save(`${id}.json`,JSON.stringify(pkg));
    return response(created?202:200,{id,status:'pending',duplicate:!created});
  } catch { return response(503,{error:'offline'}); }
}
