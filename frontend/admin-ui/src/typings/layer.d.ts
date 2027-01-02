import type { zanLayer } from '@/components/layer';

declare module '@vue/runtime-core' {
  interface ComponentCustomProperties {
    $LAYER: typeof zanLayer;
  }
}
