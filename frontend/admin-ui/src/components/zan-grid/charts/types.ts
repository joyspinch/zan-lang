export type ZanChartType = 'bar' | 'line' | 'area' | 'combo' | 'pie'
export type ZanChartSeriesType = 'bar' | 'line' | 'area'
export type ZanChartOrientation = 'vertical' | 'horizontal'

export interface ZanChartSeriesLabelContext {
  category: string
  index: number
  field: string
  label: string
}

export interface ZanChartSeries {
  field: string
  label?: string
  type?: ZanChartSeriesType
  stack?: string
  smooth?: boolean
  showSymbol?: boolean
  showLabel?: boolean
  yAxisIndex?: 0 | 1
  labelFormatter?: (value: number, context: ZanChartSeriesLabelContext) => string
}

export interface ZanChartPluginHooks {
  onLegendToggle?: (field: string, visible: boolean) => void
  onZoomChange?: (startIndex: number, endIndex: number) => void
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

export interface ZanChartZoomWindow {
  startIndex: number
  endIndex: number
}

export interface ZanChartMargins {
  top: number
  right: number
  bottom: number
  left: number
}

export interface ZanChartTheme {
  background: string
  border: string
  text: string
  axis: string
  grid: string
  palette: string[]
}

export interface ZanChartToolbarOptions {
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

export interface ZanChartAxisOptions {
  name?: string
  min?: number
  max?: number
  formatter?: (value: number) => string
}

export interface ZanChartReferenceLine {
  value: number
  label?: string
  color?: string
  lineDash?: string
  yAxisIndex?: 0 | 1
}

export interface ZanChartReferenceArea {
  start: number
  end: number
  label?: string
  color?: string
  opacity?: number
  yAxisIndex?: 0 | 1
}

export interface ZanChartEmptyState {
  text?: string
  subtext?: string
}

export interface ZanChartTooltipPointContext {
  chartType: 'cartesian'
  trigger: 'item'
  category: string
  categoryIndex: number
  field: string
  label: string
  color: string
  value: number
  formattedValue: string
  axisIndex: 0 | 1
}

export interface ZanChartTooltipPieContext {
  chartType: 'pie'
  trigger: 'item'
  category: string
  categoryIndex: number
  field: string
  label: string
  color: string
  value: number
  formattedValue: string
  axisIndex: 0
  ratio: number
  percentage: number
  percentageLabel: string
}

export interface ZanChartTooltipSharedContext {
  chartType: 'cartesian'
  trigger: 'shared'
  category: string
  categoryIndex: number
  points: ZanChartTooltipPointContext[]
}

export type ZanChartTooltipFormatterContext =
  | ZanChartTooltipPointContext
  | ZanChartTooltipPieContext
  | ZanChartTooltipSharedContext

export interface ZanChartTooltipOptions {
  shared?: boolean
  crosshair?: boolean
  formatter?: (context: ZanChartTooltipFormatterContext) => string
}

export interface ZanChartPieOptions {
  donut?: boolean
  innerRadiusRatio?: number
  showSliceLabels?: boolean
  totalLabel?: string
  valueFormatter?: (value: number) => string
}

export interface ZanChartOptions {
  type?: ZanChartType
  title?: string
  categoryField: string
  series: ZanChartSeries[]
  data: Array<Record<string, unknown>>
  width?: number
  height?: number
  autoFit?: boolean
  margins?: Partial<ZanChartMargins>
  theme?: Partial<ZanChartTheme>
  orientation?: ZanChartOrientation
  showLegend?: boolean
  hiddenSeries?: string[]
  enableZoom?: boolean
  zoomWindow?: ZanChartZoomWindow
  xAxisFormatter?: (value: string, index: number) => string
  yAxisFormatter?: (value: number) => string
  yAxes?: Array<Partial<ZanChartAxisOptions>>
  referenceLines?: ZanChartReferenceLine[]
  referenceAreas?: ZanChartReferenceArea[]
  emptyState?: ZanChartEmptyState
  tooltip?: ZanChartTooltipOptions
  pie?: ZanChartPieOptions
  toolbar?: ZanChartToolbarOptions
  hooks?: ZanChartPluginHooks
}

export interface ZanChartHandle {
  update: (options: Partial<ZanChartOptions> & { data?: Array<Record<string, unknown>> }) => void
  resetZoom: () => void
  toSvgString: () => string
  toDataUrl: (type?: 'image/png' | 'image/svg+xml') => Promise<string>
  download: (filename?: string, type?: 'image/png' | 'image/svg+xml') => Promise<void>
  destroy: () => void
}

export interface ChartPoint {
  category: string
  categoryIndex: number
  value: number
  axisIndex: 0 | 1
  stackStart: number
  stackEnd: number
}

export interface ChartSeriesModel {
  field: string
  label: string
  type: ZanChartSeriesType
  color: string
  visible: boolean
  stack?: string
  smooth: boolean
  showSymbol: boolean
  showLabel: boolean
  yAxisIndex: 0 | 1
  labelFormatter?: (value: number, context: ZanChartSeriesLabelContext) => string
  points: ChartPoint[]
}

export interface ChartValueAxisModel {
  index: 0 | 1
  position: 'left' | 'right'
  name?: string
  formatter?: (value: number) => string
  minValue: number
  maxValue: number
}

export interface ChartReferenceLineModel {
  value: number
  label?: string
  color: string
  lineDash: string
  axisIndex: 0 | 1
}

export interface ChartReferenceAreaModel {
  start: number
  end: number
  label?: string
  color: string
  opacity: number
  axisIndex: 0 | 1
}

export interface ChartEmptyStateModel {
  text: string
  subtext?: string
}

export interface ChartTooltipModel {
  shared: boolean
  crosshair: boolean
  formatter?: (context: ZanChartTooltipFormatterContext) => string
}

export interface ChartPieSliceModel {
  field: string
  label: string
  color: string
  value: number
  ratio: number
  startAngle: number
  endAngle: number
}

export interface ChartPieModel {
  donut: boolean
  innerRadiusRatio: number
  showSliceLabels: boolean
  centerX: number
  centerY: number
  outerRadius: number
  innerRadius: number
  total: number
  totalLabel?: string
  valueFormatter?: (value: number) => string
  slices: ChartPieSliceModel[]
}

export interface ChartHeaderLayoutModel {
  top: number
  height: number
  titleHeight: number
  titleY?: number
  legendHeight: number
  legendY?: number
  legendRowHeight: number
}

export interface ChartModel {
  type: ZanChartType
  orientation: ZanChartOrientation
  width: number
  height: number
  plotWidth: number
  plotHeight: number
  margins: ZanChartMargins
  categories: string[]
  series: ChartSeriesModel[]
  minValue: number
  maxValue: number
  yAxes: ChartValueAxisModel[]
  referenceLines: ChartReferenceLineModel[]
  referenceAreas: ChartReferenceAreaModel[]
  title?: string
  categoryField: string
  theme: ZanChartTheme
  showLegend: boolean
  enableZoom?: boolean
  legendRows: number
  headerLayout: ChartHeaderLayoutModel
  totalCategoryCount: number
  visibleStartIndex: number
  visibleEndIndex: number
  isEmpty: boolean
  emptyState: ChartEmptyStateModel
  tooltip: ChartTooltipModel
  pie?: ChartPieModel
  xAxisFormatter?: (value: string, index: number) => string
}
