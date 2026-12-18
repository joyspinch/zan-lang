/** One active read per page. Completed reads are never cached. */
export function createPageQuery<T>() {
  let active: { key: string; input: T; controller: AbortController } | undefined;

  function cancel() {
    const previous = active;
    active = undefined;
    previous?.controller.abort();
    return previous?.input;
  }

  function start(input: T, force = false) {
    const key = JSON.stringify(input);
    if (!force && active?.key === key) return;
    cancel();
    const controller = new AbortController();
    active = { key, input, controller };
    return {
      key,
      signal: controller.signal,
      finish() {
        if (active?.controller !== controller) return false;
        active = undefined;
        return true;
      }
    };
  }

  return { start, cancel };
}

/** ZanGrid emits a fresh snapshot. Only build an index when an edit actually occurs. */
export function changedFields<T extends Record<string, any>>(rows: T[], next: T[], rowId: (row: T) => string) {
  const previous = new Map<string, T>();
  for (const row of rows) previous.set(rowId(row), row);
  const changes: Array<{ row: T; field: string; value: any }> = [];
  for (const row of next) {
    const before = previous.get(rowId(row));
    if (!before) continue;
    for (const field of Object.keys(row)) {
      if (row[field] !== before[field]) changes.push({ row, field, value: row[field] });
    }
  }
  return changes;
}
