export interface GenTableItem {
  id: number;
  tableName: string;
  entityName: string;
  title: string;
  section: string;
  pageSize: number;
  orderColumn: string;
  orderDesc: number;
  labelColumn: string;
  menuIcon: string;
  tabColumn: string;
  exportEnabled: number;
  apiEnabled: number;
  hasCreate: number;
  hasEdit: number;
  hasDelete: number;
  menuEnabled: number;
  migrated: number;
  generatedAt: number;
  columns: number;
}

export interface GenColumnItem {
  id: number;
  tableId: number;
  name: string;
  label: string;
  kind: string;
  size: number;
  widget: string;
  defValue: string;
  dictType: string;
  relTable: string;
  relValue: string;
  relLabel: string;
  filterOp: string;
  listWidth: string;
  tabGroup: string;
  sortOrder: number;
  nullable: number;
  inList: number;
  inFilter: number;
  inCreate: number;
  inEdit: number;
  inQuick: number;
  required: number;
}

export interface TableModalState {
  visible: boolean;
  id: number;
  tableName: string;
  entityName: string;
  title: string;
  section: string;
  pageSize: number;
  orderColumn: string;
  orderDesc: number;
  menuIcon: string;
  apiEnabled: boolean;
  exportEnabled: boolean;
  hasCreate: boolean;
  hasEdit: boolean;
  hasDelete: boolean;
  menuEnabled: boolean;
}

export interface ColModalState {
  visible: boolean;
  id: number;
  tableId: number;
  name: string;
  label: string;
  kind: string;
  size: number;
  widget: string;
  defValue: string;
  dictType: string;
  relTable: string;
  relValue: string;
  relLabel: string;
  filterOp: string;
  sortOrder: number;
  inList: boolean;
  inFilter: boolean;
  inCreate: boolean;
  inEdit: boolean;
  required: boolean;
  nullable: boolean;
}

export const KIND_OPTIONS = ['string', 'text', 'int', 'long', 'decimal', 'bool', 'datetime'].map(v => ({
  label: v,
  value: v
}));

export const WIDGET_OPTIONS = ['text', 'textarea', 'number', 'select', 'switch', 'date', 'richtext', 'upload'].map(
  v => ({ label: v, value: v })
);

export const FILTER_OP_OPTIONS = ['auto', 'like', 'eq', 'select', 'range'].map(v => ({ label: v, value: v }));
