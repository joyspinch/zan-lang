import type {
  GridBatchEditResult,
  GridEditChange,
  GridRowDataTransaction,
  GridRowTransactionResult
} from '../types'

export interface RowFieldChangeLike {
  rowId: string | number
  field: string
}

export interface GroupedRowFieldChange {
  rowId: string | number
  data: Record<string, any>
}

export interface CellPatchColumnLike {
  field: string
  kind?: string
  editable?: boolean
}

export interface CellPatchLike<TColumn extends CellPatchColumnLike = CellPatchColumnLike> {
  rowId: string | number
  column: TColumn
  value: any
}

export type GridEditChangeValueKey = 'oldValue' | 'newValue'

export interface ApplyFieldChangesPlan<T> {
  applied: boolean
  rows: T[]
  changedFields: string[]
}

export interface ApplyRowPatchPlan<T> {
  applied: boolean
  rows: T[]
  changes: GridEditChange[]
}

export type ApplyCellEditStatus = 'missing' | 'unchanged' | 'changed'

export interface ApplyCellEditPlan<T> {
  status: ApplyCellEditStatus
  rows: T[]
  change: GridEditChange | null
}

export const buildBatchEditChangeKey = (rowId: string | number, field: string) => {
  // Preserve ID type and delimit the row by length, even for fields containing "::".
  return typeof rowId === 'number' ? `n${rowId}:${field}` : `s${rowId.length}:${rowId}${field}`
}

export const upsertBatchEditChange = (
  source: Map<string, GridEditChange>,
  change: GridEditChange
): Map<string, GridEditChange> => {
  const next = new Map(source)
  stageCellChange(next, change)
  return next
}

// Mutate only a private draft. Publish it once after processing the complete range.
export const stageCellChange = (draft: Map<string, GridEditChange>, change: GridEditChange) => {
  const key = buildBatchEditChangeKey(change.rowId, change.field)
  const previous = draft.get(key)
  const oldValue = previous ? previous.oldValue : change.oldValue
  if (oldValue === change.newValue) {
    draft.delete(key)
  } else {
    draft.set(key, { ...change, oldValue })
  }
}

export const indexRowsById = <T>(rows: T[], getRowId: (row: T, index: number) => string | number) => {
  const indices = new Map<string | number, number>()
  for (let index = 0; index < rows.length; index++) {
    const id = getRowId(rows[index], index)
    if (!indices.has(id)) indices.set(id, index)
  }
  return indices
}

export const listBatchEditChanges = (source: Map<string, GridEditChange>): GridEditChange[] => {
  return [...source.values()]
}

export const getBatchEditStagedChange = (
  source: Map<string, GridEditChange>,
  rowId: string | number,
  field: string
): GridEditChange | undefined => {
  if (source.size === 0) {
    return undefined
  }
  return source.get(buildBatchEditChangeKey(rowId, field))
}

export const deleteBatchEditChange = (
  source: Map<string, GridEditChange>,
  rowId: string | number,
  field: string
): Map<string, GridEditChange> => {
  const key = buildBatchEditChangeKey(rowId, field)
  if (!source.has(key)) {
    return source
  }
  const next = new Map(source)
  next.delete(key)
  return next
}

export const groupFieldChangesByRow = <T extends RowFieldChangeLike>(
  source: T[],
  resolveValue: (change: T) => any
): GroupedRowFieldChange[] => {
  const order: Array<string | number> = []
  const grouped = new Map<string | number, Record<string, any>>()

  source.forEach((change) => {
    if (!grouped.has(change.rowId)) {
      order.push(change.rowId)
      grouped.set(change.rowId, {})
    }

    const patch = grouped.get(change.rowId)
    if (!patch) {
      return
    }

    patch[change.field] = resolveValue(change)
  })

  return order.map((rowId) => ({
    rowId,
    data: { ...(grouped.get(rowId) || {}) }
  }))
}

export const groupCellPatchesByRow = <TColumn extends CellPatchColumnLike>(
  source: Array<CellPatchLike<TColumn>>,
  isExcludedColumn: (column: TColumn) => boolean = () => false
): GroupedRowFieldChange[] => {
  return groupFieldChangesByRow(
    source
      .filter((patch) => {
        return patch.column.editable !== false && !isExcludedColumn(patch.column)
      })
      .map(patch => ({
        rowId: patch.rowId,
        field: patch.column.field,
        value: patch.value
      })),
    patch => patch.value
  )
}

export const createBatchEditResult = (
  committed: boolean,
  changes: GridEditChange[]
): GridBatchEditResult => {
  return {
    committed,
    changeCount: changes.length,
    changes: changes.map(change => ({ ...change }))
  }
}

export const applyFieldChangesToRows = <T>(
  rows: T[],
  changes: GridEditChange[],
  valueKey: GridEditChangeValueKey,
  getRowId: (row: T, index: number) => string | number,
  clearField: (row: T, field: string) => T = row => row
): ApplyFieldChangesPlan<T> => {
  if (changes.length === 0) {
    return {
      applied: false,
      rows,
      changedFields: []
    }
  }

  const grouped = groupFieldChangesByRow(changes, change => change[valueKey])
  const rowIndexById = indexRowsById(rows, getRowId)
  const nextRows = [...rows]
  const changedFields: string[] = []
  let applied = false

  grouped.forEach((item) => {
    const index = rowIndexById.get(item.rowId)
    if (index === undefined) {
      return
    }

    const previousRow = nextRows[index]
    let nextRow = {
      ...(previousRow && typeof previousRow === 'object' ? previousRow : {}),
      ...item.data
    } as T
    Object.keys(item.data).forEach((field) => {
      nextRow = clearField(nextRow, field)
      changedFields.push(field)
    })
    nextRows[index] = nextRow
    applied = true
  })

  if (!applied) {
    return {
      applied: false,
      rows,
      changedFields: []
    }
  }

  return {
    applied: true,
    rows: nextRows,
    changedFields
  }
}

export const applyRowPatchToRows = <T>(
  rows: T[],
  rowId: string | number,
  data: Record<string, any>,
  getRowId: (row: T, index: number) => string | number,
  clearField: (row: T, field: string) => T = row => row
): ApplyRowPatchPlan<T> => {
  if (!data || typeof data !== 'object') {
    return {
      applied: false,
      rows,
      changes: []
    }
  }

  const index = rows.findIndex((row, rowIndex) => {
    return getRowId(row, rowIndex) === rowId
  })
  if (index < 0) {
    return {
      applied: false,
      rows,
      changes: []
    }
  }

  const nextRows = [...rows]
  const previousRow = nextRows[index]
  let mergedRow = {
    ...(previousRow && typeof previousRow === 'object' ? previousRow : {}),
    ...data
  } as T

  Object.keys(data).forEach((field) => {
    mergedRow = clearField(mergedRow, field)
  })
  nextRows[index] = mergedRow

  const changes = Object.keys(data).map((field) => ({
    rowId,
    field,
    oldValue: (previousRow as any)?.[field],
    newValue: (mergedRow as any)?.[field]
  })).filter(change => change.oldValue !== change.newValue)

  return {
    applied: true,
    rows: nextRows,
    changes
  }
}

export const applyRowPatchesBatchToRows = <T>(
  rows: T[],
  patches: GroupedRowFieldChange[],
  getRowId: (row: T, index: number) => string | number,
  clearField: (row: T, field: string) => T = row => row
): ApplyRowPatchPlan<T> => {
  if (patches.length === 0) {
    return {
      applied: false,
      rows,
      changes: []
    }
  }

  const indexByRowId = indexRowsById(rows, getRowId)
  let nextRows: T[] | null = null
  const changes: GridEditChange[] = []

  for (let p = 0; p < patches.length; p += 1) {
    const { rowId, data } = patches[p]
    if (!data || typeof data !== 'object') {
      continue
    }
    const index = indexByRowId.get(rowId)
    if (index === undefined) {
      continue
    }
    if (!nextRows) {
      nextRows = [...rows]
    }
    const previousRow = nextRows[index]
    let mergedRow = {
      ...(previousRow && typeof previousRow === 'object' ? previousRow : {}),
      ...data
    } as T
    const fields = Object.keys(data)
    for (let f = 0; f < fields.length; f += 1) {
      const field = fields[f]
      mergedRow = clearField(mergedRow, field)
      const oldValue = (previousRow as any)?.[field]
      const newValue = (mergedRow as any)?.[field]
      if (oldValue !== newValue) {
        changes.push({
          rowId,
          field,
          oldValue,
          newValue
        })
      }
    }
    nextRows[index] = mergedRow
  }

  if (!nextRows) {
    return {
      applied: false,
      rows,
      changes: []
    }
  }

  return {
    applied: true,
    rows: nextRows,
    changes
  }
}

export interface ApplyRowTransactionPlan<T> extends GridRowTransactionResult {
  applied: boolean
  rows: T[]
}

export const applyRowTransactionToRows = <T>(
  rows: T[],
  transaction: GridRowDataTransaction | null | undefined,
  getRowId: (row: T, index: number) => string | number
): ApplyRowTransactionPlan<T> => {
  if (!transaction || typeof transaction !== 'object') {
    return {
      applied: false,
      rows,
      add: [],
      update: [],
      remove: []
    }
  }

  const removeItems = Array.isArray(transaction.remove) ? transaction.remove : []
  const updateItems = Array.isArray(transaction.update) ? transaction.update : []
  const addItems = Array.isArray(transaction.add) ? transaction.add : []

  if (removeItems.length === 0 && updateItems.length === 0 && addItems.length === 0) {
    return {
      applied: false,
      rows,
      add: [],
      update: [],
      remove: []
    }
  }

  const removeIdSet = new Set<string | number>()
  for (let i = 0; i < removeItems.length; i += 1) {
    const item = removeItems[i]
    if (item && typeof item === 'object') {
      removeIdSet.add(getRowId(item as T, i))
    } else if (typeof item === 'string' || typeof item === 'number') {
      removeIdSet.add(item)
    }
  }

  const updateMap = new Map<string | number, any>()
  for (let i = 0; i < updateItems.length; i += 1) {
    const item = updateItems[i]
    if (item && typeof item === 'object') {
      updateMap.set(getRowId(item as T, i), item)
    }
  }

  const nextRows: T[] = []
  const removed: T[] = []
  const updated: T[] = []

  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i]
    const rowId = getRowId(row, i)
    if (removeIdSet.has(rowId)) {
      removed.push(row)
      continue
    }
    const patch = updateMap.get(rowId)
    if (patch !== undefined) {
      const merged = {
        ...(row && typeof row === 'object' ? row : {}),
        ...patch
      } as T
      nextRows.push(merged)
      updated.push(merged)
      continue
    }
    nextRows.push(row)
  }

  const added: T[] = []
  if (addItems.length > 0) {
    const clones = addItems.map(item => (item && typeof item === 'object' ? { ...item } : item) as T)
    const rawIndex = transaction.addIndex
    if (typeof rawIndex === 'number' && Number.isFinite(rawIndex)) {
      const clampedIndex = Math.max(0, Math.min(nextRows.length, Math.trunc(rawIndex)))
      nextRows.splice(clampedIndex, 0, ...clones)
    } else {
      nextRows.push(...clones)
    }
    added.push(...clones)
  }

  const applied = removed.length > 0 || updated.length > 0 || added.length > 0
  return {
    applied,
    rows: applied ? nextRows : rows,
    add: added,
    update: updated,
    remove: removed
  }
}

export const applyCellEditToRows = <T>(
  rows: T[],
  rowId: string | number,
  field: string,
  value: any,
  getRowId: (row: T, index: number) => string | number,
  parseValue: (row: T, value: any) => any = (_row, nextValue) => nextValue,
  clearField: (row: T, field: string) => T = row => row
): ApplyCellEditPlan<T> => {
  const index = rows.findIndex((row, rowIndex) => {
    return getRowId(row, rowIndex) === rowId
  })
  if (index < 0) {
    return {
      status: 'missing',
      rows,
      change: null
    }
  }

  const previousRow = rows[index]
  const oldValue = (previousRow as any)?.[field]
  const parsedValue = parseValue(previousRow, value)

  if (oldValue === parsedValue) {
    return {
      status: 'unchanged',
      rows,
      change: null
    }
  }

  const nextRows = [...rows]
  const nextRow = clearField({
    ...(previousRow && typeof previousRow === 'object' ? previousRow : {}),
    [field]: parsedValue
  } as T, field)

  nextRows[index] = nextRow
  return {
    status: 'changed',
    rows: nextRows,
    change: {
      rowId,
      field,
      oldValue,
      newValue: parsedValue
    }
  }
}
