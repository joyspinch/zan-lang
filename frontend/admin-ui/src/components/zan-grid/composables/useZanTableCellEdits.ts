import { computed, shallowRef, type Ref, type ShallowRef } from 'vue';
import type { ColumnDef, GridApi } from '@/components/zan-grid/grid';
import { fieldAsync } from '@/service/api/common';
import { changedFields, createCellSaves } from '../table-core/cell-edits';
import { collectInferredColumnTypes, resolveRowKey } from './model/table-cell-edits-helpers';

export { resolveRowKey };

type UnknownRecord = Record<string, unknown>;

export interface UseZanTableCellEditsOptions {
  gridRef: Ref<GridApi | null>;
  rows: ShallowRef<UnknownRecord[]>;
  columnConfigs: Ref<UnknownRecord[]>;
  conf: { innerKey: string; Local: boolean };
  params: UnknownRecord;
  getApiObj: () => string;
  getUserId: () => number;
  getTenantId: () => number;
  getContextRevision: () => number;
  isUnmounted: () => boolean;
}

export function useZanTableCellEdits(options: UseZanTableCellEditsOptions) {
  const inferredColumnTypes = shallowRef<Record<string, ColumnDef['type']>>({});

  const gridRowId = computed(() => {
    const key = options.conf.innerKey;
    return (row: UnknownRecord) => resolveRowKey(row, key);
  });
  const getRowId = (row: UnknownRecord) => gridRowId.value(row);

  const updateInferredColumnTypes = (list: UnknownRecord[]) => {
    const next = collectInferredColumnTypes(list, options.columnConfigs.value, inferredColumnTypes.value);
    if (next) {
      inferredColumnTypes.value = next;
    }
  };

  // updateRow synchronously emits a new snapshot. A local patch must never submit that snapshot again.
  let patchingCell = false;
  function patchCell(id: string | number, field: string, value: unknown) {
    patchingCell = true;
    try {
      options.gridRef.value?.updateRow(id, { [field]: value });
    } finally {
      patchingCell = false;
    }
  }

  const cellSaves = createCellSaves(patchCell);

  function saveCell(row: UnknownRecord, field: string, previous: unknown, value: unknown, notify = false) {
    const api = options.getApiObj();
    const revision = options.getContextRevision();
    const tenant = options.getTenantId();
    const user = options.getUserId();
    const sameContext = () =>
      revision === options.getContextRevision() &&
      tenant === options.getTenantId() &&
      user === options.getUserId();
    const local = options.conf.Local;
    const payload = { data: row, field, value, tab: options.params.tab };
    return cellSaves.save(getRowId(row), field, previous, value, async () => {
      if (!sameContext()) return false;
      const res = await fieldAsync(local, api, payload);
      // The request service already displays the server error.
      if (!res.error && notify && !options.isUnmounted() && sameContext()) {
        window.$message?.success('修改成功');
      }
      return !res.error;
    });
  }

  function handleSwitchChange(row: UnknownRecord, field: string, value: number) {
    const previous = row[field];
    patchCell(getRowId(row), field, value);
    return saveCell(row, field, previous, value, true);
  }

  function handleRowsUpdate(nextRows: UnknownRecord[]) {
    const before = options.rows.value;
    options.rows.value = nextRows;
    if (patchingCell) return;
    updateInferredColumnTypes(nextRows);
    for (const change of changedFields(before, nextRows, getRowId)) {
      void saveCell(change.row, change.field, change.previous, change.value);
    }
  }

  const detachCellSaves = () => cellSaves.detach();
  const clearInferredColumnTypes = () => {
    inferredColumnTypes.value = {};
  };

  return {
    inferredColumnTypes,
    gridRowId,
    getRowId,
    updateInferredColumnTypes,
    handleSwitchChange,
    handleRowsUpdate,
    detachCellSaves,
    clearInferredColumnTypes
  };
}
