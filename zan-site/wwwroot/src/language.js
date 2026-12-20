const menu = document.querySelector('.languages');
const choices = [...menu.querySelectorAll('a[hreflang]')];
const current = document.documentElement.lang;
const fragments = JSON.parse(document.getElementById('fragments')?.textContent || '{}');
const preference = 'zan.language';
let menuUsed = false;

function remember(lang) {
  try { localStorage.setItem(preference, lang); } catch { /* Storage is optional. */ }
}

function updateLinks() {
  let id;
  try { id = decodeURIComponent(location.hash.slice(1)); } catch { id = ''; }
  // Old /docs/ bookmarks may still point at a Chinese heading.
  if (id && menu.hasAttribute('data-default') && !document.getElementById(id)) {
    const slug = Object.keys(fragments).find(key => fragments[key]['zh-CN'] === id);
    const heading = slug && document.getElementById(slug);
    if (heading) {
      id = slug;
      history.replaceState(history.state, '', `#${slug}`);
      heading.scrollIntoView();
    }
  }
  for (const link of choices) {
    link.search = location.search;
    link.hash = fragments[id]?.[link.lang] || location.hash;
  }
}
updateLinks();
window.addEventListener('hashchange', updateLinks);
menu.addEventListener('toggle', () => {
  if (menu.open) {
    menuUsed = true;
    updateLinks(); // Homepage section links also use history.pushState.
    document.querySelector('.language-hint')?.remove();
    const mobile = document.querySelector('.menu-toggle[aria-expanded="true"]');
    mobile?.click();
  }
});
for (const link of choices) link.addEventListener('click', () => remember(link.lang));
document.addEventListener('click', event => {
  if (!menu.contains(event.target)) menu.open = false;
});
document.addEventListener('focusin', event => {
  if (!menu.contains(event.target)) menu.open = false;
});
menu.addEventListener('keydown', event => {
  if (event.key === 'Escape') {
    menu.open = false;
    menu.querySelector('summary').focus();
  }
});

// Never redirect a shared URL. Offer a language once, only on the default homepage.
function suggestLanguage(country) {
  if (!menu.hasAttribute('data-default') || !document.querySelector('.site-header') || location.hash || menuUsed || menu.open) return;
  let saved;
  try { saved = localStorage.getItem(preference); } catch { return; }
  const regionalLanguage = country === 'CN' ? 'zh-CN' : current;
  const language = saved || (country ? regionalLanguage : navigator.language);
  if (!language) return;
  const target = choices.find(a => a.lang === language) || choices.find(a => a.lang.split('-')[0] === language.split('-')[0]);
  if (!target || target.lang === current) return;
  const hint = document.createElement('div');
  hint.className = 'language-hint';
  const link = target.cloneNode(false);
  link.textContent = target.dataset.suggest;
  link.addEventListener('click', () => remember(link.lang));
  const dismiss = document.createElement('button');
  dismiss.type = 'button';
  dismiss.setAttribute('aria-label', menu.dataset.dismiss);
  dismiss.textContent = '×';
  dismiss.addEventListener('click', () => { remember(current); hint.remove(); });
  hint.append(link, dismiss);
  document.body.append(hint);
}

// A browser locale is a language preference, not evidence of a physical location.
async function detectCountry() {
  try {
    const response = await fetch(menu.dataset.regionUrl, {
      mode: 'same-origin', credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(2500),
    });
    if (!response.ok) return null;
    const { country } = await response.json();
    return typeof country === 'string' && /^[A-Z]{2}$/.test(country) && country !== 'XX' ? country : null;
  } catch {
    return null; // Offline, timeout, or a static host without the region endpoint.
  }
}

detectCountry().then(country => {
  if (country) {
    const region = menu.querySelector('small');
    const names = Intl.DisplayNames && new Intl.DisplayNames([current], { type: 'region' });
    region.querySelector('bdi').textContent = names?.of(country) || country;
    region.hidden = false;
  }
  suggestLanguage(country);
});
