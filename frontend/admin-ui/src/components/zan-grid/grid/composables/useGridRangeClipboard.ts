import { computed, getCurrentScope, onScopeDispose, ref } from 'vue'
import {
  buildGridCellRangeSelectionState,
  buildGridFillHandleDragTargetState,
  buildGridFillHandlePatches,
  buildGridRangeFillPatches,
  buildGridRangeMatricesFromResolver,
  buildGridRangeMatrixFromResolver,
  buildGridSelectedRangeData,
  buildGridTabularText,
  buildInitialGridCellRangeDragState,
  buildInitialGridFillHandleDragState,
  canBeginGridCellRangeSelection,
  getActiveGridCellRanges,
  isGridCellInSelectedRange,
  isGridCellRangeAnchor as isGridCellRangeAnchorFromRanges,
  isGridCellRangeHandle as isGridCellRangeHandleFromRange,
  normalizeGridCellRange,
  parseGridClipboardMatrix,
  resolveGridCellRangeDatasetPosition,
  resolveGridCellRangeDragUpdate,
  resolveGridFillHandleDatasetPosition,
  type GridCellRange as CellRange,
  type GridFillHandleDragState,
  type GridRangeMatrix as RangeMatrix
} from '../cells/cell-range'
import {
  buildGridContextMenuClearPatches,
  buildGridContextMenuPastePatches,
  buildGridContextMenuPasteTargetMatrices,
  getGridClearedCellValue,
  resolveGridContextMenuClearTargetMatrices,
  resolveGridContextMenuPasteFallbackTarget,
  resolveGridContextMenuSingleCellSelection
} from '../controls/grid-context-menu'
import { getGridHeaderGroupPath as normalizeHeaderGroupPath } from '../columns/grid-header-groups'
import {
  isGridDetailRowData,
  isGridGroupRowData,
  isGridLoadingRowData,
  isGridSyntheticRowData
} from '../rows/row-kind'
import type { ColumnDef, GridSelectedRangeData } from '../types'

export interface UseGridRangeClipboardOptions {
  getRowModelType: () => 'client' | 'server' | undefined
  getRenderColumns: () => ColumnDef[]
  getVisibleColumns: () => ColumnDef[]
  getRenderRows: () => Array<{ row: any; rowId: string | number; sourceIndex: number }>
  getPagedRows: () => any[]
  getActiveCell: () => { rowId: string | number; field: string } | null
  getIsColumnResizing: () => boolean
  getIsEditing: () => boolean
  getServerRowAt: (index: number, allowFetch?: boolean) => any
  resolveRowId: (row: any, fallbackIndex: number) => string | number
  isStructuralColumn: (column?: ColumnDef | null) => boolean
  parseEditorValue: (row: any, column: ColumnDef, value: any) => any
  formatCell: (row: any, column: ColumnDef, rowId?: string | number) => any
  applyCellPatches: (patches: Array<{ rowId: string | number; column: ColumnDef; value: any }>) => void
  getCopyContext: () => RangeMatrix[] | null
  emitRangeSelectionChange: () => void
}

export const useGridRangeClipboard = (options: UseGridRangeClipboardOptions) => {
  const cellRangeDragActive = ref(false)
  const cellRangeAnchor = ref<{ rowIndex: number; field: string } | null>(null)
  const cellRangeSelection = ref<CellRange | null>(null)
  const cellRangeSelections = ref<CellRange[]>([])
  const cellRangePreserveSelectionOnDrag = ref(false)
  const suppressNextCellClickAfterRangeDrag = ref(false)
  let rangeMoved = false
  const fillHandleDragState = ref<(GridFillHandleDragState & { originalRanges: CellRange[] }) | null>(null)
  let suppressNextCellClickTimer: number | null = null

  const renderColumnFields = computed(() => options.getRenderColumns().map(column => column.field))
  const renderColumnFieldIndexMap = computed(() => {
    const map = new Map<string, number>()
    const fields = renderColumnFields.value
    for (let i = 0; i < fields.length; i += 1) {
      map.set(fields[i], i)
    }
    return map
  })

  const normalizeCellRange = (
    startRowIndex: number,
    endRowIndex: number,
    startField: string,
    endField: string
  ): CellRange | null => {
    return normalizeGridCellRange(
      startRowIndex,
      endRowIndex,
      startField,
      endField,
      renderColumnFields.value
    )
  }

  const getActiveCellRangeSelections = () => {
    return getActiveGridCellRanges(cellRangeSelections.value, cellRangeSelection.value)
  }

  const setCellRangeSelection = (range: CellRange, append = false) => {
    const nextState = buildGridCellRangeSelectionState(range, append, cellRangeSelections.value)
    cellRangeSelection.value = nextState.selection
    cellRangeSelections.value = nextState.selections
    options.emitRangeSelectionChange()
  }

  const isCellInSelectedRange = (rowIndex: number, field: string): boolean => {
    return isGridCellInSelectedRange(
      rowIndex,
      field,
      getActiveCellRangeSelections(),
      renderColumnFields.value,
      renderColumnFieldIndexMap.value
    )
  }

  const isCellRangeAnchor = (rowIndex: number, field: string): boolean => {
    return isGridCellRangeAnchorFromRanges(rowIndex, field, getActiveCellRangeSelections())
  }

  const isCellRangeHandle = (rowIndex: number, field: string): boolean => {
    return isGridCellRangeHandleFromRange(
      rowIndex,
      field,
      cellRangeSelection.value,
      cellRangeDragActive.value || !!fillHandleDragState.value
    )
  }

  const resolveRangeRowByIndex = (rowIndex: number) => {
    if (rowIndex < 0) {
      return null
    }
    if (options.getRowModelType() === 'server') {
      const serverRow = options.getServerRowAt(rowIndex)
      if (!serverRow) {
        return null
      }
      return {
        row: serverRow,
        rowId: options.resolveRowId(serverRow, rowIndex),
        sourceIndex: rowIndex
      }
    }
    const rows = options.getPagedRows()
    if (rowIndex >= rows.length) {
      return null
    }
    const row = rows[rowIndex]
    return {
      row,
      rowId: options.resolveRowId(row, rowIndex),
      sourceIndex: rowIndex
    }
  }

  const getRangeMatrix = (selection: CellRange): RangeMatrix | null => {
    return buildGridRangeMatrixFromResolver(selection, options.getRenderColumns(), resolveRangeRowByIndex, {
      excludeColumn: options.isStructuralColumn,
      excludeRow: row => isGridSyntheticRowData(row) || isGridLoadingRowData(row)
    })
  }

  const getSelectedRangeMatrices = (): RangeMatrix[] => {
    return buildGridRangeMatricesFromResolver(getActiveCellRangeSelections(), options.getRenderColumns(), resolveRangeRowByIndex, {
      excludeColumn: options.isStructuralColumn,
      excludeRow: row => isGridSyntheticRowData(row) || isGridLoadingRowData(row)
    })
  }

  const getSelectedRangeData = (): GridSelectedRangeData | null => {
    return buildGridSelectedRangeData(getSelectedRangeMatrices()[0] || null, {
      excludeColumn: column => options.isStructuralColumn(column) || column.kind === 'groupTree',
      excludeRow: row => isGridGroupRowData(row) || isGridDetailRowData(row) || isGridSyntheticRowData(row) || isGridLoadingRowData(row)
    })
  }

  const getCellElementFromPoint = (event: MouseEvent) => {
    if (typeof document === 'undefined') {
      return null
    }
    return document.elementFromPoint(event.clientX, event.clientY)?.closest('td[data-source-index][data-field]') as HTMLElement | null
  }

  function removeFillHandleListeners() {
    if (typeof document === 'undefined') {
      return
    }
    document.removeEventListener('mousemove', extendFillHandleDrag)
    document.removeEventListener('mouseup', finalizeFillHandleDrag)
  }

  const clearSuppressNextCellClickTimer = () => {
    if (suppressNextCellClickTimer !== null) {
      clearTimeout(suppressNextCellClickTimer)
      suppressNextCellClickTimer = null
    }
  }

  function extendFillHandleDrag(event: MouseEvent) {
    const dragState = fillHandleDragState.value
    if (!dragState) {
      return
    }

    const cell = getCellElementFromPoint(event)
    if (!cell) {
      return
    }

    const position = resolveGridFillHandleDatasetPosition(cell.dataset.field, cell.dataset.sourceIndex)
    if (!position) {
      return
    }

    const nextState = buildGridFillHandleDragTargetState({
      dragState,
      targetRowIndex: position.rowIndex,
      targetField: position.field,
      visibleFields: renderColumnFields.value
    })
    if (!nextState) {
      return
    }

    dragState.targetRange = nextState.targetRange
    setCellRangeSelection(nextState.targetRange)
  }

  const applyFillHandleDrag = () => {
    const dragState = fillHandleDragState.value
    if (!dragState) {
      return false
    }

    const sourceMatrix = getRangeMatrix(dragState.sourceRange)
    const targetMatrix = getRangeMatrix(dragState.targetRange)
    const patches = buildGridFillHandlePatches({
      sourceMatrix,
      targetMatrix,
      parseValue: options.parseEditorValue
    })

    options.applyCellPatches(patches)
    return patches.length > 0
  }

  function finalizeFillHandleDrag() {
    if (!fillHandleDragState.value) {
      return
    }
    applyFillHandleDrag()
    fillHandleDragState.value = null
    removeFillHandleListeners()
  }

  const beginFillHandleDrag = (rowIndex: number, field: string, event: MouseEvent) => {
    const dragState = buildInitialGridFillHandleDragState(
      cellRangeSelection.value,
      rowIndex,
      field,
      event.button
    )
    if (!dragState) {
      return
    }

    fillHandleDragState.value = { ...dragState, originalRanges: cellRangeSelections.value }
    document.addEventListener('mousemove', extendFillHandleDrag)
    document.addEventListener('mouseup', finalizeFillHandleDrag)
  }

  const clearCellRangeSelection = () => {
    cellRangeDragActive.value = false
    cellRangeAnchor.value = null
    cellRangePreserveSelectionOnDrag.value = false
    cellRangeSelection.value = null
    cellRangeSelections.value = []
    fillHandleDragState.value = null
    removeFillHandleListeners()
    options.emitRangeSelectionChange()
  }

  const beginCellRangeSelection = (row: any, rowIndex: number, field: string, event: MouseEvent) => {
    if (!canBeginGridCellRangeSelection({
      columnResizeActive: options.getIsColumnResizing(),
      editingActive: options.getIsEditing(),
      syntheticRow: isGridSyntheticRowData(row),
      mouseButton: event.button,
      suppressNextClick: suppressNextCellClickAfterRangeDrag.value,
      inSelectedRange: isCellInSelectedRange(rowIndex, field)
    })) {
      return
    }

    // Cells already disable text selection in CSS. Keep native focus on mousedown
    // so the keyboard follows the selection after clicking a toolbar or another grid.
    const dragState = buildInitialGridCellRangeDragState({
      rowIndex,
      field,
      visibleFields: renderColumnFields.value,
      currentSelections: getActiveCellRangeSelections(),
      ctrlKey: event.ctrlKey,
      metaKey: event.metaKey
    })
    if (!dragState) {
      return
    }

    rangeMoved = false
    cellRangeDragActive.value = true
    cellRangeAnchor.value = dragState.anchor
    cellRangePreserveSelectionOnDrag.value = dragState.preserveSelectionOnDrag
    if (!dragState.selectionState) {
      return
    }

    cellRangeSelection.value = dragState.selectionState.selection
    cellRangeSelections.value = dragState.selectionState.selections
    options.emitRangeSelectionChange()
  }

  const extendCellRangeSelection = (rowIndex: number, field: string) => {
    const anchor = cellRangeAnchor.value
    if (!rangeMoved && anchor?.rowIndex === rowIndex && anchor.field === field) return
    const nextState = resolveGridCellRangeDragUpdate({
      active: cellRangeDragActive.value,
      anchor: cellRangeAnchor.value,
      preserveSelectionOnDrag: cellRangePreserveSelectionOnDrag.value,
      selections: cellRangeSelections.value,
      targetRowIndex: rowIndex,
      targetField: field,
      visibleFields: renderColumnFields.value
    })
    if (!nextState) {
      return
    }

    rangeMoved = true
    cellRangePreserveSelectionOnDrag.value = nextState.preserveSelectionOnDrag
    cellRangeSelections.value = nextState.selections
    cellRangeSelection.value = nextState.selection
    options.emitRangeSelectionChange()
  }

  const resolveRangeCellFromPointerEvent = (event: MouseEvent) => {
    const pointerTarget = document.elementFromPoint(event.clientX, event.clientY) as HTMLElement | null
    const eventTarget = event.target as HTMLElement | null
    const cell = pointerTarget?.closest?.('td[data-field][data-source-index]')
      || eventTarget?.closest?.('td[data-field][data-source-index]')

    if (!(cell instanceof HTMLElement)) {
      return null
    }

    const field = cell.dataset.field || ''
    const position = resolveGridCellRangeDatasetPosition(field, cell.dataset.sourceIndex)
    if (!position) {
      return null
    }

    return position
  }

  const extendCellRangeSelectionFromPointer = (event: MouseEvent) => {
    if (!cellRangeDragActive.value || fillHandleDragState.value) {
      return
    }

    const cell = resolveRangeCellFromPointerEvent(event)
    if (!cell) {
      return
    }

    extendCellRangeSelection(cell.rowIndex, cell.field)
  }

  const finalizeCellRangeSelection = (event?: MouseEvent) => {
    if (!cellRangeDragActive.value) {
      return
    }
    if (event && !cellRangePreserveSelectionOnDrag.value) {
      const cell = resolveRangeCellFromPointerEvent(event)
      if (cell) {
        extendCellRangeSelection(cell.rowIndex, cell.field)
      }
    }
    cellRangeDragActive.value = false
    cellRangeAnchor.value = null
    cellRangePreserveSelectionOnDrag.value = false
    // A plain mouse click also starts a range. Only suppress the click after a real drag.
    if (!rangeMoved) return
    suppressNextCellClickAfterRangeDrag.value = true
    clearSuppressNextCellClickTimer()
    suppressNextCellClickTimer = window.setTimeout(() => {
      suppressNextCellClickTimer = null
      suppressNextCellClickAfterRangeDrag.value = false
    }, 0)
  }

  const copyTextToClipboard = async (text: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(text)
        return
      } catch {
        // Fallback to execCommand when Clipboard API permission is denied or non-HTTPS
      }
    }

    if (typeof document === 'undefined' || !document.body) {
      return
    }

    const textArea = document.createElement('textarea')
    textArea.value = text
    textArea.style.position = 'fixed'
    textArea.style.opacity = '0'
    textArea.style.pointerEvents = 'none'
    document.body.appendChild(textArea)
    textArea.select()
    try {
      document.execCommand('copy')
    } catch {
      // Ignore copy command failures in restricted environments
    } finally {
      document.body.removeChild(textArea)
    }
  }

  const readClipboardText = async (): Promise<string> => {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.readText) {
      try {
        return await navigator.clipboard.readText()
      } catch {
        return ''
      }
    }
    return ''
  }

  const parseClipboardMatrix = (text: string): string[][] => {
    return parseGridClipboardMatrix(text)
  }

  const buildTabularText = (
    rows: any[],
    columns: ColumnDef[],
    tabularOptions?: { includeHeaders?: boolean; includeGroupHeaders?: boolean }
  ) => {
    return buildGridTabularText(rows, columns, {
      includeHeaders: tabularOptions?.includeHeaders,
      includeGroupHeaders: tabularOptions?.includeGroupHeaders,
      formatCell: options.formatCell,
      getHeaderGroupPath: normalizeHeaderGroupPath
    })
  }

  const getClearedCellValue = (row: any, column: ColumnDef) => {
    return getGridClearedCellValue({
      row,
      column,
      parseValue: options.parseEditorValue
    })
  }

  const resolveSingleCellSelectionContext = (): RangeMatrix | null => {
    return resolveGridContextMenuSingleCellSelection({
      activeCell: options.getActiveCell(),
      renderRows: options.getRenderRows(),
      renderColumns: options.getRenderColumns(),
      isExcludedRow: row => isGridSyntheticRowData(row) || isGridLoadingRowData(row),
      isExcludedColumn: options.isStructuralColumn
    })
  }

  const resolvePasteFallbackTarget = (fallbackRowId?: string | number | null, fallbackField?: string | null) => {
    return resolveGridContextMenuPasteFallbackTarget({
      fallbackRowId,
      fallbackField,
      activeField: options.getActiveCell()?.field || '',
      renderRows: options.getRenderRows(),
      renderColumns: options.getRenderColumns(),
      activeCellContext: resolveSingleCellSelectionContext(),
      isExcludedRow: row => isGridSyntheticRowData(row) || isGridLoadingRowData(row),
      isExcludedColumn: options.isStructuralColumn
    })
  }

  const pasteTextToRange = (text: string, fallbackRowId?: string | number | null, fallbackField?: string | null) => {
    const matrix = parseClipboardMatrix(text)
    if (matrix.length === 0) {
      return false
    }

    const targets = getSelectedRangeMatrices()
    const targetMatrices = buildGridContextMenuPasteTargetMatrices({
      selectedMatrices: targets,
      fallbackTarget: targets.length > 0 ? null : resolvePasteFallbackTarget(fallbackRowId, fallbackField)
    })
    if (targetMatrices.length === 0) {
      return false
    }

    const patches = buildGridContextMenuPastePatches({
      matrix,
      targetMatrices,
      parseValue: options.parseEditorValue
    })

    options.applyCellPatches(patches)
    return patches.length > 0
  }

  const copyCurrentSelection = async (copyOptions?: { includeHeaders?: boolean; includeGroupHeaders?: boolean }) => {
    const copyContext = options.getCopyContext()
    if (!copyContext || copyContext.length === 0) {
      return false
    }

    const text = copyContext
      .map(matrix => buildTabularText(matrix.rows, matrix.columns, copyOptions))
      .join('\n')
    await copyTextToClipboard(text)
    return true
  }

  const clearRangeMatrices = (matrices: RangeMatrix[]) => {
    const patches = buildGridContextMenuClearPatches({
      matrices,
      getClearedValue: getClearedCellValue
    })
    options.applyCellPatches(patches)
    return patches.length > 0
  }

  const clearCopiedCells = (selectionOverride?: RangeMatrix | RangeMatrix[] | null) => {
    const matrices = resolveGridContextMenuClearTargetMatrices({
      selectionOverride,
      selectedMatrices: getSelectedRangeMatrices(),
      singleCellSelection: resolveSingleCellSelectionContext()
    })
    if (matrices.length === 0) {
      return false
    }
    return clearRangeMatrices(matrices)
  }

  const fillSelectedRangeFromActiveCell = () => {
    const matrices = getSelectedRangeMatrices()
    const matrix = matrices[0]
    if (!matrix) {
      return false
    }

    const activeCell = options.getActiveCell()
    let sourceRow = activeCell
      ? options.getRenderRows().find(item => item.rowId === activeCell.rowId) || null
      : matrix.entries[0] || null
    if (!sourceRow && activeCell && options.getRowModelType() !== 'server') {
      const rows = options.getPagedRows()
      const foundIndex = rows.findIndex((row, index) => options.resolveRowId(row, index) === activeCell.rowId)
      if (foundIndex >= 0) {
        sourceRow = {
          row: rows[foundIndex],
          rowId: activeCell.rowId,
          sourceIndex: foundIndex
        }
      }
    }
    if (!sourceRow) {
      sourceRow = matrix.entries[0] || null
    }
    const sourceField = activeCell?.field || matrix.columns[0]?.field || ''
    const activeColumn = options.getRenderColumns().find(column => column.field === sourceField)
      || options.getVisibleColumns().find(column => column.field === sourceField)
    if (!matrix || !sourceRow || !activeColumn || options.isStructuralColumn(activeColumn)) {
      return false
    }

    const patches = buildGridRangeFillPatches({
      matrix,
      sourceRow,
      sourceColumn: activeColumn,
      parseValue: options.parseEditorValue,
      isExcludedColumn: options.isStructuralColumn
    })
    options.applyCellPatches(patches)
    return patches.length > 0
  }

  const getCellRanges = () => {
    return getActiveCellRangeSelections().map((range) => ({ ...range }))
  }

  const addCellRange = (range: CellRange) => {
    const normalized = normalizeCellRange(
      range.startRowIndex,
      range.endRowIndex,
      range.startField,
      range.endField
    )
    if (!normalized) {
      return
    }
    setCellRangeSelection(normalized, true)
  }

  const clearRangeSelection = () => {
    clearCellRangeSelection()
  }

  const cancelRangeDrag = () => {
    clearSuppressNextCellClickTimer()
    cellRangeDragActive.value = false
    cellRangeAnchor.value = null
    cellRangePreserveSelectionOnDrag.value = false
    suppressNextCellClickAfterRangeDrag.value = false
    const fill = fillHandleDragState.value
    if (fill) {
      removeFillHandleListeners()
      fillHandleDragState.value = null
      cellRangeSelection.value = fill.sourceRange
      cellRangeSelections.value = fill.originalRanges
      options.emitRangeSelectionChange()
    }
  }

  if (getCurrentScope()) {
    onScopeDispose(cancelRangeDrag)
  }

  return {
    cellRangeDragActive,
    cancelRangeDrag,
    cellRangeSelection,
    cellRangeSelections,
    suppressNextCellClickAfterRangeDrag,
    renderColumnFieldIndexMap,
    getActiveCellRangeSelections,
    clearCellRangeSelection,
    beginCellRangeSelection,
    extendCellRangeSelection,
    extendCellRangeSelectionFromPointer,
    finalizeCellRangeSelection,
    isCellInSelectedRange,
    isCellRangeAnchor,
    isCellRangeHandle,
    beginFillHandleDrag,
    resolveRangeRowByIndex,
    getSelectedRangeMatrices,
    getSelectedRangeData,
    copyTextToClipboard,
    readClipboardText,
    resolveSingleCellSelectionContext,
    pasteTextToRange,
    copyCurrentSelection,
    clearCopiedCells,
    fillSelectedRangeFromActiveCell,
    getCellRanges,
    addCellRange,
    clearRangeSelection
  }
}
