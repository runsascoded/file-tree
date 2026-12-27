import { expect, test, type Page } from '@playwright/test'

/** `/rows`: `<RowsTable>` as an app's table — paged by the app (`paging`),
 *  rows that open a page (`rowHref`) and expand in place
 *  (`renderExpanded`), dates in runs. */
test.describe('rows demo', () => {
  const tbody = (page: Page) => page.locator('table tbody').first()
  const row = (page: Page, id: number) => tbody(page).locator(`:scope > tr[data-href="/rows/${id}"]`)
  const summary = (page: Page) => page.locator('p').filter({ hasText: / rows · / }).first()
  const pager = (page: Page) => page.locator('p').filter({ hasText: 'prev' })

  /** The body as cell texts, the ▸/▾ column left out; a merged run cell
   *  reads `[N]value`, N its `rowspan`; a details row reads `details: …`. */
  const body = (page: Page) => tbody(page).locator(':scope > tr').evaluateAll(trs => trs.map(tr => (
    tr.hasAttribute('data-ft-details')
      ? `details: ${tr.textContent}`
      : [...tr.children].filter(td => !td.hasAttribute('data-ft-lead'))
        .map(td => `${td.hasAttribute('rowspan') ? `[${td.getAttribute('rowspan')}]` : ''}${td.textContent}`)
        .join(' | ')
  )))

  /** The date runs on the page: `[value, rows]`. */
  const dateRuns = (page: Page) => tbody(page).locator(':scope > tr > td[data-run]')
    .evaluateAll(tds => tds.map(td => [td.textContent, Number(td.getAttribute('data-run'))]))

  test('the app pages it: the stock pager asks, the app fetches, sort and filter are the app\'s', async ({ page }) => {
    await page.goto('/rows')
    await expect(summary(page)).toHaveText('1,500 rows · 1–20')
    await expect(pager(page)).toContainText('page 1 / 75')
    // No sort arrows and no filter box: sorting one page of 1,500 would mislead.
    await expect(page.locator('thead th')).toHaveText(['', 'date', 'time', 'id', 'queue', 'title', 'assignee', 'priority'])
    await expect(page.getByPlaceholder('filter')).toHaveCount(0)
    await expect.poll(async () => (await body(page)).slice(0, 3)).toEqual([
      '[7]2026-09-30 | 20:25 | #1500 | accounts | Change the account owner | chidi | urgent',
      '14:35 | #1499 | accounts | SSO loop on sign-in | ana | low',
      '14:09 | #1498 | outages | API returning 503s | chidi | low',
    ])

    await page.getByRole('button', { name: 'next ›' }).click()
    await expect(page).toHaveURL(/\/rows\?p=2$/)
    await expect(summary(page)).toHaveText('1,500 rows · 21–40')
    await expect(pager(page)).toContainText('page 2 / 75')
    // Runs restart per page: 09-28's last ticket is a run of one here, too short to merge.
    await expect.poll(async () => (await body(page)).slice(0, 2)).toEqual([
      '2026-09-28 | 08:14 | #1480 | accounts | Change the account owner | ana | normal',
      '[3]2026-09-27 | 22:26 | #1479 | billing | Invoice shows the wrong plan | eun | normal',
    ])

    // A new page size keeps the first row on screen: row 21 at 50 a page is page 1.
    await page.getByRole('combobox').selectOption('50')
    await expect(page).toHaveURL(/\/rows\?n=50$/)
    await expect(summary(page)).toHaveText('1,500 rows · 1–50')
    await expect(pager(page)).toContainText('page 1 / 30')
  })

  test('dates run: each day\'s date shows once, per page', async ({ page }) => {
    await page.goto('/rows')
    await expect.poll(() => dateRuns(page)).toEqual([['2026-09-30', 7], ['2026-09-29', 11], ['2026-09-28', 2]])
  })

  test('a row opens its ticket; a link in a cell is its own', async ({ page }) => {
    await page.goto('/rows')
    await row(page, 1498).getByText('API returning 503s').click()
    await expect(page).toHaveURL(/\/rows\/1498$/)
    await expect(page.getByTestId('ticket-title')).toHaveText('#1498 · API returning 503s')

    await page.goBack()
    await row(page, 1498).getByRole('link', { name: 'outages' }).click()
    await expect(page).toHaveURL(/\/rows\?queue=outages$/)
    await expect(summary(page)).toHaveText('390 rows · 1–20')
  })

  test('a merged date cell opens the row under the pointer', async ({ page }) => {
    await page.goto('/rows')
    const cell = tbody(page).locator('td[data-run]').first()
    const box = (await cell.boundingBox())!
    const third = (await row(page, 1498).boundingBox())!
    await cell.click({ position: { x: 10, y: third.y + third.height / 2 - box.y } })
    await expect(page).toHaveURL(/\/rows\/1498$/)
  })

  test('Cmd/Ctrl-click and middle-click open a new tab, leaving this one', async ({ page }) => {
    await page.goto('/rows')
    const [byKey] = await Promise.all([
      page.context().waitForEvent('page'),
      row(page, 1499).getByText('SSO loop on sign-in').click({ modifiers: ['ControlOrMeta'] }),
    ])
    await expect(byKey).toHaveURL(/\/rows\/1499$/)
    const [byButton] = await Promise.all([
      page.context().waitForEvent('page'),
      row(page, 1497).getByText('Change the account owner').click({ button: 'middle' }),
    ])
    await expect(byButton).toHaveURL(/\/rows\/1497$/)
    await expect(page).toHaveURL(/\/rows$/)
  })

  test('a click that ends a text selection doesn\'t navigate', async ({ page }) => {
    await page.goto('/rows')
    const box = (await row(page, 1500).getByText('Change the account owner').boundingBox())!
    await page.mouse.move(box.x + 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width - 2, box.y + box.height / 2, { steps: 5 })
    await page.mouse.up()
    expect(await page.evaluate(() => window.getSelection()!.toString())).toBe('Change the account owner')
    await expect(page).toHaveURL(/\/rows$/)
  })

  test('a row takes focus, and Enter opens it', async ({ page }) => {
    await page.goto('/rows')
    await row(page, 1500).focus()
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/\/rows\/1500$/)
  })

  test('▸ expands a row in place, its date\'s run restating below the details', async ({ page }) => {
    await page.goto('/rows')
    const toggle = row(page, 1499).getByRole('button', { name: 'Show details' })
    await toggle.click()
    await expect(page).toHaveURL(/\/rows$/)
    await expect(row(page, 1499).getByRole('button', { name: 'Hide details' })).toHaveAttribute('aria-expanded', 'true')
    await expect.poll(async () => (await body(page)).slice(0, 4)).toEqual([
      '[2]2026-09-30 | 20:25 | #1500 | accounts | Change the account owner | chidi | urgent',
      '14:35 | #1499 | accounts | SSO loop on sign-in | ana | low',
      'details: ticket#1499opened2026-09-30 14:35 UTCsummarySSO loop on sign-in. Reported through the accounts form; second follow-up.',
      '[5]2026-09-30 | 14:09 | #1498 | outages | API returning 503s | chidi | low',
    ])
    expect(await dateRuns(page)).toEqual([['2026-09-30', 2], ['2026-09-30', 5], ['2026-09-29', 11], ['2026-09-28', 2]])

    // The details are content, not the row: clicking them goes nowhere.
    await tbody(page).locator('tr[data-ft-details]').getByText('2026-09-30 14:35 UTC').click()
    await expect(page).toHaveURL(/\/rows$/)

    // Expanded rows are kept by key, across pages.
    await page.getByRole('button', { name: 'next ›' }).click()
    await expect(summary(page)).toHaveText('1,500 rows · 21–40')
    await page.getByRole('button', { name: '‹ prev' }).click()
    await expect(row(page, 1499).getByRole('button', { name: 'Hide details' })).toBeVisible()

    await row(page, 1499).getByRole('button', { name: 'Hide details' }).click()
    await expect(tbody(page).locator('tr[data-ft-details]')).toHaveCount(0)
    expect((await dateRuns(page))[0]).toEqual(['2026-09-30', 7])
  })

  test('unpaged (`paging: false`): every row, no pager, and they sort', async ({ page }) => {
    await page.goto('/rows/1500')
    const sameDay = page.getByTestId('same-day')
    const ids = () => sameDay.locator('tbody tr').evaluateAll(trs => trs.map(tr => tr.children[1].textContent))
    await expect(sameDay.locator('p')).toHaveText(['6 rows · 1–6'])
    await expect.poll(ids).toEqual(['#1499', '#1498', '#1497', '#1496', '#1495', '#1494'])
    await sameDay.locator('thead th', { hasText: 'priority' }).locator('span').first().click()
    await expect.poll(ids).toEqual(['#1495', '#1499', '#1498', '#1496', '#1494', '#1497'])
    await sameDay.locator('tbody tr[data-href="/rows/1497"]').getByText('Change the account owner').click()
    await expect(page.getByTestId('ticket-title')).toHaveText('#1497 · Change the account owner')
  })
})
