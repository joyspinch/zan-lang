import type { ColumnDef } from '../types'

export const moveColumnByField = (
  columns: ColumnDef[],
  fromField: string,
  toField: string
): ColumnDef[] => {
  if (fromField === toField) {
    return columns
  }

  const fromIndex = columns.findIndex(column => column.field === fromField)
  const toIndex = columns.findIndex(column => column.field === toField)

  if (fromIndex < 0 || toIndex < 0) {
    return columns
  }

  const next = [...columns]
  const [moved] = next.splice(fromIndex, 1)
  next.splice(toIndex, 0, moved)
  return next
}

export const reorderColumnsByFields = (
  columns: ColumnDef[],
  orderedFields: string[]
): ColumnDef[] => {
  if (!orderedFields.length) {
    return columns
  }

  const byField = new Map(columns.map(column => [column.field, column]))
  const used = new Set<string>()

  const ordered = orderedFields
    .map((field) => {
      const column = byField.get(field)
      if (!column) {
        return null
      }
      used.add(field)
      return column
    })
    .filter((column): column is ColumnDef => !!column)

  const rest = columns.filter(column => !used.has(column.field))
  return [...ordered, ...rest]
}

