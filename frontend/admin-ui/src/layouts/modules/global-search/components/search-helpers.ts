export interface RemoteSearchHit {
  module: string;
  group: string;
  title: string;
  link: string;
}

export interface SearchableMenuItem {
  routePath: string;
  label: string;
  i18nKey?: string | null;
}

export type SearchEntry<TMenu extends SearchableMenuItem = SearchableMenuItem> =
  | { kind: 'menu'; id: string; menu: TMenu }
  | { kind: 'remote'; id: string; hit: RemoteSearchHit };

const SAFE_SEARCH_LINK_RE = /^(?:\/(?!\/)|https?:\/\/)/i;

export function isSafeSearchLink(link: string): boolean {
  return SAFE_SEARCH_LINK_RE.test(link);
}

export function filterSearchMenus<TMenu extends SearchableMenuItem>(
  menus: readonly TMenu[],
  keyword: string,
  resolveTitle: (menu: TMenu) => string
): TMenu[] {
  const lower = keyword.trim().toLocaleLowerCase();
  if (!lower) return [];
  return menus.filter(menu => {
    const title = resolveTitle(menu).toLocaleLowerCase();
    return title.includes(lower) || menu.routePath.toLocaleLowerCase().includes(lower);
  });
}

export function normalizeRemoteSearchHits(data: unknown): RemoteSearchHit[] {
  const dataRecord = data && typeof data === 'object' ? (data as Record<string, unknown>) : null;
  const rawItems: unknown[] = Array.isArray(dataRecord?.items)
    ? dataRecord.items
    : Array.isArray(data)
      ? data
      : [];

  return rawItems
    .map(raw => {
      const it = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
      return {
        module: String(it.module || ''),
        group: String(it.group || '业务'),
        title: String(it.title || '').trim(),
        link: String(it.link || '').trim()
      };
    })
    .filter(it => Boolean(it.title) && isSafeSearchLink(it.link));
}

export function buildSearchEntries<TMenu extends SearchableMenuItem>(
  menus: readonly TMenu[],
  remoteHits: readonly RemoteSearchHit[]
): SearchEntry<TMenu>[] {
  const list: SearchEntry<TMenu>[] = menus.map(menu => ({
    kind: 'menu',
    id: `menu:${menu.routePath}`,
    menu
  }));
  remoteHits.forEach((hit, idx) => {
    list.push({
      kind: 'remote',
      id: `remote:${hit.module}:${hit.link}:${idx}`,
      hit
    });
  });
  return list;
}

export function stepSearchActiveIndex(current: number, length: number, direction: -1 | 1): number {
  if (length <= 0) return -1;
  if (direction === -1) {
    return current <= 0 ? length - 1 : current - 1;
  }
  return current >= length - 1 ? 0 : current + 1;
}
