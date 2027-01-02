import type { GridApi, GridContextMenuContext } from '@/components/zan-grid/grid';

type RowRecord = Record<string, unknown>;

interface RangeColumnSpec {
  field: string;
  header?: string;
  type?: string;
}

interface SelectedRangeDataShape {
  columns?: RangeColumnSpec[];
  rows?: RowRecord[];
  fieldOrder?: string[];
}

export interface GridChartCandidate {
  columns: Array<{ field: string; header?: string }>;
  rows: RowRecord[];
  categoryField: string;
  valueFields: string[];
}

function buildRangeChartCandidate(selectedRangeData: SelectedRangeDataShape | null | undefined): GridChartCandidate | null {
  if (
    !selectedRangeData ||
    !Array.isArray(selectedRangeData.rows) ||
    !Array.isArray(selectedRangeData.columns) ||
    selectedRangeData.rows.length === 0 ||
    selectedRangeData.columns.length === 0
  ) {
    return null;
  }

  const categoryColumn = selectedRangeData.columns.find(column => column.type !== 'number');
  if (!categoryColumn) {
    return null;
  }

  const valueColumns = selectedRangeData.columns.filter(
    column => column.field !== categoryColumn.field && column.type === 'number'
  );
  if (valueColumns.length === 0) {
    return null;
  }

  const fieldOrder: string[] = Array.isArray(selectedRangeData.fieldOrder)
    ? selectedRangeData.fieldOrder
    : selectedRangeData.columns.map(c => c.field);

  return {
    columns: selectedRangeData.columns.map(column => ({
      field: column.field,
      header: column.header
    })),
    rows: selectedRangeData.rows.map(row => {
      const nextRow: RowRecord = {};
      fieldOrder.forEach(field => {
        nextRow[field] = row?.[field];
      });
      return nextRow;
    }),
    categoryField: categoryColumn.field,
    valueFields: valueColumns.map(column => column.field)
  };
}

/** 从当前透视视图提取图表候选数据集（供右键“打开图表”或外部图表面板复用）。 */
export function buildPivotChartCandidate(gridApi: GridApi | null | undefined): GridChartCandidate | null {
  const pivotData = gridApi?.getPivotChartData();
  if (!pivotData || pivotData.rows.length === 0 || pivotData.columns.length === 0) {
    return null;
  }

  const categoryColumn = pivotData.columns.find(column => String(column.field || '').startsWith('__pivot_group__:'));
  if (!categoryColumn) {
    return null;
  }

  const valueColumns = pivotData.columns.filter(column => {
    if (!column.field || column.field === categoryColumn.field) {
      return false;
    }
    return column.type === 'number' || String(column.field).includes('::');
  });

  if (valueColumns.length === 0) {
    return null;
  }

  return {
    columns: [
      { field: categoryColumn.field, header: categoryColumn.header || categoryColumn.field },
      ...valueColumns.map(column => ({ field: column.field, header: column.header || column.field }))
    ],
    rows: pivotData.rows.map((row, index) => {
      const nextRow: RowRecord = {
        [categoryColumn.field]: row?.[categoryColumn.field] ?? `透视行 ${index + 1}`
      };
      valueColumns.forEach(column => {
        const value = Number(row?.[column.field]);
        nextRow[column.field] = Number.isFinite(value) ? value : 0;
      });
      return nextRow;
    }),
    categoryField: categoryColumn.field,
    valueFields: valueColumns.map(column => column.field)
  };
}

/** 优先使用用户框选区域数据，否则回退到透视汇总数据。 */
export function resolveContextChartCandidate(
  gridApi: GridApi | null | undefined,
  context?: GridContextMenuContext | null
) {
  const rangeCandidate = buildRangeChartCandidate(
    (context?.selectedRangeData as SelectedRangeDataShape | null | undefined) || null
  );
  if (rangeCandidate) {
    return rangeCandidate;
  }
  return buildPivotChartCandidate(gridApi);
}
