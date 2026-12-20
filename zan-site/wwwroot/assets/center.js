const form = document.querySelector('form');
const search = form.elements.q;
const rows = [...document.querySelectorAll('details')];
const filters = [...form.querySelectorAll('button')];
const other = document.querySelector('#other');
function render() {
  const params = new URLSearchParams(location.search);
  const term = params.get('q') || '';
  const pricing = ['paid','free'].includes(params.get('pricing')) ? params.get('pricing') : '';
  if (search.value !== term) search.value = term;
  for (const button of filters) button.setAttribute('aria-pressed', button.value === pricing);
  let total = 0;
  for (const row of rows) {
    row.hidden = (pricing && pricing !== row.dataset.pricing) || !row.dataset.key.includes(term.trim().toLowerCase());
    if (!row.hidden) total++;
  }
  document.querySelector('#total').textContent = total;
  document.querySelector('#empty').hidden = total > 0;
  other.search = location.search;
  other.hash = location.hash;
}
function update(pricing, push) {
  const url = new URL(location.href);
  for (const [key, value] of Object.entries({q: search.value, pricing})) {
    if (value === undefined) continue;
    if (value) url.searchParams.set(key, value); else url.searchParams.delete(key);
  }
  url.hash = '';
  history[push ? 'pushState' : 'replaceState'](null, '', url);
  render();
}
form.addEventListener('submit', e => { e.preventDefault(); update(e.submitter?.value, true); });
search.addEventListener('input', () => update());
window.addEventListener('popstate', render);
render();
const linked = document.getElementById(location.hash.slice(1));
if (linked instanceof HTMLDetailsElement) linked.open = true;
for (const row of rows) {
  const copy = row.querySelector('.copy');
  const label = copy.textContent;
  copy.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(row.querySelector('code').textContent); copy.textContent = copy.dataset.done; }
    catch { copy.textContent = copy.dataset.fail; }
    setTimeout(() => { copy.textContent = label; }, 2500);
  });
}

// Following a package stores only the last version opened on this browser.
const labels = document.querySelector('section[data-watch]').dataset;
const dialog = document.querySelector('#report');
const report = dialog.querySelector('form');
const feedback = dialog.querySelector('[role=status]');
const sendReport = report.querySelector('[type=submit]');
const messages = dialog.dataset;
let target;
dialog.querySelector('[type=button]').onclick=()=>dialog.close();
dialog.onclose=()=>{target=null;report.reset();};
async function reportVersion(row) {
  const current = target = {name:row.id,version:row.dataset.version};
  dialog.querySelector('strong').textContent=`${current.name} · v${current.version}`;
  feedback.textContent=messages.loading;
  sendReport.disabled=true;
  dialog.showModal();
  try {
    const res=await fetch(messages.api,{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(8000)});
    const enabled=res.ok && (await res.json()).enabled===true;
    if (current!==target) return;
    sendReport.disabled=!enabled;
    feedback.textContent=enabled?'':messages.offline;
  } catch { if (current===target) feedback.textContent=messages.offline; }
}
report.onsubmit=async event=>{
  event.preventDefault();
  const current=target;
  if (!current || sendReport.disabled) return;
  const data={...current,reason:report.elements.reason.value,detail:report.elements.detail.value.trim()};
  sendReport.disabled=true;
  feedback.textContent=messages.loading;
  try {
    const res=await fetch(messages.api,{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify(data),redirect:'error',signal:AbortSignal.timeout(12000)});
    const body=await res.json();
    if (!res.ok || !/^[a-f0-9]{64}$/.test(body.id)) throw Error();
    if (current===target) { report.reset(); feedback.textContent=`${messages.done} · ${body.id}`; }
  } catch {
    if (current===target) { feedback.textContent=messages.error;sendReport.disabled=false; }
  }
};
let historyRequest;
async function showHistory(row) {
  if (row.dataset.historyLoaded) return;
  try {
    historyRequest ??= fetch(labels.api,{cache:'no-cache'}).then(response=>response.json());
    const {packages} = await historyRequest;
    const pkg = packages.find(item=>item.name===row.id && item.version===row.dataset.version);
    if (!pkg?.history?.length || row.dataset.historyLoaded) return;
    const links = document.createElement('div');
    links.className = 'links';
    links.textContent = labels.history;
    for (const entry of pkg.history) {
      if (!/^[0-9a-f]{40}$/.test(entry.gitCommit)) continue;
      const anchor = document.createElement('a');
      const repo = row.querySelector('.repo').href;
      anchor.href = `${repo}/archive/${entry.gitCommit}.zip`;
      anchor.textContent = `v${entry.version} ↓`;
      anchor.title = entry.integrity;
      links.append(anchor);
    }
    row.dataset.historyLoaded='true';
    row.querySelector('.body').append(links);
  } catch { historyRequest=null; }
}
for (const row of rows) {
  const key = `zan.watch.${row.id}`, version = row.dataset.version;
  const watch = document.createElement('button');
  watch.className = 'copy';
  const badge = document.createElement('small');
  badge.className = 'update';
  badge.textContent = labels.update;
  badge.hidden = true;
  row.querySelector('summary strong').after(badge);
  row.querySelector('.links').append(watch);
  const flag=document.createElement('button');
  flag.className='copy';
  flag.textContent=messages.trigger;
  flag.onclick=()=>reportVersion(row);
  row.querySelector('.links').append(flag);
  function refresh(action) {
    try {
      const previous = localStorage.getItem(key);
      if (action==='toggle' && previous) localStorage.removeItem(key);
      else if (action==='toggle' || (action==='open' && previous)) localStorage.setItem(key,version);
      const saved = localStorage.getItem(key);
      badge.hidden = !saved || saved===version;
      watch.textContent = saved ? labels.watching : labels.watch;
      watch.setAttribute('aria-pressed',String(!!saved));
    } catch { watch.disabled=true; watch.textContent=labels.unavailable; }
  }
  watch.onclick=()=>refresh('toggle');
  row.addEventListener('toggle',()=>{if(row.open){refresh('open');showHistory(row);}});
  refresh(row.open?'open':'load');
  if (row.open) showHistory(row);
}
