import {createHash} from 'node:crypto';
import {existsSync,lstatSync,mkdirSync,readFileSync,readdirSync,realpathSync,writeFileSync} from 'node:fs';
import {dirname,isAbsolute,join,relative,resolve,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {validateIdentity} from '../assets/release.js';

export const sdk=fileURLToPath(new URL('../../',import.meta.url));
export const targets=['win-x64','win-arm64','linux-x64','linux-arm64','macos-x64','macos-arm64'];
export const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
export const write=(path,data)=>writeFileSync(path,data,{flag:'wx',mode:0o600});
export const save=(path,data)=>write(path,JSON.stringify(data,null,2)+'\n');
export class StudioError extends Error {}
export function requireThat(ok,message) {if(!ok) throw new StudioError(message);}

// All browser operations refer to a package ID in a single, operator-chosen home.
export function directory(path,create=false) {
  if(create && !existsSync(path)) mkdirSync(path,{mode:0o700});
  const info=lstatSync(path);
  requireThat(info.isDirectory() && !info.isSymbolicLink() && !relative(path,realpathSync(path)),'请使用无链接的实际目录');
  return path;
}
export function regular(path) {
  const info=lstatSync(path);
  requireThat(info.isFile() && info.nlink===1 && !relative(path,realpathSync(path)),'不接受链接或特殊文件');
  return path;
}
export const read=path=>readFileSync(regular(path),'utf8');
export const load=path=>JSON.parse(read(path));
export function prepareHome(path) {
  requireThat(path && isAbsolute(path),'ZAN_STUDIO_HOME 必须是绝对路径');
  const root=resolve(path);
  const rel=relative(realpathSync(sdk),root);
  const scratch=rel.startsWith('_scratch'+sep);
  requireThat(scratch || isAbsolute(rel) || rel.startsWith('..'+sep),'作者目录必须放在 SDK 和站点之外');
  for(let dir=root;dir!==dirname(dir);dir=dirname(dir)) {
    if(scratch && dir===resolve(sdk)) break;
    requireThat(!existsSync(join(dir,'.git')) && !existsSync(join(dir,'zan.pkg')) && !existsSync(join(dir,'zan.proj')),
      '请使用项目和 Git 仓库外的独立私有目录');
  }
  directory(root,true);
  if(process.platform!=='win32') requireThat(!(lstatSync(root).mode&0o077),'请将作者目录权限设为 700');
  const folders=['keys','private','exports','grants','requests','work'];
  requireThat(readdirSync(root).every(name=>folders.includes(name)),'请选择空目录或已有的作者工具目录');
  for(const name of folders) directory(join(root,name),true);
  return root;
}

export function validateProject(row) {
  const {name,version,mode,author,license,description}=row;
  requireThat(['free','paid','protected'].includes(mode),'选择免费、付费源码或加密模块');
  try {
    validateIdentity({name,version,pricing:'free',purchase:'',gitCommit:'0'.repeat(40),source:'github:demo/pkg#main'});
  } catch {throw new StudioError('请填写第三方包名和三段数字版本，例如 Demo.Charts 和 1.0.0');}
  requireThat(typeof name==='string' && typeof version==='string' && name.split('.').every(x=>/^[A-Za-z_]\w*$/.test(x)),
    '包名各段须为有效命名空间');
  for(const [value,max] of [[author,96],[license,128],[description,512]]) {
    requireThat(typeof value==='string' && value.trim()===value && value.length && value.length<=max &&
      !/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(value),'请检查作者、许可协议和简介');
  }
  return {name,version,author,license,description,mode,id:`${name}@${version}`};
}

export function scaffold(root,row,publisher) {
  const {id,name,version,author,description,license,mode}=row;
  const output=join(root,'exports',id),source=join(root,'private',id);
  requireThat(!existsSync(output) && !existsSync(source),'此版本已存在，请选择已有版本或递增版本号');
  const fields={name,version,author,description,license,pricing:mode==='free'?'free':'paid'};
  if(mode!=='free') fields.license_key=publisher;
  const manifest=Object.entries(fields).map(([key,value])=>`${key} = ${JSON.stringify(value)}\n`).join('');
  const symbol='zan_export_'+digest(name).slice(0,16);
  mkdirSync(source,{mode:0o700});
  mkdirSync(output,{mode:0o700});
  mkdirSync(join(output,'src'));
  write(join(output,'zan.pkg'),manifest);
  write(join(output,'README.md'),`# ${name}\n\n${description}\n\n${license}\n`);
  if(mode==='free') write(join(output,'publisher.pub'),publisher+'\n');
  if(mode==='protected') write(join(source,'Core.zan'),`namespace PrivateImplementation;
public class Core {
    [UnmanagedCallersOnly(EntryPoint = "${symbol}")]
    public static int Add(int a, int b) { return a + b; }
}
`);
  const method=mode==='protected'?`[DllImport("c", EntryPoint = "${symbol}")]
    public static extern int Add(int a, int b);`:'public static int Add(int a, int b) { return a + b; }';
  write(join(output,'src','Api.zan'),`namespace ${name};\npublic class Api {\n    ${method}\n}\n`);
  save(join(source,'project.json'),{...row,publisher});
}

// Compare the author's preview to the separately installed commit, including
// public interfaces and documentation. Git may change text line endings.
export function inventory(folder,row,installed=false) {
  const files=[];
  function walk(dir,prefix='') {
    for(const item of readdirSync(directory(dir),{withFileTypes:true})) {
      const path=join(dir,item.name),file=prefix+item.name;
      if(file==='.git' && item.isDirectory() && !installed) continue;
      if(item.isDirectory()) {
        requireThat(/^(?:src|docs|examples)(?:\/[\w-]+)*$|^protected-zmod$/.test(file),'不允许的发行目录 '+file);
        walk(path,file+'/');
        continue;
      }
      regular(path);
      if(installed && file==='.zan-integrity') continue;
      const module=row.mode==='protected' && targets.some(target=>file===`protected-zmod/${target}.zmod`);
      const text=/^(?:zan\.pkg|README\.md|LICENSE(?:\.md|\.txt)?|(?:src|examples)\/(?:[\w-]+\/)*[\w.-]+\.zan|docs\/(?:[\w-]+\/)*[\w.-]+\.md)$/.test(file);
      requireThat(module || text || (file==='publisher.pub' && row.mode==='free'),'请移出未获准的发行文件 '+file);
      requireThat(lstatSync(path).size<=(module?128:4)*1024*1024,'发行文件过大 '+file);
      const bytes=readFileSync(path);
      let content=bytes;
      if(!module) {
        content=new TextDecoder('utf8',{fatal:true}).decode(bytes).replaceAll('\r\n','\n');
        requireThat(!/-----BEGIN [^-]*PRIVATE KEY-----|\x00|(?:^|\n)(?:paid|trial)\n[^\n]+\n\d+\n|(?:^|\n)[0-9a-f]{64}(?:\n|$)/i.test(content),
          '疑似密钥、凭证或二进制内容，请检查 '+file);
        if(row.mode==='protected') requireThat(!/UnmanagedCallersOnly|namespace\s+PrivateImplementation\b/.test(content),
          '发现私有实现或导出入口，请检查 '+file);
      }
      files.push({file,size:bytes.length,hash:digest(content)});
    }
  }
  walk(folder);
  files.sort((a,b)=>a.file.localeCompare(b.file,'en'));
  requireThat(files.some(item=>item.file.startsWith('src/')) && files.some(item=>item.file==='zan.pkg'),'缺少公开接口或 zan.pkg');
  const modules=files.filter(item=>item.file.endsWith('.zmod'));
  requireThat(row.mode!=='protected' || modules.length,'请先构建一个目标平台的加密模块');
  const revision=digest(JSON.stringify(files.map(({file,hash})=>[file,hash])));
  return {files,modules,revision};
}
