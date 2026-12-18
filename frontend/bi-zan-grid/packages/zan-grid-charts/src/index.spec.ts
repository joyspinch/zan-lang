import { describe, expect, it, vi } from 'vitest'

const mocked = vi.hoisted(() => ({
  createChart: vi.fn(() => ({
    update: vi.fn(),
    resetZoom: vi.fn(),
    toSvgString: vi.fn(() => '<svg></svg>'),
    toDataUrl: vi.fn(async () => 'data:image/png;base64,mock'),
    download: vi.fn(async () => {}),
    destroy: vi.fn()
  }))
}))

vi.mock('zan-charts', () => ({
  createChart: mocked.createChart
}))

import { buildGridPivotChartCandidate, buildGridRangeChartCandidate, createGridRangeChart } from './index'

describe('createGridRangeChart', () => {
  it('builds range chart candidate from selected range data', () => {
    expect(buildGridRangeChartCandidate({
      columns: [
        { field: 'department', header: '部门' },
        { field: 'sales', header: '销售额', type: 'number' },
        { field: 'profit', header: '利润', type: 'number' }
      ],
      rows: [
        { department: '技术', sales: 12, profit: 5 },
        { department: '人事', sales: 8, profit: 3 }
      ],
      fieldOrder: ['department', 'sales', 'profit']
    })).toEqual({
      columns: [
        { field: 'department', header: '部门' },
        { field: 'sales', header: '销售额' },
        { field: 'profit', header: '利润' }
      ],
      rows: [
        { department: '技术', sales: 12, profit: 5 },
        { department: '人事', sales: 8, profit: 3 }
      ],
      categoryField: 'department',
      valueFields: ['sales', 'profit']
    })
  })

  it('returns null when selected range lacks category or value columns', () => {
    expect(buildGridRangeChartCandidate({
      columns: [
        { field: 'sales', header: '销售额', type: 'number' }
      ],
      rows: [
        { sales: 12 }
      ],
      fieldOrder: ['sales']
    })).toBeNull()

    expect(buildGridRangeChartCandidate({
      columns: [
        { field: 'department', header: '部门' }
      ],
      rows: [
        { department: '技术' }
      ],
      fieldOrder: ['department']
    })).toBeNull()
  })

  it('maps payload to chart options and series labels', () => {
    const container = {} as HTMLElement

    createGridRangeChart({
      columns: [
        { field: 'department', header: 'Department' },
        { field: 'sales', header: 'Sales Amount' }
      ],
      categoryField: 'department',
      valueFields: ['sales'],
      data: [
        { department: 'Tech', sales: 12 },
        { department: 'HR', sales: 8 }
      ],
      options: {
        container,
        title: 'Dept Sales',
        type: 'line',
        enableZoom: true,
        hiddenSeries: ['sales'],
        hooks: {
          onLegendToggle: vi.fn()
        }
      }
    })

    expect(mocked.createChart).toHaveBeenCalledTimes(1)
    const [calledContainer, calledOptions] = mocked.createChart.mock.calls[0]
    expect(calledContainer).toBe(container)
    expect(calledOptions).toMatchObject({
      type: 'line',
      title: 'Dept Sales',
      categoryField: 'department',
      enableZoom: true,
      hiddenSeries: ['sales'],
      series: [{ field: 'sales', label: 'Sales Amount' }]
    })
  })

  it('throws when container is missing', () => {
    expect(() => createGridRangeChart({
      categoryField: 'department',
      valueFields: ['sales'],
      data: []
    })).toThrow('createGridRangeChart 需要 options.container')
  })

  it('passes combo chart type through', () => {
    const container = {} as HTMLElement

    createGridRangeChart({
      categoryField: 'department',
      valueFields: ['sales', 'trend'],
      data: [{ department: 'Tech', sales: 12, trend: 10 }],
      options: {
        container,
        type: 'combo'
      }
    })

    const [, calledOptions] = mocked.createChart.mock.calls.at(-1) || []
    expect(calledOptions.type).toBe('combo')
    expect(calledOptions.series).toEqual([
      { field: 'sales', label: 'sales', type: 'bar' },
      { field: 'trend', label: 'trend', type: 'line' }
    ])
  })

  it('passes advanced chart options through to zan-charts', () => {
    const container = {} as HTMLElement

    createGridRangeChart({
      categoryField: 'department',
      valueFields: ['sales'],
      data: [{ department: 'Tech', sales: 12 }],
      options: {
        container,
        type: 'bar',
        orientation: 'horizontal',
        yAxes: [{ name: '金额' }],
        referenceLines: [{ value: 10, label: '目标值' }],
        referenceAreas: [{ start: 8, end: 15, label: '目标区间' }],
        emptyState: { text: '暂无数据' },
        tooltip: { shared: true, crosshair: false }
      }
    })

    const [, calledOptions] = mocked.createChart.mock.calls.at(-1) || []
    expect(calledOptions).toMatchObject({
      orientation: 'horizontal',
      yAxes: [{ name: '金额' }],
      referenceLines: [{ value: 10, label: '目标值' }],
      referenceAreas: [{ start: 8, end: 15, label: '目标区间' }],
      emptyState: { text: '暂无数据' },
      tooltip: { shared: true, crosshair: false }
    })
  })

  it('builds pivot chart candidate from client pivot rows and columns', () => {
    expect(buildGridPivotChartCandidate({
      columns: [
        { field: '__pivot_group__:country', header: '国家' },
        { field: '启用::score', header: '分数 (求和)', type: 'number' },
        { field: '暂停::score', header: '分数 (求和)', type: 'number' },
        { field: '__pivot_total__::score', header: '分数 (求和)', type: 'number' }
      ],
      rows: [
        {
          __kind: 'pivot',
          '__pivot_group__:country': 'CN',
          '启用::score': 10,
          '暂停::score': 20,
          '__pivot_total__::score': 30
        },
        {
          __kind: 'pivot',
          '__pivot_group__:country': 'US',
          '启用::score': 80,
          '__pivot_total__::score': 80
        }
      ]
    })).toEqual({
      columns: [
        { field: '__pivot_group__:country', header: '国家' },
        { field: '启用::score', header: '分数 (求和)' },
        { field: '暂停::score', header: '分数 (求和)' },
        { field: '__pivot_total__::score', header: '分数 (求和)' }
      ],
      rows: [
        {
          '__pivot_group__:country': 'CN',
          '启用::score': 10,
          '暂停::score': 20,
          '__pivot_total__::score': 30
        },
        {
          '__pivot_group__:country': 'US',
          '启用::score': 80,
          '暂停::score': 0,
          '__pivot_total__::score': 80
        }
      ],
      categoryField: '__pivot_group__:country',
      valueFields: ['启用::score', '暂停::score', '__pivot_total__::score']
    })
  })

  it('does not build pivot chart candidate outside client pivot output', () => {
    expect(buildGridPivotChartCandidate({
      columns: [{ field: 'country', header: '国家' }, { field: 'score', type: 'number' }],
      rows: [{ country: 'CN', score: 10 }]
    })).toBeNull()

    expect(buildGridPivotChartCandidate({
      columns: [{ field: '__pivot_group__:country', header: '国家' }],
      rows: [{ __kind: 'pivot', '__pivot_group__:country': 'CN' }]
    })).toBeNull()
  })

  it('respects empty title, autoFit override, and per-series options', () => {
    const container = {} as HTMLElement

    createGridRangeChart({
      categoryField: 'month',
      valueFields: ['sales', 'rate'],
      data: [{ month: 'Jan', sales: 10, rate: 0.25 }],
      options: {
        container,
        title: '',
        autoFit: true,
        type: 'combo',
        seriesOptions: {
          rate: { yAxisIndex: 1, smooth: true, showLabel: true }
        }
      }
    })

    const [, calledOptions] = mocked.createChart.mock.calls.at(-1) || []
    expect(calledOptions.title).toBe('')
    expect(calledOptions.autoFit).toBe(true)
    expect(calledOptions.series[1]).toMatchObject({
      field: 'rate',
      yAxisIndex: 1,
      smooth: true,
      showLabel: true
    })
  })
})
