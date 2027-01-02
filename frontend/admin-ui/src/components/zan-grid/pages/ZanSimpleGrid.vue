<script setup lang="ts">
import { computed, defineComponent, h, markRaw } from 'vue';
import type { CellRendererParams, ColumnDef } from '@/components/zan-grid/grid';
import { Grid } from '@/components/zan-grid/grid';
import { useThemeStore } from '@/store/modules/theme';
import '@/styles/css/zan-grid.css';
import type { SimpleGridColumn } from '../protocol/types';

type UnknownRecord = Record<string, unknown>;

interface Props {
  columns: SimpleGridColumn[];
  rows: UnknownRecord[];
  height?: number | string;
  rowHeight?: number;
}

const themeStore = useThemeStore();
const props = withDefaults(defineProps<Props>(), {
  rows: () => [],
  height: 360
});

const TextCell = markRaw(defineComponent({
  name: 'ZanSimpleGridTextCell',
  props: {
    value: {
      type: [String, Number, Boolean, Object, Array, null],
      default: ''
    },
    row: {
      type: Object,
      default: () => ({})
    },
    renderText: {
      type: Function,
      required: true
    },
    resolveColor: {
      type: Function,
      default: undefined
    }
  },
  setup(cellProps) {
    return () => {
      const text = cellProps.renderText(cellProps.value, cellProps.row);
      const color = cellProps.resolveColor?.(cellProps.value, cellProps.row);

      return h(
        'span',
        {
          style: {
            color: color || undefined
          }
        },
        text
      );
    };
  }
}));

const formatCellValue = (column: SimpleGridColumn, value: unknown, row: UnknownRecord) => {
  if (column.formatter) {
    return column.formatter(value, row);
  }

  if (value === null || value === undefined || value === '') {
    return '-';
  }

  if (column.type === 'date' && typeof value === 'string') {
    return value.split('T')[0] || value;
  }

  if (Array.isArray(value)) {
    return value.join(', ');
  }

  if (typeof value === 'object') {
    return JSON.stringify(value);
  }

  return String(value);
};

const resolveWidth = (column: SimpleGridColumn) => {
  if (column.width) return column.width;
  if (column.minWidth) return column.minWidth;
  return 140;
};

const gridColumns = computed<ColumnDef[]>(() =>
  props.columns.map(column => ({
    field: column.key,
    header: column.title,
    width: resolveWidth(column),
    pinned: column.pinned,
    sortable: column.sortable !== false,
    filterable: column.filterable !== false,
    type: column.type || 'text',
    formatter: (value: unknown, row: UnknownRecord) => formatCellValue(column, value, row),
    cellRenderer: column.color ? TextCell : undefined,
    cellRendererProps: column.color
      ? ({ value, row }: CellRendererParams) => ({
          value,
          row,
          renderText: (currentValue: unknown, currentRow: UnknownRecord) =>
            formatCellValue(column, currentValue, currentRow),
          resolveColor:
            typeof column.color === 'function'
              ? column.color
              : () => column.color
        })
      : undefined
  }))
);
</script>

<template>
  <Grid
    :columns="gridColumns"
    :rows="rows"
    :height="height"
    :row-height="rowHeight ?? themeStore.gridRowHeight"
    row-selection="multiple"
    :status-bar="false"
    :pagination="{ enabled: false }"
  />
</template>
