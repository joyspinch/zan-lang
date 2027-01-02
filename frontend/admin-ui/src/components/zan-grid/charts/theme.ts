import type { ZanChartMargins, ZanChartTheme } from './types.js'

export const defaultMargins: ZanChartMargins = {
  top: 28,
  right: 16,
  bottom: 32,
  left: 44
}

export const defaultTheme: ZanChartTheme = {
  background: '#ffffff',
  border: '#e5e7eb',
  text: '#111827',
  axis: '#6b7280',
  grid: '#f3f4f6',
  palette: ['#3b82f6', '#10b981', '#f59e0b', '#8b5cf6', '#ef4444', '#14b8a6']
}

type ThemeStyles = Pick<CSSStyleDeclaration, 'getPropertyValue'> | null

const isRgbTriplet = (value: string) => {
  return /^\d{1,3}(?:\.\d+)?[\s,]+\d{1,3}(?:\.\d+)?[\s,]+\d{1,3}(?:\.\d+)?$/.test(value)
}

const rgbVarToColor = (styles: ThemeStyles, name: string, fallback: string) => {
  const value = styles?.getPropertyValue(name).trim() || ''
  if (!value) {
    return fallback
  }
  if (isRgbTriplet(value)) {
    const parts = value.split(/[\s,]+/).slice(0, 3)
    return `rgb(${parts.join(', ')})`
  }
  return value
}

const rgbaVarToColor = (styles: ThemeStyles, name: string, alpha: number, fallback: string) => {
  const value = styles?.getPropertyValue(name).trim() || ''
  if (!value) {
    return fallback
  }
  if (isRgbTriplet(value)) {
    const parts = value.split(/[\s,]+/).slice(0, 3)
    return `rgba(${parts[0]}, ${parts[1]}, ${parts[2]}, ${alpha})`
  }
  return fallback
}

export const resolveChartTheme = (
  styles: ThemeStyles,
  theme?: Partial<ZanChartTheme>
): ZanChartTheme => {
  return {
    background: theme?.background || rgbVarToColor(styles, '--container-bg-color', '#ffffff'),
    border: theme?.border || rgbaVarToColor(styles, '--base-text-color', 0.12, '#e5e7eb'),
    text: theme?.text || rgbVarToColor(styles, '--base-text-color', '#111827'),
    axis: theme?.axis || rgbaVarToColor(styles, '--base-text-color', 0.64, '#6b7280'),
    grid: theme?.grid || rgbaVarToColor(styles, '--base-text-color', 0.08, '#f3f4f6'),
    palette: theme?.palette?.length
      ? [...theme.palette]
      : defaultTheme.palette.map((fallback, index) =>
          rgbVarToColor(styles, index === 0 ? '--primary-color' : `--zan-chart-series-${index + 1}`, fallback)
        )
  }
}

export const sameTheme = (a: ZanChartTheme, b: ZanChartTheme) =>
  a.background === b.background && a.border === b.border && a.text === b.text &&
  a.axis === b.axis && a.grid === b.grid && a.palette.length === b.palette.length &&
  a.palette.every((color, index) => color === b.palette[index])
