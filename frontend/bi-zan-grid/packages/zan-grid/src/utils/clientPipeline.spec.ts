import { describe, expect, test } from 'vitest'
import {
  buildClientSortWorkerRequest,
  getClientPipelineQuickFilterFields,
  hasActiveClientPipelineFilter,
  resolveClientSortedRows,
  resolveClientSortWorkerRows,
  resolveGridProcessedRows,
  runClientRowStructurePipeline,
  runClientFilterPipeline,
  runClientPipeline
} from './clientPipeline'

describe('client pipeline', () => {
  const columns = [
    { field: 'name', sortable: true },
    { field: 'age', sortable: true }
  ]

  const rows = [
    { id: 1, name: 'Alice', age: 30 },
    { id: 2, name: 'Bob', age: 20 },
    { id: 3, name: 'Alex', age: 25 }
  ]

  test('run filters + quickFilter + sort', () => {
    const result = runClientPipeline({
      rows,
      columns,
      filterModel: [{ field: 'name', type: 'text', value: 'al' }],
      quickFilterText: 'a',
      sortModel: [{ field: 'age', sort: 'asc' }]
    })

    expect(result.map(item => item.name)).toEqual(['Alex', 'Alice'])
  })

  test('run filter pipeline without sorting', () => {
    const result = runClientFilterPipeline({
      rows,
      columns,
      filterModel: [{ field: 'name', type: 'text', value: 'al' }],
      advancedFilterModel: {
        relation: 'and',
        conditions: [
          { field: 'age', operator: 'gt', value: 24 }
        ]
      },
      quickFilterText: 'ice'
    })

    expect(result.map(item => item.name)).toEqual(['Alice'])
  })

  test('reports active filter state', () => {
    expect(hasActiveClientPipelineFilter([], null, '')).toBe(false)
    expect(hasActiveClientPipelineFilter([], null, '  ')).toBe(false)
    expect(hasActiveClientPipelineFilter([{ field: 'name', type: 'text', value: 'a' }], null, '')).toBe(true)
    expect(hasActiveClientPipelineFilter([], { relation: 'and', conditions: [{ field: 'age', operator: 'gt', value: 20 }] }, '')).toBe(true)
    expect(hasActiveClientPipelineFilter([], null, 'bob')).toBe(true)
  })

  test('resolve sorted rows honors worker rows when requested', () => {
    const workerRows = [rows[2], rows[1]]

    expect(resolveClientSortedRows({
      rows,
      columns,
      sortModel: [{ field: 'age', sort: 'asc' }],
      useWorkerSort: true,
      workerRows
    })).toBe(workerRows)

    expect(resolveClientSortedRows({
      rows,
      columns,
      sortModel: [{ field: 'age', sort: 'asc' }],
      useWorkerSort: true,
      workerRows: null
    })).toBe(rows)
  })

  test('resolve sorted rows falls back to local sort', () => {
    const result = resolveClientSortedRows({
      rows,
      columns,
      sortModel: [{ field: 'age', sort: 'asc' }]
    })

    expect(result.map(item => item.name)).toEqual(['Bob', 'Alex', 'Alice'])
  })

  test('selects processed rows from client, pivot, or frozen server branches', () => {
    const clientRows = [{ id: 'client' }]
    const pivotRows = [{ id: 'pivot' }]

    expect(resolveGridProcessedRows('server', true, pivotRows, clientRows)).toEqual([])
    expect(resolveGridProcessedRows('client', true, pivotRows, clientRows)).toBe(pivotRows)
    expect(resolveGridProcessedRows('client', false, pivotRows, clientRows)).toBe(clientRows)
  })

  test('builds sort worker request payload with normalized values', () => {
    const result = buildClientSortWorkerRequest(
      [
        { name: 'Alice', age: 30, active: true, createdAt: new Date('2024-01-02T00:00:00Z'), meta: { level: 1 } },
        { name: null, age: undefined, active: false, createdAt: '', meta: ['x'] }
      ],
      [
        { field: 'age', sort: 'desc' },
        { field: 'createdAt', sort: 'asc' },
        { field: 'meta', sort: 'asc' }
      ],
      [
        { field: 'age', sortable: true, type: 'number' },
        { field: 'createdAt', sortable: true, type: 'date' },
        { field: 'meta', sortable: false }
      ]
    )

    expect(result.rows).toEqual([
      { age: 30, createdAt: Date.parse('2024-01-02T00:00:00Z'), meta: '[object Object]' },
      { age: null, createdAt: '', meta: 'x' }
    ])
    expect(result.columns).toEqual([
      { field: 'age', sortable: true, type: 'number' },
      { field: 'createdAt', sortable: true, type: 'date' },
      { field: 'meta', sortable: false, type: undefined }
    ])
    expect(result.sortModel).toEqual([
      { field: 'age', sort: 'desc' },
      { field: 'createdAt', sort: 'asc' },
      { field: 'meta', sort: 'asc' }
    ])
  })

  test('resolves sort worker indices back to source rows', () => {
    expect(resolveClientSortWorkerRows(rows, [2, 0, 99])).toEqual([rows[2], rows[0]])
    expect(resolveClientSortWorkerRows(rows, null)).toBeNull()
  })

  test('returns quick filter fields from columns', () => {
    expect(getClientPipelineQuickFilterFields(columns)).toEqual(['name', 'age'])
  })

  test('runs tree and master-detail row structure in order', () => {
    const treeRows = [
      {
        id: 'a',
        name: 'A',
        detail: { label: 'root detail' },
        children: [
          { id: 'a1', name: 'A1', detail: { label: 'child detail' } }
        ]
      }
    ]

    const result = runClientRowStructurePipeline({
      rows: treeRows,
      treeData: true,
      treeExpandedRowIds: new Set(['a']),
      masterDetail: true,
      expandedDetailRowIds: new Set(['a']),
      detailField: 'detail',
      renderedDetailRowIds: new Set(['a']),
      getRowId: row => row.id
    })

    expect(result.map(item => item.__kind || item.id)).toEqual(['tree', 'detail', 'tree'])
    expect(result[1].__detailParentId).toBe('a')
  })

  test('runs grouping only outside tree mode', () => {
    const groupedRows = runClientRowStructurePipeline({
      rows,
      rowGroupFields: ['name'],
      columns,
      getRowId: row => row.id
    })
    const treeRows = runClientRowStructurePipeline({
      rows,
      treeData: true,
      treeExpandedRowIds: new Set(),
      rowGroupFields: ['name'],
      columns,
      getRowId: row => row.id
    })

    expect(groupedRows[0].__kind).toBe('group')
    expect(treeRows.some(item => item.__kind === 'group')).toBe(false)
  })
})
