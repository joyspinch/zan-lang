import { effectScope } from 'vue'
import { describe, expect, it, vi } from 'vitest'
import { useGridRangeClipboard, type UseGridRangeClipboardOptions } from './useGridRangeClipboard'

describe('grid mouse selection', () => {
  it('restores all selected ranges and drops an unfinished fill when the grid is cached', () => {
    const applyCellPatches = vi.fn()
    const grid = useGridRangeClipboard({
      getRenderColumns: () => [{ field: 'name' }],
      emitRangeSelectionChange: vi.fn(),
      applyCellPatches
    } as unknown as UseGridRangeClipboardOptions)
    const doc = new EventTarget()
    vi.stubGlobal('document', Object.assign(doc, {
      elementFromPoint: () => ({ closest: () => ({ dataset: { field: 'name', sourceIndex: '6' } }) })
    }))
    try {
      for (const row of [0, 3]) {
        grid.addCellRange({ startRowIndex: row, endRowIndex: row, startField: 'name', endField: 'name' })
      }
      const before = grid.getCellRanges()
      grid.beginFillHandleDrag(3, 'name', { button: 0 } as MouseEvent)
      doc.dispatchEvent(new Event('mousemove'))
      expect(grid.cellRangeSelection.value?.endRowIndex).toBe(6)
      grid.cancelRangeDrag()
      doc.dispatchEvent(new Event('mouseup'))
      expect(grid.getCellRanges()).toEqual(before)
      expect(grid.cellRangeSelection.value).toEqual(before[1])
      expect(applyCellPatches).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('preserves ordinary and Ctrl clicks and suppresses clicks only after crossing cells', () => {
    const grid = useGridRangeClipboard({
      getRenderColumns: () => [{ field: 'name' }],
      getIsColumnResizing: () => false,
      getIsEditing: () => false,
      emitRangeSelectionChange: vi.fn()
    } as unknown as UseGridRangeClipboardOptions)
    const start = (ctrlKey: boolean) => grid.beginCellRangeSelection({}, 0, 'name', {
      button: 0, ctrlKey, preventDefault: vi.fn()
    } as unknown as MouseEvent)
    vi.stubGlobal('window', { setTimeout: vi.fn() })
    try {
      for (const ctrlKey of [false, true]) {
        start(ctrlKey)
        grid.extendCellRangeSelection(0, 'name')
        grid.finalizeCellRangeSelection()
        expect(grid.suppressNextCellClickAfterRangeDrag.value).toBe(false)
      }
      start(false)
      grid.extendCellRangeSelection(2, 'name')
      grid.finalizeCellRangeSelection()
      expect(grid.suppressNextCellClickAfterRangeDrag.value).toBe(true)
      expect(grid.cellRangeSelection.value?.endRowIndex).toBe(2)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('clears the deferred click suppression when its scope is disposed', () => {
    vi.useFakeTimers()
    vi.stubGlobal('window', { setTimeout })
    const scope = effectScope()
    try {
      const grid = scope.run(() => useGridRangeClipboard({
        getRenderColumns: () => [{ field: 'name' }],
        getIsColumnResizing: () => false,
        getIsEditing: () => false,
        emitRangeSelectionChange: vi.fn()
      } as unknown as UseGridRangeClipboardOptions))
      if (!grid) {
        throw new Error('range clipboard scope was not created')
      }

      grid.beginCellRangeSelection({}, 0, 'name', {
        button: 0, ctrlKey: false, preventDefault: vi.fn()
      } as unknown as MouseEvent)
      grid.extendCellRangeSelection(2, 'name')
      grid.finalizeCellRangeSelection()
      expect(grid.suppressNextCellClickAfterRangeDrag.value).toBe(true)

      scope.stop()
      expect(vi.getTimerCount()).toBe(0)
      expect(grid.suppressNextCellClickAfterRangeDrag.value).toBe(false)
    } finally {
      scope.stop()
      vi.unstubAllGlobals()
      vi.useRealTimers()
    }
  })
})
