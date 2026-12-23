/** Format-neutral hooks for the table-shaped viewers.
 *
 *  These started life on the parquet viewer, but nothing about them is
 *  parquet: a currency column is a currency column whether it arrived
 *  as `.parquet`, `.csv`, a SQLite table, or a Zarr slice, and a
 *  consumer shouldn't write the same `renderCell` once per format.
 *  Every table-shaped viewer takes `TableViewerOptions`; formats with
 *  more to offer extend it (parquet adds row-group statistics and
 *  timestamp inference).
 *
 *  Deliberately no React import — these are types, so a consumer can
 *  name them without pulling a renderer into their bundle.
 *
 *  See `specs/viewer-registry.md` for where this is going. */
import type { CSSProperties, MouseEvent as ReactMouseEvent, ReactNode } from 'react'
import type { SortComparators } from './tableSort'
// Type-only (erased at build) — no runtime dependency on the React module.
import type { ResizeScope } from './columnResize'
import type { PinOption } from './columnPin'
import type { DittoOption, GroupRows, PathsOption, TableRun } from './tableRuns'

/** What a viewer can say about a column without knowing its format.
 *
 *  `kind` is a coarse *reading* of the column, not its storage type —
 *  it's what a consumer branches on when the point is presentation
 *  ("right-align numbers", "these are dates"). Formats that know more
 *  extend this: parquet carries the physical/logical type it actually
 *  read, CSV knows only the name. Absent when the format can't say —
 *  a bare CSV column is genuinely untyped, and guessing is the
 *  consumer's call, not the library's. */
export interface TableColumn {
  name: string
  kind?: 'number' | 'string' | 'temporal' | 'boolean' | 'binary'
}

export interface TableCellCtx<C extends TableColumn = TableColumn> {
  value: unknown
  column: C
  /** The whole row, for cells whose rendering depends on a sibling. */
  row: Record<string, unknown>
  /** The row `dRow` positions from this one, in display order (after
   *  sort/filter) *on the current page*: `at(-1)` is the row above, `at(1)`
   *  the row below, `at(0)` this row. `undefined` past either edge of the
   *  page. Lazy — a renderer that never calls it costs nothing — so it's the
   *  seam for anything that depends on neighboring rows (run collapsing, deltas,
   *  group boundaries); see {@link repeatsAbove}, `dittoRenderer`. */
  at: (dRow: number) => Record<string, unknown> | undefined
  /** @deprecated `at(-1)`. A getter over it, so equally lazy. */
  readonly prevRow?: Record<string, unknown>
  /** Row index. Absolute within the file where the viewer can know it
   *  (parquet pages within a row group, so it can); page-relative where
   *  it can't — the CSV viewer paginates by *bytes*, so it has no way
   *  to count the rows it skipped. Check the viewer before relying on
   *  it for anything but `key`s. */
  rowIndex: number
  /** Path of the file being viewed, so one module-scope renderer can
   *  dispatch across a tree of unrelated schemas rather than needing a
   *  viewer per file. */
  path: string
  /** What the viewer would have rendered for this cell. */
  defaultNode: ReactNode
  /** The most digits after the point among this column's values: the whole
   *  file's where the viewer has loaded it, else the rows it has (a parquet
   *  row group, a page). `0` when every value is whole; `undefined` for a
   *  column that isn't numeric, or whose fractions are too long to line up
   *  (see `columnFractionDigits`). For a renderer that reformats numbers
   *  and wants their points in line, e.g. currency with whole values'
   *  cents dropped: `ctx.fractionDigits ? padFraction('$258', 0, 2) : '$258'`. */
  fractionDigits?: number
  /** This cell's place in a run of equal values on the page, for a column
   *  listed in the viewer's `ditto` option; `undefined` otherwise, or when
   *  the cell is in no run. A `ditto` mode of `'none'` computes runs without
   *  drawing them, so a `renderCell` can draw its own. */
  run?: TableRun
}

/** Per-cell render hook: called for every cell, decorate the ones you
 *  care about and return `ctx.defaultNode` for the rest. Mirrors
 *  `renderCell` (dir listing) and `renderValue` (JSON tree) — the
 *  library hands back the node it would have rendered and gets out of
 *  the way. */
export type TableCellRenderer<C extends TableColumn = TableColumn> = (ctx: TableCellCtx<C>) => ReactNode

/** A run in a `ditto` column, as its merged cell sees it: the viewer draws
 *  each run (mode ≠ `'none'`) as one cell spanning its rows, and a
 *  {@link RunRenderer} fills it. The built-ins (`runRenderer`) use nothing
 *  but this, so a consumer's own renderer is on equal footing. */
export interface RunCellCtx<C extends TableColumn = TableColumn> {
  /** The run's first value. */
  value: unknown
  column: C
  /** The run's rows, in display order. */
  rows: Record<string, unknown>[]
  /** Display rows the cell spans: the run's rows plus any group header rows
   *  inside it. */
  span: number
  /** Each run row's display offset within the span, from 0 — so row `k`
   *  occupies `[offsets[k], offsets[k] + 1) / span` of the cell's height. */
  offsets: number[]
  /** The first row's cell as the viewer would draw it (after `renderCell`
   *  and elision). */
  defaultNode: ReactNode
  /** `top` for a `position: sticky` value, so it floats just under the
   *  table's sticky header. */
  stickyTop: number
  path: string
}

export type RunRenderer<C extends TableColumn = TableColumn> = (ctx: RunCellCtx<C>) => ReactNode

/** Build a {@link TableCellCtx}, with `prevRow` as a lazy getter over `at`. */
/** The rows-per-page choices a pager offers by default. */
export const PAGE_SIZES: readonly number[] = [25, 50, 100, 250, 1000]

export { alignFraction, columnFractionDigits, fractionDigitsOf, MAX_ALIGNED_FRACTION, padFraction } from './fraction'

export function tableCellCtx<C extends TableColumn>(ctx: Omit<TableCellCtx<C>, 'prevRow'>): TableCellCtx<C> {
  return Object.defineProperty(ctx, 'prevRow', { get: () => ctx.at(-1), enumerable: true }) as TableCellCtx<C>
}

/** Compose cell renderers left to right: each receives the previous one's
 *  output as `defaultNode`, so a stage that returns `defaultNode` for cells it
 *  doesn't touch passes them through. `undefined` stages are skipped, so an
 *  optional renderer can be chained unconditionally. E.g.
 *  `chainCellRenderers(dittoRenderer(['owner']), formatMoney)` — `formatMoney`
 *  sees the ditto mark as `defaultNode` on a repeated `owner`. */
export function chainCellRenderers<C extends TableColumn>(
  ...renderers: readonly (TableCellRenderer<C> | undefined)[]
): TableCellRenderer<C> | undefined {
  const rs = renderers.filter((r): r is TableCellRenderer<C> => r !== undefined)
  if (rs.length <= 1) return rs[0]
  return ctx => rs.reduce<ReactNode>((node, r) => {
    // Copy descriptors, not values, so `prevRow` stays a lazy getter.
    const next = Object.defineProperties({}, Object.getOwnPropertyDescriptors(ctx)) as TableCellCtx<C>
    next.defaultNode = node
    return r(next)
  }, ctx.defaultNode)
}

/** Whether this cell's value repeats the row above's (same column, on the
 *  page). `Object.is`, so a run of equal strings/numbers counts but two
 *  distinct `Date`/blob objects (ref-unequal) never do. The first row of a
 *  page has nothing above it, so never repeats. */
export function repeatsAbove(ctx: Pick<TableCellCtx, 'value' | 'column' | 'at'>): boolean {
  const above = ctx.at(-1)
  return above !== undefined && Object.is(ctx.value, above[ctx.column.name])
}

export interface TableHeaderCtx<C extends TableColumn = TableColumn> {
  column: C
  path: string
  /** What the viewer would have rendered for this header. */
  defaultNode: ReactNode
}

export type TableHeaderRenderer<C extends TableColumn = TableColumn> = (ctx: TableHeaderCtx<C>) => ReactNode

/** Attributes merged over a column's default `<td>` / `<th>` styling.
 *  Returning nothing leaves the default untouched. */
export type TableColumnProps<C extends TableColumn = TableColumn> =
  (col: C, path: string) => { style?: CSSProperties; className?: string } | void

/** Rows per page of a table previewed in a listing row (`embedded`). */
export const PREVIEW_ROWS = 20

/** The page a viewer just rendered. */
export interface TablePageCtx<C extends TableColumn = TableColumn> {
  rows: Record<string, unknown>[]
  /** Visible columns, in render order. */
  columns: readonly C[]
  path: string
  /** Index of the first row *within the file*, where the viewer knows
   *  it — see `TableCellCtx['rowIndex']` for when it doesn't. */
  pageStart: number
  /** Total rows in the file, or `null` when the viewer can't know
   *  (CSV paging by bytes never learns one). */
  totalRows: number | null
}

export interface TableViewerOptions<C extends TableColumn = TableColumn> {
  renderCell?: TableCellRenderer<C>
  /** Per-column header content — a place to hang format toggles, stat
   *  readouts, and the like. */
  renderHeader?: TableHeaderRenderer<C>
  /** Per-column `<td>` attributes, merged over the viewer's defaults. */
  cellProps?: TableColumnProps<C>
  /** Per-column `<th>` attributes. Separate from `cellProps` so
   *  overriding one doesn't silently change the other. */
  headerProps?: TableColumnProps<C>
  /** Show a `columns (5/7)` control for hiding columns. Wide tables are
   *  common and horizontal scrolling is a poor way to read one; hiding
   *  needs no extra data, so it works at any file size.
   *
   *  Off by default — it adds chrome, and a viewer shouldn't grow a
   *  control the host didn't ask for. Bind `usePersistedState` to the
   *  URL and the choice becomes shareable (`?hide=a,b`). */
  columnPicker?: boolean
  /** Columns hidden initially, by name. Independent of `columnPicker`:
   *  set this alone to drop columns the reader can't restore. */
  hiddenColumns?: readonly string[]
  /** Load the whole table at or below this many bytes, which unlocks
   *  sorting and an exact row count. Above it the viewer streams as it
   *  always has and those controls are *absent* — not disabled.
   *  Default `DEFAULT_FULL_LOAD_MAX_BYTES` (~5 MB); `0` never loads,
   *  `Infinity` always does.
   *
   *  Bytes rather than rows: it's the number a viewer knows before
   *  reading anything, and a row count is only knowable after the
   *  decision it would inform. */
  fullLoadMaxBytes?: number
  /** Called when the rendered page changes — the rows now on screen,
   *  for a sibling widget: a map of the current page, a chart, a
   *  summary. The viewer can't render these itself; consumers lay the
   *  table and the widget out side by side (ctbk's is a full-height
   *  flex sibling), so the data has to flow *out*.
   *
   *  The callback is held in a ref, so an inline arrow is safe — its
   *  identity changing every render will not re-fire this. */
  onPage?: (ctx: TablePageCtx<C>) => void
  /** Called with the cell under the cursor, and `null` on leave.
   *
   *  For one rich preview panel driven by the table, rather than a
   *  tooltip per cell. Same ref treatment as `onPage`. */
  onCellHover?: (ctx: TableCellCtx<C> | null) => void
  /** Per-column comparator override, for when the default (numeric if
   *  both values parse as numbers, else locale string order) reads a
   *  column wrong — a version string, an ordered enum. */
  sortComparators?: SortComparators
  /** Rows per page, for viewers that paginate by *rows* — parquet, which
   *  pages within a row group. Ignored where a viewer paginates by bytes
   *  (CSV reads fixed byte ranges, so it has no rows-per-page). Default
   *  100. A preview in a listing shows {@link PREVIEW_ROWS} at most. */
  pageSize?: number
  /** The choices of rows per page in the pager, stored as `rows` in
   *  `usePersistedState`; `false` for none. `pageSize` is the default
   *  and is always offered. Default {@link PAGE_SIZES}. */
  pageSizes?: readonly number[] | false
  /** Columns whose runs of equal values collapse, so the eye lands where
   *  a column changes. Each run renders as one cell spanning its rows, its
   *  value floating at the top of the run's visible part as the table
   *  scrolls; the mode picks what's drawn below it: nothing (`'sticky'`,
   *  the default), `〃` per row (`'mark'`, what a list of names means), a
   *  rule ending in `└` (`'line'`), or a rule with arrowheads (`'arrow'`).
   *  `'none'` computes runs (`ctx.run`) without merging. Per column:
   *  a `key` (run on a derived value, e.g. a relative-time bucket), `min`
   *  length, `float: false`, or your own `render` ({@link RunRenderer}).
   *  See {@link RunSpec}.
   *
   *  Runs are computed on the rendered page in display order (over visible
   *  rows, when groups collapse), so a run spanning a page boundary
   *  restarts. Empty values never join a run. `renderCell` is called for a
   *  run's first cell only; its output is the run renderer's `defaultNode`. */
  ditto?: DittoOption
  /** Columns holding `/`-separated paths, drawn so the part that changes
   *  stands out. A list of names dims, in each row, the whole segments it
   *  shares with the row above; a record picks `'dim'` or `'tree'` per column
   *  (`'tree'`: rows with a common parent are grouped under one parent row,
   *  and show only their tail — when the page is sorted by that column, else
   *  `'dim'`, noted in the header's tooltip). The cell's title is always the
   *  full path, and copying it yields the full path. A `scheme://` counts as
   *  part of the first segment. See {@link PathMode}. */
  paths?: PathsOption
  /** Row groups: each group a collapsible header row above its rows, nested
   *  via `children`. `pathGroups(col)` (a multi-level path tree; what
   *  `paths: { col: 'tree' }` uses) and `runGroups(col)` are built in; any
   *  {@link GroupRows} works. Collapse state persists via `usePersistedState`
   *  (`?fold=`). */
  groups?: GroupRows
  /** How long cell values that outgrow their column are rendered — the
   *  clip and the way the full value comes back. `true`/absent is the
   *  batteries-included default (clip at 30em, native `title` = the full
   *  value); `false` turns clipping off entirely; an object overrides
   *  individual axes ({@link ElideConfig}). See {@link resolveElide}. */
  elide?: ElideConfig | boolean
  /** Let the reader drag a column's right edge to pin its width (and
   *  double-click the handle to auto-fit the widest cell). Off by default
   *  — a viewer shouldn't grow a handle on every header unasked. A pinned
   *  width overrides the `elide` cap for that column.
   *
   *  `true` remembers widths per `(path, column)` via `usePersistedState`
   *  (shareable `?cw=…`). Pass `{ scope }` to widen that — `'schema'`
   *  (same-column-set files share, in `localStorage`), `'column'` (by name,
   *  global), or your own `(columns, path) => string`. See `columnResize`
   *  and {@link ResizeScope}. */
  resizableColumns?: boolean | ColumnResizeConfig
  /** Columns that stay in view while the table scrolls right: the first N
   *  displayed, or these by name. `0` for none, the default, except that
   *  parquet pins a pandas index. Skipped when the pinned columns would
   *  fill most of the box (a long string key on a phone). */
  pinColumns?: PinOption
  /** Group the digits of numeric columns (`121,939`). Per column: one whose
   *  values all stay under 10,000, or whose name says its digits are a label
   *  (`id`, `year`, `zip_code`), stays bare. Display only; the raw value is
   *  on the cell's tooltip. Default `true`. No effect on CSV, which has no
   *  numeric columns to go by. */
  groupDigits?: boolean
}

/** Options for {@link TableViewerOptions.resizableColumns} beyond a bare
 *  `true`. */
export interface ColumnResizeConfig {
  scope?: ResizeScope
}

/** One elidable cell, as an `elide` tooltip sees it. */
export interface ElideCtx<C extends TableColumn = TableColumn> {
  value: unknown
  /** The full value as text — what the tooltip should show — or `undefined`
   *  when the value has no readable scalar form (see {@link cellTitle}). */
  text: string | undefined
  /** The underlying scalar as text, when the cell shows a lossy
   *  *interpretation* of it (a temporal integer drawn as a date; later, a
   *  formatted number). Absent when the cell shows the value verbatim. A
   *  rich tooltip can surface this ("raw: …") alongside {@link text}. */
  raw?: string
  /** The node the cell renders (the viewer default, or a consumer
   *  `renderCell`), for a tooltip render-prop to wrap. */
  node: ReactNode
  column: C
  row: Record<string, unknown>
  path: string
}

/** Which side of a too-wide value the ellipsis consumes. See
 *  {@link ElideConfig.ellipsis}. */
export type EllipsisMode = 'end' | 'start' | 'middle'

/** How many trailing characters `ellipsis: 'middle'` keeps verbatim — the
 *  informative tail of a path (shard id, step, extension). Matches mgu's
 *  `elideMid` default. */
export const MIDDLE_TAIL = 12

/** How a table viewer handles a value too wide for its column: the clip,
 *  and the tooltip that brings the clipped tail back. Every field has a
 *  default (see {@link ELIDE_DEFAULTS}); the top-level `elide: true` preset
 *  binds them all, and each is independently overridable — so a consumer
 *  moves along one axis without restating the rest.
 *
 *  `ellipsis` (below) is the newest axis: where the value is clipped, not
 *  just how wide the column is. */
export interface ElideConfig<C extends TableColumn = TableColumn> {
  /** The column's width cap. A CSS length clips and ellipsizes overflow;
   *  `false` renders at natural width so an outer scroller can reveal the
   *  whole column (the "wide mode" escape hatch). Default `'30em'`. */
  maxWidth?: string | false
  /** Which side of a clipped value the ellipsis eats — the informative
   *  characters differ by column, so this is per-column:
   *   - `'end'` (default): CSS clip, `checkpoints/adam-lr1.00e-…`. Right for
   *     prose; useless for keys that share a long prefix (every row shows
   *     the same head, the ellipsis hides the only part that differs).
   *   - `'start'`: keep the tail, `…step-042000/shard-00000.safetensors`.
   *     Pure CSS (`direction: rtl` on the cell + a `<bdi>` around the value,
   *     so a path's own characters keep their order). The prefix-sharing fix.
   *   - `'middle'`: keep both ends, `checkpoints/adam-…00000.safetensors`.
   *     Pure CSS too — a flex `head`(clip-end) + fixed last-{@link MIDDLE_TAIL}
   *     chars `tail` — no measurement. Only splits a **string** cell rendered
   *     by default (a custom `renderCell` or non-string value falls back to
   *     `'end'`, since there's no text to split).
   *
   *  A bare mode applies to every column; a `{ name: 'start' }` record or a
   *  `(column) => mode` picks per column — a table mixes paths (tail matters)
   *  with prose (head matters). Default `'end'`. */
  ellipsis?: EllipsisMode | Partial<Record<string, EllipsisMode>> | ((column: C) => EllipsisMode | undefined)
  /** Surface the native `title` only when the cell is *measured* to clip
   *  its value — a tooltip that just repeats a fully-visible value is
   *  noise. Default `true`. `false` = a title on every scalar, as before.
   *
   *  Measured on hover (`scrollWidth > clientWidth`, see
   *  {@link cellClipped}), so it costs nothing until a pointer arrives —
   *  no per-cell `ResizeObserver`. Governs the `'native'` strategy; an
   *  *interpreted* cell (see {@link ElideCtx.raw}) titles regardless, since
   *  its tooltip shows something the cell doesn't. A `tooltip` render-prop
   *  owns its own hover, so gate it there ({@link cellClipped} on the
   *  `<td>`), as the reference demo does. */
  onlyWhenClipped?: boolean
  /** The tooltip that recovers the clipped tail:
   *   - `'native'` (default): a browser `title` tooltip = the full value.
   *     Applied only to a default-rendered scalar cell — a consumer
   *     `renderCell` may reformat the value, so it owns its own title.
   *   - `false`: none.
   *   - `(ctx) => ReactNode`: your own (rich) tooltip — usually a floating
   *     panel, though any node is fair game. `file-tree` stays free of any
   *     tooltip dependency; you supply it, wrapping `ctx.node` and reading
   *     `ctx.text`. Applied whether or not a `renderCell` is present —
   *     passing it *is* the opt-in. */
  tooltip?: 'native' | false | ((ctx: ElideCtx<C>) => ReactNode)
  /** What the tooltip shows for a value, when not the full raw text.
   *  Default {@link cellTitle} (scalars → their string, others → nothing). */
  content?: (value: unknown) => string | undefined
}

/** {@link ElideConfig} with every default filled in. */
export interface ResolvedElide<C extends TableColumn = TableColumn> {
  maxWidth: string | false
  tooltip: 'native' | false | ((ctx: ElideCtx<C>) => ReactNode)
  content: (value: unknown) => string | undefined
  onlyWhenClipped: boolean
  /** Per-column ellipsis mode, normalized from {@link ElideConfig.ellipsis}'s
   *  mode / record / function shapes. Defaults to `'end'`. */
  ellipsis: (column: C) => EllipsisMode
}

const ELLIPSIS_END = (): EllipsisMode => 'end'

/** Normalize {@link ElideConfig.ellipsis}'s three shapes to one resolver.
 *  `undefined` reuses the shared `'end'` default (so an override that leaves
 *  `ellipsis` alone keeps `ELIDE_DEFAULTS.ellipsis`'s identity). */
function normalizeEllipsis<C extends TableColumn>(
  e: ElideConfig<C>['ellipsis'],
): (column: C) => EllipsisMode {
  if (e === undefined) return ELLIPSIS_END
  if (typeof e === 'string') return () => e
  if (typeof e === 'function') return c => e(c) ?? 'end'
  return c => e[c.name] ?? 'end'
}

/** The batteries-included preset `elide: true` (and the absent default)
 *  resolve to: clip at 30em, recover the full value via a native `title`,
 *  shown only where the value actually clips, ellipsis at the end. */
export const ELIDE_DEFAULTS: ResolvedElide = {
  maxWidth: '30em', tooltip: 'native', content: cellTitle, onlyWhenClipped: true,
  ellipsis: ELLIPSIS_END,
}

/** Fold an `elide` option down to a fully-resolved strategy. `true`/absent
 *  → the {@link ELIDE_DEFAULTS} preset; `false` → clip and tooltip both off;
 *  an object → the preset with its axes overridden. */
export function resolveElide<C extends TableColumn>(elide: ElideConfig<C> | boolean | undefined): ResolvedElide<C> {
  if (elide === false) return { ...ELIDE_DEFAULTS, maxWidth: false, tooltip: false }
  if (elide === true || elide === undefined) return ELIDE_DEFAULTS
  const { ellipsis, ...rest } = elide
  return { ...ELIDE_DEFAULTS, ...rest, ellipsis: normalizeEllipsis(ellipsis) }
}

/** The style contribution of an elide strategy: only the width cap, since
 *  the clip idiom (`nowrap`/`overflow`/`ellipsis`) already lives in
 *  {@link TD_STYLE}. `maxWidth: false` → `'none'` (natural width). */
export function elideCellStyle(el: ResolvedElide): CSSProperties {
  return { maxWidth: el.maxWidth === false ? 'none' : el.maxWidth }
}

/** Whether a cell clips its content — its full text is wider than the box,
 *  so the ellipsis is actually hiding something. The measurement behind
 *  `onlyWhenClipped`, and the blessed check for a `tooltip` render-prop that
 *  wants to open only on clipped cells: call it in the tooltip's own hover
 *  handler with the `<td>` (a length heuristic mis-fires on narrow columns
 *  and under `maxWidth: false`). The `+1` absorbs sub-pixel rounding. */
export function cellClipped(el: HTMLElement): boolean {
  return el.scrollWidth > el.clientWidth + 1
}

/** The per-cell result of an elide strategy: what to hang on the `<td>` for
 *  the native tooltip — either a static `title`, or an `onMouseEnter` that
 *  sets one only once the cell is measured to clip ({@link cellClipped}) —
 *  and the node to render (possibly a tooltip render-prop's wrapper). */
export interface ElideCell {
  title?: string
  onMouseEnter?: (e: ReactMouseEvent<HTMLElement>) => void
  node: ReactNode
}

/** Apply an elide strategy's *tooltip* to one cell — the width cap is a
 *  style concern ({@link elideCellStyle}); this is the tooltip half.
 *  `hasCustomRender` (a `renderCell` replaced the default node, so owns its
 *  own title) gates the `'native'` default, but a tooltip render-prop
 *  applies regardless. */
export function applyElide<C extends TableColumn>(
  el: ResolvedElide<C>,
  args: { value: unknown; node: ReactNode; hasCustomRender: boolean; column: C; row: Record<string, unknown>; path: string; raw?: string; ellipsis?: EllipsisMode },
): ElideCell {
  const { value, node, hasCustomRender, column, row, path, raw, ellipsis } = args
  if (el.tooltip === false) return { node }
  const text = el.content(value)
  if (typeof el.tooltip === 'function') {
    return { node: el.tooltip({ value, text, raw, node, column, row, path }) }
  }
  // 'native': the browser title. A consumer `renderCell` owns its own title.
  if (hasCustomRender) return { node }
  const shown = raw ?? text
  if (!shown) return { node }
  // Always-title cases — the cell shows something less than the value,
  // clip-measurement or not, so a title always adds information:
  //   - an interpreted cell (`raw` set, e.g. a temporal integer drawn as a
  //     date): the tooltip shows the underlying value the cell reformatted away.
  //   - a `'middle'`-elided cell: its flex head+tail fits the `<td>` (so the
  //     `<td>` never overflows and the hover measurement below can't fire), yet
  //     the hidden middle is exactly what the tooltip brings back.
  if (raw != null || ellipsis === 'middle') return { title: shown, node }
  // A verbatim scalar only earns a title when the column actually clips it,
  // else the tooltip just repeats a fully-visible value. Measured lazily on
  // hover rather than with a per-cell `ResizeObserver`.
  if (!el.onlyWhenClipped) return { title: shown, node }
  return { onMouseEnter: e => { e.currentTarget.title = cellClipped(e.currentTarget) ? shown : '' }, node }
}

/** Shared `<td>` / `<th>` styling, so the table viewers look like each
 *  other rather than merely similar. */
export const TD_STYLE: CSSProperties = {
  padding: '0.2em 0.6em', whiteSpace: 'nowrap', maxWidth: '30em',
  overflow: 'hidden', textOverflow: 'ellipsis',
}

/** Full-value text to hang on a cell's native `title`, so the tail that
 *  `TD_STYLE`'s `maxWidth`/ellipsis clips stays recoverable on hover —
 *  a long GCS path renders as a bare `…` otherwise, unreadable and
 *  uncopyable. Returns `undefined` for values a cell draws as its *own*
 *  node (null/undefined, byte blobs, plain objects), where a title would
 *  only add `[object Object]` noise, not the value. Callers skip it
 *  entirely when a consumer `renderCell` owns the cell — a custom render
 *  carries its own title. */
export function cellTitle(value: unknown): string | undefined {
  switch (typeof value) {
    case 'string': return value
    case 'number':
    case 'bigint':
    case 'boolean': return String(value)
    case 'object': return value instanceof Date ? value.toISOString() : undefined
    default: return undefined
  }
}
/** Header cells earn a visible distinction from the body — on a dark
 *  background `fontWeight: 500` with a hairline border read as just
 *  another row. A heavier weight, a 2px rule, and a faint grey tint (a
 *  neutral that works in either theme) set the header apart by default;
 *  a consumer overrides any of it via `headerProps`. */
export const TH_STYLE: CSSProperties = {
  padding: '0.3em 0.6em', textAlign: 'left', fontWeight: 650,
  borderBottom: '2px solid rgba(127,127,127,0.55)',
  backgroundColor: 'rgba(127,127,127,0.06)',
}
export const NUMERIC_ALIGN: CSSProperties = { textAlign: 'right', fontVariantNumeric: 'tabular-nums' }

/** Resolve per-column `<td>`/`<th>` styling once per column rather than
 *  once per cell — the hooks are pure in `(column, path)`, and a table
 *  is mostly cells. */
export function resolveColStyles<C extends TableColumn>(
  columns: readonly C[],
  path: string,
  opts: Pick<TableViewerOptions<C>, 'cellProps' | 'headerProps'>,
  isNumeric: (col: C) => boolean,
  el: ResolvedElide = ELIDE_DEFAULTS,
): Map<string, ColStyle> {
  const out = new Map<string, ColStyle>()
  const es = elideCellStyle(el)
  for (const c of columns) {
    const align: CSSProperties = isNumeric(c) ? NUMERIC_ALIGN : {}
    const cp = opts.cellProps?.(c, path) || {}
    const hp = opts.headerProps?.(c, path) || {}
    const ellipsis = el.ellipsis(c)
    // `'start'` keeps the tail via a right-to-left cell (the `<bdi>` wrap
    // at render time keeps the value's own characters in order); the visible
    // node is still left-aligned. Other modes leave flow direction alone.
    const startDir: CSSProperties = ellipsis === 'start' ? { direction: 'rtl', textAlign: 'left' } : {}
    out.set(c.name, {
      // `es` overrides `TD_STYLE`'s default cap; `cp.style` still wins last,
      // so a consumer's per-column width beats the elide default.
      cell: { ...TD_STYLE, ...align, ...es, ...startDir, ...cp.style },
      header: { ...TH_STYLE, ...align, ...hp.style },
      ellipsis,
      ...(cp.className ? { cellClass: cp.className } : {}),
      ...(hp.className ? { headerClass: hp.className } : {}),
    })
  }
  return out
}

/** Per-column resolved styling, plus the ellipsis mode a viewer applies to
 *  the cell node at render time (see `ellipsisWrap`). */
export interface ColStyle {
  cell: CSSProperties
  header: CSSProperties
  ellipsis: EllipsisMode
  cellClass?: string
  headerClass?: string
}
