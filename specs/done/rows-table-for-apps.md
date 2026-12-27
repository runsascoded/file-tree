# `RowsTable` for app tables: row links, expandable rows, paging by the app

From Ryan's review of crashes.hccs.dev's "Crash Details" table (crashes branch `svg`, `www/src/result-table.tsx`, an MUI table). He asked for date and time in separate columns, "date would repeat frequently so runs could be combined / the date only shown once. file-tree has impls of this, maybe that lib should expose a table component that's understood to not just be for file-trees. can it be used as is?"

`<RowsTable>` (`@rdub/file-tree/renderers/rowsTable`) is that component: sort, filter, paging, column resize, `ditto` runs, `paths`, groups, over rows in memory. crashes pins `@rdub/file-tree` at `0ca64f4a`, which predates it. crashes has since done the date-once-per-day run by hand in the MUI table, so this isn't blocking. These three gaps keep crashes from switching:

## 1. Row links

Each crash row opens that crash's page. crashes does it with a hidden `_href` per row plus an `onClick` on the `<tr>`.

**Want:** `rowHref?: (row) => string | undefined`.
- Clicking anywhere in the row navigates; Cmd/Ctrl-click and middle-click open a new tab. Links, buttons and inputs in cells keep their own clicks, and a click that ends a text selection doesn't navigate.
- `renderLink` (or a `navigate` callback) lets the app use its router.
- The row gets `cursor: pointer`, keeps the existing hover tint, and is reachable by keyboard: the first cell holds a real link, or the row is focusable with Enter to open.

## 2. Expandable rows

Ryan also floated each row expanding in place to show the crash's details (vehicles, people, conditions) instead of navigating.

**Want:** `renderExpanded?: (row) => ReactNode`: a disclosure column (▸/▾, a button with `aria-expanded`). The expanded content is a full-width row under it, and expanded state is kept per row key (`rowKey?: (row) => string`). It composes with `rowHref`: the disclosure button toggles, and the rest of the row navigates.

## 3. Paging done by the app

crashes fetches one page at a time from its API, keyed by date ("on or before 12/31/25", page size 10/20/50, about 1.6M rows in all), so it can't hand `RowsTable` every row.

**Want:** a controlled mode. Either `paging: false` (show the rows given, no footer; the app draws its own pager), or `page`, `pageSize`, `total`, `onPage` (the stock footer, driven by the app). Ditto runs and groups still compute over the rows shown, as they do per page now.

## Smaller

- **Discoverability:** the README's table section is under file viewers. A short "Tables of your own rows" section would help, or an export path without "renderers" in it (e.g. `@rdub/file-tree/table`), since apps with no files are the audience.
- **Cells holding React nodes:** crashes builds rows whose values are already React nodes (links, icon rows). Raw values plus `renderCell` is the right model, so crashes adapts to that; no change needed. But a note saying non-primitive values aren't sortable or filterable would save a surprise.

## Implemented

All three, plus the export path and the note. Where it differs from the ask:

- **Paging** is one prop, `paging?: false | TablePaging` (`{ page, pageSize, total?, onChange(page, pageSize) }`, `page` from 0), not loose `page`/`pageSize`/`total`/`onPage`: `onPage` was already the viewers' "page on screen changed" notification (`TablePageCtx`, for sibling widgets). App-paged, sort and filter controls are absent, since they'd act on one page of many; the app offers its own. `paging: false` keeps them (every row is there). The page-size picker keeps the first row on screen, asking the app for the matching page.
- **Row links**: `rowHref(row)` + `navigate(href)` (no `renderLink`). Clicks are handled once on the `<tbody>`, resolved to a row the way hover is, so a ditto run's merged cell opens the row under the pointer. Cmd/Ctrl/Shift-click and middle-click `window.open` a new tab; middle press doesn't start autoscroll on a linked row. Keyboard: linked rows are focusable (`tabIndex=0`, an accent focus ring) and Enter opens them (Cmd/Ctrl+Enter: new tab), rather than a real link in the first cell.
- **Expandable rows**: `renderExpanded(row)` + `rowKey(row)`. With no `rowHref` (or none for that row), a click anywhere in the row toggles. A ditto run splits at an expanded row (`splitAtExpanded`), its value restating under the details, since a merged cell can't span the details row. On a table wider than the screen (a phone), the details hold at the scroller's left edge, at most its width (`position: sticky` + `max-width: 100cqw`; `TableBrowser`'s scroller is now an inline-size container), so they wrap where they can be read.
- **Export path**: `@rdub/file-tree/table` (`src/table/index.ts`): `RowsTable`, `memoryTableSource`, `inferColumns`, the cell/run/group helpers and types.
- **Docs**: README "Tables of your own rows", `docs/tables.md#your-own-rows` (incl. the values-are-data note), `docs/exports.md`.
- **Demo**: `/rows` (`site/src/routes/RowsDemo.tsx`), a ticket log paged by a fake API, date runs, row links to `/rows/:id`, expandable rows, a queue link the app filters by; each ticket page lists that day's tickets with `paging={false}`. e2e `rows-demo.spec.ts` (9); unit `test/table-body.test.ts` (`splitAtExpanded`).
