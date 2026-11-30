import { nextTick, ref, type Ref } from 'vue'
import {
  applyCellEditToRows,
  applyFieldChangesToRows,
  applyRowPatchesBatchToRows,
  applyRowPatchToRows,
  createBatchEditResult,
  deleteBatchEditChange,
  getBatchEditStagedChange,
  groupCellPatchesByRow,
  listBatchEditChanges,
  upsertBatchEditChange
} from '../utils/batchEdit'
import {
  canStartGridCellEdit,
  getGridEditorInputValue,
  isGridEditingCellMatch,
  parseGridEditorValue
} from '../utils/cellRendering'
import {
  buildEditHistoryEntries,
  pushUndoEntries,
  shiftRedoToUndo,
  shiftUndoToRedo,
  type EditHistoryEntry
} from '../utils/editHistory'
import { clearFormulaField } from '../utils/formula'
import { isGridLoadingRowData, isGridSyntheticRowData } from '../utils/rowKind'
import type {
  ColumnDef,
  GridBatchEditResult,
  GridEditChange,
  ServerSideDatasource,
  ServerSideRefreshOptions
} from '../types'

export interface UseGridEditingOptions {
  getRowModelType: () => 'client' | 'server' | undefined
  getBatchEditProp: () => boolean | undefined
  getServerDatasource: () => ServerSideDatasource | undefined
  getGridRootEl: () => HTMLElement | null
  localRows: Ref<any[]>
  localColumns: Ref<ColumnDef[]>
  getRenderColumns: () => ColumnDef[]
  getProcessedRows: () => any[]
  setActiveCell: (cell: { rowId: string | number; field: string } | null) => void
  onRestoreCellFocus?: (rowId: string | number, field: string) => void
  clearSortedRowsState: () => void
  isStructuralColumn: (column?: ColumnDef | null) => boolean
  resolveRowId: (row: any, fallbackIndex: number) => string | number
  evaluateDiffRows: (previousRows: any[], nextRows: any[]) => any[]
  escapeAttrSelector: (value: string | number) => string
  findServerCachedRowById: (rowId: string | number) => {
    blockIndex: number
    rowIndexInBlock: number
    blockRows: any[]
    row: any
  } | null
  patchServerCachedRow: (
    rowId: string | number,
    data: Record<string, any>,
    options?: { persistEditedValues?: boolean }
  ) => { previousRow: any; nextRow: any } | null
  queueServerRefreshAfterMutation: (
    result: Promise<unknown> | unknown,
    options?: ServerSideRefreshOptions
  ) => void
  emitClientRowsUpdate: () => void
  emitCurrentRowsUpdate: () => void
  emitBatchEditCommit: (result: GridBatchEditResult) => void
  emitBatchEditRollback: (result: GridBatchEditResult) => void
}

export const useGridEditing = (options: UseGridEditingOptions) => {
  const editingCell = ref<{ rowId: string | number; field: string } | null>(null)
  const batchEditActive = ref(options.getRowModelType() === 'client' && !!options.getBatchEditProp())
  const batchEditChangeMap = ref<Map<string, GridEditChange>>(new Map())
  const undoStack = ref<EditHistoryEntry[]>([])
  const redoStack = ref<EditHistoryEntry[]>([])
  let editOperationSeed = 0

  const nextEditOperationId = () => {
    editOperationSeed += 1
    return editOperationSeed
  }

  const recordEditHistory = (changes: GridEditChange[], operationId = nextEditOperationId()) => {
    const entries = buildEditHistoryEntries(changes, operationId)
    if (entries.length === 0) {
      return
    }

    undoStack.value = pushUndoEntries(undoStack.value, entries)
    redoStack.value = []
  }

  const parseEditorValue = (row: any, column: ColumnDef, rawValue: any) => {
    return parseGridEditorValue(row, column, rawValue)
  }

  const isEditingCell = (rowId: string | number, field: string) => {
    return isGridEditingCellMatch(editingCell.value, rowId, field)
  }

  const isBatchEditedCell = (rowId: string | number, field: string) => {
    return batchEditActive.value && !!getBatchEditStagedChange(batchEditChangeMap.value, rowId, field)
  }

  const getEffectiveCellValue = (row: any, field: string, rowId?: string | number) => {
    if (batchEditActive.value && batchEditChangeMap.value.size > 0 && row && !isGridSyntheticRowData(row) && !isGridLoadingRowData(row)) {
      const resolvedId = rowId !== undefined ? rowId : options.resolveRowId(row, -1)
      const staged = getBatchEditStagedChange(batchEditChangeMap.value, resolvedId, field)
      if (staged) {
        return staged.newValue
      }
    }
    return row?.[field]
  }

  const getEditorInputValue = (row: any, column: ColumnDef, rowId?: string | number) => {
    if (batchEditActive.value && batchEditChangeMap.value.size > 0 && row) {
      const resolvedId = rowId !== undefined ? rowId : options.resolveRowId(row, -1)
      const staged = getBatchEditStagedChange(batchEditChangeMap.value, resolvedId, column.field)
      if (staged) {
        return getGridEditorInputValue({ ...row, [column.field]: staged.newValue }, column)
      }
    }
    return getGridEditorInputValue(row, column)
  }

  const startCellEdit = (rowId: string | number, field: string) => {
    const targetColumn = options.getRenderColumns().find(col => col.field === field)
      || options.localColumns.value.find(col => col.field === field)
    if (targetColumn && (targetColumn.editable === false || options.isStructuralColumn(targetColumn))) {
      return
    }
    const row = options.getProcessedRows().find((item, index) => options.resolveRowId(item, index) === rowId)
    if (!canStartGridCellEdit({
      rowId,
      row,
      syntheticRow: row ? isGridSyntheticRowData(row) : false,
      loadingRow: row ? isGridLoadingRowData(row) : false
    })) {
      return
    }
    editingCell.value = { rowId, field }

    nextTick(() => {
      if (!isGridEditingCellMatch(editingCell.value, rowId, field)) {
        return
      }

      const root = options.getGridRootEl()
      if (!root) {
        return
      }

      const cell = root.querySelector(
        `td[data-row-id="${options.escapeAttrSelector(rowId)}"][data-field="${options.escapeAttrSelector(field)}"]`
      ) as HTMLElement | null
      if (!cell) {
        return
      }

      const input = cell.querySelector('.zan-grid-cell-editor') as HTMLInputElement | null
      if (!input) {
        return
      }

      input.focus({ preventScroll: true })
      input.select()
    })
  }

  const cancelCellEdit = (revert = false) => {
    const prev = editingCell.value ? { ...editingCell.value } : null
    if (revert && prev) {
      options.setActiveCell(prev)
    }
    editingCell.value = null
    if (revert && prev) {
      options.onRestoreCellFocus?.(prev.rowId, prev.field)
    }
  }

  const commitCellEdit = (rowId: string | number, field: string, value: any, column?: ColumnDef) => {
    const targetColumn = column || options.localColumns.value.find(col => col.field === field)
    if (options.getRowModelType() === 'server') {
      const located = options.findServerCachedRowById(rowId)
      if (!located) {
        editingCell.value = null
        return
      }

      const oldValue = located.row?.[field]
      const parsedValue = targetColumn
        ? parseEditorValue(located.row, targetColumn, value)
        : value

      if (oldValue === parsedValue) {
        editingCell.value = null
        return
      }

      const serverDatasource = options.getServerDatasource()
      options.patchServerCachedRow(rowId, {
        [field]: parsedValue
      }, {
        persistEditedValues: !serverDatasource?.updateRow
      })

      if (serverDatasource?.updateRow) {
        options.queueServerRefreshAfterMutation(serverDatasource.updateRow({
          rowId,
          data: {
            [field]: parsedValue
          },
          row: located.row
        }))
      }

      editingCell.value = null
      options.emitCurrentRowsUpdate()
      return
    }

    const result = applyCellEditToRows(
      options.localRows.value,
      rowId,
      field,
      value,
      options.resolveRowId,
      row => targetColumn ? parseEditorValue(row, targetColumn, value) : value,
      clearFormulaField
    )
    if (result.status === 'missing') {
      editingCell.value = null
      return
    }

    if (!result.change) {
      if (batchEditActive.value) {
        batchEditChangeMap.value = deleteBatchEditChange(batchEditChangeMap.value, rowId, field)
      }
      editingCell.value = null
      return
    }

    if (batchEditActive.value) {
      batchEditChangeMap.value = upsertBatchEditChange(batchEditChangeMap.value, result.change)
      editingCell.value = null
      return
    }

    options.localRows.value = options.evaluateDiffRows(options.localRows.value, result.rows)
    editingCell.value = null
    recordEditHistory([result.change])
    options.emitClientRowsUpdate()
  }

  const handleCellEditorBlur = (rowId: string | number, field: string, value: any, column?: ColumnDef) => {
    if (!isGridEditingCellMatch(editingCell.value, rowId, field)) {
      return
    }
    commitCellEdit(rowId, field, value, column)
  }

  const stageBatchEditRowPatches = (
    groupedPatches: Array<{ rowId: string | number; data: Record<string, any> }>
  ): boolean => {
    if (groupedPatches.length === 0) {
      return false
    }
    const rows = options.localRows.value
    const indexByRowId = new Map<string | number, number>()
    for (let i = 0; i < rows.length; i += 1) {
      const id = options.resolveRowId(rows[i], i)
      if (!indexByRowId.has(id)) {
        indexByRowId.set(id, i)
      }
    }

    let nextMap = batchEditChangeMap.value
    let applied = false
    for (let i = 0; i < groupedPatches.length; i += 1) {
      const { rowId, data } = groupedPatches[i]
      const rowIndex = indexByRowId.get(rowId)
      if (rowIndex === undefined) {
        continue
      }
      const baseRow = rows[rowIndex]
      const fields = Object.keys(data)
      for (let f = 0; f < fields.length; f += 1) {
        const field = fields[f]
        const originalValue = (baseRow as any)?.[field]
        const nextValue = data[field]
        applied = true
        if (originalValue === nextValue) {
          nextMap = deleteBatchEditChange(nextMap, rowId, field)
        } else {
          nextMap = upsertBatchEditChange(nextMap, {
            rowId,
            field,
            oldValue: originalValue,
            newValue: nextValue
          })
        }
      }
    }
    if (nextMap !== batchEditChangeMap.value) {
      batchEditChangeMap.value = nextMap
    }
    return applied
  }

  const applyClientFieldChanges = (changes: GridEditChange[], valueKey: 'oldValue' | 'newValue') => {
    if (options.getRowModelType() !== 'client' || changes.length === 0) {
      return false
    }

    const result = applyFieldChangesToRows(
      options.localRows.value,
      changes,
      valueKey,
      options.resolveRowId,
      clearFormulaField
    )
    if (!result.applied) {
      return false
    }

    options.localRows.value = options.evaluateDiffRows(options.localRows.value, result.rows)
    options.clearSortedRowsState()
    options.emitClientRowsUpdate()
    return true
  }

  const applyRowPatch = (rowId: string | number, data: any) => {
    if (!data || typeof data !== 'object') {
      return false
    }

    if (options.getRowModelType() === 'server') {
      const serverDatasource = options.getServerDatasource()
      const located = options.findServerCachedRowById(rowId)
      if (!located && !serverDatasource?.updateRow) {
        return false
      }

      const patchResult = located
        ? options.patchServerCachedRow(rowId, data, {
          persistEditedValues: !serverDatasource?.updateRow
        })
        : null
      const previousRow = patchResult?.previousRow || located?.row

      if (serverDatasource?.updateRow) {
        options.queueServerRefreshAfterMutation(serverDatasource.updateRow({
          rowId,
          data: { ...data },
          row: previousRow
        }))
      }

      if (patchResult) {
        options.emitCurrentRowsUpdate()
      }
      return true
    }

    if (batchEditActive.value) {
      return stageBatchEditRowPatches([{ rowId, data }])
    }

    const result = applyRowPatchToRows(
      options.localRows.value,
      rowId,
      data,
      options.resolveRowId,
      clearFormulaField
    )
    if (!result.applied) {
      return false
    }

    options.localRows.value = options.evaluateDiffRows(options.localRows.value, result.rows)
    options.clearSortedRowsState()
    recordEditHistory(result.changes)
    options.emitClientRowsUpdate()
    return true
  }

  const updateRow = (rowId: string | number, data: any) => {
    void applyRowPatch(rowId, data)
  }

  const applyCellPatches = (patches: Array<{ rowId: string | number; column: ColumnDef; value: any }>) => {
    const grouped = groupCellPatchesByRow(patches, options.isStructuralColumn)
    if (grouped.length === 0) {
      return
    }

    if (options.getRowModelType() === 'server') {
      grouped.forEach(({ rowId, data }) => {
        void applyRowPatch(rowId, data)
      })
      return
    }

    if (batchEditActive.value) {
      stageBatchEditRowPatches(grouped)
      return
    }

    const result = applyRowPatchesBatchToRows(
      options.localRows.value,
      grouped,
      options.resolveRowId,
      clearFormulaField
    )
    if (!result.applied) {
      return
    }

    options.localRows.value = options.evaluateDiffRows(options.localRows.value, result.rows)
    options.clearSortedRowsState()
    recordEditHistory(result.changes)
    options.emitClientRowsUpdate()
  }

  const startBatchEdit = () => {
    if (options.getRowModelType() !== 'client') {
      batchEditActive.value = false
      batchEditChangeMap.value = new Map()
      return
    }
    batchEditActive.value = true
  }

  const commitBatchEdit = (): GridBatchEditResult => {
    const changes = listBatchEditChanges(batchEditChangeMap.value)
    if (options.getRowModelType() !== 'client') {
      batchEditActive.value = false
      batchEditChangeMap.value = new Map()
      const result = createBatchEditResult(false, [])
      options.emitBatchEditCommit(result)
      return result
    }

    batchEditActive.value = false
    batchEditChangeMap.value = new Map()
    if (changes.length === 0) {
      const result = createBatchEditResult(true, [])
      options.emitBatchEditCommit(result)
      return result
    }

    const applied = applyClientFieldChanges(changes, 'newValue')
    if (applied) {
      recordEditHistory(changes)
    }
    const result = createBatchEditResult(applied, applied ? changes : [])
    options.emitBatchEditCommit(result)
    return result
  }

  const rollbackBatchEdit = (): GridBatchEditResult => {
    const changes = listBatchEditChanges(batchEditChangeMap.value)
    batchEditActive.value = false
    batchEditChangeMap.value = new Map()
    const result = createBatchEditResult(false, changes)
    options.emitBatchEditRollback(result)
    return result
  }

  const undoLastEdit = () => {
    if (options.getRowModelType() !== 'client') {
      return false
    }

    const shifted = shiftUndoToRedo(undoStack.value, redoStack.value)
    if (!shifted) {
      return false
    }

    const applied = applyClientFieldChanges(shifted.entries, 'oldValue')
    if (!applied) {
      return false
    }
    undoStack.value = shifted.undoStack
    redoStack.value = shifted.redoStack
    return true
  }

  const redoLastEdit = () => {
    if (options.getRowModelType() !== 'client') {
      return false
    }

    const shifted = shiftRedoToUndo(undoStack.value, redoStack.value)
    if (!shifted) {
      return false
    }

    const applied = applyClientFieldChanges(shifted.entries, 'newValue')
    if (!applied) {
      return false
    }
    undoStack.value = shifted.undoStack
    redoStack.value = shifted.redoStack
    return true
  }

  return {
    editingCell,
    batchEditActive,
    batchEditChangeMap,
    undoStack,
    redoStack,
    nextEditOperationId,
    recordEditHistory,
    parseEditorValue,
    isEditingCell,
    isBatchEditedCell,
    getEffectiveCellValue,
    getEditorInputValue,
    startCellEdit,
    cancelCellEdit,
    commitCellEdit,
    handleCellEditorBlur,
    stageBatchEditRowPatches,
    applyClientFieldChanges,
    applyRowPatch,
    updateRow,
    applyCellPatches,
    startBatchEdit,
    commitBatchEdit,
    rollbackBatchEdit,
    undoLastEdit,
    redoLastEdit
  }
}
