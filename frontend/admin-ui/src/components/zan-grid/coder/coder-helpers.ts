import type { ColModalState, GenColumnItem, GenTableItem, TableModalState } from './coder-types';

export function buildTableModalState(t?: GenTableItem): TableModalState {
  return {
    visible: true,
    id: t?.id || 0,
    tableName: t?.tableName || '',
    entityName: t?.entityName || '',
    title: t?.title || '',
    section: t?.section || 'content',
    pageSize: t?.pageSize || 20,
    orderColumn: t?.orderColumn || 'id',
    orderDesc: t?.orderDesc ?? 1,
    menuIcon: t?.menuIcon || '',
    apiEnabled: t ? t.apiEnabled === 1 : true,
    exportEnabled: t ? t.exportEnabled === 1 : true,
    hasCreate: t ? t.hasCreate === 1 : true,
    hasEdit: t ? t.hasEdit === 1 : true,
    hasDelete: t ? t.hasDelete === 1 : true,
    menuEnabled: t ? t.menuEnabled === 1 : true
  };
}

export function buildTableSavePayload(state: TableModalState) {
  return {
    ...state,
    apiEnabled: state.apiEnabled ? 1 : 0,
    exportEnabled: state.exportEnabled ? 1 : 0,
    hasCreate: state.hasCreate ? 1 : 0,
    hasEdit: state.hasEdit ? 1 : 0,
    hasDelete: state.hasDelete ? 1 : 0,
    menuEnabled: state.menuEnabled ? 1 : 0
  };
}

export function buildColModalState(tableId: number, colCount: number, c?: GenColumnItem): ColModalState {
  return {
    visible: true,
    id: c?.id || 0,
    tableId,
    name: c?.name || '',
    label: c?.label || '',
    kind: c?.kind || 'string',
    size: c?.size ?? 255,
    widget: c?.widget || 'text',
    defValue: c?.defValue || '',
    dictType: c?.dictType || '',
    relTable: c?.relTable || '',
    relValue: c?.relValue || 'id',
    relLabel: c?.relLabel || 'name',
    filterOp: c?.filterOp || 'auto',
    sortOrder: c?.sortOrder ?? (colCount + 1) * 10,
    inList: c ? c.inList === 1 : true,
    inFilter: c ? c.inFilter === 1 : false,
    inCreate: c ? c.inCreate === 1 : true,
    inEdit: c ? c.inEdit === 1 : true,
    required: c ? c.required === 1 : false,
    nullable: c ? c.nullable === 1 : false
  };
}

export function buildColumnSavePayload(state: ColModalState) {
  return {
    ...state,
    inList: state.inList ? 1 : 0,
    inFilter: state.inFilter ? 1 : 0,
    inCreate: state.inCreate ? 1 : 0,
    inEdit: state.inEdit ? 1 : 0,
    inQuick: 1,
    required: state.required ? 1 : 0,
    nullable: state.nullable ? 1 : 0
  };
}

export function encodeInlinePatchValue(value: unknown): string {
  return typeof value === 'boolean' ? (value ? '1' : '0') : String(value);
}

export function extractCheckedAiDrafts(drafts: Array<Record<string, unknown>>): Array<Record<string, unknown>> {
  return drafts.filter(d => d._checked).map(({ _checked, ...rest }) => rest);
}
