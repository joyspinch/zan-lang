import { computed, shallowRef, type Ref, type ShallowRef } from 'vue';
import type { ColumnDef, GridApi } from 'zan-grid';
import { fieldAsync } from '@/service/api/common';
import { changedFields, createCellSaves } from '../cell-edits';
import { inferColumnValueTypeFromSample } from '../column-helpers';

const fallbackRowIds = new WeakMap<object, string>();
let nextFallbackRowId = 1;

export function resolveRowKey(row: any, key: string): string | number {
  const rowId = row?.[key] ?? row?.id ?? row?.ID;
  if (rowId !== undefined && rowId !== null && rowId !== '') return rowId;
  if (row && typeof row === 'object') {
    let assigned = fallbackRowIds.get(row);
    if (!assigned) {
      assigned = `__row_${nextFallbackRowId++}`;
      fallbackRowIds.set(row, assigned);
    }
    return assigned;
  }
  return String(row ?? '');
}

export interface UseZanTableCellEditsOptions {
  gridRef: Ref<GridApi | null>;
  rows: ShallowRef<any[]>;
  columnConfigs: Ref<any[]>;
  conf: { innerKey: string; Local: boolean };
  params: Record<string, any>;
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
    return (row: any) => resolveRowKey(row, key);
  });
  const getRowId = (row: any) => gridRowId.value(row);

  const updateInferredColumnTypes = (list: any[]) => {
    if (!list.length || options.columnConfigs.value.length === 0) return;
    const current = inferredColumnTypes.value;
    let next: Record<string, ColumnDef['type']> | null = null;

    for (const col of options.columnConfigs.value) {
      const field = String(col?.field || col?.prop || '');
      if (!field || field in current) continue;
      const inferred = inferColumnValueTypeFromSample(list, field);
      if (inferred) {
        if (!next) next = { ...current };
        next[field] = inferred;
      }
    }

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

  function saveCell(row: any, field: string, previous: unknown, value: unknown, notify = false) {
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

  function handleSwitchChange(row: any, field: string, value: number) {
    const previous = row[field];
    patchCell(getRowId(row), field, value);
    return saveCell(row, field, previous, value, true);
  }

  function handleRowsUpdate(nextRows: any[]) {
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
