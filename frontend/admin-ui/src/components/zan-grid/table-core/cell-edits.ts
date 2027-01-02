type RowId = string | number;

/** Grid emits shallow copies. Index by primary key only if the order changed. */
export function changedFields<T extends Record<string, unknown>>(rows: T[], next: T[], rowId: (row: T) => RowId) {
  let previous: Map<RowId, T> | undefined;
  const changes: Array<{ row: T; field: string; value: unknown; previous: unknown }> = [];
  for (let i = 0; i < next.length; i++) {
    const row = next[i];
    let before = rows[i];
    if (row === before) continue;
    const id = rowId(row);
    if (!before || rowId(before) !== id) {
      previous ??= new Map(rows.map(item => [rowId(item), item]));
      const match = previous.get(id);
      if (!match) continue;
      before = match;
    }
    for (const field of Object.keys(row)) {
      if (!Object.is(row[field], before[field])) changes.push({ row, field, value: row[field], previous: before[field] });
    }
  }
  return changes;
}

/** Serialize writes, including pasted ranges. Only the last edit of a cell can restore its confirmed value. */
export function createCellSaves(restore: (id: RowId, field: string, value: unknown) => void) {
  const pending = new Map<string, { confirmed: unknown; count: number }>();
  let tail = Promise.resolve();

  function save(id: RowId, field: string, previous: unknown, value: unknown, write: () => Promise<boolean>) {
    const key = JSON.stringify([id, field]);
    const cell = pending.get(key) ?? { confirmed: previous, count: 0 };
    pending.set(key, cell);
    cell.count++;
    tail = tail.then(async () => {
      let saved = false;
      try {
        saved = await write();
      } catch {
        // A failed request must not break subsequent writes.
      }
      if (pending.get(key) !== cell) return;
      if (saved) cell.confirmed = value;
      if (--cell.count > 0) return;
      pending.delete(key);
      if (!saved) restore(id, field, cell.confirmed);
    });
    return tail;
  }

  // Already submitted writes retain their endpoint, but cannot patch a new result with the same IDs.
  return { save, detach: () => pending.clear() };
}
