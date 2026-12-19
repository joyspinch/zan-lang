import { expect, test } from '@playwright/test'

const getNumericPx = async (locator: ReturnType<import('@playwright/test').Page['locator']>) => {
  const text = await locator.evaluate((node) => {
    const style = window.getComputedStyle(node as Element)
    return style.height
  })
  return Number.parseFloat(String(text).replace('px', ''))
}

const getPaddingRightPx = async (locator: import('@playwright/test').Locator) => {
  return locator.evaluate((node) => {
    const style = window.getComputedStyle(node as Element)
    return Number.parseFloat(String(style.paddingRight || '0').replace('px', ''))
  })
}

const expectNumberInputFlushRight = async (locator: import('@playwright/test').Locator) => {
  await expect(locator).toBeVisible()
  expect(await getPaddingRightPx(locator)).toBeLessThanOrEqual(1)
}

const getMainGrid = (page: import('@playwright/test').Page) => {
  return page.locator('.zan-grid').first()
}

const readMainGridLeafColumnTexts = async (
  page: import('@playwright/test').Page,
  field: string
) => {
  return getMainGrid(page)
    .locator('tbody tr:not(.zan-grid-virtual-spacer)')
    .evaluateAll((rows, targetField) => {
      return rows
        .filter((row) => {
          const nameCell = row.querySelector('td[data-field="name"] .zan-grid-cell-content')
          return !!nameCell && (nameCell.textContent || '').trim().length > 0
        })
        .map((row) => {
          const cell = row.querySelector(`td[data-field="${targetField}"] .zan-grid-cell-content`)
          return (cell?.textContent || '').trim()
        })
        .filter(text => text.length > 0)
    }, field)
}

const readMainGridLeafNumericColumnValues = async (
  page: import('@playwright/test').Page,
  field: string
) => {
  const texts = await readMainGridLeafColumnTexts(page, field)
  return texts
    .map(text => Number(text))
    .filter(value => Number.isFinite(value))
}

const switchHeaderMenuTab = async (
  page: import('@playwright/test').Page,
  tab: 'filter' | 'aggregate' | 'actions'
) => {
  await page.getByTestId(`header-menu-tab-${tab}`).click()
}

const openFullHeaderMenu = async (header: ReturnType<import('@playwright/test').Page['locator']>) => {
  await header.locator('.zan-grid-header-menu-trigger').click()
}

const openHeaderActionMenu = async (header: ReturnType<import('@playwright/test').Page['locator']>) => {
  await header.click({ button: 'right' })
}

const setDemoRowGroupFields = async (page: import('@playwright/test').Page, fields: string[]) => {
  await expect
    .poll(async () => {
      return page.evaluate(() => {
        return typeof (window as any).__zanGridApiRef?.value?.setRowGroupFields === 'function'
      })
    }, {
      timeout: 5000,
      intervals: [100, 150, 250]
    })
    .toBeTruthy()

  await page.evaluate((nextFields) => {
    ;(window as any).__zanGridApiRef.value.setRowGroupFields(nextFields)
  }, fields)
}

const setDemoSortModel = async (
  page: import('@playwright/test').Page,
  model: Array<{ field: string; sort: 'asc' | 'desc' }>
) => {
  await expect
    .poll(async () => {
      return page.evaluate(() => {
        return typeof (window as any).__zanGridApiRef?.value?.setSortModel === 'function'
      })
    }, {
      timeout: 5000,
      intervals: [100, 150, 250]
    })
    .toBeTruthy()

  await page.evaluate((nextModel) => {
    ;(window as any).__zanGridApiRef.value.setSortModel(nextModel)
  }, model)
}

const dragRange = async (
  page: import('@playwright/test').Page,
  start: ReturnType<import('@playwright/test').Page['locator']>,
  end: ReturnType<import('@playwright/test').Page['locator']>
) => {
  const startBox = await start.boundingBox()
  const endBox = await end.boundingBox()
  expect(startBox).toBeTruthy()
  expect(endBox).toBeTruthy()

  await page.mouse.move(
    (startBox?.x || 0) + (startBox?.width || 0) / 2,
    (startBox?.y || 0) + (startBox?.height || 0) / 2
  )
  await page.mouse.down()
  await page.mouse.move(
    (endBox?.x || 0) + (endBox?.width || 0) / 2,
    (endBox?.y || 0) + (endBox?.height || 0) / 2,
    { steps: 12 }
  )
  await page.mouse.up()
}

test.describe('grid ui regression', () => {
  test.beforeEach(async ({ page }) => {
    page.on('pageerror', (error) => {
      const message = String(error?.message || error)
      if (message.includes('Maximum recursive updates exceeded')) {
        throw error
      }
    })

    page.on('console', (msg) => {
      if (msg.type() === 'error' && msg.text().includes('Maximum recursive updates exceeded')) {
        throw new Error(msg.text())
      }
    })
  })

  test('client row drag sort reorders local rows and hides handle when sorted', async ({ page }) => {
    await page.goto('/')

    await page.getByTestId('mode-3k').click()
    await expect(page.locator('.demo-stats span').first()).toContainText('3000', { timeout: 120000 })

    await setDemoRowGroupFields(page, [])
    await setDemoSortModel(page, [])

    const firstRow = page.locator('tbody tr:not(.zan-grid-virtual-spacer)').nth(0)
    const secondRow = page.locator('tbody tr:not(.zan-grid-virtual-spacer)').nth(1)
    const firstNameCell = firstRow.locator('td[data-field=\"name\"]').first()
    const secondNameCell = secondRow.locator('td[data-field=\"name\"]').first()
    const firstHandle = firstRow.getByTestId('row-drag-handle')

    await expect(firstHandle).toBeVisible()

    const visibleOrderBefore = await page.locator('tbody tr:not(.zan-grid-virtual-spacer) td[data-field=\"name\"] .zan-grid-cell-content').evaluateAll((nodes) => {
      return nodes.slice(0, 2).map(node => node.textContent?.trim() || '')
    })
    expect(visibleOrderBefore).toHaveLength(2)
    expect(visibleOrderBefore[0]).not.toBe('')
    expect(visibleOrderBefore[1]).not.toBe('')

    const rowIdsBefore = await page.evaluate(() => {
      const rows = (window as any).__zanGridApiRef?.value?.getRows?.() || []
      return rows.slice(0, 2).map((row: any) => row?.id)
    })
    expect(rowIdsBefore).toHaveLength(2)

    const handleBox = await firstHandle.boundingBox()
    const secondRowBox = await secondRow.boundingBox()
    expect(handleBox).toBeTruthy()
    expect(secondRowBox).toBeTruthy()

    await page.mouse.move(
      (handleBox?.x || 0) + (handleBox?.width || 0) / 2,
      (handleBox?.y || 0) + (handleBox?.height || 0) / 2
    )
    await page.mouse.down()
    await page.mouse.move(
      (secondRowBox?.x || 0) + (secondRowBox?.width || 0) / 2,
      (secondRowBox?.y || 0) + (secondRowBox?.height || 0) * 0.8,
      { steps: 12 }
    )
    await page.mouse.up()

    await expect.poll(async () => {
      return page.evaluate(() => {
        const rows = (window as any).__zanGridApiRef?.value?.getRows?.() || []
        return rows.slice(0, 2).map((row: any) => row?.id)
      })
    }).toEqual([rowIdsBefore[1], rowIdsBefore[0]])

    await expect.poll(async () => {
      return page.locator('tbody tr:not(.zan-grid-virtual-spacer) td[data-field=\"name\"] .zan-grid-cell-content').evaluateAll((nodes) => {
        return nodes.slice(0, 2).map(node => node.textContent?.trim() || '')
      })
    }).toEqual([visibleOrderBefore[1], visibleOrderBefore[0]])

    await setDemoSortModel(page, [{ field: 'id', sort: 'desc' }])
    await expect(page.getByTestId('row-drag-handle')).toHaveCount(0)
  })

  test('header stays sticky and filter row visible on vertical scroll', async ({ page }) => {
    await page.goto('/')

    const body = page.locator('.zan-grid-body').first()
    const headerMain = page.locator('.zan-grid-header-main-cell').first()
    const headerFilter = page.locator('.zan-grid-header-filter-cell').first()

    await expect(headerMain).toBeVisible()
    await expect(headerFilter).toBeVisible()

    const mainTopBefore = await headerMain.boundingBox()
    const filterTopBefore = await headerFilter.boundingBox()

    await body.evaluate((node) => {
      ;(node as HTMLElement).scrollTop = 1200
      node.dispatchEvent(new Event('scroll'))
    })

    await page.waitForTimeout(120)

    const mainTopAfter = await headerMain.boundingBox()
    const filterTopAfter = await headerFilter.boundingBox()

    expect(mainTopBefore?.y).toBeDefined()
    expect(mainTopAfter?.y).toBeDefined()
    expect(filterTopBefore?.y).toBeDefined()
    expect(filterTopAfter?.y).toBeDefined()

    expect(Math.abs((mainTopAfter?.y || 0) - (mainTopBefore?.y || 0))).toBeLessThanOrEqual(2)
    expect(Math.abs((filterTopAfter?.y || 0) - (filterTopBefore?.y || 0))).toBeLessThanOrEqual(2)
  })

  test('can render without header filter row', async ({ page }) => {
    await page.goto('/?fixture=hide-header-filters')

    await expect(page.locator('.zan-grid-header-main-cell').first()).toBeVisible()
    await expect(page.locator('.zan-grid-header-filter-cell')).toHaveCount(0)
  })

  test('visible filter number inputs keep native spinner flush to the right edge everywhere', async ({ page }) => {
    await page.goto('/')

    await expectNumberInputFlushRight(
      page.locator('.zan-grid-header-filter-cell[data-field="score"] input[type="number"][data-filter-input="primary"]').first()
    )

    const scoreHeader = page.locator('.zan-grid-header-main-cell[data-field="score"]').first()
    await expect(scoreHeader).toBeVisible()
    await openFullHeaderMenu(scoreHeader)
    await expectNumberInputFlushRight(page.locator('.zan-grid-header-menu-condition-row input[type="number"]').first())

    await page.getByTestId('toolbar-toggle-filters').click()
    const sidebarScoreItem = page.locator('.zan-grid-sidebar .zan-grid-side-item').filter({ hasText: '分数' }).first()
    await sidebarScoreItem.scrollIntoViewIfNeeded()
    await expectNumberInputFlushRight(sidebarScoreItem.locator('input[type="number"]').first())
  })

  test('narrow condition header filters keep controls inside the cell with usable widths', async ({ page }) => {
    await page.goto('/?fixture=header-filter-compact')

    const compactDemo = page.getByTestId('header-filter-compact-demo')
    await expect(compactDemo).toBeVisible()

    const readConditionLayout = async (field: string) => compactDemo.locator(`.zan-grid-header-filter-cell[data-field="${field}"]`).first().evaluate((node) => {
      const cell = node as HTMLElement
      const operator = cell.querySelector('.zan-grid-header-filter-operator') as HTMLElement | null
      const primaryInput = cell.querySelector('.zan-grid-filter-input[data-filter-input="primary"]') as HTMLElement | null
      const secondaryInput = cell.querySelector('.zan-grid-filter-input[data-filter-input="secondary"]') as HTMLElement | null
      const primaryRect = primaryInput?.getBoundingClientRect()
      const secondaryRect = secondaryInput?.getBoundingClientRect()
      const operatorRect = operator?.getBoundingClientRect()
      const cellRect = cell.getBoundingClientRect()

      return {
        cellWidth: cellRect.width,
        cellHeight: cellRect.height,
        operatorWidth: operatorRect?.width || 0,
        operatorHeight: operatorRect?.height || 0,
        primaryWidth: primaryRect?.width || 0,
        primaryHeight: primaryRect?.height || 0,
        primaryPaddingRight: primaryInput ? Number.parseFloat(window.getComputedStyle(primaryInput).paddingRight || '0') : 0,
        secondaryWidth: secondaryRect?.width || 0,
        secondaryPaddingRight: secondaryInput ? Number.parseFloat(window.getComputedStyle(secondaryInput).paddingRight || '0') : 0,
        primaryLeftOffset: primaryRect ? primaryRect.left - cellRect.left : 0,
        primaryRightGap: primaryRect ? cellRect.right - primaryRect.right : 0,
        primaryBottomGap: primaryRect ? cellRect.bottom - primaryRect.bottom : 0,
        secondaryLeftOffset: secondaryRect ? secondaryRect.left - cellRect.left : 0,
        secondaryRightGap: secondaryRect ? cellRect.right - secondaryRect.right : 0,
        secondaryBottomGap: secondaryRect ? cellRect.bottom - secondaryRect.bottom : 0,
        operatorRightGap: operatorRect ? cellRect.right - operatorRect.right : 0
      }
    })

    const scoreCell = compactDemo.locator('.zan-grid-header-filter-cell[data-field="score"]').first()
    await expect(scoreCell).toBeVisible()

    const scoreLayout = await readConditionLayout('score')
    expect(scoreLayout.cellWidth).toBeGreaterThanOrEqual(100)
    expect(scoreLayout.operatorWidth).toBeGreaterThanOrEqual(40)
    expect(scoreLayout.primaryWidth).toBeGreaterThanOrEqual(44)
    expect(scoreLayout.primaryPaddingRight).toBeLessThanOrEqual(1)
    expect(scoreLayout.primaryLeftOffset).toBeGreaterThanOrEqual(0)
    expect(scoreLayout.primaryRightGap).toBeGreaterThanOrEqual(0)
    expect(scoreLayout.primaryBottomGap).toBeGreaterThanOrEqual(0)
    expect(scoreLayout.operatorRightGap).toBeGreaterThanOrEqual(12)

    await scoreCell.locator('.zan-grid-header-filter-operator').selectOption('between')

    const scoreBetweenLayout = await readConditionLayout('score')
    expect(scoreBetweenLayout.primaryWidth).toBeGreaterThanOrEqual(44)
    expect(scoreBetweenLayout.secondaryWidth).toBeGreaterThanOrEqual(44)
    expect(scoreBetweenLayout.primaryPaddingRight).toBeLessThanOrEqual(1)
    expect(scoreBetweenLayout.secondaryPaddingRight).toBeLessThanOrEqual(1)
    expect(scoreBetweenLayout.primaryRightGap).toBeGreaterThanOrEqual(0)
    expect(scoreBetweenLayout.secondaryLeftOffset).toBeGreaterThanOrEqual(0)
    expect(scoreBetweenLayout.secondaryRightGap).toBeGreaterThanOrEqual(0)
    expect(scoreBetweenLayout.secondaryBottomGap).toBeGreaterThanOrEqual(0)
    expect(scoreBetweenLayout.operatorRightGap).toBeGreaterThanOrEqual(12)

    const idCell = compactDemo.locator('.zan-grid-header-filter-cell[data-field="id"]').first()
    await expect(idCell).toBeVisible()

    const idLayout = await readConditionLayout('id')
    expect(idLayout.cellWidth).toBeGreaterThanOrEqual(70)
    expect(idLayout.cellHeight).toBeGreaterThanOrEqual(56)
    expect(idLayout.operatorWidth).toBeGreaterThanOrEqual(40)
    expect(idLayout.primaryWidth).toBeGreaterThanOrEqual(44)
    expect(idLayout.primaryHeight).toBeGreaterThanOrEqual(24)
    expect(idLayout.primaryPaddingRight).toBeLessThanOrEqual(1)
    expect(idLayout.primaryLeftOffset).toBeGreaterThanOrEqual(0)
    expect(idLayout.primaryRightGap).toBeGreaterThanOrEqual(0)
    expect(idLayout.primaryBottomGap).toBeGreaterThanOrEqual(0)
  })

  test('horizontal scroll keeps row height stable', async ({ page }) => {
  await page.goto('/')

  const body = page.locator('.zan-grid-body').first()
  const firstDataRow = page.locator('tbody tr:not(.zan-grid-virtual-spacer)').first()
  const firstDataCell = firstDataRow.locator('td:not(.is-spacer-column)').first()

  await expect(firstDataRow).toBeVisible()
  await expect(firstDataCell).toBeVisible()

  const beforeRow = await getNumericPx(firstDataRow)
  const beforeCell = await getNumericPx(firstDataCell)

    await body.evaluate((node) => {
      const el = node as HTMLElement
      el.scrollLeft = Math.max(0, el.scrollWidth - el.clientWidth)
      node.dispatchEvent(new Event('scroll'))
    })

    await page.waitForTimeout(120)

  const afterRow = await getNumericPx(firstDataRow)
  const afterCell = await getNumericPx(firstDataCell)

  expect(beforeRow).toBeGreaterThanOrEqual(35)
  expect(afterRow).toBeGreaterThanOrEqual(35)
  expect(beforeCell).toBeGreaterThanOrEqual(35)
  expect(afterCell).toBeGreaterThanOrEqual(35)
  expect(Math.abs(afterRow - beforeRow)).toBeLessThanOrEqual(1)
})

  test('header top remains stable during repeated horizontal drags', async ({ page }) => {
    await page.goto('/')

    const body = page.locator('.zan-grid-body').first()
    const headerMain = page.locator('.zan-grid-header-main-cell').first()
    await expect(headerMain).toBeVisible()

    const before = await headerMain.boundingBox()
    expect(before).toBeTruthy()

    await body.evaluate((node) => {
      const el = node as HTMLElement
      const maxLeft = Math.max(0, el.scrollWidth - el.clientWidth)
      const offsets = [maxLeft * 0.15, maxLeft * 0.55, maxLeft * 0.95, maxLeft * 0.35, 0]
      offsets.forEach((value) => {
        el.scrollLeft = Math.max(0, Math.min(maxLeft, value))
        el.dispatchEvent(new Event('scroll'))
      })
    })

    await page.waitForTimeout(220)

    const after = await headerMain.boundingBox()
    expect(after).toBeTruthy()
    expect(Math.abs((after?.y || 0) - (before?.y || 0))).toBeLessThanOrEqual(2)
  })

  test('editing overlay remains visible after heavy horizontal scroll', async ({ page }) => {
    await page.goto('/')

    const body = page.locator('.zan-grid-body').first()
    await body.evaluate((node) => {
      const el = node as HTMLElement
      el.scrollLeft = Math.max(0, el.scrollWidth - el.clientWidth)
      el.dispatchEvent(new Event('scroll'))
    })
    await page.waitForTimeout(120)

    const targetCell = page.locator('tbody tr:not(.zan-grid-virtual-spacer)').nth(1).locator('td[data-field="metric_10"]').first()
    await expect(targetCell).toBeVisible()
    await targetCell.dblclick()

    const editor = targetCell.locator('.zan-grid-cell-editor')
    await expect(editor).toBeVisible()
    await editor.fill('123')
    await expect(editor).toHaveValue('123')
  })

  test('custom cell renderers defer during scroll and restore after idle', async ({ page }) => {
    await page.goto('/')

    const body = page.locator('.zan-grid-body').first()
    await expect(page.getByTestId('status-pill').first()).toBeVisible()

    await body.evaluate((node) => {
      const el = node as HTMLElement
      el.scrollTop = 900
      el.dispatchEvent(new Event('scroll'))
    })

    await page.waitForFunction(() => {
      return document.querySelectorAll('[data-testid="status-pill"]').length === 0
    })

    await page.waitForTimeout(180)
    await expect(page.getByTestId('status-pill').first()).toBeVisible()
  })

  test('custom cell renderers only restore for viewport rows after idle', async ({ page }) => {
    await page.goto('/')

    await page.waitForTimeout(180)

    const counts = await page.evaluate(() => {
      const renderedRows = document.querySelectorAll('tbody tr:not(.zan-grid-virtual-spacer)').length
      const statusPills = document.querySelectorAll('[data-testid="status-pill"]').length
      return {
        renderedRows,
        statusPills
      }
    })

    expect(counts.renderedRows).toBeGreaterThan(0)
    expect(counts.statusPills).toBeGreaterThan(0)
    expect(counts.statusPills).toBeLessThan(counts.renderedRows)
  })

  test('1m mode builds full row count and keeps filter header inputs', async ({ page }) => {
    test.setTimeout(180000)
    await page.goto('/')

    await page.getByTestId('mode-1m').click()

    await expect(page.locator('.demo-stats span').first()).toContainText('1000000', { timeout: 120000 })
    await expect(page.locator('.zan-grid-header-filter-cell input').first()).toBeVisible()

    const quickFilter = page.getByTestId('demo-quick-filter')
    await quickFilter.fill('用户 999999')
    await page.waitForTimeout(300)

    const rowsText = await page.locator('.demo-stats').innerText()
    expect(rowsText).toContain('1000000')
  })

  test('100k experimental server compatibility keeps total rows', async ({ page }) => {
    await page.goto('/')

    await page.getByTestId('mode-100k').click()
    await expect(page.locator('.demo-stats span').first()).toContainText('100000', { timeout: 120000 })

    const statusBar = page.locator('.zan-grid-status-bar')
    await expect(statusBar).toContainText('总数: 100000')
    await expect(statusBar).toContainText('显示: 100000')
  })

  test('client worker shows the latest sort and filter after consecutive changes on 50k rows', async ({ page }) => {
    await page.goto('/')
    await page.getByTestId('mode-3k').click()
    await expect(page.getByTestId('demo-row-count')).toContainText('3000')
    await setDemoRowGroupFields(page, [])
    const running = await page.evaluate(async () => {
      const api = (window as any).__zanGridApiRef.value
      api.setRows(Array.from({ length: 50000 }, (_, i) => ({
        id: i + 1, name: `record-${i + 1}`, country: i % 2 ? 'US' : 'CN'
      })))
      api.setSortModel([{ field: 'id', sort: 'asc' }])
      await Promise.resolve()
      api.setQuickFilter('CN')
      await Promise.resolve()
      api.applyState({ sortModel: [{ field: 'id', sort: 'desc' }] })
      await Promise.resolve()
      return document.querySelector('.zan-grid-status-bar')?.textContent
    })
    expect(running).toContain('排序中')
    const grid = getMainGrid(page)
    const status = grid.locator('.zan-grid-status-bar')
    await expect(status).toContainText('显示: 25000')
    await expect(status).not.toContainText('排序')
    const names = grid.locator('td[data-field="name"]')
    await expect(names.first()).toContainText('record-49999')
    await expect(names.nth(1)).toContainText('record-49997')
    await page.evaluate(() => (window as any).__zanGridApiRef.value.setRows([{ id: 1, name: 'current', country: 'CN' }]))
    await expect(names.first()).toContainText('current')
    await expect(status).toContainText('显示: 1')
  })

  test('server state restore reads only the final query and keeps the restored selection', async ({ page }) => {
    await page.goto('/')
    await page.getByTestId('mode-100k').click()
    await expect(page.locator('.zan-grid-status-bar')).toContainText('显示: 100000')
    await page.clock.install()
    const query = {
      sortModel: [{ field: 'id', sort: 'desc' }],
      filterModel: [{ field: 'country', type: 'text', value: 'CN' }],
      quickFilterText: 'Alice'
    }
    await page.evaluate(state => {
      const api = (window as any).__zanGridApiRef.value
      const reads: unknown[] = (window as any).gridReads = []
      api.$props.serverDatasource.getRows = ({ startRow, sortModel, filterModel, quickFilterText }: any) => {
        reads.push({ startRow, sortModel, filterModel, quickFilterText })
        return { rows: [{ id: 7, name: 'Alice', country: 'CN' }], totalRows: 1 }
      }
      api.applyState({ ...state, selection: { selectedRowIds: [7] } })
    }, query)
    await page.clock.runFor(300)
    await expect(getMainGrid(page).locator('td[data-field="name"]').first()).toContainText('Alice')
    expect(await page.evaluate(() => (window as any).gridReads)).toEqual([{ startRow: 0, ...query }])
    expect(await page.evaluate(() => (window as any).__zanGridApiRef.value.getSelectedRowCount())).toBe(1)
  })

  test('100k mode header select all targets the full server result set', async ({ page }) => {
    await page.goto('/')

    await page.getByTestId('mode-100k').click()
    await expect(page.locator('.demo-stats span').first()).toContainText('100000', { timeout: 120000 })

    const headerCheckbox = page.locator('.zan-grid-header-main-cell[data-field="__selection__"]').first().locator('input[type="checkbox"]').first()
    const statusBar = page.locator('.zan-grid-status-bar')

    await expect(headerCheckbox).toBeVisible()
    await headerCheckbox.check()

    await expect(page.locator('.demo-stats')).toContainText('已选 100000')
    await expect(statusBar).toContainText('已选: 100000')
    await expect(headerCheckbox).toBeChecked()
    await expect(headerCheckbox).toHaveJSProperty('indeterminate', false)

    const firstRowCheckbox = page
      .locator('tbody tr:not(.zan-grid-virtual-spacer)')
      .nth(0)
      .locator('td[data-field="__selection__"] input[type="checkbox"]')
      .first()

    await firstRowCheckbox.uncheck()

    await expect(page.locator('.demo-stats')).toContainText('已选 99999')
    await expect(statusBar).toContainText('已选: 99999')
    await expect(headerCheckbox).not.toBeChecked()
    await expect(headerCheckbox).toHaveJSProperty('indeterminate', true)

    await headerCheckbox.check()

    await expect(page.locator('.demo-stats')).toContainText('已选 100000')
    await expect(statusBar).toContainText('已选: 100000')
    await expect(headerCheckbox).toBeChecked()
    await expect(headerCheckbox).toHaveJSProperty('indeterminate', false)
  })

  test('experimental server compatibility country filter shrinks row count and keeps row identity', async ({ page }) => {
    await page.goto('/')

    await page.getByTestId('mode-1m').click()
    await expect(page.locator('.demo-stats span').first()).toContainText('1000000', { timeout: 120000 })

    const countryFilter = page.locator('.zan-grid-header-filter-cell[data-field="country"] input').first()
    await expect(countryFilter).toBeVisible()
    await countryFilter.fill('CN')

    const statusBar = page.locator('.zan-grid-status-bar')
    await expect
      .poll(async () => {
        const text = await statusBar.innerText()
        const matched = text.match(/显示:\s*(\d+)/)
        const value = matched ? Number.parseInt(matched[1], 10) : Number.NaN
        return Number.isFinite(value) && value > 0 && value < 1000000
      }, {
        timeout: 20000,
        intervals: [200, 300, 400]
      })
      .toBeTruthy()

    const displayedText = await statusBar.innerText()
    const displayedMatched = displayedText.match(/显示:\s*(\d+)/)
    const displayedCount = displayedMatched ? Number.parseInt(displayedMatched[1], 10) : 0

    expect(displayedCount).toBeGreaterThan(0)
    expect(displayedCount).toBeLessThan(1000000)

    const body = page.locator('.zan-grid-body').first()
    await body.evaluate((node) => {
      const el = node as HTMLElement
      el.scrollTop = Math.max(0, el.scrollHeight - el.clientHeight)
      el.dispatchEvent(new Event('scroll'))
    })

    await page.waitForTimeout(250)

    const rowSnapshots = await page
      .locator('tbody tr:not(.zan-grid-virtual-spacer)')
      .evaluateAll((rows) => {
        return rows
          .map((row) => {
            const readCell = (field: string) => {
              const el = row.querySelector(`td[data-field="${field}"] .zan-grid-cell-content`)
              return (el?.textContent || '').trim()
            }

            const id = Number.parseInt(readCell('id'), 10)
            const name = readCell('name')
            const country = readCell('country')
            const score = Number.parseInt(readCell('score'), 10)

            if (!Number.isFinite(id) || !name) {
              return null
            }

            return {
              id,
              name,
              country,
              score: Number.isFinite(score) ? score : Number.NaN
            }
          })
          .filter((item): item is { id: number; name: string; country: string; score: number } => !!item)
      })

    const ids = rowSnapshots.map(item => item.id)
    const countries = rowSnapshots.map(item => item.country).filter(text => text.length > 0)
    const names = rowSnapshots.map(item => item.name)
    const scores = rowSnapshots.map(item => item.score).filter(value => Number.isFinite(value))
    const rowIdentityKeys = rowSnapshots.map(item => `${item.id}::${item.name}::${item.score}`)

    expect(ids.length).toBeGreaterThan(0)
    expect(new Set(ids).size).toBeGreaterThan(1)
    expect(Math.max(...ids)).toBeLessThanOrEqual(1000000)
    expect(countries.length).toBeGreaterThan(0)
    expect(new Set(countries)).toEqual(new Set(['CN']))
    expect(new Set(names).size).toBeGreaterThan(1)
    expect(new Set(scores).size).toBeGreaterThan(1)
    expect(new Set(rowIdentityKeys).size).toBe(rowIdentityKeys.length)
  })

  test('3k client CN filter keeps displayed count and visible rows consistent', async ({ page }) => {
    await page.goto('/')

    await page.getByTestId('mode-3k').click()
    await expect(page.locator('.demo-stats span').first()).toContainText('3000', { timeout: 120000 })

    const countryFilter = page.locator('.zan-grid-header-filter-cell[data-field="__group_tree__:country"] input').first()
    await expect(countryFilter).toBeVisible()
    await countryFilter.fill('CN')

    const statusBar = page.locator('.zan-grid-status-bar')
    await expect(statusBar).toContainText('显示: 429', { timeout: 10000 })

    const visibleCountries = await page
      .locator('tbody tr:not(.zan-grid-virtual-spacer) td[data-field^="__group_tree__:"] .zan-grid-cell-content')
      .evaluateAll((cells) => {
        return cells.map((cell) => (cell.textContent || '').trim()).filter(text => text.length > 0)
      })

    expect(visibleCountries.length).toBeGreaterThan(0)
    expect(visibleCountries.length).toBeLessThanOrEqual(429)
    expect(visibleCountries.every(text => text === 'CN' || text.startsWith('CN ('))).toBeTruthy()
  })

  test('client grouping keeps grouped field value on child rows in the group tree column', async ({ page }) => {
    await page.goto('/')

    await page.getByTestId('mode-3k').click()
    await expect(page.locator('.demo-stats span').first()).toContainText('3000', { timeout: 120000 })

    const renderedRows = page.locator('tbody tr:not(.zan-grid-virtual-spacer)')
    await expect(renderedRows.nth(0)).toBeVisible()
    await expect(renderedRows.nth(1)).toBeVisible()

    const firstGroupCountry = renderedRows.nth(0).locator('td[data-field^="__group_tree__:"] .zan-grid-cell-content').first()
    const firstChildRowNumber = renderedRows.nth(1).locator('td[data-field="__row_number__"] .zan-grid-cell-content').first()
    const firstChildGroupTree = renderedRows.nth(1).locator('td[data-field^="__group_tree__:"] .zan-grid-cell-content').first()

    await expect(firstGroupCountry).toContainText('CN')
    await expect(firstChildRowNumber).toHaveText('1')
    await expect(firstChildGroupTree).toHaveText('CN')
  })

  test('client grouping replaces the grouped source column with the group tree column', async ({ page }) => {
    await page.goto('/')

    await page.getByTestId('mode-3k').click()
    await expect(page.locator('.demo-stats span').first()).toContainText('3000', { timeout: 120000 })

    const renderedRows = page.locator('tbody tr:not(.zan-grid-virtual-spacer)')
    await expect(renderedRows.nth(0)).toBeVisible()
    await expect(renderedRows.nth(1)).toBeVisible()

    const firstGroupTreeCell = renderedRows.nth(0).locator('td[data-field^="__group_tree__:"] .zan-grid-cell-content').first()
    const firstChildGroupTreeCell = renderedRows.nth(1).locator('td[data-field^="__group_tree__:"] .zan-grid-cell-content').first()
    const countryHeader = page.locator('.zan-grid-header-main-cell[data-field="country"]')
    const groupedSourceCells = renderedRows.locator('td[data-field="country"]')

    await expect(firstGroupTreeCell).toContainText('CN')
    await expect(firstChildGroupTreeCell).toHaveText('CN')
    await expect(countryHeader).toHaveCount(0)
    await expect(groupedSourceCells).toHaveCount(0)
  })

  test('group tree header action menu can cancel grouping with the correct menu target', async ({ page }) => {
    await page.goto('/')

    await page.getByTestId('mode-3k').click()
    await expect(page.locator('.demo-stats span').first()).toContainText('3000', { timeout: 120000 })

    const groupTreeHeader = page.locator('.zan-grid-header-main-cell[data-field="__group_tree__:country"]').first()
    await expect(groupTreeHeader).toBeVisible()

    await openHeaderActionMenu(groupTreeHeader)

    const actionMenu = page.locator('.zan-grid-header-action-menu')
    await expect(actionMenu).toBeVisible()
    await expect(actionMenu.getByText('取消按 国家 分组')).toBeVisible()

    await actionMenu.getByText('取消按 国家 分组').click()

    await expect(page.locator('.zan-grid-header-main-cell[data-field="__group_tree__:country"]')).toHaveCount(0)
    await expect(page.locator('.zan-grid-header-main-cell[data-field="country"]').first()).toBeVisible()
  })

  test('client grouping shows row number column, selection column and svg tree toggle together', async ({ page }) => {
    await page.goto('/')

    await page.getByTestId('mode-3k').click()
    await expect(page.locator('.demo-stats span').first()).toContainText('3000', { timeout: 120000 })

    const headers = page.locator('.zan-grid-header-main-cell')
    await expect(headers.nth(0)).toContainText('#')
    await expect(headers.nth(1).locator('input[type="checkbox"]')).toBeVisible()
    await expect(headers.nth(2)).toContainText('国家')

    const renderedRows = page.locator('tbody tr:not(.zan-grid-virtual-spacer)')
    await expect(renderedRows.nth(0).locator('td[data-field^="__group_tree__:"] .zan-grid-tree-toggle svg')).toBeVisible()
    await expect(renderedRows.nth(1).locator('td[data-field="__selection__"] input[type="checkbox"]')).toBeVisible()
    await expect(renderedRows.nth(1).locator('td[data-field="__row_number__"] .zan-grid-cell-content')).toHaveText('1')
  })

  test('internal setRowGroupFields survives unrelated rerender until prop value actually changes', async ({ page }) => {
    await page.goto('/')
    await page.getByTestId('mode-3k').click()
    await expect(page.locator('.demo-stats span').first()).toContainText('3000', { timeout: 120000 })

    await expect
      .poll(async () => {
        return page.evaluate(() => {
          return typeof (window as any).__zanGridDemoState?.setInternalClientRowGroupFields === 'function'
            && typeof (window as any).__zanGridDemoState?.setClientDemoRowGroupFields === 'function'
            && typeof (window as any).__zanGridDemoState?.rerenderClientDemoRowGroupFields === 'function'
            && typeof (window as any).__zanGridDemoState?.getClientDemoGridState === 'function'
        })
      }, {
        timeout: 5000,
        intervals: [100, 150, 250]
      })
      .toBeTruthy()

    await expect(page.locator('.zan-grid-header-main-cell[data-field="__group_tree__:country"]').first()).toBeVisible()

    await page.evaluate(async () => {
      await (window as any).__zanGridDemoState.setInternalClientRowGroupFields(['status'])
    })

    await expect
      .poll(async () => {
        return page.evaluate(() => {
          return (window as any).__zanGridDemoState.getClientDemoGridState()?.rowGroupFields
        })
      })
      .toEqual(['status'])

    await expect(page.locator('.zan-grid-header-main-cell[data-field="__group_tree__:status"]').first()).toBeVisible()
    await expect(page.locator('.zan-grid-header-main-cell[data-field="__group_tree__:country"]')).toHaveCount(0)

    await page.evaluate(async () => {
      await (window as any).__zanGridDemoState.rerenderClientDemoRowGroupFields()
    })

    await expect
      .poll(async () => {
        return page.evaluate(() => {
          return (window as any).__zanGridDemoState.getClientDemoGridState()?.rowGroupFields
        })
      })
      .toEqual(['status'])

    await expect(page.locator('.zan-grid-header-main-cell[data-field="__group_tree__:status"]').first()).toBeVisible()
    await expect(page.locator('.zan-grid-header-main-cell[data-field="__group_tree__:country"]')).toHaveCount(0)

    await page.evaluate(async () => {
      await (window as any).__zanGridDemoState.setClientDemoRowGroupFields([])
      await (window as any).__zanGridDemoState.setClientDemoRowGroupFields(['country'])
    })

    await expect
      .poll(async () => {
        return page.evaluate(() => {
          return (window as any).__zanGridDemoState.getClientDemoGridState()?.rowGroupFields
        })
      })
      .toEqual(['country'])

    await expect(page.locator('.zan-grid-header-main-cell[data-field="__group_tree__:country"]').first()).toBeVisible()
    await expect(page.locator('.zan-grid-header-main-cell[data-field="__group_tree__:status"]')).toHaveCount(0)
  })

  test('client grouping header and group checkbox only target filtered leaf rows', async ({ page }) => {
    await page.goto('/')

  await page.getByTestId('mode-3k').click()
  await expect(page.locator('.demo-stats span').first()).toContainText('3000', { timeout: 120000 })

    await expect
      .poll(async () => {
        return page.evaluate(() => {
          return typeof (window as any).__zanGridApiRef?.value?.setFilterModel === 'function'
        })
      }, {
        timeout: 5000,
        intervals: [100, 150, 250]
      })
      .toBeTruthy()

    await page.evaluate(() => {
      ;(window as any).__zanGridApiRef.value.setFilterModel([
        { field: 'country', type: 'set', value: ['CN'] }
      ])
    })

    const statusBar = page.locator('.zan-grid-status-bar')
    await expect(statusBar).toContainText('显示: 429', { timeout: 10000 })

    const headerCheckbox = page.locator('.zan-grid-header-main-cell[data-field="__selection__"]').first().locator('input[type="checkbox"]').first()
    const renderedRows = page.locator('tbody tr:not(.zan-grid-virtual-spacer)')
    const groupCheckbox = renderedRows.nth(0).locator('td[data-field="__selection__"] input[type="checkbox"]').first()
    const firstLeafCheckbox = renderedRows.nth(1).locator('td[data-field="__selection__"] input[type="checkbox"]').first()
    const secondLeafCheckbox = renderedRows.nth(2).locator('td[data-field="__selection__"] input[type="checkbox"]').first()
    const selectedStatus = page.locator('.zan-grid-status-bar').getByText(/^已选:/)

    await expect(groupCheckbox).toBeVisible()
    await expect(firstLeafCheckbox).toBeVisible()
    await expect(secondLeafCheckbox).toBeVisible()
    await expect(renderedRows.nth(0)).not.toHaveClass(/is-selected/)

    const visibleGroupFooterCheckboxes = await page
      .locator('tbody tr:not(.zan-grid-virtual-spacer) td[data-field="__selection__"] input[type="checkbox"]')
      .evaluateAll((nodes) => {
        return nodes.filter((node) => {
          const row = node.closest('tr')
          const groupTreeCell = row?.querySelector('td[data-field^="__group_tree__:"] .zan-grid-cell-content')
          const label = (groupTreeCell?.textContent || '').trim()
          return /^总计|^小计/.test(label)
        }).length
      })
    expect(visibleGroupFooterCheckboxes).toBe(0)

    await firstLeafCheckbox.check()
    await expect(groupCheckbox).toHaveJSProperty('indeterminate', true)
    await expect(headerCheckbox).toHaveJSProperty('indeterminate', true)
    await expect(selectedStatus).toContainText('已选: 1')
    await expect(renderedRows.nth(0)).not.toHaveClass(/is-selected/)

    await groupCheckbox.check()
    await expect(groupCheckbox).toBeChecked()
    await expect(firstLeafCheckbox).toBeChecked()
    await expect(secondLeafCheckbox).toBeChecked()
    await expect(headerCheckbox).toBeChecked()
    await expect(headerCheckbox).toHaveJSProperty('indeterminate', false)
    await expect(selectedStatus).toContainText('已选: 429')
    await expect(renderedRows.nth(0)).not.toHaveClass(/is-selected/)

    await firstLeafCheckbox.uncheck()
    await expect(groupCheckbox).toHaveJSProperty('indeterminate', true)
    await expect(groupCheckbox).not.toBeChecked()
    await expect(headerCheckbox).toHaveJSProperty('indeterminate', true)
    await expect(headerCheckbox).not.toBeChecked()
    await expect(selectedStatus).toContainText('已选: 428')

    await headerCheckbox.check()
    await expect(headerCheckbox).toBeChecked()
    await expect(headerCheckbox).toHaveJSProperty('indeterminate', false)
    await expect(groupCheckbox).toBeChecked()
    await expect(groupCheckbox).toHaveJSProperty('indeterminate', false)
    await expect(firstLeafCheckbox).toBeChecked()
    await expect(secondLeafCheckbox).toBeChecked()
    await expect(selectedStatus).toContainText('已选: 429')
    await expect(renderedRows.nth(0)).not.toHaveClass(/is-selected/)

    await headerCheckbox.uncheck()
    await expect(headerCheckbox).not.toBeChecked()
    await expect(groupCheckbox).not.toBeChecked()
    await expect(groupCheckbox).toHaveJSProperty('indeterminate', false)
    await expect(firstLeafCheckbox).not.toBeChecked()
    await expect(secondLeafCheckbox).not.toBeChecked()
    await expect(selectedStatus).toContainText('已选: 0')
  })

  test('client multi-level grouping toggles parent and child groups independently', async ({ page }) => {
    await page.goto('/')

    await page.getByTestId('mode-3k').click()
    await expect(page.locator('.demo-stats span').first()).toContainText('3000', { timeout: 120000 })

    await setDemoRowGroupFields(page, ['country', 'status'])

    const renderedRows = page.locator('tbody tr:not(.zan-grid-virtual-spacer)')
    const firstGroupTreeCell = renderedRows.nth(0).locator('td[data-field^="__group_tree__:"] .zan-grid-cell-content').first()
    const secondGroupStatusCell = renderedRows.nth(1).locator('td[data-field="status"] .zan-grid-cell-content').first()
    const secondRowGroupTreeCell = renderedRows.nth(1).locator('td[data-field^="__group_tree__:"] .zan-grid-cell-content').first()
    const thirdGroupStatusCell = renderedRows.nth(2).locator('td[data-field="status"] .zan-grid-cell-content').first()

    await expect(renderedRows.nth(0)).toBeVisible()
    await expect(renderedRows.nth(1)).toBeVisible()
    await expect(renderedRows.nth(2)).toBeVisible()
    await expect(firstGroupTreeCell).toContainText('CN')
    await expect(secondGroupStatusCell).toContainText('启用')
    await expect(renderedRows.nth(2).locator('td[data-field="__row_number__"] .zan-grid-cell-content')).toHaveText('1')

    const parentToggle = renderedRows.nth(0).locator('td[data-field^="__group_tree__:"] .zan-grid-tree-toggle').first()
    await parentToggle.click()

    await expect(firstGroupTreeCell).toContainText('CN')
    await expect(secondRowGroupTreeCell).toContainText('US')

    await parentToggle.click()

    await expect(secondGroupStatusCell).toContainText('启用')
    await expect(renderedRows.nth(2).locator('td[data-field="__row_number__"] .zan-grid-cell-content')).toHaveText('1')

    const childToggle = renderedRows.nth(1).locator('td[data-field^="__group_tree__:"] .zan-grid-tree-toggle').first()
    await childToggle.click()

    await expect(firstGroupTreeCell).toContainText('CN')
    await expect(secondGroupStatusCell).toContainText('启用')
    await expect(thirdGroupStatusCell).toContainText('暂停')

    await childToggle.click()

    await expect(renderedRows.nth(2).locator('td[data-field="__row_number__"] .zan-grid-cell-content')).toHaveText('1')
  })

  test('client multi-level grouping keeps parent and header indeterminate after child deselection', async ({ page }) => {
    await page.goto('/')

    await page.getByTestId('mode-3k').click()
    await expect(page.locator('.demo-stats span').first()).toContainText('3000', { timeout: 120000 })

    await setDemoRowGroupFields(page, ['country', 'status'])

    const headerCheckbox = page.locator('.zan-grid-header-main-cell[data-field="__selection__"]').first().locator('input[type="checkbox"]').first()
    const renderedRows = page.locator('tbody tr:not(.zan-grid-virtual-spacer)')
    const parentCheckbox = renderedRows.nth(0).locator('td[data-field="__selection__"] input[type="checkbox"]').first()
    const childCheckbox = renderedRows.nth(1).locator('td[data-field="__selection__"] input[type="checkbox"]').first()
    const firstLeafCheckbox = renderedRows.nth(2).locator('td[data-field="__selection__"] input[type="checkbox"]').first()
    const selectedStatus = page.locator('.zan-grid-status-bar').getByText(/^已选:/)

    await expect(parentCheckbox).toBeVisible()
    await expect(childCheckbox).toBeVisible()
    await expect(firstLeafCheckbox).toBeVisible()

    await parentCheckbox.check()

    await expect(parentCheckbox).toBeChecked()
    await expect(childCheckbox).toBeChecked()
    await expect(firstLeafCheckbox).toBeChecked()
    await expect(headerCheckbox).not.toBeChecked()
    await expect(headerCheckbox).toHaveJSProperty('indeterminate', true)
    await expect(selectedStatus).toContainText('已选: 429')

    await childCheckbox.uncheck()

    await expect(childCheckbox).not.toBeChecked()
    await expect(firstLeafCheckbox).not.toBeChecked()
    await expect(parentCheckbox).not.toBeChecked()
    await expect(parentCheckbox).toHaveJSProperty('indeterminate', true)
    await expect(headerCheckbox).not.toBeChecked()
    await expect(headerCheckbox).toHaveJSProperty('indeterminate', true)
    await expect(selectedStatus).toContainText('已选: 286')
  })

  test('header action trigger opens action menu and can ungroup country', async ({ page }) => {
    await page.goto('/')

    await page.getByTestId('mode-3k').click()
    await expect(page.locator('.demo-stats span').first()).toContainText('3000', { timeout: 120000 })

    const groupTreeHeader = page.locator('.zan-grid-header-main-cell[data-field^="__group_tree__:"]').first()
    await expect(groupTreeHeader).toBeVisible()
    await expect(page.locator('td[data-field^="__group_tree__:"]').first()).toBeVisible()

    await openHeaderActionMenu(groupTreeHeader)

    const actionMenu = page.locator('.zan-grid-header-action-menu')
    await expect(actionMenu).toBeVisible()
    await expect(actionMenu).toContainText('取消按 国家 分组')
    await expect(page.locator('.zan-grid-header-menu')).toBeHidden()

    await actionMenu.getByText('取消按 国家 分组').click()

    await expect(page.locator('.zan-grid-header-action-menu')).toBeHidden()
    await expect(page.locator('td[data-field^="__group_tree__:"]').first()).toBeHidden()
    await expect(page.locator('.zan-grid-header-main-cell[data-field="country"]').first()).toBeVisible()
  })

  test('group tree header right click opens grouped actions instead of empty column menu', async ({ page }) => {
    await page.goto('/')

    await page.getByTestId('mode-3k').click()
    await expect(page.locator('.demo-stats span').first()).toContainText('3000', { timeout: 120000 })

    const groupTreeHeader = page.locator('.zan-grid-header-main-cell[data-field^="__group_tree__:"]').first()
    await expect(groupTreeHeader).toBeVisible()
    await groupTreeHeader.click({ button: 'right' })

    const actionMenu = page.locator('.zan-grid-header-action-menu')
    await expect(actionMenu).toBeVisible()
    await expect(actionMenu).toContainText('取消按 国家 分组')
    await expect(actionMenu).toContainText('清空分组')
    await expect(page.locator('.zan-grid-header-menu')).toBeHidden()
  })

  test('group tree context menu can ungroup country without normal edit actions', async ({ page }) => {
    await page.goto('/')

    await page.getByTestId('mode-3k').click()
    await expect(page.locator('.demo-stats span').first()).toContainText('3000', { timeout: 120000 })

    const groupTreeCell = page.locator('tbody tr:not(.zan-grid-virtual-spacer)').first().locator('td[data-field^="__group_tree__:"]').first()
    await expect(groupTreeCell).toBeVisible()
    await groupTreeCell.click({ button: 'right' })

    const contextMenu = page.locator('.zan-grid-context-menu')
    await expect(contextMenu).toBeVisible()
    await expect(contextMenu).toContainText('收起当前分组')
    await expect(contextMenu).toContainText('取消按 国家 分组')
    await expect(contextMenu).toContainText('清空分组')
    await expect(contextMenu).not.toContainText('剪切')
    await expect(contextMenu).not.toContainText('粘贴')

    await contextMenu.getByText('取消按 国家 分组').click()

    await expect(page.locator('.zan-grid-context-menu')).toBeHidden()
    await expect(page.locator('td[data-field^="__group_tree__:"]').first()).toBeHidden()
    await expect(page.locator('tbody tr:not(.zan-grid-virtual-spacer)').first().locator('td[data-field="country"] .zan-grid-cell-content')).toHaveText('CN')
  })

  test('context menu and header action menu share the same visual shell', async ({ page }) => {
    await page.goto('/')

    const nameHeader = page.locator('.zan-grid-header-main-cell[data-field="name"]').first()
    await openHeaderActionMenu(nameHeader)

    const actionMenu = page.locator('.zan-grid-header-action-menu')
    await expect(actionMenu).toBeVisible()

    const actionMenuStyle = await actionMenu.evaluate((node) => {
      const style = window.getComputedStyle(node as Element)
      return {
        borderRadius: style.borderRadius,
        borderColor: style.borderColor,
        boxShadow: style.boxShadow
      }
    })

    await page.keyboard.press('Escape')
    await expect(actionMenu).toBeHidden()

    await page.locator('tbody tr:not(.zan-grid-virtual-spacer)').nth(1).locator('td[data-field="name"]').first().click({ button: 'right' })

    const contextMenu = page.locator('.zan-grid-context-menu')
    await expect(contextMenu).toBeVisible()

    const contextMenuStyle = await contextMenu.evaluate((node) => {
      const style = window.getComputedStyle(node as Element)
      return {
        borderRadius: style.borderRadius,
        borderColor: style.borderColor,
        boxShadow: style.boxShadow
      }
    })

    expect(contextMenuStyle.borderRadius).toBe(actionMenuStyle.borderRadius)
    expect(contextMenuStyle.borderColor).toBe(actionMenuStyle.borderColor)
    expect(contextMenuStyle.boxShadow).toBe(actionMenuStyle.boxShadow)
  })

  test('context menu keeps compact vertical spacing and stays scrollable inside the viewport', async ({ page }) => {
    await page.goto('/')

    await page.locator('tbody tr:not(.zan-grid-virtual-spacer)').nth(1).locator('td[data-field="name"]').first().click({ button: 'right' })

    const contextMenu = page.locator('.zan-grid-context-menu')
    await expect(contextMenu).toBeVisible()

    const shellMetrics = await contextMenu.evaluate((node) => {
      const style = window.getComputedStyle(node as Element)
      return {
        paddingTop: Number.parseFloat(style.paddingTop || '0'),
        paddingBottom: Number.parseFloat(style.paddingBottom || '0'),
        rowGap: Number.parseFloat(style.rowGap || style.gap || '0'),
        maxHeight: Number.parseFloat(style.maxHeight || '0'),
        overflowY: style.overflowY
      }
    })

    const itemMetrics = await contextMenu.locator('.zan-grid-context-menu-item').first().evaluate((node) => {
      const style = window.getComputedStyle(node as Element)
      return {
        minHeight: Number.parseFloat(style.minHeight || '0'),
        paddingTop: Number.parseFloat(style.paddingTop || '0'),
        paddingBottom: Number.parseFloat(style.paddingBottom || '0')
      }
    })

    expect(shellMetrics.paddingTop).toBe(4)
    expect(shellMetrics.paddingBottom).toBe(4)
    expect(shellMetrics.rowGap).toBe(2)
    expect(shellMetrics.maxHeight).toBeGreaterThan(0)
    expect(shellMetrics.overflowY).toBe('auto')
    expect(itemMetrics.minHeight).toBe(28)
    expect(itemMetrics.paddingTop).toBe(4)
    expect(itemMetrics.paddingBottom).toBe(4)
  })

  test('context menu closes when focus moves to toolbar outside the menu', async ({ page }) => {
    await page.goto('/')

    const targetCell = page.locator('tbody tr:not(.zan-grid-virtual-spacer)').nth(1).locator('td[data-field="name"]').first()
    await expect(targetCell).toBeVisible()
    await targetCell.click({ button: 'right' })

    const contextMenu = page.locator('.zan-grid-context-menu')
    await expect(contextMenu).toBeVisible()

    const toolbarToggleColumns = page.getByTestId('toolbar-toggle-columns')
    await expect(toolbarToggleColumns).toBeVisible()
    await toolbarToggleColumns.focus()

    await expect(contextMenu).toBeHidden()
  })

  test('context submenu opens beside the parent menu without excessive offset', async ({ page }) => {
    await page.goto('/')

    const targetCell = page.locator('tbody tr:not(.zan-grid-virtual-spacer)').nth(1).locator('td[data-field="name"]').first()
    await expect(targetCell).toBeVisible()
    await targetCell.click({ button: 'right' })

    const contextMenu = page.locator('.zan-grid-context-menu').filter({
      has: page.locator('.zan-grid-context-menu-item-label', { hasText: '复制' })
    }).first()
    await expect(contextMenu).toBeVisible()

    const exportItem = contextMenu.getByText('导出')
    await exportItem.hover()

    const submenu = page.locator('.zan-grid-context-submenu')
    await expect(submenu).toBeVisible()

    const parentBox = await contextMenu.boundingBox()
    const submenuBox = await submenu.boundingBox()
    expect(parentBox).toBeTruthy()
    expect(submenuBox).toBeTruthy()

    expect((submenuBox?.x || 0) - ((parentBox?.x || 0) + (parentBox?.width || 0))).toBeLessThanOrEqual(12)
    expect((submenuBox?.x || 0) - ((parentBox?.x || 0) + (parentBox?.width || 0))).toBeGreaterThanOrEqual(-24)
  })

  test('header action menu closes on escape and outside click', async ({ page }) => {
    await page.goto('/')

    const nameHeader = page.locator('.zan-grid-header-main-cell[data-field="name"]').first()
    await openHeaderActionMenu(nameHeader)

    const actionMenu = page.locator('.zan-grid-header-action-menu')
    await expect(actionMenu).toBeVisible()

    await page.keyboard.press('Escape')
    await expect(actionMenu).toBeHidden()

    await openHeaderActionMenu(nameHeader)
    await expect(actionMenu).toBeVisible()

    await page.locator('.zan-grid-status-bar span').first().click()
    await expect(actionMenu).toBeHidden()
  })

  test('header action menu applies conditional formatting to numeric columns', async ({ page }) => {
    await page.goto('/')

    await expect(page.getByTestId('conditional-format-demo')).toHaveCount(0)

    await page.getByTestId('mode-3k').click()
    await expect(page.locator('.demo-stats span').first()).toContainText('3000', { timeout: 120000 })

    const scoreHeader = getMainGrid(page).locator('.zan-grid-header-main-cell[data-field="score"]').first()
    await openHeaderActionMenu(scoreHeader)

    const actionMenu = page.locator('.zan-grid-header-action-menu')
    await expect(actionMenu).toBeVisible()
    await expect(actionMenu).toContainText('条件格式')
    await actionMenu.getByTestId('header-action-conditional-data-bar').click()

    const scoreCell = getMainGrid(page).locator('tbody tr:not(.zan-grid-virtual-spacer) td[data-field="score"] .zan-grid-conditional-cell').first()
    await expect(scoreCell).toBeVisible()
    await expect(scoreCell).toHaveAttribute('data-conditional-format-type', 'dataBar')
    await expect(scoreCell.locator('[data-conditional-format-bar="true"]')).toBeVisible()

    await openHeaderActionMenu(scoreHeader)
    await page.locator('.zan-grid-header-action-menu').getByTestId('header-action-conditional-color-scale').click()
    await expect(scoreCell).toHaveAttribute('data-conditional-format-type', 'colorScale')
    await expect(scoreCell).toHaveAttribute('data-conditional-format-has-background', 'true')

    await openHeaderActionMenu(scoreHeader)
    await page.locator('.zan-grid-header-action-menu').getByTestId('header-action-conditional-clear').click()
    await expect(getMainGrid(page).locator('tbody tr:not(.zan-grid-virtual-spacer) td[data-field="score"] .zan-grid-conditional-cell')).toHaveCount(0)

    const nameHeader = getMainGrid(page).locator('.zan-grid-header-main-cell[data-field="name"]').first()
    await openHeaderActionMenu(nameHeader)
    await expect(page.locator('.zan-grid-header-action-menu')).not.toContainText('条件格式')
  })

  test('experimental server compatibility filter shrinks virtual scroll range and keeps filtered rows at tail', async ({ page }) => {
    await page.goto('/')

    await page.getByTestId('mode-1m').click()
    await expect(page.locator('.demo-stats span').first()).toContainText('1000000', { timeout: 120000 })

    const body = page.locator('.zan-grid-body').first()
    const fullScrollHeight = await body.evaluate((node) => {
      return (node as HTMLElement).scrollHeight
    })
    expect(fullScrollHeight).toBeGreaterThan(10000000)

    const countryFilter = page.locator('.zan-grid-header-filter-cell[data-field="country"] input').first()
    await expect(countryFilter).toBeVisible()
    await countryFilter.fill('CN')

    const statusBar = page.locator('.zan-grid-status-bar')
    await expect
      .poll(async () => {
        const text = await statusBar.innerText()
        const matched = text.match(/显示:\s*(\d+)/)
        const value = matched ? Number.parseInt(matched[1], 10) : Number.NaN
        if (!Number.isFinite(value) || value <= 0 || value >= 1000000) {
          return Number.NaN
        }
        return value
      }, {
        timeout: 20000,
        intervals: [200, 300, 400]
      })
      .toBeGreaterThan(0)

    await expect
      .poll(async () => {
        return body.evaluate((node) => {
          return (node as HTMLElement).scrollHeight
        })
      }, {
        timeout: 15000,
        intervals: [200, 300, 400]
      })
      .toBeLessThan(fullScrollHeight)

    await body.evaluate((node) => {
      const el = node as HTMLElement
      el.scrollTop = Number.MAX_SAFE_INTEGER
      el.dispatchEvent(new Event('scroll'))
    })
    await page.waitForTimeout(200)

    const scrollClampState = await body.evaluate((node) => {
      const el = node as HTMLElement
      const maxTop = Math.max(0, el.scrollHeight - el.clientHeight)
      return {
        scrollTop: el.scrollTop,
        maxTop
      }
    })
    expect(scrollClampState.scrollTop).toBeLessThanOrEqual(scrollClampState.maxTop + 1)

    await body.evaluate((node) => {
      const el = node as HTMLElement
      el.scrollTop = Math.max(0, el.scrollHeight - el.clientHeight)
      el.dispatchEvent(new Event('scroll'))
    })
    await page.waitForTimeout(300)

    const visibleCountries = await page
      .locator('tbody tr:not(.zan-grid-virtual-spacer) td[data-field="country"] .zan-grid-cell-content')
      .evaluateAll((cells) => {
        return cells.map((cell) => (cell.textContent || '').trim()).filter(text => text.length > 0)
      })

    const visibleIds = await page
      .locator('tbody tr:not(.zan-grid-virtual-spacer) td[data-field="id"] .zan-grid-cell-content')
      .evaluateAll((cells) => {
        return cells
          .map((cell) => Number.parseInt((cell.textContent || '').trim(), 10))
          .filter(value => Number.isFinite(value))
      })

    expect(visibleCountries.length).toBeGreaterThan(0)
    expect(new Set(visibleCountries)).toEqual(new Set(['CN']))
    expect(visibleIds.length).toBeGreaterThan(0)

    const displayedAfterScrollText = await statusBar.innerText()
    const displayedAfterScrollMatched = displayedAfterScrollText.match(/显示:\s*(\d+)/)
    const displayedAfterScroll = displayedAfterScrollMatched ? Number.parseInt(displayedAfterScrollMatched[1], 10) : 0
    expect(displayedAfterScroll).toBeGreaterThan(0)
    expect(displayedAfterScroll).toBeLessThan(1000000)
  })

  test('pinned left cell stays visible above center cells on horizontal scroll', async ({ page }) => {
    await page.goto('/')

    const body = page.locator('.zan-grid-body').first()
    await body.evaluate((node) => {
      const el = node as HTMLElement
      el.scrollLeft = Math.max(0, el.scrollWidth - el.clientWidth)
      node.dispatchEvent(new Event('scroll'))
    })

    await page.waitForTimeout(120)

    const pinnedCell = page.locator('tbody tr:not(.zan-grid-virtual-spacer) td').first()
    await expect(pinnedCell).toBeVisible()

    const zIndex = await pinnedCell.evaluate((node) => Number.parseInt(getComputedStyle(node as Element).zIndex || '0', 10))
    expect(Number.isFinite(zIndex)).toBeTruthy()
    expect(zIndex).toBeGreaterThanOrEqual(3)
  })

  test('filter row remains interactable after heavy horizontal and vertical scroll', async ({ page }) => {
    await page.goto('/')

    const body = page.locator('.zan-grid-body').first()
    await body.evaluate((node) => {
      const el = node as HTMLElement
      el.scrollLeft = Math.max(0, el.scrollWidth - el.clientWidth)
      el.scrollTop = 2200
      node.dispatchEvent(new Event('scroll'))
    })

    await page.waitForTimeout(180)

    const filterInput = page.locator('.zan-grid-header-filter-cell input[type="text"]').first()
    await expect(filterInput).toBeVisible()
    await filterInput.click()
    await filterInput.fill('US')
    await expect(filterInput).toHaveValue('US')
  })

  test('header filter row keeps between secondary input visible long enough to complete range input', async ({ page }) => {
    await page.goto('/')

    const scoreFilterCell = page.locator('.zan-grid-header-filter-cell[data-field="score"]').first()
    await expect(scoreFilterCell).toBeVisible()

    const operator = scoreFilterCell.locator('select').first()
    await operator.selectOption('between')

    await page.waitForTimeout(450)
    await expect(operator).toHaveValue('between')

    const inputs = scoreFilterCell.locator('input')
    await expect(inputs).toHaveCount(2)
    await expect(inputs.nth(1)).toBeVisible()

    await inputs.first().fill('20')
    await inputs.nth(1).fill('25')

    await expect
      .poll(async () => {
        const values = await readMainGridLeafNumericColumnValues(page, 'score')
        return values.length > 0 && values.every(value => value >= 20 && value <= 25)
      }, {
        timeout: 10000,
        intervals: [150, 250, 400]
      })
      .toBeTruthy()
  })

  test('header remains stable during resize drag', async ({ page }) => {
    await page.goto('/')

    const body = page.locator('.zan-grid-body').first()
    await body.evaluate((node) => {
      const el = node as HTMLElement
      el.scrollLeft = Math.max(0, Math.floor((el.scrollWidth - el.clientWidth) * 0.6))
      node.dispatchEvent(new Event('scroll'))
    })
    await page.waitForTimeout(120)

    const header = page.locator('.zan-grid-header-main-cell').nth(3)
    const headerBoxBefore = await header.boundingBox()
    expect(headerBoxBefore).toBeTruthy()

    const resizer = header.locator('.zan-grid-col-resizer')
    const resizeBox = await resizer.boundingBox()
    expect(resizeBox).toBeTruthy()

    await page.mouse.move((resizeBox?.x || 0) + 3, (resizeBox?.y || 0) + (resizeBox?.height || 16) / 2)
    await page.mouse.down()
    await page.mouse.move((resizeBox?.x || 0) + 90, (resizeBox?.y || 0) + (resizeBox?.height || 16) / 2, { steps: 8 })
    await page.mouse.up()

    await page.waitForTimeout(120)
    const headerBoxAfter = await header.boundingBox()
    expect(headerBoxAfter).toBeTruthy()
    expect(Math.abs((headerBoxAfter?.y || 0) - (headerBoxBefore?.y || 0))).toBeLessThanOrEqual(2)
  })

  test('pinned header and filter stay aligned after heavy horizontal scroll', async ({ page }) => {
    await page.goto('/')

    const body = page.locator('.zan-grid-body').first()
    await body.evaluate((node) => {
      const el = node as HTMLElement
      el.scrollLeft = Math.max(0, el.scrollWidth - el.clientWidth)
      el.dispatchEvent(new Event('scroll'))
    })
    await page.waitForTimeout(180)

    const pinnedHeader = page.locator('.zan-grid-header-main-cell[data-field="id"]').first()
    const pinnedFilter = page.locator('.zan-grid-header-filter-cell[data-field="id"]').first()
    await expect(pinnedHeader).toBeVisible()
    await expect(pinnedFilter).toBeVisible()

    const headerBox = await pinnedHeader.boundingBox()
    const filterBox = await pinnedFilter.boundingBox()
    expect(headerBox).toBeTruthy()
    expect(filterBox).toBeTruthy()
    expect(Math.abs((filterBox?.x || 0) - (headerBox?.x || 0))).toBeLessThanOrEqual(1)
  })

  test('right edge header and body columns stay aligned with scrollbar compensation', async ({ page }) => {
    await page.goto('/')

    const body = page.locator('.zan-grid-body').first()
    await body.evaluate((node) => {
      const el = node as HTMLElement
      el.scrollLeft = Math.max(0, el.scrollWidth - el.clientWidth)
      el.scrollTop = Math.max(0, el.scrollHeight - el.clientHeight)
      el.dispatchEvent(new Event('scroll'))
    })
    await page.waitForTimeout(220)

    const headerCell = page.locator('thead .zan-grid-header-main-cell[data-field="metric_32"]').first()
    const bodyCell = page.locator('tbody tr:not(.zan-grid-virtual-spacer) td[data-field="metric_32"]').first()

    await expect(headerCell).toBeVisible()
    await expect(bodyCell).toBeVisible()

    const headerBox = await headerCell.boundingBox()
    const bodyBox = await bodyCell.boundingBox()
    expect(headerBox).toBeTruthy()
    expect(bodyBox).toBeTruthy()

    expect(Math.abs((headerBox?.x || 0) - (bodyBox?.x || 0))).toBeLessThanOrEqual(2)
    expect(Math.abs((headerBox?.width || 0) - (bodyBox?.width || 0))).toBeLessThanOrEqual(2)
  })

  test('right edge alignment remains correct after viewport resize', async ({ page }) => {
    await page.goto('/')

    await page.setViewportSize({ width: 1280, height: 760 })

    const body = page.locator('.zan-grid-body').first()
    await body.evaluate((node) => {
      const el = node as HTMLElement
      el.scrollTop = Math.max(0, el.scrollHeight - el.clientHeight)
      el.scrollLeft = Math.max(0, el.scrollWidth - el.clientWidth)
      el.dispatchEvent(new Event('scroll'))
    })
    await page.waitForTimeout(240)

    await page.setViewportSize({ width: 1600, height: 900 })
    await body.evaluate((node) => {
      const el = node as HTMLElement
      el.scrollTop = Math.max(0, el.scrollHeight - el.clientHeight)
      el.scrollLeft = Math.max(0, el.scrollWidth - el.clientWidth)
      el.dispatchEvent(new Event('scroll'))
    })
    await page.waitForTimeout(240)

    const headerCell = page.locator('thead .zan-grid-header-main-cell[data-field="metric_32"]').first()
    const bodyCell = page.locator('tbody tr:not(.zan-grid-virtual-spacer) td[data-field="metric_32"]').first()

    await expect(headerCell).toBeVisible()
    await expect(bodyCell).toBeVisible()

    const headerBox = await headerCell.boundingBox()
    const bodyBox = await bodyCell.boundingBox()
    expect(headerBox).toBeTruthy()
    expect(bodyBox).toBeTruthy()

    expect(Math.abs((headerBox?.x || 0) - (bodyBox?.x || 0))).toBeLessThanOrEqual(2)
    expect(Math.abs((headerBox?.width || 0) - (bodyBox?.width || 0))).toBeLessThanOrEqual(2)
  })

  test('pinned left header x remains stable across horizontal extremes', async ({ page }) => {
    await page.goto('/')

    const body = page.locator('.zan-grid-body').first()
    const pinnedHeader = page.locator('.zan-grid-header-main-cell[data-field="id"]').first()
    await expect(pinnedHeader).toBeVisible()

    const before = await pinnedHeader.boundingBox()
    expect(before).toBeTruthy()

    await body.evaluate((node) => {
      const el = node as HTMLElement
      el.scrollLeft = Math.max(0, el.scrollWidth - el.clientWidth)
      el.dispatchEvent(new Event('scroll'))
    })
    await page.waitForTimeout(140)

    await body.evaluate((node) => {
      const el = node as HTMLElement
      el.scrollLeft = 0
      el.dispatchEvent(new Event('scroll'))
    })
    await page.waitForTimeout(140)

    const after = await pinnedHeader.boundingBox()
    expect(after).toBeTruthy()
    expect(Math.abs((after?.x || 0) - (before?.x || 0))).toBeLessThanOrEqual(1)
  })

  test('editing cell exits when clicking outside', async ({ page }) => {
    await page.goto('/')

    const targetCell = page.locator('tbody tr:not(.zan-grid-virtual-spacer)').nth(1).locator('td[data-field="name"]').first()
    await expect(targetCell).toBeVisible()

    await targetCell.dblclick()
    const editor = page.locator('.zan-grid-cell-editor').first()
    await expect(editor).toBeVisible()
    await editor.fill('outside-edit-test')

    await page.locator('.demo-toolbar button').first().click()
    await expect(page.locator('.zan-grid-cell-editor')).toHaveCount(0)
  })

  test('editing cell cancels when clicking outside grid area', async ({ page }) => {
    await page.goto('/')

    const targetCell = page.locator('tbody tr:not(.zan-grid-virtual-spacer)').nth(1).locator('td[data-field="name"]').first()
    await expect(targetCell).toBeVisible()
    const beforeText = ((await targetCell.locator('.zan-grid-cell-content').textContent()) || '').trim()
    expect(beforeText.length).toBeGreaterThan(0)

    await targetCell.dblclick()
    const editor = page.locator('.zan-grid-cell-editor').first()
    await expect(editor).toBeVisible()
    await editor.fill('outside-grid-click')

    await page.locator('h1').click()
    await expect(page.locator('.zan-grid-cell-editor')).toHaveCount(0)
    await expect(targetCell.locator('.zan-grid-cell-content')).toHaveText(beforeText)
  })

  test('editing cell cancels with Escape', async ({ page }) => {
    await page.goto('/')

    const targetCell = page.locator('tbody tr:not(.zan-grid-virtual-spacer)').nth(1).locator('td[data-field="name"]').first()
    await expect(targetCell).toBeVisible()

    const beforeText = ((await targetCell.locator('.zan-grid-cell-content').textContent()) || '').trim()
    expect(beforeText.length).toBeGreaterThan(0)

    await targetCell.dblclick()
    const editor = page.locator('.zan-grid-cell-editor').first()
    await expect(editor).toBeVisible()
    await editor.fill('should-cancel-by-escape')
    await editor.press('Escape')

    await expect(page.locator('.zan-grid-cell-editor')).toHaveCount(0)
    await expect(targetCell.locator('.zan-grid-cell-content')).toHaveText(beforeText)
  })

  test('experimental server compatibility header menu sort updates tail row order', async ({ page }) => {
    test.setTimeout(180000)
    await page.goto('/')

    await page.getByTestId('mode-1m').click()
    await expect(page.locator('.demo-stats span').first()).toContainText('1000000', { timeout: 120000 })

    const body = page.locator('.zan-grid-body').first()

    const sortByIdDescFromHeaderMenu = async () => {
      const idHeader = page.locator('.zan-grid-header-main-cell').filter({ hasText: 'ID' }).first()
      await expect(idHeader).toBeVisible()
      await openHeaderActionMenu(idHeader)
      await expect(page.locator('.zan-grid-header-action-menu')).toBeVisible()
      await page.locator('.zan-grid-header-action-menu').getByTestId('header-action-sort-desc').click()
    }

    await sortByIdDescFromHeaderMenu()

    await body.evaluate((node) => {
      const el = node as HTMLElement
      el.scrollTop = Math.max(0, el.scrollHeight - el.clientHeight)
      el.dispatchEvent(new Event('scroll'))
    })

    await expect
      .poll(async () => {
        await body.evaluate((node) => {
          const el = node as HTMLElement
          el.scrollTop = Math.max(0, el.scrollHeight - el.clientHeight)
          el.dispatchEvent(new Event('scroll'))
        })

        const texts = await page
          .locator('tbody tr:not(.zan-grid-virtual-spacer) td[data-field="id"] .zan-grid-cell-content')
          .allTextContents()

        const numericTexts = texts
          .map(text => text.trim())
          .filter(text => text !== '' && !text.startsWith('加载中'))

        if (numericTexts.length === 0) {
          return Number.NaN
        }

        const parsed = Number.parseInt(numericTexts[numericTexts.length - 1], 10)
        return Number.isFinite(parsed) ? parsed : Number.NaN
      }, {
        timeout: 15000,
        intervals: [150, 250, 350]
      })
      .toBeGreaterThan(0)

    const tailIdTexts = await page
      .locator('tbody tr:not(.zan-grid-virtual-spacer) td[data-field="id"] .zan-grid-cell-content')
      .allTextContents()
    const tailNumericTexts = tailIdTexts
      .map(text => text.trim())
      .filter(text => text !== '' && !text.startsWith('加载中'))
    const tailId = Number.parseInt(tailNumericTexts[tailNumericTexts.length - 1] || '', 10)
    expect(Number.isFinite(tailId)).toBeTruthy()
    expect(tailId).toBeLessThan(10000)
  })

  test('100k experimental server compatibility header menu sort desc changes first visible id', async ({ page }) => {
    await page.goto('/')

    await page.getByTestId('mode-100k').click()
    await expect(page.locator('.demo-stats span').first()).toContainText('100000', { timeout: 120000 })

    const firstIdCell = page
      .locator('tbody tr:not(.zan-grid-virtual-spacer) td[data-field="id"] .zan-grid-cell-content')
      .first()
    await expect(firstIdCell).toBeVisible()

    const initialFirstId = Number.parseInt(((await firstIdCell.textContent()) || '').trim(), 10)
    expect(Number.isFinite(initialFirstId)).toBeTruthy()

    const idHeader = page.locator('.zan-grid-header-main-cell').filter({ hasText: 'ID' }).first()
    await openHeaderActionMenu(idHeader)
    await expect(page.locator('.zan-grid-header-action-menu')).toBeVisible()
    await page.locator('.zan-grid-header-action-menu').getByTestId('header-action-sort-desc').click()

    await expect
      .poll(async () => {
        const text = ((await firstIdCell.textContent()) || '').trim()
        const parsed = Number.parseInt(text, 10)
        return Number.isFinite(parsed) ? parsed : Number.NaN
      }, {
        timeout: 15000,
        intervals: [120, 220, 320]
      })
      .toBeGreaterThan(90000)
  })

  test('1m experimental server compatibility simple sort on score desc stays responsive', async ({ page }) => {
    await page.goto('/')

    await page.getByTestId('mode-1m').click()
    await expect(page.locator('.demo-stats span').first()).toContainText('1000000', { timeout: 120000 })

    const scoreHeader = page.locator('.zan-grid-header-main-cell').filter({ hasText: '分数' }).first()
    await expect(scoreHeader).toBeVisible()

    await openHeaderActionMenu(scoreHeader)
    await expect(page.locator('.zan-grid-header-action-menu')).toBeVisible()
    await page.locator('.zan-grid-header-action-menu').getByTestId('header-action-sort-desc').click()

    const firstScoreCell = page
      .locator('tbody tr:not(.zan-grid-virtual-spacer) td[data-field="score"] .zan-grid-cell-content')
      .first()

    await expect
      .poll(async () => {
        const text = ((await firstScoreCell.textContent()) || '').trim()
        const value = Number.parseInt(text, 10)
        return Number.isFinite(value) ? value : Number.NaN
      }, {
        timeout: 12000,
        intervals: [120, 220, 320]
      })
      .toBe(100)
  })

  test('1m experimental server compatibility double sort country asc then id desc stays responsive', async ({ page }) => {
    await page.goto('/')

    await page.getByTestId('mode-1m').click()
    await expect(page.locator('.demo-stats span').first()).toContainText('1000000', { timeout: 120000 })

    const countryHeader = page.locator('.zan-grid-header-main-cell').filter({ hasText: '国家' }).first()
    await expect(countryHeader).toBeVisible()
    await openHeaderActionMenu(countryHeader)
    await expect(page.locator('.zan-grid-header-action-menu')).toBeVisible()
    await page.locator('.zan-grid-header-action-menu').getByTestId('header-action-sort-asc').click()

    const idHeader = page.locator('.zan-grid-header-main-cell').filter({ hasText: 'ID' }).first()
    await expect(idHeader).toBeVisible()
    await openHeaderActionMenu(idHeader)
    await expect(page.locator('.zan-grid-header-action-menu')).toBeVisible()
    await page.locator('.zan-grid-header-action-menu').getByTestId('header-action-sort-desc').click()

    const firstCountryCell = page
      .locator('tbody tr:not(.zan-grid-virtual-spacer) td[data-field="country"] .zan-grid-cell-content')
      .first()
    const firstIdCell = page
      .locator('tbody tr:not(.zan-grid-virtual-spacer) td[data-field="id"] .zan-grid-cell-content')
      .first()

    await expect
      .poll(async () => {
        const country = ((await firstCountryCell.textContent()) || '').trim()
        const id = Number.parseInt(((await firstIdCell.textContent()) || '').trim(), 10)
        if (!country || !Number.isFinite(id)) {
          return ''
        }
        return `${country}:${id}`
      }, {
        timeout: 12000,
        intervals: [120, 220, 320]
      })
      .toBe('CN:1000000')
  })

  test('1m experimental server compatibility double sort status asc then id desc stays responsive', async ({ page }) => {
    await page.goto('/')

    await page.getByTestId('mode-1m').click()
    await expect(page.locator('.demo-stats span').first()).toContainText('1000000', { timeout: 120000 })

    await page.waitForFunction(() => {
      const ref = (window as any).__zanGridApiRef
      return !!ref?.value?.setSortModel
    })

    await page.evaluate(() => {
      const gridApiRef = (window as any).__zanGridApiRef
      gridApiRef?.value?.setSortModel([
        { field: 'status', sort: 'asc' },
        { field: 'id', sort: 'desc' }
      ])
    })

    const firstIdCell = page
      .locator('tbody tr:not(.zan-grid-virtual-spacer) td[data-field="id"] .zan-grid-cell-content')
      .first()

    await expect
      .poll(async () => {
        const id = Number.parseInt(((await firstIdCell.textContent()) || '').trim(), 10)
        return Number.isFinite(id) ? id : Number.NaN
      }, {
        timeout: 12000,
        intervals: [120, 220, 320]
      })
      .toBeGreaterThan(990000)

    const firstId = Number.parseInt(((await firstIdCell.textContent()) || '').trim(), 10)
    expect((firstId - 1) % 3).toBe(0)
  })

  test('switching 1m to 100k keeps row range consistent', async ({ page }) => {
    test.setTimeout(180000)
    await page.goto('/')

    await page.getByTestId('mode-1m').click()
    await expect(page.locator('.demo-stats span').first()).toContainText('1000000', { timeout: 120000 })

    const body = page.locator('.zan-grid-body').first()
    await body.evaluate((node) => {
      const el = node as HTMLElement
      el.scrollTop = Math.max(0, el.scrollHeight - el.clientHeight)
      el.dispatchEvent(new Event('scroll'))
    })

    await page.waitForTimeout(240)

    await page.getByTestId('mode-100k').click()
    await expect(page.locator('.demo-stats span').first()).toContainText('100000', { timeout: 120000 })

    await body.evaluate((node) => {
      const el = node as HTMLElement
      el.scrollTop = Math.max(0, el.scrollHeight - el.clientHeight)
      el.dispatchEvent(new Event('scroll'))
    })

    await expect
      .poll(async () => {
        const texts = await page
          .locator('tbody tr:not(.zan-grid-virtual-spacer) td[data-field="id"] .zan-grid-cell-content')
          .allTextContents()
        const numericTexts = texts
          .map(text => text.trim())
          .filter(text => text !== '' && !text.startsWith('加载中'))
        const parsed = Number.parseInt(numericTexts[numericTexts.length - 1] || '', 10)
        return Number.isFinite(parsed) ? parsed : Number.NaN
      }, {
        timeout: 15000,
        intervals: [150, 250, 350]
      })
      .toBeGreaterThan(90000)

    const tailIdTexts = await page
      .locator('tbody tr:not(.zan-grid-virtual-spacer) td[data-field="id"] .zan-grid-cell-content')
      .allTextContents()
    const tailNumericTexts = tailIdTexts
      .map(text => text.trim())
      .filter(text => text !== '' && !text.startsWith('加载中'))
    const tailId = Number.parseInt(tailNumericTexts[tailNumericTexts.length - 1] || '', 10)
    expect(Number.isFinite(tailId)).toBeTruthy()
    expect(tailId).toBeLessThanOrEqual(100000)
  })

  test('header menu aggregation shows pinned bottom totals', async ({ page }) => {
    await page.goto('/')

    const scoreHeader = page.locator('.zan-grid-header-main-cell').filter({ hasText: '分数' }).first()
    await expect(scoreHeader).toBeVisible()
    await openFullHeaderMenu(scoreHeader)
    await switchHeaderMenuTab(page, 'aggregate')

    const aggSelect = page.locator('.zan-grid-header-menu-select').first()
    await expect(aggSelect).toBeVisible()
    await aggSelect.selectOption('sum')

    await page.locator('.zan-grid-body').first().click({ position: { x: 20, y: 200 } })

    const bottomCell = page.locator('tfoot .zan-grid-pinned-bottom-row td[data-field="score"] .zan-grid-pinned-bottom-value').first()
    await expect(bottomCell).toBeVisible()
    const valueText = ((await bottomCell.textContent()) || '').trim()
    expect(valueText.length).toBeGreaterThan(0)
  })

  test('experimental server compatibility aggregation footer exposes full-scope hint and full count', async ({ page }) => {
    await page.goto('/')

    await page.getByTestId('mode-100k').click()
    await expect(page.locator('.demo-stats span').first()).toContainText('100000', { timeout: 120000 })

    const scoreHeader = page.locator('.zan-grid-header-main-cell').filter({ hasText: '分数' }).first()
    await expect(scoreHeader).toBeVisible()
    await openFullHeaderMenu(scoreHeader)
    await switchHeaderMenuTab(page, 'aggregate')

    const aggSelect = page.locator('.zan-grid-header-menu-select').first()
    await expect(aggSelect).toBeVisible()
    await aggSelect.selectOption('count')

    await page.locator('.zan-grid-body').first().click({ position: { x: 20, y: 200 } })

    const statusBar = page.locator('.zan-grid-status-bar')
    await expect(statusBar).toContainText('页脚聚合使用服务端全量汇总（100000 行）', { timeout: 12000 })

    const bottomCell = page.locator('tfoot .zan-grid-pinned-bottom-row td[data-field="score"] .zan-grid-pinned-bottom-value').first()
    await expect(bottomCell).toBeVisible()
    await expect(bottomCell).toHaveText('100000')
  })

  test('experimental server compatibility aggregation summary keeps full-scope hint after filter', async ({ page }) => {
    await page.goto('/')

    await page.getByTestId('mode-100k').click()
    await expect(page.locator('.demo-stats span').first()).toContainText('100000', { timeout: 120000 })

    const countryFilter = page.locator('.zan-grid-header-filter-cell[data-field="country"] input').first()
    await expect(countryFilter).toBeVisible()
    await countryFilter.fill('CN')

    const statusBar = page.locator('.zan-grid-status-bar')
    await expect
      .poll(async () => {
        const text = await statusBar.innerText()
        const matched = text.match(/显示:\s*(\d+)/)
        const value = matched ? Number.parseInt(matched[1], 10) : Number.NaN
        return Number.isFinite(value) && value > 0 && value < 100000
      }, {
        timeout: 20000,
        intervals: [200, 300, 400]
      })
      .toBeTruthy()

    const scoreHeader = page.locator('.zan-grid-header-main-cell').filter({ hasText: '分数' }).first()
    await expect(scoreHeader).toBeVisible()
    await openFullHeaderMenu(scoreHeader)
    await switchHeaderMenuTab(page, 'aggregate')

    const aggSelect = page.locator('.zan-grid-header-menu-select').first()
    await expect(aggSelect).toBeVisible()
    await aggSelect.selectOption('count')

    await page.locator('.zan-grid-body').first().click({ position: { x: 20, y: 200 } })

    await expect(statusBar).toContainText('页脚聚合使用服务端全量汇总（14286 行）', { timeout: 8000 })
  })

  test('filtered summary avg uses server full summary value', async ({ page }) => {
    await page.goto('/')

    await page.getByTestId('mode-100k').click()
    await expect(page.locator('.demo-stats span').first()).toContainText('100000', { timeout: 120000 })

    const countryFilter = page.locator('.zan-grid-header-filter-cell[data-field="country"] input').first()
    await expect(countryFilter).toBeVisible()
    await countryFilter.fill('CN')

    const scoreHeader = page.locator('.zan-grid-header-main-cell').filter({ hasText: '分数' }).first()
    await expect(scoreHeader).toBeVisible()
    await openFullHeaderMenu(scoreHeader)
    await switchHeaderMenuTab(page, 'aggregate')

    const aggSelect = page.locator('.zan-grid-header-menu-select').first()
    await expect(aggSelect).toBeVisible()
    await aggSelect.selectOption('avg')

    await page.locator('.zan-grid-body').first().click({ position: { x: 20, y: 200 } })

    const bottomCell = page.locator('tfoot .zan-grid-pinned-bottom-row td[data-field="score"] .zan-grid-pinned-bottom-value').first()
    await expect(bottomCell).toBeVisible()

    await expect
      .poll(async () => {
        const text = ((await bottomCell.textContent()) || '').trim()
        const matched = text.match(/-?\d+(?:\.\d+)?/)
        const value = matched ? Number.parseFloat(matched[0]) : Number.NaN
        return Number.isFinite(value) ? value : Number.NaN
      }, {
        timeout: 12000,
        intervals: [120, 220, 320]
      })
      .toBeCloseTo(50.5, 2)
  })

  test('custom aggregate formula shows structured variables and inserts token at caret in header and sidebar', async ({ page }) => {
    await page.goto('/')

    await page.getByTestId('mode-3k').click()
    await expect(page.locator('.demo-stats span').first()).toContainText('3000', { timeout: 120000 })

    const scoreHeader = page.locator('.zan-grid-header-main-cell[data-field="score"]').first()
    const totalHeader = page.locator('.zan-grid-header-main-cell[data-field="total"]').first()
    await expect(scoreHeader).toBeVisible()
    await expect(totalHeader).toBeVisible()

    await openFullHeaderMenu(scoreHeader)
    await switchHeaderMenuTab(page, 'aggregate')
    await page.locator('.zan-grid-header-menu-select').first().selectOption('sum')

    await openFullHeaderMenu(totalHeader)
    await switchHeaderMenuTab(page, 'aggregate')
    await page.locator('.zan-grid-header-menu-select').first().selectOption('custom')

    const headerMenu = page.locator('.zan-grid-header-menu')
    const formulaInput = headerMenu.locator('.zan-grid-filter-input').first()
    await expect(formulaInput).toBeVisible()
    await expect(headerMenu).toContainText('引用格式：直接使用字段名')
    const headerCurrentColumnCard = headerMenu.locator('.zan-grid-aggregate-current-card')
    await expect(headerCurrentColumnCard).toContainText('Total')
    await expect(headerCurrentColumnCard.locator('.zan-grid-aggregate-current-field')).toHaveText('total')
    await expect(headerMenu).toContainText('可引用变量')
    await expect(headerMenu.locator('.zan-grid-aggregate-quick-label')).toHaveText('快捷插入')
    await expect(headerMenu.locator('.zan-grid-aggregate-preview-label')).toHaveText('公式预览')
    await expect(headerMenu.locator('.zan-grid-aggregate-preview-value')).toHaveText('请输入公式')

    const headerVariableSelect = headerMenu.getByTestId('aggregate-formula-select-total').first()
    await expect(headerVariableSelect).toBeVisible()
    await expect(headerVariableSelect.locator('option[value="score"]')).toHaveText('分数 | score')
    await headerVariableSelect.selectOption('score')
    await expect(formulaInput).toHaveValue('score')
    await expect(headerMenu.locator('.zan-grid-aggregate-preview-value')).toContainText('结果：')

    await formulaInput.fill('count 10')
    await formulaInput.evaluate((input) => {
      const element = input as HTMLInputElement
      element.focus()
      element.setSelectionRange(6, 6)
      element.dispatchEvent(new Event('select', { bubbles: true }))
    })
    await headerVariableSelect.selectOption('score')
    await expect(formulaInput).toHaveValue('count score 10')
    const headerPlusQuickToken = page.getByTestId('aggregate-formula-quick-token-total-plus').first()
    await expect(headerPlusQuickToken).toBeVisible()
    await headerPlusQuickToken.click()
    await expect(formulaInput).toHaveValue('count score + 10')

    await page.locator('.zan-grid-body').first().click({ position: { x: 20, y: 200 } })

    await page.getByTestId('toolbar-toggle-aggregates').click()
    const sideBar = page.locator('.zan-grid-sidebar')
    await expect(sideBar).toBeVisible()

    const sideScoreItem = sideBar.locator('.zan-grid-side-aggregate-item').filter({ hasText: '分数' }).first()
    const sideTotalItem = sideBar.locator('.zan-grid-side-aggregate-item').filter({ hasText: 'Total' }).first()
    await expect(sideScoreItem).toBeVisible()
    await expect(sideTotalItem).toBeVisible()

    await sideScoreItem.locator('.zan-grid-side-select').selectOption('sum')
    await sideTotalItem.locator('.zan-grid-side-select').selectOption('custom')

    const sideFormulaInput = sideTotalItem.locator('.zan-grid-filter-input').first()
    await expect(sideFormulaInput).toBeVisible()
    await expect(sideFormulaInput).toHaveValue('count score + 10')
    const sideCurrentColumnCard = sideTotalItem.locator('.zan-grid-aggregate-current-card')
    await expect(sideCurrentColumnCard).toContainText('Total')
    await expect(sideCurrentColumnCard.locator('.zan-grid-aggregate-current-field')).toHaveText('total')
    await expect(sideTotalItem.locator('.zan-grid-aggregate-quick-label')).toHaveText('快捷插入')
    await expect(sideTotalItem.locator('.zan-grid-aggregate-preview-label')).toHaveText('公式预览')
    await expect(sideTotalItem.locator('.zan-grid-aggregate-preview-value')).toHaveText('未知字段 count')

    const sideVariableSelect = sideTotalItem.getByTestId('aggregate-formula-select-total')
    await expect(sideVariableSelect).toBeVisible()
    await expect(sideVariableSelect.locator('option[value="score"]')).toHaveText('分数 | score')

    await sideFormulaInput.fill('count 10')
    await sideFormulaInput.evaluate((input) => {
      const element = input as HTMLInputElement
      element.focus()
      element.setSelectionRange(6, 6)
      element.dispatchEvent(new Event('select', { bubbles: true }))
    })
    await sideVariableSelect.selectOption('score')
    await expect(sideFormulaInput).toHaveValue('count score 10')
    const sidePlusQuickToken = sideTotalItem.getByTestId('aggregate-formula-quick-token-total-plus')
    await expect(sidePlusQuickToken).toBeVisible()
    await sidePlusQuickToken.click()
    await expect(sideFormulaInput).toHaveValue('count score + 10')
  })

  test('1m virtual scroll reaches tail rows', async ({ page }) => {
    test.setTimeout(180000)
    await page.goto('/')

    await page.getByTestId('mode-1m').click()
    await expect(page.locator('.demo-stats span').first()).toContainText('1000000', { timeout: 120000 })

    const body = page.locator('.zan-grid-body').first()
    await body.evaluate((node) => {
      const el = node as HTMLElement
      el.scrollTop = Math.max(0, el.scrollHeight - el.clientHeight)
      el.dispatchEvent(new Event('scroll'))
    })

    await page.waitForTimeout(220)

    const lastIdCell = page
      .locator('tbody tr:not(.zan-grid-virtual-spacer) td[data-field="id"] .zan-grid-cell-content')
      .last()

    await expect(lastIdCell).toBeVisible()
    const lastIdText = (await lastIdCell.textContent()) || ''
    const lastId = Number.parseInt(lastIdText.trim(), 10)
    expect(Number.isFinite(lastId)).toBeTruthy()
    expect(lastId).toBeGreaterThan(990000)
  })

  test('stress controls toggle and metrics panel remains visible', async ({ page }) => {
    test.setTimeout(180000)
    await page.goto('/')

    await page.getByTestId('mode-100k').click()
    await expect(page.locator('.demo-stats span').first()).toContainText('100000', { timeout: 120000 })

    await page.getByTestId('stress-profile-filter-sort').click()
    await page.getByTestId('metrics-reset').click()

    await page.getByTestId('stress-toggle').click()
    await expect(page.getByTestId('stress-toggle')).toContainText('停止压测')

    await expect(page.locator('.demo-stats')).toContainText('压测(', { timeout: 5000 })
    await expect(page.locator('.demo-stats')).toContainText('工作线程', { timeout: 5000 })

    await page.getByTestId('stress-toggle').click()
    await expect(page.getByTestId('stress-toggle')).toContainText('压测 15 秒')
  })

  test('query trace panel shows start end total rows', async ({ page }) => {
    await page.goto('/')

    await page.getByTestId('mode-1m').click()
    await expect(page.locator('.demo-stats span').first()).toContainText('1000000', { timeout: 120000 })

    await page.getByTestId('trace-toggle').click()
    await expect(page.getByTestId('trace-toggle')).toContainText('追踪开')

    const countryFilter = page.locator('.zan-grid-header-filter-cell[data-field="country"] input').first()
    await expect(countryFilter).toBeVisible()
    await countryFilter.fill('CN')

    const tracePanel = page.getByTestId('query-trace-panel')
    await expect(tracePanel).toBeVisible()
    await expect(page.getByTestId('query-trace-item').first()).toContainText('总数', { timeout: 15000 })
    await expect(page.getByTestId('query-trace-item').first()).toContainText('筛选', { timeout: 15000 })
    await expect(page.getByTestId('query-stage-metrics')).toContainText('阶段均值:', { timeout: 15000 })
  })

  test('header set filter keeps offscreen selections during keyboard navigation and search', async ({ page }) => {
    await page.goto('/')
    await expect(page.locator('.demo-stats span').first()).toContainText('3000')
    await openFullHeaderMenu(getMainGrid(page).locator('.zan-grid-header-main-cell[data-field="name"]').first())
    const list = page.getByTestId('header-set-filter-list')
    const all = page.getByTestId('header-set-select-visible')
    const apply = page.getByTestId('header-set-apply')
    await all.uncheck()
    await expect(apply).toBeDisabled()
    const first = list.locator('input[data-index="0"]')
    await first.press('End')
    const last = list.locator('input[data-index="2999"]')
    await expect(last).toBeFocused()
    expect(await list.locator('label').count()).toBeLessThan(20)
    await last.press('Space')
    await last.press('Shift+Tab')
    await expect(page.getByRole('button', { name: '反选匹配项' })).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(last).toBeFocused()
    await last.press('Home')
    await expect(first).toBeFocused()
    await first.press('PageDown')
    await expect(list.locator('input[data-index="5"]')).toBeFocused()
    await page.getByTestId('header-set-mini-filter').fill('用户 12')
    await all.check()
    await page.getByRole('button', { name: '反选匹配项' }).click()
    await expect(page.getByTestId('header-set-filter-section')).toContainText('已选 1 ')
    await apply.click()
    await expect.poll(() => readMainGridLeafColumnTexts(page, 'name')).toEqual(['用户 3000'])
  })

  test('header set filter menu filters by selected values', async ({ page }) => {
    await page.goto('/')

    await page.getByTestId('mode-100k').click()
    await expect(page.locator('.demo-stats span').first()).toContainText('100000', { timeout: 120000 })

    const countryHeader = page.locator('.zan-grid-header-main-cell[data-field="country"]').first()
    await expect(countryHeader).toBeVisible()
    await openFullHeaderMenu(countryHeader)

    const setFilterSection = page.getByTestId('header-set-filter-section')
    await expect(setFilterSection).toBeVisible()

    const list = page.getByTestId('header-set-filter-list')
    await expect(list).toContainText('CN')
    await expect(list).toContainText('US')

    const selectVisible = setFilterSection.getByTestId('header-set-select-visible')
    await selectVisible.uncheck()

    const cnOption = list.locator('label', { hasText: 'CN' }).first().locator('input[type="checkbox"]')
    await cnOption.check()

    const sourceSwitch = page.getByTestId('header-set-filter-source')
    await sourceSwitch.getByTestId('header-set-source-full').check()
    await expect(setFilterSection).toContainText('已选 1 ')
    await expect(cnOption).toBeChecked()
    await sourceSwitch.getByTestId('header-set-source-loaded').check()
    await expect(setFilterSection).toContainText('已选 1 ')
    await expect(cnOption).toBeChecked()

    await setFilterSection.getByTestId('header-set-apply').click()

    const statusBar = page.locator('.zan-grid-status-bar')
    await expect
      .poll(async () => {
        const text = await statusBar.innerText()
        const matched = text.match(/显示:\s*(\d+)/)
        const value = matched ? Number.parseInt(matched[1], 10) : Number.NaN
        return Number.isFinite(value) ? value : Number.NaN
      }, {
        timeout: 20000,
        intervals: [200, 300, 400]
      })
      .toBeGreaterThan(0)

    const visibleCountries = await readMainGridLeafColumnTexts(page, 'country')

    expect(visibleCountries.length).toBeGreaterThan(0)
    expect(new Set(visibleCountries)).toEqual(new Set(['CN']))
  })

  test('header set filter supports mini filter and source switch', async ({ page }) => {
    await page.goto('/')

    await page.getByTestId('mode-100k').click()
    await expect(page.locator('.demo-stats span').first()).toContainText('100000', { timeout: 120000 })

    const countryHeader = page.locator('.zan-grid-header-main-cell[data-field="country"]').first()
    await expect(countryHeader).toBeVisible()
    await openFullHeaderMenu(countryHeader)

    const setFilterSection = page.getByTestId('header-set-filter-section')
    await expect(setFilterSection).toBeVisible()

    const sourceSwitch = page.getByTestId('header-set-filter-source')
    await expect(sourceSwitch).toBeVisible()
    await expect(sourceSwitch).toContainText('已加载')
    await expect(sourceSwitch).toContainText('全量')

    const list = page.getByTestId('header-set-filter-list')
    await expect(list).toContainText('CN')

    const selectVisible = setFilterSection.getByTestId('header-set-select-visible')
    await selectVisible.uncheck()

    const miniFilter = setFilterSection.getByTestId('header-set-mini-filter')
    await miniFilter.fill('CN')
    await expect(list).toContainText('CN')
    await expect(list).not.toContainText('US')

    const cnOption = list.locator('label', { hasText: 'CN' }).first().locator('input[type="checkbox"]')
    await cnOption.check()

    await setFilterSection.getByTestId('header-set-apply').click()

    const statusBar = page.locator('.zan-grid-status-bar')
    await expect
      .poll(async () => {
        const text = await statusBar.innerText()
        const matched = text.match(/显示:\s*(\d+)/)
        const value = matched ? Number.parseInt(matched[1], 10) : Number.NaN
        return Number.isFinite(value) ? value : Number.NaN
      }, {
        timeout: 20000,
        intervals: [200, 300, 400]
      })
      .toBeGreaterThan(0)

    const visibleCountries = await readMainGridLeafColumnTexts(page, 'country')

    expect(visibleCountries.length).toBeGreaterThan(0)
    expect(new Set(visibleCountries)).toEqual(new Set(['CN']))
  })

  test('header set filter retries failed requests and ignores late results', async ({ page }) => {
    await page.goto('/')
    await page.getByTestId('mode-100k').click()
    await expect(page.locator('.demo-stats span').first()).toContainText('100000')
    await page.evaluate(() => {
      const datasource = (window as any).__zanGridApiRef.value.$props.serverDatasource
      let calls = 0
      datasource.getSetFilterValues = async () => {
        calls++
        if (calls === 1) throw new Error('Temporary failure')
        if (calls === 2) return new Promise(resolve => { (window as any).finishSlowRequest = resolve })
        return ['Current']
      }
    })
    await openFullHeaderMenu(getMainGrid(page).locator('.zan-grid-header-main-cell[data-field="country"]').first())
    const section = page.getByTestId('header-set-filter-section')
    const full = section.getByTestId('header-set-source-full')
    const loaded = section.getByTestId('header-set-source-loaded')
    await full.click()
    await expect(section.getByRole('alert')).toContainText('加载失败')
    await expect(loaded).toBeChecked()
    await full.check()
    await expect(section.getByTestId('header-set-apply')).toBeDisabled()
    await loaded.check()
    await full.check()
    const list = section.getByTestId('header-set-filter-list')
    await expect(list).toContainText('Current')
    await page.evaluate(() => (window as any).finishSlowRequest(['Stale']))
    await loaded.check()
    await full.check()
    await expect(list).toContainText('Current')
    await expect(section.getByTestId('header-set-apply')).toBeEnabled()
  })

  test('header set filter full source shows larger distinct count than loaded', async ({ page }) => {
    await page.goto('/')

    await page.getByTestId('mode-100k').click()
    await expect(page.locator('.demo-stats span').first()).toContainText('100000', { timeout: 120000 })

    const countryHeader = page.locator('.zan-grid-header-main-cell[data-field="country"]').first()
    await expect(countryHeader).toBeVisible()
    await openFullHeaderMenu(countryHeader)

    const setFilterSection = page.getByTestId('header-set-filter-section')
    await expect(setFilterSection).toBeVisible()

    const sourceSwitch = page.getByTestId('header-set-filter-source')
    await expect(sourceSwitch).toBeVisible()

    const list = page.getByTestId('header-set-filter-list')
    const cnLabel = list.locator('label', { hasText: 'CN' }).first()
    await expect(cnLabel).toBeVisible()

    const parseCount = async () => {
      const text = ((await cnLabel.textContent()) || '').trim()
      const matched = text.match(/(\d+)\s*$/)
      const value = matched ? Number.parseInt(matched[1], 10) : Number.NaN
      return Number.isFinite(value) ? value : Number.NaN
    }

    const loadedCount = await parseCount()
    expect(Number.isFinite(loadedCount)).toBeTruthy()

    await sourceSwitch.getByTestId('header-set-source-full').check()
    await expect
      .poll(async () => {
        const value = await parseCount()
        return Number.isFinite(value) ? value : Number.NaN
      }, {
        timeout: 20000,
        intervals: [200, 300, 500]
      })
      .toBeGreaterThan(loadedCount)
  })

  test('header text condition filter uses textarea lines as separate values', async ({ page }) => {
    await page.goto('/')

    const statusHeader = page.locator('.zan-grid-header-main-cell[data-field="status"]').first()
    await expect(statusHeader).toBeVisible()
    await openFullHeaderMenu(statusHeader)

    await page.getByTestId('header-menu-subtab-condition').click()

    const relationSelect = page.locator('.zan-grid-header-menu-text-relation-row select').first()
    const modeSelect = page.locator('.zan-grid-header-menu-text-condition-row select').first()
    const textarea = page.getByTestId('header-text-condition-textarea')
    await expect(textarea).toBeVisible()
    await expect(relationSelect).toHaveValue('and')
    await expect(modeSelect).toHaveValue('fuzzy')

    await relationSelect.selectOption('or')
    await modeSelect.selectOption('exact')
    await textarea.fill('启用\n暂停')
    await page.getByTestId('header-filter-apply').click()

    const visibleStatuses = await page
      .locator('tbody tr:not(.zan-grid-virtual-spacer) [data-testid="status-pill"]')
      .evaluateAll((cells) => {
        return cells.map((cell) => (cell.textContent || '').trim()).filter(text => text.length > 0)
      })

    expect(visibleStatuses.length).toBeGreaterThan(0)
    expect(new Set(visibleStatuses)).toEqual(new Set(['启用', '暂停']))

    await openFullHeaderMenu(statusHeader)
    await page.getByTestId('header-menu-subtab-condition').click()
    await expect(relationSelect).toHaveValue('or')
    await expect(modeSelect).toHaveValue('exact')
    await expect(textarea).toHaveValue('启用\n暂停')

    await page.getByText('清空筛选').click()
    await expect(relationSelect).toHaveValue('and')
    await expect(modeSelect).toHaveValue('fuzzy')
    await expect(textarea).toHaveValue('')

    await expect
      .poll(async () => {
        const statuses = await page
          .locator('tbody tr:not(.zan-grid-virtual-spacer) [data-testid="status-pill"]')
          .evaluateAll((cells) => {
            return cells.map((cell) => (cell.textContent || '').trim()).filter(text => text.length > 0)
          })
        return new Set(statuses).size
      }, {
        timeout: 10000,
        intervals: [150, 250, 400]
      })
      .toBeGreaterThan(2)

    await openFullHeaderMenu(statusHeader)
    await page.getByTestId('header-menu-subtab-condition').click()
    await expect(relationSelect).toHaveValue('and')
    await expect(modeSelect).toHaveValue('fuzzy')
    await expect(textarea).toHaveValue('')
  })

  test('header number/date filter supports operators', async ({ page }) => {
    await page.goto('/')

    const scoreHeader = page.locator('.zan-grid-header-main-cell[data-field="score"]').first()
    await expect(scoreHeader).toBeVisible()
    await openFullHeaderMenu(scoreHeader)

    const operatorSelect = page.locator('.zan-grid-header-menu-condition-operator').first()
    await expect(operatorSelect).toBeVisible()

    const scoreInputs = page.locator('.zan-grid-header-menu-condition-row input')
    await operatorSelect.selectOption('gt')
    await scoreInputs.first().fill('98')
    await page.getByTestId('header-filter-apply').click()

    const gtScores = await readMainGridLeafNumericColumnValues(page, 'score')
    expect(gtScores.length).toBeGreaterThan(0)
    expect(gtScores.every(value => value > 98)).toBeTruthy()

    await openFullHeaderMenu(scoreHeader)
    await operatorSelect.selectOption('between')
    await scoreInputs.first().fill('20')
    await scoreInputs.nth(1).fill('25')
    await page.getByTestId('header-filter-apply').click()

    const betweenScores = await readMainGridLeafNumericColumnValues(page, 'score')
    expect(betweenScores.length).toBeGreaterThan(0)
    expect(betweenScores.every(value => value >= 20 && value <= 25)).toBeTruthy()

    const createdAtHeader = page.locator('.zan-grid-header-main-cell[data-field="createdAt"]').first()
    await openFullHeaderMenu(createdAtHeader)

    await operatorSelect.selectOption('lt')
    const dateInputs = page.locator('.zan-grid-header-menu-condition-row input')
    await dateInputs.first().fill('2026-01-05')
    await page.getByTestId('header-filter-apply').click()

    const dateValues = await readMainGridLeafColumnTexts(page, 'createdAt')
    expect(dateValues.length).toBeGreaterThan(0)
    expect(dateValues.every(value => value < '2026-01-05')).toBeTruthy()
  })

  test('sidebar number/date filter supports operators', async ({ page }) => {
    await page.goto('/')

    await page.getByTestId('toolbar-toggle-filters').click()

    const sidebar = page.locator('.zan-grid-sidebar').first()
    await expect(sidebar).toBeVisible()

    const scoreItem = sidebar.locator('.zan-grid-side-item').filter({ hasText: '分数' }).first()
    await scoreItem.scrollIntoViewIfNeeded()
    await expect(scoreItem).toBeVisible()

    const scoreOperator = scoreItem.locator('.zan-grid-side-condition-operator').first()
    await scoreOperator.selectOption('gt')
    await scoreItem.locator('input').first().fill('98')

    await expect
      .poll(async () => {
        const values = await readMainGridLeafNumericColumnValues(page, 'score')
        return values.length > 0 && values.every(value => value > 98)
      }, {
        timeout: 10000,
        intervals: [150, 250, 400]
      })
      .toBeTruthy()

    await scoreOperator.selectOption('between')
    const scoreInputs = scoreItem.locator('input')
    await scoreInputs.first().fill('20')
    await scoreInputs.nth(1).fill('25')

    await expect
      .poll(async () => {
        const values = await readMainGridLeafNumericColumnValues(page, 'score')
        return values.length > 0 && values.every(value => value >= 20 && value <= 25)
      }, {
        timeout: 10000,
        intervals: [150, 250, 400]
      })
      .toBeTruthy()

    const createdAtItem = sidebar.locator('.zan-grid-side-item').filter({ hasText: '创建时间' }).first()
    await createdAtItem.scrollIntoViewIfNeeded()
    await expect(createdAtItem).toBeVisible()

    const dateOperator = createdAtItem.locator('.zan-grid-side-condition-operator').first()
    await dateOperator.selectOption('lt')
    await createdAtItem.locator('input').first().fill('2026-01-05')

    await expect
      .poll(async () => {
        const values = await readMainGridLeafColumnTexts(page, 'createdAt')
        return values.length > 0 && values.every(value => value < '2026-01-05')
      }, {
        timeout: 10000,
        intervals: [150, 250, 400]
      })
      .toBeTruthy()
  })

  test('baseline metrics import shows delta stats', async ({ page }) => {
    await page.goto('/')

    await page.getByTestId('mode-100k').click()
    await expect(page.locator('.demo-stats span').first()).toContainText('100000', { timeout: 120000 })

    const baselineInput = page.getByTestId('metrics-baseline-input')

    const firstBaseline = {
      generatedAt: '2026-02-10T00:00:00.000Z',
      rowMode: 100000,
      stressProfile: 'filterSort',
      queryMetrics: {
        avgMs: 18.5,
        p95Ms: 42.2,
        p99Ms: 63.4
      }
    }

    const secondBaseline = {
      generatedAt: '2026-02-10T01:00:00.000Z',
      rowMode: 1000000,
      stressProfile: 'scroll',
      queryMetrics: {
        avgMs: 25.1,
        p95Ms: 50.6,
        p99Ms: 70.3
      }
    }

    await baselineInput.setInputFiles({
      name: 'baseline-1.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(firstBaseline))
    })

    await expect(page.locator('.demo-stats')).toContainText('基线 100000 / 筛选+排序 | 均值差')
    await expect(page.locator('.demo-stats')).toContainText('P95 差值')
    await expect(page.locator('.demo-stats')).toContainText('P99 差值')
    await expect(page.locator('.demo-stats')).toContainText('%')

    await baselineInput.setInputFiles({
      name: 'baseline-2.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(secondBaseline))
    })

    await expect(page.locator('.demo-stats')).toContainText('基线 1000000 / 滚动优先 | 均值差')

    const baselineSelect = page.getByTestId('metrics-baseline-select')
    await expect(baselineSelect.locator('option')).toHaveCount(3)

    const firstBaselineOption = baselineSelect.locator('option').filter({ hasText: '100000 / 筛选+排序' }).first()
    const firstBaselineValue = await firstBaselineOption.getAttribute('value')
    expect(firstBaselineValue).toBeTruthy()
    await baselineSelect.selectOption(firstBaselineValue || '')

    await expect(page.locator('.demo-stats')).toContainText('基线 100000 / 筛选+排序 | 均值差')

    await page.getByTestId('baseline-clear').click()
    await expect(page.locator('.demo-stats')).not.toContainText('基线 100000 / 筛选+排序 | 均值差')
  })

  test('export metrics downloads json file', async ({ page }) => {
    await page.goto('/')

    await page.getByTestId('mode-100k').click()
    await expect(page.locator('.demo-stats span').first()).toContainText('100000', { timeout: 120000 })

    const downloadPromise = page.waitForEvent('download')
    await page.getByTestId('metrics-export').click()
    const download = await downloadPromise

    expect(download.suggestedFilename()).toMatch(/^zan-grid-metrics-\d+\.json$/)
  })

  test('range chart opens from context menu layer and follows selected cell range validity', async ({ page }) => {
    await page.goto('/')

    await page.getByTestId('mode-3k').click()
    await expect(page.locator('.demo-stats span').first()).toContainText('3000', { timeout: 120000 })

    await setDemoRowGroupFields(page, [])

    const chartLayer = page.getByTestId('range-chart-layer')
    const chartContainer = page.getByTestId('range-chart-container')
    await expect(chartLayer).toHaveCount(0)

    const firstNameCell = page.locator('tbody tr:not(.zan-grid-virtual-spacer)').nth(0).locator('td[data-field="name"]').first()
    const secondScoreCell = page.locator('tbody tr:not(.zan-grid-virtual-spacer)').nth(1).locator('td[data-field="score"]').first()

    await dragRange(page, firstNameCell, secondScoreCell)

    await expect.poll(async () => {
      return page.evaluate(() => {
        const data = (window as any).__zanGridApiRef?.value?.getSelectedRangeData?.()
        return data
          ? {
              fieldOrder: data.fieldOrder,
              rowCount: data.rows.length
            }
          : null
      })
    }).toEqual({
      fieldOrder: ['name', 'country', 'createdAt', 'status', 'score'],
      rowCount: 2
    })

    await secondScoreCell.click({ button: 'right' })
    const contextMenu = page.locator('.zan-grid-context-menu')
    await expect(contextMenu).toBeVisible()
    await expect.poll(async () => {
      return page.evaluate(() => {
        const data = (window as any).__zanGridApiRef?.value?.getSelectedRangeData?.()
        return data
          ? {
              fieldOrder: data.fieldOrder,
              rowCount: data.rows.length
            }
          : null
      })
    }).toEqual({
      fieldOrder: ['name', 'country', 'createdAt', 'status', 'score'],
      rowCount: 2
    })
    await contextMenu.getByText('打开范围图表').click()

    await expect(chartLayer).toBeVisible()
    const chartDialogBox = await page.locator('.zan-grid-demo-range-chart-layer').boundingBox()
    expect(chartDialogBox).toBeTruthy()
    expect(Math.abs(((chartDialogBox?.x || 0) + (chartDialogBox?.width || 0) / 2) - 800)).toBeLessThanOrEqual(16)
    expect(Math.abs(((chartDialogBox?.y || 0) + (chartDialogBox?.height || 0) / 2) - 450)).toBeLessThanOrEqual(16)
    await expect(page.getByTestId('range-chart-status')).toContainText('类目列：姓名')
    await expect(chartContainer).toBeVisible()
    await expect(chartContainer.locator('svg')).toBeVisible()
    await expect.poll(async () => {
      return chartContainer.evaluate((node) => {
        const container = node as HTMLElement
        const svg = container.querySelector('svg')
        if (!svg) {
          return null
        }
        const containerRect = container.getBoundingClientRect()
        const svgRect = svg.getBoundingClientRect()
        return {
          containerWidth: Math.round(containerRect.width),
          containerHeight: Math.round(containerRect.height),
          svgWidth: Math.round(svgRect.width),
          svgHeight: Math.round(svgRect.height)
        }
      })
    }).toMatchObject({
      containerWidth: expect.any(Number),
      containerHeight: expect.any(Number),
      svgWidth: expect.any(Number),
      svgHeight: expect.any(Number)
    })
    const firstOpenSize = await chartContainer.evaluate((node) => {
      const container = node as HTMLElement
      const svg = container.querySelector('svg')
      if (!svg) {
        return null
      }
      const containerRect = container.getBoundingClientRect()
      const svgRect = svg.getBoundingClientRect()
      return {
        widthGap: Math.abs(Math.round(containerRect.width) - Math.round(svgRect.width)),
        heightGap: Math.abs(Math.round(containerRect.height) - Math.round(svgRect.height))
      }
    })
    expect(firstOpenSize).toBeTruthy()
    expect(firstOpenSize?.widthGap ?? 999).toBeLessThanOrEqual(6)
    expect(firstOpenSize?.heightGap ?? 999).toBeLessThanOrEqual(6)

    await page.getByTestId('range-chart-type-line').click()
    await expect(page.getByTestId('range-chart-type-line')).toHaveClass(/is-active/)
    await expect(chartContainer.locator('svg')).toBeVisible()
    await page.getByTestId('range-chart-type-area').click()
    await expect(page.getByTestId('range-chart-type-area')).toHaveClass(/is-active/)
    await expect(chartContainer.locator('svg')).toBeVisible()
    await page.getByTestId('range-chart-type-combo').click()
    await expect(page.getByTestId('range-chart-type-combo')).toHaveClass(/is-active/)
    await expect(chartContainer.locator('svg')).toBeVisible()

    await page.keyboard.press('Escape')
    await expect(chartLayer).toHaveCount(0)

    const firstCountryCell = page.locator('tbody tr:not(.zan-grid-virtual-spacer)').nth(0).locator('td[data-field="country"]').first()
    const secondTotalCell = page.locator('tbody tr:not(.zan-grid-virtual-spacer)').nth(1).locator('td[data-field="total"]').first()

    await dragRange(page, firstCountryCell, secondTotalCell)
    await expect.poll(async () => {
      return page.evaluate(() => {
        const data = (window as any).__zanGridApiRef?.value?.getSelectedRangeData?.()
        return data
          ? {
              fieldOrder: data.fieldOrder,
              rowCount: data.rows.length
            }
          : null
      })
    }).toEqual({
      fieldOrder: ['country', 'createdAt', 'status', 'score', 'total'],
      rowCount: 2
    })

    await secondTotalCell.click({ button: 'right' })
    await page.locator('.zan-grid-context-menu').getByText('打开范围图表').click()
    await expect(page.getByTestId('range-chart-status')).toContainText('类目列：国家')
    await expect(chartContainer.locator('svg')).toBeVisible()

    const firstMetricCell = page.locator('tbody tr:not(.zan-grid-virtual-spacer)').nth(0).locator('td[data-field="metric_1"]').first()
    const secondMetricCell = page.locator('tbody tr:not(.zan-grid-virtual-spacer)').nth(1).locator('td[data-field="metric_2"]').first()
    await dragRange(page, firstMetricCell, secondMetricCell)

    await expect(chartLayer).toBeVisible()
    await expect(page.getByTestId('range-chart-status')).toContainText('已保留上一次图表')
    await expect(page.getByTestId('range-chart-status')).toContainText('请重新框选后右键重建')
    await expect(chartContainer.locator('svg')).toBeVisible()

    await firstMetricCell.click({ button: 'right' })
    await expect(page.locator('.zan-grid-context-menu')).not.toContainText('范围图表')

    await page.keyboard.press('Escape')
    await expect(page.getByTestId('range-chart-layer')).toHaveCount(0)
    await expect(chartContainer).toHaveCount(0)
  })

  test('range chart toolbar exposes reset zoom and png svg export', async ({ page }) => {
    await page.goto('/')

    await page.getByTestId('mode-3k').click()
    await expect(page.locator('.demo-stats span').first()).toContainText('3000', { timeout: 120000 })

    await setDemoRowGroupFields(page, [])

    const firstNameCell = page.locator('tbody tr:not(.zan-grid-virtual-spacer)').nth(0).locator('td[data-field="name"]').first()
    const secondScoreCell = page.locator('tbody tr:not(.zan-grid-virtual-spacer)').nth(1).locator('td[data-field="score"]').first()
    await dragRange(page, firstNameCell, secondScoreCell)

    await secondScoreCell.click({ button: 'right' })
    await page.locator('.zan-grid-context-menu').getByText('打开范围图表').click()

    const chartContainer = page.getByTestId('range-chart-container')
    await expect(chartContainer.locator('svg')).toBeVisible()

    const toolbar = chartContainer.locator('button')
    await expect(toolbar.filter({ hasText: '重置缩放' })).toBeVisible()
    await expect(toolbar.filter({ hasText: 'PNG' })).toBeVisible()
    await expect(toolbar.filter({ hasText: 'SVG' })).toBeVisible()

    const downloads: Array<{ filename: string; url: string }> = []
    await page.exposeFunction('__captureRangeChartDownload', (payload: { filename: string; url: string }) => {
      downloads.push(payload)
    })
    await page.evaluate(() => {
      const originalClick = HTMLAnchorElement.prototype.click
      if (!(window as any).__rangeChartDownloadPatched) {
        ;(window as any).__rangeChartDownloadPatched = true
        HTMLAnchorElement.prototype.click = function () {
          const anchor = this as HTMLAnchorElement
          if (anchor.download && anchor.href.startsWith('data:')) {
            void (window as any).__captureRangeChartDownload({
              filename: anchor.download,
              url: anchor.href
            })
          }
          return originalClick.call(this)
        }
      }
    })

    await toolbar.filter({ hasText: 'PNG' }).click()
    await expect.poll(async () => {
      return page.evaluate(() => {
        return (window as any).__zanGridDemoState?.getRangeChartToolbarState?.() || null
      })
    }).toMatchObject({
      downloadCount: 1,
      lastDownloadFilename: 'zan-grid-range-chart.png',
      lastDownloadType: 'image/png'
    })

    await toolbar.filter({ hasText: 'SVG' }).click()
    await expect.poll(async () => {
      return page.evaluate(() => {
        return (window as any).__zanGridDemoState?.getRangeChartToolbarState?.() || null
      })
    }).toMatchObject({
      downloadCount: 2,
      lastDownloadFilename: 'zan-grid-range-chart.svg',
      lastDownloadType: 'image/svg+xml'
    })

    await toolbar.filter({ hasText: '重置缩放' }).click()
    await expect.poll(async () => {
      return page.evaluate(() => {
        return (window as any).__zanGridDemoState?.getRangeChartToolbarState?.() || null
      })
    }).toMatchObject({
      resetZoomCount: 1
    })

    expect(downloads).toHaveLength(2)
    expect(downloads[0]?.filename).toBe('zan-grid-range-chart.png')
    expect(downloads[0]?.url.startsWith('data:image/png')).toBeTruthy()
    expect(downloads[1]?.filename).toBe('zan-grid-range-chart.svg')
    expect(downloads[1]?.url.startsWith('data:image/svg+xml')).toBeTruthy()
  })

  test('state save restore recovers column order and quick filter', async ({ page }) => {
    await page.goto('/')

    await page.getByTestId('mode-3k').click()
    await expect(page.locator('.demo-stats span').first()).toContainText('3000', { timeout: 120000 })

    await setDemoRowGroupFields(page, [])

    await page.evaluate(() => {
      const api = (window as any).__zanGridApiRef?.value
      api?.setColumnOrder?.(['score', 'name', 'country', 'createdAt', 'status', 'id', 'total'])
      api?.setQuickFilter?.('用户 12')
      const state = api?.getState?.()
      if (state?.columns) {
        state.columns = state.columns.map((item: any) => {
          if (item.field === 'score') {
            return { ...item, aggFunc: 'sum' }
          }
          if (item.field === 'total') {
            return { ...item, aggFunc: 'custom', aggFormula: 'score' }
          }
          return item
        })
        api?.applyState?.(state)
      }
    })

    await page.getByTestId('demo-save-state').click()
    await expect(page.getByTestId('saved-state-status')).toHaveText('已保存状态')

    await page.evaluate(() => {
      const api = (window as any).__zanGridApiRef?.value
      api?.setColumnOrder?.(['id', 'name', 'country', 'createdAt', 'status', 'score', 'total'])
      api?.setQuickFilter?.('')
    })

    await page.getByTestId('demo-restore-state').click()
    await expect(page.getByTestId('demo-quick-filter')).toHaveValue('用户 12')

    await expect.poll(async () => {
      return page.evaluate(() => {
        return ((window as any).__zanGridApiRef?.value?.getState?.()?.columns || []).map((item: any) => ({
          field: item.field,
          aggFunc: item.aggFunc,
          aggFormula: item.aggFormula
        }))
      })
    }).toEqual([
      { field: 'score', aggFunc: 'sum', aggFormula: undefined },
      { field: 'name', aggFunc: undefined, aggFormula: undefined },
      { field: 'country', aggFunc: undefined, aggFormula: undefined },
      { field: 'createdAt', aggFunc: undefined, aggFormula: undefined },
      { field: 'status', aggFunc: undefined, aggFormula: undefined },
      { field: 'id', aggFunc: undefined, aggFormula: undefined },
      { field: 'total', aggFunc: 'custom', aggFormula: 'score' },
      { field: 'trend', aggFunc: undefined, aggFormula: undefined },
      { field: 'metric_1', aggFunc: undefined, aggFormula: undefined },
      { field: 'metric_2', aggFunc: undefined, aggFormula: undefined },
      { field: 'metric_3', aggFunc: undefined, aggFormula: undefined },
      { field: 'metric_4', aggFunc: undefined, aggFormula: undefined },
      { field: 'metric_5', aggFunc: undefined, aggFormula: undefined },
      { field: 'metric_6', aggFunc: undefined, aggFormula: undefined },
      { field: 'metric_7', aggFunc: undefined, aggFormula: undefined },
      { field: 'metric_8', aggFunc: undefined, aggFormula: undefined },
      { field: 'metric_9', aggFunc: undefined, aggFormula: undefined },
      { field: 'metric_10', aggFunc: undefined, aggFormula: undefined },
      { field: 'metric_11', aggFunc: undefined, aggFormula: undefined },
      { field: 'metric_12', aggFunc: undefined, aggFormula: undefined },
      { field: 'metric_13', aggFunc: undefined, aggFormula: undefined },
      { field: 'metric_14', aggFunc: undefined, aggFormula: undefined },
      { field: 'metric_15', aggFunc: undefined, aggFormula: undefined },
      { field: 'metric_16', aggFunc: undefined, aggFormula: undefined },
      { field: 'metric_17', aggFunc: undefined, aggFormula: undefined },
      { field: 'metric_18', aggFunc: undefined, aggFormula: undefined },
      { field: 'metric_19', aggFunc: undefined, aggFormula: undefined },
      { field: 'metric_20', aggFunc: undefined, aggFormula: undefined },
      { field: 'metric_21', aggFunc: undefined, aggFormula: undefined },
      { field: 'metric_22', aggFunc: undefined, aggFormula: undefined },
      { field: 'metric_23', aggFunc: undefined, aggFormula: undefined },
      { field: 'metric_24', aggFunc: undefined, aggFormula: undefined },
      { field: 'metric_25', aggFunc: undefined, aggFormula: undefined },
      { field: 'metric_26', aggFunc: undefined, aggFormula: undefined },
      { field: 'metric_27', aggFunc: undefined, aggFormula: undefined },
      { field: 'metric_28', aggFunc: undefined, aggFormula: undefined },
      { field: 'metric_29', aggFunc: undefined, aggFormula: undefined },
      { field: 'metric_30', aggFunc: undefined, aggFormula: undefined },
      { field: 'metric_31', aggFunc: undefined, aggFormula: undefined },
      { field: 'metric_32', aggFunc: undefined, aggFormula: undefined }
    ])
  })

  test('cell context menu exposes copy/export and header action menu can pin current column', async ({ page }) => {
    await page.goto('/')

    await page.getByTestId('mode-3k').click()
    await expect(page.locator('.demo-stats span').first()).toContainText('3000', { timeout: 120000 })
    await setDemoRowGroupFields(page, [])

    const firstScoreCell = page.locator('tbody tr:not(.zan-grid-virtual-spacer)').nth(0).locator('td[data-field="score"]').first()
    await firstScoreCell.click({ button: 'right' })

    const contextMenu = page.locator('.zan-grid-context-menu')
    await expect(contextMenu).toBeVisible()
    await expect(contextMenu).toContainText('复制')
    await expect(contextMenu).toContainText('导出')
    await page.keyboard.press('Escape')

    const scoreHeader = getMainGrid(page).locator('.zan-grid-header-main-cell[data-field="score"]').first()
    await openHeaderActionMenu(scoreHeader)
    const actionMenu = page.locator('.zan-grid-header-action-menu')
    await expect(actionMenu).toBeVisible()
    const pinLeftButton = actionMenu.getByRole('button', { name: '固定到左侧' })
    await expect(pinLeftButton).toBeVisible()
    await pinLeftButton.click()

    await expect.poll(async () => {
      return page.evaluate(() => {
        const columns = (window as any).__zanGridApiRef?.value?.getState?.()?.columns || []
        const scoreColumn = columns.find((item: any) => item.field === 'score')
        return scoreColumn?.pinned || ''
      })
    }).toBe('left')
  })

  test('find api scrolls matched cell into view and activates it', async ({ page }) => {
    await page.goto('/')

    await page.getByTestId('mode-3k').click()
    await expect(page.locator('.demo-stats span').first()).toContainText('3000', { timeout: 120000 })

    await page.evaluate(() => {
      const body = document.querySelector('.zan-grid-body') as HTMLElement | null
      if (body) {
        body.scrollTop = Math.max(0, body.scrollHeight - body.clientHeight)
        body.dispatchEvent(new Event('scroll'))
      }
    })

    await page.waitForTimeout(200)
    const findResult = await page.evaluate(() => {
      return (window as any).__zanGridApiRef?.value?.find?.('启用', 1) || null
    })
    expect(findResult).toEqual({ rowId: 1, field: 'status' })

    const findCell = page.locator('td.is-find-match').filter({ hasText: '启用' }).first()
    await expect(findCell).toBeVisible()
    await expect(findCell).toContainText('启用')

    const bodyBox = await page.locator('.zan-grid-body').first().boundingBox()
    const cellBox = await findCell.boundingBox()
    expect(bodyBox).toBeTruthy()
    expect(cellBox).toBeTruthy()
    expect((cellBox?.y || 0)).toBeGreaterThanOrEqual((bodyBox?.y || 0) - 2)
    expect((cellBox?.y || 0) + (cellBox?.height || 0)).toBeLessThanOrEqual((bodyBox?.y || 0) + (bodyBox?.height || 0) + 2)
  })

  test('single cell copy cut paste and ctrl-enter fill keep user workflow closed', async ({ page, context, browserName }) => {
    test.skip(browserName !== 'chromium', 'clipboard permission setup is only covered in chromium here')
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    await page.goto('/')

    await page.getByTestId('mode-3k').click()
    await expect(page.locator('.demo-stats span').first()).toContainText('3000', { timeout: 120000 })

    await setDemoRowGroupFields(page, [])

    const firstNameCell = page.locator('tbody tr:not(.zan-grid-virtual-spacer)').nth(0).locator('td[data-field="name"]').first()
    await firstNameCell.click()
    await expect(firstNameCell).toBeFocused()
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+C' : 'Control+C')
    await expect.poll(async () => page.evaluate(() => navigator.clipboard.readText())).toContain('用户 1')

    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+X' : 'Control+X')
    await expect.poll(async () => {
      return firstNameCell.locator('.zan-grid-cell-content').textContent()
    }).toBe('')

    const secondNameCell = page.locator('tbody tr:not(.zan-grid-virtual-spacer)').nth(1).locator('td[data-field="name"]').first()
    await secondNameCell.click()
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+V' : 'Control+V')
    await expect.poll(async () => {
      return secondNameCell.locator('.zan-grid-cell-content').textContent()
    }).toContain('用户 1')

    const firstScoreCell = page.locator('tbody tr:not(.zan-grid-virtual-spacer)').nth(0).locator('td[data-field="score"]').first()
    const thirdScoreCell = page.locator('tbody tr:not(.zan-grid-virtual-spacer)').nth(2).locator('td[data-field="score"]').first()
    await firstScoreCell.click()
    await dragRange(page, firstScoreCell, thirdScoreCell)
    await firstScoreCell.click()
    const rangeStateBeforeFill = await page.evaluate(() => {
      const api = (window as any).__zanGridApiRef?.value
      const data = api?.getSelectedRangeData?.() || null
      return data
        ? {
            fieldOrder: data.fieldOrder,
            rowCount: data.rows.length
          }
        : null
    })
    expect(rangeStateBeforeFill).toEqual({
      fieldOrder: ['score'],
      rowCount: 3
    })
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+Enter' : 'Control+Enter')

    await expect.poll(async () => {
      return page.locator('tbody tr:not(.zan-grid-virtual-spacer) td[data-field="score"] .zan-grid-cell-content').evaluateAll((nodes) => {
        return nodes.slice(0, 3).map(node => (node.textContent || '').trim())
      })
    }).toEqual(['1', '1', '1'])
  })

  test('fill handle drag copies source range downward', async ({ page }) => {
    await page.goto('/')

    await page.getByTestId('mode-3k').click()
    await expect(page.locator('.demo-stats span').first()).toContainText('3000', { timeout: 120000 })

    await setDemoRowGroupFields(page, [])

    const firstScoreCell = page.locator('tbody tr:not(.zan-grid-virtual-spacer)').nth(0).locator('td[data-field="score"]').first()
    const secondScoreCell = page.locator('tbody tr:not(.zan-grid-virtual-spacer)').nth(1).locator('td[data-field="score"]').first()
    const fourthScoreCell = page.locator('tbody tr:not(.zan-grid-virtual-spacer)').nth(3).locator('td[data-field="score"]').first()

    await dragRange(page, firstScoreCell, secondScoreCell)

    const fillHandle = secondScoreCell.locator('.zan-grid-fill-handle')
    await expect(fillHandle).toBeVisible()

    const handleBox = await fillHandle.boundingBox()
    const targetBox = await fourthScoreCell.boundingBox()
    expect(handleBox).toBeTruthy()
    expect(targetBox).toBeTruthy()

    await page.mouse.move(
      (handleBox?.x || 0) + (handleBox?.width || 0) / 2,
      (handleBox?.y || 0) + (handleBox?.height || 0) / 2
    )
    await page.mouse.down()
    await page.mouse.move(
      (targetBox?.x || 0) + (targetBox?.width || 0) / 2,
      (targetBox?.y || 0) + (targetBox?.height || 0) / 2,
      { steps: 12 }
    )
    await page.mouse.up()

    await expect.poll(async () => {
      return page.locator('tbody tr:not(.zan-grid-virtual-spacer) td[data-field="score"] .zan-grid-cell-content').evaluateAll((nodes) => {
        return nodes.slice(0, 4).map(node => (node.textContent || '').trim())
      })
    }).toEqual(['1', '2', '1', '2'])
  })

  test('tree data demo uses explicit toggle, keeps ancestors on quick filter and restores expanded state', async ({ page }) => {
    await page.goto('/')

    const treeDemo = page.getByTestId('tree-data-demo')
    await expect(treeDemo).toBeVisible()
    await treeDemo.getByTestId('tree-demo-toggle-panel').click()

    const toggles = treeDemo.getByTestId('tree-data-toggle')
    await expect(toggles.first()).toBeVisible()

    const expandedBefore = await page.evaluate(() => {
      return (window as any).__zanGridDemoState?.getTreeDemoGridState?.()?.expandedTreeRowIds || []
    })
    await toggles.first().click()
    await expect.poll(async () => {
      return page.evaluate(() => {
        return (window as any).__zanGridDemoState?.getTreeDemoGridState?.()?.expandedTreeRowIds || []
      })
    }).not.toEqual(expandedBefore)

    await treeDemo.getByTestId('tree-demo-quick-filter').fill('Master Detail 正式化')
    await expect(treeDemo).toContainText('技术中心')
    await expect(treeDemo).toContainText('Grid 产品线')
    await expect(treeDemo).toContainText('Master Detail 正式化')

    await page.evaluate(() => {
      ;(window as any).__zanGridDemoState?.expandTreeDemoRow?.('dept-tech-grid')
      ;(window as any).__zanGridDemoState?.saveTreeDemoState?.()
    })
    await treeDemo.getByTestId('tree-demo-restore-state').click()

    await expect.poll(async () => {
      return page.evaluate(() => {
        return (window as any).__zanGridDemoState?.getTreeDemoGridState?.()?.expandedTreeRowIds || []
      })
    }).toEqual(expect.arrayContaining(['dept-tech', 'dept-tech-grid']))
  })

  test('tree data demo toggle icon rotates with expanded state', async ({ page }) => {
    await page.goto('/')

    const treeDemo = page.getByTestId('tree-data-demo')
    await treeDemo.getByTestId('tree-demo-toggle-panel').click()

    const toggle = treeDemo.getByTestId('tree-data-toggle').first()
    await expect(toggle).toBeVisible()
    const icon = toggle.locator('.zan-grid-tree-toggle-icon')
    const getToggleBackground = async () => {
      return toggle.evaluate((node) => window.getComputedStyle(node as Element).backgroundColor)
    }
    await expect.poll(getToggleBackground).toBe('rgba(0, 0, 0, 0)')
    await toggle.hover()
    await expect.poll(getToggleBackground).toBe('rgba(0, 0, 0, 0)')

    const beforeLabel = await toggle.getAttribute('aria-label')
    const beforeTransform = await icon.evaluate((node) => window.getComputedStyle(node as Element).transform)

    await toggle.click()
    await expect.poll(async () => {
      return toggle.getAttribute('aria-label')
    }).not.toBe(beforeLabel)
    await expect.poll(async () => {
      return icon.evaluate((node) => window.getComputedStyle(node as Element).transform)
    }).not.toBe(beforeTransform)

    await toggle.click()
    await expect.poll(async () => {
      return toggle.getAttribute('aria-label')
    }).toBe(beforeLabel)
  })

  test('master detail demo expands via explicit toggle and restores saved detail state', async ({ page }) => {
    await page.goto('/')

    const detailDemo = page.getByTestId('master-detail-demo')
    await expect(detailDemo).toBeVisible()
    await detailDemo.getByTestId('detail-demo-toggle-panel').click()

    const firstToggle = detailDemo.getByTestId('master-detail-toggle').first()
    await expect(firstToggle).toBeVisible()
    await firstToggle.click()
    await page.evaluate(() => {
      ;(window as any).__zanGridDemoState?.saveDetailDemoState?.()
    })

    await expect(detailDemo.locator('.zan-grid-detail-header')).toContainText(['联系人', '电话', '收货地址', '备注'])
    await expect.poll(async () => {
      return page.evaluate(() => {
        return (window as any).__zanGridDemoState?.getDetailDemoGridState?.()?.expandedDetailRowIds || []
      })
    }).toEqual(['ord-1001'])

    await detailDemo.getByTestId('detail-demo-collapse-all').click()
    await expect.poll(async () => {
      return page.evaluate(() => {
        return (window as any).__zanGridDemoState?.getDetailDemoGridState?.()?.expandedDetailRowIds || []
      })
    }).toEqual([])

    await detailDemo.getByTestId('detail-demo-restore-state').click()
    await expect.poll(async () => {
      return page.evaluate(() => {
        return (window as any).__zanGridDemoState?.getDetailDemoGridState?.()?.expandedDetailRowIds || []
      })
    }).toEqual(['ord-1001'])
  })

  test('client pivot renders cross-tab columns and totals', async ({ page }) => {
    await page.goto('/')
    await page.getByTestId('mode-3k').click()
    await expect(page.locator('.demo-stats span').first()).toContainText('3000', { timeout: 120000 })

    await page.getByTestId('pivot-toggle').click()
    await expect(page.getByTestId('pivot-toggle')).toContainText('关闭透视')

    await expect(page.locator('.zan-grid-header-main-cell').filter({ hasText: '国家' }).first()).toBeVisible()
    await expect(page.locator('.zan-grid-header-main-cell').filter({ hasText: '分数 (求和)' }).first()).toBeVisible()
    await expect(page.locator('.zan-grid-header-group-cell').filter({ hasText: '启用' }).first()).toBeVisible()
    await expect(page.locator('.zan-grid-header-group-cell').filter({ hasText: '暂停' }).first()).toBeVisible()
    await expect(page.locator('.zan-grid-header-group-cell').filter({ hasText: '禁用' }).first()).toBeVisible()
    await expect(page.locator('.zan-grid-header-group-cell').filter({ hasText: '总计' }).first()).toBeVisible()

    const firstRow = page.locator('tbody tr:not(.zan-grid-virtual-spacer)').first()
    await expect(firstRow.locator('td[data-field="__pivot_group__:country"] .zan-grid-cell-content')).toContainText('CN')
    await expect(firstRow.locator('td[data-field="__pivot_total__::score"] .zan-grid-cell-content')).not.toHaveText('')

    await page.getByTestId('pivot-field-toggle').click()
    await expect(page.locator('.zan-grid-header-group-cell').filter({ hasText: 'CN' }).first()).toBeVisible()
    await expect(page.locator('.zan-grid-header-group-cell').filter({ hasText: 'US' }).first()).toBeVisible()
  })

  test('client pivot state is saved and restored with pivot fields', async ({ page }) => {
    await page.goto('/')
    await page.getByTestId('mode-3k').click()
    await expect(page.locator('.demo-stats span').first()).toContainText('3000', { timeout: 120000 })

    await page.getByTestId('pivot-toggle').click()
    await page.getByTestId('pivot-field-toggle').click()
    await page.getByTestId('demo-save-state').click()

    await expect.poll(async () => {
      return page.evaluate(() => {
        return (window as any).__zanGridDemoState?.getClientDemoGridState?.()?.pivotFields || []
      })
    }).toEqual(['country'])

    await page.getByTestId('pivot-toggle').click()
    await expect(page.getByTestId('pivot-toggle')).toContainText('开启透视')

    await page.getByTestId('demo-restore-state').click()
    await expect(page.getByTestId('pivot-toggle')).toContainText('关闭透视')
    await expect.poll(async () => {
      return page.evaluate(() => {
        return (window as any).__zanGridDemoState?.getClientDemoGridState?.()?.pivotFields || []
      })
    }).toEqual(['country'])
    await expect(page.locator('.zan-grid-header-group-cell').filter({ hasText: 'CN' }).first()).toBeVisible()
  })

  test('pivot config panel toggles pivot mode and drives grid state', async ({ page }) => {
    await page.goto('/')
    await page.getByTestId('mode-3k').click()
    await expect(page.locator('.demo-stats span').first()).toContainText('3000', { timeout: 120000 })

    const pivotPanel = page.getByTestId('pivot-config-panel')
    await expect(pivotPanel).toBeVisible()
    await expect(page.getByTestId('pivot-config-summary')).toContainText('当前未开启透视')

    await page.getByTestId('pivot-config-enable').check()

    await expect(page.getByTestId('pivot-toggle')).toContainText('关闭透视')
    await expect(page.getByTestId('pivot-config-summary')).toContainText('当前按 状态 透视')
    await expect.poll(async () => {
      return page.evaluate(() => {
        return (window as any).__zanGridDemoState?.getClientDemoGridState?.()?.pivotFields || []
      })
    }).toEqual(['status'])
    await expect(page.locator('.zan-grid-header-group-cell').filter({ hasText: '启用' }).first()).toBeVisible()

    await page.getByTestId('pivot-config-enable').uncheck()
    await expect(page.getByTestId('pivot-toggle')).toContainText('开启透视')
    await expect.poll(async () => {
      return page.evaluate(() => {
        return (window as any).__zanGridDemoState?.getClientDemoGridState?.()?.pivotFields || []
      })
    }).toEqual([])
  })

  test('pivot config field selection updates saved and restored pivot field', async ({ page }) => {
    await page.goto('/')
    await page.getByTestId('mode-3k').click()
    await expect(page.locator('.demo-stats span').first()).toContainText('3000', { timeout: 120000 })

    await page.getByTestId('pivot-config-field-country').click()
    await expect(page.getByTestId('pivot-config-summary')).toContainText('当前按 国家 透视')
    await expect.poll(async () => {
      return page.evaluate(() => {
        return (window as any).__zanGridDemoState?.getClientDemoGridState?.()?.pivotFields || []
      })
    }).toEqual(['country'])
    await expect(page.locator('.zan-grid-header-group-cell').filter({ hasText: 'CN' }).first()).toBeVisible()

    await page.getByTestId('demo-save-state').click()
    await page.getByTestId('pivot-config-field-status').click()
    await expect.poll(async () => {
      return page.evaluate(() => {
        return (window as any).__zanGridDemoState?.getClientDemoGridState?.()?.pivotFields || []
      })
    }).toEqual(['status'])

    await page.getByTestId('demo-restore-state').click()
    await expect.poll(async () => {
      return page.evaluate(() => {
        return (window as any).__zanGridDemoState?.getClientDemoGridState?.()?.pivotFields || []
      })
    }).toEqual(['country'])
    await expect(page.getByTestId('pivot-config-summary')).toContainText('当前按 国家 透视')
  })

  test('applyState restores rowGroup and pivot through the same internal state machine', async ({ page }) => {
    await page.goto('/')
    await page.getByTestId('mode-3k').click()
    await expect(page.locator('.demo-stats span').first()).toContainText('3000', { timeout: 120000 })

    await page.evaluate(() => {
      const api = (window as any).__zanGridApiRef?.value
      api?.setRowGroupFields?.(['status'])
      api?.setPivotFields?.([])
      api?.applyState?.({
        rowGroupFields: ['country'],
        pivotFields: ['status']
      })
    })

    await expect.poll(async () => {
      return page.evaluate(() => {
        const state = (window as any).__zanGridDemoState?.getClientDemoGridState?.()
        return {
          rowGroupFields: state?.rowGroupFields || [],
          pivotFields: state?.pivotFields || []
        }
      })
    }).toEqual({
      rowGroupFields: ['country'],
      pivotFields: ['status']
    })

    await expect(page.locator('.zan-grid-header-main-cell[data-field^="__group_tree__:"]')).toHaveCount(0)
  })

  test('experimental server compatibility clears client rowGroup and pivot state', async ({ page }) => {
    await page.goto('/')
    await page.getByTestId('mode-3k').click()
    await expect(page.locator('.demo-stats span').first()).toContainText('3000', { timeout: 120000 })

    await page.evaluate(() => {
      const api = (window as any).__zanGridApiRef?.value
      api?.setRowGroupFields?.(['country'])
      api?.setPivotFields?.(['status'])
    })

    await expect.poll(async () => {
      return page.evaluate(() => {
        const state = (window as any).__zanGridDemoState?.getClientDemoGridState?.()
        return {
          rowGroupFields: state?.rowGroupFields || [],
          pivotFields: state?.pivotFields || []
        }
      })
    }).toEqual({
      rowGroupFields: ['country'],
      pivotFields: ['status']
    })

    await page.getByTestId('mode-100k').click()
    await expect(page.locator('.demo-stats span').first()).toContainText('100000', { timeout: 120000 })

    await expect.poll(async () => {
      return page.evaluate(() => {
        const state = (window as any).__zanGridApiRef?.value?.getState?.()
        return {
          rowGroupFields: state?.rowGroupFields || [],
          pivotFields: state?.pivotFields || []
        }
      })
    }).toEqual({
      rowGroupFields: [],
      pivotFields: []
    })
  })

  test('conditional format regression fixture keeps positive columns stable and exposes negative zero-axis semantics', async ({ page }) => {
    await page.goto('/?fixture=conditional-format')

    const demo = page.getByTestId('conditional-format-demo')
    await expect(demo).toBeVisible()

    const headers = demo.locator('.zan-grid-header-main-cell')
    await expect(headers.filter({ hasText: '成交额（占总量）' }).first()).toBeVisible()
    await expect(headers.filter({ hasText: '成交额（对最大值）' }).first()).toBeVisible()
    await expect(headers.filter({ hasText: '净变化（纯正）' }).first()).toBeVisible()
    await expect(headers.filter({ hasText: '净变化（纯负）' }).first()).toBeVisible()
    await expect(headers.filter({ hasText: '净变化（正负混合）' }).first()).toBeVisible()
    await expect(headers.filter({ hasText: '规则数组' }).first()).toBeVisible()
    await expect(headers.filter({ hasText: '毛利率' }).first()).toBeVisible()
    await expect(headers.filter({ hasText: '服务评分' }).first()).toBeVisible()

    const eastRow = demo.locator('tbody tr:not(.zan-grid-virtual-spacer)').filter({ hasText: '华东大区' }).first()
    const southRow = demo.locator('tbody tr:not(.zan-grid-virtual-spacer)').filter({ hasText: '华南大区' }).first()
    const northRow = demo.locator('tbody tr:not(.zan-grid-virtual-spacer)').filter({ hasText: '华北大区' }).first()
    await expect(eastRow).toBeVisible()
    await expect(southRow).toBeVisible()
    await expect(northRow).toBeVisible()

    const totalBarCell = eastRow.locator('td[data-field="salesOfTotal"] .zan-grid-conditional-cell').first()
    const maxBarCell = eastRow.locator('td[data-field="salesOfMax"] .zan-grid-conditional-cell').first()
    await expect(totalBarCell).toHaveAttribute('data-conditional-format-type', 'dataBar')
    await expect(totalBarCell).toHaveAttribute('data-conditional-format-mode', 'percentOfTotal')
    await expect(totalBarCell).toHaveAttribute('data-conditional-format-suppress-background', 'false')
    await expect(totalBarCell.locator('[data-conditional-format-bar="true"]')).toBeVisible()
    await expect
      .poll(async () => Number(await totalBarCell.getAttribute('data-conditional-format-ratio')))
      .toBeCloseTo(0.3, 4)

    await expect(maxBarCell).toHaveAttribute('data-conditional-format-type', 'dataBar')
    await expect(maxBarCell).toHaveAttribute('data-conditional-format-mode', 'percentOfMax')
    await expect(maxBarCell).toHaveAttribute('data-conditional-format-suppress-background', 'false')
    await expect(maxBarCell.locator('[data-conditional-format-bar="true"]')).toBeVisible()
    await expect
      .poll(async () => Number(await maxBarCell.getAttribute('data-conditional-format-ratio')))
      .toBeCloseTo(0.6, 4)
    await expect(maxBarCell).toHaveAttribute('data-conditional-format-sign', 'positive')
    await expect(maxBarCell).toHaveAttribute('data-conditional-format-zero-axis', '0.000000')
    await expect(maxBarCell).toHaveAttribute('data-conditional-format-bar-start', '0.000000')
    await expect(maxBarCell).toHaveAttribute('data-conditional-format-bar-width', '0.600000')

    const positiveOnlyCell = eastRow.locator('td[data-field="deltaPositiveOnly"] .zan-grid-conditional-cell').first()
    await expect(positiveOnlyCell).toHaveAttribute('data-conditional-format-sign', 'positive')
    await expect(positiveOnlyCell).toHaveAttribute('data-conditional-format-zero-axis', '0.000000')
    await expect(positiveOnlyCell).toHaveAttribute('data-conditional-format-bar-start', '0.000000')
    await expect(positiveOnlyCell).toHaveAttribute('data-conditional-format-bar-width', '0.400000')
    await expect(positiveOnlyCell.locator('[data-conditional-format-zero-axis-marker="true"]')).toHaveCount(0)

    const negativeOnlyCell = eastRow.locator('td[data-field="deltaNegativeOnly"] .zan-grid-conditional-cell').first()
    await expect(negativeOnlyCell).toHaveAttribute('data-conditional-format-sign', 'negative')
    await expect(negativeOnlyCell).toHaveAttribute('data-conditional-format-zero-axis', '1.000000')
    await expect(negativeOnlyCell).toHaveAttribute('data-conditional-format-bar-start', '0.800000')
    await expect(negativeOnlyCell).toHaveAttribute('data-conditional-format-bar-width', '0.200000')
    await expect(negativeOnlyCell.locator('[data-conditional-format-zero-axis-marker="true"]')).toHaveCount(0)

    const mixedNegativeCell = eastRow.locator('td[data-field="deltaMixed"] .zan-grid-conditional-cell').first()
    await expect(mixedNegativeCell).toHaveAttribute('data-conditional-format-sign', 'negative')
    await expect(mixedNegativeCell).toHaveAttribute('data-conditional-format-zero-axis', '0.500000')
    await expect(mixedNegativeCell).toHaveAttribute('data-conditional-format-bar-start', '0.166667')
    await expect(mixedNegativeCell).toHaveAttribute('data-conditional-format-bar-width', '0.333333')
    await expect(mixedNegativeCell.locator('[data-conditional-format-zero-axis-marker="true"]')).toBeVisible()

    const mixedPositiveCell = southRow.locator('td[data-field="deltaMixed"] .zan-grid-conditional-cell').first()
    await expect(mixedPositiveCell).toHaveAttribute('data-conditional-format-sign', 'positive')
    await expect(mixedPositiveCell).toHaveAttribute('data-conditional-format-zero-axis', '0.500000')
    await expect(mixedPositiveCell).toHaveAttribute('data-conditional-format-bar-start', '0.500000')
    await expect(mixedPositiveCell).toHaveAttribute('data-conditional-format-bar-width', '0.500000')
    await expect(mixedPositiveCell.locator('[data-conditional-format-zero-axis-marker="true"]')).toBeVisible()

    const mixedZeroCell = northRow.locator('td[data-field="deltaMixed"] .zan-grid-conditional-cell').first()
    await expect(mixedZeroCell).toHaveAttribute('data-conditional-format-sign', 'zero')
    await expect(mixedZeroCell).toHaveAttribute('data-conditional-format-zero-axis', '0.500000')
    await expect(mixedZeroCell).toHaveAttribute('data-conditional-format-bar-start', '0.500000')
    await expect(mixedZeroCell).toHaveAttribute('data-conditional-format-bar-width', '0.000000')
    await expect(mixedZeroCell.locator('[data-conditional-format-zero-axis-marker="true"]')).toBeVisible()
    await expect(mixedZeroCell.locator('[data-conditional-format-bar="true"]')).toHaveCount(0)

    const ruleArrayCell = southRow.locator('td[data-field="ruleArrayValue"] .zan-grid-conditional-cell').first()
    await expect(ruleArrayCell).toHaveAttribute('data-conditional-format-type', 'dataBar|colorScale|iconSet')
    await expect(ruleArrayCell).toHaveAttribute('data-conditional-format-mode', 'percentOfMax')
    await expect(ruleArrayCell).toHaveAttribute('data-conditional-format-has-background', 'true')
    await expect(ruleArrayCell).toHaveAttribute('data-conditional-format-icon-variant', 'signalBars')
    await expect(ruleArrayCell).toHaveAttribute('data-conditional-format-icon-level', '2')
    await expect(ruleArrayCell).toHaveAttribute('data-conditional-format-sign', 'positive')
    await expect(ruleArrayCell).toHaveAttribute('data-conditional-format-zero-axis', '0.500000')
    await expect(ruleArrayCell).toHaveAttribute('data-conditional-format-bar-start', '0.500000')
    await expect(ruleArrayCell).toHaveAttribute('data-conditional-format-bar-width', '0.500000')
    await expect(ruleArrayCell.locator('[data-conditional-format-bar="true"]')).toBeVisible()
    await expect(ruleArrayCell.locator('[data-conditional-format-zero-axis-marker="true"]')).toBeVisible()
    await expect(ruleArrayCell.locator('[data-conditional-format-icon="true"]')).toHaveText('█')
    const ruleArrayBackground = await ruleArrayCell.evaluate((node) => {
      return window.getComputedStyle(node as Element).backgroundColor
    })
    expect(ruleArrayBackground).not.toBe('rgba(0, 0, 0, 0)')
    expect(ruleArrayBackground).not.toBe('transparent')
    await expect
      .poll(async () => await ruleArrayCell.getAttribute('data-conditional-format-ratio'))
      .toBe('dataBar:1.000000|colorScale:1.000000|iconSet:1.000000')

    const colorScaleCell = eastRow.locator('td[data-field="profitMargin"] .zan-grid-conditional-cell').first()
    await expect(colorScaleCell).toHaveAttribute('data-conditional-format-type', 'colorScale')
    await expect(colorScaleCell).toHaveAttribute('data-conditional-format-has-background', 'true')
    await expect
      .poll(async () => Number(await colorScaleCell.getAttribute('data-conditional-format-ratio')))
      .toBeCloseTo((18 - 8) / (42 - 8), 4)
    const colorScaleBackground = await colorScaleCell.evaluate((node) => {
      return window.getComputedStyle(node as Element).backgroundColor
    })
    expect(colorScaleBackground).not.toBe('rgba(0, 0, 0, 0)')
    expect(colorScaleBackground).not.toBe('transparent')

    const northIconCell = northRow.locator('td[data-field="serviceScore"] .zan-grid-conditional-cell').first()
    const eastIconCell = eastRow.locator('td[data-field="serviceScore"] .zan-grid-conditional-cell').first()
    const southIconCell = southRow.locator('td[data-field="serviceScore"] .zan-grid-conditional-cell').first()

    await expect(northIconCell).toHaveAttribute('data-conditional-format-type', 'iconSet')
    await expect(northIconCell).toHaveAttribute('data-conditional-format-icon-variant', 'arrows')
    await expect(northIconCell).toHaveAttribute('data-conditional-format-icon-level', '0')
    await expect(northIconCell.locator('[data-conditional-format-icon="true"]')).toHaveText('↓')

    await expect(eastIconCell).toHaveAttribute('data-conditional-format-type', 'iconSet')
    await expect(eastIconCell).toHaveAttribute('data-conditional-format-icon-variant', 'arrows')
    await expect(eastIconCell).toHaveAttribute('data-conditional-format-icon-level', '1')
    await expect(eastIconCell.locator('[data-conditional-format-icon="true"]')).toHaveText('→')

    await expect(southIconCell).toHaveAttribute('data-conditional-format-type', 'iconSet')
    await expect(southIconCell).toHaveAttribute('data-conditional-format-icon-variant', 'arrows')
    await expect(southIconCell).toHaveAttribute('data-conditional-format-icon-level', '2')
    await expect(southIconCell.locator('[data-conditional-format-icon="true"]')).toHaveText('↑')
  })
})
