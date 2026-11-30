import { describe, expect, it } from 'vitest'
import type { ColumnDef } from '../types'
import {
  getColumnDisplayLabel,
  getColumnLabel,
  getDetailCellStyle,
  getDetailTableStyle,
  getGroupingMenuFieldLabel,
  getGroupRowValueForField,
  getGroupTreeLabel,
  getGroupTreeButtonStyle,
  getTreeToggleButtonStyle,
  isGroupTreeField,
  resolveContextMenuGroupField,
  resolveGroupTreeSourceField,
  resolveMenuSourceField
} from './gridGroupingDisplay'

const columns: ColumnDef[] = [
  { field: 'country', header: '国家' },
  { field: 'city', header: '城市' },
  { field: 'createdAt', header: 'Created At' }
]

describe('grid grouping display', () => {
  it('resolves group tree synthetic fields to source fields', () => {
    expect(isGroupTreeField('__group_tree__:country')).toBe(true)
    expect(isGroupTreeField('country')).toBe(false)
    expect(resolveGroupTreeSourceField('__group_tree__:country')).toBe('country')
    expect(resolveGroupTreeSourceField('country')).toBe('country')
    expect(resolveMenuSourceField('__group_tree__:city')).toBe('city')
    expect(resolveMenuSourceField(null)).toBe('')
  })

  it('builds column and grouping labels', () => {
    expect(getColumnDisplayLabel(columns[0])).toBe('国家')
    expect(getColumnDisplayLabel(columns[2])).toBe('创建日期')
    expect(getColumnLabel(columns, 'missing')).toBe('missing')
    expect(getGroupingMenuFieldLabel(columns, '__group_tree__:country')).toBe('国家')
    expect(getGroupingMenuFieldLabel(columns, '')).toBe('当前列')
  })

  it('resolves context menu grouping source fields from group tree targets', () => {
    expect(resolveContextMenuGroupField({
      column: { field: '__group_tree__:country', kind: 'groupTree' },
      field: '',
      rowGroupFields: ['country'],
      activeGroupTreeField: 'country'
    })).toBe('country')

    expect(resolveContextMenuGroupField({
      column: { field: 'name' },
      field: '__group_tree__:city',
      rowGroupFields: ['country'],
      activeGroupTreeField: 'country'
    })).toBe('country')

    expect(resolveContextMenuGroupField({
      column: { field: 'name' },
      field: 'name',
      rowGroupFields: ['country'],
      activeGroupTreeField: 'country'
    })).toBe('')
  })

  it('reads grouped row values from path fields before leaf field', () => {
    const row = {
      __kind: 'group',
      __groupField: 'city',
      __groupValue: '杭州',
      __groupPathFields: ['country', 'city'],
      __groupPathValues: ['中国', '上海']
    }

    expect(getGroupRowValueForField(row, 'country')).toBe('中国')
    expect(getGroupRowValueForField(row, 'city')).toBe('上海')
    expect(getGroupRowValueForField({ ...row, __groupPathFields: [], __groupPathValues: [] }, 'city')).toBe('杭州')
    expect(getGroupRowValueForField({ __kind: 'data' }, 'city')).toBeUndefined()
  })

  it('builds group tree labels with value or fallback field label', () => {
    const column: ColumnDef = { field: '__group_tree__:country', kind: 'groupTree' }

    expect(getGroupTreeLabel({
      __kind: 'group',
      __groupField: 'country',
      __groupValue: '中国',
      __groupCount: 12
    }, column, columns, 'country')).toBe('中国 (12)')

    expect(getGroupTreeLabel({
      __kind: 'group',
      __groupField: 'country',
      __groupValue: '',
      __groupCount: 3
    }, column, columns, 'country')).toBe('国家 (3)')

    expect(getGroupTreeLabel({}, column, columns, 'country')).toBe('国家 (0)')
  })

  it('builds tree and detail display styles', () => {
    expect(getGroupTreeButtonStyle({ __groupDepth: 2 })).toEqual({
      '--zan-grid-tree-indent': '36px'
    })
    expect(getGroupTreeButtonStyle({ __groupDepth: -1 })).toEqual({
      '--zan-grid-tree-indent': '0px'
    })
    expect(getTreeToggleButtonStyle({ __treeDepth: 3 })).toEqual({
      '--zan-grid-tree-indent': '54px'
    })
    expect(getDetailTableStyle([
      { field: 'name', width: 80 },
      { field: 'value' },
      { field: 'tiny', width: 20 }
    ])).toEqual({
      gridTemplateColumns: '80px 120px 64px'
    })
    expect(getDetailCellStyle({ __detailHeight: 30 }, 120)).toEqual({
      height: '48px',
      minHeight: '48px'
    })
    expect(getDetailCellStyle({}, 121.6)).toEqual({
      height: '122px',
      minHeight: '122px'
    })
  })
})
