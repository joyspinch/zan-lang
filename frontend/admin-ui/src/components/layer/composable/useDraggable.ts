function getParentNode(el: HTMLElement | null): HTMLElement | null {
  let current: Node | null = el?.parentNode || null
  while (current) {
    if (current instanceof HTMLElement) {
      const position = getComputedStyle(current).position
      if (position === 'relative' || position === 'absolute' || position === 'fixed' || position === 'sticky') {
        return current
      }
    }
    current = current.parentNode
  }
  return null
}

// 处理mousemove到iframe区域会造成事件中断
const handleIframeEvent = (value: 'none' | 'auto') => {
  if (typeof document === 'undefined') return
  const iframeDoms = document.querySelectorAll('.zan-layer iframe')

  iframeDoms.forEach((iframe) => {
    ;(iframe as HTMLIFrameElement).style.pointerEvents = value
  })
}

export const useMove = function (
  el: HTMLElement,
  moveOut: boolean,
  callback: Function,
  endCallback: Function,
  startCallback: Function
): () => void {
  if (!el || typeof document === 'undefined') {
    return () => {}
  }

  let offsetX = 0
  let offsetY = 0
  let clientX = 0
  let clientY = 0
  let flag = true
  let activeCleanup: (() => void) | null = null

  const isTitleDragTarget = (event: MouseEvent) => {
    const target = event.target as HTMLElement | null
    if (!target) {
      return false
    }

    if (target.closest('button, input, textarea, select, a')) {
      return false
    }

    const path = (event.composedPath && event.composedPath()) || (event as MouseEvent & { path?: EventTarget[] }).path || []
    return path.some((node: unknown) => {
      return node instanceof HTMLElement && node.classList.contains('zan-layer-title')
    })
  }

  const onMouseDown = function (event: MouseEvent) {
    if (!isTitleDragTarget(event) || event.button !== 0 || !el) {
      return
    }

    activeCleanup?.()
    handleIframeEvent('none')

    const cs = getComputedStyle(el)
    const marginLeft = parseInt(cs.marginLeft, 10) || 0
    const marginTop = parseInt(cs.marginTop, 10) || 0
    offsetX = event.pageX - el.offsetLeft + marginLeft
    offsetY = event.pageY - el.offsetTop + marginTop
    clientX = event.clientX
    clientY = event.clientY
    flag = true

    const prevUserSelect = document.body.style.userSelect
    const prevCursor = document.body.style.cursor
    document.body.style.userSelect = 'none'
    document.body.style.cursor = 'move'

    const move = function (moveEvent: MouseEvent) {
      if (!el) return
      if (moveEvent.clientX - clientX !== 0 || moveEvent.clientY - clientY !== 0) {
        if (flag) {
          flag = false
          startCallback()
        }
      }

      let x = moveEvent.pageX - offsetX
      let y = moveEvent.pageY - offsetY
      const documentWidth = document.documentElement.clientWidth
      const documentHeight = document.documentElement.clientHeight

      if (!moveOut) {
        let documentX = Math.max(0, documentWidth - el.offsetWidth)
        let documentY = Math.max(0, documentHeight - el.offsetHeight)

        if (el.style.position === 'absolute') {
          const parent = getParentNode(el)
          if (parent != null) {
            documentX = Math.max(0, parent.clientWidth - el.offsetWidth)
            documentY = Math.max(0, parent.clientHeight - el.offsetHeight)
          }
        }

        if (x < 0) {
          x = 0
        } else if (x > documentX) {
          x = documentX
        }
        if (y < 0) {
          y = 0
        } else if (y > documentY) {
          y = documentY
        }
      }
      el.style.top = y + 'px'
      el.style.left = x + 'px'
      callback(el.style.left, el.style.top)
    }

    const stop = function () {
      const moved = !flag
      flag = true
      document.body.style.userSelect = prevUserSelect
      document.body.style.cursor = prevCursor
      handleIframeEvent('auto')
      document.removeEventListener('mousemove', move)
      document.removeEventListener('mouseup', stop)
      window.removeEventListener('blur', stop)
      activeCleanup = null
      if (moved) {
        endCallback()
      }
    }

    activeCleanup = () => {
      document.body.style.userSelect = prevUserSelect
      document.body.style.cursor = prevCursor
      handleIframeEvent('auto')
      document.removeEventListener('mousemove', move)
      document.removeEventListener('mouseup', stop)
      window.removeEventListener('blur', stop)
      activeCleanup = null
    }

    document.addEventListener('mousemove', move, { passive: false })
    document.addEventListener('mouseup', stop)
    window.addEventListener('blur', stop)
  }

  el.addEventListener('mousedown', onMouseDown)

  return () => {
    activeCleanup?.()
    el.removeEventListener('mousedown', onMouseDown)
  }
}

export const useResize = function (
  el: HTMLElement,
  callback: Function,
  endCallback: Function,
  startCallback: Function,
  constraints?:
    | {
        minWidth?: number
        maxWidth?: number
        minHeight?: number
        maxHeight?: number
      }
    | (() => {
        minWidth?: number
        maxWidth?: number
        minHeight?: number
        maxHeight?: number
      })
): () => void {
  if (!el || typeof document === 'undefined') {
    return () => {}
  }

  let clientX = 0
  let clientY = 0
  let flag = true
  let activeCleanup: (() => void) | null = null

  const onMouseDown = function (event: MouseEvent) {
    const target = event.target as HTMLElement | null
    if (!target || !target.classList?.contains('zan-layer-resize')) {
      return
    }
    if (event.button !== 0 || !el) {
      return
    }

    activeCleanup?.()
    handleIframeEvent('none')
    const resizeConstraints =
      typeof constraints === 'function' ? constraints() : constraints

    const rect = el.getBoundingClientRect()
    const x = rect.left
    const y = rect.top
    clientX = event.clientX
    clientY = event.clientY
    flag = true

    const prevUserSelect = document.body.style.userSelect
    const prevCursor = document.body.style.cursor
    document.body.style.userSelect = 'none'
    document.body.style.cursor = 'se-resize'

    const move = function (moveEvent: MouseEvent) {
      if (typeof window !== 'undefined' && window.getSelection) {
        window.getSelection()?.removeAllRanges()
      }
      if (!el) return
      const offsetX = moveEvent.clientX
      const offsetY = moveEvent.clientY

      if (offsetX - clientX !== 0 || offsetY - clientY !== 0) {
        if (flag) {
          flag = false
          startCallback()
        }
      }

      let w = offsetX - x
      let h = offsetY - y

      const minWidth = resizeConstraints?.minWidth ?? 260
      const minHeight = resizeConstraints?.minHeight ?? 115
      const maxWidth = resizeConstraints?.maxWidth
      const maxHeight = resizeConstraints?.maxHeight

      if (w < minWidth) w = minWidth
      if (h < minHeight) h = minHeight
      if (typeof maxWidth === 'number' && Number.isFinite(maxWidth) && w > maxWidth) {
        w = maxWidth
      }
      if (typeof maxHeight === 'number' && Number.isFinite(maxHeight) && h > maxHeight) {
        h = maxHeight
      }

      el.style.width = w + 'px'
      el.style.height = h + 'px'
      callback(el.style.width, el.style.height)
    }

    const stop = function () {
      const resized = !flag
      flag = true
      document.body.style.userSelect = prevUserSelect
      document.body.style.cursor = prevCursor
      handleIframeEvent('auto')
      document.removeEventListener('mousemove', move)
      document.removeEventListener('mouseup', stop)
      window.removeEventListener('blur', stop)
      activeCleanup = null
      if (resized) {
        endCallback()
      }
    }

    activeCleanup = () => {
      document.body.style.userSelect = prevUserSelect
      document.body.style.cursor = prevCursor
      handleIframeEvent('auto')
      document.removeEventListener('mousemove', move)
      document.removeEventListener('mouseup', stop)
      window.removeEventListener('blur', stop)
      activeCleanup = null
    }

    document.addEventListener('mousemove', move, { passive: false })
    document.addEventListener('mouseup', stop)
    window.addEventListener('blur', stop)
  }

  el.addEventListener('mousedown', onMouseDown)

  return () => {
    activeCleanup?.()
    el.removeEventListener('mousedown', onMouseDown)
  }
}
