import { describe, expect, it } from 'vitest'
import type { ColumnDef } from '../types'
import {
  buildActiveSummaryFields,
  buildAggregateFormulaPreviewState,
  buildAggregateFormulaPreviewValues,
  buildBuiltinAggregateValueMap,
  buildAggregateFormulaVariableItems,
  buildPinnedBottomAggregateValueMap,
  canShowPinnedBottomTotals,
  clearGridAggregateFormulaSelectionState,
  clearGridColumnAggregates,
  evaluateCustomAggregateFormula,
  getAggregateFormulaError,
  getAggregateFormulaSourceColumns,
  getAggregateOptionLabel,
  getAllowedAggFuncs,
  hasGridServerSummaryValues,
  hasPartialGridServerPinnedBottomData,
  getColumnAggregateOptions,
  getPinnedBottomAggregateDisplayText,
  getPinnedBottomAggregateCellValue,
  getPinnedBottomAggregateTooltipText,
  GRID_AGGREGATE_FORMULA_QUICK_INSERT_ITEMS,
  insertAggregateFormulaToken,
  isNumericAggregateColumn,
  normalizeAggFuncForColumn,
  resolveGridHeaderAggregateActionTarget,
  sanitizeColumnsAggFunc,
  setGridAggregateFormulaSelectionState,
  updateGridColumnAggFormula,
  updateGridColumnAggFunc,
  validateAggregateFormula
} from './gridAggregation'

const textColumn: ColumnDef = {
  field: 'name',
  header: '名称'
}

const numberColumn: ColumnDef = {
  field: 'amount',
  header: '金额',
  type: 'number'
}

describe('grid aggregation', () => {
  it('resolves allowed aggregate functions by column type', () => {
    expect(isNumericAggregateColumn(numberColumn)).toBe(true)
    expect(isNumericAggregateColumn(textColumn)).toBe(false)
    expect(getAllowedAggFuncs(numberColumn)).toEqual(['', 'sum', 'avg', 'min', 'max', 'count', 'custom'])
    expect(getAllowedAggFuncs(textColumn)).toEqual(['', 'count', 'custom'])
  })

  it('builds aggregate labels and options', () => {
    expect(getAggregateOptionLabel('sum')).toBe('求和')
    expect(getAggregateOptionLabel('avg')).toBe('平均')
    expect(getAggregateOptionLabel('min')).toBe('最小')
    expect(getAggregateOptionLabel('max')).toBe('最大')
    expect(getAggregateOptionLabel('count')).toBe('计数')
    expect(getAggregateOptionLabel('custom')).toBe('自定义')
    expect(getAggregateOptionLabel('')).toBe('无')
    expect(getColumnAggregateOptions(textColumn)).toEqual([
      { value: '', label: '无' },
      { value: 'count', label: '计数' },
      { value: 'custom', label: '自定义' }
    ])
  })

  it('normalizes aggregate functions without widening non-number columns', () => {
    expect(normalizeAggFuncForColumn(numberColumn, 'sum')).toBe('sum')
    expect(normalizeAggFuncForColumn(textColumn, 'sum')).toBeUndefined()
    expect(normalizeAggFuncForColumn(textColumn, 'count')).toBe('count')
    expect(normalizeAggFuncForColumn(textColumn, '')).toBeUndefined()
    expect(sanitizeColumnsAggFunc([
      { ...textColumn, aggFunc: 'sum' },
      { ...numberColumn, aggFunc: 'custom', aggFormula: undefined }
    ])).toEqual([
      { ...textColumn, aggFunc: undefined, aggFormula: undefined },
      { ...numberColumn, aggFunc: 'custom', aggFormula: '' }
    ])
    expect(resolveGridHeaderAggregateActionTarget('amount', 'sum')).toEqual({
      field: 'amount',
      aggFunc: 'sum'
    })
    expect(resolveGridHeaderAggregateActionTarget('', 'sum')).toBeNull()
  })

  it('updates aggregate column functions as a pure column transform', () => {
    const columns: ColumnDef[] = [
      { ...textColumn, aggFormula: 'amount + tax' },
      { ...numberColumn, aggFormula: 'amount + tax' }
    ]

    expect(updateGridColumnAggFunc(columns, '', 'sum')).toBe(columns)
    expect(updateGridColumnAggFunc(columns, 'name', 'sum')).toEqual([
      { ...textColumn, aggFunc: undefined, aggFormula: 'amount + tax' },
      { ...numberColumn, aggFormula: 'amount + tax' }
    ])
    expect(updateGridColumnAggFunc(columns, 'amount', 'custom')).toEqual([
      { ...textColumn, aggFormula: 'amount + tax' },
      { ...numberColumn, aggFunc: 'custom', aggFormula: 'amount + tax' }
    ])
    expect(updateGridColumnAggFunc([{ ...numberColumn, aggFormula: undefined }], 'amount', 'custom')).toEqual([
      { ...numberColumn, aggFunc: 'custom', aggFormula: '' }
    ])
  })

  it('updates aggregate formulas as a pure column transform', () => {
    const columns: ColumnDef[] = [
      { ...textColumn, aggFormula: 'old' },
      { ...numberColumn, aggFunc: 'custom', aggFormula: 'old' }
    ]

    expect(updateGridColumnAggFormula(columns, '', 'next')).toBe(columns)
    expect(updateGridColumnAggFormula(columns, 'amount', 'name + tax')).toEqual([
      { ...textColumn, aggFormula: 'old' },
      { ...numberColumn, aggFunc: 'custom', aggFormula: 'name + tax' }
    ])
  })

  it('clears aggregate column state as a pure column transform', () => {
    expect(clearGridColumnAggregates([
      { ...textColumn, aggFunc: 'count', aggFormula: 'old' },
      { ...numberColumn, aggFunc: 'sum', aggFormula: 'amount + tax' }
    ])).toEqual([
      { ...textColumn, aggFunc: undefined, aggFormula: undefined },
      { ...numberColumn, aggFunc: undefined, aggFormula: undefined }
    ])
  })

  it('updates aggregate formula selection state as pure object transforms', () => {
    const state = {
      amount: { start: 1, end: 2 },
      tax: { start: 3, end: 4 }
    }

    expect(setGridAggregateFormulaSelectionState(state, '', { start: 5, end: 6 })).toBe(state)
    expect(setGridAggregateFormulaSelectionState(state, 'amount', { start: 5, end: 6 })).toEqual({
      amount: { start: 5, end: 6 },
      tax: { start: 3, end: 4 }
    })
    expect(clearGridAggregateFormulaSelectionState(state, '')).toBe(state)
    expect(clearGridAggregateFormulaSelectionState(state, 'amount')).toEqual({
      tax: { start: 3, end: 4 }
    })
  })

  it('builds aggregate formula variable items from aggregate columns', () => {
    const columns: ColumnDef[] = [
      { field: 'amount', header: '金额', type: 'number', aggFunc: 'sum' },
      { field: 'tax', header: '税额', type: 'number', aggFunc: 'avg' },
      { field: 'profit', header: '利润', type: 'number', aggFunc: 'custom', aggFormula: 'amount - tax' },
      { field: 'ratio', header: '比例', type: 'number', aggFunc: 'custom' },
      { field: 'memo', header: '备注' }
    ]
    const target: ColumnDef = { field: 'ratio', header: '比例', type: 'number', aggFunc: 'custom' }

    expect(getAggregateFormulaSourceColumns(columns, target).map(item => item.field)).toEqual(['amount', 'tax', 'profit'])
    expect(buildAggregateFormulaVariableItems(columns, target)).toEqual([
      { field: 'amount', displayLabel: '金额', aggLabel: '求和', label: '金额 | amount' },
      { field: 'tax', displayLabel: '税额', aggLabel: '平均', label: '税额 | tax' },
      { field: 'profit', displayLabel: '利润', aggLabel: '自定义', label: '利润 | profit' }
    ])
    expect(buildAggregateFormulaVariableItems(columns, null)).toEqual([])
  })

  it('inserts aggregate formula tokens with stable spacing and caret', () => {
    expect(GRID_AGGREGATE_FORMULA_QUICK_INSERT_ITEMS.map(item => item.token)).toEqual(['(', ')', '+', '-', '*', '/'])
    expect(insertAggregateFormulaToken('', 'amount', null)).toEqual({
      formula: 'amount',
      caret: 6
    })
    expect(insertAggregateFormulaToken('sum+tax', 'amount', { start: 3, end: 4 })).toEqual({
      formula: 'sum amount tax',
      caret: 11
    })
    expect(insertAggregateFormulaToken('(sum)', '+', { start: 4, end: 4 })).toEqual({
      formula: '(sum +)',
      caret: 6
    })
    expect(insertAggregateFormulaToken('sum tax', '/', { start: 3, end: 4 })).toEqual({
      formula: 'sum / tax',
      caret: 6
    })
    expect(insertAggregateFormulaToken('sum', '')).toBeNull()
  })

  it('validates custom aggregate formulas with existing error messages', () => {
    const allowed = new Set(['amount', 'tax'])

    expect(validateAggregateFormula('', allowed)).toBe('请输入公式')
    expect(validateAggregateFormula('x'.repeat(161), allowed)).toBe('公式过长')
    expect(validateAggregateFormula('amount + tax;', allowed)).toBe('包含非法字符')
    expect(validateAggregateFormula('amount + missing', allowed)).toBe('未知字段 missing')
    expect(validateAggregateFormula('amount', allowed)).toBe('')
    expect(validateAggregateFormula('amount + tax', allowed)).toBe('')
    expect(validateAggregateFormula('(amount + tax) / 2', allowed)).toBe('')
  })

  it('evaluates custom aggregate formulas and returns null on invalid input', () => {
    expect(evaluateCustomAggregateFormula('amount + tax', { amount: 10, tax: 2 })).toBe(12)
    expect(evaluateCustomAggregateFormula('(amount + tax) / 3', { amount: 10, tax: 2 })).toBe(4)
    expect(evaluateCustomAggregateFormula('amount / tax', { amount: 10, tax: 3 })).toBe(3.333333)
    expect(evaluateCustomAggregateFormula('-amount + tax * 2', { amount: 10, tax: 3 })).toBe(-4)
    expect(evaluateCustomAggregateFormula('amount + missing', { amount: 10 })).toBeNull()
    expect(evaluateCustomAggregateFormula('amount / zero', { amount: 10, zero: 0 })).toBeNull()
    expect(evaluateCustomAggregateFormula('(amount + tax', { amount: 10, tax: 2 })).toBeNull()
    expect(evaluateCustomAggregateFormula('amount * / tax', { amount: 10, tax: 2 })).toBeNull()
  })

  it('builds aggregate formula error from source aggregate columns', () => {
    const columns: ColumnDef[] = [
      { field: 'amount', header: '金额', type: 'number', aggFunc: 'sum' },
      { field: 'tax', header: '税额', type: 'number', aggFunc: 'avg' },
      { field: 'profit', header: '利润', type: 'number', aggFunc: 'custom', aggFormula: 'amount - tax' },
      { field: 'ratio', header: '比例', type: 'number', aggFunc: 'custom', aggFormula: 'profit / tax' }
    ]

    expect(getAggregateFormulaError(columns, columns[3])).toBe('')
    expect(getAggregateFormulaError(columns, {
      ...columns[3],
      aggFormula: 'amount + unknown'
    })).toBe('未知字段 unknown')
    expect(getAggregateFormulaError(columns, {
      ...columns[0],
      aggFunc: 'sum'
    })).toBe('')
  })

  it('builds aggregate formula preview values from client rows only', () => {
    const columns: ColumnDef[] = [
      { field: 'name', header: '名称', aggFunc: 'count' },
      { field: 'amount', header: '金额', type: 'number', aggFunc: 'sum' },
      { field: 'tax', header: '税额', type: 'number', aggFunc: 'avg' },
      { field: 'min', header: '最小', type: 'number', aggFunc: 'min' },
      { field: 'max', header: '最大', type: 'number', aggFunc: 'max' },
      { field: 'profit', header: '利润', type: 'number', aggFunc: 'custom', aggFormula: 'amount - tax' },
      { field: 'ratio', header: '比例', type: 'number', aggFunc: 'custom', aggFormula: 'profit / name' }
    ]
    const rows = [
      { amount: 10, tax: 2, min: 7, max: 12 },
      { amount: 20, tax: 4, min: 3, max: 16 }
    ]

    expect(buildAggregateFormulaPreviewValues({
      columns,
      column: columns[6],
      rows,
      rowModelType: 'client'
    })).toEqual({
      name: 2,
      amount: 30,
      tax: 3,
      min: 3,
      max: 16,
      profit: 27
    })

    expect(buildAggregateFormulaPreviewValues({
      columns,
      column: columns[6],
      rows,
      rowModelType: 'server'
    })).toEqual({})
  })

  it('builds aggregate formula preview state', () => {
    const columns: ColumnDef[] = [
      { field: 'amount', header: '金额', type: 'number', aggFunc: 'sum' },
      { field: 'count', header: '数量', type: 'number', aggFunc: 'count' },
      { field: 'profit', header: '利润', type: 'number', aggFunc: 'custom', aggFormula: 'amount - count' },
      { field: 'ratio', header: '比例', type: 'number', aggFunc: 'custom', aggFormula: 'profit / count' },
      { field: 'broken', header: '错误', type: 'number', aggFunc: 'custom', aggFormula: 'amount / missing' }
    ]
    const rows = [{ amount: 10 }, { amount: 20 }]

    expect(buildAggregateFormulaPreviewState({
      columns,
      field: 'missing',
      rows,
      rowModelType: 'client'
    })).toEqual({
      status: 'idle',
      text: '等待配置公式'
    })
    expect(buildAggregateFormulaPreviewState({
      columns,
      field: 'ratio',
      rows,
      rowModelType: 'client'
    })).toEqual({
      status: 'ready',
      text: '结果：14'
    })
    expect(buildAggregateFormulaPreviewState({
      columns,
      field: 'broken',
      rows,
      rowModelType: 'client'
    })).toEqual({
      status: 'error',
      text: '未知字段 missing'
    })
    expect(buildAggregateFormulaPreviewState({
      columns,
      field: 'ratio',
      rows,
      rowModelType: 'server'
    })).toEqual({
      status: 'error',
      text: '当前公式无法计算'
    })
  })

  it('builds aggregate footer visibility and server summary helpers', () => {
    const columns: ColumnDef[] = [
      { field: '__row_number__', kind: 'rowNumber', aggFunc: 'count' },
      { field: 'name', header: '名称' },
      { field: 'amount', header: '金额', type: 'number', aggFunc: 'sum' },
      { field: 'ratio', header: '比例', type: 'number', aggFunc: 'custom' }
    ]
    const isExcludedColumn = (column: ColumnDef) => !!column.kind

    expect(canShowPinnedBottomTotals(columns.slice(0, 2), isExcludedColumn)).toBe(false)
    expect(canShowPinnedBottomTotals(columns, isExcludedColumn)).toBe(true)
    expect(buildActiveSummaryFields(columns, isExcludedColumn)).toEqual([
      { field: 'amount', aggFunc: 'sum' }
    ])
    expect(hasPartialGridServerPinnedBottomData({
      rowModelType: 'client',
      totalRowCount: 10,
      loadedRowCount: 2
    })).toBe(false)
    expect(hasPartialGridServerPinnedBottomData({
      rowModelType: 'server',
      totalRowCount: 10,
      loadedRowCount: 2
    })).toBe(true)
    expect(hasPartialGridServerPinnedBottomData({
      rowModelType: 'server',
      totalRowCount: 0,
      loadedRowCount: 0
    })).toBe(false)
    expect(hasGridServerSummaryValues({})).toBe(false)
    expect(hasGridServerSummaryValues({ amount: null })).toBe(true)
  })

  it('builds client pinned bottom aggregate values', () => {
    const columns: ColumnDef[] = [
      { field: 'name', header: '名称' },
      { field: 'amount', header: '金额', type: 'number', aggFunc: 'sum' },
      { field: 'tax', header: '税额', type: 'number', aggFunc: 'avg' },
      { field: 'min', header: '最小', type: 'number', aggFunc: 'min' },
      { field: 'max', header: '最大', type: 'number', aggFunc: 'max' },
      { field: 'count', header: '数量', type: 'number', aggFunc: 'count' },
      { field: 'profit', header: '利润', type: 'number', aggFunc: 'custom', aggFormula: 'amount - tax' },
      { field: 'ratio', header: '比例', type: 'number', aggFunc: 'custom', aggFormula: 'profit / count' }
    ]
    const rows = [
      { amount: 10, tax: 2, min: 5, max: 9 },
      { amount: 20, tax: 4, min: 3, max: 12 }
    ]

    expect(buildPinnedBottomAggregateValueMap({
      columns,
      rows,
      rowModelType: 'client'
    })).toEqual({
      name: '总计',
      amount: 30,
      tax: 3,
      min: 3,
      max: 12,
      count: 2,
      profit: 27,
      ratio: 13.5
    })
  })

  it('builds builtin aggregate values in one merged result map', () => {
    const columns: ColumnDef[] = [
      { field: 'amount', header: '金额', type: 'number', aggFunc: 'sum' },
      { field: 'tax', header: '税额', type: 'number', aggFunc: 'avg' },
      { field: 'min', header: '最小', type: 'number', aggFunc: 'min' },
      { field: 'max', header: '最大', type: 'number', aggFunc: 'max' },
      { field: 'count', header: '数量', type: 'number', aggFunc: 'count' }
    ]

    expect(buildBuiltinAggregateValueMap(columns, [
      { amount: 10, tax: 2, min: 5, max: 9 },
      { amount: 20, tax: 4, min: 3, max: 12 },
      { amount: null, tax: 'x', min: undefined, max: '', extra: 1 }
    ])).toEqual({
      amount: 30,
      tax: 3,
      min: 3,
      max: 12,
      count: 3
    })
  })

  it('evaluates custom pinned bottom aggregates after builtin values regardless of column order', () => {
    const columns: ColumnDef[] = [
      { field: 'ratio', header: '比例', type: 'number', aggFunc: 'custom', aggFormula: 'profit / count' },
      { field: 'profit', header: '利润', type: 'number', aggFunc: 'custom', aggFormula: 'amount - count' },
      { field: 'amount', header: '金额', type: 'number', aggFunc: 'sum' },
      { field: 'count', header: '数量', type: 'number', aggFunc: 'count' }
    ]

    expect(buildPinnedBottomAggregateValueMap({
      columns,
      rows: [
        { amount: 10 },
        { amount: 20 }
      ],
      rowModelType: 'client'
    })).toMatchObject({
      ratio: 14,
      profit: 28,
      amount: 30,
      count: 2
    })
  })

  it('uses server summaries and partial markers for pinned bottom aggregates', () => {
    const columns: ColumnDef[] = [
      { field: 'name', header: '名称' },
      { field: 'amount', header: '金额', type: 'number', aggFunc: 'sum' },
      { field: 'count', header: '数量', type: 'number', aggFunc: 'count' },
      { field: 'avg', header: '均值', type: 'number', aggFunc: 'avg' }
    ]

    expect(buildPinnedBottomAggregateValueMap({
      columns,
      rows: [{ amount: 1, avg: 2 }, { amount: 3, avg: 4 }],
      rowModelType: 'server',
      serverSummaryValues: {
        amount: 100,
        count: 200
      },
      serverSummaryScope: 'full',
      serverRowCount: 200,
      loadedRowCount: 2,
      hasPartialServerData: true
    })).toEqual({
      name: '总计（服务端）',
      amount: 100,
      count: 200,
      avg: '~3'
    })

    expect(buildPinnedBottomAggregateValueMap({
      columns,
      rows: [{ amount: 1, avg: 2 }, { amount: 3, avg: 4 }],
      rowModelType: 'server',
      serverSummaryScope: 'loaded',
      serverRowCount: 50,
      loadedRowCount: 2,
      hasPartialServerData: true
    })).toMatchObject({
      name: '总计（已加载 2/50）',
      amount: '~4',
      count: 50,
      avg: '~3'
    })
  })

  it('resolves pinned bottom cell display values without structural columns', () => {
    const valueMap = {
      name: '总计',
      amount: 30
    }

    expect(getPinnedBottomAggregateCellValue({ field: '__row_number__', kind: 'rowNumber' }, valueMap)).toBe('')
    expect(getPinnedBottomAggregateCellValue({ field: '__selection__', kind: 'selection' }, valueMap)).toBe('')
    expect(getPinnedBottomAggregateCellValue({ field: '__group_tree__', kind: 'groupTree' }, valueMap)).toBe('')
    expect(getPinnedBottomAggregateCellValue({ field: 'amount' }, valueMap)).toBe(30)
    expect(getPinnedBottomAggregateCellValue({ field: 'missing' }, valueMap)).toBe('')
    expect(getPinnedBottomAggregateDisplayText({ field: 'name' }, valueMap)).toBe('总计')
    expect(getPinnedBottomAggregateDisplayText({ field: 'amount', aggFunc: 'sum' }, valueMap)).toBe('30')
    expect(getPinnedBottomAggregateDisplayText({ field: 'amount', aggFunc: 'sum', formatter: v => `¥${(Number(v) / 100).toFixed(2)}` }, { amount: 367090 })).toBe('¥3670.90')
    expect(getPinnedBottomAggregateDisplayText({ field: 'amount', aggFunc: 'sum', formatter: v => `¥${(Number(v) / 100).toFixed(2)}` }, { amount: '~367090' })).toBe('~¥3670.90')
    expect(getPinnedBottomAggregateDisplayText({ field: 'missing', aggFunc: 'avg' }, valueMap)).toBe('')
    expect(getPinnedBottomAggregateTooltipText({ field: 'amount', aggFunc: 'sum' }, valueMap)).toBe('计算方式: 求和')
    expect(getPinnedBottomAggregateTooltipText({ field: 'ratio', aggFunc: 'custom', aggFormula: 'amount/count' }, { ratio: 15 })).toBe('计算方式: 自定义 (amount/count)')
  })
})
