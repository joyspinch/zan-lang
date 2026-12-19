import {call} from './api.js';

const get=id=>document.getElementById(id);
const field=(id,name)=>get(id).elements.namedItem(name);
const values=id=>Object.fromEntries(new FormData(get(id)));
const tabs=[...document.querySelectorAll('[data-tab]')];
const modes={protected:'付费 · 加密模块',paid:'付费 · 公开源码',free:'免费 · 公开源码'};
const dirty=new Set();
let data,project,revision;

function node(tag,text) {
  const el=document.createElement(tag);
  el.textContent=text;
  return el;
}
function message(text,error=false) {
  get('message').dataset.error=error;
  get('message').textContent=text;
}
async function run(progress,action) {
  if(get('workspace').inert) return;
  get('workspace').inert=true;
  message(progress);
  try { message(await action()); }
  catch(error) { message(error.message,true); }
  finally { get('workspace').inert=false; }
}
function modeHint() {
  const mode=field('create','mode').value;
  get('modeHint').textContent={
    protected:'私有实现单独存放。只公开接口和按目标平台加密的模块，使用时需要授权。',
    paid:'开发和发布编译时检查授权。所有公开的源码均可被阅读和复制。',
    free:'公开全部源码，使用者无需授权凭证。'
  }[mode];
}
function expiry() {
  const permanent=field('grant','kind').value==='paid';
  const until=field('grant','until');
  until.disabled=get('dateLabel').hidden=permanent;
  if(!permanent && !until.value) {
    const date=new Date(Date.now()+7*86400000);
    until.value=new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,16);
  }
}
function records() {
  const query=get('find').value.trim().toLowerCase();
  const rows=data.grants.filter(row=>row.project===project.id && row.subject.toLowerCase().includes(query));
  const time=ms=>new Date(ms).toLocaleString('zh-CN',{hour12:false});
  get('history').replaceChildren(...rows.map((row,index)=>{
    const details=document.createElement('details');
    const expired=row.expires>0 && row.expires*1000<=Date.now();
    const term=row.expires?(expired?'已到期 ':'有效至 ')+time(row.expires*1000):'永久';
    const summary=node('summary',`${row.subject} · ${row.kind==='trial'?'试用':'正式'} · ${term}`);
    if(expired) summary.className='warning';
    details.open=index===0;
    details.append(summary,node('p','签发于 '+time(row.issued)),node('code',row.file));
    return details;
  }));
  if(!rows.length) get('history').append(node('p',query?'未找到匹配记录':'此版本暂无签发记录'));
}
function tab(name) {
  for(const button of tabs) {
    const active=button.dataset.tab===name;
    button.setAttribute('aria-current',active);
    get(button.dataset.tab).hidden=!active;
  }
  if(name==='issue') records();
  message(name!=='files' && !revision?'请先在「构建与检查」中检查发行文件。':'');
}
function invalidate() {
  revision=null;
  get('preview').hidden=get('signed').hidden=true;
  field('sign','confirm').checked=false;
}
function select(id) {
  if(dirty.size && !confirm('切换项目会清空未提交的表单。继续吗？')) return;
  dirty.clear();
  project=data.projects.find(row=>row.id===id);
  for(const form of document.forms) form.reset();
  invalidate();
  message('');
  const ready=data.hasKey && data.publisher;
  get('welcome').hidden=!!ready;
  get('new').hidden=!ready;
  get('create').hidden=!ready || !!project;
  get('project').hidden=!ready || !project;
  get('projects').replaceChildren(...data.projects.map(row=>{
    const button=node('button',row.name);
    button.append(node('small',`${row.version} · ${modes[row.mode]}`));
    button.setAttribute('aria-current',row.id===id);
    button.disabled=!ready;
    button.onclick=()=>{if(row.id!==project?.id) select(row.id);};
    return button;
  }));
  modeHint();
  if(!project || !ready) return;
  const free=project.mode==='free';
  get('kind').textContent=modes[project.mode];
  get('title').textContent=project.id;
  get('output').textContent=project.output;
  get('core').textContent=project.source+(project.source.includes('\\')?'\\':'/')+'Core.zan';
  get('module').hidden=project.mode!=='protected';
  get('exportHelp').textContent=project.mode==='protected'?
    '请同步修改 src/Api.zan 的接口声明。只将此目录内核对过的文件提交到公开仓库。':
    '请在 src/Api.zan 中替换示例源码。此目录的全部源码都会公开。';
  get('toGrant').hidden=document.querySelector('[data-tab=issue]').hidden=free;
  get('purchaseLabel').hidden=field('sign','purchase').disabled=free;
  get('find').value='';
  expiry();
  tab('files');
}
function render(state,id) {
  data=state;
  get('root').textContent=get('initialPath').textContent=data.root;
  get('public').textContent=data.publisher||'尚未确认';
  get('identity').textContent=data.publisher?'作者公钥与存储位置':'作者密钥';
  get('init').textContent=data.hasKey?'核对已有密钥':data.publisher?'检查已恢复的私钥':'生成作者密钥';
  get('target').replaceChildren(...data.targets.map(target=>new Option(target,target)));
  const platform=/Mac/.test(navigator.platform)?'macos':/Linux/.test(navigator.platform)?'linux':'win';
  get('target').value=platform+'-x64';
  select(id??data.projects[0]?.id);
  get('workspace').hidden=false;
}
function scan(build) {
  run(build?'正在编译、封装和验签…':'正在检查发行文件…',async()=>{
    invalidate();
    const result=await call(build?'/protect':'/inspect',{id:project.id,target:get('target').value});
    const size=result.files.reduce((sum,file)=>sum+file.size,0);
    get('summary').textContent=`${result.files.length} 个发行文件 · ${size.toLocaleString()} 字节`;
    get('inventory').replaceChildren(...result.files.map(({file,size,hash})=>{
      const row=node('div',file);
      row.title='SHA-256 '+hash;
      row.append(node('small',size.toLocaleString()+' B'));
      return row;
    }));
    revision=result.revision;
    get('preview').hidden=false;
    return '检查通过，请核对下方的公开文件清单。';
  });
}
function reviewed() {
  if(revision) return true;
  tab('files');
  message('请先检查发行文件，已填写的信息会保留。',true);
  return false;
}

get('new').onclick=()=>{if(project) select();};
get('init').onclick=()=>run('正在准备密钥…',async()=>{
  render(await call('/init',{}));
  return '密钥已就绪，请离线备份作者私钥。';
});
get('protect').onclick=()=>scan(true);
get('inspect').onclick=()=>scan(false);
get('find').oninput=records;
field('create','mode').onchange=modeHint;
field('grant','kind').onchange=expiry;
for(const button of tabs) button.onclick=()=>tab(button.dataset.tab);
get('toGrant').onclick=()=>tab('issue');
get('toSign').onclick=()=>tab('publish');
for(const form of document.forms) form.oninput=()=>{
  dirty.add(form.id);
  if(form.id==='sign') get('signed').hidden=true;
};
window.addEventListener('beforeunload',event=>{
  if(dirty.size || get('workspace').inert) {event.preventDefault();event.returnValue=true;}
});
get('create').onsubmit=event=>{
  event.preventDefault();
  run('正在创建项目…',async()=>{
    const {id}=await call('/create',values('create'));
    dirty.delete('create');
    render(await call('/state'),id);
    return '项目已创建，请先在本机编辑示例文件。';
  });
};
get('grant').onsubmit=event=>{
  event.preventDefault();
  if(!reviewed()) return;
  const {kind,subject,until}=values('grant');
  const expires=kind==='paid'?0:Math.floor(new Date(until).getTime()/1000);
  if(kind!=='paid' && !(expires*1000>Date.now())) return message('请选择未来的到期时间。',true);
  const term=expires?'至 '+new Date(expires*1000).toLocaleString():'永久';
  if(!confirm(`为 ${subject} 签发 ${project.id} 的${kind==='trial'?'试用':'正式'}授权（${term}）？离线凭证无法远程撤销。`)) return;
  run('正在核对版本并签发…',async()=>{
    try { await call('/grant',{id:project.id,revision,subject,expires,kind:kind==='trial'?'trial':'paid'}); }
    catch(error) {invalidate();throw error;}
    dirty.delete('grant');
    get('grant').reset();
    expiry();
    get('find').value='';
    data=await call('/state');
    records();
    return '已签发。请通过私密渠道交付下方最新记录中的 .license 文件。';
  });
};
get('sign').onsubmit=event=>{
  event.preventDefault();
  if(!reviewed()) return;
  run('正在安装指定提交并核对签名…',async()=>{
    const {repository,commit,purchase=''}=values('sign');
    let result;
    try {result=await call('/sign',{id:project.id,revision,repository,commit,purchase});}
    catch(error) {invalidate();throw error;}
    get('request').textContent=result.file;
    get('receipt').textContent=result.id;
    get('signed').hidden=false;
    dirty.delete('sign');
    return '签名成功。请在发布中心选择下方的 release.json 完成投稿。';
  });
};
run('正在读取作者工作区…',async()=>{render(await call('/state'));return '';});
