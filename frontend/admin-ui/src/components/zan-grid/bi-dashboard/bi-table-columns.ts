import { h } from 'vue';
import type { DataTableColumns } from 'naive-ui';
import { DictCell, InlineRowActionsCell, MediaInfoCell, ProgressCell, TagCell } from '../cells';
import { resolveColumnComponentType } from '../table-core/column-helpers';
import { indexDictColumn } from '../table-core/legacy-column-compat-core';
export { resolveBiTables } from './bi-table-data';

type UnknownRecord = Record<string, unknown>;
type BiTagTone = 'default' | 'info' | 'success' | 'warning' | 'error';

interface BiTableColumnSpec extends UnknownRecord {
  field?: string;
  key?: string;
  prop?: string;
  headerName?: string;
  title?: string;
  label?: string;
  width?: number | string;
  subtitleField?: string;
  imageField?: string;
  badgeField?: string;
  badgeTypeField?: string;
  badgeType?: string;
  typeField?: string;
  typeMap?: Record<string, string>;
  tagType?: string;
  extraField?: string;
  statusField?: string;
}

function toTagTone(value: unknown, fallback: BiTagTone): BiTagTone {
  const s = String(value || '');
  if (s === 'default' || s === 'info' || s === 'success' || s === 'warning' || s === 'error') {
    return s;
  }
  return fallback;
}

export function buildBiTableColumns(
  tbl: UnknownRecord,
  onRowAction: (btn: UnknownRecord, row: UnknownRecord) => void
): DataTableColumns<UnknownRecord> {
  const cols = Array.isArray(tbl.columns) ? (tbl.columns as BiTableColumnSpec[]) : [];
  const mapped: DataTableColumns<UnknownRecord> = cols.map(col => {
    const key = String(col.field || col.key || col.prop || '');
    const titleText = String(col.headerName || col.title || col.label || key);
    const type = resolveColumnComponentType(col);
    const dict = type === 'dict' ? indexDictColumn(col) : undefined;
    return {
      title: titleText,
      key,
      width: col.width ? Number(col.width) : undefined,
      ellipsis: type !== 'media-info' && type !== 'media' ? { tooltip: true } : false,
      render(row: UnknownRecord) {
        const val = row?.[key];
        if (type === 'media-info' || type === 'media') {
          return h(MediaInfoCell, {
            row,
            title: String(val ?? '-'),
            subtitle: col.subtitleField ? String(row?.[col.subtitleField] ?? '') : '',
            image: col.imageField ? String(row?.[col.imageField] ?? '') : String(row?.imageUrl ?? ''),
            badge: col.badgeField ? String(row?.[col.badgeField] ?? '') : '',
            badgeType: toTagTone((col.badgeTypeField && row?.[col.badgeTypeField]) || col.badgeType, 'info')
          });
        }
        if (dict) {
          return h(DictCell, {
            value: typeof val === 'string' || typeof val === 'number' ? val : val == null ? '' : String(val),
            dictKey: dict.dictKey,
            option: dict.byValue.get(String(val))
          });
        }
        if (type === 'tag' || type === 'tags') {
          const text = val === undefined || val === null ? '-' : String(val);
          const typeMap = col.typeMap || {};
          return h(TagCell, {
            text,
            type: toTagTone((col.typeField && row?.[col.typeField]) || typeMap[text] || col.tagType, 'default'),
            extraText: col.extraField && row?.[col.extraField] !== undefined ? String(row[col.extraField]) : ''
          });
        }
        if (type === 'progress') {
          return h(ProgressCell, {
            value: typeof val === 'number' || typeof val === 'string' ? val : 0,
            status: toTagTone(col.statusField && row?.[col.statusField], 'info')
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
    const rowActions = tbl.rowActions as UnknownRecord[];
    mapped.push({
      title: '操作',
      key: '__actions',
      width: tbl.actionWidth ? Number(tbl.actionWidth) : 130,
      fixed: 'right',
      render(row: UnknownRecord) {
        return h(InlineRowActionsCell, {
          actions: rowActions,
          row,
          onAction: (btn: UnknownRecord, r: UnknownRecord) => onRowAction(btn, r)
        });
      }
    });
  }
  return mapped;
}
