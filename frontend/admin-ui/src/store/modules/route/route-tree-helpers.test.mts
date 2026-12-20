import assert from 'node:assert/strict';
import test from 'node:test';
import {
  filterAuthRoutesByRoles,
  getSelectedMenuKeyPathByKey,
  isRouteExistByRouteName,
  sortRoutesByOrder,
  transformMenuToSearchMenus
} from './route-tree-helpers.ts';

test('filterAuthRoutesByRoles keeps open routes, filters restricted ones, and drops emptied parents', () => {
  const routes = [
    { name: 'public', path: '/public', meta: { title: 'Public' } },
    {
      name: 'admin',
      path: '/admin',
      meta: { title: 'Admin' },
      children: [{ name: 'admin_users', path: '/admin/users', meta: { title: 'Users', roles: ['R_ADMIN'] } }]
    },
    {
      name: 'mixed',
      path: '/mixed',
      meta: { title: 'Mixed' },
      children: [
        { name: 'mixed_user', path: '/mixed/user', meta: { title: 'User', roles: ['R_USER'] } },
        { name: 'mixed_admin', path: '/mixed/admin', meta: { title: 'Admin', roles: ['R_ADMIN'] } }
      ]
    }
  ] as any[];

  const userRoutes = filterAuthRoutesByRoles(routes, ['R_USER']);
  assert.deepEqual(
    userRoutes.map(r => r.name),
    ['public', 'mixed']
  );
  assert.deepEqual(
    userRoutes[1].children?.map(c => c.name),
    ['mixed_user']
  );
});

test('sortRoutesByOrder sorts parent and child routes ascending by meta.order', () => {
  const routes = [
    {
      name: 'b',
      path: '/b',
      meta: { title: 'B', order: 2 },
      children: [
        { name: 'b2', path: '/b/2', meta: { title: 'B2', order: 20 } },
        { name: 'b1', path: '/b/1', meta: { title: 'B1', order: 5 } }
      ]
    },
    { name: 'a', path: '/a', meta: { title: 'A', order: 1 } }
  ] as any[];

  sortRoutesByOrder(routes);
  assert.deepEqual(
    routes.map(r => r.name),
    ['a', 'b']
  );
  assert.deepEqual(
    routes[1].children?.map(c => c.name),
    ['b1', 'b2']
  );
});

test('isRouteExistByRouteName checks nested route trees', () => {
  const routes = [
    {
      name: 'home',
      path: '/home',
      children: [{ name: 'home_sub', path: '/home/sub' }]
    }
  ] as any[];
  assert.equal(isRouteExistByRouteName('home' as any, routes), true);
  assert.equal(isRouteExistByRouteName('home_sub' as any, routes), true);
  assert.equal(isRouteExistByRouteName('missing' as any, routes), false);
});

test('getSelectedMenuKeyPathByKey and transformMenuToSearchMenus traverse nested menus', () => {
  const menus = [
    { key: 'dashboard', label: 'Dashboard' },
    {
      key: 'system',
      label: 'System',
      children: [
        { key: 'system_user', label: 'Users' },
        { key: 'system_role', label: 'Roles' }
      ]
    }
  ] as any[];

  assert.deepEqual(getSelectedMenuKeyPathByKey('system_role', menus), ['system', 'system_role']);
  assert.deepEqual(getSelectedMenuKeyPathByKey('missing', menus), []);
  assert.deepEqual(
    transformMenuToSearchMenus(menus).map(m => m.key),
    ['dashboard', 'system_user', 'system_role']
  );
});
