import assert from 'node:assert/strict';
import test from 'node:test';
import {
  findTabByRouteName,
  getAllTabs,
  getFixedTabIds,
  getFixedTabs,
  reorderFixedTabs
} from './tab-helpers.ts';

function makeTab(id: string, routeKey: string, extra: Partial<App.Global.Tab> = {}): App.Global.Tab {
  return {
    id,
    label: id,
    routeKey: routeKey as any,
    routePath: `/${routeKey}` as any,
    fullPath: `/${routeKey}`,
    ...extra
  };
}

test('getAllTabs returns empty without homeTab and orders home, sorted fixed, and remaining tabs', () => {
  assert.deepEqual(getAllTabs([makeTab('a', 'a')]), []);

  const home = makeTab('home', 'home', { newLabel: '首页' });
  const f2 = makeTab('f2', 'f2', { fixedIndex: 2, oldLabel: '旧固定2' });
  const f0 = makeTab('f0', 'f0', { fixedIndex: 0 });
  const r1 = makeTab('r1', 'r1');
  const dupHome = makeTab('home', 'home');

  const ordered = getAllTabs([r1, f2, dupHome, f0], home);
  assert.deepEqual(
    ordered.map(t => t.id),
    ['home', 'f0', 'f2', 'r1']
  );
  assert.equal(ordered[0].label, '首页');
  assert.equal(ordered[2].label, '旧固定2');
});

test('getFixedTabs, getFixedTabIds, reorderFixedTabs, and findTabByRouteName operate accurately', () => {
  const tabs = [
    makeTab('a', 'route_a', { fixedIndex: 3 }),
    makeTab('b', 'route_b'),
    makeTab('c', 'route_c', { fixedIndex: 0 })
  ];
  assert.deepEqual(
    getFixedTabs(tabs).map(t => t.id),
    ['a', 'c']
  );
  assert.deepEqual(getFixedTabIds(tabs), ['a', 'c']);

  reorderFixedTabs(tabs);
  assert.equal(tabs[0].fixedIndex, 0);
  assert.equal(tabs[1].fixedIndex, undefined);
  assert.equal(tabs[2].fixedIndex, 1);

  assert.equal(findTabByRouteName('route_b' as any, tabs)?.id, 'b');
  assert.equal(findTabByRouteName('missing' as any, tabs), undefined);
});
