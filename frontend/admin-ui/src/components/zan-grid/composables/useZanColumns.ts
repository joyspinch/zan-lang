import { computed, type Ref } from 'vue';
import type { CellRendererParams, ColumnDef } from '@/components/zan-grid/grid';
import { useDictStore } from '@/store/modules/dict';
import { actionField } from '../table-core/table-preferences';
import { LegacyIconCellEditor, LegacySelectCellEditor } from '../table-core/legacy-column-compat';
import { indexDictColumn, resolveLegacyEditorConfig } from '../table-core/legacy-column-compat-core';
import {
  formatCellValue, resolveColumnAggFormula, resolveColumnAggFunc, resolveColumnComponentType, resolveColumnValueType
} from '../table-core/column-helpers';
import {
  computeAutoActionColumnWidth,
  isColumnEditableByType,
  resolveColumnBaseWidth
} from './model/columns-helpers';
import {
  ActionButtonsCell,
  DictCell,
  IconCell,
  ImageCell,
  InlineRowActionsCell,
  MediaInfoCell,
  ProgressCell,
  SwitchCell,
  TagCell
} from '../cells';

type UnknownRecord = Record<string, unknown>;

interface ZanColumnConfig extends UnknownRecord {
  field?: string;
  prop?: string;
  headerName?: string;
  label?: string;
  width?: number | string;
  pinned?: ColumnDef['pinned'];
  sortable?: boolean;
  filter?: string | boolean;
  editable?: boolean;
  sparkline?: ColumnDef['sparkline'];
  conditionalFormat?: ColumnDef['conditionalFormat'];
  context?: UnknownRecord;
  imageField?: string;
  subtitleField?: string;
  badgeField?: string;
  badgeTypeField?: string;
  badgeType?: string;
  extraField?: string;
  typeField?: string;
  typeMap?: Record<string, unknown>;
  tagType?: string;
  statusField?: string;
  progressStatus?: string;
  disabledField?: string;
  DisabledField?: string;
  disabled?: boolean;
}

interface ColumnOptions {
  columnConfigs: Ref<UnknownRecord[]>;
  inferredColumnTypes: Ref<Record<string, ColumnDef['type']>>;
  defaultHiddenFields: Ref<Set<string>>;
  autoRowActions: Readonly<Ref<UnknownRecord[]>>;
  handleToolAction: (button: UnknownRecord, row: UnknownRecord) => void;
  handleSwitchChange: (row: UnknownRecord, field: string, value: number) => void;
}

/** Keep column definitions stable across page reads, selections and skin changes. */
export function useZanColumns(options: ColumnOptions) {
  const dictStore = useDictStore();
  const { columnConfigs, inferredColumnTypes, defaultHiddenFields, autoRowActions, handleToolAction, handleSwitchChange } = options;
  return computed<ColumnDef[]>(() => {
    const dynamicColumns = columnConfigs.value
      .map(rawColumn => {
        const column = rawColumn as ZanColumnConfig;
        const field = String(column.field || column.prop || '');
        const type = resolveColumnComponentType(column);
        const valueType = resolveColumnValueType(column, field, inferredColumnTypes.value);
        const aggFunc = resolveColumnAggFunc(column);
        const dict = type === 'dict' ? indexDictColumn(column) : undefined;
        const columnDef: ColumnDef = {
          field,
          header: String(column.headerName || column.label || field),
          width: resolveColumnBaseWidth(column),
          pinned: column.pinned,
          hide: defaultHiddenFields.value.has(field),
          sortable: column.sortable !== false,
          filterable: column.filter !== '' && column.filter !== false,
          editable: isColumnEditableByType(column.editable, type),
          type: valueType,
          sparkline: column.sparkline,
          conditionalFormat: column.conditionalFormat,
          aggFunc,
          aggFormula: resolveColumnAggFormula(column, aggFunc),
          formatter: (_value: unknown, row: UnknownRecord) => formatCellValue(column, row, dict?.byValue)
        };

        if (type === 'button') {
          columnDef.pinned = 'left';
          columnDef.sortable = false;
          columnDef.filterable = false;
          columnDef.cellRenderer = ActionButtonsCell;
          columnDef.cellRendererProps = ({ row }: CellRendererParams) => ({
            buttons: column.context?.data || [],
            row,
            onAction: handleToolAction
          });
        } else if (dict) {
          columnDef.cellRenderer = DictCell;
          columnDef.cellRendererProps = ({ value }: CellRendererParams) => ({
            value,
            dictKey: dict.dictKey,
            option: dict.byValue.get(String(value))
          });
        } else if (type === 'media-info' || type === 'media') {
          const imageField = String(column.imageField || column.context?.imageField || 'imageUrl');
          const subtitleField = String(column.subtitleField || column.context?.subtitleField || '');
          const badgeField = String(column.badgeField || column.context?.badgeField || '');
          const badgeTypeField = String(column.badgeTypeField || column.context?.badgeTypeField || '');
          columnDef.sortable = false;
          columnDef.cellRenderer = MediaInfoCell;
          columnDef.cellRendererProps = ({ value, row }: CellRendererParams) => ({
            row,
            title: String(value ?? row?.[field] ?? '-'),
            subtitle: subtitleField ? String(row?.[subtitleField] ?? '') : '',
            image: imageField ? String(row?.[imageField] ?? '') : '',
            badge: badgeField ? String(row?.[badgeField] ?? '') : '',
            badgeType: (badgeTypeField && row?.[badgeTypeField]) || column.badgeType || 'info'
          });
        } else if (type === 'tag' || type === 'tags') {
          const extraField = String(column.extraField || column.context?.extraField || '');
          const typeField = String(column.typeField || column.context?.typeField || '');
          const typeMap = (column.typeMap || column.context?.typeMap || {}) as UnknownRecord;
          columnDef.cellRenderer = TagCell;
          columnDef.cellRendererProps = ({ value, row }: CellRendererParams) => {
            const text = value === undefined || value === null ? '-' : String(value);
            const mappedType = typeField && row?.[typeField] ? row[typeField] : typeMap[text] || column.tagType || 'default';
            return {
              text,
              type: mappedType,
              extraText: extraField && row?.[extraField] !== undefined ? String(row[extraField]) : ''
            };
          };
        } else if (type === 'progress') {
          const statusField = String(column.statusField || column.context?.statusField || '');
          columnDef.cellRenderer = ProgressCell;
          columnDef.cellRendererProps = ({ value, row }: CellRendererParams) => ({
            value,
            status: (statusField && row?.[statusField]) || column.progressStatus || 'info'
          });
        } else if (['switch', 'boolean', 'bool'].includes(type)) {
          const disabledField = String(column.disabledField || column.DisabledField || '').trim();
          columnDef.sortable = false;
          columnDef.filterable = false;
          columnDef.cellRenderer = SwitchCell;
          columnDef.cellRendererProps = ({ value, row }: CellRendererParams) => ({
            value,
            row,
            field,
            disabled: Boolean(column.disabled || (disabledField && row?.[disabledField])),
            onChange: handleSwitchChange
          });
        } else if (type === 'image') {
          columnDef.sortable = false;
          columnDef.filterable = false;
          columnDef.cellRenderer = ImageCell;
          columnDef.cellRendererProps = ({ value }: CellRendererParams) => ({ value });
        } else if (type === 'icon' || String(field || '').toLowerCase() === 'icon') {
          columnDef.sortable = false;
          columnDef.filterable = false;
          columnDef.width = Math.max(Number(column.width || 0), 168);
          columnDef.cellRenderer = IconCell;
          columnDef.cellRendererProps = ({ value }: CellRendererParams) => ({ value });
        }

        if (!columnDef.editable) return columnDef;
        const dictOptions = dict?.options.length ? dict.options : dict?.dictKey ? dictStore.getDictConfig(dict.dictKey) : [];
        const legacyEditor = resolveLegacyEditorConfig(column, dictOptions);
        if (legacyEditor?.kind === 'icon') {
          columnDef.cellEditor = LegacyIconCellEditor;
        } else if (legacyEditor?.kind === 'select') {
          columnDef.cellEditor = LegacySelectCellEditor;
          columnDef.cellEditorProps = {
            options: legacyEditor.options ?? [],
            multiple: legacyEditor.multiple === true
          };
        }

        return columnDef;
      });

    const hasExplicitActionCol = dynamicColumns.some(col => col.cellRenderer === ActionButtonsCell);
    if (!hasExplicitActionCol && autoRowActions.value.length > 0) {
      const actionList = autoRowActions.value;
      const actionColWidth = computeAutoActionColumnWidth(actionList);
      dynamicColumns.push({
        field: actionField,
        header: '操作',
        width: actionColWidth,
        pinned: 'right',
        sortable: false,
        filterable: false,
        editable: false,
        cellRenderer: InlineRowActionsCell,
        cellRendererProps: ({ row }: CellRendererParams) => ({
          actions: actionList,
          row,
          onAction: handleToolAction
        })
      });
    }

    return dynamicColumns;
  });
}
