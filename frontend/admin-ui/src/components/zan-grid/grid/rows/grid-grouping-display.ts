import type { ColumnDef, MasterDetailColumnDef } from '../types'
import { normalizeDetailRowHeight } from './master-detail'

export const GROUP_TREE_FIELD_PREFIX = '__group_tree__:'

export const isGroupTreeField = (field: string | null | undefined): boolean => {
  return String(field || '').startsWith(GROUP_TREE_FIELD_PREFIX)
}

export const resolveGroupTreeSourceField = (field: string | null | undefined): string => {
  const text = String(field || '')
  if (!isGroupTreeField(text)) {
    return text
  }
  return text.slice(GROUP_TREE_FIELD_PREFIX.length)
}

export const resolveMenuSourceField = (field: string | null | undefined): string => {
  const normalizedField = String(field || '')
  return isGroupTreeField(normalizedField)
    ? resolveGroupTreeSourceField(normalizedField)
    : normalizedField
}

export const getColumnDisplayLabel = (column: ColumnDef): string => {
  if (column.field === 'createdAt' && column.header === 'Created At') {
    return '创建日期'
  }
  return column.header || column.field
}

export const getColumnLabel = (columns: ColumnDef[], field: string): string => {
  const column = columns.find(item => item.field === field)
  return column ? getColumnDisplayLabel(column) : field
}

export const getGroupingMenuFieldLabel = (
  columns: ColumnDef[],
  field: string | null | undefined
): string => {
  const sourceField = resolveMenuSourceField(field)
  return sourceField ? getColumnLabel(columns, sourceField) : '当前列'
}

export const resolveContextMenuGroupField = (input: {
  column?: ColumnDef | null
  field?: string | null
  rowGroupFields: string[]
  activeGroupTreeField?: string
}): string => {
  const field = input.field || ''
  const column = input.column || null
  if (column?.kind !== 'groupTree' && !isGroupTreeField(field)) {
    return ''
  }

  const sourceField = resolveGroupTreeSourceField(field || column?.field || input.activeGroupTreeField || '')
  return input.rowGroupFields.includes(sourceField)
    ? sourceField
    : String(input.activeGroupTreeField || '')
}

export const getGroupRowValueForField = (row: any, field: string): any => {
  if (!row || row.__kind !== 'group' || !field) {
    return undefined
  }

  const pathFields = Array.isArray(row.__groupPathFields) ? row.__groupPathFields : []
  const pathValues = Array.isArray(row.__groupPathValues) ? row.__groupPathValues : []
  const pathIndex = pathFields.lastIndexOf(field)
  if (pathIndex >= 0) {
    return pathValues[pathIndex]
  }

  if (row.__groupField === field) {
    return row.__groupValue
  }

  return undefined
}

export const getGroupTreeLabel = (
  row: any,
  column: ColumnDef,
  columns: ColumnDef[],
  activeGroupTreeField: string
): string => {
  const sourceField = row?.__kind === 'group'
    ? String(row.__groupField || '') || resolveGroupTreeSourceField(column.field || activeGroupTreeField)
    : resolveGroupTreeSourceField(column.field || activeGroupTreeField)
  const value = getGroupRowValueForField(row, sourceField)
  const count = row?.__groupCount
  if (value === null || value === undefined || value === '') {
    return `${getGroupingMenuFieldLabel(columns, sourceField || column.field) || column.header || column.field} (${count ?? 0})`
  }
  return `${String(value)} (${count ?? 0})`
}

export const getGroupTreeButtonStyle = (row: any): Record<string, string> => {
  const depth = Math.max(0, Number(row?.__groupDepth || 0))
  return {
    '--zan-grid-tree-indent': `${depth * 18}px`
  }
}

export const getTreeToggleButtonStyle = (row: any): Record<string, string> => {
  const depth = Math.max(0, Number(row?.__treeDepth || 0))
  return {
    '--zan-grid-tree-indent': `${depth * 18}px`
  }
}

export const getDetailTableStyle = (
  columns: MasterDetailColumnDef[]
): Record<string, string> => {
  return {
    gridTemplateColumns: columns.map(column => `${Math.max(64, Number(column.width || 120))}px`).join(' ')
  }
}

export const getDetailCellStyle = (
  row: any,
  fallbackHeight: number | undefined
): Record<string, string> => {
  const height = normalizeDetailRowHeight(row?.__detailHeight || fallbackHeight)
  return {
    height: `${height}px`,
    minHeight: `${height}px`
  }
}
