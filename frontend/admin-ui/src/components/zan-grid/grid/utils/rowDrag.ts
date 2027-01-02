import type { GridRowDragOptions } from '../types'

export interface ResolvedGridRowDragOptions {
  enabled: boolean
  managed: boolean
  showHandle: boolean
}

export interface GridRowDragEnableInput {
  enabled: boolean
  managed: boolean
  rowModelType: 'client' | 'server'
  treeData: boolean
  masterDetail: boolean
  grouped: boolean
  sorted: boolean
  filtered: boolean
  paginated: boolean
}

export type GridRowDragDropPosition = 'before' | 'after'

export interface GridRowDragState {
  sourceRowId: string | number
  targetRowId: string | number | null
  dropPosition: GridRowDragDropPosition
}

export interface GridPointerRowDragState {
  sourceRowId: string | number
}

export interface MoveRowByIdOptions<T> {
  rows: T[]
  sourceRowId: string | number
  targetRowId: string | number
  dropPosition: GridRowDragDropPosition
  getRowId: (row: T, index: number) => string | number
}

export interface MoveRowByIdResult<T> {
  moved: boolean
  rows: T[]
  sourceIndex: number
  targetIndex: number
  insertionIndex: number
}

export const canBeginGridPointerRowDrag = (input: {
  handleVisible: boolean
  mouseButton: number
}): boolean => {
  return input.handleVisible && input.mouseButton === 0
}

export const buildInitialGridRowDragState = (
  rowId: string | number
): GridRowDragState => {
  return {
    sourceRowId: rowId,
    targetRowId: null,
    dropPosition: 'after'
  }
}

export const buildTargetGridRowDragState = (
  sourceRowId: string | number,
  targetRowId: string | number,
  dropPosition: GridRowDragDropPosition
): GridRowDragState => {
  return {
    sourceRowId,
    targetRowId,
    dropPosition
  }
}

export const buildInitialGridPointerRowDragState = (
  rowId: string | number
): {
  pointerRowDragState: GridPointerRowDragState
  rowDragState: GridRowDragState
} => {
  return {
    pointerRowDragState: {
      sourceRowId: rowId
    },
    rowDragState: buildInitialGridRowDragState(rowId)
  }
}

export const resolveGridRowDragOptions = (
  options: boolean | GridRowDragOptions | undefined
): ResolvedGridRowDragOptions => {
  if (options === false) {
    return {
      enabled: false,
      managed: true,
      showHandle: false
    }
  }
  if (options === true || options === undefined) {
    return {
      enabled: true,
      managed: true,
      showHandle: false
    }
  }
  return {
    enabled: options.enabled !== false,
    managed: options.managed !== false,
    showHandle: options.showHandle === true
  }
}

export const canUseManagedClientRowDrag = (input: GridRowDragEnableInput): boolean => {
  return input.enabled
    && input.managed
    && input.rowModelType === 'client'
    && !input.treeData
    && !input.masterDetail
    && !input.grouped
    && !input.sorted
    && !input.filtered
    && !input.paginated
}

export const isSameGridRowId = (left: string | number, right: string | number) => {
  return left === right || String(left) === String(right)
}

export const getGridRowDragDropPosition = (
  pointerY: number,
  bounds: Pick<DOMRect, 'top' | 'height'>
): GridRowDragDropPosition => {
  return pointerY <= bounds.top + bounds.height / 2 ? 'before' : 'after'
}

export const resolveRowDragSourceId = (
  state: GridRowDragState | null | undefined,
  transferRowId: string | null | undefined
): string | number | null => {
  if (state?.sourceRowId !== null && state?.sourceRowId !== undefined) {
    return state.sourceRowId
  }

  return transferRowId ? transferRowId : null
}

export const canTargetGridRowDrag = (input: {
  sourceRowId: string | number | null | undefined
  targetRowId: string | number
  targetHandleVisible: boolean
}): input is {
  sourceRowId: string | number
  targetRowId: string | number
  targetHandleVisible: true
} => {
  return input.sourceRowId !== null
    && input.sourceRowId !== undefined
    && input.targetHandleVisible
    && !isSameGridRowId(input.sourceRowId, input.targetRowId)
}

export const resolveGridRowDropPosition = (
  state: GridRowDragState | null | undefined,
  targetRowId: string | number,
  fallbackDropPosition: GridRowDragDropPosition
): GridRowDragDropPosition => {
  if (
    state?.targetRowId !== null
    && state?.targetRowId !== undefined
    && isSameGridRowId(state.targetRowId, targetRowId)
  ) {
    return state.dropPosition
  }

  return fallbackDropPosition
}

export const moveRowById = <T>(options: MoveRowByIdOptions<T>): MoveRowByIdResult<T> => {
  const sourceIndex = options.rows.findIndex((row, rowIndex) => {
    return isSameGridRowId(options.getRowId(row, rowIndex), options.sourceRowId)
  })
  const targetIndex = options.rows.findIndex((row, rowIndex) => {
    return isSameGridRowId(options.getRowId(row, rowIndex), options.targetRowId)
  })

  if (sourceIndex < 0 || targetIndex < 0 || sourceIndex === targetIndex) {
    return {
      moved: false,
      rows: options.rows,
      sourceIndex,
      targetIndex,
      insertionIndex: targetIndex
    }
  }

  const nextRows = [...options.rows]
  const [movedRow] = nextRows.splice(sourceIndex, 1)
  if (movedRow === undefined) {
    return {
      moved: false,
      rows: options.rows,
      sourceIndex,
      targetIndex,
      insertionIndex: targetIndex
    }
  }

  const adjustedTargetIndex = targetIndex > sourceIndex ? targetIndex - 1 : targetIndex
  const insertionIndex = options.dropPosition === 'before' ? adjustedTargetIndex : adjustedTargetIndex + 1
  if (insertionIndex === sourceIndex) {
    return {
      moved: false,
      rows: options.rows,
      sourceIndex,
      targetIndex,
      insertionIndex
    }
  }

  nextRows.splice(insertionIndex, 0, movedRow)
  return {
    moved: true,
    rows: nextRows,
    sourceIndex,
    targetIndex,
    insertionIndex
  }
}
