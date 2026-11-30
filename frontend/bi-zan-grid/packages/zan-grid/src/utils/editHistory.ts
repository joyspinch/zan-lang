import type { GridEditChange } from '../types'

export interface EditHistoryEntry extends GridEditChange {
  operationId: number
}

export interface EditHistoryShiftResult {
  entries: EditHistoryEntry[]
  undoStack: EditHistoryEntry[]
  redoStack: EditHistoryEntry[]
}

export const buildEditHistoryEntries = (
  changes: GridEditChange[],
  operationId: number
): EditHistoryEntry[] => {
  return changes
    .filter(change => change.oldValue !== change.newValue)
    .map(change => ({
      ...change,
      operationId
    }))
}

export const pushUndoEntries = (
  undoStack: EditHistoryEntry[],
  entries: EditHistoryEntry[],
  maxSize = 300
): EditHistoryEntry[] => {
  const validEntries = entries.filter(entry => entry.oldValue !== entry.newValue)
  if (validEntries.length === 0) {
    return undoStack
  }

  const next = [...undoStack, ...validEntries]
  if (maxSize > 0) {
    let opCount = 0
    let lastOpId: number | null = null
    let cutIndex = 0
    for (let i = next.length - 1; i >= 0; i -= 1) {
      const opId = next[i].operationId
      if (opId !== lastOpId) {
        opCount += 1
        lastOpId = opId
        if (opCount > maxSize) {
          cutIndex = i + 1
          break
        }
      }
    }
    if (cutIndex > 0) {
      return next.slice(cutIndex)
    }
  }

  return next
}

const splitTailGroup = (stack: EditHistoryEntry[]) => {
  if (stack.length === 0) {
    return null
  }

  const operationId = stack[stack.length - 1].operationId
  let start = stack.length - 1
  while (start > 0 && stack[start - 1].operationId === operationId) {
    start -= 1
  }

  return {
    entries: stack.slice(start),
    remainder: stack.slice(0, start)
  }
}

export const shiftUndoToRedo = (
  undoStack: EditHistoryEntry[],
  redoStack: EditHistoryEntry[]
): EditHistoryShiftResult | null => {
  const group = splitTailGroup(undoStack)
  if (!group) {
    return null
  }

  return {
    entries: group.entries,
    undoStack: group.remainder,
    redoStack: [...redoStack, ...group.entries]
  }
}

export const shiftRedoToUndo = (
  undoStack: EditHistoryEntry[],
  redoStack: EditHistoryEntry[]
): EditHistoryShiftResult | null => {
  const group = splitTailGroup(redoStack)
  if (!group) {
    return null
  }

  return {
    entries: group.entries,
    undoStack: [...undoStack, ...group.entries],
    redoStack: group.remainder
  }
}
