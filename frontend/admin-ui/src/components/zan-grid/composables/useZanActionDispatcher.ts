import { defineAsyncComponent, type Ref } from 'vue';
import { resolveCrudActionUrl } from '@/service/protocol';
import { downloadUrlInPlace } from '@/utils/browser/download';
import {
  matchesRowSelectableRule,
  type LeftPanelSpec,
  type RowSelectableRule
} from '../protocol/protocol-normalizer';
import {
  buildActionDownloadUrl,
  buildLeftPanelEffectiveItem,
  resolveActionLayerDefaults,
  resolveActionMode,
  type ShellActionMode
} from './model/action-dispatcher-helpers';
import {
  buildNavigateParams,
  normalizeNavigateTarget,
  resolveServerMenuRowRequirement
} from './useZanContextMenu';

export { resolveActionMode, type ShellActionMode };

const GeneralForm = defineAsyncComponent(() => import('../forms/GeneralForm.vue'));
const ConfirmActionModal = defineAsyncComponent(() => import('../modals/ConfirmActionModal.vue'));
const DetailDrawer = defineAsyncComponent(() => import('../modals/DetailDrawer.vue'));
const IframeModal = defineAsyncComponent(() => import('../modals/IframeModal.vue'));
const SubTableModal = defineAsyncComponent(() => import('../modals/SubTableModal.vue'));
const PickerModal = defineAsyncComponent(() => import('../modals/PickerModal.vue'));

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
  refreshAfterAction: () => void;
  onSwitchTab?: (targetTab: string, nextParams: Record<string, any>) => void;
}

export function useZanActionDispatcher(options: UseZanActionDispatcherOptions) {
  const openActionLayer = (action: string, item: any = {}, chooseRows: any[] = [], source: 'table' | 'panel' = 'table') => {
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
      const finalUrl = buildActionDownloadUrl(baseUrl, {
        ...options.getContextParams(),
        ...options.params,
        ...navParams,
        ...(item.payload || {})
      });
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
    const effectiveItem = buildLeftPanelEffectiveItem(
      item,
      options.leftPanel.value,
      options.leftPanelSelectedValue.value,
      source
    );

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
    const layer = resolveActionLayerDefaults(mode, item, layerConfig);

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
        onRefresh: options.refreshAfterAction
      },
      area: [layer.width, layer.height],
      maxmin: layer.maxmin,
      resize: layer.resize,
      shade: layer.shade,
      shadeClose: layer.shadeClose,
      anim: layer.anim,
      move: layer.move,
      offset: layer.offset,
      closeBtn: layer.closeBtn,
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
