import { h } from 'vue';
import type { DataTableColumns } from 'naive-ui';
import { DictCell, InlineRowActionsCell, MediaInfoCell, ProgressCell, TagCell } from '../cells';
import { resolveColumnComponentType } from '../column-helpers';
import { indexDictColumn } from '../legacy-column-compat-core';

export function resolveBiTables(
  confTablesRaw: unknown,
  liveData: Record<string, any> | null | undefined
): Array<Record<string, any>> {
  const confTables = Array.isArray(confTablesRaw) ? confTablesRaw : [];
  const liveTables = Array.isArray(liveData?.tables) ? liveData.tables : [];
  if (liveTables.length > 0 && confTables.length === 0) return liveTables;
  if (confTables.length > 0) {
    return confTables.map((tbl: any, idx: number) => {
      const dataField = String(tbl?.dataField || '');
      const liveTbl = liveTables[idx];
      const resolvedRows =
        (dataField && Array.isArray(liveData?.[dataField]) ? liveData[dataField] : null) ??
        (Array.isArray(liveTbl?.rows) ? liveTbl.rows : null) ??
        (Array.isArray(tbl?.rows) ? tbl.rows : []);
      return {
        ...tbl,
        ...(liveTbl && typeof liveTbl === 'object' ? liveTbl : {}),
        rows: resolvedRows
      };
    });
  }
  return [];
}

export function buildBiTableColumns(
  tbl: Record<string, any>,
  onRowAction: (btn: any, row: any) => void
): DataTableColumns<any> {
  const cols = Array.isArray(tbl.columns) ? tbl.columns : [];
  const mapped: DataTableColumns<any> = cols.map((col: any) => {
    const key = String(col.field || col.key || col.prop || '');
    const titleText = String(col.headerName || col.title || col.label || key);
    const type = resolveColumnComponentType(col);
    const dict = type === 'dict' ? indexDictColumn(col) : undefined;
    return {
      title: titleText,
      key,
      width: col.width ? Number(col.width) : undefined,
      ellipsis: type !== 'media-info' && type !== 'media' ? { tooltip: true } : false,
      render(row: any) {
        const val = row?.[key];
        if (type === 'media-info' || type === 'media') {
          return h(MediaInfoCell, {
            row,
            title: String(val ?? '-'),
            subtitle: col.subtitleField ? String(row?.[col.subtitleField] ?? '') : '',
            image: col.imageField ? String(row?.[col.imageField] ?? '') : String(row?.imageUrl ?? ''),
            badge: col.badgeField ? String(row?.[col.badgeField] ?? '') : '',
            badgeType: (col.badgeTypeField && row?.[col.badgeTypeField]) || col.badgeType || 'info'
          });
        }
        if (dict) {
          return h(DictCell, {
            value: val,
            dictKey: dict.dictKey,
            option: dict.byValue.get(String(val))
          });
        }
        if (type === 'tag' || type === 'tags') {
          const text = val === undefined || val === null ? '-' : String(val);
          const typeMap = (col.typeMap || {}) as Record<string, any>;
          return h(TagCell, {
            text,
            type: (col.typeField && row?.[col.typeField]) || typeMap[text] || col.tagType || 'default',
            extraText: col.extraField && row?.[col.extraField] !== undefined ? String(row[col.extraField]) : ''
          });
        }
        if (type === 'progress') {
          return h(ProgressCell, {
            value: val,
            status: (col.statusField && row?.[col.statusField]) || 'info'
          });
        }
        return h(
          'span',
          { class: type === 'number' ? 'tabular-nums' : undefined },
          val === undefined || val === null || val === '' ? '-' : String(val)
        );
      }
    };
  });

  if (Array.isArray(tbl.rowActions) && tbl.rowActions.length > 0) {
    mapped.push({
      title: '操作',
      key: '__actions',
      width: tbl.actionWidth ? Number(tbl.actionWidth) : 130,
      fixed: 'right',
      render(row: any) {
        return h(InlineRowActionsCell, {
          actions: tbl.rowActions,
          row,
          onAction: (btn: any, r: any) => onRowAction(btn, r)
        });
      }
    });
  }
  return mapped;
}
