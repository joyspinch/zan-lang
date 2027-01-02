import type { AsyncComponentLoader, Component } from 'vue';

export type PageTypeKind = 'table' | 'page';

export type CanonicalPageType =
  | 'table'
  | 'bi'
  | 'form'
  | 'media'
  | 'dashboard'
  | 'wiki'
  | 'coder'
  | 'apidocs'
  | 'workflow';

export interface PageTypeDescriptor {
  canonical: CanonicalPageType;
  kind: PageTypeKind;
  aliases: readonly string[];
  loader: AsyncComponentLoader;
}

export const PAGE_TYPE_DESCRIPTORS: readonly PageTypeDescriptor[] = [
  {
    canonical: 'table',
    kind: 'table',
    aliases: ['table', 'crud', 'vlist'],
    loader: () => import('../ZanTable.vue')
  },
  {
    canonical: 'bi',
    kind: 'page',
    aliases: ['bi'],
    loader: () => import('../pages/BiDashboardPage.vue')
  },
  {
    canonical: 'form',
    kind: 'page',
    aliases: ['form'],
    loader: () => import('../pages/DynamicFormPage.vue')
  },
  {
    canonical: 'media',
    kind: 'page',
    aliases: ['media'],
    loader: () => import('../pages/MediaGalleryPage.vue')
  },
  {
    canonical: 'dashboard',
    kind: 'page',
    aliases: ['dashboard'],
    loader: () => import('../pages/DynamicDashboardPage.vue')
  },
  {
    canonical: 'wiki',
    kind: 'page',
    aliases: ['wiki'],
    loader: () => import('../pages/WikiSpacePage.vue')
  },
  {
    canonical: 'coder',
    kind: 'page',
    aliases: ['coder'],
    loader: () => import('../pages/CoderWorkbenchPage.vue')
  },
  {
    canonical: 'apidocs',
    kind: 'page',
    aliases: ['apidocs'],
    loader: () => import('../pages/ApiDocsPage.vue')
  },
  {
    canonical: 'workflow',
    kind: 'page',
    aliases: ['workflow', 'canvas'],
    loader: () => import('../pages/WorkflowCanvasPage.vue')
  }
];

const descriptorByAlias = new Map<string, PageTypeDescriptor>();
for (const desc of PAGE_TYPE_DESCRIPTORS) {
  for (const alias of desc.aliases) {
    descriptorByAlias.set(alias, desc);
  }
}

export interface ResolvedPageType<TComponent = Component> {
  canonical: CanonicalPageType;
  kind: PageTypeKind;
  component: TComponent;
}

/** 从页面配置对象中提取并标准化 PageType，缺省回退为 'table'。 */
export function normalizePageType(conf: Record<string, unknown> | null | undefined): string {
  const raw = conf?.PageType ?? conf?.pageType ?? 'table';
  return String(raw || 'table').trim().toLowerCase() || 'table';
}

/** 根据标准化后的 pageType 查找注册表描述符（纯元数据，不触发异步组件加载）。 */
export function resolvePageTypeDescriptor(pageType: string): PageTypeDescriptor | null {
  const key = String(pageType || '').trim().toLowerCase();
  if (!key) return null;
  return descriptorByAlias.get(key) ?? null;
}

/** 返回已注册的全部 PageType 别名列表。 */
export function listRegisteredPageTypes(): string[] {
  return Array.from(descriptorByAlias.keys());
}

/** 创建带单例缓存的 PageType 异步组件解析器（注入 Vue defineAsyncComponent 或测试替身）。 */
export function createPageTypeResolver<TComponent = Component>(
  defineAsync: (loader: AsyncComponentLoader) => TComponent
) {
  const cache = new Map<CanonicalPageType, TComponent>();
  return function resolvePageTypeComponent(pageType: string): ResolvedPageType<TComponent> | null {
    const desc = resolvePageTypeDescriptor(pageType);
    if (!desc) return null;
    let component = cache.get(desc.canonical);
    if (!component) {
      component = defineAsync(desc.loader);
      cache.set(desc.canonical, component);
    }
    return {
      canonical: desc.canonical,
      kind: desc.kind,
      component
    };
  };
}
