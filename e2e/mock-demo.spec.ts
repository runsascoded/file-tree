import { expect, test, type Page } from '@playwright/test'

/** One row of the parquet table as its cell strings. `which` picks the
 *  header row or a 0-indexed body row. */
async function parquetRow(page: Page, which: 'header' | number): Promise<string[]> {
  const table = page.locator('table').last()
  const row = which === 'header' ? table.locator('thead tr') : table.locator('tbody tr').nth(which)
  return (await row.locator(which === 'header' ? 'th' : 'td').allTextContents()).map(t => t.trim())
}

/** Parquet header names, minus the sort glyph small-table mode adds
 *  and the demo's ⚙️ format control. */
async function headerNames(page: Page): Promise<string[]> {
  const ths = page.locator('table').last().locator('thead th')
  return (await ths.allTextContents()).map(t => t.replace(/[↕▲▼]|⚙️/gu, '').trim())
}

/** Whole JSON tree as one normalized line — carets included, so
 *  open/closed state is part of the assertion. Collapsed containers
 *  show as `{ N keys }` / `[ N items ]`. */
async function jsonTree(page: Page): Promise<string> {
  const text = await page.locator('.rdub-file-tree-json-tree').textContent()
  return (text ?? '').replace(/\s+/g, ' ').trim()
}

test.describe('MockDemo', () => {
  test('lists root entries', async ({ page }) => {
    await page.goto('/mock')

    await expect(page.getByRole('heading', { name: 'MockStore demo' })).toBeVisible()

    await expect(page.getByRole('link', { name: 'README.md', exact: true })).toBeVisible()
    await expect(page.getByRole('link', { name: 'config.json', exact: true })).toBeVisible()
    await expect(page.getByRole('link', { name: 'config.yaml', exact: true })).toBeVisible()
    await expect(page.getByRole('link', { name: 'docs/', exact: true })).toBeVisible()
    await expect(page.getByRole('link', { name: 'data/', exact: true })).toBeVisible()
    await expect(page.getByRole('link', { name: 'logs/', exact: true })).toBeVisible()
    await expect(page.getByRole('link', { name: 'samples/', exact: true })).toBeVisible()
    await expect(page.getByRole('link', { name: 'formats/', exact: true })).toBeVisible()

    await expect(page.getByText('8 entries')).toBeVisible()
  })

  test('navigates into a directory', async ({ page }) => {
    await page.goto('/mock')
    await page.getByRole('link', { name: 'docs/', exact: true }).click()
    await expect(page).toHaveURL(/\/mock\/docs\/?$/)

    await expect(page.getByRole('link', { name: 'intro.md', exact: true })).toBeVisible()
    await expect(page.getByRole('link', { name: 'squarified-treemaps.pdf', exact: true })).toBeVisible()
    await expect(page.getByRole('link', { name: 'guide/', exact: true })).toBeVisible()
    await expect(page.getByRole('link', { name: 'regions/', exact: true })).toBeVisible()
    await expect(page.getByText('4 entries')).toBeVisible()

    // The root crumb names the store, not "root" — which bucket you're
    // looking at is the one thing the page can't otherwise tell you.
    const breadcrumb = page.getByRole('navigation', { name: 'Breadcrumb' })
    await expect(breadcrumb.getByRole('link', { name: 'mock://demo-bucket/', exact: true })).toBeVisible()
    await expect(breadcrumb).toContainText('docs')
  })

  test('directory rows show their recursive size, not —', async ({ page }) => {
    await page.goto('/mock')
    // `walkTreeSource` rolls the store up in JS; the size cell of a dir
    // row is its recursive byte total. `docs/` = guide 698 + regions 742 +
    // intro.md 587 + squarified-treemaps.pdf 2.8 KB = 4.8 KB; assert the
    // whole row so a regression that drops the rollup (back to —) fails loudly.
    const docsRow = page.getByRole('row').filter({ hasText: /📁\s*docs\// })
    await expect(docsRow.getByRole('cell').nth(2)).toHaveText('4.8 KB')

    // Drilling in, the level's own rows roll up their subtrees and stay
    // additive with the parent.
    await page.getByRole('link', { name: 'docs/', exact: true }).click()
    const guideRow = page.getByRole('row').filter({ hasText: /📁\s*guide\// })
    await expect(guideRow.getByRole('cell').nth(2)).toHaveText('698 B')
    const regionsRow = page.getByRole('row').filter({ hasText: /📁\s*regions\// })
    await expect(regionsRow.getByRole('cell').nth(2)).toHaveText('742 B')
  })

  test('the treemap brush picker shows only when a treemap does', async ({ page }) => {
    const brush = page.getByText('treemap brush:')
    await page.goto('/mock/samples/')
    await expect(brush).toBeVisible()
    await page.goto('/mock/samples/?v=l')
    await expect(page.getByText('4 entries')).toBeVisible()
    await expect(brush).toHaveCount(0)
    // The long form, from before the demo golfed its keys, reads the same.
    await page.goto('/mock/samples/?view=list')
    await expect(page.getByText('4 entries')).toBeVisible()
    await expect(brush).toHaveCount(0)
  })

  test('the treemap toggle renders the tree as area, and a dir tile navigates', async ({ page }) => {
    await page.goto('/mock')
    // The list↔map toggle only appears when both a treeSource and a
    // treemapRenderer are wired. Switching to the map persists to
    // ?v=t and renders @open-athena/treemap's <Treemap> over the same
    // walked source that fills the dir-size cells.
    await page.getByRole('button', { name: 'Treemap view' }).click()
    await expect(page).toHaveURL(/\?v=t$/)
    // The map's own crumb bar reports the rooted node + its recursive
    // total (125.4 KB = samples 100.7K + formats 14.2K + logs 4.4K + docs 4.8K + the rest).
    await expect(page.getByText('root').first()).toBeVisible()
    await expect(page.getByText('125.4 KB')).toBeVisible()
    // samples dominates the map; its cell carries label + size. Locate
    // the branch cell itself (the click handler) rather than the label
    // span inside it, which the cell div intercepts pointer events for.
    const samples = page.locator('.dt-treemap-cell.branch', { hasText: 'samples' }).first()
    await expect(samples).toBeVisible()

    // Clicking a directory tile *navigates the browser* (the lockstep
    // model): the same navigation a listing-row click performs, so the URL
    // moves to the dir and the map re-roots there (biggest child
    // catalog.sqlite, 72 KB, now dominant). The map view comes along
    // (`?v=t`): drilling a map shouldn't drop you back in split view. Click
    // the label strip (top-left) so a nested child tile can't intercept.
    await samples.click({ position: { x: 30, y: 10 } })
    await expect(page).toHaveURL(/\/mock\/samples\/\?v=t$/)
    await expect(page.getByText('100.7 KB')).toBeVisible()
    const catalog = page.locator('.dt-treemap-cell', { hasText: 'catalog.sqlite' }).first()
    await expect(catalog).toBeVisible()
    await expect(catalog).toContainText('72.0 KB')
  })

  test('a dir tile moves the listing with it (lockstep drill = navigate)', async ({ page }) => {
    await page.goto('/mock')
    // Split view (default) shows the listing and the map over one source.
    // Drilling the map must move the *listing* too, not just the map — the
    // regression that motivated routing dir clicks through navigation.
    await expect(page.getByText('8 entries')).toBeVisible()
    const samples = page.locator('.dt-treemap-cell.branch', { hasText: 'samples' }).first()
    await expect(samples).toBeVisible()
    await samples.click({ position: { x: 30, y: 10 } })

    await expect(page).toHaveURL(/\/mock\/samples\/?$/)
    // The listing followed: samples/ has four files, and a samples/ row is
    // gone (we're inside it now).
    await expect(page.getByText('4 entries')).toBeVisible()
    await expect(page.getByRole('link', { name: 'catalog.sqlite', exact: true })).toBeVisible()
    await expect(page.getByRole('row').filter({ hasText: /📁\s*samples\// })).toHaveCount(0)
    // …and the breadcrumb.
    await expect(page.getByRole('navigation', { name: 'Breadcrumb' })).toContainText('samples')
  })

  test('pinning a file tile lights its listing row; a press anywhere off the map\'s cells, or Esc, clears it', async ({ page }) => {
    await page.goto('/mock')
    // A *file* tile toggles a persistent selection that lights the matching
    // listing row (the split-view cross-highlight). The row carries no
    // background until pinned.
    const cfgRow = page.getByRole('row').filter({ hasText: 'config.json' })
    const cfgTile = page.locator('.dt-treemap-cell', { hasText: 'config.json' }).first()
    const heading = page.getByRole('heading', { name: 'MockStore demo' })
    const none = 'rgba(0, 0, 0, 0)'
    const pinned = 'rgba(74, 158, 255, 0.18)'
    await expect(cfgRow).toHaveCSS('background-color', none)

    const pin = async () => {
      await cfgTile.click()
      // Move the cursor off the map: a live hover highlight (grey) takes visual
      // priority over the selection, and a real click leaves the cursor on the
      // tile, so read the selection colour with hover cleared. A move is no
      // press, so it leaves the pin.
      await heading.hover()
      await expect(cfgRow).toHaveCSS('background-color', pinned)
    }

    // A press anywhere off the map's cells clears it: no hunting for the tile.
    await pin()
    await heading.click()
    await expect(cfgRow).toHaveCSS('background-color', none)

    // So does Esc…
    await pin()
    await page.keyboard.press('Escape')
    await expect(cfgRow).toHaveCSS('background-color', none)

    // …and a second click on the same tile (the press on a cell is left to
    // the cell's own toggle).
    await pin()
    await cfgTile.click()
    await heading.hover()
    await expect(cfgRow).toHaveCSS('background-color', none)
  })

  test.describe('on touch', () => {
    // Tablet-wide, so `config.json`'s tile is big enough to carry its label.
    test.use({ hasTouch: true, isMobile: true, viewport: { width: 1024, height: 1366 } })
    test('tapping empty page clears a pinned tile', async ({ page }) => {
      await page.goto('/mock')
      const cfgRow = page.getByRole('row').filter({ hasText: 'config.json' })
      await page.locator('.dt-treemap-cell', { hasText: 'config.json' }).first().tap()
      await expect(cfgRow).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
      await page.getByRole('heading', { name: 'MockStore demo' }).tap()
      await expect(cfgRow).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    })
  })

  test('filters entries', async ({ page }) => {
    await page.goto('/mock')
    await expect(page.getByText('8 entries')).toBeVisible()

    const filter = page.getByRole('searchbox')
    await filter.fill('config')

    await expect(page.getByRole('link', { name: 'config.json', exact: true })).toBeVisible()
    await expect(page.getByRole('link', { name: 'config.yaml', exact: true })).toBeVisible()
    await expect(page.getByRole('link', { name: 'README.md', exact: true })).toHaveCount(0)
    await expect(page.getByText('2 / 8')).toBeVisible()

    await page.getByRole('button', { name: 'clear' }).click()
    await expect(filter).toHaveValue('')
    await expect(page.getByText('8 entries')).toBeVisible()
    await expect(page.getByRole('link', { name: 'README.md', exact: true })).toBeVisible()
  })

  test('opens README.md as rendered markdown', async ({ page }) => {
    await page.goto('/mock')
    await page.getByRole('link', { name: 'README.md', exact: true }).click()
    await expect(page).toHaveURL(/\/mock\/README\.md$/)

    // markdownRenderer (react-markdown) turns the README into real
    // headings + inline code, not a `<pre>` plaintext blob.
    await expect(page.getByRole('heading', { name: '@rdub/file-tree demo' })).toBeVisible()
    await expect(page.locator('code').filter({ hasText: 'MockStore' }).first()).toBeVisible()
  })

  test('renders a README.md inline below the directory listing', async ({ page }) => {
    await page.goto('/mock')
    // README is in the root listing AND rendered as a panel below.
    const readmePanel = page.locator('.rdub-file-tree-default-readme')
    await expect(readmePanel).toBeVisible()
    await expect(readmePanel.getByRole('heading', { name: '@rdub/file-tree demo' })).toBeVisible()
  })

  test('opens config.json with only the root expanded', async ({ page }) => {
    await page.goto('/mock/config.json')
    // `initialOpenDepth` defaults to 1: root open, every child closed.
    expect(await jsonTree(page)).toBe(
      '▾{"version": "0.0.1","demo": true,"server": ▸{ 2 keys }}',
    )
  })

  test('expands to a chosen depth', async ({ page }) => {
    await page.goto('/mock/config.json')
    // All-or-nothing is the wrong shape for a big document: "expand" is
    // unusable and "collapse" hides everything, while the level you
    // want is usually 2 or 3.
    await page.getByRole('button', { name: '2', exact: true }).click()
    expect(await jsonTree(page)).toBe(
      '▾{"version": "0.0.1","demo": true,"server": ▾{"host": "localhost","tls": ▸{ 2 keys }}}',
    )
    await page.getByRole('button', { name: '3', exact: true }).click()
    expect(await jsonTree(page)).toBe(
      '▾{"version": "0.0.1","demo": true,"server": ▾{"host": "localhost",'
      + '"tls": ▾{"enabled": false,"ciphers": ▸[ 2 items ]}}}',
    )
  })

  test('renders yaml as a tree, not highlighted text', async ({ page }) => {
    await page.goto('/mock/config.yaml')
    // YAML routes through the JSON tree via the registry, so it gets the
    // same collapsible nodes, search, depth controls and jq — the parser
    // is lazily imported, hence the retrying assertion.
    await expect(page.locator('.rdub-file-tree-json-tree')).toBeVisible()

    // Anchors/aliases are resolved (`servers` carries the merged
    // `defaults`), block scalars keep their newlines, and — the point —
    // comments survive. `yaml.parse()` drops them, so the renderer walks
    // the document and puts them back via `renderKey`.
    expect(await jsonTree(page)).toBe(
      '▾{'
      + '# Demo config — the tree viewer parses this, so YAML gets the same collapsible nodes,'
      + ' search, depth controls and jq as JSON. — inline comments attach to the line above them'
      + '"version": "0.0.1",'
      + '"demo": true,'
      + '# Anchors let a block be named once and reused. `defaults` is the anchor;'
      + ' the two servers below alias it.'
      + '"defaults": ▸{ 2 keys },'
      + '"servers": ▸[ 2 items ],'
      + '# Block scalars keep newlines (|) or fold them (>).'
      + '"notes": "A literal block. Newlines are preserved. ",'
      + '# a native date, not a string'
      + '"released": "2026-04-25",'
      + '"sources": ▸[ 2 items ]}',
    )

    // Depth 2 resolves the anchor: `defaults` is `&defaults`, and both
    // `servers` entries merged it (the second has 3 keys, having
    // overridden `timeout`).
    await page.getByRole('button', { name: '2', exact: true }).click()
    const at2 = await jsonTree(page)
    // Both servers have 3 keys: `<<: *defaults` merged `retries` and
    // `timeout` in, and the second overrode `timeout`. Merge keys are a
    // YAML 1.1 feature, so this needs `merge: true` — without it `<<`
    // stays a literal key and the anchor is *not* applied.
    expect(at2.slice(at2.indexOf('"defaults"'), at2.indexOf('# Block'))).toBe(
      '"defaults": ▾{"retries": 3,"timeout": 30},"servers": ▾[▸{ 3 keys },▸{ 3 keys }],',
    )
  })

  test('expand-all reaches every level in one click', async ({ page }) => {
    await page.goto('/mock/config.json')
    await page.getByRole('button', { name: 'all', exact: true }).click()
    // Regression: nodes that mount *because of* the expand used to
    // ignore it, so this took one click per level of nesting.
    expect(await jsonTree(page)).toBe(
      '▾{"version": "0.0.1","demo": true,"server": ▾{"host": "localhost",'
      + '"tls": ▾{"enabled": false,"ciphers": ▾["aes","chacha"]}}}',
    )
  })

  test('collapse-all closes the root', async ({ page }) => {
    await page.goto('/mock/config.json')
    await page.getByRole('button', { name: '0', exact: true }).click()
    expect(await jsonTree(page)).toBe('▸{ 3 keys }')
  })

  test('renders a parquet file, with inferred timestamps and column hooks', async ({ page }) => {
    await page.goto('/mock/samples/events.parquet')

    await expect(page.getByText('240 rows · 7 columns · 1 row group · 6.5 KB')).toBeVisible()

    expect(await headerNames(page)).toEqual(['dt', 'event_ts', 'recorded', 'id', 'region', 's2_cell', 'value'])
    // Only four columns get a format control: an id is what it is, and
    // `region`/`s2_cell` are already a link and a widget. `renderHeader`
    // is gated on `path`, so this is also the assertion that `path`
    // reaches the ctx.
    expect(await page.locator('thead').getByRole('button', { name: /: format$/ }).allInnerTexts()).toEqual(['⚙️', '⚙️', '⚙️', '⚙️'])

    // `dt` / `event_ts` are bare INT64s read as epochs; `recorded` is
    // annotated. `id` stays a *number* — it's a bare INT64 sitting
    // inside the epoch window, and only the name gate keeps it from
    // being read as a date. The `$` on `value` comes from the demo's
    // `renderCell`, so this row pins the hook too.
    expect(await parquetRow(page, 0)).toEqual([
      '2026-04-25', '2026-04-25 00:00:00Z', '2026-04-25 00:00:00Z',
      '1777075200000', 'nyc', '89c259c413', '$0',
    ])
  })

  test('a format change survives paging, and does not remount', async ({ page }) => {
    await page.goto('/mock/samples/events.parquet')
    const pager = page.getByText(/^rows /)

    await page.getByRole('button', { name: '\u203a', exact: true }).first().click()
    await expect(pager).toHaveText('rows 101\u2013200 / 240 \u00b7 page 2/3')

    // `dt` renders as an inferred epoch; `epoch` puts the integer back.
    await page.getByRole('button', { name: 'dt: format', exact: true }).click()
    await page.getByRole('menuitemradio', { name: 'epoch', exact: true }).click()
    expect((await parquetRow(page, 0))[0]).toBe('1777420800000')

    // The point of `parquetOptions`: options arrive as props on a stable
    // component type, so changing one re-renders the table rather than
    // remounting it. A remount would reset the pager to page 1/3 and
    // drop the row-group cache.
    await expect(pager).toHaveText('rows 101\u2013200 / 240 \u00b7 page 2/3')

    // Only the chosen column changes — `event_ts` is still formatted.
    expect((await parquetRow(page, 0))[1]).toBe('2026-04-25 01:01:40Z')
  })

  test('rows per page is a choice in the pager, kept in the URL, and keeps the first row on screen', async ({ page }) => {
    await page.goto('/mock/samples/events.parquet?p=2')
    const pager = page.getByText(/^rows /)
    const size = page.getByRole('combobox', { name: 'Rows per page' })
    await expect(pager).toHaveText('rows 101–200 / 240 · page 2/3')
    await expect(size.locator('option')).toHaveText(['25', '50', '100', '250', '1,000'])

    // Row 101 was first on screen, and still is: page 3 of 50s.
    await size.selectOption('50')
    await expect(pager).toHaveText('rows 101–150 / 240 · page 3/5')
    await expect(page).toHaveURL(/\/events\.parquet\?p=3&n=50$/)

    // The default size stays out of the URL.
    await size.selectOption('100')
    await expect(pager).toHaveText('rows 101–200 / 240 · page 2/3')
    await expect(page).toHaveURL(/\/events\.parquet\?p=2$/)
  })

  test('whole dollars drop `.00`, and line up with the values that have cents', async ({ page }) => {
    await page.goto('/mock/samples/events.parquet?s=-value')
    const cells = page.locator('table').last().locator('tbody tr td:last-child')
    await expect(cells.first()).toHaveText('$999')
    // Each cell's text, and the x its dollars end at (before any point).
    const shown = await cells.evaluateAll(tds => tds.slice(0, 8).map(td => {
      const text = td.textContent!
      const node = document.createTreeWalker(td, NodeFilter.SHOW_TEXT).nextNode()!
      const range = document.createRange()
      const point = text.indexOf('.')
      range.setStart(node, 0)
      range.setEnd(node, point < 0 ? text.length : point)
      return { text, dollarsEnd: range.getBoundingClientRect().right }
    }))
    expect(shown.map(s => s.text)).toEqual(['$999', '$998', '$997.93', '$996', '$995', '$994', '$993.17', '$992'])
    const ends = shown.map(s => s.dollarsEnd)
    expect(Math.max(...ends) - Math.min(...ends)).toBeLessThan(0.5)
  })

  test('an s2_cell renders a locator preview, portalled out of the table', async ({ page }) => {
    await page.goto('/mock/samples/events.parquet')

    // A cell can be a whole widget: the token is unreadable alone, so
    // hovering draws its footprint over the region's points. No tiles —
    // the SVG is built from the fixture, so this asserts no network.
    await page.locator('table').last().locator('tbody tr').first()
      .locator('td').nth(5).getByText('89c259c4').hover()

    const tip = page.getByRole('tooltip')
    await expect(tip).toBeVisible()
    expect((await tip.innerText()).split('\n')).toEqual([
      'token', '89c259c4', 'level', 'L13', '~edge', '1.1 km',
    ])
    const svg = tip.getByRole('img', { name: 'location of 89c259c4' })
    await expect(svg).toBeVisible()
    // Coastline under the points: bundled Natural Earth vectors, so the
    // locator reads as a place rather than a scatter — and no tiles, so
    // no key, no rate limit, no network.
    expect(await svg.locator('polyline').count()).toBeGreaterThan(0)

    // Portalled: an absolutely-positioned child would be clipped by the
    // table's scroll container, so the preview must not live inside it.
    expect(await tip.evaluate(el => el.closest('table') === null)).toBe(true)
  })

  test('columns can be hidden, and the choice is in the URL', async ({ page }) => {
    await page.goto('/mock/samples/events.parquet')
    await page.getByRole('button', { name: /^columns \d+\/\d+$/ }).click()

    const group = page.getByRole('group', { name: 'Columns' })
    await group.getByRole('checkbox', { name: 'id' }).uncheck()
    await group.getByRole('checkbox', { name: 'recorded' }).uncheck()

    // Shareable: the point of routing this through `usePersistedState`.
    await expect(page).toHaveURL(/[?&]h=id,recorded(&|$)/)
    await expect(page.getByRole('button', { name: /^columns \d+\/\d+$/ })).toHaveText('columns 5/7')

    expect(await headerNames(page)).toEqual(['dt', 'event_ts', 'region', 's2_cell', 'value'])
  })

  test('above the threshold, sort controls are absent and say why', async ({ page }) => {
    // The demo's CSV viewer sets `fullLoadMaxBytes: 0`, forcing the
    // streaming branch that no fixture here is big enough to reach.
    await page.goto('/mock/data/2024/q1.csv')
    await expect(page.getByText('56 B — streaming byte ranges; sorting needs the whole file.')).toBeVisible()
    // Absent, not disabled: a greyed arrow invites a click and teaches
    // nothing.
    await expect(page.getByRole('button', { name: /^value\s*[↕▲▼]$/ })).toHaveCount(0)

    // The parquet table is under the threshold, so it *does* sort.
    await page.goto('/mock/samples/events.parquet')
    await expect(page.getByRole('button', { name: /^value\s*[↕▲▼]$/ })).toHaveCount(1)
  })

  test('hiding a csv column does not shift the others', async ({ page }) => {
    // The regression this guards: cells are indexed by position in the
    // *source* row, so dropping a column from the render must not slide
    // the rest left. `value` has to still be `value`.
    await page.goto('/mock/data/2024/q1.csv?h=date')
    const t = page.locator('table').last()
    expect(await t.locator('thead th').allTextContents()).toEqual(['value'])
    expect(await t.locator('tbody tr td').allTextContents()).toEqual(['$100', '$150', '$200'])
  })

  test('use-kbd\'s "URL parameters" lists file-tree\'s params, labeled', async ({ page }) => {
    await page.goto('/mock/samples/events.parquet?p=2&s=-value&h=id')
    await expect(page.getByRole('button', { name: /^columns \d+\/\d+$/ })).toHaveText('columns 6/7')
    await page.getByRole('button', { name: 'Search paths (⌘K)' }).click()
    await page.keyboard.type('URL parameters')
    await page.keyboard.press('Enter')
    const dialog = page.getByRole('dialog', { name: 'URL parameters' })
    // The ones set, as label + URL value; unset ones list too, as `absent`.
    const setRows = dialog.locator('.kbd-url-param:not([data-state="absent"])')
    await expect(setRows).toHaveCount(3)
    const set = await setRows.locator('.kbd-url-param-head').evaluateAll(heads =>
      heads.map(h => [h.querySelector('.kbd-url-param-label')!.textContent, h.querySelector('.kbd-url-param-value')!.textContent]))
    expect(set.sort()).toEqual([['Hidden columns', 'h=id'], ['Page', 'p=2'], ['Sort', 's=-value']])
  })

  test('in use-prms reflection, file-tree\'s params are owned by file-tree, all of them declared, none conflicting', async ({ page }) => {
    await page.goto('/mock/samples/events.parquet?p=2')
    await expect(page.getByText(/^rows 101/)).toBeVisible()
    // Through the global handle a toolkit reads (use-kbd does). Keys no
    // component on this page uses (`t`, `j`, …) are there as declared.
    const rows = await page.evaluate(() => {
      type Row = { key: string; owner?: string | null; conflicts?: unknown[] }
      const handle = (globalThis as unknown as Record<symbol, { reflectParams: (o: object) => Row[] }>)[Symbol.for('use-prms.reflection')]!
      return handle.reflectParams({ strategy: 'query' }).map(r => [r.key, r.owner ?? null, r.conflicts ?? []])
    })
    expect(rows.sort()).toEqual(['c', 'd', 'f', 'h', 'j', 'n', 'o', 'p', 'q', 's', 't', 'v', 'w'].map(k => [k, 'file-tree', []]))
  })

  test('a small table sorts, and the sort is in the URL', async ({ page }) => {
    await page.goto('/mock/samples/events.parquet')

    // The fixture is 6.5 KB, well under `fullLoadMaxBytes`, so the whole
    // file is loaded and every column is sortable. Above the threshold
    // these controls are absent — sorting needs the whole table, and on
    // a large file that isn't a trade-off, it's a hang.
    await page.getByRole('button', { name: /^value\s*[↕▲▼]$/ }).click()
    await expect(page).toHaveURL(/[?&]s=value/)

    // Ascending: `value` cycles 0…999, so the smallest come first — and
    // the sort is over *every* row, not just the visible page.
    expect((await parquetRow(page, 0))[6]).toBe('$0')

    await page.getByRole('button', { name: /^value\s*[↕▲▼]$/ }).click()
    await expect(page).toHaveURL(/[?&]s=-value/)
    expect((await parquetRow(page, 0))[6]).toBe('$999')

    // Third click clears it, back to file order.
    await page.getByRole('button', { name: /^value\s*[↕▲▼]$/ }).click()
    expect((await parquetRow(page, 0))[0]).toBe('2026-04-25')
  })

  test('filters a small table, counting matches', async ({ page }) => {
    await page.goto('/mock/samples/events.parquet?q=nyc')
    // 240 rows cycling nyc/sfo/lax.
    await expect(page.getByText('80 / 240', { exact: true })).toBeVisible()
    expect((await parquetRow(page, 0))[4]).toBe('nyc')
  })

  test('above the threshold, a comparison prunes row groups from the footer', async ({ page }) => {
    // `.pqt` is the same rows in four row groups, registered with `fullLoadMaxBytes: 0`, so
    // this is the streaming path. There's no table to filter — but a
    // comparison can still be answered from statistics already loaded,
    // without decoding any column data.
    await page.goto('/mock/samples/events.pqt?q=id >= 1777075200500')
    await expect(page.getByText('3 / 4 row groups can match')).toBeVisible()

    // A value outside every range prunes everything, and says so
    // instead of rendering an empty table.
    await page.goto('/mock/samples/events.pqt?q=id >= 9999999999999')
    await expect(page.getByText('0 / 4 row groups can match')).toBeVisible()
    await expect(page.getByText(/^No row group can contain a match/)).toBeVisible()

    // A bare word is not a comparison: a substring says nothing about a
    // range, so nothing can be pruned and the viewer says why.
    await page.goto('/mock/samples/events.pqt?q=nyc')
    await expect(page.getByText(/only comparisons/)).toBeVisible()
  })

  test('the pager steps through the row groups a comparison left', async ({ page }) => {
    // Row groups 3 and 4 can match; the pager's two pages are those.
    await page.goto('/mock/samples/events.pqt?q=id >= 1777075200840')
    const footer = page.getByText(/^row group \d/)
    const firstId = async () => (await parquetRow(page, 0))[3]
    await expect(page.getByText('2 / 4 row groups can match')).toBeVisible()
    await expect(footer).toHaveText('row group 3 / 4 · rows 121–180 / 240 · 1.9 KB')
    await expect.poll(firstId).toBe('1777075200840')

    await page.getByRole('button', { name: '»', exact: true }).click()
    await expect(footer).toHaveText('row group 4 / 4 · rows 181–240 / 240 · 1.8 KB')
    await expect.poll(firstId).toBe('1777075201260')
    await expect(page).toHaveURL(/[?&]p=2(&|$)/)
    await expect(page.getByRole('button', { name: '»', exact: true })).toBeDisabled()
  })

  test('publishes the page and the hovered cell to a sibling panel', async ({ page }) => {
    await page.goto('/mock/samples/events.parquet')
    const aside = page.locator('aside')

    // `onPage`: the panel plots every row on screen — the thing a
    // per-cell tooltip structurally cannot show.
    await expect(aside).toContainText('100 rows of 240')
    expect(await aside.locator('svg rect').count()).toBe(100)

    // `onCellHover`: exactly one of those is highlighted, and the detail
    // below identifies it.
    await page.locator('table').last().locator('tbody tr').first()
      .locator('td').nth(5).getByText('89c259c4').hover()
    await expect(aside).toContainText('89c259c4')
    await expect(aside).toContainText('s2_cell · string')
    expect(await aside.locator('svg rect[fill-opacity="0.7"]').count()).toBe(1)

    // Paging re-publishes.
    await page.getByRole('button', { name: '›', exact: true }).first().click()
    await expect(aside).toContainText('rows 101–200')
  })

  test('a parquet cell can link to another file in the tree', async ({ page }) => {
    await page.goto('/mock/samples/events.parquet')

    // `renderCell` turns `region` into an FK: the first row is `nyc`,
    // and the link resolves within the same `<FileTree>` route rather
    // than reloading the app.
    const cell = page.locator('table').last().locator('tbody tr').first().locator('td').nth(4)
    await cell.getByRole('link').click()

    await expect(page).toHaveURL(/\/mock\/docs\/regions\/nyc\.md$/)
    await expect(page.getByRole('heading', { name: 'NYC' })).toBeVisible()
  })

  test('the same renderCell serves the csv viewer', async ({ page }) => {
    await page.goto('/mock/data/2024/q1.csv')

    // `renderMoney` is written once against the format-neutral
    // `TableCellCtx` and passed to both viewers — the `value` column
    // formats here exactly as it does in the parquet table, even though
    // CSV hands it over as a string.
    // Retrying assertions, not a one-shot `allTextContents()`: the CSV viewer
    // reads + parses asynchronously behind a lazy chunk, so a bare read races
    // the load and can catch the `loading…` placeholder (as the sibling `.log`
    // test below notes). `toHaveText` polls until the row settles.
    const rows = page.locator('tbody tr')
    await expect(rows.first().locator('td')).toHaveText(['2024-01-01', '$100'])
    await expect(rows.nth(1).locator('td')).toHaveText(['2024-02-01', '$150'])
  })

  test('a consumer-registered viewer handles a format the library lacks', async ({ page }) => {
    await page.goto('/mock/logs/2026-01-01.log')

    // `.log` has no `kind` in `parsePath` and no `*Renderer` prop — it
    // reaches the page only through `<FileTree viewers>`, lazily. Without
    // the registry this renders as plain `<pre>` text, so the split
    // level/message structure is what proves the viewer ran.
    // Retrying form, deliberately: the viewer is behind `React.lazy`
    // *and* an async read, so a one-shot read races the chunk.
    const lines = page.locator('pre > div')
    await expect(lines).toHaveText([
      'INFO System started',
      'DEBUG Connected to db',
    ])
    await expect(lines.first().locator('span')).toHaveText('INFO')
  })

  test('decorates directory-listing cells', async ({ page }) => {
    await page.goto('/mock/data/2024')

    // `renderCell` (dir listing) appends a label derived from the key,
    // wrapping the node the listing would have rendered — so the link
    // itself still reads as the bare filename.
    const names = await page.locator('tbody tr td:nth-child(2)').allTextContents()
    expect(names.map(t => t.replace(/\s+/g, ' ').trim())).toEqual([
      'q1.csv Q1 2024',
      'q2.csv Q2 2024',
    ])
    // The label is appended *around* the default node, so the link is
    // still just the filename — decorating, not replacing.
    await expect(page.getByRole('link', { name: 'q1.csv', exact: true })).toBeVisible()
  })

  test('jq filters the parsed document', async ({ page }) => {
    // Regression: `jq.wasm` resolved against the *page* URL, so it
    // 404'd into the SPA fallback on every route and jq never worked at
    // all. Nothing asserted it, so it stayed broken.
    await page.goto('/mock/config.json?j=.server.tls')
    // Retrying: jq is a ~2.8 MB wasm module fetched on first use.
    await expect.poll(() => jsonTree(page)).toBe('▾{"enabled": false,"ciphers": ▸[ 2 items ]}')
  })

  test('jq works on yaml, over the merged document', async ({ page }) => {
    // Second regression: the jq effect ran before the *async* YAML parse
    // resolved and never retried, so every YAML filter failed with
    // "Unsupported data type". Both `servers` show 3 keys because
    // `<<: *defaults` merged — which needs `merge: true`, off by default
    // in YAML 1.2.
    await page.goto('/mock/config.yaml?j=.servers')
    await expect.poll(() => jsonTree(page)).toBe('▾[▸{ 3 keys },▸{ 3 keys }]')
  })

  test('search opens only what it needs, and closes as it narrows', async ({ page }) => {
    await page.goto('/mock/config.json')
    const search = page.getByRole('searchbox')

    // A one-character prefix matches deep in the tree...
    await search.fill('e')
    await expect.poll(() => jsonTree(page)).toBe(
      // "e" reaches "enabled", "ciphers" and "aes" — so the whole
      // spine down to the ciphers array opens.
      '▾{"version": "0.0.1","demo": true,"server": ▾{"host": "localhost",'
      + '"tls": ▾{"enabled": false,"ciphers": ▾["aes","chacha"]}}}',
    )

    // ...and narrowing has to *undo* that. One-way opening leaves
    // everything the early prefix touched hanging open.
    await search.fill('demo')
    await expect.poll(() => jsonTree(page)).toBe(
      '▾{"version": "0.0.1","demo": true,"server": ▸{ 2 keys }}',
    )
  })

  /** One row of the SQLite table as its trimmed cell strings. */
  async function sqliteRow(page: Page, which: 'header' | number): Promise<string[]> {
    const table = page.locator('table').last()
    const row = which === 'header' ? table.locator('thead tr') : table.locator('tbody tr').nth(which)
    return (await row.locator(which === 'header' ? 'th' : 'td').allTextContents()).map(t => t.trim())
  }

  test('the sqlite viewer pages a database without reading it whole', async ({ page }) => {
    await page.goto('/mock/samples/catalog.sqlite')
    await expect(page.getByRole('combobox', { name: 'Table' })).toBeVisible()

    // Defaults to the first object in the database.
    expect(await sqliteRow(page, 'header')).toEqual(['code ↕', 'name ↕', 'timezone ↕'])
    expect(await sqliteRow(page, 0)).toEqual(['nyc', 'New York', 'America/New_York'])

    // The read counter is the point of the viewer: three tiny tables and
    // a view, browsed with a handful of ranged reads rather than a
    // download. Asserting a bound rather than an exact count — the
    // number depends on where SQLite's B-tree pages happen to land.
    const stats = (await page.getByText(/^\d+ reads · \d+ cached$/).textContent()) ?? ''
    const reads = Number(/^(\d+) reads/.exec(stats)?.[1])
    expect(reads).toBeGreaterThan(0)
    expect(reads).toBeLessThan(6)
  })

  test('sqlite pushes sort, filter and paging down to the engine', async ({ page }) => {
    await page.goto('/mock/samples/catalog.sqlite?t=rides&s=-duration_s')

    await expect(page.locator('table tbody tr').first()).toBeVisible()
    expect(await sqliteRow(page, 'header')).toEqual(
      ['id ↕', 'station_id ↕', 'started_at ↕', 'duration_s ▼', 'member ↕'])
    // Longest ride first, with the consumer's `renderCell` formatting
    // seconds and the boolean.
    expect(await sqliteRow(page, 0)).toEqual(
      ['287', '12', '2026-01-02 10:21:37', '59m 59s', 'member'])
    await expect(page.getByText('900 rows · 1–25')).toBeVisible()
    await expect(page.getByText('page 1 / 36')).toBeVisible()

    // Filtering is a `WHERE`, so the total and the page count both move.
    await page.getByPlaceholder('filter').fill('2026-01-05 11')
    await expect(page.getByText('7 rows · 1–7')).toBeVisible()
    await expect(page.getByText('7 / 900')).toBeVisible()
  })

  test('a sqlite cell can link to another table', async ({ page }) => {
    await page.goto('/mock/samples/catalog.sqlite?t=rides')

    // `station_id` is a foreign key, rendered as a real link — the whole
    // viewer state is query params, so cross-table navigation is a URL.
    const fk = page.locator('tbody tr').first().getByRole('link')
    await expect(fk).toHaveText('14')
    await fk.click()

    await expect(page).toHaveURL(/\?t=stations&q=Station\+014$/)
    expect(await sqliteRow(page, 0)).toEqual(
      ['14', 'Station 014', 'lax', '26', '37.14', '-121.86'])
    await expect(page.getByText('1 row · 1–1')).toBeVisible()
  })

  test('sqlite keeps a shared ?p=', async ({ page }) => {
    // The page-reset effect has to fire on a *change* of table/filter/
    // sort, not on mount — otherwise a pasted link opens at page 1.
    await page.goto('/mock/samples/catalog.sqlite?t=stations&q=lax&p=2')
    await expect(page.getByText('page 2 / 2')).toBeVisible()
    expect(await sqliteRow(page, 0)).toEqual(
      ['77', 'Station 077', 'lax', '27', '37.77', '-121.23'])
    await expect(page).toHaveURL(/[?&]p=2(&|$)/)
  })

  test('sqlite rows per page: a choice in the pager, keeping the first row on screen', async ({ page }) => {
    // The demo's default is 25 rows, so page 3 starts at row 51.
    await page.goto('/mock/samples/catalog.sqlite?t=stations&p=3')
    await expect(page.getByText('page 3 / 5')).toBeVisible()
    expect((await sqliteRow(page, 0))[1]).toBe('Station 051')

    await page.getByRole('combobox', { name: 'Rows per page' }).selectOption('50')
    await expect(page.getByText('page 2 / 3')).toBeVisible()
    expect((await sqliteRow(page, 0))[1]).toBe('Station 051')
    await expect(page).toHaveURL(/\?t=stations&p=2&n=50$/)
  })

  test('the same view renders against a remote engine', async ({ page }) => {
    // `?engine=server` swaps `sqliteCatalog` (wasm in this tab) for
    // `httpTableCatalog` (wasm in a Vite middleware, which is what a
    // Cloudflare Worker would run). Everything below the catalog is the
    // same component, so the assertion is that nothing visibly changes.
    await page.goto('/mock/samples/catalog.sqlite?engine=server&t=rides&s=-duration_s')

    await expect(page.locator('table tbody tr').first()).toBeVisible({ timeout: 15_000 })
    expect(await sqliteRow(page, 'header')).toEqual(
      ['id ↕', 'station_id ↕', 'started_at ↕', 'duration_s ▼', 'member ↕'])
    expect(await sqliteRow(page, 0)).toEqual(
      ['287', '12', '2026-01-02 10:21:37', '59m 59s', 'member'])
    await expect(page.getByText('900 rows · 1–25')).toBeVisible()

    // The browser made no ranged reads of its own — there is no
    // database in this tab to read.
    await expect(page.getByText(/^\d+ reads · \d+ cached$/)).toHaveCount(0)

    // Sort and filter are the server's `ORDER BY` and `WHERE`.
    await page.getByPlaceholder('filter').fill('2026-01-05 11')
    await expect(page.getByText('7 rows · 1–7')).toBeVisible()
  })

  test('shows error for non-existent path', async ({ page }) => {
    await page.goto('/mock/missing.md')
    await expect(page.getByText(/^error:.*NotFoundError/)).toBeVisible()
  })
})

test.describe('MockDemo markdown links', () => {
  test('relative links resolve against the file\'s place in the tree, and navigate in-app', async ({ page }) => {
    await page.goto('/mock/docs/regions/nyc.md')
    const link = page.getByRole('link', { name: 'events.parquet', exact: true })
    // The site's `<base href="/">` would send a raw `../../samples/…` to
    // `/samples/…`; resolved against `docs/regions/`, it stays in the tree.
    expect(await link.getAttribute('href')).toBe('/mock/samples/events.parquet')
    await page.evaluate(() => { (window as unknown as { marker: number }).marker = 1 })
    await link.click()
    await expect(page).toHaveURL('/mock/samples/events.parquet')
    await expect(page.getByText('240 rows · 7 columns · 1 row group · 6.5 KB')).toBeVisible()
    expect(await page.evaluate(() => (window as unknown as { marker?: number }).marker)).toBe(1)
  })

  test('a dir link keeps its trailing slash', async ({ page }) => {
    await page.goto('/mock/docs/intro.md')
    expect(await page.getByRole('link', { name: 'data/', exact: true }).getAttribute('href')).toBe('/mock/data/')
  })
})

/** ⌘K path search (`treePathEndpoint` + use-kbd's Omnibar): this folder's
 *  hits first (unlabeled), the rest of the tree under "Elsewhere", SPA navigation. */
test.describe('MockDemo path search', () => {
  /** Remote results as `[group] label — description` lines, in display order. */
  async function results(page: Page): Promise<string[]> {
    const rows = page.locator('.kbd-omnibar-result')
    return rows.evaluateAll(els => els.map(el => {
      const t = (cls: string) => el.querySelector(`.${cls}`)?.textContent?.trim() ?? ''
      return `[${t('kbd-omnibar-result-category')}] ${t('kbd-omnibar-result-label')} — ${t('kbd-omnibar-result-description')}`
    }))
  }

  test('ranks the current folder above the rest, and navigates without a reload', async ({ page }) => {
    await page.goto('/mock/docs/')
    await expect(page.getByRole('link', { name: 'intro.md', exact: true })).toBeVisible()
    await page.evaluate(() => { (window as unknown as { marker: number }).marker = 1 })

    await page.getByRole('button', { name: 'Search paths (⌘K)' }).click()
    const input = page.locator('.kbd-omnibar-input')
    await input.fill('usage')
    await expect.poll(() => results(page)).toEqual([
      '[] usage.md — docs/guide/usage.md · 345 B',
    ])
    // Outside this folder: listed under the lower-priority "Elsewhere" group.
    await input.fill('q1')
    await expect.poll(() => results(page)).toEqual([
      '[Elsewhere] q1.csv — data/2024/q1.csv · 56 B',
      '[Elsewhere] q1.csv — data/2025/q1.csv · 56 B',
    ])
    await input.press('Enter')
    await expect(page).toHaveURL('/mock/data/2024/q1.csv')
    await expect(page.locator('.kbd-omnibar')).toHaveCount(0)
    // Same document: `onExecuteRemote` navigated the SPA, no full reload.
    expect(await page.evaluate(() => (window as unknown as { marker?: number }).marker)).toBe(1)
  })
})
