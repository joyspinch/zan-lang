import { h } from 'vue';
import type { DataTableColumns } from 'naive-ui';
import { DictCell, InlineRowActionsCell, MediaInfoCell, ProgressCell, TagCell } from '../cells';
import { resolveColumnComponentType } from '../table-core/column-helpers';
import { indexDictColumn } from '../table-core/legacy-column-compat-core';
export { resolveBiTables } from './bi-table-data';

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
