type UnknownRecord = Record<string, unknown>;

export interface MasterFieldConfig {
  idField: string;
  valueField: string;
  labelField: string;
  parentField: string;
  subtitleField: string;
}

export interface MasterTreeNode {
  key: string;
  label: string;
  _raw: UnknownRecord;
  _parent: string;
  children?: MasterTreeNode[];
  [key: string]: unknown;
}

export function matchesMasterItem(
  item: UnknownRecord,
  term: string,
  fields: Pick<MasterFieldConfig, 'labelField' | 'subtitleField' | 'valueField'>
): boolean {
  const needle = term.toLowerCase();
  return [fields.labelField, fields.subtitleField, fields.valueField].some(
    field => Boolean(field) && String(item[field] ?? '').toLowerCase().includes(needle)
  );
}

export function buildMasterTreeOptions(
  items: readonly UnknownRecord[],
  fields: Pick<MasterFieldConfig, 'idField' | 'valueField' | 'labelField' | 'parentField'>
): MasterTreeNode[] {
  const byId = new Map<string, MasterTreeNode>();
  items.forEach(item => {
    const key = String(item[fields.valueField] ?? item[fields.idField] ?? '');
    const idKey = String(item[fields.idField] ?? key);
    const parent = String(item[fields.parentField] ?? '0');
    byId.set(idKey, {
      key,
      label: String(item[fields.labelField] ?? key),
      _raw: item,
      _parent: parent
    });
  });

  const roots: MasterTreeNode[] = [];
  byId.forEach(node => {
    const p = node._parent;
    if (p && p !== '0' && byId.has(p) && p !== String(node._raw[fields.idField])) {
      const parent = byId.get(p)!;
      (parent.children ??= []).push(node);
    } else {
      roots.push(node);
    }
  });
  return roots;
}

export function mapMasterItemActionType(
  act: UnknownRecord
): 'primary' | 'error' | 'warning' | 'info' | 'default' {
  const t = String(act?.Type || act?.type || '').toLowerCase();
  const n = String(act?.Name || act?.name || '');
  if (t === 'danger' || t === 'error' || /删除|移除/.test(n)) return 'error';
  if (t === 'warning' || /禁用|停用/.test(n)) return 'warning';
  if (t === 'primary' || /编辑|修改/.test(n)) return 'primary';
  return 'default';
}
