/** Parquet viewer. Plug into `<FileTree parquetRenderer={ParquetViewer}>`
 *  so `.parquet`/`.pqt` paths render as a two-tier-paginated table.
 *
 *  **Fetch unit = row group.** That's parquet's natural read unit
 *  (`hyparquet` fetches + decompresses a whole row group to satisfy
 *  any row range inside it; slicing inside would still pay the full
 *  decode cost for partial output). Each RG's decoded rows live in
 *  memory until the RG changes.
 *
 *  **Render unit = `pageSize` rows (default 100).** Even a small RG (25k rows)
 *  is far too many `<tr>` for the DOM (freeze on layout + scroll). An
 *  in-RG pager slices the already-decoded rows to a viewport-sized
 *  page. Advancing/rewinding across the RG boundary auto-jumps to
 *  the next/previous RG (which triggers a fresh fetch); the "row
 *  groups (N)" table lets you jump directly.
 *
 *  Uses `hyparquet` (optional peer) for footer/metadata + row-range
 *  reads, fed via `asyncBufferFromStore` so it works against any
 *  `Store` (R2, S3, HTTP, …) without knowing the underlying URL. */
import { useEffect, useMemo, useState, type CSSProperties, type ReactNode, useRef } from 'react'
import type { Compressors } from 'hyparquet'
import type { Store } from '../types'
import {
  columnMagnitude, constantColumns, indexFirst, isSortedBy, NUMERIC_TYPES, parsePredicate, pruneRowGroups, useAllRows, useParquetMeta, useRowGroup,
  type ParquetColumn, type ParquetColumnStats, type ParquetMeta, type RowGroupInfo,
} from './parquetData'

// Re-exported so the public subpath keeps every name it had; the
// plumbing now lives in `./parquetData` and is importable on its own.
export {
  coarseKind, defaultCompressors, NUMERIC_TYPES, readParquetRows, RG_CACHE_SIZE, useAllRows, useParquetMeta, useRowGroup,
  withDefaultCompressors,
} from './parquetData'
export type { ParquetColumn, ParquetColumnStats, ParquetMeta, RowGroupInfo } from './parquetData'
import { fmtSize } from '../react/fmt'
import { defaultUseState } from '../react/persistedState'
import { Tip } from '../react/tooltip'
import type { ViewerProps } from '../react/viewers'
import { formatTemporal, inferColumnFormats, type TemporalColumn, type TemporalFormat } from './temporal'
import { ColumnPicker, FilterInput, filterRows, PageSizePicker, pageSizeOptions, useColumnVisibility, useFilter, usePageNotify, usePageSize } from './tableControls'
import { alignFraction, columnFractionDigits } from './fraction'
import { HEAD_BACKGROUND, useColumnPins } from './columnPin'
import { ColumnResizeHandle, useColumnWidths } from './columnResize'
import { columnGroupsDigits, groupDigits as fmtDigits, maxMagnitude } from './digits'
import { DEFAULT_FULL_LOAD_MAX_BYTES, sortGlyph, useSort, useSortedRows } from './tableSort'
import {
  PAGE_SIZES, PREVIEW_ROWS, resolveColStyles, resolveElide, TH_STYLE,
  type TableCellCtx, type TableCellRenderer, type TableColumn, type TableColumnProps,
  type TableHeaderCtx, type TablePageCtx, type TableViewerOptions,
} from './table'
import { PathNote, ROW_STYLE, TableRows } from './tableBody'
import { pathModes, type DittoOption } from './tableRuns'
import { viewerHeight } from '../react/viewerHeight'

// Re-exported so a consumer writing one `renderCell` for a mixed tree
// (`.parquet` here, `.csv` next to it) can name the shared types from
// whichever renderer they already import.
export type {
  TableCellCtx, TableCellRenderer, TableColumn, TableColumnProps,
  TableHeaderCtx, TableHeaderRenderer, TableViewerOptions,
} from './table'
export { chainCellRenderers, repeatsAbove } from './table'
export { dittoMark, dittoRenderer, runRenderer } from './ditto'
export { pathGroups, runGroups } from './tableRuns'
export type { DittoOption, GroupRows, PathMode, PathsOption, RowGroup, RunMode, RunSpec, TableRun } from './tableRuns'

// Re-exported so a consumer writing a `renderCell` for a temporal
// column can reuse the same reading + formatting the default does,
// rather than reimplementing epoch math.
export { formatTemporal, inferColumnFormats, inferTemporalFormat, toMillis } from './temporal'
export type { TemporalColumn, TemporalFormat, TemporalPrecision, TemporalSource, TemporalUnit } from './temporal'


export type ParquetCellCtx = TableCellCtx<ParquetColumn>
export type ParquetCellRenderer = TableCellRenderer<ParquetColumn>


/** Parquet's header ctx adds row-group statistics — not reconstructible
 *  from the decoded rows a consumer sees, since only the viewer reads
 *  the footer. */
export interface ParquetHeaderCtx extends TableHeaderCtx<ParquetColumn> {
  /** Stats for the row group currently on screen, when the footer
   *  carries them — so the range moves as you page. */
  stats?: ParquetColumnStats
}

export type ParquetHeaderRenderer = (ctx: ParquetHeaderCtx) => ReactNode
export type ParquetColumnProps = TableColumnProps<ParquetColumn>

export interface ParquetViewerOptions extends TableViewerOptions<ParquetColumn> {
  /** Narrowed from `TableViewerOptions` to carry `stats`. */
  renderHeader?: ParquetHeaderRenderer
  /** Apply the epoch-range heuristic to unannotated numeric columns
   *  (signals b+c). Default `true`. Turning it off keeps annotated
   *  `TIMESTAMP`/`DATE` columns formatted — it only suppresses the
   *  guess. */
  inferTimestamps?: boolean
  /** Right-align numeric columns with `tabular-nums`, so digits line up
   *  down the column and magnitudes are comparable at a glance.
   *  Default `true`. Columns read as temporal are excluded — they
   *  render as text, not quantities. */
  alignNumeric?: boolean
  /** Drop columns whose value is constant across the whole file from the
   *  grid, stating each once above the table (`bucket = marin-us-east5`) —
   *  zero information lost, a column of width recovered. Read from the
   *  footer ({@link constantColumns}): a column folds only when every row
   *  group's stats agree on one non-null value, so a file without stats
   *  folds nothing.
   *
   *  Default `false` — folding a column out of the grid is surprising, and
   *  a reader may want the constant column visible regardless. Parquet-only
   *  (CSV never has whole-file stats). */
  foldConstantColumns?: boolean
  /** Extra/override hyparquet decompressors, merged over the built-in
   *  `defaultCompressors` (which already decodes ZSTD via `fzstd`). Pass e.g.
   *  `hyparquet-compressors`' set for brotli/gzip/lz4. Keep it referentially
   *  stable (a module-level constant): a new object re-decodes. */
  compressors?: Compressors
}



/** In-RG render page size. 100 rows keeps `<tr>` count well below
 *  freeze territory on any device — the whole RG stays decoded in
 *  memory so intra-RG paging is a pure array slice (no re-fetch, no
 *  re-decode). Tuned for "readable table + smooth scroll"; users who
 *  want dense scan can just next-page rapidly. */
const ROWS_PER_PAGE = 100


/** LRU cache size for decoded RG rows. Keyed by RG index within the
 *  current `(store, path)`; on revisit of a recently-viewed RG (e.g.
 *  bouncing between two neighboring RGs, or the "row groups (N)"
 *  jump-table), we short-circuit both fetch and decode. Bounded so
 *  a stroll through a 40-RG shard doesn't accumulate a decoded copy
 *  of the entire file in memory — the last 4 RGs give roughly-linear
 *  scan enough runway to feel free. */


/** Base cell/header styling, hoisted so per-column overrides merge over
 *  a single source of truth rather than a literal inlined in JSX. */

/** Build a parquet viewer with per-cell decoration and/or the epoch
 *  heuristic disabled. Call at module scope — each call produces a new
 *  component type, so calling it during render would remount the table
 *  on every pass. `ParquetViewer` is this with no options. */
export function makeParquetViewer(opts: ParquetViewerOptions = {}) {
  // Declares the options too, because it forwards them: anything
  // `<FileTree parquetOptions>` hands down lands in `props` and reaches
  // the viewer. `opts` is spread last, so what was baked in at
  // construction still wins.
  return function BoundParquetViewer(props: ViewerProps & ParquetViewerOptions) {
    return <ParquetViewer {...props} {...opts} />
  }
}

export function ParquetViewer({ store, path, usePersistedState, embedded, renderCell, renderHeader, cellProps, headerProps, inferTimestamps = true, alignNumeric = true, columnPicker = false, hiddenColumns, fullLoadMaxBytes = DEFAULT_FULL_LOAD_MAX_BYTES, sortComparators, pageSize: fullPageSize = ROWS_PER_PAGE, pageSizes = PAGE_SIZES, ditto, paths, groups, foldConstantColumns = false, compressors, onPage, onCellHover, elide, resizableColumns = false, pinColumns, groupDigits = true }: ViewerProps & ParquetViewerOptions) {
  const [chosenSize, setChosenSize] = usePageSize(usePersistedState, fullPageSize)
  const pageSize = embedded ? Math.min(PREVIEW_ROWS, fullPageSize) : pageSizes === false ? fullPageSize : chosenSize
  const { meta, error: metaError } = useParquetMeta(store, path)

  // The page in the URL, when `usePersistedState` is the URL hook (else
  // `useState`): 1-based, as displayed, the first page omitted. It's the
  // row group when streaming, and the page of rows in small-table mode,
  // which has no row groups to step through.
  const use = usePersistedState ?? defaultUseState
  const [pageNum, setPageNum] = use<number>('page', 1)
  const page = pageNum - 1
  const setPage = (p: number) => setPageNum(p + 1)
  // Streaming: in-RG page index (0-based). Deliberately in-memory-only —
  // shared URLs open at the top of the linked RG, which is a saner
  // "here's-the-row-group" entry point than restoring a mid-RG scroll
  // position across paste.
  const [rgPage, setRgPage] = useState(0)
  useEffect(() => { setRgPage(0) }, [page])

  // Small-table mode: below the threshold the whole file is loaded, and
  // sorting becomes possible. Above it the viewer streams row groups as
  // it always has — see `specs/small-table-mode.md` for why this is a
  // mode switch rather than a feature flag.
  const smallTable = meta !== null && meta.byteSize <= fullLoadMaxBytes
  const sort = useSort(usePersistedState)
  const [filter, setFilter] = useFilter(usePersistedState)
  // Above the threshold there's no table to filter — but a *comparison*
  // can still be answered from the footer, which is already loaded. So
  // `dt >= 2026-01-01` prunes row groups whose min/max can't contain a
  // match, without decoding any of them. A bare word can't: a substring
  // says nothing about a range.
  const predicate = smallTable ? null : parsePredicate(filter)
  const prunedGroups = useMemo(
    () => (predicate && meta ? pruneRowGroups(meta.rowGroups, predicate) : null),
    [predicate?.column, predicate?.op, predicate?.value, meta])
  // With a predicate active, the pager walks only the row groups that
  // could match, so `page` indexes *those*. Nothing else changes: each
  // group still decodes on demand.
  const activeGroups = prunedGroups ?? meta?.rowGroups ?? []
  const rgIndex = Math.min(Math.max(page, 0), activeGroups.length - 1)
  const { rows: rgRows, error: rgError } = useRowGroup(store, path, smallTable ? null : meta, activeGroups[rgIndex]?.index ?? 0, undefined, compressors)
  const { rows: allRows, error: allError } = useAllRows(store, path, meta, smallTable, compressors)
  const columns = useMemo(() => (meta ? indexFirst(meta) : []), [meta])
  const { visible, ...vis } = useColumnVisibility(columns, usePersistedState, hiddenColumns)
  const error = metaError ?? (smallTable ? allError : rgError)

  // The rows in play: everything (sorted) in small-table mode, the
  // current row group otherwise.
  const sortedAll = useSortedRows(smallTable ? allRows : null, sort, sortComparators, meta?.schema)
  const filteredAll = useMemo(
    () => filterRows(sortedAll, filter, visible),
    [sortedAll, filter, visible])
  const rows = smallTable ? filteredAll : rgRows

  // Drop a `?page=N` this file doesn't have (pasted across files, say),
  // once the page count is known.
  const pageCount = smallTable ? (rows ? Math.max(1, Math.ceil(rows.length / pageSize)) : null) : (meta?.rowGroups.length ?? null)
  useEffect(() => {
    if (pageCount !== null && pageNum !== 1 && (pageNum < 1 || pageNum > pageCount)) setPageNum(1)
  }, [pageCount, pageNum, setPageNum])

  // How each column reads, from the decoded rows: the whole file when it's
  // loaded (so a filter can't reformat a column), else the current row
  // group. Recomputed per RG rather than per file: a later RG can
  // legitimately disagree (a column that's all-null early, say), and
  // re-deriving is cheap next to the fetch + decode that produced them.
  const decoded = smallTable ? allRows : rgRows
  const temporal = useMemo(
    () => inferColumnFormats(columns, decoded, { infer: inferTimestamps }),
    [columns, decoded, inferTimestamps],
  )
  // Numeric columns whose digits are grouped. Off the footer's bounds for
  // the whole file where the writer recorded them, so a column doesn't
  // change format from one row group to the next.
  const grouped = useMemo(
    () => new Set(!meta || !groupDigits ? [] : columns.filter(c =>
      isQuantity(c) && !temporal.has(c.name)
      && columnGroupsDigits(c.name, columnMagnitude(meta, c.name) ?? maxMagnitude((decoded ?? []).map(r => r[c.name]))),
    ).map(c => c.name)),
    [meta, columns, temporal, decoded, groupDigits])

  // Digits after the point per numeric column, so its points line up
  // (`TableCellCtx.fractionDigits`). From the same rows as `temporal`.
  const fractions = useMemo(
    () => new Map(columns.filter(c => isQuantity(c) && !temporal.has(c.name)).flatMap(c => {
      const d = columnFractionDigits((decoded ?? []).map(r => r[c.name]))
      return d === undefined ? [] : [[c.name, d] as const]
    })),
    [columns, temporal, decoded])

  const el = useMemo(() => resolveElide(elide), [elide])
  // Whole-file-constant columns, folded out of the grid and stated once.
  // Empty unless opted in — and empty for a file whose footer lacks stats.
  const folded = useMemo(
    () => (foldConstantColumns && meta ? constantColumns(meta) : new Map<string, unknown>()),
    [foldConstantColumns, meta])
  const cw = useColumnWidths({
    on: !!resizableColumns,
    scope: typeof resizableColumns === 'object' ? (resizableColumns.scope ?? 'path') : 'path',
    columns, path, usePersistedState,
  })
  const shown = visible.filter(n => !folded.has(n))
  const index = (meta?.indexColumns ?? []).filter(n => shown.includes(n))
  const pins = useColumnPins({ columns: shown, pin: pinColumns ?? index, ruleAfter: index[index.length - 1] })
  const indexKey = index.join('\0')
  const runs = useMemo(() => ditto ?? sparseIndex(indexKey ? indexKey.split('\0') : []), [ditto, indexKey])
  // Resolved once per column rather than per cell — a 100-row page of a
  // 17-column file would otherwise call `cellProps` 1,700 times a render.
  const colStyles = useMemo(
    // Numeric alignment keys off the *rendered* meaning, not the
    // physical type: a column read as temporal prints as text, so
    // right-aligning it would just detach it from its header.
    () => resolveColStyles(columns, path, { cellProps, headerProps },
      c => alignNumeric && !temporal.has(c.name) && c.physicalType !== undefined && NUMERIC_TYPES.has(c.physicalType), el),
    [columns, temporal, alignNumeric, cellProps, headerProps, path, el])

  // Outward-facing hooks, called before any early return — a hook after
  // a conditional `return` runs on some renders and not others, which
  // React rejects outright ("Rendered more hooks than during the
  // previous render"). The page they describe is derived below, so the
  // ctx is passed by ref and read when the effect fires.
  const pageCtxRef = useRef<TablePageCtx<ParquetColumn>>({ rows: [], columns: [], path, pageStart: 0, totalRows: 0 })
  usePageNotify(onPage, pageCtxRef, [rows, rgPage, page, path, visible.join(',')])

  if (error) return <div style={{ color: 'salmon' }}>error: {error}</div>
  if (!meta) return <div style={{ opacity: 0.6 }}>reading parquet metadata…</div>

  const { totalRows, byteSize, rowGroups } = meta
  // `kind` is finalised here rather than at parse time: a `TIMESTAMP`
  // is physically an `INT64`, so whether a column reads as temporal
  // isn't known until inference has run over the sampled values.
  const allColumns = columns.map(c => (temporal.has(c.name) ? { ...c, kind: 'temporal' as const } : c))
  const schema = allColumns.filter(c => shown.includes(c.name))

  // Two different filters behind one box, and the placeholder says
  // which you're getting: everything is in memory below the threshold,
  // so any substring works; above it only a comparison can be answered,
  // and only from the footer.
  const FilterBar = () => (
    <p style={{ opacity: 0.8, fontSize: '0.9em', margin: '0 0 0.5em', display: 'flex', alignItems: 'center', gap: '0.6em', flexWrap: 'wrap' }}>
      <FilterInput
        value={filter}
        onChange={v => { setFilter(v); setRgPage(0); setPage(0) }}
        placeholder={smallTable ? 'filter rows' : 'filter (e.g. dt >= 2026-01-01)'}
        {...(smallTable && sortedAll ? { count: { shown: rows?.length ?? 0, total: sortedAll.length } } : {})}
      />
      {predicate && prunedGroups && (
        <span style={{ opacity: 0.7 }}>
          <b>{prunedGroups.length}</b> / {rowGroups.length} row groups can match
          {isSortedBy(meta, predicate.column) && <> · file is sorted by <code>{predicate.column}</code></>}
        </span>
      )}
      {!smallTable && !predicate && filter.trim() !== '' && (
        <span style={{ opacity: 0.7 }}>
          streaming — only comparisons (<code>col &gt;= x</code>) can be answered without the whole file
        </span>
      )}
    </p>
  )
  if (rowGroups.length === 0) {
    return <div style={{ opacity: 0.7 }}>parquet file has no row groups</div>
  }
  if (activeGroups.length === 0) {
    return (
      <>
        <FilterBar />
        <p style={{ opacity: 0.7 }}>No row group can contain a match for <code>{filter}</code>.</p>
      </>
    )
  }
  // In small-table mode the page is a slice of the *whole* file, so the
  // row offsets are absolute and there's no row group to cross. Sorting
  // makes this necessary as well as simpler: a sort is over every row,
  // so paging within one group would be meaningless.
  const rowBase = smallTable ? 0 : activeGroups[rgIndex].rowStart
  const rgPageCount = rows ? Math.max(1, Math.ceil(rows.length / pageSize)) : 0
  const clampedRgPage = Math.min(Math.max(smallTable ? page : rgPage, 0), Math.max(0, rgPageCount - 1))
  const setRowPage = smallTable ? setPage : setRgPage
  const pageRowStart = rowBase + clampedRgPage * pageSize
  const pageRowEnd = rows ? rowBase + Math.min((clampedRgPage + 1) * pageSize, rows.length) : pageRowStart
  // The row group on screen: in small-table mode, the one the page starts in.
  const rg = smallTable ? rowGroups.find(g => pageRowStart < g.rowEnd) ?? rowGroups[0] : activeGroups[rgIndex]
  const visibleRows = rows ? rows.slice(clampedRgPage * pageSize, (clampedRgPage + 1) * pageSize) : null
  pageCtxRef.current = { rows: visibleRows ?? [], columns: schema, path, pageStart: pageRowStart, totalRows }
  const pathNotes = paths ? pathModes(visibleRows ?? [], schema, paths).notes : undefined


  // Cross-RG page advance: if we're on the last (first) page of the
  // current RG, next (prev) jumps to the next (previous) RG's first
  // page. Kept UX-simple: backward-crossing lands on page 0 of the
  // previous RG (not its last page). Preserving position across a
  // backward crossing would need to know the previous RG's row count
  // at click time and coordinate with the reset effect above — not
  // worth the complexity for a rare interaction.
  const goPrevPage = () => {
    if (clampedRgPage > 0) setRowPage(clampedRgPage - 1)
    else if (!smallTable && rgIndex > 0) setPage(rgIndex - 1)
  }
  const goNextPage = () => {
    if (clampedRgPage < rgPageCount - 1) setRowPage(clampedRgPage + 1)
    else if (!smallTable && rgIndex < activeGroups.length - 1) setPage(rgIndex + 1)
  }
  // A new size keeps the page's first row on screen.
  const setSize = (n: number) => {
    setChosenSize(n)
    setRowPage(Math.floor((clampedRgPage * pageSize) / n))
  }
  const canGoPrev = clampedRgPage > 0 || (!smallTable && rgIndex > 0)
  const canGoNext = (rows !== null && clampedRgPage < rgPageCount - 1)
    || (!smallTable && rgIndex < activeGroups.length - 1)

  return (
    <>
      {/* Positioned with a z-index because the column picker's panel
          drops down over the table below it. The picker's own z-index
          can't do this: it's a flex item of this line, so it's painted
          in this line's place in the root stacking order — which is
          before the table, sticky header and all. */}
      <p style={{ fontSize: '0.95em', display: 'flex', alignItems: 'center', gap: '0.6em', flexWrap: 'wrap', position: 'relative', zIndex: 2 }}>
        {/* `allColumns.length` deliberately — the file's shape shouldn't
            change because you hid a column to read it. */}
        <span style={{ opacity: 0.7 }}>
          <b>{totalRows.toLocaleString()}</b> rows · <b>{allColumns.length}</b> columns · <b>{rowGroups.length}</b> row group{rowGroups.length === 1 ? '' : 's'} · {fmtSize(byteSize)}
        </span>
        {columnPicker && <ColumnPicker columns={allColumns} vis={{ visible, ...vis }} />}
      </p>

      {folded.size > 0 && (
        // Constant columns, stated once instead of repeated down the grid.
        <p style={{ opacity: 0.7, fontSize: '0.9em', margin: '0 0 0.5em', display: 'flex', gap: '1em', flexWrap: 'wrap' }}>
          {[...folded].map(([name, value]) => (
            <span key={name}>
              <b>{name}</b> = <code>{String(value)}</code>
            </span>
          ))}
        </p>
      )}

      <details style={{ marginBottom: '0.5em' }}>
        <summary style={{ cursor: 'pointer', fontSize: '0.9em', opacity: 0.8 }}>schema</summary>
        <table style={{ borderCollapse: 'collapse', marginTop: '0.3em', fontSize: '0.85em' }}>
          <tbody>
            {allColumns.map(c => (
              <tr key={c.name}>
                <td style={{ padding: '0.1em 0.6em 0.1em 0', fontFamily: 'ui-monospace, monospace' }}>{c.name}</td>
                <td style={{ padding: '0.1em 0', opacity: 0.7 }}>{typeLabel(c, temporal.get(c.name))}{meta.indexColumns.includes(c.name) ? ' · index' : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>

      {rowGroups.length > 1 && (
        <details style={{ marginBottom: '0.5em' }}>
          <summary style={{ cursor: 'pointer', fontSize: '0.9em', opacity: 0.8 }}>row groups ({rowGroups.length})</summary>
          <table style={{ borderCollapse: 'collapse', marginTop: '0.3em', fontSize: '0.85em' }}>
            <thead>
              <tr style={{ textAlign: 'left', opacity: 0.7 }}>
                <th style={{ padding: '0.1em 0.6em 0.1em 0', fontWeight: 400 }}>#</th>
                <th style={{ padding: '0.1em 0.6em', fontWeight: 400, textAlign: 'right' }}>rows</th>
                <th style={{ padding: '0.1em 0.6em', fontWeight: 400, textAlign: 'right' }}>compressed</th>
                <th style={{ padding: '0.1em 0.6em', fontWeight: 400, textAlign: 'right' }}>uncompressed</th>
              </tr>
            </thead>
            <tbody>
              {activeGroups.map((g, i) => (
                <tr key={g.index} style={{ background: g === rg ? 'rgba(127,127,127,0.12)' : undefined, cursor: 'pointer' }} onClick={() => setPage(smallTable ? Math.floor(g.rowStart / pageSize) : i)}>
                  <td style={{ padding: '0.1em 0.6em 0.1em 0', fontFamily: 'ui-monospace, monospace' }}>{g.index + 1}</td>
                  <td style={{ padding: '0.1em 0.6em', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{g.numRows.toLocaleString()}</td>
                  <td style={{ padding: '0.1em 0.6em', textAlign: 'right', fontVariantNumeric: 'tabular-nums', opacity: 0.8 }}>{g.compressedBytes != null ? fmtSize(g.compressedBytes) : '—'}</td>
                  <td style={{ padding: '0.1em 0.6em', textAlign: 'right', fontVariantNumeric: 'tabular-nums', opacity: 0.6 }}>{fmtSize(g.uncompressedBytes)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}

      <FilterBar />

      {!smallTable && <Pager rg={rg} page={rgIndex} pages={activeGroups.length} rgCount={rowGroups.length} setPage={setPage} totalRows={totalRows} />}

      <RowPager
        canGoPrev={canGoPrev}
        canGoNext={canGoNext}
        goPrev={goPrevPage}
        goNext={goNextPage}
        rowStart={pageRowStart}
        rowEnd={pageRowEnd}
        totalRows={totalRows}
        pageIdx={clampedRgPage}
        pageCount={rgPageCount}
        smallTable={smallTable}
        rows={rows}
        sizePicker={!embedded && pageSizes !== false && (
          <PageSizePicker size={pageSize} options={pageSizeOptions(pageSizes, fullPageSize, pageSize)} total={rows?.length ?? null} onChange={setSize} />
        )}
      />

      {/* `isolation`: the sticky header and pinned columns stack among
          themselves, below the column picker's panel. */}
      <div ref={pins.boxRef} style={{ overflowX: 'auto', maxHeight: viewerHeight('70vh'), overflowY: 'auto', isolation: 'isolate', border: '1px solid rgba(127,127,127,0.3)', borderRadius: 4 }}>
        <table style={{ borderCollapse: 'collapse', fontSize: '0.82em', fontFamily: 'ui-monospace, monospace' }}>
          <thead>
            <tr style={{ position: 'sticky', top: 0, zIndex: 2, background: HEAD_BACKGROUND }}>
              {schema.map(c => {
                const st = colStyles.get(c.name)
                const stats = rg.stats.get(c.name)
                const title = statsTitle(stats, temporal.get(c.name), grouped.has(c.name))
                // The sort control is *absent* above the threshold, not
                // disabled: a greyed arrow invites a click and teaches
                // nothing, while the streaming note explains itself.
                const label = title ? <Tip content={title}><span>{c.name}</span></Tip> : c.name
                // The sort tooltip sits inside the button, not on it: an
                // app's tooltip may replace the button's own key handler,
                // and nested ones would open together. With stats on the
                // name, it's the arrow's; otherwise the whole label's.
                const glyph = (
                  <span style={{ opacity: sort.column === c.name ? 0.8 : 0.3, marginLeft: '0.3em', fontSize: '0.85em' }}>
                    {sortGlyph(c.name, sort)}
                  </span>
                )
                const sortTip = `Sort by ${c.name}`
                const defaultNode = smallTable
                  ? (
                    <span
                      role="button"
                      tabIndex={0}
                      onClick={() => { sort.toggle(c.name); setRowPage(0) }}
                      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); sort.toggle(c.name); setRowPage(0) } }}
                      style={{ cursor: 'pointer', userSelect: 'none' }}
                    >
                      {title
                        ? <>{label}<Tip content={sortTip}>{glyph}</Tip></>
                        : <Tip content={sortTip}><span>{c.name}{glyph}</span></Tip>}
                    </span>
                  )
                  : label
                return (
                  <th key={c.name} style={pins.style(c.name, 'head', { ...(st?.header ?? TH_STYLE), ...(resizableColumns ? { position: 'relative' } : {}), ...cw.styleFor(c.name) })} className={st?.headerClass}>
                    {renderHeader ? renderHeader({ column: c, ...(stats ? { stats } : {}), path, defaultNode }) : defaultNode}
                    <PathNote note={pathNotes?.get(c.name)} onSort={smallTable ? () => { sort.toggle(c.name); setRowPage(0) } : undefined} />
                    {resizableColumns && <ColumnResizeHandle col={c.name} widths={cw} />}
                  </th>
                )
              })}
            </tr>
          </thead>
          <TableRows
            rows={visibleRows ?? []}
            columns={schema}
            path={path}
            colStyles={colStyles}
            widthStyle={cw.styleFor}
            cellStyle={(c, base) => pins.style(c, 'cell', base)}
            el={el}
            {...(runs ? { ditto: runs } : {})}
            {...(paths ? { paths } : {})}
            {...(groups ? { groups } : {})}
            {...(usePersistedState ? { usePersistedState } : {})}
            {...(renderCell ? { renderCell } : {})}
            defaultNode={(value, c) => fmtCell(value, temporal.get(c.name), grouped.has(c.name), alignNumeric ? fractions.get(c.name) : undefined)}
            raw={(value, c) => cellRaw(value, temporal.get(c.name), grouped.has(c.name))}
            fractionDigits={c => fractions.get(c.name)}
            rowIndex={i => pageRowStart + i}
            rowKey={i => clampedRgPage * pageSize + i}
            rowStyle={ROW_STYLE}
            {...(onCellHover ? { onCellHover } : {})}
          >
            {visibleRows === null && (
              <tr><td colSpan={schema.length} style={{ padding: '0.5em', opacity: 0.6 }}>loading row group {rg.index + 1}…</td></tr>
            )}
          </TableRows>
        </table>
      </div>
    </>
  )
}

/** In-RG page pager. Fetch is one RG; render is one page. Arrows
 *  cross RG boundaries (forward always; backward within-RG only,
 *  falling through to prev-RG page 0 at the start) so linear scan
 *  through a whole file is one-button. */
function RowPager({ canGoPrev, canGoNext, goPrev, goNext, rowStart, rowEnd, totalRows, pageIdx, pageCount, rows, smallTable, sizePicker }: {
  canGoPrev: boolean
  canGoNext: boolean
  goPrev: () => void
  goNext: () => void
  /** 0-based, half-open. */
  rowStart: number
  rowEnd: number
  totalRows: number
  pageIdx: number
  pageCount: number
  rows: unknown[] | null
  smallTable: boolean
  sizePicker?: ReactNode
}) {
  // While the RG is loading, `rows === null` so pageCount === 0.
  // Show a subdued placeholder so the layout doesn't jump.
  if (rows === null) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5em', margin: '0.3em 0', fontSize: '0.85em', opacity: 0.5 }}>
        <span>rows —</span>
      </div>
    )
  }
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5em', margin: '0.3em 0', fontSize: '0.85em', opacity: 0.9 }}>
      <button disabled={!canGoPrev} onClick={goPrev}>‹</button>
      <span style={{ fontVariantNumeric: 'tabular-nums' }}>
        rows {rowEnd > rowStart ? <><b>{(rowStart + 1).toLocaleString()}</b>–<b>{rowEnd.toLocaleString()}</b></> : <b>0</b>} / {totalRows.toLocaleString()}
        {/* "of RG" only when paging *within* a row group — in
            small-table mode a page is a slice of the whole file. */}
        {pageCount > 1 && <span style={{ opacity: 0.6 }}> · page {pageIdx + 1}/{pageCount}{smallTable ? '' : ' of RG'}</span>}
      </span>
      <button disabled={!canGoNext} onClick={goNext}>›</button>
      {sizePicker}
    </div>
  )
}

/** `page` walks the row groups in play: all `rgCount`, or the `pages` a
 *  predicate left. */
function Pager({ rg, page, pages, rgCount, setPage, totalRows }: {
  rg: RowGroupInfo
  page: number
  pages: number
  rgCount: number
  setPage: (p: number) => void
  totalRows: number
}) {
  if (pages <= 1) return null
  const sizeLabel = rg.compressedBytes != null ? fmtSize(rg.compressedBytes) : fmtSize(rg.uncompressedBytes)
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5em', margin: '0.4em 0', fontSize: '0.9em' }}>
      <button disabled={page === 0} onClick={() => setPage(0)}>«</button>
      <button disabled={page === 0} onClick={() => setPage(page - 1)}>‹</button>
      <span style={{ opacity: 0.8 }}>
        row group <b>{rg.index + 1}</b> / {rgCount} · rows {(rg.rowStart + 1).toLocaleString()}–{rg.rowEnd.toLocaleString()} / {totalRows.toLocaleString()} · {sizeLabel}
      </span>
      <button disabled={page === pages - 1} onClick={() => setPage(page + 1)}>›</button>
      <button disabled={page === pages - 1} onClick={() => setPage(pages - 1)}>»</button>
    </div>
  )
}

/** A numeric column that counts or measures something, so `1,234` is a way
 *  to write its values. A `TIME` is stored as a number but isn't one. */
function isQuantity(c: ParquetColumn): boolean {
  return (c.logicalType === 'DECIMAL' || (c.physicalType !== undefined && NUMERIC_TYPES.has(c.physicalType)))
    && !c.logicalType?.startsWith('TIME') && !c.convertedType?.startsWith('TIME')
}

/** The `ditto` a pandas MultiIndex displays with (`display.multi_sparse`):
 *  every level but the last marks its repeats, a repeat being a row whose
 *  outer levels all match too. Keyed on text because `TIMESTAMP` values are
 *  `Date`s, no two of which are the same object. */
function sparseIndex(index: readonly string[]): DittoOption | undefined {
  if (index.length < 2) return undefined
  return Object.fromEntries(index.slice(0, -1).map((c, i) => {
    const levels = index.slice(0, i + 1)
    return [c, { mode: 'mark' as const, key: (_: unknown, row: Record<string, unknown>) => levels.map(l => rawText(row[l])).join('\0') }]
  }))
}

function rawText(v: unknown): string {
  if (typeof v === 'bigint') return v.toString()
  if (v instanceof Date) return v.toISOString()
  if (typeof v === 'object') return JSON.stringify(v)
  return String(v)
}

/** `fraction`: the column's fraction digits, to line its points up
 *  (`undefined`: don't). */
function fmtCell(v: unknown, temporal: TemporalFormat | undefined, grouped: boolean, fraction: number | undefined): ReactNode {
  // Render null/undefined as a faded `·` so an all-optional row reads
  // as "missing values" rather than "broken row". Empty `<td>`s look
  // identical to a truncated render.
  if (v === null || v === undefined) return <span style={{ opacity: 0.3 }}>·</span>
  if (temporal) {
    const s = formatTemporal(v, temporal)
    // The interpretation can be a guess, so the raw value stays one hover
    // away — but routed through `elide` (see `cellRaw`), not a hard-coded
    // `title` here, so it obeys the tooltip config instead of firing a
    // native tooltip alongside a consumer's rich one.
    if (s !== null) return <span style={{ fontVariantNumeric: 'tabular-nums' }}>{s}</span>
  }
  if (typeof v === 'number' || typeof v === 'bigint') return alignFraction(grouped ? fmtDigits(v) : rawText(v), v, fraction)
  return rawText(v)
}

/** The underlying scalar as text when `fmtCell` drew something else (a
 *  temporal integer as a date, a count with its digits grouped) —
 *  {@link ElideCtx.raw}, so the raw value the cell reformatted away rides
 *  the one tooltip system. `undefined` when the cell shows the value
 *  verbatim. */
function cellRaw(v: unknown, temporal: TemporalFormat | undefined, grouped: boolean): string | undefined {
  if (v === null || v === undefined) return undefined
  const raw = rawText(v)
  if (temporal && formatTemporal(v, temporal) !== null) return raw
  if (grouped && (typeof v === 'number' || typeof v === 'bigint') && fmtDigits(v) !== raw) return raw
  return undefined
}

/** One stat value as text, or `null` if it isn't safely printable.
 *  Parquet stats are raw per-type values — byte arrays for strings,
 *  bigints for INT64 — so anything unrecognised is dropped rather than
 *  stringified into `[object Object]`. */
function statValue(v: unknown, temporal: TemporalFormat | undefined, grouped: boolean): string | null {
  if (v === null || v === undefined) return null
  if (temporal) {
    const s = formatTemporal(v, temporal)
    if (s !== null) return s
  }
  if (typeof v === 'bigint' || typeof v === 'number') return grouped ? fmtDigits(v) : String(v)
  if (typeof v === 'string') return v.length > 40 ? `${v.slice(0, 40)}…` : v
  if (v instanceof Date) return v.toISOString()
  if (v instanceof Uint8Array) {
    try {
      const s = new TextDecoder('utf-8', { fatal: true }).decode(v)
      return s.length > 40 ? `${s.slice(0, 40)}…` : s
    } catch { return null }
  }
  return null
}

/** Header `title` summarising the current row group's range for a
 *  column — a cheap orientation cue in a file with millions of rows,
 *  and the footer already carries it. */
function statsTitle(stats: ParquetColumnStats | undefined, temporal: TemporalFormat | undefined, grouped: boolean): string | undefined {
  if (!stats) return undefined
  const parts: string[] = []
  const min = statValue(stats.min, temporal, grouped)
  const max = statValue(stats.max, temporal, grouped)
  if (min !== null && max !== null) parts.push(min === max ? `= ${min}` : `${min} … ${max}`)
  else if (min !== null) parts.push(`≥ ${min}`)
  else if (max !== null) parts.push(`≤ ${max}`)
  if (stats.nullCount) parts.push(`${stats.nullCount.toLocaleString()} null`)
  return parts.length ? `row group: ${parts.join(' · ')}` : undefined
}

/** `INT64 · TIMESTAMP(MILLIS)`, or just `INT64` when unannotated.
 *  An inferred reading is labelled as such — the heuristic is a guess,
 *  and the schema panel is where someone goes to check it. */
function typeLabel(c: ParquetColumn, temporal?: TemporalFormat): string {
  const parts = [c.physicalType ?? '?']
  const ann = c.logicalType
    ? c.timeUnit ? `${c.logicalType}(${c.timeUnit})` : c.logicalType
    : c.convertedType
  if (ann) parts.push(ann)
  if (temporal?.source === 'inferred') parts.push(`epoch ${temporal.unit.toLowerCase()} (inferred)`)
  return parts.join(' · ')
}

/** Default export so the viewer registry can `load: () => import(…)`
 *  without an unwrapping step. The named export stays for consumers
 *  wiring it through the `*Renderer` props. */
export default ParquetViewer
