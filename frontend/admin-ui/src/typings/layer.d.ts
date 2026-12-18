import type { zanLayer } from 'zan-layer';

declare module '@vue/runtime-core' {
  interface ComponentCustomProperties {
    $LAYER: typeof zanLayer;
  }
}
