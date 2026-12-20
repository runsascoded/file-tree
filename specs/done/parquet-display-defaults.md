# Parquet display defaults: pandas index (first, pinned), 1-based rows, calendar dates, digit grouping; listing fit at phone width

*(From the `$c/hccs/path` session, 2026-12-19. Built 2026-12-20; see [As built](#as-built) for where it differs.)*

path's `/files` page ([`www/src/FilesPage.tsx`][path FilesPage]) is `<FileTree>` + `ParquetViewer` over its DVX-tracked files. Viewing `data/2013.pqt` there on a phone showed several things that read worse than they should. All of them are generic, so they belong here as defaults rather than as per-project config.

The file, for reference: 204 rows, 12 columns, written by `df.to_parquet(path, engine='fastparquet')` from a frame indexed by `(month, station)`:

```
avg daily, avg weekday, avg sat, avg sun, avg holiday     INT64
total, total weekday, total sat, total sun, total holiday INT64
month                                                     INT64 TIMESTAMP(MILLIS), always the 1st of the month, 00:00 UTC
station                                                   BYTE_ARRAY UTF8
key-value metadata `pandas`: {"index_columns": ["month", "station"], …}
```

The viewer currently shows it as:

```
rows 0–100 / 204 · page 1/3
avg daily | avg weekday | … | total holiday | month             | station
     3511 |        4067 | … |          2238 | 2013-01-01 00:00Z | Christopher Street
```

and it should read like `pd.read_parquet` prints it:

```
rows 1–100 / 204 · page 1/3
month   | station            | avg daily | avg weekday | …
2013-01 | Christopher Street |     3,511 |       4,067 | …
   "    | 9thStreet          |     4,033 |       4,452 | …
```

## 1. Honor pandas' index: column order, and sparsified outer levels

pandas (with fastparquet or pyarrow) writes index columns *last*, and records them in the `pandas` key-value metadata. `pd.read_parquet` restores them as the index, i.e. at the left. The viewer ignores the metadata, so the file's key columns land at the far right, off-screen on a phone.

- Read the `pandas` key-value metadata (hyparquet: `metadata.key_value_metadata`). Its `index_columns` entries are column names (strings) or, for a `RangeIndex`, a dict like `{"kind": "range", …}` that has no column; ignore the dicts.
- Move the named index columns first, in `index_columns` order.
- Mark them as the index, the way pandas' repr does: e.g. bold headers, or a rule after the last index column.
- With two or more index columns, default `ditto` on for all but the last (pandas' `display.multi_sparse`, on by default). Runs are computed over the displayed page, so this holds under any sort.
- A consumer's explicit `ditto`, `hiddenColumns`, etc. win over these defaults.
- polars and DuckDB write no `pandas` metadata; nothing changes for them.

### Pin the index columns when scrolling right

The header row already floats: the table scrolls inside a `maxHeight: 70vh` box with a `position: sticky; top: 0` header row. Nothing pins columns, so on a phone, scrolling right to `total sun` loses `month` and `station`, and the numbers no longer say what they're for.

- Pin the index columns: `position: sticky`, `left` = the sum of the widths of pinned columns before it (measured, since widths are content-sized), an opaque background (the same `Canvas`-based one the header uses), and a `z-index` above body cells. The header cells of pinned columns pin both ways (`top: 0` and their `left`), above everything.
- A shadow or rule on the last pinned column's right edge, shown only while scrolled right, so it reads as floating.
- Option `pinColumns?: number | string[]` in `TableViewerOptions`: the first N displayed columns, or these by name. Default: the pandas index columns (none for files without them). `0` turns it off. The other table viewers (CSV, JSONL, SQLite) get it too, default 0.
- Skip pinning when the pinned columns would take more than about half the box's width (e.g. a long string index on a phone), so the rest can still be read.
- Must compose with `ditto`'s floating run labels, which are `position: sticky` vertically inside their cells, and with `resizableColumns`' drag handles.

## 2. Row range: 1-based, inclusive

`RowPager` prints `rows 0–100 / 204`: `rowStart` 0-based inclusive, `rowEnd` exclusive. The other table viewers (`tableBrowser.tsx`: CSV, JSONL, SQLite) print `rows 1–100`. Make parquet match: `rows 1–100 / 204`. Same for the row-group footer (`row group 1 / 3 · rows 0–25,000`).

The URL too: `?page=` is the 0-based row-group index, so the page that says "page 2/3" is `?page=1`. Make it 1-based (first page omitted, as now), matching what's displayed and the PDF viewer's `?page=N` (`specs/pdf-viewer.md`). Old 0-based links then open one page *earlier* (`?page=1`, the second page, is now the first); nothing can tell the two apart, so there's no shim.

## 3. Temporal precision: day, month, year

`precisionOf` never returns `'day'` for a `TIMESTAMP` column, so midnight-aligned values print as `2013-01-01 00:00Z`. The `TemporalPrecision` doc already says the point is that "a column of midnight-aligned days doesn't render as a wall of zeros".

- `'day'` when every sampled value is at 00:00 UTC: `2013-01-01`.
- `'month'` when every sampled value is the 1st of a month at 00:00 UTC: `2013-01`.
- `'year'` when every sampled value is Jan 1 at 00:00 UTC: `2013`.
- Require at least two distinct values for `'month'` and `'year'`: one value can't show the granularity, and a single-row `2013-01-01` shouldn't print as `2013`.
- The raw value stays one hover away (`cellRaw` / `ElideCtx.raw`), and header stats (`statValue`) use the same format.

## 4. Digit grouping for numbers

Numbers render via `String(v)`: `121939`. Group digits (`121,939`) with `toLocaleString()`, as the library already does for its own counts.

- Decide per column, so a column reads consistently: group when it's numeric and its largest absolute value (row-group stats max, else the page) is ≥ 10,000. Years, small codes and columns of 4-digit counts stay bare.
- Never group a column whose name looks like an identifier: `id`, `year`, `zip`, `fips`, `code`, or a `_id` / `_year` / `_code` suffix.
- Floats: group the integer part and keep the digits as written (no rounding).
- bigints too (`BigInt.prototype.toLocaleString`).
- Display only: sorting, filtering and the raw tooltip see the raw value.
- An option in `TableViewerOptions`, e.g. `groupDigits?: boolean` (default `true`), so the other table viewers get it where a column is typed numeric.

## 5. Directory listing at phone width

At ~400px:

- **Size wraps.** `107.5 KB` wraps the unit under the number. Give the size cell `white-space: nowrap`.
- **An empty column costs the space.** With no `lastModified` on any entry (manifest- and HTTP-backed stores often have none), the `modified` column is an empty 63px column, and with sizes unwrapped it's what pushes them off a 390px screen. Hide the column when no entry in the listing has `lastModified`, the way `specs/listing-row-details.md` proposes for its `rows` column.
- **Long names.** `_` and `.` aren't line-break opportunities, so `avg_weekday_month_grouped.json` can't wrap and widens the page. `overflow-wrap: anywhere` fixes the width but breaks mid-word (`…grouped.js` / `on`). A `<wbr>` after each `_` and `.` in the name lets it wrap at word boundaries, only when the table can't fit.

path works around all three in `www/src/FilesPage.{tsx,scss}`: `renderCell` wraps sizes in `.files-size` and adds the `<wbr>`s to names, and CSS hides the third column of `table:has(.files-size)`. It drops those after bumping to a build with this.

## As built

- **Pinning threshold**: skipped when the pinned columns would leave less than a *quarter* of the box, not half. At 390px, `month` and `station` are 236px of a 340px box (69%), so "about half" would have turned pinning off for this very file, and the test below with it.
- **Edge cue**: a 1px rule always ends the index, and the last pinned column's rule thickens to 2px while something is scrolled under it. No shadow: `box-shadow` isn't drawn on the cells of a collapsed-border table.
- **`?page=`** became 1-based in the SQLite / JSONL / rows viewers too, which had the same 0-based param. For a parquet file small enough to load whole, it's now the page of *rows* (it was the row-group index, so the page the pager showed was never in the URL). CSV's page still isn't in the URL.
- **Row-group pager under a predicate**: it stepped by file-wide row-group index while `page` indexed the surviving groups, and decoded the wrong group. Fixed, since renumbering touched the same lines. `/mock/samples/events.pqt` has four row groups now, so e2e covers it.
- **Temporal precision** scans the whole column before settling on `'day'` or coarser, rather than a sample: a time of day past the sample would be dropped from display.
- **Label names** also cover compact dates (`ym`, `ymd`, `yyyymm`, `yyyymmdd`), suffixes after a space, `-` or `.`, and camelCase (`stationId`).
- **Digit grouping** judges by the footer's bounds only when every row group has them; otherwise by the decoded rows.
- **`modified`** also stays when a consumer's `renderCell` returns something for it. `MockStore` takes `defaultLastModified: null`, so a store without mtimes can be mocked; the docs site uses it.
- The column picker's panel inherited its summary line's opacity (70% or 85%), so the table showed through it. It's opaque now.

path can drop, after bumping: `breakable` and the `.files-size` wrapper from `FilesPage.tsx`'s `renderCell`, and the `.files-size` and `:nth-child(3)` rules from `FilesPage.scss`.

## Tests

In `test/{temporal,digits,column-pin,parquet-index,breakable}.test.ts` and `e2e/parquet-index.spec.ts`, over the real `2013.pqt` (`site/src/fixtures/path2013.ts`, shown at `/mock/samples/path-2013.parquet`).

Exact equality throughout:

- A fixture parquet shaped like `2013.pqt` (index columns written last, `pandas` metadata naming them) renders headers `['month', 'station', 'avg daily', …]`, first rows `['2013-01', 'Christopher Street', '3,511', …]` and `['"', '9thStreet', '4,033', …]` (whatever the ditto mark renders as), and the label `rows 1–100 / 204`.
- Pinning (Playwright, 390px viewport, that fixture): after scrolling the table box right by 300px, the `month` and `station` header and body cells' bounding-box `left`s are unchanged, and a non-index column's moved by 300.
- `temporal.test.ts`: midnight-aligned → `'day'`; first-of-month → `'month'`; Jan 1 → `'year'`; a single distinct first-of-month value → `'day'`.
- Digit grouping: a column with max 9,999 stays bare; one with max 10,000 groups every value; `id` / `year` columns never group.

## Related, elsewhere

The dist build's `package.json` loses `peerDependenciesMeta`: of the 13 peers, only `react`, `react-dom` and `react-router-dom` come out optional. So pnpm (with `autoInstallPeers`) tries to install `@rdub/treemap`, which isn't on npm, and fails with `ERR_PNPM_FETCH_404`. path, hbt and njt each carry a `pnpm.packageExtensions` workaround. The cause is npm-dist's `DEFAULT_PKG_FIELDS`, and a spec for it already exists at `$c/js/npm-dist/specs/preserve-peer-dependencies-meta.md` (from the hbt session, 2026-09-27). That's outside the `gh/` repo, so a session there may not have seen it.

[path FilesPage]: https://github.com/hudcostreets/path/blob/main/www/src/FilesPage.tsx
