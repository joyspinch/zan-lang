import { zanLayer } from '../index'

// 随机数
export function nextId() {
  const s: string[] = []
  const hexDigits = '0123456789abcdef'
  for (let i = 0; i < 36; i++) {
    s[i] = hexDigits.substr(Math.floor(Math.random() * 0x10), 1)
  }
  s[14] = '4'
  s[19] = hexDigits.substr((parseInt(s[19], 16) & 0x3) | 0x8, 1)
  s[8] = s[13] = s[18] = s[23] = '-'
  const uuid = s.join('')
  return uuid.replaceAll('-', '')
}

export function calculateMinArea(minArea: unknown) {
  if (!minArea) {
    return ['120px', '100px']
  }
  if (typeof minArea == 'string') {
    return [minArea]
  }
  return [minArea]
}

export function normalizeLayerSizeValue(value: unknown): string | undefined {
  if (value == null || value === '') {
    return undefined
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return `${value}px`
  }
  if (typeof value === 'string') {
    const normalized = value.trim()
    return normalized || undefined
  }
  return undefined
}

export function resolveLayerAreaInput(area: unknown, width?: unknown, height?: unknown): (string | undefined)[] | string {
  const normalizedWidth = normalizeLayerSizeValue(width)
  const normalizedHeight = normalizeLayerSizeValue(height)

  if (normalizedWidth !== undefined || normalizedHeight !== undefined) {
    const normalizedArea = normalizeLayerAreaValue(area)
    const baseArea = Array.isArray(normalizedArea)
      ? normalizedArea
      : typeof normalizedArea === 'string' && normalizedArea !== 'auto'
        ? [normalizedArea]
        : []

    return [
      normalizedWidth ?? baseArea[0],
      normalizedHeight ?? baseArea[1],
    ]
  }

  return normalizeLayerAreaValue(area)
}

export function calculateArea(type: unknown, area: (string | undefined)[] | string, offset: unknown): string[] {
  return type !== 'drawer' && type !== 4 && type !== '4'
    ? (calculateBaseArea(area) as string[])
    : calculateDrawerArea(offset, area)
}

function normalizeLayerAreaValue(area: unknown): (string | undefined)[] | string {
  if (area == null || area === 'auto') {
    return 'auto'
  }
  if (typeof area === 'number') {
    return `${area}px`
  }
  if (typeof area === 'string') {
    return area.trim() || 'auto'
  }
  if (Array.isArray(area)) {
    return [
      normalizeLayerSizeValue(area[0]),
      normalizeLayerSizeValue(area[1]),
    ]
  }
  return 'auto'
}

// 计算宽高
export function calculateBaseArea(area: (string | undefined)[] | string | null | undefined): Array<string | undefined> {
  if (area == null || area === 'auto') {
    return []
  }
  if (typeof area == 'string') {
    return [area]
  }
  if (area[1] && area[1] === 'auto') {
    if (area[0] && area[0] === 'auto') {
      return []
    } else {
      return [area[0]]
    }
  }
  if (area[0] && area[0] === 'auto') {
    if (area[1] && area[1] !== 'auto') {
      return [undefined, area[1]]
    } else {
      return []
    }
  }
  return [...area]
}

// 抽屉宽/高
export function calculateDrawerArea(
  offset: unknown,
  drawerArea: (string | undefined)[] | string = '30%'
): string[] {
  const isVerticalEdge =
    offset === 't' ||
    offset === 'b' ||
    offset === 'tr' ||
    offset === 'tl' ||
    offset === 'br' ||
    offset === 'bl'

  if (drawerArea == null || drawerArea === 'auto') {
    drawerArea = '30%'
  }
  if (Array.isArray(drawerArea)) {
    const rawW = drawerArea[0] && drawerArea[0] !== 'auto' ? drawerArea[0] : undefined
    const rawH = drawerArea[1] && drawerArea[1] !== 'auto' ? drawerArea[1] : undefined
    if (isVerticalEdge) {
      return [rawW ?? '100%', rawH ?? '30%']
    }
    return [rawW ?? '30%', rawH ?? '100%']
  }
  if (isVerticalEdge) {
    return ['100%', drawerArea]
  }
  return [drawerArea, '100%']
}

function normalizeAreaValue(value: unknown): string {
  if (value == null || value === '' || value === 'auto') {
    return '0px'
  }
  return String(value)
}

export function calculateSizeConstraint(
  value: unknown,
  axis: 'width' | 'height',
  fallback?: number
) {
  const normalizedValue = normalizeLayerSizeValue(value)
  if (!normalizedValue) {
    return fallback
  }

  const viewportWidth =
    (typeof document !== 'undefined' ? document.documentElement?.clientWidth : 0) ||
    (typeof window !== 'undefined' ? window.innerWidth : 0) ||
    0
  const viewportHeight =
    (typeof document !== 'undefined' ? document.documentElement?.clientHeight : 0) ||
    (typeof window !== 'undefined' ? window.innerHeight : 0) ||
    0
  const viewport = axis === 'width' ? viewportWidth : viewportHeight
  const lowerValue = normalizedValue.toLowerCase()

  if (lowerValue.endsWith('px')) {
    return parseFloat(lowerValue)
  }
  if (lowerValue.endsWith('%')) {
    return (viewport * parseFloat(lowerValue)) / 100
  }
  if (lowerValue.endsWith('vw')) {
    return (viewportWidth * parseFloat(lowerValue)) / 100
  }
  if (lowerValue.endsWith('vh')) {
    return (viewportHeight * parseFloat(lowerValue)) / 100
  }

  const parsedValue = parseFloat(lowerValue)
  return Number.isFinite(parsedValue) ? parsedValue : fallback
}

/**
 * 计算 offset 属性
 */
export function calculateOffset(
  offset: string[] | string = 'auto',
  area: string[],
  type: number
) {
  if (offset == null) {
    offset = 'auto'
  }

  const safeArea = Array.isArray(area) ? area : []
  const width = normalizeAreaValue(safeArea[0])
  const height = normalizeAreaValue(safeArea[1])
  const arr = [
    't',
    'r',
    'b',
    'l',
    'lt',
    'tl',
    'lb',
    'bl',
    'rt',
    'tr',
    'rb',
    'br',
  ]
  const tls = []

  if (offset === 'auto' && type === 4) {
    offset = 'r'
  }

  if (typeof offset == 'string') {
    // convert keyword
    if (arr.indexOf(offset) > -1) {
      if (offset === 't') {
        tls[0] = '0px'
        tls[1] = 'calc(50% - ' + width + '/2)'
      }
      if (offset === 'l') {
        tls[0] = 'calc(50% - ' + height + '/2)'
        tls[1] = '0px'
      }
      if (offset === 'b') {
        tls[0] = 'calc(100% - ' + height + ')'
        tls[1] = 'calc(50% - ' + width + '/2)'
      }
      if (offset === 'r') {
        tls[0] = 'calc(50% - ' + height + '/2)'
        tls[1] = 'calc(100% - ' + width + ')'
      }
      if (offset === 'lt' || offset === 'tl') {
        tls[0] = '0px'
        tls[1] = '0px'
      }
      if (offset === 'lb' || offset === 'bl') {
        tls[0] = 'calc(100% - ' + height + ')'
        tls[1] = '0px'
      }
      if (offset === 'rt' || offset === 'tr') {
        tls[0] = '0px'
        tls[1] = 'calc(100% - ' + width + ')'
      }
      if (offset === 'rb' || offset === 'br') {
        tls[0] = 'calc(100% - ' + height + ')'
        tls[1] = 'calc(100% - ' + width + ')'
      }
    } else {
      if (offset === 'auto') {
        tls[0] = 'calc(50% - ' + height + '/2)'
        tls[1] = 'calc(50% - ' + width + '/2)'
      } else {
        tls[0] = offset
        tls[1] = 'calc(50% - ' + width + '/2)'
      }
    }
  } else if (offset && offset[0] !== undefined && offset[1] !== undefined) {
    tls[0] = offset[0]
    tls[1] = offset[1]
  } else {
    tls[0] = 'calc(50% - ' + height + '/2)'
    tls[1] = 'calc(50% - ' + width + '/2)'
  }
  return tls
}

/**
 * 转换 number 类型
 */
export function calculateType(modalType: number | string) {
  if (modalType === 'dialog' || modalType === 0 || modalType === '0') {
    return 0
  } else if (modalType === 'page' || modalType === 1 || modalType === '1') {
    return 1
  } else if (modalType === 'iframe' || modalType === 2 || modalType === '2') {
    return 2
  } else if (modalType === 'loading' || modalType === 3 || modalType === '3') {
    return 3
  } else if (modalType === 'drawer' || modalType === 4 || modalType === '4') {
    return 4
  } else if (modalType === 'photos' || modalType === 5 || modalType === '5') {
    return 5
  } else if (modalType === 'notify' || modalType === 6 || modalType === '6') {
    return 6
  } else if (modalType === 'prompt' || modalType === 7 || modalType === '7') {
    return 7
  }
  return 0
}

// 尺寸常量
export function maxArea() {
  return { w: '100%', h: '100%' }
}

// 初始位置
export function maxOffset() {
  return { t: '0px', l: '0px' }
}

// 最小化尺寸
export function minArea() {
  return { w: '180px', h: '51px' }
}

// 最小化位置
export function minOffset(left: number | string) {
  return { t: 'calc(100% - 51px)', l: left + 'px' }
}

// 元素宽高
export function getArea(dom: HTMLDivElement | null) {
  if (!dom || typeof getComputedStyle !== 'function') {
    return ['0px', '0px']
  }
  const style = getComputedStyle(dom, null)
  return [style?.width || '0px', style?.height || '0px']
}

// 最小化的队列
const minArrays: Array<string | undefined> = []

// 更新最小化队列
export function updateMinArrays(id: string, state: boolean) {
  let i = 0
  if (state) {
    const existing = minArrays.findIndex((v) => v === id)
    if (existing !== -1) {
      return existing
    }
    const index = minArrays.findIndex((v) => v === undefined)
    if (index === -1) {
      minArrays.push(id)
      i = minArrays.length - 1
    } else {
      minArrays[index] = id
      i = index
    }
  } else {
    const index = minArrays.findIndex((v) => v === id)
    if (index !== -1) {
      minArrays[index] = undefined
    }
    i = -1
  }
  return i
}

/**
 * 根据 offset 返回 anim 动画
 */
export function getDrawerAnimationClass(offset: unknown, isClose = false) {
  const suffix = ['rl']
  const prefix = 'zan-layer-drawer-anim zan-layer-anim'
  if (offset === 'l' || offset === 'lt' || offset === 'lb') {
    suffix[0] = 'lr'
  } else if (offset === 'r' || offset === 'rt' || offset === 'rb') {
    suffix[0] = 'rl'
  } else if (offset === 't' || offset === 'tr' || offset === 'tl') {
    suffix[0] = 'tb'
  } else if (offset === 'b' || offset === 'br' || offset === 'bl') {
    suffix[0] = 'bt'
  }
  return isClose ? `${prefix}-${suffix[0]}-close` : `${prefix}-${suffix[0]}`
}

/**
 * 计算 image 尺寸, 缩放尺寸
 */
export async function calculatePhotosArea(
  url: string,
  _options: object
): Promise<Array<string>> {
  if (!url || typeof Image === 'undefined') {
    return ['320px', '240px']
  }
  const img = new Image()
  img.src = url
  return new Promise((resolve, reject) => {
    if (img.complete) {
      if (img.naturalWidth === 0 || img.naturalHeight === 0) {
        zanLayer.msg('图片加载失败')
        reject(new Error('Image failed to load'))
        return
      }
      resolve(area(img))
      return
    }
    const layerId = zanLayer.load(2, { shadeOpacity: '0' })
    img.onload = () => {
      zanLayer.close(layerId)
      resolve(area(img))
    }
    img.onerror = () => {
      zanLayer.close(layerId)
      zanLayer.msg('图片加载失败')
      reject(new Error('Image failed to load'))
    }
  })

  function area(img: { width: number; height: number; naturalWidth?: number; naturalHeight?: number }) {
    const imgarea = [img.naturalWidth || img.width || 320, img.naturalHeight || img.height || 240]
    const winW = typeof window !== 'undefined' ? window.innerWidth : 1024
    const winH = typeof window !== 'undefined' ? window.innerHeight : 768
    const winarea = [Math.max(120, winW - 250), Math.max(120, winH - 250)]
    if (imgarea[0] > winarea[0] || imgarea[1] > winarea[1]) {
      const ratio = Math.max(imgarea[0] / winarea[0], imgarea[1] / winarea[1])
      if (ratio > 0 && Number.isFinite(ratio)) {
        imgarea[0] = Math.round(imgarea[0] / ratio)
        imgarea[1] = Math.round(imgarea[1] / ratio)
      }
    }
    return [imgarea[0] + 'px', imgarea[1] + 'px']
  }
}

function compareElementId(
  className: string,
  id: string
): HTMLElement | undefined {
  if (typeof document === 'undefined') {
    return undefined
  }
  const elements = document.getElementsByClassName(className)

  for (let i = 0; i < elements.length; i++) {
    const element = elements[i] as HTMLElement

    if (element.id === id) {
      return element
    }
  }

  return undefined
}

interface NotifyQueueItem {
  id: string
  offset: string
}

interface NotifyQueueWindow extends Window {
  NotifiyQueen?: NotifyQueueItem[]
}

const fallbackNotifyQueue: NotifyQueueItem[] = []

function getNotifyQueue(): NotifyQueueItem[] {
  if (typeof window === 'undefined') {
    return fallbackNotifyQueue
  }
  const win = window as NotifyQueueWindow
  win.NotifiyQueen = win.NotifiyQueen || []
  return win.NotifiyQueen
}

function parseNotifyOffset(offset: unknown) {
  const available = ['lt', 'lb', 'rt', 'rb']
  if (typeof offset !== 'string' || available.indexOf(offset) === -1) {
    return 'rt'
  }
  return offset
}

function getNotifyGap() {
  return 15
}

function getNotifyAnchor(offset: string, area: readonly (string | undefined)[]) {
  const gap = getNotifyGap()
  const width = parseFloat(area?.[0] || '') || 0

  if (offset === 'rt') {
    return {
      left: `calc(100% - ${width + gap}px)`,
    }
  }

  if (offset === 'rb') {
    return {
      left: `calc(100% - ${width + gap}px)`,
    }
  }

  if (offset === 'lt') {
    return {
      left: `${gap}px`,
    }
  }

  return {
    left: `${gap}px`,
  }
}

function getNotifyTopStyle(
  offset: string,
  stackedHeight: number,
  currentHeight: number
) {
  const gap = getNotifyGap()
  if (offset === 'rb' || offset === 'lb') {
    return `calc(100% - ${Math.max(gap + stackedHeight + currentHeight, currentHeight)}px)`
  }
  return `${Math.max(gap + stackedHeight, gap)}px`
}

export function refreshNotifyOffsets(offset: unknown) {
  const normalizedOffset = parseNotifyOffset(offset)
  const queue = getNotifyQueue().filter(
    (item) => item.offset === normalizedOffset
  )
  if (queue.length === 0) {
    return
  }

  let stackedHeight = 0

  queue.forEach((item) => {
    const dom = compareElementId('@/components/layer', item.id)
    if (!dom) {
      return
    }

    const area = [`${dom.offsetWidth}px`, `${dom.offsetHeight}px`]
    const anchor = getNotifyAnchor(normalizedOffset, area)
    dom.style.top = getNotifyTopStyle(
      normalizedOffset,
      stackedHeight,
      dom.offsetHeight
    )
    dom.style.left = anchor.left

    stackedHeight += dom.offsetHeight + getNotifyGap()
  })
}

// 计算Notify位置 队列
export function calculateNotifOffset(offset: unknown, area: readonly (string | undefined)[], layerId: string) {
  const normalizedOffset = parseNotifyOffset(offset)
  const queue = getNotifyQueue()
  if (!queue.some((item) => item.id === layerId)) {
    queue.push({
      id: layerId,
      offset: normalizedOffset,
    })
  }

  const nodeList = queue.filter((item) => item.offset === normalizedOffset)
  const selfIdx = nodeList.findIndex((item) => item.id === layerId)
  const precedingNodes = selfIdx >= 0 ? nodeList.slice(0, selfIdx) : nodeList
  const anchor = getNotifyAnchor(normalizedOffset, area)
  let stackedHeight = 0

  precedingNodes.forEach((entry) => {
    const prevNode = compareElementId('@/components/layer', entry.id)
    if (!prevNode) {
      return
    }
    stackedHeight += prevNode.offsetHeight + getNotifyGap()
  })

  return [
    getNotifyTopStyle(
      normalizedOffset,
      stackedHeight,
      parseFloat(area?.[1] || '') || 0
    ),
    anchor.left,
  ]
}

//移除Notify队列中某项，并且重新计算其他Notify位置
export function removeNotifiyFromQueen(layerId: string) {
  const notifiyQueen = getNotifyQueue()
  const index = notifiyQueen.findIndex((e: { id: string }) => e.id === layerId)
  if (index === -1) return

  const offsetType = notifiyQueen[index].offset
  notifiyQueen.splice(index, 1)
  refreshNotifyOffsets(offsetType)
}

// Notify动画类
export function getNotifyAnimationClass(offset: unknown) {
  const prefix = 'zan-layer-drawer-anim zan-layer-anim'
  let suffix = ''
  if (offset === 'lt' || offset === 'lb') {
    suffix = 'lr'
  } else {
    suffix = 'rl'
  }
  return `${prefix}-${suffix}`
}

export * from './render'
