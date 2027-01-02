import { defaultMargins, defaultTheme } from './theme.js'
import type {
  ChartEmptyStateModel,
  ChartHeaderLayoutModel,
  ChartModel,
  ChartPieModel,
  ChartReferenceAreaModel,
  ChartReferenceLineModel,
  ChartSeriesModel,
  ChartValueAxisModel,
  ZanChartAxisOptions,
  ZanChartMargins,
  ZanChartOptions,
  ZanChartOrientation,
  ZanChartTheme
} from './types.js'

const toFiniteNumber = (value: unknown): number => {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value
  }

  if (typeof value === 'string') {
    const parsed = Number(value.trim())
    if (Number.isFinite(parsed)) {
      return parsed
    }
  }

  return 0
}

const resolveOrientation = (input?: ZanChartOrientation): ZanChartOrientation => {
  return input === 'horizontal' ? 'horizontal' : 'vertical'
}

const resolveMargins = (input?: Partial<ZanChartMargins>): ZanChartMargins => {
  return {
    ...defaultMargins,
    ...(input || {})
  }
}

const resolveTheme = (input?: Partial<ZanChartTheme>): ZanChartTheme => {
  return {
    ...defaultTheme,
    ...(input || {}),
    palette: input?.palette && input.palette.length > 0 ? input.palette : defaultTheme.palette
  }
}

const resolveSize = (options: ZanChartOptions) => {
  const rawWidth = typeof options.width === 'number' && Number.isFinite(options.width) && options.width > 0
    ? options.width
    : 640
  const width = Math.max(240, Math.floor(rawWidth))
  const rawHeight = typeof options.height === 'number' && Number.isFinite(options.height) && options.height > 0
    ? options.height
    : 320
  const height = Math.max(1, Math.floor(rawHeight))
  return { width, height }
}

const resolveCategories = (options: ZanChartOptions) => {
  return options.data.map((row, index) => {
    const raw = row?.[options.categoryField]
    if (raw === undefined || raw === null || String(raw) === '') {
      return `项目 ${index + 1}`
    }
    return String(raw)
  })
}

const resolveSeriesType = (
  chartType: ZanChartOptions['type'],
  seriesType?: ChartSeriesModel['type']
): ChartSeriesModel['type'] => {
  if (seriesType === 'bar' || seriesType === 'line' || seriesType === 'area') {
    return seriesType
  }

  if (chartType === 'line' || chartType === 'area') {
    return chartType
  }

  return 'bar'
}

const resolveLegendRows = (labels: string[], availableWidth: number) => {
  if (labels.length === 0) {
    return 0
  }

  let rows = 1
  let rowWidth = 0

  labels.forEach((label) => {
    const itemWidth = Math.max(72, label.length * 8 + 34)
    if (rowWidth > 0 && rowWidth + itemWidth > availableWidth) {
      rows += 1
      rowWidth = itemWidth
      return
    }

    rowWidth += itemWidth
  })

  return rows
}

const normalizeReferenceLines = (options?: ZanChartOptions['referenceLines']): ChartReferenceLineModel[] => {
  return (options || []).map((item, index) => ({
    value: toFiniteNumber(item.value),
    label: item.label,
    color: item.color || (index % 2 === 0 ? '#f59e0b' : '#ef4444'),
    lineDash: item.lineDash || '6 4',
    axisIndex: item.yAxisIndex === 1 ? 1 : 0
  }))
}

const normalizeReferenceAreas = (options?: ZanChartOptions['referenceAreas']): ChartReferenceAreaModel[] => {
  return (options || []).map((item, index) => {
    const rawOpacity = typeof item.opacity === 'number' && Number.isFinite(item.opacity)
      ? item.opacity
      : 0.18
    return {
      start: toFiniteNumber(item.start),
      end: toFiniteNumber(item.end),
      label: item.label,
      color: item.color || (index % 2 === 0 ? '#93c5fd' : '#86efac'),
      opacity: Math.max(0, Math.min(1, rawOpacity)),
      axisIndex: item.yAxisIndex === 1 ? 1 : 0
    }
  })
}

const normalizeEmptyState = (input?: ZanChartOptions['emptyState']): ChartEmptyStateModel => {
  return {
    text: input?.text || '暂无数据',
    subtext: input?.subtext
  }
}

const clampPieInnerRadiusRatio = (value?: number) => {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return 0.58
  }

  return Math.max(0.2, Math.min(0.85, value))
}

const resolveAxisConfig = (options: ZanChartOptions, needsSecondaryAxis: boolean) => {
  const axes: Array<Partial<ZanChartAxisOptions>> = [options.yAxes?.[0] || {}]

  if (needsSecondaryAxis) {
    axes.push(options.yAxes?.[1] || {})
  }

  if (!axes[0].formatter && options.yAxisFormatter) {
    axes[0].formatter = options.yAxisFormatter
  }

  return axes
}

const resolveAxisDomain = (
  series: ChartSeriesModel[],
  referenceLines: ChartReferenceLineModel[],
  referenceAreas: ChartReferenceAreaModel[],
  axisOptions: Partial<ZanChartAxisOptions> | undefined,
  axisIndex: 0 | 1
) => {
  const values: number[] = []

  series
    .filter(item => item.visible && item.yAxisIndex === axisIndex)
    .forEach((item) => {
      item.points.forEach((point) => {
        values.push(point.stackStart, point.stackEnd)
      })
    })

  referenceLines
    .filter(item => item.axisIndex === axisIndex)
    .forEach(item => values.push(item.value))

  referenceAreas
    .filter(item => item.axisIndex === axisIndex)
    .forEach(item => values.push(item.start, item.end))

  let minValue = Infinity
  let maxValue = -Infinity
  for (let i = 0; i < values.length; i += 1) {
    const v = values[i]
    if (v < minValue) minValue = v
    if (v > maxValue) maxValue = v
  }
  if (!Number.isFinite(minValue) || !Number.isFinite(maxValue)) {
    minValue = 0
    maxValue = 1
  }

  if (typeof axisOptions?.min === 'number' && Number.isFinite(axisOptions.min)) {
    minValue = axisOptions.min
  } else {
    minValue = Math.min(0, minValue)
  }

  if (typeof axisOptions?.max === 'number' && Number.isFinite(axisOptions.max)) {
    maxValue = axisOptions.max
  } else {
    maxValue = Math.max(0, maxValue)
  }

  if (minValue >= maxValue) {
    maxValue = minValue + 1
  }

  return {
    minValue,
    maxValue
  }
}

const chartHeaderGap = 10
const chartHeaderPlotGap = 8
const chartHeaderTopPadding = 16
const chartHeaderHorizontalPadding = 16
const titleLineHeight = 18
const legendRowHeight = 18

const resolveHeaderLayout = (
  options: Pick<ZanChartOptions, 'title' | 'showLegend'>,
  legendRows: number
): ChartHeaderLayoutModel => {
  const hasTitle = Boolean(options.title)
  const hasLegend = options.showLegend !== false && legendRows > 0
  const titleHeight = hasTitle ? titleLineHeight : 0
  const legendHeight = hasLegend ? legendRows * legendRowHeight : 0
  const headerTop = hasTitle || hasLegend ? chartHeaderTopPadding : 0
  let cursorY = headerTop
  let titleY: number | undefined
  let legendY: number | undefined

  if (hasTitle) {
    titleY = cursorY + titleLineHeight
    cursorY += titleHeight
  }

  if (hasLegend) {
    if (hasTitle) {
      cursorY += chartHeaderGap
    }
    legendY = cursorY + legendRowHeight / 2
    cursorY += legendHeight
  }

  if (hasTitle || hasLegend) {
    cursorY += chartHeaderPlotGap
  }

  return {
    top: headerTop,
    height: cursorY - headerTop,
    titleHeight,
    titleY,
    legendHeight,
    legendY,
    legendRowHeight
  }
}

const resolveLayoutMargins = (
  baseMargins: ZanChartMargins,
  headerLayout: ChartHeaderLayoutModel,
  needsSecondaryAxis: boolean,
  orientation: ZanChartOrientation
): ZanChartMargins => {
  const margins = { ...baseMargins }
  margins.top += headerLayout.height

  if (needsSecondaryAxis) {
    margins.right = Math.max(margins.right, 56)
  }

  if (orientation === 'horizontal') {
    margins.left = Math.max(margins.left, 72)
    margins.bottom = Math.max(margins.bottom, 40)
  }

  return margins
}

const buildPieModel = (
  options: ZanChartOptions,
  series: ChartSeriesModel[],
  width: number,
  height: number,
  margins: ZanChartMargins
): ChartPieModel => {
  const donut = Boolean(options.pie?.donut)
  const innerRadiusRatio = donut ? clampPieInnerRadiusRatio(options.pie?.innerRadiusRatio) : 0
  const visibleSeries = series.filter(item => item.visible)
  const total = visibleSeries.reduce((sum, item) => {
    const value = Math.max(0, item.points[0]?.value || 0)
    return sum + value
  }, 0)
  const availWidth = Math.max(0, width - margins.left - margins.right)
  const availHeight = Math.max(0, height - margins.top - margins.bottom)
  const centerX = margins.left + availWidth / 2
  const centerY = margins.top + availHeight / 2
  const minHalf = Math.min(availWidth, availHeight) / 2
  const outerRadius = minHalf > 10 ? Math.max(12, minHalf - 10) : Math.max(0, minHalf)
  const innerRadius = outerRadius * innerRadiusRatio
  let cursor = -Math.PI / 2

  const slices = visibleSeries
    .map((item) => {
      const value = Math.max(0, item.points[0]?.value || 0)
      const ratio = total <= 0 ? 0 : value / total
      const startAngle = cursor
      const endAngle = startAngle + Math.PI * 2 * ratio
      cursor = endAngle

      return {
        field: item.field,
        label: item.label,
        color: item.color,
        value,
        ratio,
        startAngle,
        endAngle
      }
    })
    .filter(item => item.value > 0)

  return {
    donut,
    innerRadiusRatio,
    showSliceLabels: options.pie?.showSliceLabels !== false,
    centerX,
    centerY,
    outerRadius,
    innerRadius,
    total,
    totalLabel: options.pie?.totalLabel,
    valueFormatter: options.pie?.valueFormatter,
    slices
  }
}

export const buildChartModel = (options: ZanChartOptions): ChartModel => {
  const type = options.type || 'bar'
  const orientation = resolveOrientation(options.orientation)
  const theme = resolveTheme(options.theme)
  const { width, height } = resolveSize(options)
  const allCategories = resolveCategories(options)
  const totalCategoryCount = allCategories.length
  const maxIndex = Math.max(0, totalCategoryCount - 1)
  const rawZoomStart = typeof options.zoomWindow?.startIndex === 'number' && Number.isFinite(options.zoomWindow.startIndex)
    ? Math.floor(options.zoomWindow.startIndex)
    : 0
  const rawZoomEnd = typeof options.zoomWindow?.endIndex === 'number' && Number.isFinite(options.zoomWindow.endIndex)
    ? Math.floor(options.zoomWindow.endIndex)
    : maxIndex
  const zoomStart = Math.max(0, Math.min(rawZoomStart, maxIndex))
  const zoomEnd = totalCategoryCount === 0
    ? 0
    : Math.max(zoomStart, Math.min(rawZoomEnd, maxIndex))
  const slicedRows = totalCategoryCount === 0 ? [] : options.data.slice(zoomStart, zoomEnd + 1)
  const categories = totalCategoryCount === 0 ? [] : allCategories.slice(zoomStart, zoomEnd + 1)
  const hiddenSeriesSet = new Set(options.hiddenSeries || [])

  const referenceLines = normalizeReferenceLines(options.referenceLines)
  const referenceAreas = normalizeReferenceAreas(options.referenceAreas)
  const needsSecondaryAxis = Boolean(
    options.series.some(item => item.yAxisIndex === 1)
    || referenceLines.some(item => item.axisIndex === 1)
    || referenceAreas.some(item => item.axisIndex === 1)
    || options.yAxes?.[1]
  )

  const axisConfig = resolveAxisConfig(options, needsSecondaryAxis)
  const baseMargins = resolveMargins(options.margins)
  const legendRows = options.showLegend === false
    ? 0
    : resolveLegendRows(
      options.series.map(item => item.label || item.field),
      Math.max(120, width - chartHeaderHorizontalPadding * 2)
    )
  const headerLayout = resolveHeaderLayout(options, legendRows)
  const margins = resolveLayoutMargins(baseMargins, headerLayout, needsSecondaryAxis, orientation)
  const plotWidth = Math.max(1, width - margins.left - margins.right)
  const plotHeight = Math.max(1, height - margins.top - margins.bottom)

  const stackState = new Map<string, { positive: number[]; negative: number[] }>()

  const series = options.series.map((item, seriesIndex) => {
    const field = item.field
    const axisIndex: 0 | 1 = item.yAxisIndex === 1 ? 1 : 0
    const label = item.label || field
    const color = theme.palette[seriesIndex % theme.palette.length]
    const stack = item.stack?.trim() || undefined
    const visible = !hiddenSeriesSet.has(field)
    const typeForSeries = resolveSeriesType(type, item.type)

    const points = slicedRows.map((row, rowIndex) => {
      const value = toFiniteNumber(row?.[field])
      let stackStart = 0
      let stackEnd = value

      if (visible && stack) {
        const stackKey = `${axisIndex}:${stack}`
        if (!stackState.has(stackKey)) {
          stackState.set(stackKey, {
            positive: Array.from({ length: slicedRows.length }, () => 0),
            negative: Array.from({ length: slicedRows.length }, () => 0)
          })
        }

        const state = stackState.get(stackKey)!
        if (value >= 0) {
          stackStart = state.positive[rowIndex]
          stackEnd = stackStart + value
          state.positive[rowIndex] = stackEnd
        } else {
          stackStart = state.negative[rowIndex]
          stackEnd = stackStart + value
          state.negative[rowIndex] = stackEnd
        }
      }

      return {
        category: categories[rowIndex] || `项目 ${zoomStart + rowIndex + 1}`,
        categoryIndex: zoomStart + rowIndex,
        value,
        axisIndex,
        stackStart,
        stackEnd
      }
    })

    return {
      field,
      label,
      type: typeForSeries,
      color,
      visible,
      stack,
      smooth: Boolean(item.smooth),
      showSymbol: item.showSymbol !== false,
      showLabel: Boolean(item.showLabel),
      yAxisIndex: axisIndex,
      labelFormatter: item.labelFormatter,
      points
    }
  })

  const yAxes = axisConfig.map((axis, index) => {
    const axisIndex = index === 1 ? 1 : 0
    const domain = resolveAxisDomain(series, referenceLines, referenceAreas, axis, axisIndex)

    return {
      index: axisIndex,
      position: axisIndex === 0 ? 'left' : 'right',
      name: axis?.name,
      formatter: axis?.formatter,
      minValue: domain.minValue,
      maxValue: domain.maxValue
    } satisfies ChartValueAxisModel
  })

  const pie = type === 'pie'
    ? buildPieModel(options, series, width, height, margins)
    : undefined
  const isEmpty = type === 'pie'
    ? !pie || pie.total <= 0 || pie.slices.length === 0
    : categories.length === 0 || series.every(item => !item.visible)
  const primaryAxis = yAxes[0]

  return {
    type,
    orientation,
    width,
    height,
    plotWidth,
    plotHeight,
    margins,
    categories,
    series,
    minValue: primaryAxis.minValue,
    maxValue: primaryAxis.maxValue,
    yAxes,
    referenceLines,
    referenceAreas,
    title: options.title,
    categoryField: options.categoryField,
    theme,
    showLegend: options.showLegend !== false,
    enableZoom: options.enableZoom !== false,
    legendRows,
    headerLayout,
    totalCategoryCount,
    visibleStartIndex: zoomStart,
    visibleEndIndex: zoomEnd,
    isEmpty,
    emptyState: normalizeEmptyState(options.emptyState),
    tooltip: {
      shared: type === 'pie' ? false : options.tooltip?.shared !== false,
      crosshair: type === 'pie' ? false : options.tooltip?.crosshair !== false,
      formatter: options.tooltip?.formatter
    },
    pie,
    xAxisFormatter: options.xAxisFormatter
  }
}
