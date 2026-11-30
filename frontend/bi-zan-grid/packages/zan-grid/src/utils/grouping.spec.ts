import { describe, expect, test } from 'vitest'
import {
  areRowGroupFieldItemsEqual,
  buildGroupedRows,
  canUseGridClientStructureColumns,
  clearGridRowGroupFields,
  cloneRowGroupFieldItems,
  isGridGroupRowCollapsed,
  moveGridRowGroupField,
  moveGridRowGroupFieldBefore,
  removeGridRowGroupField,
  resolveGridClientStructureState,
  toggleGridRowGroupField,
  toggleGridCollapsedGroupKeySet
} from './grouping'

describe('grouping utils', () => {
  const rows = [
    { id: 1, country: 'CN', city: 'SZ', value: 10 },
    { id: 2, country: 'CN', city: 'GZ', value: 20 },
    { id: 3, country: 'US', city: 'NY', value: 30 }
  ]

  test('build grouped rows', () => {
    const grouped = buildGroupedRows(rows, {
      fields: ['country'],
      columns: [{ field: 'value', aggFunc: 'sum' }]
    })

    expect(grouped[0].__kind).toBe('group')
    expect(grouped[0].__groupField).toBe('country')
    expect(grouped[0].__groupAgg?.value).toBe(30)
  })

  test('collapse group', () => {
    const grouped = buildGroupedRows(rows, {
      fields: ['country'],
      collapsedKeys: new Set(['country:CN'])
    })

    const cnChildren = grouped.filter(item => item.country === 'CN')
    expect(cnChildren.length).toBe(0)
  })

  test('toggles collapsed group keys defensively', () => {
    const row = { __kind: 'group', __groupKey: 'country:CN' }
    const expanded = new Set<string>()
    const collapsed = toggleGridCollapsedGroupKeySet(expanded, row)

    expect(isGridGroupRowCollapsed(row, expanded)).toBe(false)
    expect(isGridGroupRowCollapsed(row, collapsed)).toBe(true)
    expect(toggleGridCollapsedGroupKeySet(collapsed, row).has('country:CN')).toBe(false)
    expect(toggleGridCollapsedGroupKeySet(collapsed, {}).has('country:CN')).toBe(true)
  })

  test('custom aggregate uses existing aggregate results', () => {
    const grouped = buildGroupedRows(rows, {
      fields: ['country'],
      columns: [
        { field: 'value', aggFunc: 'sum' },
        { field: 'id', aggFunc: 'count' },
        { field: 'ratio', aggFunc: 'custom', aggFormula: 'value/id' }
      ],
      evaluateCustomAggregate: (formula, aggregate) => {
        if (formula !== 'value/id') {
          return null
        }
        return Number(aggregate.value) / Number(aggregate.id)
      }
    })

    expect(grouped[0].__groupAgg?.ratio).toBe(15)
  })

  test('group row keeps grouped field metadata for display in both tree and normal columns', () => {
    const grouped = buildGroupedRows(rows, {
      fields: ['country']
    })

    expect(grouped[0].__kind).toBe('group')
    expect(grouped[0].__groupField).toBe('country')
    expect(grouped[0].__groupValue).toBe('CN')
    expect(grouped[1].country).toBe('CN')
  })

  test('group row exposes group path metadata for nested group display', () => {
    const grouped = buildGroupedRows(rows, {
      fields: ['country', 'city']
    })

    expect(grouped[0].__groupPathFields).toEqual(['country'])
    expect(grouped[0].__groupPathValues).toEqual(['CN'])
    expect(grouped[1].__groupPathFields).toEqual(['country', 'city'])
    expect(grouped[1].__groupPathValues).toEqual(['CN', 'SZ'])
  })

  test('group row exposes visible leaf row ids for selection semantics', () => {
    const grouped = buildGroupedRows(rows, {
      fields: ['country'],
      getRowId: row => row.id
    })

    expect(grouped[0].__kind).toBe('group')
    expect(grouped[0].__groupLeafRowIds).toEqual([1, 2])
    expect(grouped[3].__groupLeafRowIds).toEqual([3])
  })

  test('group row leaf ids use source row indexes when getRowId is omitted', () => {
    const sourceRows = [
      { country: 'CN', city: 'SZ', value: 10 },
      { country: 'CN', city: 'GZ', value: 20 },
      { country: 'US', city: 'NY', value: 30 }
    ]

    const grouped = buildGroupedRows(sourceRows, {
      fields: ['country']
    })

    expect(grouped[0].__groupLeafRowIds).toEqual([0, 1])
    expect(grouped[3].__groupLeafRowIds).toEqual([2])
  })

  test('multi-level grouping keeps leaf row ids aligned with top-level source indexes', () => {
    const sourceRows = [
      { region: 'East', country: 'CN', city: 'SZ', code: 'a' },
      { region: 'East', country: 'CN', city: 'GZ', code: 'b' },
      { region: 'East', country: 'US', city: 'NY', code: 'c' },
      { region: 'West', country: 'US', city: 'SF', code: 'd' }
    ]

    const grouped = buildGroupedRows(sourceRows, {
      fields: ['region', 'country'],
      getRowId: (_row, index) => `row-${index}`
    })

    expect(grouped[0].__groupKey).toBe('region:East')
    expect(grouped[0].__groupLeafRowIds).toEqual(['row-0', 'row-1', 'row-2'])

    expect(grouped[1].__groupKey).toBe('region:East>country:CN')
    expect(grouped[1].__groupLeafRowIds).toEqual(['row-0', 'row-1'])

    expect(grouped[4].__groupKey).toBe('region:East>country:US')
    expect(grouped[4].__groupLeafRowIds).toEqual(['row-2'])

    expect(grouped[6].__groupKey).toBe('region:West')
    expect(grouped[6].__groupLeafRowIds).toEqual(['row-3'])

    expect(grouped[7].__groupKey).toBe('region:West>country:US')
    expect(grouped[7].__groupLeafRowIds).toEqual(['row-3'])
  })

  test('normalizes and compares row group field items', () => {
    expect(cloneRowGroupFieldItems(['country', 123 as any])).toEqual(['country', '123'])
    expect(cloneRowGroupFieldItems(null)).toEqual([])

    expect(areRowGroupFieldItemsEqual(['country', 123 as any], ['country', '123'])).toBe(true)
    expect(areRowGroupFieldItemsEqual(['country'], ['country', 'city'])).toBe(false)
    expect(areRowGroupFieldItemsEqual(undefined, [])).toBe(true)
  })

  test('updates row group field order through pure transforms', () => {
    const fields = ['country', 'city']

    expect(toggleGridRowGroupField(fields, 'city')).toEqual(['country'])
    expect(toggleGridRowGroupField(fields, 'status')).toEqual(['country', 'city', 'status'])
    expect(toggleGridRowGroupField(fields, '')).toEqual(fields)
    expect(removeGridRowGroupField(fields, 'country')).toEqual(['city'])
    expect(removeGridRowGroupField(fields, 'missing')).toEqual(fields)
    expect(clearGridRowGroupFields()).toEqual([])

    expect(moveGridRowGroupField(['country', 'city', 'status'], 'status', -1)).toEqual(['country', 'status', 'city'])
    expect(moveGridRowGroupField(['country', 'city', 'status'], 'country', -1)).toEqual(['country', 'city', 'status'])
    expect(moveGridRowGroupField(['country', 'city', 'status'], 'missing', 1)).toEqual(['country', 'city', 'status'])

    expect(moveGridRowGroupFieldBefore(['country', 'city', 'status'], 'status', 'country')).toEqual(['status', 'country', 'city'])
    expect(moveGridRowGroupFieldBefore(['country', 'city', 'status'], 'status', 'status')).toEqual(['country', 'city', 'status'])
    expect(moveGridRowGroupFieldBefore(['country', 'city', 'status'], 'missing', 'country')).toEqual(['country', 'city', 'status'])

    expect(fields).toEqual(['country', 'city'])
  })

  test('resolves client structure mode and normalized structure state', () => {
    const clonePivotFields = (source: string[] | null | undefined) => Array.isArray(source) ? source.map(String) : []
    const arePivotFieldsEqual = (left: string[] | null | undefined, right: string[] | null | undefined) => {
      const normalizedLeft = clonePivotFields(left)
      const normalizedRight = clonePivotFields(right)
      return normalizedLeft.length === normalizedRight.length
        && normalizedLeft.every((item, index) => item === normalizedRight[index])
    }

    expect(canUseGridClientStructureColumns({
      rowModelType: 'client',
      treeData: false,
      masterDetail: false
    })).toBe(true)
    expect(canUseGridClientStructureColumns({
      rowModelType: 'server',
      treeData: false,
      masterDetail: false
    })).toBe(false)
    expect(canUseGridClientStructureColumns({
      rowModelType: 'client',
      treeData: true,
      masterDetail: false
    })).toBe(false)

    expect(resolveGridClientStructureState({
      rowModelType: 'client',
      currentRowGroupFields: ['country'],
      currentPivotFields: [],
      nextRowGroupFields: ['city', 123 as any],
      hasRowGroupFields: true,
      clonePivotFields,
      arePivotFieldsEqual
    })).toEqual({
      rowGroupFields: ['city', '123'],
      pivotFields: [],
      changed: true
    })
    expect(resolveGridClientStructureState({
      rowModelType: 'server',
      currentRowGroupFields: ['country'],
      currentPivotFields: ['status'],
      nextRowGroupFields: ['city'],
      nextPivotFields: ['kind'],
      hasRowGroupFields: true,
      hasPivotFields: true,
      clonePivotFields,
      arePivotFieldsEqual
    })).toEqual({
      rowGroupFields: [],
      pivotFields: [],
      changed: true
    })
    expect(resolveGridClientStructureState({
      rowModelType: 'client',
      currentRowGroupFields: ['country'],
      currentPivotFields: ['status'],
      clonePivotFields,
      arePivotFieldsEqual
    })).toEqual({
      rowGroupFields: ['country'],
      pivotFields: ['status'],
      changed: false
    })
  })
})
