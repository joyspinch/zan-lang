import { describe, expect, test } from 'vitest'
import {
  clearFormulaField,
  evaluateFormulaCell,
  evaluateFormulasForRow,
  evaluateFormulasForRowSubset,
  evaluateFormulasForRows
} from './formula'

describe('formula utils', () => {
  test('evaluate row formulas', () => {
    const rows = [
      { a: 1, b: 2, c: '=[a]+[b]' }
    ]

    const result = evaluateFormulasForRows(rows)
    expect(result[0].c).toBe(3)
  })

  test('re-evaluates formulas after referenced values change', () => {
    const first = evaluateFormulasForRows([
      { a: 1, b: 2, c: '=[a]+[b]' }
    ])

    const second = evaluateFormulasForRows([
      { ...first[0], a: 10 }
    ])

    expect(second[0].c).toBe(12)
  })

  test('allows manual override after clearing formula metadata', () => {
    const [row] = evaluateFormulasForRows([
      { a: 1, b: 2, c: '=[a]+[b]' }
    ])

    const manualRow = clearFormulaField({
      ...row,
      c: 99
    }, 'c')

    const [result] = evaluateFormulasForRows([manualRow])
    expect(result.c).toBe(99)
  })

  test('supports parentheses and operator precedence', () => {
    const [row] = evaluateFormulasForRows([
      { a: 2, b: 3, c: '=([a]+[b])*2' }
    ])

    expect(row.c).toBe(10)
  })

  test('supports safe string concatenation with field references', () => {
    const value = evaluateFormulaCell(
      { first: 'Ada', last: 'Lovelace' },
      '[first] + " " + [last]',
      (field) => ({ first: 'Ada', last: 'Lovelace' }[field as 'first' | 'last'])
    )

    expect(value).toBe('Ada Lovelace')
  })

  test('rejects unsupported identifiers instead of executing them', () => {
    const [row] = evaluateFormulasForRows([
      { a: 1, c: '=Math.max([a], 2)' }
    ])

    expect(row.c).toBe('#ERROR!')
  })

  test('returns original array reference when no rows contain formulas', () => {
    const rows = Array.from({ length: 100 }, (_, i) => ({ id: i, score: i * 2 }))
    expect(evaluateFormulasForRows(rows)).toBe(rows)
  })

  test('evaluateFormulasForRowSubset only evaluates targeted rows and preserves untouched references', () => {
    const base = evaluateFormulasForRows([
      { id: 1, a: 2, b: 3, sum: '=[a]+[b]' },
      { id: 2, a: 4, b: 5, sum: '=[a]+[b]' }
    ])
    const updatedRow0 = { ...base[0], a: 20 }
    const nextInput = [updatedRow0, base[1]]
    const out = evaluateFormulasForRowSubset(nextInput, new Set([updatedRow0]))
    expect(out[0].sum).toBe(23)
    expect(out[1]).toBe(base[1])
    expect(evaluateFormulasForRow(base[1])).toBe(base[1])
  })
})
