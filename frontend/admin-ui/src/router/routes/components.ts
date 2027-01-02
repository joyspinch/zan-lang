import type { RouteComponent } from 'vue-router';
import BaseLayout from '@/layouts/base-layout/index.vue';
import BlankLayout from '@/layouts/blank-layout/index.vue';
import type { ZanComponentLoader, ZanLayoutKey } from './zan-routes';

export const zanLayouts: Record<ZanLayoutKey, RouteComponent> = {
  base: BaseLayout,
  blank: BlankLayout
};

export const zanViews: Record<string, ZanComponentLoader> = {
  '403': () => import('@/views/_builtin/403/index.vue'),
  '404': () => import('@/views/_builtin/404/index.vue'),
  '500': () => import('@/views/_builtin/500/index.vue'),
  login: () => import('@/views/_builtin/login/index.vue'),
  home: () => import('@/views/home/index.vue'),
  vlist: () => import('@/views/vlist/index.vue')
};
