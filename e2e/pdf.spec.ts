import { expect, test, type Page } from '@playwright/test'
import { numberedPdf } from '../site/src/fixtures/pdf'

/** Twelve pages, each saying only "page N"; page 4 is landscape. */
const PDF = '/mock/formats/pages.pdf'

const viewer = (page: Page) => page.locator('[data-ft-pdf]')
const pdfPage = (page: Page, n: number) => page.locator(`[data-page-number="${n}"]`)
const status = (page: Page) => page.getByRole('status')

/** How far page `n`'s top is below the top of the viewer's box, rounded. */
const offsetOf = (page: Page, n: number) => viewer(page).evaluate((box, i) =>
  Math.round((box.querySelector(`[data-page-number="${i}"]`)?.getBoundingClientRect().top ?? NaN) - box.getBoundingClientRect().top), n)

/** Page `n` at the top of the box, under the 8px gap and 1px border. */
const expectAtTop = (page: Page, n: number) => expect.poll(() => offsetOf(page, n)).toBe(9)

test.describe('pdf.js viewer', () => {
  test('`?page=3` opens at page 3', async ({ page }) => {
    await page.goto(`${PDF}?page=3`)
    await expect(status(page)).toHaveText('3 / 12')
    await expect(pdfPage(page, 3).locator('canvas')).toBeVisible()
    await expectAtTop(page, 3)
    await expect(page).toHaveURL(/pages\.pdf\?page=3$/)
  })

  test('scrolling moves `?page=` without adding history', async ({ page }) => {
    await page.goto(PDF)
    await expect(status(page)).toHaveText('1 / 12')
    const entries = await page.evaluate(() => history.length)
    await pdfPage(page, 5).evaluate(el => { el.parentElement!.parentElement!.scrollTop = el.offsetTop })
    await expect(status(page)).toHaveText('5 / 12')
    await expect(page).toHaveURL(/pages\.pdf\?page=5$/)
    await viewer(page).evaluate(box => { box.scrollTop = 0 })
    await expect(page).toHaveURL(/pages\.pdf$/)
    expect(await page.evaluate(() => history.length)).toBe(entries)
  })

  test('`#page=7`, as browsers\' own viewers take it, becomes `?page=7`', async ({ page }) => {
    await page.goto(`${PDF}#page=7`)
    await expect(status(page)).toHaveText('7 / 12')
    await expectAtTop(page, 7)
    await expect(page).toHaveURL(/pages\.pdf\?page=7$/)
    // …and typed into the address bar of the open page.
    await page.evaluate(() => { location.hash = 'page=2' })
    await expect(status(page)).toHaveText('2 / 12')
    await expect(page).toHaveURL(/pages\.pdf\?page=2$/)
  })

  test('the last page counts as in view, though it can\'t reach the top', async ({ page }) => {
    await page.setViewportSize({ width: 600, height: 1600 })
    await page.goto(`${PDF}?page=12`)
    await expect(status(page)).toHaveText('12 / 12')
    await expect(page.getByRole('button', { name: 'Next page' })).toBeDisabled()
    await page.getByRole('button', { name: 'Previous page' }).click()
    await expect(status(page)).toHaveText('11 / 12')
    await expect(page).toHaveURL(/\?page=11$/)
  })

  test('a page past the end is the last one', async ({ page }) => {
    await page.goto(`${PDF}?page=99`)
    await expect(status(page)).toHaveText('12 / 12')
    await expect(page).toHaveURL(/\?page=12$/)
  })

  test('text is laid over the page, for pages not scrolled to as well', async ({ page }) => {
    await page.goto(PDF)
    await expect(page.locator('[data-ft-pdf-text]')).toHaveText(Array.from({ length: 12 }, (_, i) => `page ${i + 1}`))
    // Over the drawn words: "page 1" starts at (196, 396) points from the
    // bottom left of a 612 × 792 page, 72 points high.
    const at = await pdfPage(page, 1).evaluate(el => {
      const [p, t] = [el, el.querySelector('[data-ft-pdf-text] span')!].map(e => e.getBoundingClientRect())
      return [(t.left - p.left) / p.width, (t.top + t.height / 2 - p.top) / p.height].map(x => Math.round(x * 20) / 20)
    })
    expect(at).toEqual([0.3, 0.45])
  })

  test('only pages near the box hold a canvas', async ({ page }) => {
    await page.goto(PDF)
    const drawn = () => page.locator('[data-page-number]:has(canvas)').evaluateAll(els => els.map(el => Number((el as HTMLElement).dataset.pageNumber)))
    await expect.poll(drawn).toEqual([1])
    await viewer(page).evaluate(box => { box.scrollTop = box.scrollHeight })
    await expect.poll(drawn).toEqual([12])
  })

  test('zooming keeps the page', async ({ page }) => {
    await page.goto(`${PDF}?page=6`)
    await expectAtTop(page, 6)
    const width = () => pdfPage(page, 6).evaluate(el => el.getBoundingClientRect().width)
    const fit = await width()
    await page.getByRole('button', { name: 'Zoom in' }).click()
    await expect.poll(width).toBe(Math.floor(fit * 1.25))
    await expectAtTop(page, 6)
    await expect(status(page)).toHaveText('6 / 12')
    await page.getByRole('button', { name: 'Fit width' }).click()
    await expect.poll(width).toBe(fit)
    await expectAtTop(page, 6)
  })

  test('copies a link to the page in view', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    await page.goto(`${PDF}?page=4`)
    await expect(status(page)).toHaveText('4 / 12')
    await page.getByRole('button', { name: 'Next page' }).click()
    await page.getByRole('button', { name: 'Copy link to this page' }).click()
    await expect(page.getByRole('button', { name: 'Copy link to this page' })).toHaveText('copied')
    expect(new URL(await page.evaluate(() => navigator.clipboard.readText())).search).toBe('?page=5')
  })
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true })

  test('pages fill the width, drawn at the screen\'s resolution', async ({ page }) => {
    await page.goto(PDF)
    await expect(pdfPage(page, 1).locator('canvas')).toBeVisible()
    const at = await viewer(page).evaluate(box => {
      const c = box.querySelector('canvas')!
      return { box: box.clientWidth, css: c.getBoundingClientRect().width, pixels: c.width }
    })
    expect(at).toEqual({ box: at.box, css: at.box, pixels: at.box * 3 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  })
})

test.describe('by URL, outside a store', () => {
  const URL_PDF = 'https://reports.example.com/files/annual.pdf'

  test('opens another site\'s PDF at a page, with its own links', async ({ page }) => {
    await page.route(URL_PDF, route => route.fulfill({
      contentType: 'application/pdf', headers: { 'Access-Control-Allow-Origin': '*' }, body: Buffer.from(numberedPdf(12)),
    }))
    await page.goto(`/pdf?url=${encodeURIComponent(URL_PDF)}&page=3`)
    await expect(status(page)).toHaveText('3 / 12')
    await expect(pdfPage(page, 3).locator('[data-ft-pdf-text]')).toHaveText('page 3')
    await expect(page.getByRole('link', { name: 'open ↗' })).toHaveAttribute('href', `${URL_PDF}#page=3`)
    await expect(page.getByRole('link', { name: 'download' })).toHaveAttribute('href', URL_PDF)
  })

  test('says so when the server won\'t share the file', async ({ page }) => {
    await page.route(URL_PDF, route => route.fulfill({ status: 403, headers: { 'Access-Control-Allow-Origin': '*' }, body: '' }))
    await page.goto(`/pdf?url=${encodeURIComponent(URL_PDF)}`)
    await expect(page.getByText(/^error: /)).toBeVisible()
    await expect(page.getByRole('link', { name: 'open ↗' })).toBeVisible()
  })
})

test.describe('a file too big to read whole', () => {
  test('is read by range, and keeps its place as page sizes come in', async ({ page }) => {
    const pdf = Buffer.from(numberedPdf(12, 500_000))
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Expose-Headers': '*' }
    const asked: (number | 'whole')[] = []
    await page.route(/\/v1\/files\/get/, route => {
      const request = route.request()
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
      if (request.method() === 'HEAD') return route.fulfill({ headers: { ...cors, 'Content-Length': String(pdf.length) } })
      const range = /^bytes=(\d+)-(\d+)$/.exec(request.headers().range ?? '')
      if (!range) {
        asked.push('whole')
        return route.fulfill({ headers: cors, body: pdf })
      }
      const body = pdf.subarray(Number(range[1]), Number(range[2]) + 1)
      asked.push(body.length)
      return route.fulfill({ status: 206, headers: { ...cors, 'Content-Range': `bytes ${range[1]}-${range[2]}/${pdf.length}` }, body })
    })
    await page.goto('/http/big.pdf?page=6')
    await expect(pdfPage(page, 6).locator('[data-ft-pdf-text]')).toHaveText('page 6')
    await expect(status(page)).toHaveText('6 / 12')
    await expectAtTop(page, 6)
    // Back past page 4, which turns out landscape only once it's near.
    for (const n of [5, 4, 3]) {
      await page.getByRole('button', { name: 'Previous page' }).click()
      await expect(status(page)).toHaveText(`${n} / 12`)
      await expect(pdfPage(page, n).locator('canvas')).toBeVisible()
      await expectAtTop(page, n)
    }
    const ratio = (n: number) => pdfPage(page, n).evaluate(el => Math.round(100 * el.clientHeight / el.clientWidth) / 100)
    expect([await ratio(3), await ratio(4)]).toEqual([1.29, 0.77])
    expect(asked.filter(a => a === 'whole')).toEqual([])
    expect(asked.reduce<number>((sum, a) => sum + Number(a), 0)).toBeLessThan(pdf.length)
  })
})
