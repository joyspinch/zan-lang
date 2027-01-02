import type {
  ChartModel,
  ChartPoint,
  ChartSeriesModel,
  ChartValueAxisModel,
  ZanChartTooltipPieContext,
  ZanChartTooltipPointContext,
  ZanChartTooltipSharedContext
} from './types.js'

export interface ResolvedTooltipContent {
  content: string
  isHtml: boolean
}

interface TooltipPointSelector {
  field: string
  categoryIndex: number
}

const round = (value: number) => {
  return Math.round(value * 100) / 100
}

const esc = (value: unknown) => {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

const sanitizeCssColor = (value: unknown, fallback = '#3b82f6') => {
  const raw = String(value ?? '').trim()
  if (/^(#[0-9a-fA-F]{3,8}|(?:rgb|rgba|hsl|hsla)\([0-9.,%\s/+-]+\)|[a-zA-Z]{1,32})$/.test(raw)) {
    return raw
  }
  return fallback
}

const getAxis = (model: ChartModel, axisIndex: 0 | 1): ChartValueAxisModel => {
  return model.yAxes.find(item => item.index === axisIndex) || model.yAxes[0]
}

const formatCartesianValue = (axis: ChartValueAxisModel, series: ChartSeriesModel, point: ChartPoint) => {
  if (series.labelFormatter) {
    return series.labelFormatter(point.value, {
      category: point.category,
      index: point.categoryIndex,
      field: series.field,
      label: series.label
    })
  }

  if (axis.formatter) {
    return axis.formatter(point.value)
  }

  return String(round(point.value))
}

const normalizeContent = (content: string, isHtml: boolean): ResolvedTooltipContent | null => {
  if (!content) {
    return null
  }

  return {
    content,
    isHtml
  }
}

const buildCartesianPointContext = (
  model: ChartModel,
  series: ChartSeriesModel,
  point: ChartPoint
): ZanChartTooltipPointContext => {
  const axis = getAxis(model, series.yAxisIndex)

  return {
    chartType: 'cartesian',
    trigger: 'item',
    category: point.category,
    categoryIndex: point.categoryIndex,
    field: series.field,
    label: series.label,
    color: series.color,
    value: point.value,
    formattedValue: formatCartesianValue(axis, series, point),
    axisIndex: series.yAxisIndex
  }
}

const buildPieContext = (model: ChartModel, field: string): ZanChartTooltipPieContext | null => {
  if (!model.pie) {
    return null
  }

  const slice = model.pie.slices.find(item => item.field === field)
  if (!slice) {
    return null
  }

  const formattedValue = model.pie.valueFormatter
    ? model.pie.valueFormatter(slice.value)
    : String(round(slice.value))
  const percentage = slice.ratio * 100

  return {
    chartType: 'pie',
    trigger: 'item',
    category: slice.label,
    categoryIndex: 0,
    field: slice.field,
    label: slice.label,
    color: slice.color,
    value: slice.value,
    formattedValue,
    axisIndex: 0,
    ratio: slice.ratio,
    percentage,
    percentageLabel: `${Math.round(percentage)}%`
  }
}

const buildDefaultSharedHtml = (context: ZanChartTooltipSharedContext) => {
  const rows = context.points
    .map(point => [
      '<div style="display:flex;align-items:center;justify-content:space-between;gap:12px">',
      `<span style="display:flex;align-items:center;gap:6px"><span style="width:8px;height:8px;border-radius:999px;background:${esc(sanitizeCssColor(point.color))};display:inline-block"></span>${esc(point.label)}</span>`,
      `<strong style="font-weight:600">${esc(point.formattedValue)}</strong>`,
      '</div>'
    ].join(''))
    .join('')

  if (!rows) {
    return ''
  }

  return [
    `<div style="font-weight:600;margin-bottom:6px">${esc(context.category)}</div>`,
    rows
  ].join('')
}

const buildDefaultItemText = (context: ZanChartTooltipPointContext | ZanChartTooltipPieContext) => {
  if (context.chartType === 'pie') {
    return `${context.label}: ${context.formattedValue} (${context.percentageLabel})`
  }

  return `${context.label} / ${context.category}: ${context.formattedValue}`
}

export const resolveSharedTooltipContent = (
  model: ChartModel,
  absoluteIndex: number
): ResolvedTooltipContent | null => {
  if (model.type === 'pie') {
    return null
  }

  const localIndex = absoluteIndex - model.visibleStartIndex
  const category = model.categories[localIndex]
  if (!category) {
    return null
  }

  const points = model.series
    .filter(item => item.visible)
    .map((series) => {
      const point = series.points.find(item => item.categoryIndex === absoluteIndex)
      return point ? buildCartesianPointContext(model, series, point) : null
    })
    .filter((item): item is ZanChartTooltipPointContext => Boolean(item))

  if (points.length === 0) {
    return null
  }

  const context: ZanChartTooltipSharedContext = {
    chartType: 'cartesian',
    trigger: 'shared',
    category,
    categoryIndex: absoluteIndex,
    points
  }

  if (model.tooltip.formatter) {
    return normalizeContent(model.tooltip.formatter(context), true)
  }

  return normalizeContent(buildDefaultSharedHtml(context), true)
}

export const resolveItemTooltipContent = (
  model: ChartModel,
  selector: TooltipPointSelector
): ResolvedTooltipContent | null => {
  if (model.type === 'pie') {
    const context = buildPieContext(model, selector.field)
    if (!context) {
      return null
    }

    if (model.tooltip.formatter) {
      return normalizeContent(model.tooltip.formatter(context), true)
    }

    return normalizeContent(buildDefaultItemText(context), false)
  }

  const series = model.series.find(item => item.field === selector.field && item.visible)
  const point = series?.points.find(item => item.categoryIndex === selector.categoryIndex)
  if (!series || !point) {
    return null
  }

  const context = buildCartesianPointContext(model, series, point)
  if (model.tooltip.formatter) {
    return normalizeContent(model.tooltip.formatter(context), true)
  }

  return normalizeContent(buildDefaultItemText(context), false)
}
