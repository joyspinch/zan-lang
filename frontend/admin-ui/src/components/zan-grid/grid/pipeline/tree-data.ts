import type { FilterModelItem, GridAdvancedFilterModel } from '../types'
import { compileAdvancedFilterModel } from './advanced-filter'
import { compileFilterModel, compileQuickFilter } from './filter'

export interface TreeDataOptions {
  childrenField?: string
  expandedKeys?: Set<string | number>
  getRowId: (row: any, index: number) => string | number
}

export interface TreeFilterOptions extends TreeDataOptions {
  filterModel?: FilterModelItem[]
  advancedFilterModel?: GridAdvancedFilterModel
  quickFilterText?: string
  quickFilterFields?: string[]
}

export interface TreeMetaRow {
  __kind?: 'tree'
  __treeDepth?: number
  __treeExpanded?: boolean
  __treeHasChildren?: boolean
  __treeParentId?: string | number | null
}

export interface TreeSelectionUpdateOptions extends TreeDataOptions {
  rootRows: any[]
  selectedRowIds: Set<string | number>
  row: any
  checked: boolean
}

export interface EffectiveTreeExpandedRowIdsOptions extends TreeDataOptions {
  rows: any[]
  expandedRowIds: Set<string | number>
  activeFilter: boolean
}

export const updateTreeExpandedRowIdSet = (
  expandedRowIds: Set<string | number>,
  rowId: string | number,
  expanded: boolean
): Set<string | number> => {
  const next = new Set(expandedRowIds)
  if (expanded) {
    next.add(rowId)
  } else {
    next.delete(rowId)
  }
  return next
}

export const collectTreeExpandableRowIds = (
  rows: any[],
  options: TreeDataOptions
): Set<string | number> => {
  const expanded = new Set<string | number>()
  const childrenField = options.childrenField || 'children'

  const walk = (nodes: any[]) => {
    if (!Array.isArray(nodes)) {
      return
    }

    nodes.forEach((node, index) => {
      if (!node || typeof node !== 'object') {
        return
      }

      const children = Array.isArray(node[childrenField]) ? node[childrenField] : []
      if (children.length === 0) {
        return
      }

      expanded.add(options.getRowId(node, index))
      walk(children)
    })
  }

  walk(rows)
  return expanded
}

export const resolveEffectiveTreeExpandedRowIds = (
  options: EffectiveTreeExpandedRowIdsOptions
): Set<string | number> => {
  if (!options.activeFilter) {
    return options.expandedRowIds
  }

  return new Set([
    ...options.expandedRowIds,
    ...collectTreeExpandableRowIds(options.rows, options)
  ])
}

const walkTree = (
  sourceRows: any[],
  options: TreeDataOptions,
  depth: number,
  output: any[],
  parentId: string | number | null = null
) => {
  sourceRows.forEach((row, index) => {
    const rowId = options.getRowId(row, index)
    const children = Array.isArray(row?.[options.childrenField || 'children'])
      ? row[options.childrenField || 'children']
      : []

    const expanded = options.expandedKeys?.has(rowId) ?? true
    const nextRow: TreeMetaRow = {
      ...row,
      __kind: 'tree',
      __treeDepth: depth,
      __treeExpanded: expanded,
      __treeHasChildren: children.length > 0,
      __treeParentId: parentId
    }
    output.push(nextRow)

    if (children.length > 0 && expanded) {
      walkTree(children, options, depth + 1, output, rowId)
    }
  })
}

export const buildTreeRows = (rows: any[], options: TreeDataOptions): any[] => {
  const output: any[] = []
  walkTree(rows, options, 0, output)
  return output
}

export const collectTreeDescendantIds = (row: any, options: TreeDataOptions): Array<string | number> => {
  if (!row || typeof row !== 'object') {
    return []
  }

  const childrenField = options.childrenField || 'children'
  const result: Array<string | number> = []
  const walk = (nodes: any[]) => {
    nodes.forEach((node, index) => {
      if (!node || typeof node !== 'object') {
        return
      }

      result.push(options.getRowId(node, index))
      const children = Array.isArray(node[childrenField]) ? node[childrenField] : []
      if (children.length > 0) {
        walk(children)
      }
    })
  }

  const children = Array.isArray(row[childrenField]) ? row[childrenField] : []
  walk(children)
  return result
}

export const collectTreeParentIds = (
  rows: any[],
  targetRowId: string | number,
  options: TreeDataOptions
): Array<string | number> => {
  const childrenField = options.childrenField || 'children'
  const parents: Array<string | number> = []

  const walk = (nodes: any[], path: Array<string | number>): boolean => {
    return nodes.some((node, index) => {
      if (!node || typeof node !== 'object') {
        return false
      }

      const rowId = options.getRowId(node, index)
      if (rowId === targetRowId) {
        parents.push(...path)
        return true
      }

      const children = Array.isArray(node[childrenField]) ? node[childrenField] : []
      if (children.length === 0) {
        return false
      }

      return walk(children, [...path, rowId])
    })
  }

  walk(rows, [])
  return parents
}

const collectTreeAncestorNodes = (
  rows: any[],
  targetRowId: string | number,
  options: TreeDataOptions
): Array<{ id: string | number; row: any }> => {
  const childrenField = options.childrenField || 'children'
  let ancestors: Array<{ id: string | number; row: any }> = []

  const walk = (nodes: any[], path: Array<{ id: string | number; row: any }>): boolean => {
    for (let index = 0; index < nodes.length; index += 1) {
      const row = nodes[index]
      if (!row || typeof row !== 'object') {
        continue
      }
      const rowId = options.getRowId(row, index)
      if (rowId === targetRowId) {
        ancestors = path
        return true
      }
      const children = Array.isArray(row[childrenField]) ? row[childrenField] : []
      if (children.length > 0 && walk(children, [...path, { id: rowId, row }])) {
        return true
      }
    }
    return false
  }

  walk(rows, [])
  return ancestors
}

export const updateTreeSelection = (options: TreeSelectionUpdateOptions): Set<string | number> => {
  const next = new Set(options.selectedRowIds)
  const rowId = options.getRowId(options.row, 0)
  const descendantIds = collectTreeDescendantIds(options.row, options)

  if (options.checked) {
    next.add(rowId)
    descendantIds.forEach(id => next.add(id))
  } else {
    next.delete(rowId)
    descendantIds.forEach(id => next.delete(id))
  }

  const childrenField = options.childrenField || 'children'
  const ancestors = collectTreeAncestorNodes(options.rootRows, rowId, options)
  for (let i = ancestors.length - 1; i >= 0; i -= 1) {
    const { id: parentId, row: parent } = ancestors[i]
    const children = Array.isArray(parent[childrenField]) ? parent[childrenField] : []
    if (children.length > 0 && children.every((child, index) => next.has(options.getRowId(child, index)))) {
      next.add(parentId)
    } else {
      next.delete(parentId)
    }
  }
  return next
}

export const findTreeRowById = (
  rows: any[],
  targetRowId: string | number,
  options: TreeDataOptions
): any | null => {
  const childrenField = options.childrenField || 'children'

  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index]
    if (!row || typeof row !== 'object') {
      continue
    }

    if (options.getRowId(row, index) === targetRowId) {
      return row
    }

    const children = Array.isArray(row[childrenField]) ? row[childrenField] : []
    const found = findTreeRowById(children, targetRowId, options)
    if (found) {
      return found
    }
  }

  return null
}

interface CompiledTreeFilters {
  childrenField: string
  matchesFilter: ((row: any) => boolean) | null
  matchesAdvanced: ((row: any) => boolean) | null
  matchesQuick: ((row: any) => boolean) | null
}

const filterTreeNodes = (rows: any[], compiled: CompiledTreeFilters): any[] => {
  const { childrenField, matchesFilter, matchesAdvanced, matchesQuick } = compiled
  const result: any[] = []

  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i]
    if (!row || typeof row !== 'object') {
      continue
    }

    const children = Array.isArray(row[childrenField]) ? row[childrenField] : []
    const matchedChildren = children.length > 0 ? filterTreeNodes(children, compiled) : []
    const rowMatches = (!matchesFilter || matchesFilter(row))
      && (!matchesAdvanced || matchesAdvanced(row))
      && (!matchesQuick || matchesQuick(row))

    if (rowMatches || matchedChildren.length > 0) {
      result.push({
        ...row,
        [childrenField]: matchedChildren.length > 0 ? matchedChildren : children
      })
    }
  }

  return result
}

export const filterTreeRows = (rows: any[], options: TreeFilterOptions): any[] => {
  if (!Array.isArray(rows) || rows.length === 0) {
    return []
  }
  const matchesFilter = compileFilterModel(options.filterModel)
  const matchesAdvanced = compileAdvancedFilterModel(options.advancedFilterModel || null)
  const matchesQuick = compileQuickFilter(options.quickFilterFields || [], options.quickFilterText || '')
  if (!matchesFilter && !matchesAdvanced && !matchesQuick) {
    return rows
  }
  return filterTreeNodes(rows, {
    childrenField: options.childrenField || 'children',
    matchesFilter,
    matchesAdvanced,
    matchesQuick
  })
}
