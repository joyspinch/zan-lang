import type { GridRowDataTransaction } from '../types'

export const createCellFlashKey = (rowId: string | number, field: string): string => {
  return `${String(rowId)}\u0000${field}`
}

export interface MergedAsyncTransactionBatch {
  transactions: GridRowDataTransaction[]
  hasWork: boolean
}

/**
 * Merges a sequence of queued async transactions into compact batches.
 * Consecutive transactions that only contain updates/adds (without conflicting addIndex)
 * are coalesced into a single transaction so high-frequency tick streams apply in one pipeline pass.
 */
export const coalesceRowTransactions = (
  queue: GridRowDataTransaction[]
): GridRowDataTransaction[] => {
  if (queue.length <= 1) {
    return queue.slice()
  }

  const merged: GridRowDataTransaction[] = []
  let current: GridRowDataTransaction | null = null

  const flushCurrent = () => {
    if (current) {
      merged.push(current)
      current = null
    }
  }

  for (let i = 0; i < queue.length; i += 1) {
    const tx = queue[i]
    if (!tx) {
      continue
    }
    const hasAdd = Array.isArray(tx.add) && tx.add.length > 0
    const hasUpdate = Array.isArray(tx.update) && tx.update.length > 0
    const hasRemove = Array.isArray(tx.remove) && tx.remove.length > 0
    if (!hasAdd && !hasUpdate && !hasRemove) {
      continue
    }

    // Preserve exact ordering semantics when addIndex conflicts or when remove follows add/update.
    const hasCustomAddIndex = hasAdd && tx.addIndex !== undefined
    const canCoalesceIntoCurrent =
      current !== null &&
      !hasCustomAddIndex &&
      !(hasRemove && ((current.add && current.add.length > 0) || (current.update && current.update.length > 0))) &&
      !(hasAdd && current.addIndex !== undefined)

    if (!canCoalesceIntoCurrent) {
      flushCurrent()
      current = {
        ...(hasAdd ? { add: tx.add!.slice() } : {}),
        ...(hasCustomAddIndex ? { addIndex: tx.addIndex } : {}),
        ...(hasUpdate ? { update: tx.update!.slice() } : {}),
        ...(hasRemove ? { remove: tx.remove!.slice() } : {})
      }
      continue
    }

    if (hasAdd) {
      current!.add = current!.add ? [...current!.add, ...tx.add!] : tx.add!.slice()
    }
    if (hasUpdate) {
      current!.update = current!.update ? [...current!.update, ...tx.update!] : tx.update!.slice()
    }
    if (hasRemove) {
      current!.remove = current!.remove ? [...current!.remove, ...tx.remove!] : tx.remove!.slice()
    }
  }

  flushCurrent()
  return merged
}
