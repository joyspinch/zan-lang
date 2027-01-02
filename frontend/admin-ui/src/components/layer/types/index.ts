import type { AppContext, CSSProperties, VNodeTypes } from 'vue';

export type PropsContentType = string | VNodeTypes | (() => VNodeTypes);

export interface ImgListType {
  src: string;
  alt?: string;
  thumb?: string;
}

export interface LayerButtonOption {
  text: string;
  type?: 'primary' | 'default' | 'danger' | 'warm' | 'normal' | string;
  class?: string;
  style?: string | CSSProperties;
  disabled?: boolean;
  callback: (id: string, promptValue?: string) => void;
}

export interface LayerResizeOptions {
  width?: number | string;
  height?: number | string;
}

export interface InstallOptions {
  zIndex?: number;
}

export interface LayerProps {
  id?: string;
  modelValue?: boolean;
  type?: number | 'dialog' | 'page' | 'iframe' | 'loading' | 'drawer' | 'photos' | 'notifiy' | 'prompt' | string;
  title?: string | boolean | PropsContentType;
  titleStyle?: string | CSSProperties;
  content?: PropsContentType;
  isHtmlFragment?: boolean;
  offset?: string | string[];
  area?: string | string[];
  width?: number | string;
  height?: number | string;
  minWidth?: number | string;
  maxWidth?: number | string;
  minHeight?: number | string;
  maxHeight?: number | string;
  move?: boolean;
  maxmin?: boolean;
  resize?: boolean;
  shade?: boolean;
  shadeClose?: boolean;
  shadeOpacity?: string;
  shadeStyle?: string | CSSProperties;
  closeBtn?: string | boolean;
  btn?: LayerButtonOption[];
  btnAlign?: 'l' | 'c' | 'r' | string;
  contentClass?: string;
  layerClasses?: string | string[] | Record<string, boolean>;
  anim?: number;
  isOutAnim?: boolean;
  imgList?: ImgListType[];
  startIndex?: number;
  animDuration?: string;
  moveOut?: boolean;
  teleport?: string;
  teleportDisabled?: boolean;
  lastPosition?: boolean;
  time?: number;
  load?: number;
  icon?: number | string;
  zIndex?: number;
  yesText?: string;
  yes?: (id: string, value?: string) => void;
  formType?: 0 | 1 | 2 | 'text' | 'password' | 'textarea';
  value?: string;
  maxLength?: number;
  placeholder?: string;
  footer?: PropsContentType;
  footerStyle?: string | CSSProperties;
  isMessage?: boolean;
  isFunction?: boolean;
  appContext?: AppContext | null;
  internalDestroy?: () => void;
  success?: (id: string) => void;
  end?: (id: string) => void;
  beforeClose?: (id: string) => boolean | void;
  close?: (id: string) => void;
  min?: (id: string) => void;
  full?: (id: string) => void;
  revert?: (id: string) => void;
  moveStart?: (id: string) => void;
  moving?: (id: string, pos: { top: string; left: string }) => void;
  moveEnd?: (id: string, options: { left: string; top: string; isMin: boolean; isMax: boolean }) => [string, string] | void;
  resizeStart?: (id: string) => void;
  resizing?: (id: string, size: { width: string; height: string }) => void;
  resizeEnd?: (id: string, options: { width: string; height: string }) => [string, string] | void;
}
