import { expect, test } from '@playwright/test'

/** `/snapshots`: `snapshotTreeSource` over an in-browser disk-tree
 *  snapshot library (`site/src/fixtures/snapshots.ts`), in a `MockStore`. */
test.describe('snapshot demo', () => {
  const sizeOf = (page: import('@playwright/test').Page, dir: string) =>
    page.getByRole('row').filter({ hasText: new RegExp(`📁\\s*${dir}/`) }).getByRole('cell').nth(2)

  test('dir sizes come from the snapshot, and follow the picked one', async ({ page }) => {
    await page.goto('/snapshots')
    // The newest scan *is* the `/mock` tree, so its precomputed rollups
    // agree with what `walkTreeSource` computes live there (4.8 KB).
    await expect(sizeOf(page, 'docs')).toHaveText('4.8 KB')
    await expect(sizeOf(page, 'logs')).toHaveText('4.4 KB')

    // The older scan: a shorter intro, three logs not yet written.
    await page.getByTestId('snapshot-pick').selectOption('11')
    await expect(sizeOf(page, 'docs')).toHaveText('4.5 KB')
    await expect(sizeOf(page, 'logs')).toHaveText('3.5 KB')
    // The (split-view) map reads the snapshot, not the store: the older
    // scan's since-deleted `tmp/` is a tile there, though the live
    // listing has no such row.
    const tmpTile = page.locator('.dt-treemap-cell', { hasText: 'tmp' })
    await expect(tmpTile.first()).toContainText('4.0 KB')
    await expect(page.getByRole('row').filter({ hasText: /📁\s*tmp\// })).toHaveCount(0)
    await page.getByTestId('snapshot-pick').selectOption('')
    await expect(tmpTile).toHaveCount(0)
  })

  /** The compare table's rows, cell texts, `tfoot`'s total last. */
  const diffRows = (page: import('@playwright/test').Page) =>
    page.getByTestId('diff-list').locator('tbody tr, tfoot tr')
      .evaluateAll(trs => trs.map(tr => [...tr.querySelectorAll('td')].map(td => td.textContent)))

  test('Compare mode: the two newest scans as a diff map over a table', async ({ page }) => {
    await page.goto('/snapshots')
    await page.getByRole('button', { name: 'Compare snapshots' }).click()
    await expect(page).toHaveURL(/\/snapshots\?v=d$/)
    await expect(page.getByLabel('Compare from')).toHaveValue('11')
    await expect(page.getByLabel('Compare to')).toHaveValue('12')
    // Biggest growth first, unchanged in the middle, the removal last; a
    // status the Δ doesn't make plain is tagged after the name.
    await expect.poll(() => diffRows(page)).toEqual([
      ['samples/', '78.5 KB', '100.7 KB', '+22.2 KB'],
      ['logs/', '3.5 KB', '4.4 KB', '+1009 B'],
      ['docs/', '4.5 KB', '4.8 KB', '+293 B'],
      ['config.json', '187 B', '187 B', ''],
      ['config.yaml', '665 B', '665 B', ''],
      ['data/', '209 B', '209 B', ''],
      ['formats/', '14.2 KB', '14.2 KB', ''],
      ['README.md', '267 B', '267 B', ''],
      ['tmp/removed', '4.0 KB', '—', '−4.0 KB'],
      ['total4 of 9 changed', '105.9 KB', '125.4 KB', '+19.5 KB'],
    ])
    // The map: `<DiffTreemap>`, its root strip carrying the churn (▲ grew,
    // ▼ shrank, Δ net), and the removed `tmp/` drawn at its old size.
    const map = page.locator('.ft-diff-map')
    await expect(map.locator('.dt-treemap-crumbs')).toHaveText('mock://demo-bucket/— 129.4 KB ▲ 23.5▼ 4.0Δ +19.5')
    await expect(map.locator('.dt-treemap-cell', { hasText: /^tmp/ })).toContainText('4.0 KB')

    // The pair goes in the URL, and comes out again at the newest two.
    await page.getByLabel('Compare to').selectOption('11')
    await expect(page).toHaveURL(/\/snapshots\?v=d&c=11\.\.11$/)
    await expect.poll(async () => (await diffRows(page)).at(-1)).toEqual(['total0 of 9 changed', '105.9 KB', '105.9 KB', ''])
    await page.getByLabel('Compare to').selectOption('12')
    await expect(page).toHaveURL(/\/snapshots\?v=d$/)
  })

  test('a compare drill keeps Compare mode and the picked pair', async ({ page }) => {
    await page.goto('/snapshots?v=d')
    // Pick the pair backwards: what was removed reads as added.
    await page.getByLabel('Compare from').selectOption('12')
    await page.getByLabel('Compare to').selectOption('11')
    await expect(page).toHaveURL(/\/snapshots\?v=d&c=12\.\.11$/)
    await expect.poll(async () => (await diffRows(page)).find(r => r[0]!.startsWith('tmp/'))).toEqual(['tmp/added', '—', '4.0 KB', '+4.0 KB'])

    // A table row's dir link…
    await page.getByTestId('diff-list').getByRole('link', { name: 'logs/' }).click()
    await expect(page).toHaveURL(/\/snapshots\/logs\/\?v=d&c=12\.\.11$/)
    await expect.poll(() => diffRows(page)).toEqual([
      ['2026-01-01.log', '46 B', '46 B', ''],
      ['2026-01-02.log', '52 B', '52 B', ''],
      ['2026-01-03.log', '2.6 KB', '2.6 KB', ''],
      ['2026-01-04.log', '798 B', '798 B', ''],
      ['2026-01-07.logremoved', '12 B', '—', '−12 B'],
      ['2026-01-05.logremoved', '113 B', '—', '−113 B'],
      ['2026-01-06.logremoved', '884 B', '—', '−884 B'],
      ['total3 of 7 changed', '4.4 KB', '3.5 KB', '−1009 B'],
    ])

    // …and a dir cell in the map both stay in Compare mode.
    await page.goto('/snapshots?v=d')
    await page.locator('.ft-diff-map .dt-treemap-cell', { hasText: /^docs/ }).first().click({ position: { x: 8, y: 6 } })
    await expect(page).toHaveURL(/\/snapshots\/docs\/\?v=d$/)
    await expect.poll(async () => (await diffRows(page)).map(r => r[0])).toEqual(['intro.md', 'guide/', 'regions/', 'squarified-treemaps.pdf', 'total1 of 4 changed'])
  })
})
