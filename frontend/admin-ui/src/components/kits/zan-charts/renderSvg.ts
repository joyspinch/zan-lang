import type { ChartModel, ChartPoint, ChartSeriesModel, ChartValueAxisModel } from './types.js'

const round = (value: number) => {
  return Math.round(value * 100) / 100
}

const chartHeaderHorizontalPadding = 16

const esc = (value: unknown) => {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

const getAxis = (model: ChartModel, axisIndex: 0 | 1) => {
  return model.yAxes.find(item => item.index === axisIndex) || model.yAxes[0]
}

const scaleValue = (model: ChartModel, value: number, axisIndex: 0 | 1) => {
  const axis = getAxis(model, axisIndex)
  const domain = axis.maxValue - axis.minValue
  const ratio = domain <= 0 ? 0 : (value - axis.minValue) / domain

  if (model.orientation === 'horizontal') {
    return model.margins.left + ratio * model.plotWidth
  }

  return model.margins.top + model.plotHeight - ratio * model.plotHeight
}

const baselinePosition = (model: ChartModel, axisIndex: 0 | 1) => {
  return scaleValue(model, 0, axisIndex)
}

const getCategoryStep = (model: ChartModel) => {
  const count = Math.max(1, model.categories.length)
  return model.orientation === 'horizontal'
    ? model.plotHeight / count
    : model.plotWidth / count
}

const getCategoryCenter = (model: ChartModel, localIndex: number) => {
  const step = getCategoryStep(model)
  if (model.orientation === 'horizontal') {
    return model.margins.top + localIndex * step + step / 2
  }
  return model.margins.left + localIndex * step + step / 2
}

const getSeriesValueLabel = (axis: ChartValueAxisModel, series: ChartSeriesModel, point: ChartPoint) => {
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

const getTooltipText = (axis: ChartValueAxisModel, series: ChartSeriesModel, point: ChartPoint) => {
  return `${series.label} / ${point.category}: ${getSeriesValueLabel(axis, series, point)}`
}

const formatPieValue = (model: ChartModel, value: number) => {
  if (model.pie?.valueFormatter) {
    return model.pie.valueFormatter(value)
  }

  return String(round(value))
}

const getPointCoordinates = (model: ChartModel, point: ChartPoint) => {
  const localIndex = point.categoryIndex - model.visibleStartIndex

  if (model.orientation === 'horizontal') {
    return {
      x: scaleValue(model, point.stackEnd, point.axisIndex),
      y: getCategoryCenter(model, localIndex)
    }
  }

  return {
    x: getCategoryCenter(model, localIndex),
    y: scaleValue(model, point.stackEnd, point.axisIndex)
  }
}

const buildLinearPath = (coords: Array<{ x: number; y: number }>) => {
  return coords.map((coord, index) => {
    return `${index === 0 ? 'M' : 'L'} ${round(coord.x)} ${round(coord.y)}`
  }).join(' ')
}

const buildSmoothPath = (model: ChartModel, coords: Array<{ x: number; y: number }>) => {
  if (coords.length === 0) {
    return ''
  }

  let path = `M ${round(coords[0].x)} ${round(coords[0].y)}`

  for (let index = 0; index < coords.length - 1; index += 1) {
    const current = coords[index]
    const next = coords[index + 1]

    if (!current || !next) {
      continue
    }

    const deltaX = next.x - current.x
    const deltaY = next.y - current.y
    const cp1 = model.orientation === 'horizontal'
      ? { x: current.x, y: current.y + deltaY / 2 }
      : { x: current.x + deltaX / 2, y: current.y }
    const cp2 = model.orientation === 'horizontal'
      ? { x: next.x, y: current.y + deltaY / 2 }
      : { x: current.x + deltaX / 2, y: next.y }

    path += ` C ${round(cp1.x)} ${round(cp1.y)}, ${round(cp2.x)} ${round(cp2.y)}, ${round(next.x)} ${round(next.y)}`
  }

  return path
}

const buildLinePath = (model: ChartModel, series: ChartSeriesModel, useStackStart = false) => {
  const coords = series.points.map((point) => {
    if (useStackStart) {
      const localIndex = point.categoryIndex - model.visibleStartIndex
      if (model.orientation === 'horizontal') {
        return {
          x: scaleValue(model, point.stackStart, point.axisIndex),
          y: getCategoryCenter(model, localIndex)
        }
      }

      return {
        x: getCategoryCenter(model, localIndex),
        y: scaleValue(model, point.stackStart, point.axisIndex)
      }
    }

    return getPointCoordinates(model, point)
  })

  if (series.smooth) {
    return buildSmoothPath(model, coords)
  }

  return buildLinearPath(coords)
}

const buildAreaFillPath = (model: ChartModel, series: ChartSeriesModel) => {
  const topCoords = series.points.map(point => getPointCoordinates(model, point))
  if (topCoords.length === 0) {
    return ''
  }

  const bottomCoords = series.points
    .map((point) => {
      const localIndex = point.categoryIndex - model.visibleStartIndex
      if (model.orientation === 'horizontal') {
        return {
          x: scaleValue(model, point.stackStart, point.axisIndex),
          y: getCategoryCenter(model, localIndex)
        }
      }

      return {
        x: getCategoryCenter(model, localIndex),
        y: scaleValue(model, point.stackStart, point.axisIndex)
      }
    })
    .reverse()

  const topPath = series.smooth ? buildSmoothPath(model, topCoords) : buildLinearPath(topCoords)
  const tail = bottomCoords.map(coord => `L ${round(coord.x)} ${round(coord.y)}`).join(' ')

  return `${topPath} ${tail} Z`
}

const renderTitle = (model: ChartModel) => {
  if (!model.title || !model.headerLayout.titleY) {
    return ''
  }

  return `<text x="${chartHeaderHorizontalPadding}" y="${round(model.headerLayout.titleY)}" fill="${esc(model.theme.text)}" font-size="13" font-weight="600">${esc(model.title)}</text>`
}

const renderLegend = (model: ChartModel) => {
  if (!model.showLegend || model.series.length === 0 || !model.headerLayout.legendY) {
    return ''
  }

  const startX = chartHeaderHorizontalPadding
  const maxX = model.width - chartHeaderHorizontalPadding
  const baseY = model.headerLayout.legendY
  const rowHeight = model.headerLayout.legendRowHeight
  let row = 0
  let cursorX = startX

  return model.series.map((series) => {
    const itemWidth = Math.max(72, series.label.length * 8 + 34)
    if (cursorX > startX && cursorX + itemWidth > maxX) {
      row += 1
      cursorX = startX
    }

    const x = cursorX
    const y = baseY + row * rowHeight
    cursorX += itemWidth
    const opacity = series.visible ? 1 : 0.35

    return [
      `<g class="zan-chart-legend-item" data-field="${esc(series.field)}" style="cursor:pointer;opacity:${opacity}">`,
      `<rect x="${round(x)}" y="${round(y - 9)}" width="10" height="10" rx="2" fill="${esc(series.color)}" />`,
      `<text x="${round(x + 16)}" y="${round(y)}" fill="${esc(model.theme.text)}" font-size="12">${esc(series.label)}</text>`,
      '</g>'
    ].join('')
  }).join('')
}

const normalizeName = (value?: string) => {
  return String(value || '').trim().toLowerCase()
}

const shouldRenderAxisName = (model: ChartModel, axis: ChartValueAxisModel | undefined) => {
  const normalizedAxisName = normalizeName(axis?.name)
  if (!normalizedAxisName) {
    return false
  }

  if (model.orientation === 'vertical' && model.showLegend) {
    return false
  }

  return !model.series.some(series => series.visible && series.yAxisIndex === axis?.index && normalizeName(series.label) === normalizedAxisName)
}

const renderVerticalAxes = (model: ChartModel) => {
  const left = model.margins.left
  const right = model.width - model.margins.right
  const top = model.margins.top
  const bottom = model.margins.top + model.plotHeight
  const primaryAxis = getAxis(model, 0)
  const secondaryAxis = model.yAxes.find(item => item.index === 1)
  const yTicks = 4
  const primaryAxisName = primaryAxis.name || ''
  const secondaryAxisName = secondaryAxis?.name || ''

  const gridColor = esc(model.theme.grid)
  const axisColor = esc(model.theme.axis)

  const grid = Array.from({ length: yTicks + 1 }).map((_, idx) => {
    const ratio = idx / yTicks
    const value = primaryAxis.minValue + (primaryAxis.maxValue - primaryAxis.minValue) * ratio
    const y = top + model.plotHeight - ratio * model.plotHeight
    const display = primaryAxis.formatter ? primaryAxis.formatter(value) : String(round(value))
    return [
      `<line x1="${round(left)}" y1="${round(y)}" x2="${round(right)}" y2="${round(y)}" stroke="${gridColor}" stroke-width="1" />`,
      `<text x="${round(left - 8)}" y="${round(y + 4)}" text-anchor="end" fill="${axisColor}" font-size="10">${esc(display)}</text>`
    ].join('')
  }).join('')

  const secondaryTicks = secondaryAxis
    ? Array.from({ length: yTicks + 1 }).map((_, idx) => {
      const ratio = idx / yTicks
      const value = secondaryAxis.minValue + (secondaryAxis.maxValue - secondaryAxis.minValue) * ratio
      const y = top + model.plotHeight - ratio * model.plotHeight
      const display = secondaryAxis.formatter ? secondaryAxis.formatter(value) : String(round(value))
      return `<text class="zan-chart-axis-right" x="${round(right + 8)}" y="${round(y + 4)}" text-anchor="start" fill="${axisColor}" font-size="10">${esc(display)}</text>`
    }).join('')
    : ''

  const formattedCategoryLabels = model.categories.map((label, idx) => {
    const absoluteIndex = model.visibleStartIndex + idx
    return model.xAxisFormatter ? model.xAxisFormatter(label, absoluteIndex) : label
  })
  const nonEmptyLabels = formattedCategoryLabels.filter(text => String(text || '').trim().length > 0)
  const callerAlreadyThinned = Boolean(model.xAxisFormatter) && nonEmptyLabels.length > 0 && nonEmptyLabels.length < formattedCategoryLabels.length
  const maxLabelChars = nonEmptyLabels.reduce((maxLen, text) => Math.max(maxLen, String(text || '').length), 0)
  const minSlotPx = Math.max(44, Math.min(104, maxLabelChars * 6.8 + 12))
  const maxVisibleLabels = Math.max(2, Math.floor(model.plotWidth / minSlotPx))
  const labelStep = callerAlreadyThinned && nonEmptyLabels.length <= maxVisibleLabels
    ? 1
    : Math.max(1, Math.ceil(formattedCategoryLabels.length / maxVisibleLabels))

  const categoryLabels = formattedCategoryLabels.map((display, idx) => {
    if (!display || idx % labelStep !== 0) {
      return ''
    }
    const x = getCategoryCenter(model, idx)
    return `<text x="${round(x)}" y="${round(bottom + 18)}" text-anchor="middle" fill="${axisColor}" font-size="11">${esc(display)}</text>`
  }).join('')

  const baseline = baselinePosition(model, 0)

  return [
    `<g class="zan-chart-axis">`,
    `<line x1="${round(left)}" y1="${round(bottom)}" x2="${round(right)}" y2="${round(bottom)}" stroke="${axisColor}" stroke-width="1.2" />`,
    `<line x1="${round(left)}" y1="${round(top)}" x2="${round(left)}" y2="${round(bottom)}" stroke="${axisColor}" stroke-width="1.2" />`,
    secondaryAxis
      ? `<line class="zan-chart-axis-right" x1="${round(right)}" y1="${round(top)}" x2="${round(right)}" y2="${round(bottom)}" stroke="${axisColor}" stroke-width="1" />`
      : '',
    baseline > top && baseline < bottom
      ? `<line x1="${round(left)}" y1="${round(baseline)}" x2="${round(right)}" y2="${round(baseline)}" stroke="${axisColor}" stroke-width="1" opacity="0.8" />`
      : '',
    shouldRenderAxisName(model, primaryAxis)
      ? `<text x="${round(left)}" y="${round(top - 10)}" text-anchor="start" fill="${axisColor}" font-size="10">${esc(primaryAxisName)}</text>`
      : '',
    shouldRenderAxisName(model, secondaryAxis)
      ? `<text class="zan-chart-axis-right" x="${round(right)}" y="${round(top - 10)}" text-anchor="end" fill="${axisColor}" font-size="10">${esc(secondaryAxisName)}</text>`
      : '',
    grid,
    secondaryTicks,
    categoryLabels,
    '</g>'
  ].join('')
}

const renderHorizontalAxes = (model: ChartModel) => {
  const left = model.margins.left
  const right = model.width - model.margins.right
  const top = model.margins.top
  const bottom = model.margins.top + model.plotHeight
  const primaryAxis = getAxis(model, 0)
  const xTicks = 4
  const primaryAxisName = primaryAxis.name || ''
  const gridColor = esc(model.theme.grid)
  const axisColor = esc(model.theme.axis)

  const grid = Array.from({ length: xTicks + 1 }).map((_, idx) => {
    const ratio = idx / xTicks
    const value = primaryAxis.minValue + (primaryAxis.maxValue - primaryAxis.minValue) * ratio
    const x = left + model.plotWidth * ratio
    const display = primaryAxis.formatter ? primaryAxis.formatter(value) : String(round(value))
    return [
      `<line x1="${round(x)}" y1="${round(top)}" x2="${round(x)}" y2="${round(bottom)}" stroke="${gridColor}" stroke-width="1" />`,
      `<text x="${round(x)}" y="${round(bottom + 18)}" text-anchor="middle" fill="${axisColor}" font-size="10">${esc(display)}</text>`
    ].join('')
  }).join('')

  const categoryLabels = model.categories.map((label, idx) => {
    const y = getCategoryCenter(model, idx)
    const absoluteIndex = model.visibleStartIndex + idx
    const display = model.xAxisFormatter ? model.xAxisFormatter(label, absoluteIndex) : label
    return `<text x="${round(left - 8)}" y="${round(y + 4)}" text-anchor="end" fill="${axisColor}" font-size="11">${esc(display)}</text>`
  }).join('')

  const baseline = baselinePosition(model, 0)

  return [
    `<g class="zan-chart-axis">`,
    `<line x1="${round(left)}" y1="${round(bottom)}" x2="${round(right)}" y2="${round(bottom)}" stroke="${axisColor}" stroke-width="1.2" />`,
    `<line x1="${round(left)}" y1="${round(top)}" x2="${round(left)}" y2="${round(bottom)}" stroke="${axisColor}" stroke-width="1.2" />`,
    baseline > left && baseline < right
      ? `<line x1="${round(baseline)}" y1="${round(top)}" x2="${round(baseline)}" y2="${round(bottom)}" stroke="${axisColor}" stroke-width="1" opacity="0.8" />`
      : '',
    shouldRenderAxisName(model, primaryAxis)
      ? `<text x="${round(right)}" y="${round(bottom + 34)}" text-anchor="end" fill="${axisColor}" font-size="10">${esc(primaryAxisName)}</text>`
      : '',
    grid,
    categoryLabels,
    '</g>'
  ].join('')
}

const renderAxes = (model: ChartModel) => {
  if (model.isEmpty || model.type === 'pie') {
    return ''
  }

  return model.orientation === 'horizontal'
    ? renderHorizontalAxes(model)
    : renderVerticalAxes(model)
}

const renderReferenceAreas = (model: ChartModel) => {
  if (model.referenceAreas.length === 0 || model.isEmpty || model.type === 'pie') {
    return ''
  }

  return model.referenceAreas.map((area) => {
    const color = esc(area.color)
    if (model.orientation === 'horizontal') {
      const x1 = scaleValue(model, area.start, area.axisIndex)
      const x2 = scaleValue(model, area.end, area.axisIndex)
      const x = Math.min(x1, x2)
      const width = Math.abs(x2 - x1)

      return [
        `<g class="zan-chart-reference-area">`,
        `<rect x="${round(x)}" y="${round(model.margins.top)}" width="${round(width)}" height="${round(model.plotHeight)}" fill="${color}" opacity="${area.opacity}" />`,
        area.label
          ? `<text x="${round(x + width - 6)}" y="${round(model.margins.top + 12)}" text-anchor="end" fill="${color}" font-size="10">${esc(area.label)}</text>`
          : '',
        '</g>'
      ].join('')
    }

    const y1 = scaleValue(model, area.start, area.axisIndex)
    const y2 = scaleValue(model, area.end, area.axisIndex)
    const y = Math.min(y1, y2)
    const height = Math.abs(y2 - y1)

    return [
      `<g class="zan-chart-reference-area">`,
      `<rect x="${round(model.margins.left)}" y="${round(y)}" width="${round(model.plotWidth)}" height="${round(height)}" fill="${color}" opacity="${area.opacity}" />`,
      area.label
        ? `<text x="${round(model.width - model.margins.right - 6)}" y="${round(y + 12)}" text-anchor="end" fill="${color}" font-size="10">${esc(area.label)}</text>`
        : '',
      '</g>'
    ].join('')
  }).join('')
}

const renderReferenceLines = (model: ChartModel) => {
  if (model.referenceLines.length === 0 || model.isEmpty || model.type === 'pie') {
    return ''
  }

  return model.referenceLines.map((line) => {
    const color = esc(line.color)
    if (model.orientation === 'horizontal') {
      const x = scaleValue(model, line.value, line.axisIndex)
      return [
        `<g class="zan-chart-reference-line">`,
        `<line x1="${round(x)}" y1="${round(model.margins.top)}" x2="${round(x)}" y2="${round(model.margins.top + model.plotHeight)}" stroke="${color}" stroke-width="1.5" stroke-dasharray="${esc(line.lineDash)}" />`,
        line.label
          ? `<text x="${round(x + 6)}" y="${round(model.margins.top + 12)}" text-anchor="start" fill="${color}" font-size="10">${esc(line.label)}</text>`
          : '',
        '</g>'
      ].join('')
    }

    const y = scaleValue(model, line.value, line.axisIndex)
    return [
      `<g class="zan-chart-reference-line">`,
      `<line x1="${round(model.margins.left)}" y1="${round(y)}" x2="${round(model.width - model.margins.right)}" y2="${round(y)}" stroke="${color}" stroke-width="1.5" stroke-dasharray="${esc(line.lineDash)}" />`,
      line.label
        ? `<text x="${round(model.width - model.margins.right - 6)}" y="${round(y - 6)}" text-anchor="end" fill="${color}" font-size="10">${esc(line.label)}</text>`
        : '',
      '</g>'
    ].join('')
  }).join('')
}

const getBarSlotKey = (series: ChartSeriesModel) => {
  return series.stack ? `${series.yAxisIndex}:${series.stack}` : `__${series.field}`
}

const buildBarSlotMap = (visibleBarSeries: ChartSeriesModel[]) => {
  const slots = new Map<string, number>()

  visibleBarSeries.forEach((series) => {
    const key = getBarSlotKey(series)
    if (!slots.has(key)) {
      slots.set(key, slots.size)
    }
  })

  return slots
}

const renderSeriesLabel = (
  model: ChartModel,
  series: ChartSeriesModel,
  point: ChartPoint,
  x: number,
  y: number
) => {
  if (!series.showLabel) {
    return ''
  }

  const axis = getAxis(model, series.yAxisIndex)
  const label = getSeriesValueLabel(axis, series, point)

  return `<text class="zan-chart-data-label" x="${round(x)}" y="${round(y)}" fill="${esc(model.theme.text)}" font-size="10" text-anchor="middle">${esc(label)}</text>`
}

const renderBarSeries = (
  model: ChartModel,
  series: ChartSeriesModel,
  slotIndex: number,
  slotCount: number
) => {
  const step = getCategoryStep(model)
  const padding = step * 0.22
  const slotSpan = Math.max(6, (step - padding) / Math.max(1, slotCount))
  const barBreadth = Math.max(4, slotSpan - 2)
  const seriesColor = esc(series.color)
  const textColor = esc(model.theme.text)

  return series.points.map((point) => {
    const localIndex = point.categoryIndex - model.visibleStartIndex
    const axis = getAxis(model, series.yAxisIndex)
    const tooltip = getTooltipText(axis, series, point)

    if (model.orientation === 'horizontal') {
      const centerY = getCategoryCenter(model, localIndex)
      const top = centerY - (step - padding) / 2 + slotIndex * slotSpan + (slotSpan - barBreadth) / 2
      const x1 = scaleValue(model, point.stackStart, point.axisIndex)
      const x2 = scaleValue(model, point.stackEnd, point.axisIndex)
      const x = Math.min(x1, x2)
      const width = Math.max(1, Math.abs(x2 - x1))
      const labelX = point.value >= 0 ? x + width + 6 : x - 6
      const labelAnchor = point.value >= 0 ? 'start' : 'end'

      return [
        `<rect x="${round(x)}" y="${round(top)}" width="${round(width)}" height="${round(barBreadth)}" rx="3" fill="${seriesColor}" data-tooltip="${esc(tooltip)}" data-series-field="${esc(series.field)}" data-series-label="${esc(series.label)}" data-series-color="${seriesColor}" data-category="${esc(point.category)}" data-value="${point.value}" data-index="${point.categoryIndex}" data-category-index="${point.categoryIndex}" />`,
        series.showLabel
          ? `<text class="zan-chart-data-label" x="${round(labelX)}" y="${round(top + barBreadth / 2 + 4)}" fill="${textColor}" font-size="10" text-anchor="${labelAnchor}">${esc(getSeriesValueLabel(axis, series, point))}</text>`
          : ''
      ].join('')
    }

    const centerX = getCategoryCenter(model, localIndex)
    const left = centerX - (step - padding) / 2 + slotIndex * slotSpan + (slotSpan - barBreadth) / 2
    const y1 = scaleValue(model, point.stackStart, point.axisIndex)
    const y2 = scaleValue(model, point.stackEnd, point.axisIndex)
    const y = Math.min(y1, y2)
    const height = Math.max(1, Math.abs(y2 - y1))
    const labelY = point.value >= 0 ? y - 6 : y + height + 12

    return [
      `<rect x="${round(left)}" y="${round(y)}" width="${round(barBreadth)}" height="${round(height)}" rx="3" fill="${seriesColor}" data-tooltip="${esc(tooltip)}" data-series-field="${esc(series.field)}" data-series-label="${esc(series.label)}" data-series-color="${seriesColor}" data-category="${esc(point.category)}" data-value="${point.value}" data-index="${point.categoryIndex}" data-category-index="${point.categoryIndex}" />`,
      renderSeriesLabel(model, series, point, left + barBreadth / 2, labelY)
    ].join('')
  }).join('')
}

const renderLineSymbols = (model: ChartModel, series: ChartSeriesModel) => {
  const axis = getAxis(model, series.yAxisIndex)
  const seriesColor = esc(series.color)

  return series.points.map((point) => {
    const coords = getPointCoordinates(model, point)
    const tooltip = getTooltipText(axis, series, point)
    const attrs = `data-tooltip="${esc(tooltip)}" data-series-field="${esc(series.field)}" data-series-label="${esc(series.label)}" data-series-color="${seriesColor}" data-category="${esc(point.category)}" data-value="${point.value}" data-index="${point.categoryIndex}" data-category-index="${point.categoryIndex}"`
    return [
      series.showSymbol
        ? `<circle cx="${round(coords.x)}" cy="${round(coords.y)}" r="3" fill="${seriesColor}" ${attrs} />`
        : `<circle class="zan-chart-hit-target" cx="${round(coords.x)}" cy="${round(coords.y)}" r="6" fill="transparent" ${attrs} />`,
      renderSeriesLabel(model, series, point, coords.x, coords.y - 8)
    ].join('')
  }).join('')
}

const renderLineSeries = (model: ChartModel, series: ChartSeriesModel) => {
  const path = buildLinePath(model, series)
  return [
    `<path d="${path}" fill="none" stroke="${esc(series.color)}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />`,
    renderLineSymbols(model, series)
  ].join('')
}

const renderAreaSeries = (model: ChartModel, series: ChartSeriesModel) => {
  const fillPath = buildAreaFillPath(model, series)
  const linePath = buildLinePath(model, series)
  const seriesColor = esc(series.color)

  return [
    `<path d="${fillPath}" fill="${seriesColor}" opacity="0.16" />`,
    `<path d="${linePath}" fill="none" stroke="${seriesColor}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />`,
    renderLineSymbols(model, series)
  ].join('')
}

const polarToCartesian = (centerX: number, centerY: number, radius: number, angle: number) => {
  return {
    x: centerX + Math.cos(angle) * radius,
    y: centerY + Math.sin(angle) * radius
  }
}

const buildPieSlicePath = (
  centerX: number,
  centerY: number,
  outerRadius: number,
  innerRadius: number,
  startAngle: number,
  endAngle: number
) => {
  const sweep = endAngle - startAngle
  if (sweep >= Math.PI * 2 - 1e-6) {
    const midAngle = startAngle + Math.PI
    const outerStart = polarToCartesian(centerX, centerY, outerRadius, startAngle)
    const outerMid = polarToCartesian(centerX, centerY, outerRadius, midAngle)

    if (innerRadius <= 0) {
      return [
        `M ${round(outerStart.x)} ${round(outerStart.y)}`,
        `A ${round(outerRadius)} ${round(outerRadius)} 0 1 1 ${round(outerMid.x)} ${round(outerMid.y)}`,
        `A ${round(outerRadius)} ${round(outerRadius)} 0 1 1 ${round(outerStart.x)} ${round(outerStart.y)}`,
        'Z'
      ].join(' ')
    }

    const innerStart = polarToCartesian(centerX, centerY, innerRadius, startAngle)
    const innerMid = polarToCartesian(centerX, centerY, innerRadius, midAngle)
    return [
      `M ${round(outerStart.x)} ${round(outerStart.y)}`,
      `A ${round(outerRadius)} ${round(outerRadius)} 0 1 1 ${round(outerMid.x)} ${round(outerMid.y)}`,
      `A ${round(outerRadius)} ${round(outerRadius)} 0 1 1 ${round(outerStart.x)} ${round(outerStart.y)}`,
      `M ${round(innerStart.x)} ${round(innerStart.y)}`,
      `A ${round(innerRadius)} ${round(innerRadius)} 0 1 0 ${round(innerMid.x)} ${round(innerMid.y)}`,
      `A ${round(innerRadius)} ${round(innerRadius)} 0 1 0 ${round(innerStart.x)} ${round(innerStart.y)}`,
      'Z'
    ].join(' ')
  }

  const largeArcFlag = sweep > Math.PI ? 1 : 0
  const outerStart = polarToCartesian(centerX, centerY, outerRadius, startAngle)
  const outerEnd = polarToCartesian(centerX, centerY, outerRadius, endAngle)

  if (innerRadius <= 0) {
    return [
      `M ${round(centerX)} ${round(centerY)}`,
      `L ${round(outerStart.x)} ${round(outerStart.y)}`,
      `A ${round(outerRadius)} ${round(outerRadius)} 0 ${largeArcFlag} 1 ${round(outerEnd.x)} ${round(outerEnd.y)}`,
      'Z'
    ].join(' ')
  }

  const innerEnd = polarToCartesian(centerX, centerY, innerRadius, endAngle)
  const innerStart = polarToCartesian(centerX, centerY, innerRadius, startAngle)

  return [
    `M ${round(outerStart.x)} ${round(outerStart.y)}`,
    `A ${round(outerRadius)} ${round(outerRadius)} 0 ${largeArcFlag} 1 ${round(outerEnd.x)} ${round(outerEnd.y)}`,
    `L ${round(innerEnd.x)} ${round(innerEnd.y)}`,
    `A ${round(innerRadius)} ${round(innerRadius)} 0 ${largeArcFlag} 0 ${round(innerStart.x)} ${round(innerStart.y)}`,
    'Z'
  ].join(' ')
}

const renderPieSeries = (model: ChartModel) => {
  if (!model.pie || model.pie.slices.length === 0) {
    return ''
  }

  const { pie } = model
  const bgColor = esc(model.theme.background)
  const textColor = esc(model.theme.text)
  const axisColor = esc(model.theme.axis)
  const slices = pie.slices.map((slice) => {
    const path = buildPieSlicePath(
      pie.centerX,
      pie.centerY,
      pie.outerRadius,
      pie.innerRadius,
      slice.startAngle,
      slice.endAngle
    )
    const midAngle = slice.startAngle + (slice.endAngle - slice.startAngle) / 2
    const labelRadius = pie.innerRadius > 0
      ? pie.innerRadius + (pie.outerRadius - pie.innerRadius) * 0.62
      : pie.outerRadius * 0.68
    const labelPoint = polarToCartesian(pie.centerX, pie.centerY, labelRadius, midAngle)
    const valueLabel = formatPieValue(model, slice.value)
    const percentageLabel = `${Math.round(slice.ratio * 100)}%`
    const sliceColor = esc(slice.color)

    return [
      `<path d="${path}" fill="${sliceColor}" fill-rule="evenodd" stroke="${bgColor}" stroke-width="2" data-tooltip="${esc(`${slice.label}: ${valueLabel} (${percentageLabel})`)}" data-series-field="${esc(slice.field)}" data-series-label="${esc(slice.label)}" data-series-color="${sliceColor}" data-category="${esc(slice.label)}" data-value="${slice.value}" data-index="0" data-category-index="0" />`,
      pie.showSliceLabels && slice.ratio >= 0.06
        ? `<text class="zan-chart-data-label" x="${round(labelPoint.x)}" y="${round(labelPoint.y)}" fill="${textColor}" font-size="10" text-anchor="middle">${esc(percentageLabel)}</text>`
        : ''
    ].join('')
  }).join('')

  const centerText = pie.donut
    ? [
      pie.totalLabel
        ? `<text x="${round(pie.centerX)}" y="${round(pie.centerY - 4)}" text-anchor="middle" fill="${axisColor}" font-size="11">${esc(pie.totalLabel)}</text>`
        : '',
      `<text x="${round(pie.centerX)}" y="${round(pie.centerY + (pie.totalLabel ? 18 : 6))}" text-anchor="middle" fill="${textColor}" font-size="18" font-weight="700">${esc(formatPieValue(model, pie.total))}</text>`
    ].join('')
    : ''

  return `${slices}${centerText}`
}

const renderSeries = (model: ChartModel) => {
  if (model.isEmpty) {
    return ''
  }

  if (model.type === 'pie') {
    return renderPieSeries(model)
  }

  const visibleSeries = model.series.filter(item => item.visible)
  if (visibleSeries.length === 0) {
    return ''
  }

  const useSeriesType = model.type === 'combo'
  const visibleBarSeries = visibleSeries.filter((series) => {
    const seriesType = useSeriesType ? series.type : model.type
    return seriesType === 'bar'
  })
  const barSlots = buildBarSlotMap(visibleBarSeries)

  const bars = visibleBarSeries.map((series) => {
    const slotKey = getBarSlotKey(series)
    return renderBarSeries(model, series, barSlots.get(slotKey) || 0, Math.max(1, barSlots.size))
  }).join('')

  const areas = visibleSeries
    .filter((series) => {
      const seriesType = useSeriesType ? series.type : model.type
      return seriesType === 'area'
    })
    .map(series => renderAreaSeries(model, series))
    .join('')

  const lines = visibleSeries
    .filter((series) => {
      const seriesType = useSeriesType ? series.type : model.type
      return seriesType === 'line'
    })
    .map(series => renderLineSeries(model, series))
    .join('')

  return `${bars}${areas}${lines}`
}

const renderEmptyState = (model: ChartModel) => {
  if (!model.isEmpty) {
    return ''
  }

  const centerX = model.margins.left + model.plotWidth / 2
  const centerY = model.margins.top + model.plotHeight / 2
  const frameWidth = Math.max(0, Math.min(220, model.plotWidth - 24))
  const frameHeight = 72

  return [
    `<g class="zan-chart-empty-state">`,
    `<rect x="${round(centerX - frameWidth / 2)}" y="${round(centerY - frameHeight / 2)}" width="${round(frameWidth)}" height="${round(frameHeight)}" rx="12" fill="${esc(model.theme.background)}" stroke="${esc(model.theme.border)}" stroke-dasharray="6 4" />`,
    `<text x="${round(centerX)}" y="${round(centerY - 4)}" text-anchor="middle" fill="${esc(model.theme.text)}" font-size="13" font-weight="600">${esc(model.emptyState.text)}</text>`,
    model.emptyState.subtext
      ? `<text x="${round(centerX)}" y="${round(centerY + 18)}" text-anchor="middle" fill="${esc(model.theme.axis)}" font-size="11">${esc(model.emptyState.subtext)}</text>`
      : '',
    `</g>`
  ].join('')
}

const renderBrush = (model: ChartModel) => {
  if (model.enableZoom === false || model.type === 'pie' || model.totalCategoryCount <= 1 || model.orientation === 'horizontal') {
    return ''
  }

  const trackX = model.margins.left
  const trackY = model.height - 10
  const trackWidth = model.plotWidth
  const trackHeight = 6
  const startRatio = model.visibleStartIndex / Math.max(1, model.totalCategoryCount - 1)
  const endRatio = model.visibleEndIndex / Math.max(1, model.totalCategoryCount - 1)
  const selectionWidth = Math.min(trackWidth, Math.max(6, trackWidth * Math.max(0, endRatio - startRatio)))
  const rawSelectionX = trackX + trackWidth * startRatio
  const selectionX = Math.max(trackX, Math.min(trackX + trackWidth - selectionWidth, rawSelectionX))
  const handleWidth = 5
  const leftHandleX = selectionX - handleWidth / 2
  const rightHandleX = selectionX + selectionWidth - handleWidth / 2
  const gridColor = esc(model.theme.grid)
  const selectionFill = esc(model.theme.palette[0] || '#60a5fa')
  const handleFill = esc(model.theme.palette[0] || '#2563eb')

  return [
    `<g class="zan-chart-brush">`,
    `<rect class="zan-chart-brush-track" x="${round(trackX)}" y="${round(trackY)}" width="${round(trackWidth)}" height="${trackHeight}" rx="3" fill="${gridColor}" style="cursor:crosshair" />`,
    `<rect class="zan-chart-brush-selection" x="${round(selectionX)}" y="${round(trackY)}" width="${round(selectionWidth)}" height="${trackHeight}" rx="3" fill="${selectionFill}" fill-opacity="0.75" data-start="${model.visibleStartIndex}" data-end="${model.visibleEndIndex}" style="cursor:grab" />`,
    `<rect class="zan-chart-brush-handle-left" x="${round(leftHandleX)}" y="${round(trackY - 1)}" width="${handleWidth}" height="${trackHeight + 2}" rx="2" fill="${handleFill}" data-start="${model.visibleStartIndex}" data-end="${model.visibleEndIndex}" style="cursor:ew-resize" />`,
    `<rect class="zan-chart-brush-handle-right" x="${round(rightHandleX)}" y="${round(trackY - 1)}" width="${handleWidth}" height="${trackHeight + 2}" rx="2" fill="${handleFill}" data-start="${model.visibleStartIndex}" data-end="${model.visibleEndIndex}" style="cursor:ew-resize" />`,
    `</g>`
  ].join('')
}

export const renderChartSvg = (model: ChartModel) => {
  return [
    `<svg width="${model.width}" height="${model.height}" viewBox="0 0 ${model.width} ${model.height}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${esc(model.title || '赞图表')}" data-orientation="${model.orientation}">`,
    `<rect x="0" y="0" width="${model.width}" height="${model.height}" fill="${esc(model.theme.background)}" stroke="${esc(model.theme.border)}" rx="8" />`,
    renderTitle(model),
    renderLegend(model),
    renderReferenceAreas(model),
    renderAxes(model),
    renderReferenceLines(model),
    renderSeries(model),
    renderEmptyState(model),
    renderBrush(model),
    '</svg>'
  ].join('')
}
