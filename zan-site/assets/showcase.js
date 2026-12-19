const copy=document.querySelector('.copy');
if(copy) {
  copy.hidden=false;
  const label=copy.textContent;
  let timer;
  copy.onclick=async()=>{
    try {
      await navigator.clipboard.writeText(document.querySelector('pre code').textContent);
      copy.textContent=copy.dataset.done;
    } catch {copy.textContent=copy.dataset.fail;}
    clearTimeout(timer);
    timer=setTimeout(()=>{copy.textContent=label;},2500);
  };
}
const search=document.querySelector('#filter');
if(search) {
  search.hidden=false;
  const packages=[...document.querySelectorAll('[data-search]')];
  function filter() {
    const term=search.value.trim().toLowerCase();
    let matches=0;
    for (const row of packages) {
      row.hidden=!row.dataset.search.includes(term);
      if(!row.hidden) matches++;
    }
    document.querySelector('#total').textContent=matches;
    document.querySelector('#empty').hidden=matches>0;
  }
  search.oninput=filter;
  window.addEventListener('pageshow',filter);
  filter();
}
