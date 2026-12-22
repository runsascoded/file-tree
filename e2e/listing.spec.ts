import { expect, test, type Locator, type Page } from '@playwright/test'
import { PATH_2013_PARQUET } from '../site/src/fixtures/path2013'
import { MockStore, type MockStoreInput } from '../src/stores/mock'
import type { Store } from '../src/types'
import { serveStore } from './storeRoutes'

const SAMPLES = '/mock/samples/?v=l'

/** The listing's own rows, leaving out the previews' tables. */
const listing = (page: Page) => page.locator('table').first()
const header = (page: Page) => listing(page).locator(':scope > thead > tr > *').allTextContents()
const rows = (page: Page) => listing(page).locator(':scope > tbody > tr:not([data-preview])')
const cells = (page: Page) => rows(page).evaluateAll(trs => trs.map(tr => [...tr.children].map(td => td.textContent)))

const disclosure = (page: Page, name: string) => page.getByRole('button', { name: `Preview ${name}`, exact: true })
const preview = (page: Page, key: string) => page.locator(`[data-preview="${key}"]`)
/** Where a previewed table is, per its pager. */
const pager = (within: Locator) => within.getByText(/^rows /)
const gets = (asked: string[], key: string) => asked.filter(a => a.startsWith(`get ${key}`)).length

/** A store that says how many rows its files have. */
function withRows(files: MockStoreInput, counts: Record<string, number>): Store {
  const store = MockStore(files, { defaultLastModified: null })
  return {
    ...store,
    list: async (prefix, opts) => {
      const page = await store.list(prefix, opts)
      return { ...page, entries: page.entries.map(e => (e.key in counts ? { ...e, rows: counts[e.key] } : e)) }
    },
  }
}

test.describe('row counts', () => {
  test('come from the store when it has them', async ({ page }) => {
    const asked = await serveStore(page, withRows(
      { 't/a.csv': 'x\n1\n', 't/b.csv': 'x\n', 't/c.parquet': PATH_2013_PARQUET },
      { 't/a.csv': 1_234_567, 't/c.parquet': 204 },
    ))
    await page.goto('/http/t/')
    await expect(rows(page)).toHaveCount(3)
    expect(await header(page)).toEqual(['', 'name', 'rows', 'size'])
    expect(await cells(page)).toEqual([
      ['▸', 'a.csv', '1,234,567', '4 B'],
      ['▸', 'b.csv', '', '2 B'],
      ['▸', 'c.parquet', '204', '12.9 KB'],
    ])
    expect(new Set(asked)).toEqual(new Set(['list t/']))
  })

  test('are read from parquet footers when it doesn\'t', async ({ page }) => {
    await page.goto(SAMPLES)
    await expect(rows(page).locator('td:nth-child(3)')).toHaveText(['', '240', '240', '204'])
    expect(await header(page)).toEqual(['', 'name', 'rows', 'size', 'modified'])
  })

  test('have no column in a listing with nothing to count', async ({ page }) => {
    await page.goto('/mock/formats/?v=l')
    await expect(rows(page)).toHaveCount(9)
    expect(await header(page)).toEqual(['', 'name', 'size', 'modified'])
  })

  test('are read only for files scrolled to', async ({ page }) => {
    const names = Array.from({ length: 300 }, (_, i) => `${String(i).padStart(3, '0')}.parquet`)
    const asked = await serveStore(page, MockStore(Object.fromEntries(names.map(n => [`t/${n}`, PATH_2013_PARQUET])), { pageSize: 1000 }))
    const unique = (found: string[]) => [...new Set(found)].sort()
    const read = () => unique(asked.filter(a => a.startsWith('get ')).map(a => a.split(' ')[1].slice('t/'.length)))
    const shown = () => rows(page).evaluateAll(trs => trs.filter(tr => tr.children[2].textContent === '204').map(tr => tr.children[1].textContent!))
    /** Files whose count would be within 200px of the window. */
    const near = () => rows(page).evaluateAll(trs => trs.filter(tr => {
      const range = document.createRange()
      range.selectNodeContents(tr.children[2])
      const { top, bottom } = range.getBoundingClientRect()
      return bottom >= -200 && top <= innerHeight + 200
    }).map(tr => tr.children[1].textContent!))

    await page.goto('/http/t/')
    await expect(rows(page)).toHaveCount(300)
    const first = await near()
    await expect.poll(shown).toEqual(first)
    expect(read()).toEqual(first)

    await rows(page).last().scrollIntoViewIfNeeded()
    const last = await near()
    expect([first[0], last.at(-1), first.length + last.length < 100]).toEqual(['000.parquet', '299.parquet', true])
    await expect.poll(shown).toEqual([...first, ...last])
    expect(read()).toEqual([...first, ...last])
  })

  test('a file that can\'t be counted is left blank', async ({ page }) => {
    await serveStore(page, MockStore({ 't/bad.parquet': 'not parquet', 't/good.parquet': PATH_2013_PARQUET }))
    await page.goto('/http/t/')
    await expect(rows(page).locator('td:nth-child(3)')).toHaveText(['', '204'])
  })
})

test.describe('expandable rows', () => {
  const EVENTS = 'samples/events.parquet'
  const PATH = 'samples/path-2013.parquet'

  test('open the file\'s own viewer in place, and put it in the URL', async ({ page }) => {
    await page.goto(SAMPLES)
    const button = disclosure(page, 'events.parquet')
    await expect(button).toHaveAttribute('aria-expanded', 'false')
    await button.focus()
    await page.keyboard.press('Enter')
    await expect(button).toHaveAttribute('aria-expanded', 'true')
    await expect(pager(preview(page, EVENTS))).toHaveText('rows 1–20 / 240 · page 1/12')
    await expect(page).toHaveURL(/\?v=l&o=events\.parquet$/)
    await page.keyboard.press('Space')
    await expect(preview(page, EVENTS)).toBeHidden()
    await expect(page).toHaveURL(/\?v=l$/)
    await page.getByRole('link', { name: 'events.parquet' }).click()
    await expect(page).toHaveURL(/\/samples\/events\.parquet$/)
    await expect(pager(page.locator('main'))).toHaveText('rows 1–100 / 240 · page 1/3')
  })

  test('several open rows are a plain comma list in the URL', async ({ page }) => {
    await page.goto(SAMPLES)
    await disclosure(page, 'events.parquet').click()
    await disclosure(page, 'events.pqt').click()
    await expect(page).toHaveURL(/\?v=l&o=events\.parquet,events\.pqt$/)
  })

  test('links from before the demo golfed its keys still open, and are rewritten', async ({ page }) => {
    await page.goto('/mock/samples/?view=list&open=events.parquet')
    await expect(pager(preview(page, EVENTS))).toHaveText('rows 1–20 / 240 · page 1/12')
    await expect.poll(() => [...new URL(page.url()).searchParams].sort()).toEqual([['o', 'events.parquet'], ['v', 'l']])
  })

  test('two page, sort and filter independently, without touching the URL', async ({ page }) => {
    await page.goto(`${SAMPLES}&o=events.parquet,path-2013.parquet`)
    const [a, b] = [preview(page, EVENTS), preview(page, PATH)]
    await expect(pager(a)).toHaveText('rows 1–20 / 240 · page 1/12')
    await expect(pager(b)).toHaveText('rows 1–20 / 204 · page 1/11')
    const url = page.url()
    await a.getByRole('button', { name: '›' }).click()
    await a.getByRole('button', { name: '›' }).click()
    await b.getByRole('button', { name: '›' }).click()
    await expect(pager(a)).toHaveText('rows 41–60 / 240 · page 3/12')
    await expect(pager(b)).toHaveText('rows 21–40 / 204 · page 2/11')
    await b.getByPlaceholder('filter rows').fill('Newark')
    await expect(pager(b)).toHaveText('rows 1–12 / 204')
    await expect(pager(a)).toHaveText('rows 41–60 / 240 · page 3/12')
    expect(page.url()).toBe(url)
  })

  test('closing and reopening keeps the preview, and reads nothing again', async ({ page }) => {
    const asked = await serveStore(page, MockStore({ 't/a.parquet': PATH_2013_PARQUET }))
    await page.goto('/http/t/')
    await expect(rows(page).locator('td:nth-child(3)')).toHaveText(['204'])
    const counting = gets(asked, 't/a.parquet')
    const [button, open] = [disclosure(page, 'a.parquet'), preview(page, 't/a.parquet')]
    await expect(open).toHaveCount(0)
    await button.click()
    await open.getByRole('button', { name: '›' }).click()
    await expect(pager(open)).toHaveText('rows 21–40 / 204 · page 2/11')
    const opening = gets(asked, 't/a.parquet')
    expect(opening).toBeGreaterThan(counting)
    await button.click()
    await expect(open).toBeHidden()
    await button.click()
    await expect(pager(open)).toHaveText('rows 21–40 / 204 · page 2/11')
    expect(gets(asked, 't/a.parquet')).toBe(opening)
  })

  test('a CSV pages by rows', async ({ page }) => {
    const csv = ['n,square', ...Array.from({ length: 50 }, (_, i) => `${i + 1},${(i + 1) ** 2}`)].join('\n')
    await serveStore(page, MockStore({ 't/squares.csv': csv }))
    await page.goto('/http/t/?o=squares.csv')
    const open = preview(page, 't/squares.csv')
    const firstCells = open.locator('tbody tr td:first-child')
    const numbers = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => String(from + i))
    await expect(open.getByText(/^page /)).toHaveText('page 1 / 3 · rows 1–20')
    await expect(firstCells).toHaveText(numbers(1, 20))
    await open.getByRole('button', { name: '»' }).click()
    await expect(open.getByText(/^page /)).toHaveText('page 3 / 3 · rows 41–50')
    await expect(firstCells).toHaveText(numbers(41, 50))
    // Its own page still shows the lot.
    await page.getByRole('link', { name: 'squares.csv' }).click()
    await expect(page.locator('main tbody tr')).toHaveCount(50)
  })

  test('a PDF starts at its first page, whatever the listing\'s URL', async ({ page }) => {
    await page.goto('/mock/formats/?v=l&o=pages.pdf#page=7')
    const open = preview(page, 'formats/pages.pdf')
    await expect(open.getByRole('status')).toHaveText('1 / 12')
    await expect(open.getByRole('button')).toHaveText(['‹', '›', '−', 'fit', '+'])
  })

  test('no preview widens the listing, or grows past its share of the page', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    const files = ['bundle.tar.gz', 'blob.bin', 'metrics.csv.zst', 'pages.pdf', 'runs.jsonl', 'README.txt']
    await page.goto(`/mock/formats/?v=l&o=${files.join()}`)
    for (const f of files) await expect(preview(page, `formats/${f}`)).not.toContainText(/loading|reading/)
    await expect(preview(page, 'formats/pages.pdf').locator('canvas').first()).toBeVisible()
    const sizes = await listing(page).evaluate(table => ({
      page: document.documentElement.scrollWidth,
      fits: table.getBoundingClientRect().width <= table.parentElement!.clientWidth,
      tallest: Math.max(...[...table.querySelectorAll('[data-preview]')].map(tr => tr.getBoundingClientRect().height)),
    }))
    expect({ ...sizes, tallest: sizes.tallest < 600 }).toEqual({ page: 390, fits: true, tallest: true })
  })
})

test.describe('links to a filtered listing', () => {
  test('keep their filter on load, and drop it on the way to another directory', async ({ page }) => {
    await page.goto('/mock/data/?v=l&q=2024')
    await expect(page.getByPlaceholder('filter')).toHaveValue('2024')
    await expect(rows(page)).toHaveCount(1)
    await expect(page).toHaveURL(/\?v=l&q=2024$/)
    await page.getByRole('link', { name: '2024' }).click()
    await expect(page).toHaveURL(/\/data\/2024\/$/)
    await expect(page.getByPlaceholder('filter')).toHaveValue('')
  })
})

test.describe('README placement', () => {
  const files = { 't/README.md': '# What these are', 't/a.csv': 'x\n1\n' }
  const isAbove = (page: Page) => page.locator('.rdub-file-tree-default-readme').evaluate(readme =>
    !!(readme.compareDocumentPosition(document.querySelector('table')!) & Node.DOCUMENT_POSITION_FOLLOWING))

  test('above the listing, where asked for', async ({ page }) => {
    await serveStore(page, MockStore(files))
    await page.goto('/http/t/')
    await expect(page.getByRole('heading', { name: 'What these are' })).toBeVisible()
    expect(await isAbove(page)).toBe(true)
  })

  test('below it by default', async ({ page }) => {
    await page.goto('/mock/formats/?v=l')
    await expect(page.locator('.rdub-file-tree-default-readme')).toBeVisible()
    expect(await isAbove(page)).toBe(false)
  })

  test('stays when the filter matches nothing', async ({ page }) => {
    const asked = await serveStore(page, MockStore(files))
    await page.goto('/http/t/')
    await expect(page.getByRole('heading', { name: 'What these are' })).toBeVisible()
    const before = gets(asked, 't/README.md')
    await page.getByPlaceholder('filter').fill('zzz')
    await expect(page.getByText('no entries match zzz')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'What these are' })).toBeVisible()
    await page.getByPlaceholder('filter').fill('')
    await expect(rows(page)).toHaveCount(2)
    expect(gets(asked, 't/README.md')).toBe(before)
  })
})

test.describe('CSV as text', () => {
  const CSV = '/mock/data/2024/q1.csv'

  test('switches to the bytes as they are, in the URL', async ({ page }) => {
    await page.goto(CSV)
    const view = page.getByRole('group', { name: 'CSV view' })
    await expect(view.getByRole('button', { pressed: true })).toHaveText(['Table'])
    await expect(page.locator('main table')).toHaveCount(1)
    await view.getByRole('button', { name: 'Text' }).click()
    await expect(page).toHaveURL(/q1\.csv\?v=x$/)
    await expect(page.locator('main table')).toHaveCount(0)
    const text = () => page.locator('main pre').first().textContent()
    const bytes = 'date,value\n2024-01-01,100\n2024-02-01,150\n2024-03-01,200\n'
    await expect.poll(text).toBe(bytes)
    await page.reload()
    await expect.poll(text).toBe(bytes)
    await view.getByRole('button', { name: 'Table' }).click()
    await expect(page).toHaveURL(/q1\.csv$/)
    await expect(page.locator('main table')).toHaveCount(1)
  })
})

test.describe('tooltips', () => {
  // The site hands file-tree a floating-ui tooltip (`TooltipProvider` in
  // `App`), and its controls use that in place of the browser's `title`:
  // the listing's own, and a preview's table, which is another bundle
  // (`/renderers/parquet`) with its own copy of the tooltip context.
  const tooltip = (page: Page) => page.getByRole('tooltip')

  test("the listing's controls and a preview's table use the app's", async ({ page }) => {
    await page.goto(`${SAMPLES}&o=events.parquet`)
    const button = disclosure(page, 'events.parquet')
    await button.hover()
    await expect(tooltip(page)).toHaveText('Hide preview')
    expect(await button.getAttribute('title')).toBe(null)

    const table = preview(page, 'samples/events.parquet')
    await table.getByRole('button', { name: /^columns / }).hover()
    await expect(tooltip(page)).toHaveText('Show or hide columns')
    // Cells keep theirs (`elide`'s, a separate setting).
    expect(await table.locator('thead [title]').count()).toBe(0)
  })

  test("a column's resize handle has one too", async ({ page }) => {
    await page.goto('/elide')
    await page.locator('[data-testid="elide-table"] thead th').first().getByRole('separator').hover()
    await expect(tooltip(page)).toHaveText('Drag to resize · double-click to fit')
  })

  test("keep the control's own handlers", async ({ page }) => {
    await page.goto(`${SAMPLES}&o=events.parquet`)
    const sort = preview(page, 'samples/events.parquet').getByRole('button', { name: /^value\s*[↕▲▼]$/ })
    await sort.hover()
    await expect(tooltip(page)).toHaveCount(1)
    await sort.focus()
    await page.keyboard.press('Enter')
    await expect(pager(preview(page, 'samples/events.parquet'))).toHaveText('rows 1–20 / 240 · page 1/12')
    await expect(sort).toContainText('▲')
  })
})
