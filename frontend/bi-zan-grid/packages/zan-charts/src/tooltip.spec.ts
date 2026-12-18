import { describe, expect, it } from 'vitest'
import { buildChartModel } from './model'
import { resolveItemTooltipContent, resolveSharedTooltipContent } from './tooltip'

describe('tooltip helpers', () => {
  it('uses custom formatter for shared cartesian tooltips', () => {
    const model = buildChartModel({
      type: 'combo',
      categoryField: 'hour',
      data: [
        { hour: '09:00', requests: 120, avgMs: 86 }
      ],
      series: [
        { field: 'requests', label: '请求数', type: 'bar' },
        { field: 'avgMs', label: '平均耗时', type: 'line', yAxisIndex: 1 }
      ],
      yAxes: [
        { formatter: value => String(Math.round(value)) },
        { formatter: value => `${Math.round(value)}ms` }
      ],
      tooltip: {
        shared: true,
        formatter: context => {
          if (context.trigger !== 'shared') {
            return ''
          }

          return `${context.category}|${context.points.map(point => `${point.label}:${point.formattedValue}`).join(',')}`
        }
      }
    })

    expect(resolveSharedTooltipContent(model, 0)).toEqual({
      content: '09:00|请求数:120,平均耗时:86ms',
      isHtml: true
    })
  })

  it('uses custom formatter for item cartesian tooltips', () => {
    const model = buildChartModel({
      type: 'line',
      categoryField: 'route',
      data: [
        { route: '/api/login', successRate: 98.6 }
      ],
      series: [
        {
          field: 'successRate',
          label: '成功率',
          labelFormatter: value => `${value.toFixed(1)}%`
        }
      ],
      tooltip: {
        shared: false,
        formatter: context => {
          if (context.trigger !== 'item' || context.chartType !== 'cartesian') {
            return ''
          }

          return `<strong>${context.category}</strong>: ${context.formattedValue}`
        }
      }
    })

    expect(resolveItemTooltipContent(model, { field: 'successRate', categoryIndex: 0 })).toEqual({
      content: '<strong>/api/login</strong>: 98.6%',
      isHtml: true
    })
  })

  it('uses custom formatter for pie tooltips with ratio metadata', () => {
    const model = buildChartModel({
      type: 'pie',
      categoryField: 'bucket',
      data: [
        { bucket: 'today', ok: 20, error: 12 }
      ],
      series: [
        { field: 'ok', label: '2xx' },
        { field: 'error', label: '5xx' }
      ],
      pie: {
        donut: true,
        valueFormatter: value => `${value}次`
      },
      tooltip: {
        formatter: context => {
          if (context.trigger !== 'item' || context.chartType !== 'pie') {
            return ''
          }

          return `${context.label}|${context.formattedValue}|${context.percentageLabel}`
        }
      }
    })

    expect(resolveItemTooltipContent(model, { field: 'error', categoryIndex: 0 })).toEqual({
      content: '5xx|12次|38%',
      isHtml: true
    })
  })

  it('sanitizes malicious series colors in default shared tooltip html', () => {
    const model = buildChartModel({
      type: 'bar',
      categoryField: 'x',
      series: [{ field: 'v', label: '<b>V</b>' }],
      data: [{ x: '<img src=x>', v: 10 }],
      theme: { palette: ['red"><script>alert(1)</script>'] }
    })

    const resolved = resolveSharedTooltipContent(model, 0)
    expect(resolved?.isHtml).toBe(true)
    expect(resolved?.content).not.toContain('<script>')
    expect(resolved?.content).not.toContain('<img')
    expect(resolved?.content).toContain('background:#3b82f6')
  })
})
