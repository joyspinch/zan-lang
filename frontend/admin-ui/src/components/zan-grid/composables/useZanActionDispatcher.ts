import { defineAsyncComponent, type Ref } from 'vue';
import { resolveCrudActionUrl } from '@/service/protocol';
import { downloadUrlInPlace } from '@/utils/browser/download';
import type { OpenNaiveLayerOptions } from '../layer-helper';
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

type UnknownRecord = Record<string, unknown>;

function toRecord(value: unknown): UnknownRecord {
  return value && typeof value === 'object' ? (value as UnknownRecord) : {};
}

const GeneralForm = defineAsyncComponent(() => import('../forms/GeneralForm.vue'));
const ConfirmActionModal = defineAsyncComponent(() => import('../modals/ConfirmActionModal.vue'));
const DetailDrawer = defineAsyncComponent(() => import('../modals/DetailDrawer.vue'));
const IframeModal = defineAsyncComponent(() => import('../modals/IframeModal.vue'));
const SubTableModal = defineAsyncComponent(() => import('../modals/SubTableModal.vue'));
const PickerModal = defineAsyncComponent(() => import('../modals/PickerModal.vue'));

export interface UseZanActionDispatcherOptions {
  openNaiveLayer: (options: OpenNaiveLayerOptions) => unknown;
  getSelection: () => UnknownRecord[];
  getActiveApiObj: () => string;
  getCurrentApiRoot: () => string;
  replaceApiController: (apiObj: string, controllerName: string) => string;
  getContextParams: () => UnknownRecord;
  params: UnknownRecord;
  getPropTab: () => string;
  conf: {
    Local: boolean;
    innerKey: string;
    innerName: string;
    selectableWhen: RowSelectableRule | null;
  };
  columnConfigs: Ref<UnknownRecord[]>;
  leftPanel: Ref<LeftPanelSpec | null>;
  leftPanelSelectedValue: Ref<string | number | null>;
  refreshAfterAction: () => void;
  onSwitchTab?: (targetTab: string, nextParams: UnknownRecord) => void;
}

export function useZanActionDispatcher(options: UseZanActionDispatcherOptions) {
  const openActionLayer = (
    action: string,
    item: UnknownRecord = {},
    chooseRows: UnknownRecord[] = [],
    source: 'table' | 'panel' = 'table'
  ) => {
    const rawSelectedRows = chooseRows.length > 0 ? chooseRows : options.getSelection();
    const selectableRule = (item?.selectableWhen || options.conf.selectableWhen) as RowSelectableRule | null;
    const selectedRows = selectableRule
      ? rawSelectedRows.filter(row => matchesRowSelectableRule(row, selectableRule))
      : rawSelectedRows;
    const layerConfig = toRecord(item.LayerConfig || item.layerConfig);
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
        options.onSwitchTab?.(targetTab, { ...toRecord(item.payload), ...navParams });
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
        ...toRecord(item.payload)
      });
      downloadUrlInPlace(finalUrl);
      return;
    }

    if (mode === 'navigate') {
      const rawTarget = String(item.targetUrl || item.url || normalizeNavigateTarget(action || String(item.Action || ''))).trim();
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
      const modalTitle = rowLabel ? `${String(item.Name || '关联记录')} · ${rowLabel}` : String(item.Name || '关联记录');
      options.openNaiveLayer({
        title: modalTitle,
        component: SubTableModal,
        componentProps: {
          apiObj: nextApiObj,
          tableName: String(item.Name || ''),
          tableParams: navParams
        },
        area: [String(item.Width || item.width || '1080px'), String(item.Height || item.height || '660px')],
        maxmin: true,
        resize: true,
        shade: true,
        shadeClose: false,
        closeBtn: true,
        onErrorContext: {
          action: action || String(item.Action || 'Navigate'),
          nextApiObj,
          navParams
        }
      });
      return;
    }

    const normalizedAction = action || String(item.Action || 'Edit');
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
    const title = String(item.Name || normalizedAction);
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
      area: [String(layer.width), String(layer.height)],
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
