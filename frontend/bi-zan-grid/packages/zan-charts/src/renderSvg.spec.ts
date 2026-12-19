import { describe, expect, it } from 'vitest'
import { buildChartModel } from './model'
import { renderChartSvg } from './renderSvg'

describe('renderChartSvg', () => {
  it('enables the displayed zoom handles by default and honors explicit opt-out', () => {
    const options = {
      type: 'bar' as const, categoryField: 'name', series: [{ field: 'total' }],
      data: [{ name: 'A', total: 12 }, { name: 'B', total: 14 }]
    }
    const model = buildChartModel(options)
    expect(model.enableZoom).toBe(true)
    expect(renderChartSvg(model)).toContain('zan-chart-brush-handle-left')
    const disabled = buildChartModel({ ...options, enableZoom: false })
    expect(disabled.enableZoom).toBe(false)
    expect(renderChartSvg(disabled)).not.toContain('zan-chart-brush-handle-left')
  })

  it('renders bar chart svg with rects', () => {
    const model = buildChartModel({
      type: 'bar',
      categoryField: 'name',
      series: [{ field: 'value' }],
      data: [{ name: 'A', value: 12 }]
    })

    const svg = renderChartSvg(model)
    expect(svg).toContain('<svg')
    expect(svg).toContain('<rect')
  })

  it('renders line chart path', () => {
    const model = buildChartModel({
      type: 'line',
      categoryField: 'name',
      series: [{ field: 'value' }],
      data: [
        { name: 'A', value: 1 },
        { name: 'B', value: 2 }
      ]
    })

    const svg = renderChartSvg(model)
    expect(svg).toContain('<path')
  })

  it('renders combo chart with bars and line path', () => {
    const model = buildChartModel({
      type: 'combo',
      categoryField: 'name',
      series: [
        { field: 'value', type: 'bar' },
        { field: 'trend', type: 'line' }
      ],
      data: [
        { name: 'A', value: 1, trend: 1.2 },
        { name: 'B', value: 2, trend: 1.8 }
      ]
    })

    const svg = renderChartSvg(model)
    expect(svg).toContain('<rect')
    expect(svg).toContain('<path')
  })

  it('renders smooth lines, secondary axis and reference overlays', () => {
    const model = buildChartModel({
      type: 'combo',
      categoryField: 'month',
      series: [
        { field: 'sales', type: 'bar', showLabel: true },
        { field: 'rate', type: 'line', yAxisIndex: 1, smooth: true, showLabel: true }
      ],
      data: [
        { month: 'Jan', sales: 10, rate: 0.21 },
        { month: 'Feb', sales: 14, rate: 0.36 },
        { month: 'Mar', sales: 18, rate: 0.42 }
      ],
      yAxes: [{ name: '金额' }, { name: '转化率' }],
      referenceLines: [{ value: 12, label: '目标线' }],
      referenceAreas: [{ start: 8, end: 15, label: '目标区间' }]
    })

    const svg = renderChartSvg(model)
    expect(svg).toContain('zan-chart-axis-right')
    expect(svg).toContain('zan-chart-reference-line')
    expect(svg).toContain('zan-chart-reference-area')
    expect(svg).toContain('zan-chart-data-label')
    expect(svg).toContain('C ')
  })

  it('renders empty state for empty datasets', () => {
    const model = buildChartModel({
      type: 'bar',
      categoryField: 'name',
      series: [{ field: 'value' }],
      data: [],
      emptyState: {
        text: '暂无数据',
        subtext: '请稍后重试'
      }
    })

    const svg = renderChartSvg(model)
    expect(svg).toContain('zan-chart-empty-state')
    expect(svg).toContain('暂无数据')
    expect(svg).toContain('请稍后重试')
  })

  it('renders horizontal orientation marker for bar charts', () => {
    const model = buildChartModel({
      type: 'bar',
      orientation: 'horizontal',
      categoryField: 'department',
      series: [{ field: 'count', showLabel: true }],
      data: [{ department: '技术部', count: 18 }]
    })

    const svg = renderChartSvg(model)
    expect(svg).toContain('data-orientation="horizontal"')
    expect(svg).toContain('zan-chart-data-label')
  })

  it('renders pie svg with donut center and slice labels', () => {
    const model = buildChartModel({
      type: 'pie',
      categoryField: 'bucket',
      series: [
        { field: 'study', label: '学习' },
        { field: 'work', label: '工作' },
        { field: 'rest', label: '休息' }
      ],
      data: [{ bucket: 'today', study: 20, work: 40, rest: 30 }],
      pie: {
        donut: true,
        totalLabel: '总计'
      }
    })

    const svg = renderChartSvg(model)
    expect(svg).toContain('<path')
    expect(svg).toContain('学习: 20 (22%)')
    expect(svg).toContain('总计')
    expect(svg).toContain('90')
  })

  it('renders legend below title using header layout on narrow widths', () => {
    const model = buildChartModel({
      type: 'bar',
      title: '趋势概览',
      width: 260,
      categoryField: 'month',
      series: [
        { field: 'sales', label: '销售额同比增长' },
        { field: 'profit', label: '利润率环比变化' },
        { field: 'refund', label: '退款金额趋势' }
      ],
      data: [{ month: 'Jan', sales: 10, profit: 20, refund: 5 }]
    })

    const svg = renderChartSvg(model)
    expect(svg).toContain('>趋势概览</text>')
    expect(svg).toContain('y="34"')
    expect(svg).toContain('x="16" y="34"')
    expect(svg).toContain('class="zan-chart-legend-item"')
    expect(svg).toContain('y="53"')
  })

  it('keeps the top axis tick clear of the legend row', () => {
    const model = buildChartModel({
      type: 'combo',
      title: '线索体量与转化率',
      width: 960,
      height: 400,
      categoryField: 'window',
      data: [
        { window: 'W05', directLeads: 280, channelLeads: 175, conversionRate: 31 },
        { window: 'W06', directLeads: 300, channelLeads: 190, conversionRate: 33 },
        { window: 'W07', directLeads: 325, channelLeads: 205, conversionRate: 34 },
        { window: 'W08', directLeads: 340, channelLeads: 210, conversionRate: 36 },
        { window: 'W09', directLeads: 360, channelLeads: 235, conversionRate: 38 }
      ],
      series: [
        { field: 'directLeads', label: '直营线索', type: 'bar', stack: 'lead-volume' },
        { field: 'channelLeads', label: '渠道线索', type: 'bar', stack: 'lead-volume' },
        { field: 'conversionRate', label: '转化率', type: 'line', yAxisIndex: 1, smooth: true }
      ],
      yAxes: [
        { formatter: value => String(Math.round(value)) },
        { formatter: value => `${Math.round(value)}%` }
      ],
      margins: {
        top: 36,
        right: 64,
        bottom: 44,
        left: 56
      }
    })

    const svg = renderChartSvg(model)
    const legendMatch = svg.match(/>直营线索<\/text>/)
    const tickMatch = svg.match(/y="([^"]+)" text-anchor="end" fill="[^"]+" font-size="10">595<\/text>/)
    const legendYMatch = legendMatch
      ? svg.slice(0, legendMatch.index).match(/y="([^"]+)" fill="[^"]+" font-size="12"$/)
      : null

    expect(legendYMatch?.[1]).toBeDefined()
    expect(tickMatch?.[1]).toBeDefined()
    expect(Number(tickMatch?.[1]) - Number(legendYMatch?.[1])).toBeGreaterThanOrEqual(18)
  })

  it('does not render vertical axis names when legend is already present', () => {
    const model = buildChartModel({
      type: 'combo',
      title: '下载与注册趋势',
      categoryField: 'time',
      data: [
        { time: '06:00', download: 4623, register: 2208 },
        { time: '08:00', download: 6145, register: 2016 }
      ],
      series: [
        { field: 'download', label: '下载量', type: 'area' },
        { field: 'register', label: '注册量', type: 'line', yAxisIndex: 1 }
      ],
      yAxes: [
        { name: '下载量轴' },
        { name: '注册量轴' }
      ]
    })

    const svg = renderChartSvg(model)
    expect(svg).not.toContain('下载量轴')
    expect(svg).not.toContain('注册量轴')
  })

  it('renders horizontal axis name when it still adds information', () => {
    const model = buildChartModel({
      type: 'bar',
      orientation: 'horizontal',
      categoryField: 'department',
      data: [{ department: '技术部', count: 18 }],
      series: [{ field: 'count', label: '工单数', showLabel: true }],
      yAxes: [{ name: '处理量' }]
    })

    const svg = renderChartSvg(model)
    expect(svg).toContain('处理量')
  })

  it('escapes untrusted color and theme attributes to prevent SVG XSS', () => {
    const model = buildChartModel({
      type: 'bar',
      title: '测试" onclick="alert(1)',
      categoryField: 'name',
      series: [{ field: 'value' }],
      data: [{ name: 'A', value: 10 }],
      theme: {
        background: '#fff" onload="alert(1)',
        palette: ['#3b82f6" onmouseover="alert(1)']
      },
      referenceLines: [{ value: 5, color: 'red" onclick="evil()' }]
    })

    const svg = renderChartSvg(model)
    expect(svg).not.toContain('onload="alert(1)')
    expect(svg).not.toContain('onmouseover="alert(1)')
    expect(svg).not.toContain('onclick="evil()')
    expect(svg).toContain('&quot;')
  })

  it('renders a non-degenerate dual-arc path for a 100% single-slice small donut', () => {
    const model = buildChartModel({
      type: 'pie',
      width: 240,
      height: 160,
      categoryField: 'bucket',
      series: [{ field: 'only', label: '唯一' }],
      data: [{ bucket: 'today', only: 50 }],
      pie: { donut: true }
    })

    const svg = renderChartSvg(model)
    const pathMatch = svg.match(/<path d="([^"]+)"/)
    expect(pathMatch?.[1]).toBeDefined()
    expect((pathMatch?.[1].match(/A /g) || []).length).toBe(4)
  })

  it('emits transparent hit targets when showSymbol is false and clamps single-point brush', () => {
    const model = buildChartModel({
      type: 'line',
      categoryField: 'x',
      series: [{ field: 'v', showSymbol: false }],
      data: [{ x: 'A', v: 1 }, { x: 'B', v: 2 }, { x: 'C', v: 3 }],
      enableZoom: true,
      zoomWindow: { startIndex: 2, endIndex: 2 }
    })

    const svg = renderChartSvg(model)
    expect(svg).toContain('zan-chart-hit-target')
    expect(svg).toContain('data-category-index="2"')
    const brushSel = svg.match(/class="zan-chart-brush-selection" x="([^"]+)" y="[^"]+" width="([^"]+)"/)
    expect(Number(brushSel?.[2])).toBeLessThanOrEqual(model.plotWidth)
    expect(Number(brushSel?.[1]) + Number(brushSel?.[2])).toBeLessThanOrEqual(model.margins.left + model.plotWidth + 0.01)
  })

  it('thins dense vertical X-axis category labels to avoid overlap', () => {
    const denseData = Array.from({ length: 60 }, (_, idx) => ({
      x: `11-${String((idx % 30) + 1).padStart(2, '0')}`,
      v: idx + 1
    }))
    const model = buildChartModel({
      type: 'bar',
      width: 520,
      height: 260,
      categoryField: 'x',
      series: [{ field: 'v', label: 'V' }],
      data: denseData
    })

    const svg = renderChartSvg(model)
    const xAxisLabels = svg.match(/<text x="[^"]+" y="[^"]+" text-anchor="middle" fill="[^"]+" font-size="11">/g) || []
    expect(xAxisLabels.length).toBeGreaterThanOrEqual(2)
    expect(xAxisLabels.length).toBeLessThan(denseData.length)
  })
})
