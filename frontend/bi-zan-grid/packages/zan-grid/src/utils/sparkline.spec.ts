import { describe, expect, it } from 'vitest'
import { buildSparklineRenderData } from './sparkline'

describe('sparkline utils', () => {
  it('normalizes array values into line points', () => {
    const result = buildSparklineRenderData({
      values: [2, '4', null, 'bad', 8],
      width: 80,
      height: 20
    })

    expect(result?.type).toBe('line')
    expect(result?.values).toEqual([2, 4, 8])
    expect(result?.linePoints.split(' ')).toHaveLength(3)
    expect(result?.lastValue).toBe(8)
  })

  it('supports string values and area data', () => {
    const result = buildSparklineRenderData({
      values: '1, 2; 3|4',
      type: 'area'
    })

    expect(result?.type).toBe('area')
    expect(result?.values).toEqual([1, 2, 3, 4])
    expect(result?.areaPoints).toContain(result?.linePoints || '')
  })

  it('builds bar geometry with negative markers', () => {
    const result = buildSparklineRenderData({
      values: [-3, 0, 6],
      type: 'bar',
      width: 60,
      height: 24
    })

    expect(result?.type).toBe('bar')
    expect(result?.bars).toHaveLength(3)
    expect(result?.bars[0].negative).toBe(true)
    expect(result?.bars[2].negative).toBe(false)
  })

  it('returns null for empty or invalid values', () => {
    expect(buildSparklineRenderData({ values: [] })).toBeNull()
    expect(buildSparklineRenderData({ values: 'a,b,c' })).toBeNull()
  })
})
