import type { ComputedRef, Ref } from 'vue'
import type { ColumnDef } from '../types'
import type { GridActiveCellState, GridCellRange, GridRangeMatrix } from '../utils/cellRange'

export interface UseGridKeyboardNavigationOptions {
  getRowModelType: () => 'client' | 'server'
  gridRootRef: Ref<HTMLElement | null>
  findInputRef: Ref<HTMLInputElement | null>
  bodyClientHeightRef: Ref<number>
  virtualRowHeight: Ref<number>
  virtualRowCount: ComputedRef<number>
  pagedRows: ComputedRef<any[]>
  renderRows: ComputedRef<Array<{ rowId: string | number; sourceIndex: number }>>
  renderColumns: ComputedRef<ColumnDef[]>
  isStructuralColumn: (col: ColumnDef) => boolean
  resolveRowId: (row: any, fallbackIndex: number) => string | number
  resolveRangeRowByIndex: (index: number) => { row: any; rowId: string | number; sourceIndex: number } | null
  activeCell: Ref<GridActiveCellState | null>
  editingCell: Ref<{ rowId: string | number; field: string } | null>
  cellRangeSelections: Ref<GridCellRange[]>
  isGridInteractionActive: Ref<boolean>
  hasOpenTransientMenu: () => boolean
  closeTransientMenus: () => void
  cancelCellEdit: (restoreFocus?: boolean) => void
  startCellEdit: (rowId: string | number, field: string) => void
  isEditorInteractionTarget: (target: HTMLElement) => boolean
  getActiveCellRangeSelections: () => GridCellRange[]
  getSelectedRangeMatrices: () => GridRangeMatrix[]
  resolveSingleCellSelectionContext: () => GridRangeMatrix | null
  copyCurrentSelection: () => Promise<boolean>
  clearCopiedCells: (target: GridRangeMatrix[] | GridRangeMatrix | null) => boolean | void | Promise<void>
  readClipboardText: () => Promise<string>
  pasteTextToRange: (text: string) => void
  fillSelectedRangeFromActiveCell: () => void
  undoLastEdit: () => boolean
  redoLastEdit: () => boolean
  findNext: () => void
  findPrev: () => void
  scrollCellIntoView: (rowIndex: number, field: string) => void
  focusCell?: (rowId: string | number, field: string) => void
  emitRangeSelectionChange: () => void
}

export function useGridKeyboardNavigation(options: UseGridKeyboardNavigationOptions) {
  const getNavigableColumns = () => {
    return options.renderColumns.value.filter((col) => !options.isStructuralColumn(col))
  }

  const resolveActiveCellCoordinates = (navigableCols: ColumnDef[]) => {
    if (navigableCols.length === 0) {
      return null
    }
    const totalRows =
      options.getRowModelType() === 'server'
        ? options.virtualRowCount.value
        : options.pagedRows.value.length
    if (totalRows <= 0) {
      return null
    }
    const current = options.activeCell.value
    if (!current) {
      return { rowIndex: 0, colIndex: 0, totalRows }
    }
    const colIndex = navigableCols.findIndex((col) => col.field === current.field)
    const resolvedColIndex = colIndex >= 0 ? colIndex : 0
    if (options.getRowModelType() === 'server') {
      const visibleItem = options.renderRows.value.find((item) => item.rowId === current.rowId)
      if (visibleItem) {
        return { rowIndex: visibleItem.sourceIndex, colIndex: resolvedColIndex, totalRows }
      }
      const anchor = options.cellRangeSelections.value[options.cellRangeSelections.value.length - 1]
      const rowIndex = anchor ? Math.max(0, Math.min(totalRows - 1, anchor.endRowIndex)) : 0
      return { rowIndex, colIndex: resolvedColIndex, totalRows }
    }
    const rows = options.pagedRows.value
    let rowIndex = -1
    for (let i = 0; i < rows.length; i += 1) {
      if (options.resolveRowId(rows[i], i) === current.rowId) {
        rowIndex = i
        break
      }
    }
    return { rowIndex: rowIndex >= 0 ? rowIndex : 0, colIndex: resolvedColIndex, totalRows }
  }

  const navigateGridCellByKey = (event: KeyboardEvent) => {
    if (options.hasOpenTransientMenu()) {
      return false
    }
    const navigableCols = getNavigableColumns()
    const coords = resolveActiveCellCoordinates(navigableCols)
    if (!coords) {
      return false
    }

    let targetRowIndex = coords.rowIndex
    let targetColIndex = coords.colIndex
    const pageJump = Math.max(
      1,
      Math.floor((options.bodyClientHeightRef.value || 360) / Math.max(1, options.virtualRowHeight.value))
    )

    switch (event.key) {
      case 'ArrowUp':
        targetRowIndex = Math.max(0, coords.rowIndex - 1)
        break
      case 'ArrowDown':
        targetRowIndex = Math.min(coords.totalRows - 1, coords.rowIndex + 1)
        break
      case 'ArrowLeft':
        targetColIndex = Math.max(0, coords.colIndex - 1)
        break
      case 'ArrowRight':
        targetColIndex = Math.min(navigableCols.length - 1, coords.colIndex + 1)
        break
      case 'Tab':
        if (event.shiftKey) {
          if (coords.colIndex > 0) {
            targetColIndex = coords.colIndex - 1
          } else if (coords.rowIndex > 0) {
            targetRowIndex = coords.rowIndex - 1
            targetColIndex = navigableCols.length - 1
          }
        } else if (coords.colIndex < navigableCols.length - 1) {
          targetColIndex = coords.colIndex + 1
        } else if (coords.rowIndex < coords.totalRows - 1) {
          targetRowIndex = coords.rowIndex + 1
          targetColIndex = 0
        }
        break
      case 'Home':
        if (event.ctrlKey || event.metaKey) {
          targetRowIndex = 0
        }
        targetColIndex = 0
        break
      case 'End':
        if (event.ctrlKey || event.metaKey) {
          targetRowIndex = coords.totalRows - 1
        }
        targetColIndex = navigableCols.length - 1
        break
      case 'PageUp':
        targetRowIndex = Math.max(0, coords.rowIndex - pageJump)
        break
      case 'PageDown':
        targetRowIndex = Math.min(coords.totalRows - 1, coords.rowIndex + pageJump)
        break
      default:
        return false
    }

    const targetCol = navigableCols[targetColIndex]
    const targetRow = options.resolveRangeRowByIndex(targetRowIndex)
    if (!targetCol || !targetRow) {
      return false
    }
    const targetRowId = targetRow.rowId

    event.preventDefault()
    options.isGridInteractionActive.value = true

    if (event.shiftKey && event.key.startsWith('Arrow')) {
      const existing = options.cellRangeSelections.value[options.cellRangeSelections.value.length - 1]
      const anchorRowIndex = existing ? existing.startRowIndex : coords.rowIndex
      const anchorField = existing ? existing.startField : navigableCols[coords.colIndex].field
      options.cellRangeSelections.value = [
        {
          startRowIndex: anchorRowIndex,
          endRowIndex: targetRowIndex,
          startField: anchorField,
          endField: targetCol.field
        }
      ]
      options.emitRangeSelectionChange()
    } else {
      options.activeCell.value = { rowId: targetRowId, field: targetCol.field }
      if (options.cellRangeSelections.value.length > 0) {
        options.cellRangeSelections.value = []
        options.emitRangeSelectionChange()
      }
    }

    options.scrollCellIntoView(targetRowIndex, targetCol.field)
    options.focusCell?.(targetRowId, targetCol.field)
    return true
  }

  const handleGlobalKeydown = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return
    const root = options.gridRootRef.value
    if (!root?.isConnected) return
    const key = event.key.toLowerCase()
    const target = event.target as HTMLElement | null
    // Selection survives dialogs and toolbar actions. Only the focused grid owns the keyboard.
    // A virtualized cell can unmount mid-interaction and leave focus on the document body.
    if (target === root.ownerDocument.body) {
      if (!options.isGridInteractionActive.value) return
    } else if (target?.closest?.('.zan-grid') !== root) {
      return
    }

    if (event.key === 'Escape' && options.hasOpenTransientMenu()) {
      event.preventDefault()
      options.closeTransientMenus()
      return
    }

    if (event.key === 'Escape' && options.editingCell.value) {
      const prevCell = { ...options.editingCell.value }
      event.preventDefault()
      options.cancelCellEdit(true)
      options.focusCell?.(prevCell.rowId, prevCell.field)
      return
    }

    if ((event.ctrlKey || event.metaKey) && key === 'f') {
      event.preventDefault()
      options.findInputRef.value?.focus()
      options.findInputRef.value?.select()
      return
    }

    if (event.key === 'F3') {
      event.preventDefault()
      if (event.shiftKey) {
        options.findPrev()
      } else {
        options.findNext()
      }
      return
    }

    if (target && (options.isEditorInteractionTarget(target) ||
      target.closest('input, textarea, select, button, a[href], [contenteditable="true"]'))) {
      return
    }

    if ((event.ctrlKey || event.metaKey) && key === 'z') {
      event.preventDefault()
      if (event.shiftKey) {
        options.redoLastEdit()
      } else {
        options.undoLastEdit()
      }
      return
    }

    if ((event.ctrlKey || event.metaKey) && key === 'y') {
      event.preventDefault()
      options.redoLastEdit()
      return
    }

    if ((event.ctrlKey || event.metaKey) && key === 'c') {
      event.preventDefault()
      void options.copyCurrentSelection()
      return
    }

    if ((event.ctrlKey || event.metaKey) && key === 'x') {
      event.preventDefault()
      const selectedMatrices = options.getSelectedRangeMatrices()
      const singleCellSelection =
        selectedMatrices.length === 0 ? options.resolveSingleCellSelectionContext() : null
      void options.copyCurrentSelection().then((copied) => {
        if (copied) {
          void options.clearCopiedCells(selectedMatrices.length > 0 ? selectedMatrices : singleCellSelection)
        }
      })
      return
    }

    if ((event.ctrlKey || event.metaKey) && key === 'v') {
      event.preventDefault()
      void options.readClipboardText().then((text) => {
        options.pasteTextToRange(text)
      })
      return
    }

    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault()
      options.fillSelectedRangeFromActiveCell()
      return
    }

    if (
      (event.key === 'Delete' || event.key === 'Backspace') &&
      (options.activeCell.value || options.getActiveCellRangeSelections().length > 0)
    ) {
      event.preventDefault()
      const selectedMatrices = options.getSelectedRangeMatrices()
      const singleCellSelection =
        selectedMatrices.length === 0 ? options.resolveSingleCellSelectionContext() : null
      void options.clearCopiedCells(selectedMatrices.length > 0 ? selectedMatrices : singleCellSelection)
      return
    }

    if ((event.key === 'F2' || event.key === 'Enter') && options.activeCell.value && !options.editingCell.value) {
      event.preventDefault()
      options.startCellEdit(options.activeCell.value.rowId, options.activeCell.value.field)
      return
    }

    if (
      event.key === 'ArrowUp' ||
      event.key === 'ArrowDown' ||
      event.key === 'ArrowLeft' ||
      event.key === 'ArrowRight' ||
      event.key === 'Tab' ||
      event.key === 'Home' ||
      event.key === 'End' ||
      event.key === 'PageUp' ||
      event.key === 'PageDown'
    ) {
      navigateGridCellByKey(event)
    }
  }

  return {
    getNavigableColumns,
    resolveActiveCellCoordinates,
    navigateGridCellByKey,
    handleGlobalKeydown
  }
}
