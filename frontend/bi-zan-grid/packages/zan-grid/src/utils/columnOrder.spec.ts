import { describe, expect, test } from 'vitest'
import { moveColumnByField, reorderColumnsByFields } from './columnOrder'

const columns = [
  { field: 'a' },
  { field: 'b' },
  { field: 'c' }
]

describe('columnOrder utils', () => {
  test('moveColumnByField moves source before target', () => {
    const moved = moveColumnByField(columns, 'c', 'a')
    expect(moved.map(item => item.field)).toEqual(['c', 'a', 'b'])
  })

  test('reorderColumnsByFields keeps unspecified fields at tail', () => {
    const reordered = reorderColumnsByFields(columns, ['c', 'a'])
    expect(reordered.map(item => item.field)).toEqual(['c', 'a', 'b'])
  })
})

