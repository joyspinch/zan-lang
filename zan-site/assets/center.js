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
