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
