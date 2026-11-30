import { defaultTheme } from './theme.js'
import { buildChartModel } from './model.js'
import { renderChartSvg } from './renderSvg.js'
import { resolveItemTooltipContent, resolveSharedTooltipContent } from './tooltip.js'
import type { ChartModel, ZanChartHandle, ZanChartOptions, ZanChartTheme } from './types.js'

export type {
  ZanChartType,
  ZanChartSeriesType,
  ZanChartOrientation,
  ZanChartSeriesLabelContext,
  ZanChartSeries,
  ZanChartPluginHooks,
  ZanChartZoomWindow,
  ZanChartMargins,
  ZanChartTheme,
  ZanChartToolbarOptions,
  ZanChartAxisOptions,
  ZanChartReferenceLine,
  ZanChartReferenceArea,
  ZanChartEmptyState,
  ZanChartPieOptions,
  ZanChartTooltipOptions,
  ZanChartTooltipPointContext,
  ZanChartTooltipPieContext,
  ZanChartTooltipSharedContext,
  ZanChartTooltipFormatterContext,
  ZanChartOptions,
  ZanChartHandle,
  ChartModel,
  ChartSeriesModel,
  ChartValueAxisModel,
  ChartReferenceLineModel,
  ChartReferenceAreaModel,
  ChartEmptyStateModel,
  ChartTooltipModel,
  ChartHeaderLayoutModel,
  ChartPoint,
  ChartPieModel,
  ChartPieSliceModel
} from './types.js'

export { buildChartModel } from './model.js'
export { renderChartSvg } from './renderSvg.js'

const ensureHost = (container: HTMLElement) => {
  const prevPosition = container.style.position
  const prevUserSelect = container.style.userSelect
  const prevWebkitUserSelect = container.style.webkitUserSelect
  const computedPosition = typeof window !== 'undefined' && typeof getComputedStyle === 'function'
    ? getComputedStyle(container).position
    : ''
  if (!prevPosition && (!computedPosition || computedPosition === 'static')) {
    container.style.position = 'relative'
  }
  container.style.userSelect = 'none'
  container.style.webkitUserSelect = 'none'

  return () => {
    container.style.position = prevPosition
    container.style.userSelect = prevUserSelect
    container.style.webkitUserSelect = prevWebkitUserSelect
  }
}

const resolveContainerSize = (container: HTMLElement) => {
  const rect = container.getBoundingClientRect()
  const computedStyle = typeof window !== 'undefined' ? window.getComputedStyle(container) : null
  const computedWidth = Math.floor(Number.parseFloat(computedStyle?.width || '0') || 0)
  const computedHeight = Math.floor(Number.parseFloat(computedStyle?.height || '0') || 0)
  const boxWidth = Math.max(
    Math.floor(container.clientWidth || 0),
    Math.floor(container.offsetWidth || 0),
    computedWidth,
    Math.floor(rect.width || 0)
  )
  const boxHeight = Math.max(
    Math.floor(container.clientHeight || 0),
    Math.floor(container.offsetHeight || 0),
    computedHeight,
    Math.floor(rect.height || 0)
  )
  return {
    width: Math.max(240, boxWidth || 640),
    height: boxHeight > 0 ? boxHeight : 320
  }
}

const renderIntoHost = (host: HTMLElement, options: ZanChartOptions) => {
  const model = buildChartModel(options)
  host.innerHTML = renderChartSvg(model)
  return model
}

const normalizeZoomWindow = (dataLength: number, input?: { startIndex: number; endIndex: number }) => {
  const maxIndex = Math.max(0, dataLength - 1)
  const rawStart = typeof input?.startIndex === 'number' && Number.isFinite(input.startIndex)
    ? Math.floor(input.startIndex)
    : 0
  const rawEnd = typeof input?.endIndex === 'number' && Number.isFinite(input.endIndex)
    ? Math.floor(input.endIndex)
    : maxIndex
  const start = Math.max(0, Math.min(rawStart, maxIndex))
  const end = Math.max(start, Math.min(rawEnd, maxIndex))
  return {
    startIndex: start,
    endIndex: end
  }
}

const buildSvgDataUrl = (svg: string) => {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

const exportSvgToPngDataUrl = (svg: string): Promise<string> => {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      reject(new Error('PNG 导出需要浏览器环境'))
      return
    }

    const image = new Image()
    const svgDataUrl = buildSvgDataUrl(svg)
    image.onload = () => {
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, image.width)
      canvas.height = Math.max(1, image.height)
      const context = canvas.getContext('2d')
      if (!context) {
        reject(new Error('无法获取 Canvas 上下文'))
        return
      }

      context.drawImage(image, 0, 0)
      resolve(canvas.toDataURL('image/png'))
    }
    image.onerror = () => {
      reject(new Error('图表图像渲染失败'))
    }
    image.src = svgDataUrl
  })
}

const triggerDownload = (filename: string, dataUrl: string) => {
  if (typeof document === 'undefined') {
    return
  }
  const link = document.createElement('a')
  link.href = dataUrl
  link.download = filename
  link.style.display = 'none'
  document.body?.appendChild(link)
  link.click()
  link.remove()
}

const getCategoryStep = (model: ChartModel) => {
  const count = Math.max(1, model.categories.length)
  return model.orientation === 'horizontal'
    ? model.plotHeight / count
    : model.plotWidth / count
}

const getCategoryCrosshairPosition = (model: ChartModel, absoluteIndex: number) => {
  const localIndex = absoluteIndex - model.visibleStartIndex
  const step = getCategoryStep(model)

  if (model.orientation === 'horizontal') {
    return {
      top: model.margins.top + localIndex * step + step / 2
    }
  }

  return {
    left: model.margins.left + localIndex * step + step / 2
  }
}

const isRgbTriplet = (value: string) => {
  return /^\d{1,3}(?:\.\d+)?[\s,]+\d{1,3}(?:\.\d+)?[\s,]+\d{1,3}(?:\.\d+)?$/.test(value)
}

const rgbVarToColor = (styles: CSSStyleDeclaration | null, name: string, fallback: string) => {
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

const rgbaVarToColor = (styles: CSSStyleDeclaration | null, name: string, alpha: number, fallback: string) => {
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

const resolveContainerTheme = (
  container: HTMLElement,
  theme?: Partial<ZanChartTheme>
): ZanChartTheme => {
  const styles = typeof getComputedStyle === 'function' ? getComputedStyle(container) : null
  return {
    background: theme?.background || rgbVarToColor(styles, '--container-bg-color', '#ffffff'),
    border: theme?.border || rgbaVarToColor(styles, '--base-text-color', 0.12, '#e5e7eb'),
    text: theme?.text || rgbVarToColor(styles, '--base-text-color', '#111827'),
    axis: theme?.axis || rgbaVarToColor(styles, '--base-text-color', 0.64, '#6b7280'),
    grid: theme?.grid || rgbaVarToColor(styles, '--base-text-color', 0.08, '#f3f4f6'),
    palette: theme?.palette && theme.palette.length > 0 ? [...theme.palette] : [...defaultTheme.palette]
  }
}

export const createChart = (container: HTMLElement, options: ZanChartOptions): ZanChartHandle => {
  const restoreHostStyles = ensureHost(container)

  const host = document.createElement('div')
  host.style.cssText = 'width:100%;height:100%;box-sizing:border-box;user-select:none;-webkit-user-select:none;'
  container.appendChild(host)

  const tooltip = document.createElement('div')
  tooltip.style.cssText = [
    'position:absolute',
    'pointer-events:none',
    'background:rgba(17,24,39,0.94)',
    'color:#fff',
    'font:12px/1.45 -apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif',
    'padding:8px 10px',
    'border-radius:8px',
    'transform:translate(-50%,-120%)',
    'display:none',
    'z-index:10',
    'min-width:96px',
    'max-width:240px',
    'white-space:normal',
    'box-shadow:0 12px 30px rgba(15,23,42,0.28)'
  ].join(';')
  container.appendChild(tooltip)

  const crosshair = document.createElement('div')
  crosshair.style.cssText = [
    'position:absolute',
    'display:none',
    'pointer-events:none',
    'z-index:9',
    'background:rgba(59,130,246,0.35)'
  ].join(';')
  container.appendChild(crosshair)

  const toolbar = document.createElement('div')
  toolbar.style.cssText = [
    'position:absolute',
    'right:8px',
    'top:8px',
    'display:flex',
    'gap:6px',
    'z-index:11'
  ].join(';')
  container.appendChild(toolbar)

  let themeOverrides: Partial<ZanChartTheme> = {
    ...(options.theme || {})
  }
  let currentOptions = {
    ...options,
    theme: resolveContainerTheme(container, themeOverrides),
    hiddenSeries: [...(options.hiddenSeries || [])],
    zoomWindow: normalizeZoomWindow(options.data?.length || 0, options.zoomWindow)
  }
  if (currentOptions.autoFit !== false) {
    currentOptions = {
      ...currentOptions,
      ...resolveContainerSize(container)
    }
  }
  let currentModel = buildChartModel(currentOptions)
  let resizeObserver: ResizeObserver | null = null
  let themeObserver: MutationObserver | null = null
  let activeDragCleanup: (() => void) | null = null

  const clearActiveDrag = () => {
    activeDragCleanup?.()
    activeDragCleanup = null
  }

  const registerWindowDrag = (onMoveDrag: (event: MouseEvent) => void) => {
    clearActiveDrag()
    const onUpDrag = () => {
      clearActiveDrag()
    }
    window.addEventListener('mousemove', onMoveDrag)
    window.addEventListener('mouseup', onUpDrag)
    window.addEventListener('blur', onUpDrag)
    activeDragCleanup = () => {
      window.removeEventListener('mousemove', onMoveDrag)
      window.removeEventListener('mouseup', onUpDrag)
      window.removeEventListener('blur', onUpDrag)
    }
  }

  const getBrushTrackRect = () => {
    const track = host.querySelector<SVGRectElement>('.zan-chart-brush-track')
    const trackRect = track?.getBoundingClientRect()
    if (trackRect && trackRect.width > 0) {
      return trackRect
    }
    const svgRect = host.querySelector('svg')?.getBoundingClientRect()
    if (svgRect && svgRect.width > 0) {
      return svgRect
    }
    return null
  }

  const createToolbarButton = (text: string, onClick: () => void) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = text
    button.style.borderWidth = '1px'
    button.style.borderStyle = 'solid'
    button.style.borderColor = currentOptions.theme?.border || '#d1d5db'
    button.style.backgroundColor = currentOptions.theme?.background || '#fff'
    button.style.color = currentOptions.theme?.text || '#111827'
    button.style.font = '12px/1.2 -apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif'
    button.style.padding = '4px 8px'
    button.style.borderRadius = '4px'
    button.style.cursor = 'pointer'
    button.addEventListener('click', (event) => {
      event.preventDefault()
      onClick()
    })
    return button
  }

  const hideTooltip = () => {
    tooltip.style.display = 'none'
    crosshair.style.display = 'none'
  }

  const updateCrosshair = (absoluteIndex: number) => {
    if (!currentModel.tooltip.crosshair || currentModel.isEmpty) {
      crosshair.style.display = 'none'
      return
    }

    const position = getCategoryCrosshairPosition(currentModel, absoluteIndex)
    crosshair.style.display = 'block'

    if (currentModel.orientation === 'horizontal') {
      crosshair.style.left = `${currentModel.margins.left}px`
      crosshair.style.top = `${position.top || 0}px`
      crosshair.style.width = `${currentModel.plotWidth}px`
      crosshair.style.height = '1px'
      crosshair.style.transform = 'translateY(-0.5px)'
    } else {
      crosshair.style.left = `${position.left || 0}px`
      crosshair.style.top = `${currentModel.margins.top}px`
      crosshair.style.width = '1px'
      crosshair.style.height = `${currentModel.plotHeight}px`
      crosshair.style.transform = 'translateX(-0.5px)'
    }
  }

  const bindLegendAndTooltip = () => {
    const legendItems = host.querySelectorAll<SVGGElement>('.zan-chart-legend-item')
    legendItems.forEach((item) => {
      const field = item.getAttribute('data-field') || ''
      item.addEventListener('click', () => {
        const hiddenSet = new Set(currentOptions.hiddenSeries || [])
        const nextHidden = new Set(hiddenSet)
        const isHidden = nextHidden.has(field)
        if (isHidden) {
          nextHidden.delete(field)
        } else {
          nextHidden.add(field)
        }

        currentOptions = {
          ...currentOptions,
          hiddenSeries: [...nextHidden]
        }
        currentOptions.hooks?.onLegendToggle?.(field, !nextHidden.has(field))
        render()
      })
    })

    const svg = host.querySelector('svg')
    const pointNodes = host.querySelectorAll<SVGElement>('[data-category-index]')

    pointNodes.forEach((node) => {
      node.addEventListener('click', (event) => {
        const category = node.getAttribute('data-category') || ''
        const value = Number(node.getAttribute('data-value') || 0)
        const field = node.getAttribute('data-series-field') || ''
        const label = node.getAttribute('data-series-label') || field
        const index = Number(node.getAttribute('data-index') || -1)

        currentOptions.hooks?.onPointClick?.({
          category,
          value,
          field,
          label,
          index,
          shiftKey: !!event.shiftKey,
          ctrlKey: !!event.ctrlKey,
          metaKey: !!event.metaKey
        })
      })
    })

    const onMove = (event: MouseEvent) => {
      const target = event.target as SVGElement | null
      const pointNode = target?.closest?.('[data-category-index]') as SVGElement | null
      if (!pointNode) {
        hideTooltip()
        return
      }

      const absoluteIndex = Number(pointNode.getAttribute('data-category-index') || -1)
      if (absoluteIndex < 0) {
        hideTooltip()
        return
      }

      const rect = container.getBoundingClientRect()
      const tooltipContent = currentModel.tooltip.shared
        ? resolveSharedTooltipContent(currentModel, absoluteIndex)
        : resolveItemTooltipContent(currentModel, {
          field: pointNode.getAttribute('data-series-field') || '',
          categoryIndex: absoluteIndex
        })

      if (!tooltipContent?.content) {
        hideTooltip()
        return
      }

      if (tooltipContent.isHtml) {
        tooltip.innerHTML = tooltipContent.content
      } else {
        tooltip.textContent = tooltipContent.content
      }

      tooltip.style.display = 'block'
      const rawLeft = event.clientX - rect.left
      const rawTop = event.clientY - rect.top
      const clampedLeft = rect.width > 0 ? Math.max(48, Math.min(rect.width - 48, rawLeft)) : rawLeft
      const clampedTop = rect.height > 0 ? Math.max(40, Math.min(rect.height - 8, rawTop)) : rawTop
      tooltip.style.left = `${clampedLeft}px`
      tooltip.style.top = `${clampedTop}px`
      updateCrosshair(absoluteIndex)
    }

    const brushTrack = host.querySelector<SVGRectElement>('.zan-chart-brush-track')
    const brush = host.querySelector<SVGRectElement>('.zan-chart-brush-selection')
    const leftHandle = host.querySelector<SVGRectElement>('.zan-chart-brush-handle-left')
    const rightHandle = host.querySelector<SVGRectElement>('.zan-chart-brush-handle-right')

    if (brush && currentOptions.enableZoom) {
      if (brushTrack) {
        brushTrack.addEventListener('mousedown', (event) => {
          event.preventDefault()
          const trackRect = getBrushTrackRect()
          if (!trackRect || !currentOptions.data || currentOptions.data.length === 0) {
            return
          }

          const total = Math.max(1, currentOptions.data.length - 1)
          const startRatio = (event.clientX - trackRect.left) / Math.max(1, trackRect.width)
          const startIndex = Math.max(0, Math.min(total, Math.round(startRatio * total)))
          let endIndex = startIndex

          const onMoveDrag = (moveEvent: MouseEvent) => {
            const liveRect = getBrushTrackRect() || trackRect
            const ratio = (moveEvent.clientX - liveRect.left) / Math.max(1, liveRect.width)
            endIndex = Math.max(0, Math.min(total, Math.round(ratio * total)))
            const nextStart = Math.min(startIndex, endIndex)
            const nextEnd = Math.min(total, Math.max(nextStart, Math.max(startIndex, endIndex)))

            currentOptions = {
              ...currentOptions,
              zoomWindow: {
                startIndex: nextStart,
                endIndex: nextEnd
              }
            }
            currentOptions.hooks?.onZoomChange?.(
              currentOptions.zoomWindow.startIndex,
              currentOptions.zoomWindow.endIndex
            )
            render()
          }

          registerWindowDrag(onMoveDrag)
        })
      }

      brush.addEventListener('mousedown', (event) => {
        event.preventDefault()
        const startClientX = event.clientX
        const start = currentOptions.zoomWindow?.startIndex ?? 0
        const end = currentOptions.zoomWindow?.endIndex ?? Math.max(0, (currentOptions.data?.length || 1) - 1)
        const total = Math.max(1, (currentOptions.data?.length || 1) - 1)
        const range = Math.max(0, end - start)

        const onMoveDrag = (moveEvent: MouseEvent) => {
          const rect = getBrushTrackRect()
          if (!rect) {
            return
          }
          const deltaPx = moveEvent.clientX - startClientX
          const ratio = deltaPx / Math.max(1, rect.width)
          const deltaIndex = Math.round(ratio * total)

          const nextStart = Math.max(0, Math.min(total - range, start + deltaIndex))
          const nextEnd = Math.min(total, nextStart + range)

          currentOptions = {
            ...currentOptions,
            zoomWindow: {
              startIndex: nextStart,
              endIndex: nextEnd
            }
          }

          currentOptions.hooks?.onZoomChange?.(nextStart, nextEnd)
          render()
        }

        registerWindowDrag(onMoveDrag)
      })

      const bindHandleDrag = (handle: SVGRectElement | null, mode: 'left' | 'right') => {
        if (!handle) {
          return
        }

        handle.addEventListener('mousedown', (event) => {
          event.preventDefault()
          const startClientX = event.clientX
          const initial = normalizeZoomWindow(currentOptions.data?.length || 0, currentOptions.zoomWindow)
          const total = Math.max(1, (currentOptions.data?.length || 1) - 1)

          const onMoveDrag = (moveEvent: MouseEvent) => {
            const rect = getBrushTrackRect()
            if (!rect) {
              return
            }
            const deltaPx = moveEvent.clientX - startClientX
            const ratio = deltaPx / Math.max(1, rect.width)
            const deltaIndex = Math.round(ratio * total)

            let nextStart = initial.startIndex
            let nextEnd = initial.endIndex
            if (mode === 'left') {
              nextStart = Math.max(0, Math.min(initial.endIndex - 1, initial.startIndex + deltaIndex))
            } else {
              nextEnd = Math.max(initial.startIndex + 1, Math.min(total, initial.endIndex + deltaIndex))
            }

            currentOptions = {
              ...currentOptions,
              zoomWindow: {
                startIndex: nextStart,
                endIndex: nextEnd
              }
            }

            currentOptions.hooks?.onZoomChange?.(nextStart, nextEnd)
            render()
          }

          registerWindowDrag(onMoveDrag)
        })
      }

      bindHandleDrag(leftHandle, 'left')
      bindHandleDrag(rightHandle, 'right')
    }

    svg?.addEventListener('mousemove', onMove)
    svg?.addEventListener('mouseleave', hideTooltip)
  }

  const render = () => {
    currentOptions = {
      ...currentOptions,
      theme: resolveContainerTheme(container, themeOverrides)
    }
    if (currentOptions.autoFit !== false) {
      currentOptions = {
        ...currentOptions,
        ...resolveContainerSize(container)
      }
    }
    currentModel = renderIntoHost(host, currentOptions)
    bindLegendAndTooltip()

    toolbar.innerHTML = ''
    const toolbarOptions = currentOptions.toolbar
    const enableToolbar = toolbarOptions?.enabled !== false
    if (!enableToolbar) {
      return
    }

    if (currentModel.type !== 'pie' && currentOptions.enableZoom !== false && toolbarOptions?.showResetZoom !== false) {
      toolbar.appendChild(createToolbarButton('重置缩放', () => {
        toolbarOptions?.onResetZoom?.()
        chartHandle.resetZoom()
      }))
    }

    if (toolbarOptions?.showExportPng !== false) {
      toolbar.appendChild(createToolbarButton('PNG', () => {
        const filename = toolbarOptions?.pngFilename || 'zan-chart.png'
        toolbarOptions?.onDownload?.({
          filename,
          type: 'image/png'
        })
        void chartHandle.download(filename, 'image/png').catch(() => {})
      }))
    }

    if (toolbarOptions?.showExportSvg !== false) {
      toolbar.appendChild(createToolbarButton('SVG', () => {
        const filename = toolbarOptions?.svgFilename || 'zan-chart.svg'
        toolbarOptions?.onDownload?.({
          filename,
          type: 'image/svg+xml'
        })
        void chartHandle.download(filename, 'image/svg+xml').catch(() => {})
      }))
    }
  }

  const syncResizeObserver = () => {
    if (typeof ResizeObserver === 'undefined') {
      return
    }
    if (currentOptions.autoFit !== false) {
      if (!resizeObserver) {
        resizeObserver = new ResizeObserver(() => {
          render()
        })
        resizeObserver.observe(container)
      }
    } else if (resizeObserver) {
      resizeObserver.disconnect()
      resizeObserver = null
    }
  }

  syncResizeObserver()

  if (typeof MutationObserver !== 'undefined' && typeof document !== 'undefined') {
    themeObserver = new MutationObserver(() => {
      render()
    })
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'style', 'data-theme']
    })
  }

  render()

  const chartHandle: ZanChartHandle = {
    update(next) {
      if (next.theme) {
        themeOverrides = {
          ...themeOverrides,
          ...next.theme
        }
      }
      const prevDataLength = currentOptions.data?.length || 0
      const prevMaxIndex = Math.max(0, prevDataLength - 1)
      const wasFullWindow = prevDataLength === 0 || (
        currentOptions.zoomWindow.startIndex <= 0 &&
        currentOptions.zoomWindow.endIndex >= prevMaxIndex
      )
      const nextData = next.data || currentOptions.data
      const nextZoomInput = next.zoomWindow
        ? next.zoomWindow
        : (next.data && wasFullWindow ? undefined : currentOptions.zoomWindow)

      currentOptions = {
        ...currentOptions,
        ...next,
        theme: resolveContainerTheme(container, themeOverrides),
        data: nextData,
        series: next.series || currentOptions.series,
        hiddenSeries: next.hiddenSeries || currentOptions.hiddenSeries,
        zoomWindow: normalizeZoomWindow(nextData?.length || 0, nextZoomInput)
      }
      syncResizeObserver()
      render()
    },
    resetZoom() {
      currentOptions = {
        ...currentOptions,
        zoomWindow: normalizeZoomWindow(currentOptions.data?.length || 0)
      }
      currentOptions.hooks?.onZoomChange?.(
        currentOptions.zoomWindow.startIndex,
        currentOptions.zoomWindow.endIndex
      )
      render()
    },
    toSvgString() {
      return host.querySelector('svg')?.outerHTML || ''
    },
    async toDataUrl(type = 'image/png') {
      const svg = host.querySelector('svg')?.outerHTML || ''
      if (!svg) {
        throw new Error('图表 SVG 为空')
      }

      if (type === 'image/svg+xml') {
        return buildSvgDataUrl(svg)
      }

      return exportSvgToPngDataUrl(svg)
    },
    async download(filename = 'zan-chart.png', type = 'image/png') {
      const dataUrl = await this.toDataUrl(type)
      const normalized = filename || (type === 'image/svg+xml' ? 'zan-chart.svg' : 'zan-chart.png')
      triggerDownload(normalized, dataUrl)
    },
    destroy() {
      clearActiveDrag()
      hideTooltip()
      resizeObserver?.disconnect()
      resizeObserver = null
      themeObserver?.disconnect()
      themeObserver = null
      tooltip.remove()
      crosshair.remove()
      toolbar.remove()
      host.remove()
      restoreHostStyles()
    }
  }

  return chartHandle
}
