import { compileAdvancedFilterModel } from './advanced-filter'
import { compileFilterModel, compileQuickFilter } from './filter'
import { buildGroupedRows } from './grouping'
import { buildMasterDetailRows } from '../rows/master-detail'
import { isGridSyntheticRowData } from '../rows/row-kind'
import { multiSortRows } from './sort'
import { buildTreeRows } from './tree-data'
import type { ColumnDef, FilterModelItem, GridAdvancedFilterModel, SortModelItem } from '../types'

export interface ClientPipelineInput {
  rows: any[]
  columns: ColumnDef[]
  filterModel: FilterModelItem[]
  advancedFilterModel?: GridAdvancedFilterModel
  quickFilterText: string
  sortModel: SortModelItem[]
}

export interface ClientFilterPipelineInput {
  rows: any[]
  columns: ColumnDef[]
  filterModel: FilterModelItem[]
  advancedFilterModel?: GridAdvancedFilterModel
  quickFilterText: string
}

export interface ClientSortedRowsInput {
  rows: any[]
  columns: ColumnDef[]
  sortModel: SortModelItem[]
  useWorkerSort?: boolean
  workerRows?: any[] | null
}

export interface ClientRowStructurePipelineInput {
  rows: any[]
  treeData?: boolean
  treeChildrenField?: string
  treeExpandedRowIds?: Set<string | number>
  masterDetail?: boolean
  expandedDetailRowIds?: Set<string | number>
  detailField?: string
  detailRowHeight?: number
  renderedDetailRowIds?: Set<string | number>
  rowGroupFields?: string[]
  groupIncludeFooter?: boolean
  collapsedGroupKeys?: Set<string>
  columns?: ColumnDef[]
  getRowId: (row: any, index: number) => string | number
  evaluateCustomAggregate?: (formula: string, aggregate: Record<string, any>) => number | null
}

export interface ClientSortWorkerRequestPayload {
  rows: Array<Record<string, string | number | boolean | null>>
  columns: Array<Pick<ColumnDef, 'field' | 'sortable' | 'type'>>
  sortModel: SortModelItem[]
}

export type GridClientPipelineRowModelType = 'client' | 'server'

export const getClientPipelineQuickFilterFields = (columns: ColumnDef[]): string[] => {
  return columns.map(col => col.field)
}

export const hasActiveClientPipelineFilter = (
  filterModel: FilterModelItem[] | null | undefined,
  advancedFilterModel: GridAdvancedFilterModel | null | undefined,
  quickFilterText: string | null | undefined
): boolean => {
  return (Array.isArray(filterModel) && filterModel.length > 0)
    || !!advancedFilterModel
    || String(quickFilterText || '').trim().length > 0
}

export const runClientFilterPipeline = (input: ClientFilterPipelineInput): any[] => {
  const { rows, columns, filterModel, advancedFilterModel, quickFilterText } = input
  const filter = compileFilterModel(filterModel)
  const advanced = compileAdvancedFilterModel(advancedFilterModel || null)
  const quick = quickFilterText ? compileQuickFilter(getClientPipelineQuickFilterFields(columns), quickFilterText) : null
  if (!filter && !advanced && !quick) return rows
  return rows.filter(row => (!filter || filter(row)) && (!advanced || advanced(row)) && (!quick || quick(row)))
}

export const resolveClientSortedRows = (input: ClientSortedRowsInput): any[] => {
  const { rows, columns, sortModel, useWorkerSort, workerRows } = input

  if (!sortModel || sortModel.length === 0) {
    return rows
  }

  if (useWorkerSort) {
    return Array.isArray(workerRows) ? workerRows : rows
  }

  return multiSortRows(rows, sortModel, columns)
}

export const resolveGridProcessedRows = <T>(
  rowModelType: GridClientPipelineRowModelType,
  pivotMode: boolean,
  processedPivotRows: T[],
  processedClientRows: T[]
): T[] => {
  if (rowModelType === 'server') {
    return []
  }
  if (pivotMode) {
    return processedPivotRows
  }
  return processedClientRows
}

const normalizeClientSortWorkerValue = (value: any): string | number | boolean | null => {
  if (value === null || value === undefined) {
    return null
  }
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return value
  }
  if (value instanceof Date) {
    return value.getTime()
  }
  return String(value)
}

export const buildClientSortWorkerRequest = (
  rows: any[],
  sortModel: SortModelItem[],
  columns: ColumnDef[]
): ClientSortWorkerRequestPayload => {
  const sortFields = [...new Set(sortModel.map(item => item.field))]
  return {
    rows: rows.map((row) => {
      const payload: Record<string, string | number | boolean | null> = {}
      sortFields.forEach((field) => {
        payload[field] = normalizeClientSortWorkerValue(row?.[field])
      })
      return payload
    }),
    columns: columns.map(column => ({
      field: column.field,
      sortable: column.sortable,
      type: column.type
    })),
    sortModel: sortModel.map(item => ({
      field: String(item?.field || ''),
      sort: item?.sort === 'desc' ? 'desc' : 'asc'
    }))
  }
}

export const resolveClientSortWorkerRows = (
  sourceRows: any[],
  indices: number[] | null | undefined
): any[] | null => {
  if (!Array.isArray(indices)) {
    return null
  }

  return indices
    .map(index => sourceRows[index])
    .filter(item => item !== undefined)
}

export const runClientRowStructurePipeline = (input: ClientRowStructurePipelineInput): any[] => {
  let nextRows = input.rows

  if (input.treeData) {
    nextRows = buildTreeRows(nextRows, {
      childrenField: input.treeChildrenField,
      expandedKeys: input.treeExpandedRowIds,
      getRowId: input.getRowId
    })
  }

  if (input.masterDetail) {
    nextRows = buildMasterDetailRows(nextRows.filter(item => !isGridSyntheticRowData(item)), {
      expandedRowIds: input.expandedDetailRowIds || new Set(),
      getRowId: input.getRowId,
      detailField: input.detailField,
      detailHeight: input.detailRowHeight,
      deferRender: true,
      visibleRowIds: input.renderedDetailRowIds
    })
  }

  if ((input.rowGroupFields?.length || 0) > 0 && !input.treeData) {
    nextRows = buildGroupedRows(nextRows, {
      fields: input.rowGroupFields || [],
      collapsedKeys: input.collapsedGroupKeys,
      includeFooter: !!input.groupIncludeFooter,
      columns: input.columns || [],
      evaluateCustomAggregate: input.evaluateCustomAggregate,
      getRowId: input.getRowId
    })
  }

  return nextRows
}

export const runClientPipeline = (input: ClientPipelineInput): any[] => {
  return resolveClientSortedRows({
    rows: runClientFilterPipeline(input),
    columns: input.columns,
    sortModel: input.sortModel
  })
}
