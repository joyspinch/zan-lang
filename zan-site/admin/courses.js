import {call} from './api.js';
const get=id=>document.getElementById(id);
const names={start:'入门',language:'语言基础',gui:'GUI 开发',web:'Web 开发',data:'数据库',game:'游戏开发',ai:'AI 协作'};
const labels={draft:'草稿',published:'已发布',archived:'已下架'};
const form=get('editor'),list=get('list'),lessons=get('lessons');
const keys=['id','topic','state','pricing','video','cover','sample'];
let data,selected,changed=false,busy=false;
const allowed=()=>!busy && (!changed || confirm('有未保存的修改，确定放弃？'));
function message(text,error=false) {
  get('message').textContent=text;get('message').dataset.error=String(error);
}
function renderList() {
  list.replaceChildren();
  const query=get('search').value.toLowerCase().trim();
  for(const row of data.rows) {
    if(![row.id,row.title.zh,row.title.en,...row.packages].join(' ').toLowerCase().includes(query)) continue;
    const button=document.createElement('button'),summary=document.createElement('small');
    button.textContent=row.title.zh;summary.textContent=`${labels[row.state]} · ${names[row.topic]} · ${row.lessons.length} 节`;
    button.append(summary);button.setAttribute('aria-current',String(row===selected));
    button.onclick=()=>{if(row!==selected && allowed()) edit(row);};list.append(button);
  }
  if(!list.children.length) list.textContent='没有匹配课程';
}
const control=(row,key)=>row.querySelector(`[data-field="${key}"]`);
function renumber() {
  [...lessons.children].forEach((row,i)=>{
    row.querySelector('legend').textContent=`第 ${i+1} 节`;
    row.querySelector('[data-move=up]').disabled=i===0;
    row.querySelector('[data-move=down]').disabled=i===lessons.children.length-1;
  });
  get('add').disabled=lessons.children.length>=40;
}
function addLesson(lesson={zh:'',en:'',link:''}) {
  const row=get('lesson').content.firstElementChild.cloneNode(true);
  for(const lang of ['zh','en']) control(row,lang).value=lesson[lang];
  const target=control(row,'target'),url=control(row,'url');
  for(const {key,label} of data.links) target.add(new Option(label,key));
  if(lesson.link && !lesson.link.startsWith('https://') && !data.links.some(item=>item.key===lesson.link)) {
    target.add(new Option('已失效 · '+lesson.link,lesson.link));
  }
  if(lesson.link.startsWith('https://')) url.value=lesson.link;else target.value=lesson.link;
  target.onchange=()=>{url.disabled=!!target.value;url.required=!target.value;url.parentElement.hidden=!!target.value;};
  target.onchange();
  row.onclick=event=>{
    const action=event.target.dataset.move;
    if(!action || busy) return;
    if(action==='up') lessons.insertBefore(row,row.previousElementSibling);
    if(action==='down') lessons.insertBefore(row.nextElementSibling,row);
    if(action==='remove') row.remove();
    changed=true;renumber();
  };
  lessons.append(row);
}
function edit(row) {
  selected=row;changed=false;message('');renderList();
  get('heading').textContent=row?row.title.zh:'新建课程';
  form.hidden=false;get('id').readOnly=!!row;
  for(const key of keys) get(key).value=row?.[key]??({topic:'start',pricing:'free',state:'draft'}[key]||'');
  for(const key of ['title','intro']) for(const lang of ['zh','en']) get(key+'-'+lang).value=row?.[key][lang]||'';
  get('packages').value=row?.packages.join(', ')||'';
  lessons.replaceChildren();
  for(const lesson of row?.lessons??[]) addLesson(lesson);
  renumber();
}
async function load(id) {
  data=await call('/catalog');
  get('topic').replaceChildren(...data.topics.map(key=>new Option(names[key],key)));
  get('names').replaceChildren(...data.packages.map(name=>new Option(name,name)));
  get('create').disabled=false;
  edit(data.rows.find(row=>row.id===id)||data.rows[0]);
}
get('create').onclick=()=>{if(allowed()){edit(null);get('id').focus();}};
get('add').onclick=()=>{addLesson();changed=true;renumber();control(lessons.lastElementChild,'zh').focus();};
get('search').oninput=()=>{if(data) renderList();};
form.oninput=()=>{changed=true;};
window.addEventListener('beforeunload',event=>{if(changed){event.preventDefault();event.returnValue='';}});
form.onsubmit=async event=>{
  event.preventDefault();if(busy) return;
  const course=Object.fromEntries(keys.map(key=>[key,get(key).value.trim()]));
  for(const key of ['title','intro']) course[key]={zh:get(key+'-zh').value.trim(),en:get(key+'-en').value.trim()};
  course.packages=get('packages').value.split(/[,，\s]+/).filter(Boolean);
  course.lessons=[...lessons.children].map(row=>({zh:control(row,'zh').value.trim(),en:control(row,'en').value.trim(),
    link:control(row,'target').value||control(row,'url').value.trim()}));
  if(selected?.state==='published' && course.state!=='published' && !confirm('下次部署后该课程将不再公开，确认保存？')) return;
  busy=true;form.inert=true;message('正在检查并保存…');
  try {
    await call('/catalog',{revision:data.revision,create:!selected,course});
    changed=false;get('search').value='';await load(course.id);
    message('已保存到本地课程目录。检查变更并部署后，公开页面将同步更新。');
  } catch(error) {message(error.message,true);}
  finally {busy=false;form.inert=false;}
};
load().catch(error=>message(error.message,true));
