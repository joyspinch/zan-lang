import { multiSortRows } from '../pipeline/sort'
import type { ColumnDef, SortModelItem } from '../types'

interface SortWorkerRequest {
  token: number
  rows: any[]
  sortModel: SortModelItem[]
  columns: ColumnDef[]
}

interface SortWorkerResponse {
  token: number
  indices: number[]
}

self.onmessage = (event: MessageEvent<SortWorkerRequest>) => {
  const payload = event.data
  if (!payload || !Array.isArray(payload.rows) || !Array.isArray(payload.columns)) {
    return
  }

  const rowsWithIndex = payload.rows.map((row, index) => ({
    __sourceIndex: index,
    ...row
  }))

  const sorted = (payload.sortModel && payload.sortModel.length > 0)
    ? multiSortRows(rowsWithIndex, payload.sortModel, payload.columns)
    : rowsWithIndex

  const indices = sorted
    .map((item) => Number(item?.__sourceIndex))
    .filter(index => Number.isInteger(index) && index >= 0)

  const response: SortWorkerResponse = {
    token: payload.token,
    indices
  }

  self.postMessage(response)
}
