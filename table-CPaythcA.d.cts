import { CSSProperties, PointerEvent, MouseEvent, ReactNode } from 'react';
import { P as PersistedState } from './persistedState-CB_wfbcb.cjs';
import * as react_jsx_runtime from 'react/jsx-runtime';

/** Load the whole table at or below this many bytes.
 *
 *  Bytes rather than rows because it's the number both viewers know
 *  *before* reading anything (the store's `totalSize`, parquet's
 *  footer) — a row count is only knowable after the decision it would
 *  inform. ~5 MB is roughly 50–100K rows of typical tabular data:
 *  comfortably sortable in a browser, small enough to fetch without
 *  thinking. */
declare const DEFAULT_FULL_LOAD_MAX_BYTES: number;
type SortDir = 'asc' | 'desc';
interface SortState {
    column: string | null;
    dir: SortDir;
    /** Cycles asc → desc → off for the given column. */
    toggle: (name: string) => void;
}
/** Sort state, in the URL when the consumer opts in: `?sort=name` or
 *  `?sort=-name` for descending. One param rather than two, so a
 *  pasted link carries the whole thing. */
declare function useSort(usePersistedState?: PersistedState): SortState;
/** Default comparator.
 *
 *  Numeric when *both* values read as finite numbers — which matters
 *  for CSV, where everything arrives as a string and lexical order puts
 *  `10` before `9`. Dates by instant. Everything else by
 *  `localeCompare`, so accented text sorts where a reader expects.
 *
 *  Nulls and undefined sort last regardless of direction: they're
 *  absence, not a value, and flipping them to the top on a descending
 *  sort buries the rows you asked to see. */
declare function compareValues(a: unknown, b: unknown): number;
/** Per-column comparator override — CSV has no types, so a consumer who
 *  knows a column is a version string or an enum can say so. */
type SortComparators = (col: TableColumn) => ((a: unknown, b: unknown) => number) | undefined;
/** Sorted copy, or the original array when nothing is sorted — so the
 *  common case doesn't pay for a copy. Stable, because `Array.sort` is. */
declare function useSortedRows<R extends Record<string, unknown>>(rows: R[] | null, sort: Pick<SortState, 'column' | 'dir'>, comparators?: SortComparators, columns?: readonly TableColumn[]): R[] | null;
/** `▲` / `▼` / a low-contrast `↕` placeholder, so the affordance is
 *  visible before you've used it. */
declare function sortGlyph(column: string, sort: Pick<SortState, 'column' | 'dir'>): string;

/** `"name:220,dir:480"` → `{ name: 220, dir: 480 }`. Tolerant: skips
 *  empty / malformed pairs rather than throwing on a hand-edited URL. */
declare function parseWidths(raw: string): Map<string, number>;
/** Inverse of {@link parseWidths}; widths rounded to whole px. Order is
 *  insertion order, so the string is stable across writes that don't
 *  change the set. */
declare function serializeWidths(m: ReadonlyMap<string, number>): string;
/** What identity a pinned width is remembered under — the ladder from
 *  narrow to broad sharing:
 *   - `'path'` (default): this exact file. Rides `usePersistedState`, so a
 *     consumer on `useUrlPersistedState` gets a shareable `?cw=…`.
 *   - `'schema'`: every file with the same column *set* (a fingerprint of
 *     the sorted names) shares — so sibling parquets carry widths, but an
 *     unrelated table doesn't bleed. Stored in `localStorage`.
 *   - `'column'`: by column *name*, across every table — one global map,
 *     so a `name` column keeps its width everywhere (at the cost of two
 *     unrelated `name` columns sharing). Stored in `localStorage`.
 *   - a function `(columns, path) => string`: your own identity.
 *
 *  `'schema'`/`'column'`/fn use `localStorage` (not the URL), since the
 *  point is to carry a width *across* paths, which a per-URL param can't. */
type ResizeScope = 'path' | 'schema' | 'column' | ((columns: readonly TableColumn[], path: string) => string);
/** Stable fingerprint of a column *set* (order-independent), for
 *  `'schema'` scope. A djb2 hash keeps the `localStorage` key short. */
declare function columnFingerprint(columns: readonly TableColumn[]): string;
/** The `localStorage` sub-key for a non-`path` scope (`path` never hits
 *  `localStorage`; its widths live in `usePersistedState`). */
declare function scopeKey(scope: ResizeScope, columns: readonly TableColumn[], path: string): string;
interface UseColumnWidthsArgs {
    /** Whether resizing is on — off short-circuits to no pinned widths and
     *  inert gestures, so a viewer with the feature disabled ignores any
     *  stored widths entirely. */
    on: boolean;
    scope: ResizeScope;
    /** The full column set (not the visible subset — hiding a column
     *  shouldn't change a `'schema'` fingerprint). */
    columns: readonly TableColumn[];
    path: string;
    usePersistedState?: PersistedState;
}
interface ColumnWidths {
    /** Style to pin one column's `<th>`/`<td>` — `width`+`min`+`max` so it
     *  holds against content and overrides the elide cap — or `{}` when the
     *  column has no pinned width. Reflects the live drag for the column
     *  being dragged. */
    styleFor(col: string): CSSProperties;
    /** Begin a drag from a handle's `pointerdown`. Tracks the pointer on
     *  `document` (so it keeps working past the handle's edge) and commits
     *  on release. */
    startResize(col: string, e: PointerEvent): void;
    /** Auto-fit a column to its widest rendered cell (a handle's
     *  `dblclick`), measured via `scrollWidth` so a clipped cell still
     *  reports its full content width. */
    autoFit(col: string, e: MouseEvent): void;
}
/** Per-column pinned widths, drag/auto-fit gestures, and the style each
 *  contributes. Backed by `usePersistedState` for `'path'` scope (so the
 *  URL stays the shareable store) and by `localStorage` for the broader
 *  scopes. See {@link ColumnWidths} and {@link ResizeScope}. */
declare function useColumnWidths({ on, scope, columns, path, usePersistedState }: UseColumnWidthsArgs): ColumnWidths;
/** The drag target at a header's right edge. Invisible until hovered
 *  (then a grip line), `col-resize` cursor throughout. `stopPropagation`
 *  on click keeps a drag from also toggling the header's sort. The
 *  tooltip is on an inner span filling it, so an app's tooltip can't
 *  replace the pointer handlers the drag needs. */
declare function ColumnResizeHandle({ col, widths }: {
    col: string;
    widths: ColumnWidths;
}): react_jsx_runtime.JSX.Element;

/** Pinned table columns: they stay put while the rest of the table scrolls
 *  right, so a number keeps the key that says what it's for.
 *
 *  The vertical half of this already exists (the sticky header row); this
 *  is `position: sticky; left`, where each column's `left` is the width of
 *  the pinned ones before it. Widths are content-sized, so they're measured
 *  off the header cells. */

/** The viewers' `pinColumns` option: the first N displayed columns, or
 *  these by name (wherever they're displayed). */
type PinOption = number | readonly string[];

/** Runs and path elision for the table viewers: the pure half.
 *
 *  A table of actions or staged prefixes comes in long runs — one batch
 *  shares an actor, a timestamp, an owner, a note — and consecutive paths
 *  share most of their prefix. This module finds those runs and shared
 *  prefixes on a rendered page; `tableBody.tsx` draws them.
 *
 *  Everything here is computed per page, on display order (after
 *  sort/filter), and is pure, so it can be tested as plain data.
 *
 *  See `specs/done/table-runs-and-path-elision.md`. */

/** How a run of equal values in a column is drawn:
 *  - `'mark'`: every cell after the first renders `〃` (value on its title).
 *  - `'sticky'`: the run's cells merge into one, whose value floats at the
 *    top of the run's visible part as the table scrolls.
 *  - `'line'`: the first cell shows the value; a thin rule runs down through
 *    the rest and ends with a tick on the run's last row.
 *  - `'arrow'`: `'line'`, ending in an arrowhead instead of a tick.
 *  - `'none'`: runs are computed (see `TableCellCtx.run`) but not drawn — a
 *    `renderCell` draws its own treatment. */
type RunMode = 'mark' | 'sticky' | 'line' | 'arrow' | 'none';
interface RunSpec {
    /** A built-in renderer. Default `'sticky'` (ignored with `render`). */
    mode?: RunMode;
    /** Draw the run's merged cell yourself, instead of a built-in `mode`. */
    render?: RunRenderer;
    /** Built-ins: the value floats at the top of the run's visible part as the
     *  table scrolls. Default `true`. */
    float?: boolean;
    /** `'arrow'`: an arrowhead every this many rows, besides the last. Default
     *  5; `0` for the last only. */
    every?: number;
    /** Key a run on this instead of the raw value: e.g. a relative-time
     *  bucket ("5w ago"), so rows a second apart don't break the run. A
     *  `null`/`undefined` key, like an empty value, is never part of a run. */
    key?: (value: unknown, row: Record<string, unknown>) => unknown;
    /** Shortest run to collapse. Default 2. */
    min?: number;
}
/** The viewers' `ditto` option: a list of columns (each `'mark'`), or a
 *  mode / {@link RunSpec} per column. */
type DittoOption = readonly string[] | Readonly<Record<string, RunMode | RunSpec>>;
interface ResolvedRunSpec {
    mode: RunMode;
    render?: RunRenderer;
    float: boolean;
    every: number;
    key?: (value: unknown, row: Record<string, unknown>) => unknown;
    min: number;
}
/** A cell's place in a run of equal values, on the current page. */
interface TableRun {
    /** First cell of the run. */
    start: boolean;
    /** Last cell of the run. */
    end: boolean;
    /** Cells in the run. */
    length: number;
    /** This cell's position in the run, from 0. */
    index: number;
}
/** How a column of `/`-separated paths is drawn:
 *  - `'dim'`: the whole segments shared with the row above render dimmed.
 *  - `'tree'`: consecutive rows with the same parent are grouped under a
 *    parent row showing that parent once; the rows show only their tail.
 *    Only when the page is sorted by the column; otherwise `'dim'`. */
type PathMode = 'dim' | 'tree';
/** The viewers' `paths` option: a list of columns (each `'dim'`), or a mode
 *  per column. */
type PathsOption = readonly string[] | Readonly<Record<string, PathMode>>;
declare function normalizeDitto(ditto: DittoOption | undefined): Map<string, ResolvedRunSpec>;
declare function normalizePaths(paths: PathsOption | undefined): Map<string, PathMode>;
/** The value a run is keyed on, or `undefined` when the cell can't be part
 *  of one (an empty value, or a key that maps to `null`/`undefined`). */
declare function runKey(spec: Pick<ResolvedRunSpec, 'key'>, value: unknown, row: Record<string, unknown>): unknown;
/** Runs of equal keys in `column`, one entry per row: `undefined` for a row
 *  in no run (its own value, an empty value, or a run shorter than `min`).
 *  Keys compare with `Object.is`. */
declare function computeRuns(rows: readonly Record<string, unknown>[], column: string, spec: Pick<RunSpec, 'key' | 'min'>): (TableRun | undefined)[];
/** Length of the leading `scheme://` of a path, or 0. A scheme counts as
 *  part of the path's first segment, so `gs://` alone is never "shared". */
declare function schemeLength(p: string): number;
/** Length of the prefix `a` shares with `b` in whole `/`-segments: up to
 *  and including the last `/` both have in common, past any scheme. */
declare function sharedPathPrefix(a: string, b: string): number;
/** Split a path into its parent (through the last `/`) and its tail. A
 *  trailing `/` (a directory) stays on the tail: `a/b/` → `['a/', 'b/']`.
 *  A path with no parent past its scheme has parent `''`. */
declare function splitParent(p: string): [string, string];
/** Whether `rows` are in order (ascending or descending, per
 *  `compareValues`) by `column` — a page sorted by it, by the viewer or by
 *  nature. */
declare function isSortedBy(rows: readonly Record<string, unknown>[], column: string): boolean;
/** A group of consecutive page rows, drawn as a header row (collapsible)
 *  above its rows. Groups nest via `children`. See {@link pathGroups},
 *  {@link runGroups}, or build your own: a viewer's `groups` option is any
 *  {@link GroupRows}. */
interface RowGroup {
    /** Stable id: collapse state persists by it (hashed, see {@link groupHash}). */
    key: string;
    /** Page rows `[start, end)`. */
    start: number;
    end: number;
    /** The column whose cell holds the header's label. */
    column: string;
    /** Header content. */
    label: ReactNode;
    /** The header's tooltip. */
    title?: string;
    /** For a path group, the full prefix its rows share: rows in the group
     *  show `column`'s value after it (their tail), indented. */
    prefix?: string;
    /** Every row in the group has the same `column` value (the label), so
     *  rows inside leave that cell blank rather than repeat the header. */
    uniform?: boolean;
    children?: RowGroup[];
}
/** Groups over a page (display order). */
type GroupRows = (rows: readonly Record<string, unknown>[]) => RowGroup[];
/** A multi-level tree over `column`'s `/`-segments: consecutive rows that
 *  share a segment (at least `min`, default 2) form a group, nested per
 *  segment. A chain of single-child levels compacts into one group
 *  (`gs://bkt/checkpoints/`, not three). Needs the page sorted by `column`
 *  (see {@link isSortedBy}); returns no groups otherwise. */
declare function pathGroups(column: string, opts?: {
    min?: number;
}): GroupRows;
/** Runs of equal values (or `key`s) in `column` as groups, labelled with the
 *  value; collapsed, a run is one row. */
declare function runGroups(column: string, opts?: Pick<RunSpec, 'key' | 'min'>): GroupRows;
/** A group key's persisted form: 4 base-36 chars (FNV-1a), so a list of
 *  collapsed groups is just their hashes concatenated. */
declare function groupHash(key: string): string;
/** Parse a concatenated {@link groupHash} list. */
declare function parseFolds(raw: string): Set<string>;
/** One row of the rendered body: a data row (`i` indexes the page), or a
 *  group's header row. `depth` is the number of groups enclosing it;
 *  `ancestors` those groups, outermost first (`group` the innermost). */
type BodyItem = {
    kind: 'row';
    i: number;
    depth: number;
    group?: RowGroup;
    ancestors: RowGroup[];
} | {
    kind: 'group';
    group: RowGroup;
    depth: number;
    collapsed: boolean;
    size: number;
    ancestors: RowGroup[];
};
/** The page as the body draws it. */
interface TableLayout {
    items: BodyItem[];
    /** Per run column, one entry per page row (see {@link computeRuns}),
     *  computed over the *visible* rows (a collapsed group's are skipped). */
    runs: Map<string, (TableRun | undefined)[]>;
    specs: Map<string, ResolvedRunSpec>;
    /** Per path column, the mode in effect on this page (`'tree'` falls back
     *  to `'dim'` on an unsorted page). */
    paths: Map<string, PathMode>;
    /** The column grouping rows into a tree, if any. */
    tree?: string;
    /** A note per column whose requested mode isn't in effect, for its
     *  header. */
    notes: Map<string, string>;
}
declare const TREE_FALLBACK_NOTE = "Paths group into a tree only when sorted by this column; showing shared prefixes dimmed.";
/** The path mode in effect per `paths` column on a page: `'tree'` needs
 *  the page sorted by its column (else `'dim'`, with a note for the header),
 *  and only one column can group rows — a second `'tree'` column gets
 *  `'dim'`. Cheap (one pass per `'tree'` column), so a viewer can call it
 *  for header notes without memoizing. */
declare function pathModes(rows: readonly Record<string, unknown>[], columns: readonly Pick<TableColumn, 'name'>[], paths: PathsOption | undefined): Pick<TableLayout, 'paths' | 'tree' | 'notes'>;
/** Lay out a page: groups (the `groups` option, or `pathGroups` for a
 *  `'tree'` path column) with their header rows, collapsed groups' rows
 *  dropped; then runs for the `ditto` columns over the rows that remain. */
declare function tableLayout(rows: readonly Record<string, unknown>[], columns: readonly Pick<TableColumn, 'name'>[], opts: {
    ditto?: DittoOption;
    paths?: PathsOption;
    groups?: GroupRows;
    folded?: ReadonlySet<string>;
}): TableLayout;

/** Decimal alignment for numeric columns: `258` and `257.53` with their
 *  points in line, the whole number padded by the width of the `.00` it
 *  lacks. Decided per column, from its values, like digit grouping
 *  (`./digits`). Display only: the padding is CSS, so a cell's text, its
 *  copy and its tooltip are the value as written. */

/** Past this many fraction digits a column isn't aligned: they're float
 *  noise (`0.30000000000000004`), and padding every cell to match would
 *  only push the column wide. */
declare const MAX_ALIGNED_FRACTION = 6;
/** Digits after the point in `v` as written (`String(v)` for a number, the
 *  text itself for a numeric string): `258` → 0, `257.53` → 2. `undefined`
 *  for anything that isn't a plain decimal (`1e-7`, `NaN`, `'n/a'`). */
declare function fractionDigitsOf(v: unknown): number | undefined;
/** The most fraction digits among `values`, or `undefined` when they
 *  can't be aligned: one isn't a plain decimal, there are none, or they
 *  run past {@link MAX_ALIGNED_FRACTION}. Nulls and non-finite numbers
 *  are skipped. `0` means every value is whole. */
declare function columnFractionDigits(values: Iterable<unknown>): number | undefined;
/** `node`, padded on the right by the fraction digits it lacks (`have` of
 *  `want`), and the point too when it has none, so its point lines up
 *  with a sibling's. In `ch`, so exact in the monospace font the tables
 *  use. E.g. a currency renderer dropping a whole value's cents:
 *  `padFraction('$258', 0, 2)` lines up with `$257.53`. */
declare function padFraction(node: ReactNode, have: number, want: number): ReactNode;
/** `node` for value `v` in a column of `want` fraction digits, aligned. */
declare function alignFraction(node: ReactNode, v: unknown, want: number | undefined): ReactNode;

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

/** What a viewer can say about a column without knowing its format.
 *
 *  `kind` is a coarse *reading* of the column, not its storage type —
 *  it's what a consumer branches on when the point is presentation
 *  ("right-align numbers", "these are dates"). Formats that know more
 *  extend this: parquet carries the physical/logical type it actually
 *  read, CSV knows only the name. Absent when the format can't say —
 *  a bare CSV column is genuinely untyped, and guessing is the
 *  consumer's call, not the library's. */
interface TableColumn {
    name: string;
    kind?: 'number' | 'string' | 'temporal' | 'boolean' | 'binary';
}
interface TableCellCtx<C extends TableColumn = TableColumn> {
    value: unknown;
    column: C;
    /** The whole row, for cells whose rendering depends on a sibling. */
    row: Record<string, unknown>;
    /** The row `dRow` positions from this one, in display order (after
     *  sort/filter) *on the current page*: `at(-1)` is the row above, `at(1)`
     *  the row below, `at(0)` this row. `undefined` past either edge of the
     *  page. Lazy — a renderer that never calls it costs nothing — so it's the
     *  seam for anything that depends on neighboring rows (run collapsing, deltas,
     *  group boundaries); see {@link repeatsAbove}, `dittoRenderer`. */
    at: (dRow: number) => Record<string, unknown> | undefined;
    /** @deprecated `at(-1)`. A getter over it, so equally lazy. */
    readonly prevRow?: Record<string, unknown>;
    /** Row index. Absolute within the file where the viewer can know it
     *  (parquet pages within a row group, so it can); page-relative where
     *  it can't — the CSV viewer paginates by *bytes*, so it has no way
     *  to count the rows it skipped. Check the viewer before relying on
     *  it for anything but `key`s. */
    rowIndex: number;
    /** Path of the file being viewed, so one module-scope renderer can
     *  dispatch across a tree of unrelated schemas rather than needing a
     *  viewer per file. */
    path: string;
    /** What the viewer would have rendered for this cell. */
    defaultNode: ReactNode;
    /** The most digits after the point among this column's values: the whole
     *  file's where the viewer has loaded it, else the rows it has (a parquet
     *  row group, a page). `0` when every value is whole; `undefined` for a
     *  column that isn't numeric, or whose fractions are too long to line up
     *  (see `columnFractionDigits`). For a renderer that reformats numbers
     *  and wants their points in line, e.g. currency with whole values'
     *  cents dropped: `ctx.fractionDigits ? padFraction('$258', 0, 2) : '$258'`. */
    fractionDigits?: number;
    /** This cell's place in a run of equal values on the page, for a column
     *  listed in the viewer's `ditto` option; `undefined` otherwise, or when
     *  the cell is in no run. A `ditto` mode of `'none'` computes runs without
     *  drawing them, so a `renderCell` can draw its own. */
    run?: TableRun;
}
/** Per-cell render hook: called for every cell, decorate the ones you
 *  care about and return `ctx.defaultNode` for the rest. Mirrors
 *  `renderCell` (dir listing) and `renderValue` (JSON tree) — the
 *  library hands back the node it would have rendered and gets out of
 *  the way. */
type TableCellRenderer<C extends TableColumn = TableColumn> = (ctx: TableCellCtx<C>) => ReactNode;
/** A run in a `ditto` column, as its merged cell sees it: the viewer draws
 *  each run (mode ≠ `'none'`) as one cell spanning its rows, and a
 *  {@link RunRenderer} fills it. The built-ins (`runRenderer`) use nothing
 *  but this, so a consumer's own renderer is on equal footing. */
interface RunCellCtx<C extends TableColumn = TableColumn> {
    /** The run's first value. */
    value: unknown;
    column: C;
    /** The run's rows, in display order. */
    rows: Record<string, unknown>[];
    /** Display rows the cell spans: the run's rows plus any group header rows
     *  inside it. */
    span: number;
    /** Each run row's display offset within the span, from 0 — so row `k`
     *  occupies `[offsets[k], offsets[k] + 1) / span` of the cell's height. */
    offsets: number[];
    /** The first row's cell as the viewer would draw it (after `renderCell`
     *  and elision). */
    defaultNode: ReactNode;
    /** `top` for a `position: sticky` value, so it floats just under the
     *  table's sticky header. */
    stickyTop: number;
    path: string;
}
type RunRenderer<C extends TableColumn = TableColumn> = (ctx: RunCellCtx<C>) => ReactNode;
/** Build a {@link TableCellCtx}, with `prevRow` as a lazy getter over `at`. */
/** The rows-per-page choices a pager offers by default. */
declare const PAGE_SIZES: readonly number[];

declare function tableCellCtx<C extends TableColumn>(ctx: Omit<TableCellCtx<C>, 'prevRow'>): TableCellCtx<C>;
/** Compose cell renderers left to right: each receives the previous one's
 *  output as `defaultNode`, so a stage that returns `defaultNode` for cells it
 *  doesn't touch passes them through. `undefined` stages are skipped, so an
 *  optional renderer can be chained unconditionally. E.g.
 *  `chainCellRenderers(dittoRenderer(['owner']), formatMoney)` — `formatMoney`
 *  sees the ditto mark as `defaultNode` on a repeated `owner`. */
declare function chainCellRenderers<C extends TableColumn>(...renderers: readonly (TableCellRenderer<C> | undefined)[]): TableCellRenderer<C> | undefined;
/** Whether this cell's value repeats the row above's (same column, on the
 *  page). `Object.is`, so a run of equal strings/numbers counts but two
 *  distinct `Date`/blob objects (ref-unequal) never do. The first row of a
 *  page has nothing above it, so never repeats. */
declare function repeatsAbove(ctx: Pick<TableCellCtx, 'value' | 'column' | 'at'>): boolean;
interface TableHeaderCtx<C extends TableColumn = TableColumn> {
    column: C;
    path: string;
    /** What the viewer would have rendered for this header. */
    defaultNode: ReactNode;
}
type TableHeaderRenderer<C extends TableColumn = TableColumn> = (ctx: TableHeaderCtx<C>) => ReactNode;
/** Attributes merged over a column's default `<td>` / `<th>` styling.
 *  Returning nothing leaves the default untouched. */
type TableColumnProps<C extends TableColumn = TableColumn> = (col: C, path: string) => {
    style?: CSSProperties;
    className?: string;
} | void;
/** Rows per page of a table previewed in a listing row (`embedded`). */
declare const PREVIEW_ROWS = 20;
/** The page a viewer just rendered. */
interface TablePageCtx<C extends TableColumn = TableColumn> {
    rows: Record<string, unknown>[];
    /** Visible columns, in render order. */
    columns: readonly C[];
    path: string;
    /** Index of the first row *within the file*, where the viewer knows
     *  it — see `TableCellCtx['rowIndex']` for when it doesn't. */
    pageStart: number;
    /** Total rows in the file, or `null` when the viewer can't know
     *  (CSV paging by bytes never learns one). */
    totalRows: number | null;
}
interface TableViewerOptions<C extends TableColumn = TableColumn> {
    renderCell?: TableCellRenderer<C>;
    /** Per-column header content — a place to hang format toggles, stat
     *  readouts, and the like. */
    renderHeader?: TableHeaderRenderer<C>;
    /** Per-column `<td>` attributes, merged over the viewer's defaults. */
    cellProps?: TableColumnProps<C>;
    /** Per-column `<th>` attributes. Separate from `cellProps` so
     *  overriding one doesn't silently change the other. */
    headerProps?: TableColumnProps<C>;
    /** Show a `columns (5/7)` control for hiding columns. Wide tables are
     *  common and horizontal scrolling is a poor way to read one; hiding
     *  needs no extra data, so it works at any file size.
     *
     *  Off by default — it adds chrome, and a viewer shouldn't grow a
     *  control the host didn't ask for. Bind `usePersistedState` to the
     *  URL and the choice becomes shareable (`?hide=a,b`). */
    columnPicker?: boolean;
    /** Columns hidden initially, by name. Independent of `columnPicker`:
     *  set this alone to drop columns the reader can't restore. */
    hiddenColumns?: readonly string[];
    /** Load the whole table at or below this many bytes, which unlocks
     *  sorting and an exact row count. Above it the viewer streams as it
     *  always has and those controls are *absent* — not disabled.
     *  Default `DEFAULT_FULL_LOAD_MAX_BYTES` (~5 MB); `0` never loads,
     *  `Infinity` always does.
     *
     *  Bytes rather than rows: it's the number a viewer knows before
     *  reading anything, and a row count is only knowable after the
     *  decision it would inform. */
    fullLoadMaxBytes?: number;
    /** Called when the rendered page changes — the rows now on screen,
     *  for a sibling widget: a map of the current page, a chart, a
     *  summary. The viewer can't render these itself; consumers lay the
     *  table and the widget out side by side (ctbk's is a full-height
     *  flex sibling), so the data has to flow *out*.
     *
     *  The callback is held in a ref, so an inline arrow is safe — its
     *  identity changing every render will not re-fire this. */
    onPage?: (ctx: TablePageCtx<C>) => void;
    /** Called with the cell under the cursor, and `null` on leave.
     *
     *  For one rich preview panel driven by the table, rather than a
     *  tooltip per cell. Same ref treatment as `onPage`. */
    onCellHover?: (ctx: TableCellCtx<C> | null) => void;
    /** Per-column comparator override, for when the default (numeric if
     *  both values parse as numbers, else locale string order) reads a
     *  column wrong — a version string, an ordered enum. */
    sortComparators?: SortComparators;
    /** Rows per page, for viewers that paginate by *rows* — parquet, which
     *  pages within a row group. Ignored where a viewer paginates by bytes
     *  (CSV reads fixed byte ranges, so it has no rows-per-page). Default
     *  100. A preview in a listing shows {@link PREVIEW_ROWS} at most. */
    pageSize?: number;
    /** The choices of rows per page in the pager, stored as `rows` in
     *  `usePersistedState`; `false` for none. `pageSize` is the default
     *  and is always offered. Default {@link PAGE_SIZES}. */
    pageSizes?: readonly number[] | false;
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
    ditto?: DittoOption;
    /** Columns holding `/`-separated paths, drawn so the part that changes
     *  stands out. A list of names dims, in each row, the whole segments it
     *  shares with the row above; a record picks `'dim'` or `'tree'` per column
     *  (`'tree'`: rows with a common parent are grouped under one parent row,
     *  and show only their tail — when the page is sorted by that column, else
     *  `'dim'`, noted in the header's tooltip). The cell's title is always the
     *  full path, and copying it yields the full path. A `scheme://` counts as
     *  part of the first segment. See {@link PathMode}. */
    paths?: PathsOption;
    /** Row groups: each group a collapsible header row above its rows, nested
     *  via `children`. `pathGroups(col)` (a multi-level path tree; what
     *  `paths: { col: 'tree' }` uses) and `runGroups(col)` are built in; any
     *  {@link GroupRows} works. Collapse state persists via `usePersistedState`
     *  (`?fold=`). */
    groups?: GroupRows;
    /** How long cell values that outgrow their column are rendered — the
     *  clip and the way the full value comes back. `true`/absent is the
     *  batteries-included default (clip at 30em, native `title` = the full
     *  value); `false` turns clipping off entirely; an object overrides
     *  individual axes ({@link ElideConfig}). See {@link resolveElide}. */
    elide?: ElideConfig | boolean;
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
    resizableColumns?: boolean | ColumnResizeConfig;
    /** Columns that stay in view while the table scrolls right: the first N
     *  displayed, or these by name. `0` for none, the default, except that
     *  parquet pins a pandas index. Skipped when the pinned columns would
     *  fill most of the box (a long string key on a phone). */
    pinColumns?: PinOption;
    /** Group the digits of numeric columns (`121,939`). Per column: one whose
     *  values all stay under 10,000, or whose name says its digits are a label
     *  (`id`, `year`, `zip_code`), stays bare. Display only; the raw value is
     *  on the cell's tooltip. Default `true`. No effect on CSV, which has no
     *  numeric columns to go by. */
    groupDigits?: boolean;
}
/** Options for {@link TableViewerOptions.resizableColumns} beyond a bare
 *  `true`. */
interface ColumnResizeConfig {
    scope?: ResizeScope;
}
/** One elidable cell, as an `elide` tooltip sees it. */
interface ElideCtx<C extends TableColumn = TableColumn> {
    value: unknown;
    /** The full value as text — what the tooltip should show — or `undefined`
     *  when the value has no readable scalar form (see {@link cellTitle}). */
    text: string | undefined;
    /** The underlying scalar as text, when the cell shows a lossy
     *  *interpretation* of it (a temporal integer drawn as a date; later, a
     *  formatted number). Absent when the cell shows the value verbatim. A
     *  rich tooltip can surface this ("raw: …") alongside {@link text}. */
    raw?: string;
    /** The node the cell renders (the viewer default, or a consumer
     *  `renderCell`), for a tooltip render-prop to wrap. */
    node: ReactNode;
    column: C;
    row: Record<string, unknown>;
    path: string;
}
/** Which side of a too-wide value the ellipsis consumes. See
 *  {@link ElideConfig.ellipsis}. */
type EllipsisMode = 'end' | 'start' | 'middle';
/** How many trailing characters `ellipsis: 'middle'` keeps verbatim — the
 *  informative tail of a path (shard id, step, extension). Matches mgu's
 *  `elideMid` default. */
declare const MIDDLE_TAIL = 12;
/** How a table viewer handles a value too wide for its column: the clip,
 *  and the tooltip that brings the clipped tail back. Every field has a
 *  default (see {@link ELIDE_DEFAULTS}); the top-level `elide: true` preset
 *  binds them all, and each is independently overridable — so a consumer
 *  moves along one axis without restating the rest.
 *
 *  `ellipsis` (below) is the newest axis: where the value is clipped, not
 *  just how wide the column is. */
interface ElideConfig<C extends TableColumn = TableColumn> {
    /** The column's width cap. A CSS length clips and ellipsizes overflow;
     *  `false` renders at natural width so an outer scroller can reveal the
     *  whole column (the "wide mode" escape hatch). Default `'30em'`. */
    maxWidth?: string | false;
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
    ellipsis?: EllipsisMode | Partial<Record<string, EllipsisMode>> | ((column: C) => EllipsisMode | undefined);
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
    onlyWhenClipped?: boolean;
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
    tooltip?: 'native' | false | ((ctx: ElideCtx<C>) => ReactNode);
    /** What the tooltip shows for a value, when not the full raw text.
     *  Default {@link cellTitle} (scalars → their string, others → nothing). */
    content?: (value: unknown) => string | undefined;
}
/** {@link ElideConfig} with every default filled in. */
interface ResolvedElide<C extends TableColumn = TableColumn> {
    maxWidth: string | false;
    tooltip: 'native' | false | ((ctx: ElideCtx<C>) => ReactNode);
    content: (value: unknown) => string | undefined;
    onlyWhenClipped: boolean;
    /** Per-column ellipsis mode, normalized from {@link ElideConfig.ellipsis}'s
     *  mode / record / function shapes. Defaults to `'end'`. */
    ellipsis: (column: C) => EllipsisMode;
}
/** The batteries-included preset `elide: true` (and the absent default)
 *  resolve to: clip at 30em, recover the full value via a native `title`,
 *  shown only where the value actually clips, ellipsis at the end. */
declare const ELIDE_DEFAULTS: ResolvedElide;
/** Fold an `elide` option down to a fully-resolved strategy. `true`/absent
 *  → the {@link ELIDE_DEFAULTS} preset; `false` → clip and tooltip both off;
 *  an object → the preset with its axes overridden. */
declare function resolveElide<C extends TableColumn>(elide: ElideConfig<C> | boolean | undefined): ResolvedElide<C>;
/** The style contribution of an elide strategy: only the width cap, since
 *  the clip idiom (`nowrap`/`overflow`/`ellipsis`) already lives in
 *  {@link TD_STYLE}. `maxWidth: false` → `'none'` (natural width). */
declare function elideCellStyle(el: ResolvedElide): CSSProperties;
/** Whether a cell clips its content — its full text is wider than the box,
 *  so the ellipsis is actually hiding something. The measurement behind
 *  `onlyWhenClipped`, and the blessed check for a `tooltip` render-prop that
 *  wants to open only on clipped cells: call it in the tooltip's own hover
 *  handler with the `<td>` (a length heuristic mis-fires on narrow columns
 *  and under `maxWidth: false`). The `+1` absorbs sub-pixel rounding. */
declare function cellClipped(el: HTMLElement): boolean;
/** The per-cell result of an elide strategy: what to hang on the `<td>` for
 *  the native tooltip — either a static `title`, or an `onMouseEnter` that
 *  sets one only once the cell is measured to clip ({@link cellClipped}) —
 *  and the node to render (possibly a tooltip render-prop's wrapper). */
interface ElideCell {
    title?: string;
    onMouseEnter?: (e: MouseEvent<HTMLElement>) => void;
    node: ReactNode;
}
/** Apply an elide strategy's *tooltip* to one cell — the width cap is a
 *  style concern ({@link elideCellStyle}); this is the tooltip half.
 *  `hasCustomRender` (a `renderCell` replaced the default node, so owns its
 *  own title) gates the `'native'` default, but a tooltip render-prop
 *  applies regardless. */
declare function applyElide<C extends TableColumn>(el: ResolvedElide<C>, args: {
    value: unknown;
    node: ReactNode;
    hasCustomRender: boolean;
    column: C;
    row: Record<string, unknown>;
    path: string;
    raw?: string;
    ellipsis?: EllipsisMode;
}): ElideCell;
/** Shared `<td>` / `<th>` styling, so the table viewers look like each
 *  other rather than merely similar. */
declare const TD_STYLE: CSSProperties;
/** Full-value text to hang on a cell's native `title`, so the tail that
 *  `TD_STYLE`'s `maxWidth`/ellipsis clips stays recoverable on hover —
 *  a long GCS path renders as a bare `…` otherwise, unreadable and
 *  uncopyable. Returns `undefined` for values a cell draws as its *own*
 *  node (null/undefined, byte blobs, plain objects), where a title would
 *  only add `[object Object]` noise, not the value. Callers skip it
 *  entirely when a consumer `renderCell` owns the cell — a custom render
 *  carries its own title. */
declare function cellTitle(value: unknown): string | undefined;
/** Header cells earn a visible distinction from the body — on a dark
 *  background `fontWeight: 500` with a hairline border read as just
 *  another row. A heavier weight, a 2px rule, and a faint grey tint (a
 *  neutral that works in either theme) set the header apart by default;
 *  a consumer overrides any of it via `headerProps`. */
declare const TH_STYLE: CSSProperties;
declare const NUMERIC_ALIGN: CSSProperties;
/** Resolve per-column `<td>`/`<th>` styling once per column rather than
 *  once per cell — the hooks are pure in `(column, path)`, and a table
 *  is mostly cells. */
declare function resolveColStyles<C extends TableColumn>(columns: readonly C[], path: string, opts: Pick<TableViewerOptions<C>, 'cellProps' | 'headerProps'>, isNumeric: (col: C) => boolean, el?: ResolvedElide): Map<string, ColStyle>;
/** Per-column resolved styling, plus the ellipsis mode a viewer applies to
 *  the cell node at render time (see `ellipsisWrap`). */
interface ColStyle {
    cell: CSSProperties;
    header: CSSProperties;
    ellipsis: EllipsisMode;
    cellClass?: string;
    headerClass?: string;
}

export { type ColStyle as $, scopeKey as A, serializeWidths as B, ColumnResizeHandle as C, type DittoOption as D, useColumnWidths as E, type BodyItem as F, type GroupRows as G, type ResolvedRunSpec as H, TREE_FALLBACK_NOTE as I, type TableLayout as J, computeRuns as K, groupHash as L, isSortedBy as M, normalizeDitto as N, normalizePaths as O, type PathMode as P, parseFolds as Q, type RowGroup as R, type SortComparators as S, type TableViewerOptions as T, type UseColumnWidthsArgs as U, pathModes as V, runKey as W, schemeLength as X, sharedPathPrefix as Y, splitParent as Z, tableLayout as _, type TableColumn as a, type ColumnResizeConfig as a0, ELIDE_DEFAULTS as a1, type ElideCell as a2, type ElideConfig as a3, type ElideCtx as a4, type EllipsisMode as a5, MAX_ALIGNED_FRACTION as a6, MIDDLE_TAIL as a7, NUMERIC_ALIGN as a8, PAGE_SIZES as a9, PREVIEW_ROWS as aa, type ResolvedElide as ab, type RunCellCtx as ac, TD_STYLE as ad, TH_STYLE as ae, type TablePageCtx as af, alignFraction as ag, applyElide as ah, cellClipped as ai, cellTitle as aj, columnFractionDigits as ak, elideCellStyle as al, fractionDigitsOf as am, padFraction as an, resolveColStyles as ao, resolveElide as ap, tableCellCtx as aq, type PathsOption as b, type RunMode as c, type RunSpec as d, type TableCellCtx as e, type TableCellRenderer as f, type TableRun as g, chainCellRenderers as h, runGroups as i, type TableColumnProps as j, type TableHeaderCtx as k, type TableHeaderRenderer as l, type RunRenderer as m, DEFAULT_FULL_LOAD_MAX_BYTES as n, type SortDir as o, pathGroups as p, type SortState as q, repeatsAbove as r, compareValues as s, sortGlyph as t, useSort as u, useSortedRows as v, type ColumnWidths as w, type ResizeScope as x, columnFingerprint as y, parseWidths as z };
