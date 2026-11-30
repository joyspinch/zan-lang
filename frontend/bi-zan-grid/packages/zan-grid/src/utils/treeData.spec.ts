import { describe, expect, test } from 'vitest'
import {
  buildTreeRows,
  collectTreeExpandableRowIds,
  filterTreeRows,
  resolveEffectiveTreeExpandedRowIds,
  updateTreeExpandedRowIdSet,
  updateTreeSelection
} from './treeData'

describe('treeData utils', () => {
  const rows = [
    {
      id: 'a',
      name: 'A',
      children: [
        { id: 'a1', name: 'A1' }
      ]
    }
  ]

  test('flatten tree rows', () => {
    const result = buildTreeRows(rows, {
      getRowId: (row) => row.id,
      expandedKeys: new Set(['a'])
    })

    expect(result).toHaveLength(2)
    expect(result[0].__treeDepth).toBe(0)
    expect(result[1].__treeDepth).toBe(1)
  })

  test('respect collapsed row', () => {
    const result = buildTreeRows(rows, {
      getRowId: (row) => row.id,
      expandedKeys: new Set()
    })

    expect(result).toHaveLength(1)
  })

  test('filter keeps parent rows for matched children', () => {
    const result = filterTreeRows(rows, {
      getRowId: row => row.id,
      filterModel: [{ field: 'name', type: 'text', value: 'A1' }],
      quickFilterFields: ['name']
    })

    expect(result).toHaveLength(1)
    expect(result[0].id).toBe('a')
    expect(result[0].children).toHaveLength(1)
    expect(result[0].children[0].id).toBe('a1')
  })

  test('flattened tree rows keep parent id metadata', () => {
    const result = buildTreeRows(rows, {
      getRowId: (row) => row.id,
      expandedKeys: new Set(['a'])
    })

    expect(result[0].__treeParentId).toBeNull()
    expect(result[1].__treeParentId).toBe('a')
  })

  test('tree selection links descendants and parent state', () => {
    const treeRows = [
      {
        id: 'a',
        children: [
          { id: 'a1' },
          { id: 'a2' }
        ]
      }
    ]

    const selectedFirstChild = updateTreeSelection({
      rootRows: treeRows,
      selectedRowIds: new Set(),
      row: treeRows[0].children[0],
      checked: true,
      getRowId: row => row.id
    })
    expect(selectedFirstChild.has('a')).toBe(false)
    expect(selectedFirstChild.has('a1')).toBe(true)

    const selectedBothChildren = updateTreeSelection({
      rootRows: treeRows,
      selectedRowIds: selectedFirstChild,
      row: treeRows[0].children[1],
      checked: true,
      getRowId: row => row.id
    })
    expect(selectedBothChildren.has('a')).toBe(true)

    const selectedAfterParentOff = updateTreeSelection({
      rootRows: treeRows,
      selectedRowIds: selectedBothChildren,
      row: treeRows[0],
      checked: false,
      getRowId: row => row.id
    })
    expect([...selectedAfterParentOff]).toEqual([])
  })

  test('updates tree expanded row id set immutably', () => {
    const source = new Set<string | number>(['a'])
    const expanded = updateTreeExpandedRowIdSet(source, 'b', true)
    const collapsed = updateTreeExpandedRowIdSet(expanded, 'a', false)

    expect([...source]).toEqual(['a'])
    expect([...expanded]).toEqual(['a', 'b'])
    expect([...collapsed]).toEqual(['b'])
  })

  test('collects expandable row ids for default expansion', () => {
    const treeRows = [
      {
        id: 'a',
        children: [
          {
            id: 'a1',
            children: [{ id: 'a1i' }]
          },
          { id: 'a2' }
        ]
      },
      { id: 'b' },
      null
    ]

    expect([...collectTreeExpandableRowIds(treeRows, { getRowId: row => row.id })]).toEqual(['a', 'a1'])
    expect([...collectTreeExpandableRowIds([{ key: 1, nodes: [{ key: 2 }] }], {
      childrenField: 'nodes',
      getRowId: row => row.key
    })]).toEqual([1])
  })

  test('resolves effective expanded row ids while filtering', () => {
    const source = new Set<string | number>(['manual'])
    const inactive = resolveEffectiveTreeExpandedRowIds({
      rows,
      expandedRowIds: source,
      activeFilter: false,
      getRowId: row => row.id
    })
    const active = resolveEffectiveTreeExpandedRowIds({
      rows,
      expandedRowIds: source,
      activeFilter: true,
      getRowId: row => row.id
    })

    expect(inactive).toBe(source)
    expect([...active]).toEqual(['manual', 'a'])
  })
})
