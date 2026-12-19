import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { desk } from './reviews.mjs';
import { readJson } from './submissions.mjs';
import { courseEditor } from './courses.mjs';

// Separate listener. Never import this module into the public preview or Worker.
export async function startAdmin(inbox,dir) {
  const reviews=desk(inbox,dir);
  const courses=courseEditor(dir);
  const token=randomBytes(32).toString('hex');
  const files=new Map([['/',['index.html','text/html']],['/desk.js',['desk.js','text/javascript']],
    ['/courses',['courses.html','text/html']],['/courses.js',['courses.js','text/javascript']],['/api.js',['api.js','text/javascript']],
    ['/desk.css',['desk.css','text/css']]].map(([path,[file,type]])=>[path,[readFileSync(new URL('../admin/'+file,import.meta.url)),type]]));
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
      if (req.method==='GET' && req.url==='/state') return send(200,await reviews.state());
      if (req.method==='GET' && req.url==='/catalog') return send(200,await courses.load());
      if (req.method==='POST' && ['/decision','/import','/catalog'].includes(req.url)) {
        if (req.headers.origin!==`http://${host}` || req.headers['content-type']!=='application/json') return send(403,{});
        const body=await readJson({body:Readable.toWeb(req)});
        if (req.url==='/import') return send(200,await reviews.importItem(body));
        if (req.url==='/catalog') await courses.save(body);
        else await reviews.decide(body);
        return send(200,{ok:true});
      }
      send(404,{});
    } catch (error) { send(409,{error:error.message}); }
  });
  await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
  return {server,url:`http://127.0.0.1:${server.address().port}/#${token}`};
}
if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const {url}=await startAdmin(process.env.ZAN_RELEASE_INBOX);
  console.log(`Zan 包审核与课程管理 · 仅本机使用，请勿分享本次启动链接\n${url}`);
}
