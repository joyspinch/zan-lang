import { describe, expect, it } from 'vitest'
import {
  buildGridColumnLayout,
  buildGridColumnWindow,
  getGridColumnScrollLeft,
  buildGridColumnStyle,
  createGridDetailToggleColumn,
  createGridGroupTreeColumn,
  createGridRowNumberColumn,
  createGridSelectionColumn,
  createGridTreeToggleColumn,
  buildGridHeaderGroupCellStyle,
  buildGridRenderColumnStyle,
  buildGridSpacerColumnStyle,
  buildGridVisibleColumns,
  partitionGridColumns,
  estimateGridTextPixelWidth,
  getGridAutoFillColumnExtraWidth,
  getGridAutoFillColumnField,
  getGridBaseTotalTableWidth,
  getGridColumnBaseWidth,
  getGridColumnVirtualRange,
  getGridRowNumberWidthBaseCount,
  getGridRowNumberColumnWidth,
  getGridRenderColumnWidth,
  getGridVisibleDataColumns,
  measureGridAutoColumnWidth,
  normalizeGridColumnWidth,
  updateGridAutoColumnWidths,
  updateGridColumnWidth
} from './columnSizing'
import type { ColumnDef } from '../types'

const columns: ColumnDef[] = [
  { field: 'select', kind: 'selection' },
  { field: 'name', width: 100, pinned: 'left' },
  { field: 'age', width: 80 },
  { field: 'amount', width: 120 },
  { field: 'status', width: 90 },
  { field: 'actions', width: 70, pinned: 'right' }
]

const getWidth = (column: ColumnDef) => Number(column.width || 50)

describe('column sizing', () => {
  it('resolves base widths by column kind', () => {
    expect(getGridColumnBaseWidth({ field: '__select', kind: 'selection' })).toBe(50)
    expect(getGridColumnBaseWidth({ field: '__tree', kind: 'treeToggle' })).toBe(50)
    expect(getGridColumnBaseWidth({ field: '__row', kind: 'rowNumber' }, 72)).toBe(72)
    expect(getGridColumnBaseWidth({ field: '__row', kind: 'rowNumber', width: 20 }, 72)).toBe(44)
    expect(getGridColumnBaseWidth({ field: 'name', width: 40 })).toBe(80)
    expect(getGridColumnBaseWidth({ field: 'name', width: 140 })).toBe(140)
    expect(getGridColumnBaseWidth({ field: 'name' })).toBe(120)
  })

  it('builds structural columns from feature flags', () => {
    expect(getGridRowNumberColumnWidth(1)).toBe(44)
    expect(getGridRowNumberColumnWidth(1000)).toBe(60)
    expect(getGridRowNumberColumnWidth(1, { showDragHandle: true })).toBe(62)
    expect(getGridRowNumberColumnWidth(1000, { showDragHandle: true })).toBe(86)
    expect(createGridRowNumberColumn(false, 52)).toBeNull()
    expect(createGridRowNumberColumn(true, 52)).toEqual({
      field: '__row_number__',
      header: '#',
      kind: 'rowNumber',
      width: 52,
      pinned: 'left',
      sortable: false,
      filterable: false,
      editable: false
    })
    expect(createGridTreeToggleColumn(true)).toMatchObject({
      field: '__tree_toggle__',
      kind: 'treeToggle',
      width: 52,
      pinned: 'left',
      sortable: false,
      filterable: false,
      editable: false
    })
    expect(createGridDetailToggleColumn(true)).toMatchObject({
      field: '__detail_toggle__',
      kind: 'detailToggle',
      width: 52
    })
    expect(createGridSelectionColumn('single')).toBeNull()
    expect(createGridSelectionColumn(true)).toMatchObject({
      field: '__selection__',
      kind: 'selection',
      width: 50,
      pinned: 'left'
    })
  })

  it('builds group tree column from the source column without renderer/editor hooks', () => {
    const renderer = {} as any
    const editor = {} as any
    const formatter = () => 'formatted'
    const sourceColumn: ColumnDef = {
      field: 'country',
      header: '国家',
      filterable: false,
      sortable: true,
      editable: true,
      cellRenderer: renderer,
      cellEditor: editor,
      formatter
    }

    expect(createGridGroupTreeColumn({
      activeGroupTreeField: 'country',
      sourceColumn,
      pivotMode: false
    })).toEqual({
      ...sourceColumn,
      field: '__group_tree__:country',
      header: '国家',
      kind: 'groupTree',
      pinned: 'left',
      sortable: false,
      filterable: false,
      editable: false,
      cellRenderer: undefined,
      cellEditor: undefined,
      formatter: undefined
    })
    expect(createGridGroupTreeColumn({
      activeGroupTreeField: 'country',
      sourceColumn,
      pivotMode: true
    })).toBeNull()
    expect(createGridGroupTreeColumn({
      activeGroupTreeField: '',
      sourceColumn,
      pivotMode: false
    })).toBeNull()
  })

  it('resolves visible data columns, row-number base count, total width and column virtualization', () => {
    expect(getGridVisibleDataColumns(false, [{ field: 'pivot' }], [
      { field: 'name' },
      { field: 'hidden', hide: true }
    ])).toEqual([{ field: 'name' }])
    expect(getGridVisibleDataColumns(true, [
      { field: 'pivot' },
      { field: 'hiddenPivot', hide: true }
    ], [{ field: 'name' }])).toEqual([{ field: 'pivot' }])

    expect(getGridRowNumberWidthBaseCount({
      rowModelType: 'server',
      serverRowCount: 12,
      rows: [{ synthetic: true }]
    })).toBe(12)
    expect(getGridRowNumberWidthBaseCount({
      rowModelType: 'client',
      rows: [{ id: 1 }, { synthetic: true }],
      isExcludedRow: row => !!row.synthetic
    })).toBe(1)

    expect(getGridBaseTotalTableWidth([
      { field: 'name', width: 100 },
      { field: 'amount', width: 120 }
    ], column => Number(column.width || 0))).toBe(220)
  })

  it('normalizes and updates column widths immutably', () => {
    expect(normalizeGridColumnWidth(70.4)).toBe(70)
    expect(normalizeGridColumnWidth(59.5)).toBe(60)
    expect(normalizeGridColumnWidth(Number.NaN, 80)).toBe(80)

    const source: ColumnDef[] = [
      { field: 'name', width: 100 },
      { field: 'amount', width: 120 }
    ]

    const same = updateGridColumnWidth({
      columns: source,
      field: 'missing',
      width: 140,
      getColumnWidth: column => Number(column.width || 120)
    })
    expect(same).toBe(source)

    const unchanged = updateGridColumnWidth({
      columns: source,
      field: 'name',
      width: 100,
      getColumnWidth: column => Number(column.width || 120)
    })
    expect(unchanged).toBe(source)

    expect(updateGridColumnWidth({
      columns: source,
      field: 'name',
      width: 42,
      getColumnWidth: column => Number(column.width || 120)
    })).toEqual([
      { field: 'name', width: 60 },
      { field: 'amount', width: 120 }
    ])
    expect(source).toEqual([
      { field: 'name', width: 100 },
      { field: 'amount', width: 120 }
    ])
  })

  it('updates measured auto column widths from a caller-provided measurer', () => {
    const source: ColumnDef[] = [
      { field: 'name', width: 100 },
      { field: 'amount', width: 120 }
    ]
    const measure = (column: ColumnDef) => column.field === 'name' ? 160 : 180

    const single = updateGridAutoColumnWidths(source, measure, 'name')
    expect(single[1]).toBe(source[1])
    expect(updateGridAutoColumnWidths(single, measure, 'name')).toBe(single)
    expect(updateGridAutoColumnWidths(source, getWidth)).toBe(source)
    expect(single).toEqual([
      { field: 'name', width: 160 },
      { field: 'amount', width: 120 }
    ])
    expect(updateGridAutoColumnWidths(source, measure)).toEqual([
      { field: 'name', width: 160 },
      { field: 'amount', width: 180 }
    ])
    expect(source).toEqual([
      { field: 'name', width: 100 },
      { field: 'amount', width: 120 }
    ])
  })

  it('selects the last non-structural center column for autofill', () => {
    expect(getGridAutoFillColumnField([
      { field: '__select', kind: 'selection' },
      { field: 'name' },
      { field: 'amount' }
    ])).toBe('amount')
    expect(getGridAutoFillColumnField([
      { field: '__select', kind: 'selection' },
      { field: '__tree', kind: 'treeToggle' }
    ])).toBe('__tree')
    expect(getGridAutoFillColumnField([])).toBe('')
  })

  it('computes autofill extra width and final render width', () => {
    expect(getGridAutoFillColumnExtraWidth('', 500, 300)).toBe(0)
    expect(getGridAutoFillColumnExtraWidth('name', 0, 300)).toBe(0)
    expect(getGridAutoFillColumnExtraWidth('name', 500, 300)).toBe(200)
    expect(getGridAutoFillColumnExtraWidth('name', 300, 500)).toBe(0)
    expect(getGridRenderColumnWidth({ field: 'name' }, 120, 'name', 80)).toBe(200)
    expect(getGridRenderColumnWidth({ field: 'amount' }, 120, 'name', 80)).toBe(120)
  })

  it('estimates text width with wider non-ascii characters', () => {
    expect(estimateGridTextPixelWidth('abc')).toBe(24)
    expect(estimateGridTextPixelWidth('中a')).toBe(22)
  })

  it('measures auto column width from header and formatted rows', () => {
    const width = measureGridAutoColumnWidth({
      column: { field: 'name', header: '姓名' },
      rows: [
        { name: 'A' },
        { name: 'LongValue' },
        { name: 'should-be-skipped', synthetic: true },
        { name: null }
      ],
      formatCell: row => row.name,
      isExcludedRow: row => !!row.synthetic
    })

    expect(width).toBe(124)
  })

  it('stops at the sample limit after exclusions, including blank formatted cells', () => {
    let visited = 0
    const input = {
      column: { field: 'value' },
      rows: Array.from({ length: 100000 }, (_, index) => index),
      isExcludedRow: (row: number) => { visited += 1; return row % 10 === 0 },
      formatCell: (row: number) => row === 1 ? null : String(row)
    }
    measureGridAutoColumnWidth({ ...input, sampleSize: 0 })
    expect(visited).toBe(0)
    measureGridAutoColumnWidth(input)
    expect(visited).toBe(45)
  })

  it('limits auto column width by sample size and min max bounds', () => {
    const column: ColumnDef = { field: 'name', header: 'Name' }
    const rows = [
      { name: 'short' },
      { name: 'this-value-is-long-but-outside-the-sample' }
    ]
    const formatCell = (row: any) => row.name

    expect(measureGridAutoColumnWidth({
      column,
      rows,
      formatCell,
      sampleSize: 1,
      minWidth: 90,
      maxWidth: 300,
      padding: 20
    })).toBe(90)

    expect(measureGridAutoColumnWidth({
      column,
      rows,
      formatCell,
      minWidth: 90,
      maxWidth: 120,
      padding: 20
    })).toBe(120)
  })

  it('leaves pinned cell colors and outlines to the active CSS state', () => {
    for (const pinned of ['left', 'right'] as const) {
      const cell = buildGridColumnStyle({ column: { field: 'name', pinned }, width: 90 })
      expect(cell.backgroundColor).toBeUndefined()
      expect(cell.background).toBeUndefined()
      expect(cell.boxShadow).toBeUndefined()
    }
  })

  it('builds pinned column styles for header, cell and footer sections', () => {
    const leftOffsets = new Map([['name', 40]])
    const rightOffsets = new Map([['amount', 20]])

    expect(buildGridColumnStyle({
      column: { field: 'name', width: 120, pinned: 'left' },
      width: 120,
      section: 'headerMain',
      pinnedLeftOffsetMap: leftOffsets
    })).toMatchObject({
      width: '120px',
      position: 'sticky',
      left: '40px',
      top: '0px',
      zIndex: 94,
      background: 'var(--zan-grid-header-bg, #fafafa)',
      borderBottom: '1px solid var(--zan-grid-header-divider, #e5e7eb)'
    })

    expect(buildGridColumnStyle({
      column: { field: 'amount', width: 90, pinned: 'right' },
      width: 90,
      section: 'cell',
      pinnedRightOffsetMap: rightOffsets
    })).toMatchObject({
      width: '90px',
      position: 'sticky',
      right: '20px',
      zIndex: 20,
      '--zan-grid-pinned-divider': '-1px 0 0 var(--zan-grid-header-divider, #e5e7eb)'
    })

    expect(buildGridColumnStyle({
      column: { field: 'amount', width: 90 },
      width: 90,
      section: 'footer'
    })).toMatchObject({
      position: 'sticky',
      bottom: '0px',
      zIndex: 64,
      fontWeight: 600
    })
  })

  it('builds header group and spacer styles', () => {
    const leftOffsets = new Map([['name', 40]])
    const groupStyle = buildGridHeaderGroupCellStyle({
      width: 200,
      pinned: 'left',
      firstField: 'name',
      lastField: 'amount',
      pinnedLeftOffsetMap: leftOffsets
    })
    expect(groupStyle).toMatchObject({
      width: '200px',
      position: 'sticky',
      left: '40px',
      zIndex: 88,
      boxShadow: '1px 0 0 var(--zan-grid-header-divider, #e5e7eb)'
    })

    expect(buildGridHeaderGroupCellStyle({
      width: 80,
      isSpacer: true
    })).toMatchObject({
      width: '80px',
      pointerEvents: 'none'
    })

    expect(buildGridSpacerColumnStyle(60, 'headerFilter')).toMatchObject({
      width: '60px',
      position: 'relative',
      zIndex: 42,
      background: 'var(--zan-grid-header-bg, #fafafa)'
    })
  })

  it('builds render column styles for real and spacer columns', () => {
    expect(buildGridRenderColumnStyle({
      item: { key: 'name', column: { field: 'name', pinned: 'left' }, width: 120 },
      section: 'cell',
      pinnedLeftOffsetMap: new Map([['name', 30]])
    })).toMatchObject({
      width: '120px',
      position: 'sticky',
      left: '30px'
    })

    expect(buildGridRenderColumnStyle({
      item: { key: '__spacer__', column: null, width: 70 },
      section: 'footer'
    })).toMatchObject({
      width: '70px',
      position: 'sticky',
      bottom: '0px',
      zIndex: 62
    })
  })

  it('builds visible columns with structural columns and hides the grouped source field', () => {
    expect(buildGridVisibleColumns({
      selectionColumn: { field: '__select', kind: 'selection' },
      rowNumberColumn: { field: '__row', kind: 'rowNumber' },
      groupTreeColumn: { field: 'country', kind: 'groupTree' },
      dataColumns: [
        { field: 'country' },
        { field: 'amount' }
      ],
      activeGroupTreeField: 'country'
    }).map(column => column.field)).toEqual(['__row', '__select', 'country', 'amount'])
  })

  it('keeps row number first and selection second among left structural columns', () => {
    expect(buildGridVisibleColumns({
      rowNumberColumn: { field: '__row', kind: 'rowNumber', pinned: 'left' },
      selectionColumn: { field: '__select', kind: 'selection', pinned: 'left' },
      treeToggleColumn: { field: '__tree', kind: 'treeToggle', pinned: 'left' },
      detailToggleColumn: { field: '__detail', kind: 'detailToggle', pinned: 'left' },
      groupTreeColumn: { field: 'group', kind: 'groupTree', pinned: 'left' },
      dataColumns: [{ field: 'name' }],
      activeGroupTreeField: ''
    }).map(column => column.field)).toEqual(['__row', '__select', '__tree', '__detail', 'group', 'name'])
  })

  it('builds prefix widths, virtual ranges and render spacer columns', () => {
    const layout = buildGridColumnLayout(partitionGridColumns(columns.slice(1)), 260, getWidth)
    const prefix = layout.centerPrefixWidths
    expect(prefix).toEqual([0, 80, 200, 290])

    const range = getGridColumnVirtualRange(3, prefix, 100, 90, 20, true)
    expect(range).toEqual({
      visibleStartIndex: 1,
      visibleEndIndex: 3,
      viewportStartIndex: 1,
      viewportEndIndex: 2,
      paddingLeft: 80,
      paddingRight: 0
    })

    const { virtualRenderColumns: virtualColumns } = buildGridColumnWindow(layout, 100, 20, true)
    expect(virtualColumns.map(item => ({
      key: item.key,
      field: item.column?.field || null,
      width: item.width
    }))).toEqual([
      { key: 'name', field: 'name', width: 100 },
      { key: '__center_left_spacer__', field: null, width: 80 },
      { key: 'amount', field: 'amount', width: 120 },
      { key: 'status', field: 'status', width: 90 },
      { key: 'actions', field: 'actions', width: 70 }
    ])
  })

  it('measures each column once and reuses the mounted items until a column boundary changes', () => {
    let measures = 0
    const partition = partitionGridColumns([...columns.slice(1), { field: 'tail', width: 30, pinned: 'right' }])
    const layout = buildGridColumnLayout(partition, 270, col => { measures++; return getWidth(col) })
    expect([...layout.pinnedLeftOffsetMap]).toEqual([['name', 0]])
    expect([...layout.pinnedRightOffsetMap]).toEqual([['tail', 0], ['actions', 30]])
    expect(layout.centerViewportWidth).toBe(70)
    expect(layout.estimatedTotalTableWidth).toBe(490)
    const first = buildGridColumnWindow(layout, 100, 20, true)
    expect([...first.centerViewportColumnFieldSet]).toEqual(['amount'])
    expect(first.virtualRenderColumns.map(item => item.key)).toEqual([
      'name', '__center_left_spacer__', 'amount', '__center_right_spacer__', 'actions', 'tail'
    ])
    expect(buildGridColumnWindow(layout, 105, 20, true, first)).toBe(first)
    const buffered = buildGridColumnWindow(layout, 125, 20, true, first)
    expect(buffered.centerViewportColumnFieldSet).toBe(first.centerViewportColumnFieldSet)
    expect(buffered.virtualRenderColumns).not.toBe(first.virtualRenderColumns)
    const scrolled = buildGridColumnWindow(layout, 131, 20, true, buffered)
    expect(scrolled.virtualRenderColumns).toBe(buffered.virtualRenderColumns)
    expect([...scrolled.centerViewportColumnFieldSet]).toEqual(['amount', 'status'])
    expect(measures).toBe(6)
    const resized = buildGridColumnLayout(partition, 270, getWidth)
    expect(buildGridColumnWindow(resized, 100, 20, true, first)).not.toBe(first)
  })

  it('clips stale offsets and exactly aligned boundaries without empty or extra columns', () => {
    const prefix = [0, 80, 200, 290]
    expect(getGridColumnVirtualRange(3, prefix, 80, 120, 0, true)).toEqual({
      visibleStartIndex: 1, visibleEndIndex: 2, viewportStartIndex: 1, viewportEndIndex: 2,
      paddingLeft: 80, paddingRight: 90
    })
    expect(getGridColumnVirtualRange(3, prefix, 5000, 90, 0, true)).toMatchObject({
      visibleStartIndex: 2, visibleEndIndex: 3, paddingLeft: 200, paddingRight: 0
    })
    expect(getGridColumnVirtualRange(0, [0], 90, 100, 0, true).visibleEndIndex).toBe(0)
    expect(getGridColumnVirtualRange(3, prefix, 80, 120, 0, false).visibleEndIndex).toBe(3)
  })

  it('keeps pinned columns stationary and reveals the entire target whenever it fits', () => {
    const layout = buildGridColumnLayout(partitionGridColumns(columns.slice(1)), 310, getWidth)
    expect(getGridColumnScrollLeft(layout, 0, 55)).toBe(55)
    expect(getGridColumnScrollLeft(layout, 4, 55)).toBe(55)
    expect(getGridColumnScrollLeft(layout, 1, 55)).toBe(0)
    expect(getGridColumnScrollLeft(layout, 2, 55)).toBe(60)
    expect(getGridColumnScrollLeft(layout, 3, 60)).toBe(150)
    const narrow = buildGridColumnLayout(partitionGridColumns(columns.slice(1)), 240, getWidth)
    expect(getGridColumnScrollLeft(narrow, 2, 10)).toBe(80)
  })
})
