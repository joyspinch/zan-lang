import { createRequire } from 'node:module';

const requireIconSet = createRequire(import.meta.url);

// Ship the icons used by the Zan.Mvc templates and shell without importing the full catalog into the browser.
const names = {
  mdi: `account account-circle account-circle-outline account-group account-group-outline account-key account-tie-outline
    alert-circle-outline antenna api barcode bell bell-outline book-multiple book-open bullhorn calendar calendar-clock
    cash-multiple chart-areaspline timeline-text-outline download-outline chart-bar chart-line chart-timeline-variant checkbox-marked-circle-outline clipboard-check
    clipboard-check-outline clipboard-list clock-outline code-braces cog cog-outline comment-check console-line contacts
    content-save-all database-export database-search database-sync-outline devices domain email file-document
    file-document-check-outline file-document-outline file-outline file-tree folder-multiple-image folder-outline
    folder-text form-textbox gauge help-circle history image-area key-chain laptop lightning-bolt-outline login megaphone memory
    menu monitor-dashboard package-variant package-variant-closed pencil pulse refresh shape-outline shield-account
    shield-check-outline sitemap speedometer store storefront table table-cog table-plus target view-column-outline
    view-dashboard view-dashboard-outline view-grid-outline warehouse webhook wrench window-restore flash-outline`,
  carbon: 'settings search task',
  ph: 'sign-out user-circle',
  heroicons: 'language',
  'material-symbols': 'sunny nightlight-rounded hdr-auto'
};

export function shellIcons() {
  return Object.entries(names).map(([prefix, list]) => {
    const { width, height, icons, aliases } = requireIconSet(`@iconify/json/json/${prefix}.json`);
    const entries = list.split(/\s+/).map(name => {
      const glyph = icons[name] || icons[aliases?.[name]?.parent];
      if (!glyph) throw new Error(`Missing shell icon ${prefix}:${name}`);
      return [name, glyph];
    });
    return { prefix, width, height, icons: Object.fromEntries(entries) };
  });
}
