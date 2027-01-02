import { h } from 'vue';
import SvgIcon from '@/components/custom/svg-icon.vue';

interface IconConfig {
  icon?: string;
  localIcon?: string;
  color?: string;
  fontSize?: number;
}

export function useSvgIcon() {
  function SvgIconVNode(config: IconConfig) {
    const { color, fontSize, icon, localIcon } = config;
    const style: Record<string, string> = {};

    if (color) {
      style.color = color;
    }
    if (fontSize) {
      style.fontSize = `${fontSize}px`;
    }

    if (!icon && !localIcon) {
      return undefined;
    }

    return () => h(SvgIcon, { icon, localIcon, style });
  }

  return {
    SvgIconVNode
  };
}
