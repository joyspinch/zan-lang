const get=id=>document.getElementById(id);
const tabs=[...document.querySelectorAll('nav button')];
const token=location.hash.slice(1)||sessionStorage.getItem('access');
if (token) sessionStorage.setItem('access',token);
history.replaceState(null,'',location.pathname+location.search);
const actions={approve:'批准收录',reject:'驳回',verify:'验证安装',close:'结案',hide:'下架',restore:'恢复上架'};
const reasons={safety:'安全风险',rights:'侵权或冒用身份',misleading:'虚假描述或交易问题',other:'其他问题'};
const conflicts={hidden:'此包已下架',version:'版本未递增',owner:'包名、仓库或公钥冲突',dependencies:'存在未收录或下架的依赖'};
const title={queue:'暂无待审版本',reports:'暂无未处理举报',packages:'尚未收录第三方包',history:'暂无处理记录'};
let tab=new URLSearchParams(location.search).get('tab');
if (!Object.hasOwn(title,tab)) tab='queue';
let state,selected,busy=false;
function node(tag,text,cls) {
  const el=document.createElement(tag);
  if (text!=null) el.textContent=text;
  if (cls) el.className=cls;
  return el;
}
function message(text,error=false) {
  get('message').dataset.error=String(error);
  get('message').textContent=text;
}
async function call(path,body) {
  const response=await fetch(path,{method:body?'POST':'GET',headers:{Authorization:`Bearer ${token}`,
    'Content-Type':'application/json'},body:JSON.stringify(body),redirect:'error',cache:'no-store'});
  const data=await response.json();
  if (!response.ok) throw Error(data.error||'访问已失效，请使用终端中的本次启动链接。');
  return data;
}
function status(row) {
  if(tab==='history') return actions[row.action]+' · '+new Date(row.at).toLocaleString('zh-CN');
  if(tab==='reports') return reasons[row.reason];
  if(tab==='packages') return row.hidden?'已下架':row.blocked?'依赖已下架':'已收录';
  return conflicts[row.conflict]||(row.previous?`更新自 ${row.previous}`:'首次发布');
}
function render() {
  for(const button of tabs) {
    button.setAttribute('aria-current',String(button.dataset.tab===tab));
    button.querySelector('span').textContent=state[button.dataset.tab].length;
  }
  const query=get('search').value.toLowerCase().trim();
  const rows=state[tab].filter(row=>[row.name,row.author,row.id,row.version,row.reviewer].join(' ').toLowerCase().includes(query));
  const list=get('list');list.replaceChildren();
  if (!rows.includes(selected)) selected=rows[0];
  if (!selected) list.append(node('p',query?'没有匹配记录':title[tab]));
  for (const row of rows) {
    const button=node('button');
    button.setAttribute('aria-current',String(row===selected));
    button.append(node('strong',row.name),node('small',`v${row.version} · ${status(row)}`));
    button.onclick=()=>{if(!busy && row!==selected){selected=row;message('');render();get('list').querySelector('[aria-current=true]').focus();}};
    list.append(button);
  }
  showDetail(selected);
}
function field(form,id,label,tag='input') {
  const control=node(tag),caption=node('label',label);
  control.id=id;caption.htmlFor=id;form.append(caption,control);
  return control;
}
function showDetail(row) {
  const panel=get('detail');panel.replaceChildren();
  if(!row) { panel.append(node('p','选择左侧记录查看详情。'));return; }
  const heading=node('div',null,'heading');
  heading.append(node('h2',row.name),node('span',`v${row.version}`),node('small',status(row)));
  panel.append(heading);
  if (row.description) panel.append(node('p',row.description));
  const info=node('dl');panel.append(info);
  function item(label,text,mono) {
    if (text) info.append(node('dt',label),node('dd',text,mono?'mono':''));
  }
  item('举报原因',reasons[row.reason]);item('举报内容',row.detail);
  item('作者',row.author);item('许可',row.license);
  if (row.pricing) item('收费方式',row.pricing==='free'?'免费':`付费 · ${row.purchase}`);
  item('发行仓库',row.source);item('提交号',row.gitCommit,true);
  if (row.dependencies) item('依赖',row.dependencies.join(', ')||'无');
  item('内容摘要',row.integrity,true);item('作者公钥',row.publisher,true);
  if (/^(report-)?[a-f0-9]{64}$/.test(row.id)) item('回执号',row.id.replace(/^report-/,''),true);
  item('审核人',row.reviewer);item('核验依据',row.evidence);item('处理说明',row.note);
  if (tab==='history' || state.interrupted) return;
  const form=node('form');form.onsubmit=event=>event.preventDefault();
  if(tab==='queue' && !row.conflict) {
    const details=node('details');
    details.append(node('summary','独立安装命令 · PowerShell 7'),node('p','先核对发行仓库与提交号。在隔离环境的 zan-lang 根目录运行，收件箱路径与启动后台时一致。'));
    details.append(node('pre',[
      `$dir = Join-Path $env:ZAN_RELEASE_INBOX 'checks/${row.id}'`,
      'New-Item -ItemType Directory -Force -Path (Split-Path $dir) -ErrorAction Stop | Out-Null',
      'New-Item -ItemType Directory -Path $dir -ErrorAction Stop &&',
      './build/zan-pm init Review.Check --project $dir &&',
      `./build/zan-pm add ${row.name} ${row.version} --source '${row.source.split('#')[0]}#${row.gitCommit}' --project $dir &&`,
      './build/zan-pm install --registry github:joyspinch --project $dir --store (Join-Path $dir store)'
    ].join('\n')));
    panel.append(details);
    const evidence=field(form,'evidence','仓库归属核验依据');
    evidence.placeholder=`https://github.com/${row.source.slice(7,-5)}/issues/…`;
    const check=node('input');check.id='verified';check.type='checkbox';
    const label=node('label',' 已独立核实仓库控制权、发行内容、许可与购买渠道');
    label.htmlFor=check.id;label.prepend(check);form.append(label);
  }
  if(tab==='packages') panel.append(node('p',row.hidden?'恢复后，依赖仍受限的版本将继续隐藏。':'下架将隐藏该包全部版本和依赖它的版本，保留签名与归属。','warning'));
  if(tab==='reports') {
    const pkg=state.packages.find(p=>p.name===row.name);
    if(pkg) {
      const inspect=node('button','查看第三方包');inspect.onclick=()=>switchTab('packages',pkg);panel.append(inspect);
    } else panel.append(node('p','请核对官方包或已处理版本。官方包的修订由 SDK 维护者办理。'));
  }
  const note=field(form,'note','处理说明 · 仅维护者可见','textarea');note.rows=3;note.maxLength=500;
  const ops=tab==='queue'?(row.conflict?['reject']:['verify','reject','approve']):tab==='reports'?['close']:[row.hidden?'restore':'hide'];
  const buttons=node('div',null,'actions');
  for(const action of ops) {
    const button=node('button',actions[action],['reject','hide'].includes(action)?'danger':action==='verify'?'':'primary');
    button.type='button';button.dataset.action=action;
    button.onclick=()=>decide(row,action);buttons.append(button);
  }
  form.append(buttons);panel.append(form);
}
function switchTab(next,row) {
  if(busy || !state) return;
  tab=next;selected=row;get('search').value='';message('');
  history.replaceState(null,'','?tab='+tab);render();
}
async function refresh() {
  state=await call('/state');
  const warnings=[];
  if (state.interrupted) warnings.push('发现未完成的 decisions.pending，请按维护指南核对后恢复。');
  if (state.invalid.length) warnings.push('以下文件未通过校验，已隔离显示。'+state.invalid.join('、'));
  get('warning').hidden=!warnings.length;get('warning').textContent=warnings.join(' ');
  render();
}
function wait(value) {
  busy=value;
  for (const button of document.querySelectorAll('button,input,textarea')) button.disabled=value;
}
async function decide(row,action) {
  if (busy) return;
  const input={id:row.id,action,revision:state.revision,note:get('note').value.trim(),
    evidence:get('evidence')?.value.trim(),verified:get('verified')?.checked};
  if (action!=='verify') {
    if(!input.note){message('请填写处理说明。',true);get('note').focus();return;}
    if(!confirm(`确定对 ${row.name} v${row.version} 执行“${actions[action]}”？`)) return;
  }
  wait(true);message('正在核对记录…');
  try {
    await call('/decision',input);
    if (action==='verify') message('安装校验通过。批准时会再次校验。');
    else {
      await refresh();
      message(`${row.name} · 已${actions[action]}。`);
    }
  } catch(error) {message(error.message,true);}
  finally {wait(false);}
}
for(const button of tabs) button.onclick=()=>switchTab(button.dataset.tab);
get('search').oninput=()=>{if(state) render();};
get('import').onclick=()=>get('file').click();
get('file').onchange=async()=>{
  const files=[...get('file').files];
  if (!files.length || busy) return;
  wait(true);message('正在校验导入文件…');
  try {
    let created=0,duplicate=0;
    const failed=[];
    for(const file of files) {
      try {
        if(file.size>16384) throw Error();
        const item=JSON.parse(await file.text());
        if (!item || typeof item!=='object') throw Error();
        const result=await call('/import',item);
        if(result.duplicate) duplicate++;else created++;
      } catch { failed.push(file.name); }
    }
    get('search').value='';
    await refresh();
    message(`已导入 ${created} 份，重复 ${duplicate} 份。`+(failed.length?`未能导入 ${failed.join('、')}`:''),!!failed.length);
  } catch(error) {message(error.message,true);}
  finally { get('file').value='';wait(false); }
};
get('reload').onclick=async()=>{
  wait(true);message('正在读取私有收件箱…');
  try {await refresh();message('');} catch(error){message(error.message,true);} finally {wait(false);}
};
get('reload').click();
