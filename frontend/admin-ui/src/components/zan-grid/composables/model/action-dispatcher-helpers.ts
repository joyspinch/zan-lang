import { NAVIGATE_ACTION_PREFIX } from './context-menu-helpers';
import type { LeftPanelSpec } from '../../protocol/protocol-normalizer';

export type ShellActionMode =
  | 'confirm'
  | 'detail'
  | 'iframe'
  | 'navigate'
  | 'picker'
  | 'download'
  | 'switchtab'
  | 'form';

const EXPLICIT_MODES = new Set<ShellActionMode>([
  'confirm',
  'detail',
  'iframe',
  'navigate',
  'picker',
  'download',
  'switchtab',
  'form'
]);

type UnknownRecord = Record<string, unknown>;

export function resolveActionMode(action: string, item: UnknownRecord = {}): ShellActionMode {
  const explicitMode = String(item?.mode || item?.Mode || '').trim().toLowerCase() as ShellActionMode;
  if (EXPLICIT_MODES.has(explicitMode)) {
    return explicitMode;
  }

  const normalizedAction = String(action || item?.Action || '').trim().toLowerCase();
  if (normalizedAction.startsWith(NAVIGATE_ACTION_PREFIX)) return 'navigate';
  if (normalizedAction === 'switchtab') return 'switchtab';
  if (
    normalizedAction === 'delete' ||
    normalizedAction === 'deleteform' ||
    normalizedAction === 'confirm' ||
    normalizedAction === 'batchconfirm'
  ) {
    return 'confirm';
  }
  if (normalizedAction === 'detail' || normalizedAction === 'detailform' || normalizedAction === 'view') {
    return 'detail';
  }
  if (normalizedAction === 'iframe') return 'iframe';
  if (normalizedAction === 'picker') return 'picker';
  if (normalizedAction === 'download') return 'download';
  return 'form';
}

export function buildActionDownloadUrl(baseUrl: string, params: UnknownRecord): string {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && String(v).trim() !== '') {
      query.set(k, String(v));
    }
  });
  const qs = query.toString();
  if (!qs) return baseUrl;
  return `${baseUrl}${baseUrl.includes('?') ? '&' : '?'}${qs}`;
}

export function buildLeftPanelEffectiveItem(
  item: UnknownRecord,
  leftPanel: LeftPanelSpec | null,
  selectedValue: string | number | null,
  source: 'table' | 'panel'
): UnknownRecord {
  if (!leftPanel || selectedValue === null || selectedValue === '' || source !== 'table') {
    return item;
  }
  return {
    ...item,
    payload: {
      ...(leftPanel.paramField ? { [leftPanel.paramField]: selectedValue } : {}),
      ...(leftPanel.defaultPayloadField ? { [leftPanel.defaultPayloadField]: selectedValue } : {}),
      deptId: selectedValue,
      ...(item?.payload && typeof item.payload === 'object' ? (item.payload as UnknownRecord) : {})
    }
  };
}

export interface ActionLayerDefaults {
  width: string | number;
  height: string | number;
  maxmin: boolean;
  resize: boolean;
  shade: boolean;
  shadeClose: boolean;
  anim: number;
  move: boolean;
  offset: string | string[] | undefined;
  closeBtn: boolean;
}

export function resolveActionLayerDefaults(
  mode: ShellActionMode,
  item: UnknownRecord = {},
  layerConfig: UnknownRecord = {}
): ActionLayerDefaults {
  const defaultWidth =
    mode === 'confirm' ? '520px' : mode === 'iframe' ? '960px' : mode === 'picker' ? '860px' : '760px';
  const defaultHeight = mode === 'iframe' ? '640px' : mode === 'picker' ? '620px' : 'auto';
  const rawWidth = item.Width || item.width || layerConfig.width || layerConfig.Width || defaultWidth;
  const rawHeight = item.Height || item.height || layerConfig.height || layerConfig.Height || defaultHeight;
  const width = typeof rawWidth === 'number' || typeof rawWidth === 'string' ? rawWidth : defaultWidth;
  const height = typeof rawHeight === 'number' || typeof rawHeight === 'string' ? rawHeight : defaultHeight;
  const maxmin =
    layerConfig.maxmin !== undefined
      ? Boolean(layerConfig.maxmin)
      : layerConfig.Maxmin !== undefined
        ? Boolean(layerConfig.Maxmin)
        : mode !== 'confirm';
  const rawAnim = layerConfig.anim ?? layerConfig.Anim ?? 5;
  const anim = typeof rawAnim === 'number' ? rawAnim : Number(rawAnim) || 5;
  const rawOffset = layerConfig.offset ?? layerConfig.Offset;
  const offset =
    typeof rawOffset === 'string' || Array.isArray(rawOffset)
      ? (rawOffset as string | string[])
      : undefined;

  return {
    width,
    height,
    maxmin,
    resize: layerConfig.resize !== false && layerConfig.Resize !== false,
    shade: layerConfig.shade !== false && layerConfig.Shade !== false,
    shadeClose: layerConfig.shadeClose === true || layerConfig.ShadeClose === true,
    anim,
    move: !(layerConfig.fixed === true || layerConfig.Fixed === true),
    offset,
    closeBtn: layerConfig.showCloseButton !== false && layerConfig.ShowCloseButton !== false
  };
}
