import { defineAsyncComponent, type Ref } from 'vue';
import { resolveCrudActionUrl } from '@/service/protocol';
import { downloadUrlInPlace } from '@/utils/download';
import {
  matchesRowSelectableRule,
  type LeftPanelSpec,
  type RowSelectableRule
} from '../protocol-normalizer';
import {
  NAVIGATE_ACTION_PREFIX,
  buildNavigateParams,
  normalizeNavigateTarget,
  resolveServerMenuRowRequirement
} from './useZanContextMenu';

const GeneralForm = defineAsyncComponent(() => import('../forms/GeneralForm.vue'));
const ConfirmActionModal = defineAsyncComponent(() => import('../forms/ConfirmActionModal.vue'));
const DetailDrawer = defineAsyncComponent(() => import('../forms/DetailDrawer.vue'));
const IframeModal = defineAsyncComponent(() => import('../forms/IframeModal.vue'));
const SubTableModal = defineAsyncComponent(() => import('../forms/SubTableModal.vue'));
const PickerModal = defineAsyncComponent(() => import('../forms/PickerModal.vue'));

export type ShellActionMode = 'confirm' | 'detail' | 'iframe' | 'navigate' | 'picker' | 'download' | 'switchtab' | 'form';

export interface UseZanActionDispatcherOptions {
  openNaiveLayer: (options: any) => any;
  getSelection: () => any[];
  getActiveApiObj: () => string;
  getCurrentApiRoot: () => string;
  replaceApiController: (apiObj: string, controllerName: string) => string;
  getContextParams: () => Record<string, any>;
  params: Record<string, any>;
  getPropTab: () => string;
  conf: {
    Local: boolean;
    innerKey: string;
    innerName: string;
    selectableWhen: RowSelectableRule | null;
  };
  columnConfigs: Ref<any[]>;
  leftPanel: Ref<LeftPanelSpec | null>;
  leftPanelSelectedValue: Ref<string | number | null>;
  refreshLeftPanel: () => void;
  refreshTable: () => void;
  onSwitchTab?: (targetTab: string, nextParams: Record<string, any>) => void;
}

export function resolveActionMode(action: string, item: any = {}): ShellActionMode {
  const explicitMode = String(item?.mode || item?.Mode || '').trim().toLowerCase();
  if (
    explicitMode === 'confirm' ||
    explicitMode === 'detail' ||
    explicitMode === 'iframe' ||
    explicitMode === 'navigate' ||
    explicitMode === 'picker' ||
    explicitMode === 'download' ||
    explicitMode === 'switchtab' ||
    explicitMode === 'form'
  ) {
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

export function useZanActionDispatcher(options: UseZanActionDispatcherOptions) {
  const openActionLayer = (action: string, item: any = {}, chooseRows: any[] = [], onAfterRefresh?: () => void) => {
    const rawSelectedRows = chooseRows.length > 0 ? chooseRows : options.getSelection();
    const selectableRule = (item?.selectableWhen || options.conf.selectableWhen) as RowSelectableRule | null;
    const selectedRows = selectableRule
      ? rawSelectedRows.filter(row => matchesRowSelectableRule(row, selectableRule))
      : rawSelectedRows;
    const layerConfig = item.LayerConfig || item.layerConfig || {};
    const mode = resolveActionMode(action, item);
    const needRow =
      item.needRow === true ||
      item.NeedRow === true ||
      resolveServerMenuRowRequirement(item) ||
      layerConfig.NeedRow === true ||
      layerConfig.needRow === true;

    if (needRow && rawSelectedRows.length === 0) {
      window.$message?.warning('请先选择数据');
      return;
    }
    if (needRow && selectedRows.length === 0) {
      window.$message?.warning('当前勾选的记录均不满足该操作条件');
      return;
    }
    if (selectableRule && rawSelectedRows.length > selectedRows.length) {
      window.$message?.info(`已自动过滤 ${rawSelectedRows.length - selectedRows.length} 条不可操作记录`);
    }

    if (mode === 'switchtab') {
      const targetTab = String(item.targetTab || item.tab || '').trim();
      const navParams =
        item.argsTemplate || item.paramsMap
          ? buildNavigateParams(item, selectedRows)
          : {};
      if (targetTab) {
        options.onSwitchTab?.(targetTab, { ...(item.payload || {}), ...navParams });
      }
      return;
    }

    if (mode === 'download') {
      const rawTarget = String(item.actionUrl || item.url || '').trim();
      if (!rawTarget) return;
      const baseUrl = resolveCrudActionUrl(options.getActiveApiObj(), rawTarget);
      const navParams = item.argsTemplate ? buildNavigateParams(item, selectedRows) : {};
      const query = new URLSearchParams();
      Object.entries({ ...options.getContextParams(), ...options.params, ...navParams, ...(item.payload || {}) }).forEach(([k, v]) => {
        if (v !== undefined && v !== null && String(v).trim() !== '') {
          query.set(k, String(v));
        }
      });
      const finalUrl = query.toString() ? `${baseUrl}${baseUrl.includes('?') ? '&' : '?'}${query.toString()}` : baseUrl;
      downloadUrlInPlace(finalUrl);
      return;
    }

    if (mode === 'navigate') {
      const rawTarget = String(item.targetUrl || item.url || normalizeNavigateTarget(action || item.Action || '')).trim();
      const nextApiObj = rawTarget.startsWith('/')
        ? rawTarget
        : rawTarget.startsWith('../')
          ? options.replaceApiController(options.getCurrentApiRoot(), rawTarget.slice(3))
          : resolveCrudActionUrl(options.getCurrentApiRoot(), rawTarget);
      if (!nextApiObj) {
        window.$message?.warning('无法识别目标列表');
        return;
      }
      const navParams = buildNavigateParams(item, selectedRows);
      const primaryRow = selectedRows[0];
      const rowLabel = primaryRow
        ? String(primaryRow.name || primaryRow.title || primaryRow.username || primaryRow.label || '').trim()
        : '';
      const modalTitle = rowLabel ? `${item.Name || '关联记录'} · ${rowLabel}` : String(item.Name || '关联记录');
      options.openNaiveLayer({
        title: modalTitle,
        component: SubTableModal,
        componentProps: {
          apiObj: nextApiObj,
          tableName: String(item.Name || ''),
          tableParams: navParams
        },
        area: [item.Width || item.width || '1080px', item.Height || item.height || '660px'],
        maxmin: true,
        resize: true,
        shade: true,
        shadeClose: false,
        closeBtn: true,
        onErrorContext: {
          action: action || item.Action || 'Navigate',
          nextApiObj,
          navParams
        }
      });
      return;
    }

    const normalizedAction = action || item.Action || 'Edit';
    const effectiveItem =
      options.leftPanel.value &&
      options.leftPanelSelectedValue.value !== null &&
      options.leftPanelSelectedValue.value !== '' &&
      !onAfterRefresh
        ? {
            ...item,
            payload: {
              ...(options.leftPanel.value.paramField
                ? { [options.leftPanel.value.paramField]: options.leftPanelSelectedValue.value }
                : {}),
              ...(options.leftPanel.value.defaultPayloadField
                ? { [options.leftPanel.value.defaultPayloadField]: options.leftPanelSelectedValue.value }
                : {}),
              deptId: options.leftPanelSelectedValue.value,
              ...(item.payload && typeof item.payload === 'object' ? item.payload : {})
            }
          }
        : item;

    const component =
      mode === 'confirm'
        ? ConfirmActionModal
        : mode === 'detail'
          ? DetailDrawer
          : mode === 'iframe'
            ? IframeModal
            : mode === 'picker'
              ? PickerModal
              : GeneralForm;
    const title = item.Name || normalizedAction;
    const defaultWidth =
      mode === 'confirm' ? '520px' : mode === 'iframe' ? '960px' : mode === 'picker' ? '860px' : '760px';
    const defaultHeight = mode === 'iframe' ? '640px' : mode === 'picker' ? '620px' : 'auto';
    const width = item.Width || item.width || layerConfig.width || layerConfig.Width || defaultWidth;
    const height = item.Height || item.height || layerConfig.height || layerConfig.Height || defaultHeight;
    const allowMaxMin =
      layerConfig.maxmin !== undefined
        ? Boolean(layerConfig.maxmin)
        : layerConfig.Maxmin !== undefined
          ? Boolean(layerConfig.Maxmin)
          : mode !== 'confirm';

    options.openNaiveLayer({
      title,
      component,
      componentProps: {
        store: normalizedAction,
        apiObj: options.getActiveApiObj(),
        local: options.conf.Local,
        params: options.params,
        tab: String(options.params.tab || options.getPropTab() || ''),
        item: effectiveItem,
        innerKey: options.conf.innerKey,
        innerName: options.conf.innerName,
        columns: options.columnConfigs.value,
        chooseRow: mode === 'picker' && !needRow ? [] : selectedRows,
        data: effectiveItem,
        onRefresh: () => {
          if (onAfterRefresh) {
            onAfterRefresh();
          } else {
            if (options.leftPanel.value) {
              options.refreshLeftPanel();
            }
            options.refreshTable();
          }
        }
      },
      area: [width, height],
      maxmin: allowMaxMin,
      resize: layerConfig.resize !== false && layerConfig.Resize !== false,
      shade: layerConfig.shade !== false && layerConfig.Shade !== false,
      shadeClose: layerConfig.shadeClose === true || layerConfig.ShadeClose === true,
      anim: layerConfig.anim ?? layerConfig.Anim ?? 5,
      move: !(layerConfig.fixed === true || layerConfig.Fixed === true),
      offset: layerConfig.offset || layerConfig.Offset,
      closeBtn: layerConfig.showCloseButton !== false && layerConfig.ShowCloseButton !== false,
      onErrorContext: {
        action: normalizedAction,
        item: effectiveItem,
        chooseRow: selectedRows
      }
    });
  };

  return {
    openActionLayer
  };
}
