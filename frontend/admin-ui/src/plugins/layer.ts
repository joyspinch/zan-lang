import type { App } from 'vue';
import ZanLayerPlugin, { zanLayer as layer } from '@/components/layer';

const installedApps = new WeakSet<App>();

export function setupLayer(app: App) {
  if (installedApps.has(app)) return;
  installedApps.add(app);
  app.use(ZanLayerPlugin);
  app.config.globalProperties.$LAYER = layer;
  app.provide('$LAYER', layer);
}

export { layer };
