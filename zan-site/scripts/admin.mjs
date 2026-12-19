import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { desk } from './reviews.mjs';
import { courseEditor } from './courses.mjs';
import { localConsole } from './local-console.mjs';

export function startAdmin(inbox,dir) {
  const reviews=desk(inbox,dir);
  const courses=courseEditor(dir);
  return localConsole({
    '/':'index.html','/desk.js':'desk.js','/courses':'courses.html','/courses.js':'courses.js',
    '/api.js':'api.js','/desk.css':'desk.css'
  },{
    '/state':()=>reviews.state(),'/catalog':()=>courses.load()
  },{
    '/import':body=>reviews.importItem(body),
    '/decision':async body=>{await reviews.decide(body);},
    '/catalog':body=>courses.save(body)
  });
}
if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const {url}=await startAdmin(process.env.ZAN_RELEASE_INBOX);
  console.log(`Zan 包审核与课程管理 · 仅本机使用，请勿分享本次启动链接\n${url}`);
}
