/** Range-paginated CSV/TSV table. Header is fetched once on mount;
 *  body pages are independent 256 KB range-reads from the underlying
 *  `Store`. Drops the partial first/last line on each page to avoid
 *  splitting rows across chunk boundaries.
 *
 *  Wire as `<FileTree csvRenderer={CsvViewer}>`. Doesn't handle multi-
 *  line quoted fields (a quote opening on one line and closing on the
 *  next) — those would need a streaming parser since byte-paginated
 *  chunks can split mid-row. */
import { useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { fmtSize } from '../react/fmt'
import { PAGE_BYTES, useAllCsvRows, useCsvHeader, useCsvPage } from './csvData'
import { ColumnPicker, FilterInput, filterRows, useColumnVisibility, useFilter, usePageNotify } from './tableControls'
import { DEFAULT_FULL_LOAD_MAX_BYTES, sortGlyph, useSort, useSortedRows } from './tableSort'

// Re-exported so the public subpath keeps every name it had; the
// plumbing now lives in `./csvData` and is importable on its own.
export { HEADER_PROBE_BYTES, PAGE_BYTES, parseLine, useCsvHeader, useCsvPage } from './csvData'
import { PREVIEW_ROWS, resolveColStyles, resolveElide, TH_STYLE, type TableColumn, type TablePageCtx, type TableViewerOptions } from './table'
import { PathNote, ROW_STYLE, TableRows } from './tableBody'
import { pathModes } from './tableRuns'
import { columnFractionDigits } from './fraction'
import { useColumnPins } from './columnPin'
import { ColumnResizeHandle, useColumnWidths } from './columnResize'
import { TextViewer } from '../react/TextViewer'
import { Tip } from '../react/tooltip'
import type { ViewerProps } from '../react/viewers'
import { TableOrText, useTableOrText } from './tableOrText'
import { viewerHeight } from '../react/viewerHeight'

export type { TableCellCtx, TableCellRenderer, TableColumn, TableViewerOptions } from './table'
export { chainCellRenderers, repeatsAbove } from './table'
export { dittoMark, dittoRenderer, runRenderer } from './ditto'
export { pathGroups, runGroups } from './tableRuns'
export type { DittoOption, GroupRows, PathMode, PathsOption, RowGroup, RunMode, RunSpec, TableRun } from './tableRuns'

/** A CSV value is a string, drawn as itself. */
const csvCell = (value: unknown): ReactNode => value as string

/** Note `rowIndex` in `renderCell` is **page-relative** here: pages are
 *  byte ranges, so the viewer never learns how many rows preceded them.
 *
 *  CSV columns carry a name and nothing else: the format has no types,
 *  and guessing one from the bytes is the consumer's call — a column of
 *  digits may well be a zip code. So `kind` stays absent, and numeric
 *  alignment (which parquet does from its schema) is off by default
 *  here rather than inferred. */
export interface CsvViewerOptions extends TableViewerOptions<TableColumn> {}

/** Options bound up front, so `<FileTree csvRenderer={…}>` can take a
 *  customized viewer. Module scope: this mints a component type, and
 *  calling it in render would remount the table on every pass. */
export function makeCsvViewer(opts: CsvViewerOptions = {}) {
  return function BoundCsvViewer(props: ViewerProps & { delimiter: string }) {
    return <CsvViewer {...props} {...opts} />
  }
}

export function CsvViewer(props: ViewerProps & { delimiter: string } & CsvViewerOptions) {
  const { store, path, usePersistedState } = props
  const [mode, setMode] = useTableOrText(usePersistedState)
  return (
    <>
      <div style={{ margin: '0 0 0.5em' }}><TableOrText label="CSV view" mode={mode} setMode={setMode} /></div>
      {mode === 'table' ? <CsvTable {...props} /> : <TextViewer store={store} path={path} />}
    </>
  )
}

function CsvTable({ store, path, delimiter, usePersistedState, embedded, renderCell, renderHeader, cellProps, headerProps, columnPicker = false, hiddenColumns, fullLoadMaxBytes = DEFAULT_FULL_LOAD_MAX_BYTES, sortComparators, ditto, paths, groups, onPage, onCellHover, elide, resizableColumns = false, pinColumns }: ViewerProps & { delimiter: string } & CsvViewerOptions) {
  const { header, total, error: headerError } = useCsvHeader(store, path, delimiter)
  const [page, setPage] = useState(0)
  // Small-table mode: below the threshold the whole file is read once
  // and sorting becomes possible; above it the viewer pages byte ranges
  // as it always has. See `specs/small-table-mode.md`.
  const smallTable = total !== null && total <= fullLoadMaxBytes
  const { rows: pageRows, error: pageError } = useCsvPage(store, path, delimiter, page, smallTable ? null : total)
  const { rows: allRaw, error: allError } = useAllCsvRows(store, path, delimiter, smallTable)
  const sort = useSort(usePersistedState)
  const [filter, setFilter] = useFilter(usePersistedState)
  const error = headerError ?? (smallTable ? allError : pageError)

  const allColumns: TableColumn[] = useMemo(() => (header ?? []).map(name => ({ name })), [header])
  const { visible, ...vis } = useColumnVisibility(allColumns, usePersistedState, hiddenColumns)
  const columns = useMemo(() => allColumns.filter(c => visible.includes(c.name)), [allColumns, visible])
  // Sorting works on named values, but a CSV row is positional — so
  // rows are keyed by column name for the comparator.
  const keyed = useMemo(
    () => allRaw?.map(r => Object.fromEntries(allColumns.map((c, i) => [c.name, r[i] ?? '']))) ?? null,
    [allRaw, allColumns])
  const sortedKeyed = useSortedRows(keyed, sort, sortComparators, allColumns)
  const filteredKeyed = useMemo(
    () => filterRows(sortedKeyed, filter, visible),
    [sortedKeyed, filter, visible])
  const allSorted = useMemo(
    () => filteredKeyed?.map(o => allColumns.map(c => String(o[c.name] ?? ''))) ?? null,
    [filteredKeyed, allColumns])

  const el = useMemo(() => resolveElide(elide), [elide])
  const cw = useColumnWidths({
    on: !!resizableColumns,
    scope: typeof resizableColumns === 'object' ? (resizableColumns.scope ?? 'path') : 'path',
    columns: allColumns, path, usePersistedState,
  })
  const colStyles = useMemo(
    () => resolveColStyles(columns, path, { cellProps, headerProps }, () => false, el),
    [columns, path, cellProps, headerProps, el])
  const pins = useColumnPins({ columns: visible, pin: pinColumns, headBackground: 'Canvas' })

  // Small-table mode has the whole file, so there's nothing to page and
  // an exact row count to show — which byte-range paging can never give.
  // A preview pages it anyway, by rows.
  const previewPages = smallTable && embedded && allSorted ? Math.max(1, Math.ceil(allSorted.length / PREVIEW_ROWS)) : null
  const previewPage = previewPages === null ? 0 : Math.min(page, previewPages - 1)
  const pageStart = previewPage * PREVIEW_ROWS
  const rows = useMemo(
    () => (!smallTable ? pageRows : previewPages === null ? allSorted : allSorted!.slice(pageStart, pageStart + PREVIEW_ROWS)),
    [smallTable, pageRows, allSorted, previewPages, pageStart])
  const rowCount = allSorted?.length ?? null
  // Rows go out keyed by name — a positional array would be unusable.
  // Built from *all* columns, so a `renderCell` reading a sibling (or a
  // neighbor, via `at`) keeps working when that sibling is hidden.
  const rowObjs = useMemo(
    () => (rows ?? []).map(r => Object.fromEntries(allColumns.map((c, i) => [c.name, r[i] ?? '']))),
    [rows, allColumns])

  // `TableCellCtx.fractionDigits` of each column whose values are all
  // plain decimals: the file's when it's loaded, else the page's. Only
  // passed on: CSV doesn't type its columns, so none is padded here.
  const fractions = useMemo(() => {
    const src = (smallTable ? allSorted : pageRows) ?? []
    return new Map(allColumns.flatMap((c, i) => {
      const d = columnFractionDigits(src.map(r => r[i]))
      return d === undefined ? [] : [[c.name, d] as const]
    }))
  }, [smallTable, allSorted, pageRows, allColumns])

  // Called before the early returns — see `usePageNotify`.
  const pageCtxRef = useRef<TablePageCtx>({ rows: [], columns: [], path, pageStart: 0, totalRows: null })
  usePageNotify(onPage, pageCtxRef, [pageRows, allSorted, columns.length, path, smallTable, pageStart])

  if (error) return <div style={{ color: 'salmon' }}>error: {error}</div>
  if (total === null || header === null) return <div style={{ opacity: 0.6 }}>reading CSV header…</div>

  const pages = smallTable ? previewPages ?? 1 : Math.max(1, Math.ceil(total / PAGE_BYTES))
  const shownPage = smallTable ? previewPage : page
  // `totalRows` is null when streaming: byte-range pages never learn how
  // many rows preceded them, so the viewer genuinely doesn't know.
  pageCtxRef.current = {
    rows: rowObjs,
    columns,
    path,
    pageStart,
    totalRows: smallTable ? rowCount : null,
  }

  const pathNotes = paths ? pathModes(rowObjs, columns, paths).notes : undefined

  const offsetStart = page * PAGE_BYTES
  const offsetEnd = Math.min(total, offsetStart + PAGE_BYTES)

  return (
    <>
      {/* `position`/`z-index`: the column picker's panel drops over the
          table below, and its own z-index can't lift it past this
          line's place in the paint order. */}
      <p style={{ fontSize: '0.95em', margin: '0 0 0.6em', position: 'relative', zIndex: 2 }}>
        <span style={{ opacity: 0.7 }}>
          <b>{allColumns.length}</b> columns
          {smallTable && rowCount !== null ? <> · <b>{rowCount.toLocaleString()}</b> rows</> : null}
          {' '}· {fmtSize(total)}
        </span>
        {columnPicker && <> · <ColumnPicker columns={allColumns} vis={{ visible, ...vis }} /></>}
      </p>
      {smallTable && (
        <p style={{ opacity: 0.8, fontSize: '0.9em', margin: '0 0 0.5em' }}>
          <FilterInput
            value={filter}
            onChange={setFilter}
            placeholder="filter rows"
            {...(sortedKeyed ? { count: { shown: rowCount ?? 0, total: sortedKeyed.length } } : {})}
          />
        </p>
      )}
      {!smallTable && (
        <p style={{ opacity: 0.6, fontSize: '0.85em', margin: '0 0 0.4em' }}>
          {fmtSize(total)} — streaming byte ranges; sorting needs the whole file.
        </p>
      )}
      {pages > 1 && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5em', margin: '0.4em 0', fontSize: '0.9em', flexWrap: 'wrap' }}>
          <button disabled={shownPage === 0} onClick={() => setPage(0)}>«</button>
          <button disabled={shownPage === 0} onClick={() => setPage(shownPage - 1)}>‹</button>
          <span style={{ opacity: 0.8 }}>
            page <b>{shownPage + 1}</b> / {pages.toLocaleString()} · {smallTable
              ? <>rows {(pageStart + 1).toLocaleString()}–{(pageStart + (rows?.length ?? 0)).toLocaleString()}</>
              : <>bytes {offsetStart.toLocaleString()}–{offsetEnd.toLocaleString()} / {total.toLocaleString()}</>}
          </span>
          <button disabled={shownPage === pages - 1} onClick={() => setPage(shownPage + 1)}>›</button>
          <button disabled={shownPage === pages - 1} onClick={() => setPage(pages - 1)}>»</button>
        </div>
      )}
      <div ref={pins.boxRef} style={{ overflowX: 'auto', maxHeight: viewerHeight('70vh'), overflowY: 'auto', isolation: 'isolate', border: '1px solid rgba(127,127,127,0.3)', borderRadius: 4 }}>
        <table style={{ borderCollapse: 'collapse', fontSize: '0.82em', fontFamily: 'ui-monospace, monospace' }}>
          <thead>
            {/* `Canvas` (the UA document background) rather than a
                hardcoded dark fallback, which rendered a black bar in a
                light-themed host that didn't define `--bg`. */}
            <tr style={{ position: 'sticky', top: 0, zIndex: 2, background: 'Canvas' }}>
              {columns.map(c => {
                const st = colStyles.get(c.name)
                // Sort control absent, not disabled, above the threshold.
                const defaultNode = smallTable
                  ? (
                    <span
                      role="button"
                      tabIndex={0}
                      onClick={() => sort.toggle(c.name)}
                      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); sort.toggle(c.name) } }}
                      style={{ cursor: 'pointer', userSelect: 'none' }}
                    >
                      {/* Inside the button: an app's tooltip may replace its key handler. */}
                      <Tip content={`Sort by ${c.name}`}>
                        <span>
                          {c.name}
                          <span style={{ opacity: sort.column === c.name ? 0.8 : 0.3, marginLeft: '0.3em', fontSize: '0.85em' }}>
                            {sortGlyph(c.name, sort)}
                          </span>
                        </span>
                      </Tip>
                    </span>
                  )
                  : c.name
                return (
                  <th key={c.name} style={pins.style(c.name, 'head', { ...(st?.header ?? TH_STYLE), whiteSpace: 'nowrap', ...(resizableColumns ? { position: 'relative' } : {}), ...cw.styleFor(c.name) })} className={st?.headerClass}>
                    {renderHeader ? renderHeader({ column: c, path, defaultNode }) : defaultNode}
                    <PathNote note={pathNotes?.get(c.name)} onSort={smallTable ? () => sort.toggle(c.name) : undefined} />
                    {resizableColumns && <ColumnResizeHandle col={c.name} widths={cw} />}
                  </th>
                )
              })}
            </tr>
          </thead>
          <TableRows
            rows={rowObjs}
            columns={columns}
            path={path}
            colStyles={colStyles}
            widthStyle={cw.styleFor}
            cellStyle={(c, base) => pins.style(c, 'cell', base)}
            el={el}
            {...(ditto ? { ditto } : {})}
            {...(paths ? { paths } : {})}
            {...(groups ? { groups } : {})}
            {...(usePersistedState ? { usePersistedState } : {})}
            {...(renderCell ? { renderCell } : {})}
            defaultNode={csvCell}
            fractionDigits={c => fractions.get(c.name)}
            rowIndex={i => pageStart + i}
            rowStyle={ROW_STYLE}
            {...(onCellHover ? { onCellHover } : {})}
          >
            {rows === null && (
              <tr><td colSpan={columns.length} style={{ padding: '0.5em', opacity: 0.6 }}>loading…</td></tr>
            )}
          </TableRows>
        </table>
      </div>
    </>
  )
}

/** Default export so the viewer registry can `load: () => import(…)`
 *  without an unwrapping step. The named export stays for consumers
 *  wiring it through the `*Renderer` props. */
export default CsvViewer
