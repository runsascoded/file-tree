import { expect, test, type Page } from '@playwright/test'

const PATH = '/mock/samples/path-2013.parquet'

const grid = (page: Page) => page.locator('table').last()

/** The header row's column names, sort glyphs stripped. */
async function headers(page: Page): Promise<string[]> {
  return (await grid(page).locator('thead th').allTextContents()).map(t => t.replace(/[↕▲▼]/g, '').trim())
}

/** A body row's cells, `null` for one covered by the merged cell of a run
 *  that began above it (which draws a `〃` in each such row). */
async function cells(page: Page, row: number): Promise<(string | null)[]> {
  return grid(page).locator('tbody tr').nth(row).evaluate(tr => {
    const tds = [...tr.querySelectorAll('td')].map(td => td.textContent!.replace(/〃/g, '').trim())
    return [...Array<null>(12 - tds.length).fill(null), ...tds]
  })
}

/** Viewport `left` of the header and first body cell in each named column. */
async function lefts(page: Page, names: string[]): Promise<Record<string, [number, number]>> {
  const at = await headers(page)
  return grid(page).evaluate((table, cols) => Object.fromEntries(cols.map(([name, i]) => {
    const left = (sel: string) => Math.round(table.querySelector(sel)!.children[i].getBoundingClientRect().left * 10) / 10
    return [name, [left('thead tr'), left('tbody tr')]]
  })), names.map(n => [n, at.indexOf(n)] as [string, number])) as Promise<Record<string, [number, number]>>
}

/** Scroll the table's box to `left`. */
const scrollTable = (page: Page, left: number) =>
  grid(page).evaluate((t, x) => { t.parentElement!.scrollLeft = x }, left)

test.describe('a parquet file pandas wrote', () => {
  test('reads as `pd.read_parquet` prints it', async ({ page }) => {
    await page.goto(PATH)
    await expect(page.getByText(/^rows /)).toHaveText('rows 1–100 / 204 · page 1/3')

    expect(await headers(page)).toEqual([
      'month', 'station',
      'avg daily', 'avg weekday', 'avg sat', 'avg sun', 'avg holiday',
      'total', 'total weekday', 'total sat', 'total sun', 'total holiday',
    ])
    expect([await cells(page, 0), await cells(page, 1), await cells(page, 17)]).toEqual([
      ['2013-01', 'Christopher Street', '3,511', '4,067', '2,508', '2,230', '2,238', '108,836', '85,408', '10,031', '8,922', '4,475'],
      [null, '9thStreet', '4,033', '4,452', '3,336', '3,034', '3,028', '125,017', '93,486', '13,342', '12,134', '6,055'],
      ['2013-02', 'Christopher Street', '3,657', '3,997', '3,171', '2,911', '2,126', '102,390', '75,936', '12,683', '11,645', '2,126'],
    ])
    // One ditto mark per row of January's 17 after the first.
    expect(await grid(page).locator('tbody td').first().evaluate(td => td.textContent!.match(/〃/g)?.length)).toBe(16)
  })

  test('the outer index level restates after a sort breaks its runs', async ({ page }) => {
    await page.goto(`${PATH}?sort=-total`)
    await expect(page.getByText(/^rows /)).toHaveText('rows 1–100 / 204 · page 1/3')
    const months = await grid(page).locator('tbody tr td:first-child').evaluateAll(
      tds => tds.slice(0, 12).map(td => td.textContent!.trim()))
    // Twelve monthly totals sort to the top, one per month.
    expect([...months].sort()).toEqual(Array.from({ length: 12 }, (_, i) => `2013-${String(i + 1).padStart(2, '0')}`))
  })

  test('`?page=` is the page the pager shows', async ({ page }) => {
    await page.goto(`${PATH}?page=3`)
    const pager = page.getByText(/^rows /)
    await expect(pager).toHaveText('rows 201–204 / 204 · page 3/3')
    await page.getByRole('button', { name: '‹', exact: true }).first().click()
    await expect(pager).toHaveText('rows 101–200 / 204 · page 2/3')
    await expect(page).toHaveURL(/\?page=2$/)
    await page.getByRole('button', { name: '‹', exact: true }).first().click()
    await expect(page).toHaveURL(/path-2013\.parquet$/)
  })

  test('a `?page=` past the end falls back to the first', async ({ page }) => {
    await page.goto(`${PATH}?page=9`)
    await expect(page.getByText(/^rows /)).toHaveText('rows 1–100 / 204 · page 1/3')
    await expect(page).toHaveURL(/path-2013\.parquet$/)
  })
})

test.describe('pinned index columns on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('stay put while the rest scrolls', async ({ page }) => {
    await page.goto(PATH)
    await expect(page.getByText(/^rows /)).toHaveText('rows 1–100 / 204 · page 1/3')
    const names = ['month', 'station', 'avg daily']
    const before = await lefts(page, names)
    await scrollTable(page, 300)
    await expect.poll(() => lefts(page, names)).toEqual({
      month: before.month,
      station: before.station,
      'avg daily': before['avg daily'].map(x => Math.round((x - 300) * 10) / 10),
    })
  })

  test('cover what slides under them, in the header and the rows', async ({ page }) => {
    await page.goto(PATH)
    await expect(page.getByText(/^rows /)).toHaveText('rows 1–100 / 204 · page 1/3')
    await scrollTable(page, 300)
    // Scrolled both ways, the topmost element over each corner is the
    // pinned column's own cell.
    const hit = await grid(page).evaluate(table => {
      const box = table.parentElement!
      box.scrollTop = 400
      const head = table.querySelector('thead tr')!.getBoundingClientRect()
      const station = table.querySelectorAll('thead th')[1].getBoundingClientRect()
      const at = (y: number) => document.elementFromPoint(station.left + 8, y)?.closest('th, td')
      return [at(head.top + head.height / 2), at(head.bottom + 60)].map(el => [el?.tagName, (el as HTMLTableCellElement)?.cellIndex])
    })
    expect(hit).toEqual([['TH', 1], ['TD', 1]])
  })
})

test.describe('listings at phone width', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('a store with no mtimes gets no `modified` column', async ({ page }) => {
    await page.goto('/docs/')
    await expect(page.getByRole('link', { name: 'architecture.md' })).toBeVisible()
    expect(await page.locator('table').first().locator('thead th').allTextContents()).toEqual(['name', 'size'])
  })

  test('sizes stay on one line, and the page doesn\'t scroll sideways', async ({ page }) => {
    await page.goto('/mock/samples/?view=list')
    const rows = page.locator('table').first().locator('tbody tr')
    await expect(rows).toHaveCount(4)
    // One line box per size cell.
    expect(await rows.evaluateAll(trs => trs.map(tr => {
      const r = document.createRange()
      r.selectNodeContents(tr.children[1])
      return [tr.children[1].textContent, new Set([...r.getClientRects()].map(b => b.top)).size]
    }))).toEqual([['72.0 KB', 1], ['6.4 KB', 1], ['9.1 KB', 1], ['12.9 KB', 1]])
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  })
})
