import {
  createChart,
  type ZanChartSeries,
  type ZanChartTooltipFormatterContext
} from '@/components/zan-grid/charts'

export interface GridSelectedRangeColumn {
  field: string
  header?: string
  type?: string
  [key: string]: any
}

export interface GridSelectedRangeData {
  columns: GridSelectedRangeColumn[]
  rows: Array<Record<string, any>>
  fieldOrder: string[]
}

export type GridChartType = 'bar' | 'line' | 'area' | 'combo'

export interface GridRangeChartCandidate {
  columns: Array<{ field: string; header?: string }>
  rows: Array<Record<string, any>>
  categoryField: string
  valueFields: string[]
}

export interface GridPivotChartInput {
  rows: Array<Record<string, any>>
  columns: Array<{ field: string; header?: string; type?: string; kind?: string }>
}

export interface GridRangeChartPayload {
  columns?: Array<{ field: string; header?: string }>
  categoryField: string
  valueFields: string[]
  data: Array<Record<string, any>>
  options?: {
    type?: GridChartType
    chartSeriesTypes?: Array<'bar' | 'line' | 'area'>
    seriesOptions?: Record<string, Partial<Omit<ZanChartSeries, 'field'>>>
    title?: string
    autoFit?: boolean
    orientation?: 'vertical' | 'horizontal'
    hiddenSeries?: string[]
    container?: HTMLElement | null
    enableZoom?: boolean
    xAxisFormatter?: (value: string, index: number) => string
    yAxisFormatter?: (value: number) => string
    yAxes?: Array<{
      name?: string
      min?: number
      max?: number
      formatter?: (value: number) => string
    }>
    referenceLines?: Array<{
      value: number
      label?: string
      color?: string
      lineDash?: string
      yAxisIndex?: 0 | 1
    }>
    referenceAreas?: Array<{
      start: number
      end: number
      label?: string
      color?: string
      opacity?: number
      yAxisIndex?: 0 | 1
    }>
    emptyState?: {
      text?: string
      subtext?: string
    }
    tooltip?: {
      shared?: boolean
      crosshair?: boolean
      formatter?: (context: ZanChartTooltipFormatterContext) => string
    }
    toolbar?: {
      enabled?: boolean
      showResetZoom?: boolean
      showExportPng?: boolean
      showExportSvg?: boolean
      pngFilename?: string
      svgFilename?: string
      onResetZoom?: () => void
      onDownload?: (payload: {
        filename: string
        type: 'image/png' | 'image/svg+xml'
      }) => void
    }
    hooks?: {
      onZoomChange?: (startIndex: number, endIndex: number) => void
      onLegendToggle?: (field: string, visible: boolean) => void
      onPointClick?: (payload: {
        category: string
        value: number
        field: string
        label: string
        index: number
        shiftKey: boolean
        ctrlKey: boolean
        metaKey: boolean
      }) => void
    }
  }
}

export interface GridRangeChartHandle {
  destroy: () => void
  update: (data: Array<Record<string, any>>) => void
  resetZoom: () => void
  toSvgString: () => string
  toDataUrl: (type?: 'image/png' | 'image/svg+xml') => Promise<string>
  download: (filename?: string, type?: 'image/png' | 'image/svg+xml') => Promise<void>
}

export const buildGridRangeChartCandidate = (
  selectedRangeData: GridSelectedRangeData | null
): GridRangeChartCandidate | null => {
  if (!selectedRangeData || selectedRangeData.columns.length === 0 || selectedRangeData.rows.length === 0) {
    return null
  }

  const categoryColumn = selectedRangeData.columns.find(column => column.type !== 'number')
  if (!categoryColumn) {
    return null
  }

  const valueColumns = selectedRangeData.columns.filter((column) => {
    return column.field !== categoryColumn.field && column.type === 'number'
  })
  if (valueColumns.length === 0) {
    return null
  }

  return {
    columns: selectedRangeData.columns.map(column => ({
      field: column.field,
      header: column.header
    })),
    rows: selectedRangeData.rows.map((row) => {
      const nextRow: Record<string, any> = {}
      selectedRangeData.fieldOrder.forEach((field) => {
        nextRow[field] = row?.[field]
      })
      return nextRow
    }),
    categoryField: categoryColumn.field,
    valueFields: valueColumns.map(column => column.field)
  }
}

const isPivotGroupColumn = (
  column: { field?: string; kind?: string }
): column is { field: string; header?: string; type?: string; kind?: string } => {
  return column.kind === 'groupTree' || String(column.field || '').startsWith('__pivot_group__:')
}

const isPivotValueColumn = (
  column: { field?: string; header?: string; type?: string; kind?: string }
): column is { field: string; header?: string; type?: string; kind?: string } => {
  if (!column.field || isPivotGroupColumn(column)) {
    return false
  }
  if (column.kind && column.kind !== 'data') {
    return false
  }
  return column.type === 'number' || String(column.field).includes('::')
}

export const buildGridPivotChartCandidate = (
  input: GridPivotChartInput | null | undefined
): GridRangeChartCandidate | null => {
  if (!input || input.rows.length === 0 || input.columns.length === 0) {
    return null
  }

  const categoryColumn = input.columns.find(isPivotGroupColumn)
  if (!categoryColumn?.field) {
    return null
  }

  const valueColumns = input.columns.filter(isPivotValueColumn)
  if (valueColumns.length === 0) {
    return null
  }

  const rows = input.rows
    .filter(row => row?.__kind === 'pivot')
    .map((row, rowIndex) => {
      const nextRow: Record<string, any> = {
        [categoryColumn.field]: row?.[categoryColumn.field] ?? `透视行 ${rowIndex + 1}`
      }
      valueColumns.forEach((column) => {
        if (!column.field) {
          return
        }
        const numeric = Number(row?.[column.field])
        nextRow[column.field] = Number.isFinite(numeric) ? numeric : 0
      })
      return nextRow
    })

  if (rows.length === 0) {
    return null
  }

  return {
    columns: [
      { field: categoryColumn.field, header: categoryColumn.header },
      ...valueColumns.map(column => ({ field: column.field, header: column.header }))
    ],
    rows,
    categoryField: categoryColumn.field,
    valueFields: valueColumns.map(column => column.field)
  }
}

export const createGridRangeChart = (payload: GridRangeChartPayload): GridRangeChartHandle => {
  const container = payload.options?.container
  if (!container) {
    throw new Error('createGridRangeChart 需要 options.container')
  }

  const containerRect = typeof container.getBoundingClientRect === 'function'
    ? container.getBoundingClientRect()
    : { width: 0, height: 0 }
  const width = Math.max(
    Math.round(container.clientWidth || 0),
    Math.round(containerRect.width || 0),
    240
  )
  const measuredHeight = Math.max(
    Math.round(container.clientHeight || 0),
    Math.round(containerRect.height || 0)
  )
  const height = measuredHeight > 0 ? measuredHeight : 180

  const labelMap = new Map(
    (payload.columns || []).map(item => [item.field, item.header || item.field])
  )

  const handle = createChart(container, {
    type: payload.options?.type || 'bar',
    title: payload.options?.title ?? '网格范围图表',
    autoFit: payload.options?.autoFit ?? false,
    width,
    height,
    orientation: payload.options?.orientation,
    categoryField: payload.categoryField,
    enableZoom: payload.options?.enableZoom,
    hiddenSeries: payload.options?.hiddenSeries,
    xAxisFormatter: payload.options?.xAxisFormatter,
    yAxisFormatter: payload.options?.yAxisFormatter,
    yAxes: payload.options?.yAxes,
    referenceLines: payload.options?.referenceLines,
    referenceAreas: payload.options?.referenceAreas,
    emptyState: payload.options?.emptyState,
    tooltip: payload.options?.tooltip,
    toolbar: payload.options?.toolbar,
    hooks: payload.options?.hooks,
    series: payload.valueFields.map((field, index) => {
      const override = payload.options?.seriesOptions?.[field]
      return {
        field,
        label: labelMap.get(field) || field,
        type: payload.options?.chartSeriesTypes?.[index]
          || (payload.options?.type === 'combo'
            ? (index === 0 ? 'bar' : 'line')
            : undefined),
        ...override
      }
    }),
    data: payload.data
  })

  return {
    destroy: () => {
      handle.destroy()
    },
    update: (data) => {
      handle.update({ data })
    },
    resetZoom: () => {
      handle.resetZoom()
    },
    toSvgString: () => {
      return handle.toSvgString()
    },
    toDataUrl: (type) => {
      return handle.toDataUrl(type)
    },
    download: (filename, type) => {
      return handle.download(filename, type)
    }
  }
}
