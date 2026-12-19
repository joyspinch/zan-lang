const byId=id=>document.getElementById(id);
const menu=[...document.querySelectorAll('#index a')];
const courses=[...document.querySelectorAll('article')];
const query=byId('query'),topic=byId('topic'),price=byId('price');
const messages=document.querySelector('section').dataset;
const preferences='zan.learn.';
const matches=courses.map(row=>row.textContent.toLowerCase());
let canSave=true;
function progress(row) {
  const boxes=[...row.querySelectorAll('input')];
  const count=boxes.filter(box=>box.checked).length;
  row.querySelector('small').textContent=`${canSave?messages.progress:messages.transient} · ${count}/${boxes.length}`;
}
for (const row of courses) {
  for (const box of row.querySelectorAll('input')) {
    const key=preferences+row.dataset.id+'.'+box.dataset.key;
    try {box.checked=localStorage.getItem(key)==='1';} catch {canSave=false;}
    box.hidden=false;
    box.onchange=()=>{
      try {if (box.checked) localStorage.setItem(key,'1');else localStorage.removeItem(key);} catch {canSave=false;}
      progress(row);
    };
  }
  progress(row);
}
function render() {
  const params=new URLSearchParams(location.search);
  const term=params.get('q')||'';
  if(query.value!==term) query.value=term;
  topic.value=params.get('topic')||'';price.value=params.get('pricing')||'';
  if(topic.selectedIndex<0) topic.value='';
  if(price.selectedIndex<0) price.value='';
  const visible=[];
  courses.forEach((row,i)=>{
    const show=(!topic.value||row.dataset.topic===topic.value) && (!price.value||row.dataset.price===price.value) && matches[i].includes(term.trim().toLowerCase());
    menu[i].hidden=!show;
    if(show) visible.push(row);
  });
  const selected=visible.find(row=>row.id===location.hash.slice(1))||visible[0];
  courses.forEach((row,i)=>{
    row.hidden=row!==selected;
    if(row===selected) menu[i].setAttribute('aria-current','true');else menu[i].removeAttribute('aria-current');
  });
  byId('total').textContent=visible.length;
  byId('empty').hidden=!!selected;
  const current=byId('index').querySelector('[aria-current]');
  if(current && matchMedia('(max-width:760px)').matches) {
    const list=byId('index'),bounds=list.getBoundingClientRect(),item=current.getBoundingClientRect();
    if(item.left<bounds.left) list.scrollLeft+=item.left-bounds.left;
    else if(item.right>bounds.right) list.scrollLeft+=item.right-bounds.right;
  }
  params.delete('q');
  byId('switch').search=params.toString();
  byId('switch').hash=selected?.id||'';
}
function filter() {
  const url=new URL(location.href);
  for(const [key,value] of Object.entries({q:query.value,topic:topic.value,pricing:price.value})) {
    if(value) url.searchParams.set(key,value);else url.searchParams.delete(key);
  }
  url.hash='';history.replaceState(null,'',url);render();
}
for(const [i,anchor] of menu.entries()) {
  anchor.addEventListener('click',event=>{
    if(event.ctrlKey||event.metaKey||event.altKey||event.shiftKey) return;
    event.preventDefault();
    if(location.hash!==anchor.hash) history.pushState(null,'',anchor.hash);
    render();
    const row=courses[i];
    row.tabIndex=-1;row.focus({preventScroll:true});
    if(matchMedia('(max-width:760px)').matches || row.getBoundingClientRect().top<0) row.scrollIntoView({block:'start'});
  });
}
const form=document.querySelector('form');
form.hidden=false;form.onsubmit=event=>event.preventDefault();
query.oninput=topic.onchange=price.onchange=filter;
window.addEventListener('popstate',render);
window.addEventListener('hashchange',render);
render();
