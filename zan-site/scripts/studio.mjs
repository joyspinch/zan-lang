import {execFile} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,realpathSync,rmSync} from 'node:fs';
import {homedir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {manifest} from '../../scripts/package-release.mjs';
import {validateIdentity,verifyRelease} from '../assets/release.js';
import {localConsole} from './local-console.mjs';
import {digest,directory,inventory,load,prepareHome,read,regular,requireThat,save,scaffold,sdk,StudioError,targets,validateProject,write} from './studio-files.mjs';

const exec=promisify(execFile);
const tool=name=>join(sdk,'build',name+(process.platform==='win32'?'.exe':''));
const release=join(sdk,'scripts/package-release.mjs'),license=join(sdk,'scripts/package-license.mjs');
const safeId=/^[a-zA-Z]\w*(?:\.\w+)+@\d+\.\d+\.\d+$/;
const publicKey=/^04[a-f0-9]{128}$/;
const customer=/^[a-zA-Z0-9_+-][a-zA-Z0-9._+-]{0,63}$/;

export function studio(path,env=process.env) {
  const root=prepareHome(path);
  const keys=join(root,'keys'),pem=join(keys,'author.pem'),pub=join(keys,'publisher.pub');
  const pm=resolve(env.ZAN_PM_PATH||tool('zan-pm')),zanc=resolve(env.ZANC_PATH||tool('zanc'));
  const work=join(root,'work');
  let busy=false;
  async function run(bin,args,message,cwd=root) {
    try {
      const result=await exec(bin,args,{cwd,windowsHide:true,timeout:180000,maxBuffer:2**20,
        env:{...env,GIT_TERMINAL_PROMPT:'0',ZAN_PM_PATH:pm,ZAN_DUMP_OPT_IR:''}});
      return result.stdout.trim();
    } catch {throw new StudioError(message);}
  }
  const vendor=(args,msg)=>run(process.execPath,[license,regular(pem),...args],msg);
  const publish=(args,msg)=>run(process.execPath,[release,...args],msg);
  async function temporary(action) {
    const dir=mkdtempSync(join(directory(work),'task-'));
    try {return await action(dir);}
    finally {
      requireThat(dirname(realpathSync(dir))===realpathSync(work),'请检查临时目录');
      rmSync(dir,{recursive:true,force:true});
    }
  }
  async function author() {
    requireThat(existsSync(pem),'请先生成或恢复作者密钥');
    const key=await vendor([],'无法读取作者密钥，请恢复正确的 P-256 PEM 文件');
    requireThat(publicKey.test(key),'作者公钥无效');
    if(existsSync(pub)) requireThat(read(pub).trim()===key,'作者密钥与备份公钥不一致，请恢复原密钥');
    else write(pub,key+'\n');
    return key;
  }
  function project(id) {
    requireThat(typeof id==='string' && safeId.test(id),'请先选择项目');
    const source=directory(join(root,'private',id)),output=directory(join(root,'exports',id));
    const stored=load(join(source,'project.json')),row=validateProject(stored);
    requireThat(row.id===id,'项目配置与目录不一致');
    return {...row,source,output,publisher:stored.publisher};
  }
  function state() {
    const publisher=existsSync(pub)?read(pub).trim():'';
    requireThat(!existsSync(pub) || publicKey.test(publisher),'作者公钥文件异常，请核对 keys/publisher.pub');
    const projects=readdirSync(join(root,'private')).filter(id=>safeId.test(id) && existsSync(join(root,'private',id,'project.json')))
      .map(id=>{
        const {name,version,mode,output,source}=project(id);
        return {id,name,version,mode,output,source};
      });
    const grants=[];
    for(const id of readdirSync(join(root,'grants'))) {
      if(!/^[a-f0-9-]{36}$/.test(id)) continue;
      const path=join(directory(join(root,'grants',id)),'record.json');
      if(existsSync(path)) {
        const {project,kind,subject,expires,issued}=load(path);
        requireThat(typeof project==='string' && safeId.test(project) && ['trial','paid'].includes(kind) &&
          typeof subject==='string' && customer.test(subject) && Number.isSafeInteger(expires) && Number.isSafeInteger(issued),
          '签发记录格式异常，请核对 grants 下的 record.json');
        grants.push({project,kind,subject,expires,issued,file:join(dirname(path),project+'.license')});
      }
    }
    return {root,targets,projects,grants:grants.sort((a,b)=>b.issued-a.issued),
      publisher,hasKey:existsSync(pem)};
  }
  function checkKey(row,creating=false) {
    if(row.mode!=='protected') return;
    const key=join(keys,row.id+'.key'),record=join(row.source,'module.sha256');
    if(creating && !existsSync(record) && !existsSync(key)) {
      requireThat(!existsSync(join(row.output,'protected-zmod')),'请先恢复此版本内容密钥及校验记录');
      return;
    }
    requireThat(existsSync(key) && existsSync(record) && digest(readFileSync(regular(key)))===read(record).trim(),
      '内容密钥缺失或已变更，请恢复此版本的密钥和校验记录');
  }
  async function inspect(row) {
    const result=inventory(row.output,row);
    const pkg=manifest(row.output);
    requireThat(['name','version','author','description','license'].every(field=>pkg[field]===row[field]) &&
      (row.mode==='free'?pkg.pricing==='free' && read(join(row.output,'publisher.pub')).trim()===row.publisher:
        pkg.pricing==='paid' && pkg.license_key===row.publisher),'公开清单或公钥与项目不一致');
    checkKey(row);
    await run(pm,['publish','--project',row.output],'清单检查失败，请核对 zan.pkg 和 zan-pm');
    for(const {file} of result.modules) {
      const target=file.slice('protected-zmod/'.length,-5);
      const info=await run(pm,['verify',join(row.output,file)],'加密模块验签失败');
      requireThat(info.startsWith(`ZMOD v2 ${row.id} ${target} `) && info.endsWith(': '+row.publisher),'模块与项目或作者不匹配');
    }
    return result;
  }
  async function protect(row,target) {
    requireThat(row.mode==='protected' && targets.includes(target),'请选择加密模块及支持的平台');
    const folder=join(row.output,'protected-zmod');
    if(existsSync(folder)) directory(folder);
    requireThat(!existsSync(join(folder,target+'.zmod')),'此平台已有构建，修订请创建新版本');
    checkKey(row,true);
    const core=regular(join(row.source,'Core.zan'));
    await temporary(async dir=>{
      const raw=join(dir,'core.zmod');
      await run(zanc,[core,'--target',target,'--publish','--emit-zmod','--auto-stdlib','--no-pkg-gen','-o',raw],
        '私有实现编译失败，请用 zanc 检查 Core.zan、目标平台和工具链',dir);
      await vendor([row.name,row.version,'protect',raw,row.output],'模块封装失败，请核对工具链和目标文件');
    });
    const stamp=join(row.source,'module.sha256');
    if(!existsSync(stamp)) write(stamp,digest(readFileSync(regular(join(keys,row.id+'.key'))))+'\n');
    return inspect(row);
  }
  async function grant(row,body) {
    const {kind,subject,expires}=body;
    requireThat(row.mode!=='free','免费包无需授权');
    requireThat(typeof subject==='string' && customer.test(subject),'请填写不含个人信息的客户代号');
    requireThat(['paid','trial'].includes(kind) && Number.isSafeInteger(expires) &&
      ((kind==='paid' && expires===0) || (expires*1000>Date.now() && expires<=253402300799)),'请设置有效的未来到期时间');
    const scan=await inspect(row);
    requireThat(scan.revision===body.revision,'请重新检查发行文件并确认版本');
    const dir=join(root,'grants',randomUUID());
    mkdirSync(dir,{mode:0o700});
    const args=[row.name,row.version,kind,subject,String(expires),dir];
    if(row.mode==='protected') args.push('--module');
    await vendor(args,'签发失败，请核对授权类型、到期时间和密钥');
    const file=regular(join(dir,row.id+'.license'));
    save(join(dir,'record.json'),{project:row.id,kind,subject,expires,issued:Date.now()});
    return {file};
  }
  async function sign(row,body) {
    const {repository,commit,purchase}=body;
    requireThat([repository,commit,purchase].every(value=>typeof value==='string'),'请检查发行信息');
    try {
      validateIdentity({...row,source:`github:${repository}#main`,gitCommit:commit,
        pricing:row.mode==='free'?'free':'paid',purchase});
    } catch {throw new StudioError('请核对 owner/repo、完整提交号和付费包的 HTTPS 购买地址');}
    const scan=await inspect(row);
    requireThat(body.revision===scan.revision,'文件已变化，请重新核对发行清单');
    return temporary(async dir=>{
      const args=['--project',dir,'--store',join(dir,'store')];
      await run(pm,['init','Release.Check',...args],'无法初始化验证项目');
      await run(pm,['add',row.name,row.version,'--source',`github:${repository}#${commit}`,...args],'无法添加固定提交');
      await run(pm,['install','--registry','github:joyspinch',...args],'安装失败，请检查公开仓库、提交号和网络');
      const installed=join(dir,'.zan-packages',row.name);
      requireThat(inventory(installed,row,true).revision===scan.revision,'安装的提交与已预览文件不同，请重新核对');
      const file=join(dir,'release.json');
      await publish(['sign',pem,dir,row.name,file,purchase],'验证或签名失败，请核对发布信息、锁文件与作者密钥');
      const pkg=load(file),id=await verifyRelease(pkg);
      requireThat(pkg.gitCommit===commit && pkg.source===`github:${repository}#main` && pkg.publisher===row.publisher,
        '安装的仓库、提交或签名身份不符');
      const out=join(root,'requests',id);
      if(!existsSync(out)) mkdirSync(out,{mode:0o700});
      const path=join(directory(out),'release.json');
      if(existsSync(path)) requireThat(await verifyRelease(load(path))===id,'原签名文件异常');
      else write(path,JSON.stringify(pkg));
      return {file:path,id};
    });
  }
  return async function action(op,body={}) {
    requireThat(!busy,'正在处理其他操作，请稍后刷新');
    busy=true;
    try {
      prepareHome(root);
      if(op==='state') return state();
      if(op==='init') {
        if(!existsSync(pem)) {
          requireThat(!existsSync(pub) && !readdirSync(keys).length && !readdirSync(join(root,'private')).length,'请恢复原密钥，不会生成替代密钥');
          await publish(['init',pem],'无法生成密钥，请核对作者目录');
        }
        await author();
        return state();
      }
      const publisher=await author();
      if(op==='create') {
        const row=validateProject(body);
        scaffold(root,row,publisher);
        return {id:row.id};
      }
      const row=project(body.id);
      requireThat(row.publisher===publisher,'请恢复创建此包时的作者密钥');
      if(op==='protect') return await protect(row,body.target);
      if(op==='inspect') return await inspect(row);
      if(op==='grant') return await grant(row,body);
      if(op==='sign') return await sign(row,body);
      throw new StudioError('未知操作');
    } catch(error) {
      if(error instanceof StudioError) throw error;
      throw new StudioError('文件或目录异常，请核对工作区、工具链和读写权限');
    } finally {busy=false;}
  };
}

export function startStudio(path,env) {
  const action=studio(path,env);
  const post=Object.fromEntries(['init','create','protect','inspect','grant','sign'].map(op=>['/'+op,body=>action(op,body)]));
  return localConsole({'/':'studio.html','/studio.js':'studio.js','/studio.css':'studio.css','/api.js':'api.js','/desk.css':'desk.css'},
    {'/state':()=>action('state')},post);
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const {url}=await startStudio(process.env.ZAN_STUDIO_HOME||join(homedir(),'.zan-publisher'));
  console.log(`Zan 扩展制作工具 · 仅限本机，请勿分享链接\n${url}`);
}
