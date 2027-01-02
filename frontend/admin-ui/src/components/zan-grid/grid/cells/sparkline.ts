import type { GridSparklineOptions, GridSparklineType } from '../types'
import { parseStrictNumber } from '../pipeline/number'

export interface GridSparklineRenderOptions extends GridSparklineOptions {
  values: any
}

export interface GridSparklineRenderResult {
  type: GridSparklineType
  values: number[]
  width: number
  height: number
  min: number
  max: number
  lastValue: number | null
  linePoints: string
  areaPoints: string
  bars: Array<{
    x: number
    y: number
    width: number
    height: number
    value: number
    negative: boolean
  }>
}

const DEFAULT_WIDTH = 96
const DEFAULT_HEIGHT = 26
const DEFAULT_STROKE_WIDTH = 2

const toFiniteNumber = (value: any): number | null => parseStrictNumber(value)

const normalizeValues = (input: any): number[] => {
  if (Array.isArray(input)) {
    return input
      .map(toFiniteNumber)
      .filter((value): value is number => value !== null)
  }

  if (typeof input === 'string') {
    return input
      .split(/[,\s;|]+/)
      .map(toFiniteNumber)
      .filter((value): value is number => value !== null)
  }

  const single = toFiniteNumber(input)
  return single === null ? [] : [single]
}

const normalizeType = (type: GridSparklineOptions['type']): GridSparklineType => {
  if (type === 'area' || type === 'bar') {
    return type
  }
  return 'line'
}

const normalizePositiveInteger = (value: any, fallback: number, min: number) => {
  const numeric = Number(value)
  if (!Number.isFinite(numeric)) {
    return fallback
  }
  return Math.max(min, Math.round(numeric))
}

const round = (value: number) => Math.round(value * 100) / 100

const scaleY = (value: number, min: number, max: number, height: number, padding: number) => {
  if (max === min) {
    return round(height / 2)
  }

  const ratio = (value - min) / (max - min)
  return round(height - padding - ratio * (height - padding * 2))
}

export const buildSparklineRenderData = (
  options: GridSparklineRenderOptions
): GridSparklineRenderResult | null => {
  const values = normalizeValues(options.values)
  if (values.length === 0) {
    return null
  }

  const width = normalizePositiveInteger(options.width, DEFAULT_WIDTH, 24)
  const height = normalizePositiveInteger(options.height, DEFAULT_HEIGHT, 12)
  const strokeWidth = normalizePositiveInteger(options.strokeWidth, DEFAULT_STROKE_WIDTH, 1)
  const padding = Math.max(2, Math.ceil(strokeWidth))
  const min = Math.min(...values, 0)
  const max = Math.max(...values, 0)
  const xStep = values.length > 1 ? (width - padding * 2) / (values.length - 1) : 0
  const linePoints = values.map((value, index) => {
    const x = values.length > 1 ? padding + xStep * index : width / 2
    return `${round(x)},${scaleY(value, min, max, height, padding)}`
  }).join(' ')
  const zeroY = scaleY(0, min, max, height, padding)
  const areaPoints = linePoints
    ? `${padding},${zeroY} ${linePoints} ${width - padding},${zeroY}`
    : ''
  const barGap = values.length > 12 ? 1 : 2
  const rawBarWidth = (width - padding * 2 - barGap * Math.max(0, values.length - 1)) / values.length
  const barWidth = Math.max(1, rawBarWidth)
  const bars = values.map((value, index) => {
    const y = scaleY(value, min, max, height, padding)
    const x = padding + index * (barWidth + barGap)
    return {
      x: round(x),
      y: round(Math.min(y, zeroY)),
      width: round(barWidth),
      height: Math.max(1, round(Math.abs(zeroY - y))),
      value,
      negative: value < 0
    }
  })

  return {
    type: normalizeType(options.type),
    values,
    width,
    height,
    min,
    max,
    lastValue: values[values.length - 1] ?? null,
    linePoints,
    areaPoints,
    bars
  }
}
