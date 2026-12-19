import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { Readable } from 'node:stream';
import { readJson } from './submissions.mjs';

// Separate listeners, tokens and route tables for publishers and site operators.
export async function localConsole(assets,get,post) {
  const token=randomBytes(32).toString('hex');
  const files=new Map();
  for(const [path,file] of Object.entries(assets)) {
    const type=file.endsWith('.html')?'text/html':file.endsWith('.css')?'text/css':'text/javascript';
    files.set(path,[readFileSync(new URL('../admin/'+file,import.meta.url)),type]);
  }
  const server=createServer(async(req,res)=>{
    const send=(status,data,type='application/json')=>{
      res.writeHead(status,{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store',
        'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY',
        'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"});
      res.end(type==='application/json'?JSON.stringify(data):data);
    };
    const host=`127.0.0.1:${server.address().port}`;
    if (req.headers.host!==host || (req.headers.origin && req.headers.origin!==`http://${host}`)) return send(403,{});
    const asset=req.url.split('?')[0];
    if (req.method==='GET' && files.has(asset)) return send(200,...files.get(asset));
    if (req.headers.authorization!==`Bearer ${token}`) return send(403,{});
    try {
      if (req.method==='GET' && Object.hasOwn(get,req.url)) return send(200,await get[req.url]());
      if (req.method==='POST' && Object.hasOwn(post,req.url)) {
        if (req.headers.origin!==`http://${host}` || req.headers['content-type']!=='application/json') return send(403,{});
        const body=await readJson({body:Readable.toWeb(req)});
        return send(200,(await post[req.url](body))??{ok:true});
      }
      send(404,{});
    } catch (error) { send(409,{error:error.message}); }
  });
  await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
  return {server,url:`http://127.0.0.1:${server.address().port}/#${token}`};
}
