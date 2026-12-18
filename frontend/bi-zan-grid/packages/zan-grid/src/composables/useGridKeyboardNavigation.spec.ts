import { describe, expect, it, vi } from 'vitest'
import { useGridKeyboardNavigation, type UseGridKeyboardNavigationOptions } from './useGridKeyboardNavigation'

function setup() {
  const body = { closest: () => null }
  const root = { isConnected: true, ownerDocument: { body } }
  const active = { value: true }
  const preventDefault = vi.fn()
  const undoLastEdit = vi.fn()
  const closeTransientMenus = vi.fn()
  const options = {
    gridRootRef: { value: root },
    isGridInteractionActive: active,
    activeCell: { value: { rowId: 1, field: 'name' } },
    hasOpenTransientMenu: () => true,
    isEditorInteractionTarget: () => false,
    closeTransientMenus,
    undoLastEdit
  } as unknown as UseGridKeyboardNavigationOptions
  const { handleGlobalKeydown } = useGridKeyboardNavigation(options)
  function press(key: string, target: object, overrides: Partial<KeyboardEvent> = {}) {
    handleGlobalKeydown({ key, target, ctrlKey: key === 'z', preventDefault, ...overrides } as KeyboardEvent)
  }
  const cell = { closest: (selector: string) => selector === '.zan-grid' ? root : null }
  return { press, active, root, body, cell, preventDefault, undoLastEdit, closeTransientMenus }
}

describe('Grid keyboard ownership', () => {
  it('does not consume keys from dialogs, toolbars or a different grid despite a retained selection', () => {
    const { press, preventDefault, closeTransientMenus } = setup()
    for (const target of [{ closest: () => null }, { closest: () => ({}) }]) {
      for (const key of ['Tab', 'Delete', 'Escape', 'Enter', 'z']) press(key, target)
      press('v', target, { ctrlKey: true })
    }
    expect(preventDefault).not.toHaveBeenCalled()
    expect(closeTransientMenus).not.toHaveBeenCalled()
  })

  it('keeps cell keyboard navigation alive during virtualization and yields to native controls and IME', () => {
    const { press, active, root, cell, body, undoLastEdit, closeTransientMenus } = setup()
    press('Escape', cell)
    expect(closeTransientMenus).toHaveBeenCalledOnce()
    press('z', cell)
    press('z', body)
    expect(undoLastEdit).toHaveBeenCalledTimes(2)
    active.value = false
    press('z', body)
    press('z', cell, { isComposing: true })
    press('z', cell, { defaultPrevented: true })
    press('z', { closest: () => root })
    root.isConnected = false
    press('z', cell)
    expect(undoLastEdit).toHaveBeenCalledTimes(2)
  })
})
