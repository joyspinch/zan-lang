import { describe, expect, it } from 'vitest'
import { buildChartModel } from './model'

describe('buildChartModel', () => {
  it('creates normalized model with defaults', () => {
    const model = buildChartModel({
      categoryField: 'month',
      series: [{ field: 'sales' }],
      data: [
        { month: 'Jan', sales: 10 },
        { month: 'Feb', sales: '20' }
      ]
    })

    expect(model.type).toBe('bar')
    expect(model.categories).toEqual(['Jan', 'Feb'])
    expect(model.series[0]?.points[1]?.value).toBe(20)
    expect(model.maxValue).toBe(20)
  })

  it('keeps zero baseline for negative values', () => {
    const model = buildChartModel({
      type: 'line',
      categoryField: 'x',
      series: [{ field: 'v' }],
      data: [{ x: 'A', v: -5 }]
    })

    expect(model.minValue).toBe(-5)
    expect(model.maxValue).toBe(0)
  })

  it('applies zoom window slicing', () => {
    const model = buildChartModel({
      categoryField: 'x',
      series: [{ field: 'v' }],
      data: [
        { x: 'A', v: 1 },
        { x: 'B', v: 2 },
        { x: 'C', v: 3 }
      ],
      zoomWindow: {
        startIndex: 1,
        endIndex: 2
      }
    })

    expect(model.categories).toEqual(['B', 'C'])
    expect(model.visibleStartIndex).toBe(1)
    expect(model.visibleEndIndex).toBe(2)
    expect(model.totalCategoryCount).toBe(3)
  })

  it('supports combo chart series types', () => {
    const model = buildChartModel({
      type: 'combo',
      categoryField: 'month',
      series: [
        { field: 'sales', type: 'bar' },
        { field: 'trend', type: 'line' }
      ],
      data: [
        { month: 'Jan', sales: 10, trend: 8 },
        { month: 'Feb', sales: 20, trend: 16 }
      ]
    })

    expect(model.type).toBe('combo')
    expect(model.series.map(item => item.type)).toEqual(['bar', 'line'])
  })

  it('supports stacked series and dual y axes', () => {
    const model = buildChartModel({
      type: 'combo',
      categoryField: 'month',
      series: [
        { field: 'sales', type: 'bar', stack: 'amount' },
        { field: 'refunds', type: 'bar', stack: 'amount', showLabel: true },
        { field: 'rate', type: 'line', yAxisIndex: 1, smooth: true }
      ],
      data: [
        { month: 'Jan', sales: 10, refunds: 3, rate: 0.22 },
        { month: 'Feb', sales: 20, refunds: 4, rate: 0.35 }
      ],
      yAxes: [
        { name: '金额' },
        { name: '占比', formatter: value => `${Math.round(value * 100)}%` }
      ]
    })

    expect(model.yAxes).toHaveLength(2)
    expect(model.yAxes[0]).toMatchObject({ index: 0, maxValue: 24 })
    expect(model.yAxes[1]).toMatchObject({ index: 1, maxValue: 0.35 })
    expect(model.series[1]).toMatchObject({ stack: 'amount', showLabel: true })
    expect(model.series[1]?.points[0]).toMatchObject({
      axisIndex: 0,
      stackStart: 10,
      stackEnd: 13
    })
    expect(model.series[2]).toMatchObject({ yAxisIndex: 1, smooth: true })
    expect(model.series[2]?.points[1]).toMatchObject({
      axisIndex: 1,
      stackStart: 0,
      stackEnd: 0.35
    })
  })

  it('normalizes reference overlays and empty state metadata', () => {
    const model = buildChartModel({
      type: 'bar',
      orientation: 'horizontal',
      categoryField: 'name',
      series: [{ field: 'value', showLabel: true }],
      data: [],
      emptyState: {
        text: '暂无数据',
        subtext: '请调整筛选条件'
      },
      referenceLines: [{ value: 10, label: '目标值' }],
      referenceAreas: [{ start: 6, end: 8, label: '安全区间' }]
    })

    expect(model.orientation).toBe('horizontal')
    expect(model.isEmpty).toBe(true)
    expect(model.emptyState).toMatchObject({
      text: '暂无数据',
      subtext: '请调整筛选条件'
    })
    expect(model.referenceLines[0]).toMatchObject({
      value: 10,
      label: '目标值',
      axisIndex: 0
    })
    expect(model.referenceAreas[0]).toMatchObject({
      start: 6,
      end: 8,
      label: '安全区间',
      axisIndex: 0
    })
  })

  it('builds pie model metadata with donut slices and pie-specific tooltip behavior', () => {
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

    expect(model.type).toBe('pie')
    expect(model.tooltip).toMatchObject({
      shared: false,
      crosshair: false
    })
    expect(model.pie).toMatchObject({
      donut: true,
      total: 90,
      totalLabel: '总计'
    })
    expect(model.pie?.slices).toHaveLength(3)
    expect(model.pie?.slices[1]).toMatchObject({
      field: 'work',
      label: '工作',
      value: 40
    })
    expect(model.isEmpty).toBe(false)
  })

  it('builds header layout so legend rows stay below title on narrow widths', () => {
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

    expect(model.legendRows).toBeGreaterThan(1)
    expect(model.headerLayout.titleY).toBe(34)
    expect(model.headerLayout.legendY).toBe(53)
    expect(model.headerLayout.height).toBe(72)
    expect(model.margins.top).toBe(100)
  })

  it('excludes hidden series from pie total and recalculates slice ratios to 100%', () => {
    const model = buildChartModel({
      type: 'pie',
      categoryField: 'bucket',
      series: [
        { field: 'a', label: 'A' },
        { field: 'b', label: 'B' }
      ],
      hiddenSeries: ['a'],
      data: [{ bucket: 'today', a: 60, b: 40 }],
      pie: { donut: true }
    })

    expect(model.pie?.total).toBe(40)
    expect(model.pie?.slices).toHaveLength(1)
    expect(model.pie?.slices[0]?.ratio).toBe(1)
  })

  it('safely handles NaN/Infinity sizes, zoomWindow, and inverted axis domains', () => {
    const model = buildChartModel({
      type: 'bar',
      width: Infinity,
      height: NaN,
      categoryField: 'x',
      series: [{ field: 'v' }],
      data: [{ x: 'A', v: 10 }, { x: 'B', v: 20 }],
      zoomWindow: { startIndex: NaN, endIndex: NaN },
      yAxes: [{ min: 100, max: 20 }]
    })

    expect(model.width).toBe(640)
    expect(model.height).toBe(320)
    expect(model.categories).toEqual(['A', 'B'])
    expect(model.maxValue).toBeGreaterThan(model.minValue)
  })
})
