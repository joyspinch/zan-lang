import { expect, test, type Page } from '@playwright/test'

const waitForServerRows = async (page: Page) => {
  await page.waitForFunction(() => {
    const api = (window as any).__zanGridApiRef?.value
    return !!api && Array.isArray(api.getRows?.()) && api.getRows().length > 0
  })
}

test.describe('grid api regression', () => {
  test('experimental server compatibility getRows and exportCsv use loaded rows', async ({ page }) => {
    await page.goto('/')
    await page.getByTestId('mode-100k').click()
    await waitForServerRows(page)

    const result = await page.evaluate(() => {
      const api = (window as any).__zanGridApiRef?.value
      const rows = api?.getRows?.() || []
      const csv = api?.exportCsv?.({ filename: 'noop.csv' }) || ''

      return {
        rowCount: rows.length,
        csvLength: csv.length
      }
    })

    expect(result.rowCount).toBeGreaterThan(0)
    expect(result.csvLength).toBeGreaterThan(0)
  })

  test('experimental server compatibility find searches loaded cache', async ({ page }) => {
    await page.goto('/')
    await page.getByTestId('mode-100k').click()
    await waitForServerRows(page)

    const match = await page.evaluate(() => {
      const api = (window as any).__zanGridApiRef?.value
      return api?.find?.('CN') || null
    })

    expect(match).toEqual({
      rowId: 1,
      field: 'country'
    })
  })

  test('experimental server compatibility updateRow updates loaded cache and exposes refresh api', async ({ page }) => {
    await page.goto('/')
    await page.getByTestId('mode-100k').click()
    await waitForServerRows(page)

    const result = await page.evaluate(() => {
      const api = (window as any).__zanGridApiRef?.value
      api?.updateRow?.(1, {
        country: 'JP',
        score: 777
      })

      const updatedRow = (api?.getRows?.() || []).find((row: any) => row?.id === 1)

      return {
        hasRefresh: typeof api?.refreshServerData === 'function',
        updatedCountry: updatedRow?.country,
        updatedScore: updatedRow?.score
      }
    })

    expect(result).toEqual({
      hasRefresh: true,
      updatedCountry: 'JP',
      updatedScore: 777
    })
  })

  test('experimental server compatibility coalesces multiple mutation refreshes into one reload', async ({ page }) => {
    await page.goto('/')
    await page.getByTestId('mode-100k').click()
    await waitForServerRows(page)
    await page.getByTestId('server-demo-reset').click()
    await waitForServerRows(page)

    await page.evaluate(() => {
      const api = (window as any).__zanGridApiRef?.value
      const demo = (window as any).__zanGridDemoState
      demo?.resetServerMetrics?.()

      api?.updateRow?.(1, { country: 'JP' })
      api?.updateRow?.(2, { country: 'DE' })
    })

    await page.waitForFunction(() => {
      const demo = (window as any).__zanGridDemoState
      return demo?.getServerMutationMetrics?.()?.getRowsCalls === 1
    })
    await waitForServerRows(page)

    const result = await page.evaluate(() => {
      const api = (window as any).__zanGridApiRef?.value
      const demo = (window as any).__zanGridDemoState
      const rows = api?.getRows?.() || []
      return {
        getRowsCalls: demo?.getServerMutationMetrics?.()?.getRowsCalls || 0,
        updateCalls: demo?.getServerMutationMetrics?.()?.updateCalls || 0,
        row1: rows.find((row: any) => row?.id === 1)?.country,
        row2: rows.find((row: any) => row?.id === 2)?.country
      }
    })

    expect(result).toEqual({
      getRowsCalls: 1,
      updateCalls: 2,
      row1: 'JP',
      row2: 'DE'
    })
  })

  test('experimental server compatibility setRows replaces loaded cache explicitly', async ({ page }) => {
    await page.goto('/')
    await page.getByTestId('mode-100k').click()
    await waitForServerRows(page)

    const result = await page.evaluate(() => {
      const api = (window as any).__zanGridApiRef?.value
      api?.setRows?.([
        {
          id: 9001,
          name: 'Manual Row',
          country: 'JP',
          createdAt: '2026-01-01',
          status: '启用',
          score: 99,
          total: 109
        }
      ])

      const rows = api?.getRows?.() || []
      return {
        rowCount: rows.length,
        firstRowId: rows[0]?.id,
        firstRowCountry: rows[0]?.country
      }
    })

    expect(result).toEqual({
      rowCount: 1,
      firstRowId: 9001,
      firstRowCountry: 'JP'
    })
  })

  test('experimental server compatibility datasource update hook refreshes loaded first row', async ({ page }) => {
    await page.goto('/')
    await page.getByTestId('mode-100k').click()
    await waitForServerRows(page)
    await page.getByTestId('server-demo-reset').click()
    await page.getByTestId('server-demo-update').click()

    await page.waitForFunction(() => {
      const api = (window as any).__zanGridApiRef?.value
      const row = api?.getRows?.()?.[0]
      return row?.id === 1 && row?.country === 'JP' && row?.score === 888
    })

    const result = await page.evaluate(() => {
      const api = (window as any).__zanGridApiRef?.value
      const row = api?.getRows?.()?.[0]
      return {
        id: row?.id,
        country: row?.country,
        status: row?.status,
        score: row?.score
      }
    })

    expect(result).toEqual({
      id: 1,
      country: 'JP',
      status: '暂停',
      score: 888
    })
  })

  test('experimental server compatibility datasource add and remove hooks update total rows and visible head', async ({ page }) => {
    await page.goto('/')
    await page.getByTestId('mode-100k').click()
    await waitForServerRows(page)
    await page.getByTestId('server-demo-reset').click()

    await expect(page.getByTestId('demo-row-count')).toContainText('100000')
    await page.getByTestId('server-demo-add').click()

    await page.waitForFunction(() => {
      const api = (window as any).__zanGridApiRef?.value
      const row = api?.getRows?.()?.[0]
      return row?.name?.includes('服务端新增') && row?.country === 'CA'
    })
    await expect(page.getByTestId('demo-row-count')).toContainText('100001')

    const afterAdd = await page.evaluate(() => {
      const api = (window as any).__zanGridApiRef?.value
      const row = api?.getRows?.()?.[0]
      return {
        id: row?.id,
        name: row?.name,
        country: row?.country
      }
    })

    expect(afterAdd.name).toContain('服务端新增')
    expect(afterAdd.country).toBe('CA')

    await page.getByTestId('server-demo-remove').click()
    await page.waitForFunction(() => {
      const api = (window as any).__zanGridApiRef?.value
      const row = api?.getRows?.()?.[0]
      return row?.id === 1
    })
    await expect(page.getByTestId('demo-row-count')).toContainText('100000')
  })

  test('client applyTransaction, applyTransactionAsync, and flushAsyncTransactions update rows and DOM', async ({ page }) => {
    await page.goto('/')
    await page.waitForSelector('td[data-row-id][data-field="name"]')

    const initialCount = await page.evaluate(() => {
      const api = (window as any).__zanGridApiRef?.value
      return (api?.getRows?.() || []).length
    })
    expect(initialCount).toBeGreaterThan(2)

    const syncRes = await page.evaluate(() => {
      const api = (window as any).__zanGridApiRef?.value
      const firstRow = api.getRows()[0]
      const res = api.applyTransaction({
        update: [{ ...firstRow, name: 'SyncTx Updated' }],
        add: [{ ...firstRow, id: 999901, name: 'SyncTx Added' }],
        addIndex: 0
      })
      return {
        added: res.add.length,
        updated: res.update.length,
        headName: api.getRows()[0]?.name
      }
    })
    expect(syncRes).toEqual({ added: 1, updated: 1, headName: 'SyncTx Added' })
    await expect(page.locator('td[data-row-id="999901"][data-field="name"]')).toContainText('SyncTx Added')

    const asyncRes = await page.evaluate(() => {
      const api = (window as any).__zanGridApiRef?.value
      api.applyTransactionAsync({
        update: [{ id: 999901, name: 'AsyncTx Flushed' }]
      })
      api.applyTransactionAsync({
        remove: [999901]
      })
      const flushed = api.flushAsyncTransactions()
      return {
        updated: flushed.update.length,
        removed: flushed.remove.length,
        stillExists: api.getRows().some((r: any) => r.id === 999901)
      }
    })
    expect(asyncRes).toEqual({ updated: 1, removed: 1, stillExists: false })
    await expect(page.locator('td[data-row-id="999901"]')).toHaveCount(0)
  })

  test('flashCells highlights target cells in DOM and clears automatically', async ({ page }) => {
    await page.goto('/')
    await page.waitForSelector('td[data-row-id][data-field="name"]')

    const targetRowId = await page.evaluate(() => {
      const api = (window as any).__zanGridApiRef?.value
      const firstId = api.getRows()[0]?.id
      api.flashCells({
        rowIds: [firstId],
        columns: ['name'],
        flashDuration: 200,
        fadeDuration: 150
      })
      return String(firstId)
    })

    const targetCell = page.locator(`td[data-row-id="${targetRowId}"][data-field="name"]`)
    await expect(targetCell).toHaveClass(/is-cell-flashing/)
    await expect(targetCell).not.toHaveClass(/is-cell-flashing/, { timeout: 2000 })
  })

  test('multi-range selection API adds, reads, highlights, and clears cell ranges', async ({ page }) => {
    await page.goto('/')
    await page.waitForSelector('td[data-row-id][data-field="name"]')

    const rangeCount = await page.evaluate(() => {
      const api = (window as any).__zanGridApiRef?.value
      api.clearRangeSelection()
      api.addCellRange({ startRowIndex: 0, endRowIndex: 0, startField: 'name', endField: 'name' })
      api.addCellRange({ startRowIndex: 1, endRowIndex: 1, startField: 'score', endField: 'score' })
      return api.getCellRanges().length
    })
    expect(rangeCount).toBe(2)
    await expect(page.locator('td.is-range-selected')).toHaveCount(2)

    const clearedCount = await page.evaluate(() => {
      const api = (window as any).__zanGridApiRef?.value
      api.clearRangeSelection()
      return api.getCellRanges().length
    })
    expect(clearedCount).toBe(0)
    await expect(page.locator('td.is-range-selected')).toHaveCount(0)
  })

  test('WAI-ARIA grid roles and keyboard navigation move active cell and extend range', async ({ page }) => {
    await page.goto('/')
    await page.waitForSelector('td[role="gridcell"][data-field="name"]')

    const gridEl = page.locator('[role="grid"]').first()
    await expect(gridEl).toBeVisible()

    // WAI-ARIA Roving Tabindex invariant: exactly one gridcell holds tabindex="0"
    await expect(gridEl.locator('td[role="gridcell"][tabindex="0"]')).toHaveCount(1)

    const firstCell = page.locator('tbody tr[role="row"] td[role="gridcell"][data-field="name"]').first()
    await firstCell.click()
    await expect(firstCell).toHaveClass(/is-cell-selected/)
    await expect(firstCell).toHaveAttribute('tabindex', '0')
    await expect(gridEl.locator('td[role="gridcell"][tabindex="0"]')).toHaveCount(1)

    await page.keyboard.press('ArrowDown')
    const secondCell = page.locator('tbody tr[role="row"] td[role="gridcell"][data-field="name"]').nth(1)
    await expect(secondCell).toHaveClass(/is-cell-selected/)
    await expect(secondCell).toHaveAttribute('tabindex', '0')
    await expect(firstCell).toHaveAttribute('tabindex', '-1')
    await expect(secondCell).toBeFocused()

    await page.keyboard.press('ArrowRight')
    const rightCell = page.locator('tbody tr[role="row"]').nth(1).locator('td.is-cell-selected')
    await expect(rightCell).toHaveCount(1)
    await expect(rightCell).toHaveAttribute('tabindex', '0')
    await expect(rightCell).toBeFocused()
    const movedField = await rightCell.getAttribute('data-field')
    expect(movedField).not.toBe('name')

    // Escape out of inline edit restores DOM focus to the gridcell
    await page.keyboard.press('F2')
    await page.keyboard.press('Escape')
    await expect(rightCell).toBeFocused()
    await expect(gridEl.locator('td[role="gridcell"][tabindex="0"]')).toHaveCount(1)

    await page.keyboard.press('Shift+ArrowDown')
    await expect(page.locator('td.is-range-selected')).toHaveCount(2)
  })

  test('header and body columns stay pixel-aligned with long cell text and vertical scroll spacers', async ({ page }) => {
    await page.goto('/')
    await page.waitForSelector('td[role="gridcell"][data-field="name"]')

    // Inject an extra-long unbroken string into a visible column (like a fully-qualified class name)
    await page.evaluate(() => {
      const api = (window as any).__zanGridApiRef?.value
      const rows = api.getRows()
      if (rows.length > 1) {
        api.applyTransaction({
          update: [{ ...rows[1], name: 'Zan.Web.Admin.Wiki.WikiController.SuperLongUnbrokenActionIdentifier' }]
        })
      }
    })

    const assertVisibleColumnsAligned = async () => {
      const mismatches = await page.evaluate(() => {
        const grid = document.querySelector('.zan-grid')
        if (!grid) return ['missing grid']
        const headers = Array.from(
          grid.querySelectorAll<HTMLTableCellElement>('.zan-grid-header-viewport th.zan-grid-header-main-cell[data-field]')
        )
        const firstBodyRow = grid.querySelector<HTMLTableRowElement>(
          '.zan-grid-body tbody tr:not(.zan-grid-virtual-spacer)'
        )
        if (!firstBodyRow) return ['missing body row']

        const errors: string[] = []
        for (const th of headers) {
          const field = th.getAttribute('data-field')
          if (!field) continue
          const td = firstBodyRow.querySelector<HTMLTableCellElement>(`td[data-field="${CSS.escape(field)}"]`)
          if (!td) continue
          const thRect = th.getBoundingClientRect()
          const tdRect = td.getBoundingClientRect()
          if (thRect.width === 0 || tdRect.width === 0) continue
          const dx = Math.abs(thRect.left - tdRect.left)
          const dw = Math.abs(thRect.width - tdRect.width)
          if (dx > 1 || dw > 1) {
            errors.push(`${field}: th(${thRect.left.toFixed(1)},${thRect.width.toFixed(1)}) vs td(${tdRect.left.toFixed(1)},${tdRect.width.toFixed(1)})`)
          }
        }
        return errors
      })
      expect(mismatches).toEqual([])
    }

    await assertVisibleColumnsAligned()

    // Scroll vertically so virtual top spacer row (<tr class="zan-grid-virtual-spacer">) is active
    const body = page.locator('.zan-grid-body').first()
    await body.evaluate((el) => {
      el.scrollTop = 1800
      el.dispatchEvent(new Event('scroll'))
    })
    await page.waitForTimeout(160)
    await assertVisibleColumnsAligned()
  })
})
