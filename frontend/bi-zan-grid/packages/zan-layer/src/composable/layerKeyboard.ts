import { inject, onBeforeUnmount, provide, type InjectionKey } from 'vue'

type CloseGuard = () => boolean
const guardKey: InjectionKey<Set<CloseGuard>> = Symbol('zan-layer-close')

export function provideLayerGuards() {
  const guards = new Set<CloseGuard>()
  provide(guardKey, guards)
  return () => {
    for (const guard of guards) if (!guard()) return false
    return true
  }
}

/** Veto user-initiated dismissal. Explicit layer.close still releases the host on teardown. */
export function useLayerCloseGuard(guard: CloseGuard) {
  const guards = inject(guardKey, null)
  if (!guards) return
  guards.add(guard)
  onBeforeUnmount(() => guards.delete(guard))
}

interface LayerEntry {
  id: string
  element: HTMLElement
  modal: boolean
  dismiss: () => void
}

const layers = new Set<LayerEntry>()

function topLayer() {
  let top: LayerEntry | undefined
  for (const item of layers) {
    if (!item.element.isConnected) continue
    if (!top || Number(item.element.style.zIndex) >= Number(top.element.style.zIndex)) top = item
  }
  return top
}

/** With no ID, test whether the underlying page owns the keyboard. */
export function isTopLayer(id = '') {
  return (topLayer()?.id ?? '') === id
}

function handleKeydown(event: KeyboardEvent) {
  if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return
  if (event.key !== 'Escape' && event.key !== 'Tab') return
  const top = topLayer()
  if (!top) return
  const root = top.element
  // Portalled menus and dialogs own their own focus and Escape handling.
  if (document.querySelector('.n-modal, .n-dialog, .n-drawer, .n-dropdown-menu, .n-base-select-menu, .n-date-panel, .n-time-picker-panel')) return
  if (event.key === 'Escape') {
    event.preventDefault()
    if (!event.repeat) top.dismiss()
    return
  }
  if (!top.modal) return
  const items = Array.from(root.querySelectorAll<HTMLElement>(
    'button, a[href], input, select, textarea, [tabindex], [contenteditable="true"]'
  )).filter(el => el.tabIndex >= 0 && !el.matches(':disabled, [aria-disabled="true"]') && el.getClientRects().length)
  const first = items[0] ?? root
  const last = items[items.length - 1] ?? root
  const active = document.activeElement
  if (!root.contains(active) || active === root || active === (event.shiftKey ? first : last)) {
    event.preventDefault()
    const target = event.shiftKey ? last : first
    target.focus()
  }
}

export function registerLayer(entry: LayerEntry) {
  const previous = document.activeElement
  if (!layers.size) document.addEventListener('keydown', handleKeydown)
  layers.add(entry)
  if (entry.modal && topLayer() === entry && !entry.element.contains(previous)) {
    entry.element.focus({ preventScroll: true })
  }
  return () => {
    const returnFocus = topLayer() === entry || entry.element.contains(document.activeElement)
    layers.delete(entry)
    if (!layers.size) document.removeEventListener('keydown', handleKeydown)
    if (!returnFocus) return
    const parent = topLayer()?.element
    if (previous instanceof HTMLElement && previous.isConnected && (!parent || parent.contains(previous))) {
      previous.focus({ preventScroll: true })
    } else {
      parent?.focus({ preventScroll: true })
    }
  }
}
