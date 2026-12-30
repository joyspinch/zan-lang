import { createRequire } from 'node:module';

const requireIconSet = createRequire(import.meta.url);

// Ship the icons used by the Zan.Mvc templates and shell without importing the full catalog into the browser.
const names = {
  'ant-design': `close-outlined column-width-outlined line-outlined`,
  carbon: `activity add alarm analytics api archive arrow-down arrow-left arrow-right arrow-up attachment
    bare-metal-server bookmark bookmark-filled building calendar category chart-area chart-bar chart-line
    chart-pie chat checkmark checkmark-filled checkmark-outline chevron-down chevron-left chevron-right
    chevron-up circle-dash close cloud code connect copy cut dashboard data-backup data-base data-enrichment
    data-table data-view data-vis-1 delete delivery delivery-truck document document-import document-signed
    document-tasks download edit email enterprise error export favorite filter flag flow folder group help home
    image in-progress information inventory-management key link list location locked login logout maximize menu
    milestone minimize money music network-1 notification overflow-menu-horizontal password paste pause pending
    phone piggy-bank pin play plug power printer process-automate product receipt redo renew report reset
    restart save search security settings settings-adjust share shopping-cart sort-ascending star star-filled
    stop tag task thumbs-down thumbs-up time timer tools undo unlocked upgrade upload user user-multiple
    user-role version video view view-off warning webhook`,
  heroicons: `language`,
  'material-symbols': `check delete hdr-auto keyboard-arrow-down keyboard-arrow-up nightlight-rounded save sunny`,
  mdi: `account account-badge-outline account-circle account-circle-outline account-group account-group-outline
    account-key account-network-outline account-outline account-search-outline account-tie-outline
    account-tie-voice-outline alert-circle-outline android angular antenna api apple apple-ios apple-safari
    auto-fix bank-outline barcode beach bell bell-outline book-multiple book-open book-open-page-variant
    book-open-page-variant-outline briefcase-check bullhorn bullhorn-outline calendar calendar-check
    calendar-clock cart-arrow-down cart-remove cash-check cash-multiple chart-areaspline chart-bar
    chart-box-outline chart-line chart-timeline-variant checkbox-marked-circle-outline clipboard-check
    clipboard-check-outline clipboard-list clipboard-list-outline clock-outline cloud-upload-outline code-braces
    cog cog-outline comment-check connection console-line contacts content-save-all credit-card-check-outline
    database database-export database-outline database-search database-sync-outline desktop-classic devices
    discord docker domain download-outline elephant email factory file-chart-outline file-document
    file-document-check-outline file-document-edit-outline file-document-outline file-import-outline
    file-outline file-sign file-tree file-tree-outline finance firefox flash-outline folder-multiple-image
    folder-outline folder-text form-textbox format-horizontal-align-left format-horizontal-align-right
    format-list-checks forum-outline gauge git github gitlab google-chrome graph-outline hand-coin-outline
    handshake-outline headset help-circle history image-area image-edit image-multiple-outline jira key-chain
    key-chain-variant key-link keyboard-return kubernetes language-csharp language-java language-javascript
    language-php language-python language-typescript laptop leaf license lightning-bolt-outline linux login
    megaphone memory menu menu-open message-text microsoft-edge microsoft-excel microsoft-office
    microsoft-powerpoint microsoft-teams microsoft-visual-studio-code microsoft-windows microsoft-word
    monitor-dashboard newspaper-variant-outline nodejs notebook-edit-outline notebook-outline npm package-up
    package-variant package-variant-closed package-variant-closed-check package-variant-closed-remove
    palette-outline palette-swatch-outline paperclip pencil pencil-ruler pin-off-outline pin-outline pulse
    puzzle-plus-outline qqchat radar react receipt-text-check-outline receipt-text-clock-outline
    receipt-text-outline refresh robot-confused-outline robot-happy robot-outline server server-network
    shape-outline shield-account shield-check shield-check-outline shield-lock-outline sitemap slack speedometer
    star-outline store storefront swap-horizontal-bold sync table table-cog table-plus tag-multiple-outline
    target ticket-confirmation timeline-text-outline transit-connection-variant trello trending-up
    trophy-outline truck-delivery-outline vector-combine vector-square vector-triangle video view-column-outline
    view-dashboard view-dashboard-outline view-grid-outline vuejs wallet wallet-outline warehouse web webhook
    wechat window-restore wrench`,
  ph: `sign-out user-circle`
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
