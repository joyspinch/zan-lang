import { computed, type ComputedRef } from 'vue'
import {
  buildVisibleCellSpanMap,
  getCellSpanMapKey,
  type CellSpanColumnItem,
  type CellSpanRowItem,
  type ResolvedCellSpan
} from '../cells/cell-span'

export interface UseGridCellSpansOptions {
  renderRows: ComputedRef<CellSpanRowItem[]>
  virtualRenderColumns: ComputedRef<CellSpanColumnItem[]>
  isSpannableRow: (row: any) => boolean
}

export function useGridCellSpans(options: UseGridCellSpansOptions) {
  const cellSpanMap = computed<Map<string, ResolvedCellSpan> | null>(() => {
    return buildVisibleCellSpanMap(options.renderRows.value, options.virtualRenderColumns.value, {
      isSpannableRow: options.isSpannableRow
    })
  })

  const getCellSpan = (rowKey: string, field: string): ResolvedCellSpan | undefined => {
    const map = cellSpanMap.value
    if (!map) {
      return undefined
    }
    return map.get(getCellSpanMapKey(rowKey, field))
  }

  const isCellSpanHidden = (rowKey: string, field: string): boolean => {
    const span = getCellSpan(rowKey, field)
    return !!span?.hidden
  }

  const getCellColSpan = (rowKey: string, field: string): number | undefined => {
    const span = getCellSpan(rowKey, field)
    return span && span.colSpan > 1 ? span.colSpan : undefined
  }

  const getCellRowSpan = (rowKey: string, field: string): number | undefined => {
    const span = getCellSpan(rowKey, field)
    return span && span.rowSpan > 1 ? span.rowSpan : undefined
  }

  return {
    cellSpanMap,
    getCellSpan,
    isCellSpanHidden,
    getCellColSpan,
    getCellRowSpan
  }
}
