import { describe, expect, it } from 'vitest'
import { defaultTheme, resolveChartTheme, sameTheme } from './theme'
import { buildChartModel } from './model'
import { renderChartSvg } from './renderSvg'

const styles = (values: Record<string, string>) => ({
  getPropertyValue: (name: string) => values[name] || ''
})

describe('container theme', () => {
  it('uses concrete skin colors in exported charts, with defaults for missing series', () => {
    const theme = resolveChartTheme(styles({
      '--primary-color': '212 173 85',
      '--zan-chart-series-2': '52, 211, 153',
      '--base-text-color': '245 241 232'
    }))
    expect(theme.palette).toEqual(['rgb(212, 173, 85)', 'rgb(52, 211, 153)', ...defaultTheme.palette.slice(2)])
    expect(theme.axis).toBe('rgba(245, 241, 232, 0.64)')
    const svg = renderChartSvg(buildChartModel({
      theme, type: 'bar', categoryField: 'name', series: [{ field: 'total' }],
      data: [{ name: 'A', total: 12 }]
    }))
    expect(svg).toContain('fill="rgb(212, 173, 85)"')
    expect(svg).not.toContain('var(--')
  })

  it('preserves explicit palettes and standalone defaults', () => {
    const palette = ['#ab1234', '#123456']
    const themed = resolveChartTheme(styles({ '--primary-color': '212 173 85' }), { palette })
    expect(themed.palette).toEqual(palette)
    expect(themed.palette).not.toBe(palette)
    expect(resolveChartTheme(null, { palette: [] })).toEqual(defaultTheme)
  })

  it('skips identical observer updates and detects palette-only changes', () => {
    const first = resolveChartTheme(styles({ '--primary-color': '43 92 255' }))
    expect(sameTheme(first, resolveChartTheme(styles({ '--primary-color': '43,92,255' })))).toBe(true)
    expect(sameTheme(first, resolveChartTheme(styles({ '--primary-color': '153 83 30' })))).toBe(false)
    expect(sameTheme(first, { ...first, text: '#fff' })).toBe(false)
  })
})
