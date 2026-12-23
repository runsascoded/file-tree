import { expect, test } from '@playwright/test'

/** Every hermetic page, with file-tree's params declared under the
 *  `file-tree` owner (`src/url-state`) beside the site's own: none of the
 *  site's keys collides with one of file-tree's. A collision shows as a
 *  `conflicts` entry in use-prms reflection, and a `[use-prms]` warning. */
const ROUTES = [
  '/',
  '/docs/navigation.md',
  '/mock',
  '/mock/samples/events.parquet',
  '/mock/samples/catalog.sqlite',
  '/elide',
  '/fold',
  '/runs',
  '/snapshots',
  '/pdf',
]

test.describe('URL params', () => {
  for (const route of ROUTES) {
    test(`${route}: no key is claimed by both the site and file-tree`, async ({ page }) => {
      const warnings: string[] = []
      page.on('console', m => { if (m.text().startsWith('[use-prms]')) warnings.push(m.text()) })
      await page.goto(route)
      await page.waitForLoadState('networkidle')
      const conflicts = await page.evaluate(() => {
        type Row = { key: string; conflicts?: unknown[] }
        const handle = (globalThis as unknown as Record<symbol, { reflectParams: (o: object) => Row[] }>)[Symbol.for('use-prms.reflection')]!
        return handle.reflectParams({ strategy: 'query' }).filter(r => r.conflicts?.length).map(r => [r.key, r.conflicts])
      })
      expect({ warnings, conflicts }).toEqual({ warnings: [], conflicts: [] })
    })
  }
})
