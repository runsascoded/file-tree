import { Fragment, memo, useEffect, useId, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import type { Entry, Store } from '../types'
import type { TreeSource } from '../renderers/treeSource'
import { breakable } from './breakable'
import { fmtSize } from './fmt'
import type { MarkdownRenderer } from './FileTree'
import { markdownCtx } from './markdownLinks'
import { makeMatcher } from './match'
import { parseOpen, toggleOpen } from './openRows'
import { basename, keyToSplat } from './parsePath'
import { pickReadme } from './readme'
import { ReadmePanel, type ReadmePosition } from './ReadmePanel'
import { defaultUseState, type PersistedState } from './persistedState'
import { useRowCounts, type RowCounter } from './rowCounts'
import { Tip } from './tooltip'
import { PREVIEW_HEIGHT } from './viewerHeight'

/** Columns rendered by the default `<DirListing>` table. `rows` shows only
 *  when some entry has a count, or might get one from `countRows`. */
export type CellColumn = 'name' | 'rows' | 'size' | 'modified'

export interface CellCtx {
  /** The listing entry this row is for. In the `rows` column, a count read
   *  by `countRows` is filled in as `entry.rows`. */
  entry: Entry
  column: CellColumn
  /** Store-relative prefix of the directory being listed. */
  prefix: string
  /** Route this row links to (`routeBase` + splat). */
  href: string
  /** What `<DirListing>` would have rendered for this cell. Decorating
   *  callers wrap it; overriding callers ignore it. */
  defaultNode: ReactNode
}

/** Per-cell render hook. Called for every cell of every row; return
 *  `ctx.defaultNode` for the cells you don't care about:
 *
 *    renderCell={({ entry, column, defaultNode }) =>
 *      column === 'name' && isDevice(entry.key)
 *        ? <>{defaultNode} <em>{deviceName(entry.key)}</em></>
 *        : defaultNode}
 *
 *  Deliberately unopinionated about placement/styling — the library
 *  hands back the node it would have rendered and gets out of the way. */
export type CellRenderer = (ctx: CellCtx) => ReactNode

export interface DirListingProps {
  store: Store
  /** Store-relative prefix (incl. trailing slash). */
  prefix: string
  /** Route base for sub-links. E.g. `/files`. */
  routeBase: string
  /** Optional root prefix for splat conversion (matches `<FileTree rootPrefix>`). */
  rootPrefix?: string
  /** Optional filter string (controlled). If omitted, an internal text input
   *  is rendered. */
  q?: string
  setQ?: (q: string) => void
  /** Placeholder for the internal filter input. Default `"filter"`. */
  filterPlaceholder?: string
  /** Persisted-state hook for the internal filter `q`. Default is
   *  `useState` (in-memory). Pass `useUrlPersistedState` (from
   *  `@rdub/file-tree/url-state`) to bind `q` to `?q=…`. Ignored when
   *  the caller controls `q`/`setQ` directly. */
  usePersistedState?: PersistedState
  /** When set + a README is in the listing (`README.md`, `.markdown`,
   *  `.rst`, `.txt` or bare `README`, case-insensitive), it's fetched and
   *  rendered with the table: markdown via this fn, the rest as text. */
  markdownRenderer?: MarkdownRenderer
  /** Where the README goes: after the table, or before it, for directories
   *  whose README says what the files are. Default `'below'`. */
  readmePosition?: ReadmePosition
  /** Fill the `rows` column for files whose store doesn't give
   *  `Entry.rows`, by looking into each (see `RowCounter`). Off by default:
   *  it's a request or two per file scrolled to. */
  countRows?: RowCounter
  /** Which files can be expanded in place, to a preview below their row:
   *  all, or those this returns `true` for. Needs `renderPreview`. Which are
   *  open persists as `?open=`, given `usePersistedState`. */
  expandable?: boolean | ((entry: Entry) => boolean)
  /** An expanded row's contents. `<FileTree>` renders the file's own viewer. */
  renderPreview?: (entry: Entry) => ReactNode
  /** Optional per-cell render hook (see `CellRenderer`). */
  renderCell?: CellRenderer
  /** When set, directory rows show their *recursive* size (instead of
   *  `—`): the listing calls `treeSource.children(prefix)` once and reads
   *  each child directory's rollup. A `TreeTooLargeError` (or any
   *  failure) is swallowed — the `—` stays, so an oversized tree degrades
   *  to today's behaviour rather than erroring. File sizes still come
   *  from the store's own listing. */
  treeSource?: TreeSource
  /** Cross-highlight ("scrub") callback: fired with a row's tree-relative
   *  path (no trailing slash) on hover-in, `null` on hover-out. `<FileTree>`
   *  wires this in split view so hovering a row can emphasize the matching
   *  treemap tile. Optional — omitted outside split view. */
  onHoverPath?: (path: string | null) => void
  /** The path to highlight (from the shared scrub state): the row whose
   *  tree-relative path equals this gets an emphasized background. `null`
   *  for none. Optional. */
  highlightedPath?: string | null
  /** The persistently-selected path (a pinned file tile in the split
   *  map): its row gets a distinct, persistent background. `null` for
   *  none. A hover (`highlightedPath`) takes visual priority. Optional. */
  selectedPath?: string | null
}

/** Recursive directory sizes for the current level, keyed by store key.
 *  `null` while loading or unavailable — callers fall back to `—`.
 *
 *  A `treeSource`'s node paths are relative to *its* root, which is
 *  expected to equal the `<FileTree rootPrefix>` (so they live in the
 *  same splat space `keyToSplat` produces). We ask it for the current
 *  level's children by that relative path, then re-key each child's
 *  rollup by store key for the listing to look up. */
function useDirSizes(
  treeSource: TreeSource | undefined,
  prefix: string,
  rootPrefix: string,
): Map<string, number> | null {
  const [sizes, setSizes] = useState<Map<string, number> | null>(null)
  useEffect(() => {
    setSizes(null)
    if (!treeSource) return
    let cancelled = false
    const treePath = keyToSplat(prefix, rootPrefix).replace(/\/+$/, '')
    treeSource.children({ path: treePath }).then(
      level => {
        if (cancelled) return
        const m = new Map<string, number>()
        for (const c of level.children) {
          if (c.kind === 'dir' && c.size != null) m.set(`${prefix}${c.name}/`, c.size)
        }
        setSizes(m)
      },
      () => { if (!cancelled) setSizes(null) },
    )
    return () => { cancelled = true }
  }, [treeSource, prefix, rootPrefix])
  return sizes
}

/** A directory row's size cell: its recursive rollup when the tree
 *  source has answered, `—` otherwise (no source, still loading, or the
 *  tree was too large to walk). */
function dirSize(sizes: Map<string, number> | null, key: string): ReactNode {
  const s = sizes?.get(key)
  return s == null ? '—' : fmtSize(s)
}

/** Does a scrub path (a hovered/selected tile, tree-relative, no trailing
 *  slash) fall on a listing row? True when it *is* that row or lies under it,
 *  so hovering/selecting a nested tile lights the top-level row that contains
 *  it — a descendant has no row of its own in a one-level listing. The `+ '/'`
 *  guard keeps `samples` from matching a sibling row `samples-old`. */
export function scrubMatchesRow(scrub: string | null | undefined, rowPath: string): boolean {
  return scrub != null && (scrub === rowPath || scrub.startsWith(rowPath + '/'))
}

export function DirListing({ store, prefix, routeBase, rootPrefix = '', q: qExternal, setQ: setQExternal, filterPlaceholder = 'filter', usePersistedState, markdownRenderer, readmePosition = 'below', countRows, expandable = false, renderPreview, renderCell, treeSource, onHoverPath, highlightedPath, selectedPath }: DirListingProps) {
  const [entries, setEntries] = useState<Entry[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [cursor, setCursor] = useState<string | undefined>(undefined)
  // When uncontrolled, `usePersistedState` decides how `q` is stored:
  // default `useState` (in-memory), or `useUrlPersistedState` (URL)
  // when the consumer opts in via `<FileTree>`. Controlled callers
  // manage their own state.
  const use = usePersistedState ?? defaultUseState
  const [qInner, setQInner] = use<string>('q', '')
  const q = qExternal ?? qInner
  const setQ = setQExternal ?? setQInner
  const [openText, setOpenText] = use<string>('open', '')
  const open = useMemo(() => new Set(parseOpen(openText)), [openText])
  const previews = useId()

  // Reset both on every dir-nav, regardless of router strategy.
  // BrowserRouter consumers get this for free (Links carry no query, so
  // the new URL drops `?q=`), but HashRouter consumers (e.g. tomat)
  // navigate via `location.hash` only, so `?q=` in `location.search`
  // survives — and they land in the new dir with "no entries match
  // <stale-q>". The explicit reset covers both. (If `use-prms` later
  // gains a HashRouter-aware query strategy, this can go.)
  //
  // Not on mount: those are the URL's, from a link to this view.
  const lastPrefix = useRef(prefix)
  useEffect(() => {
    if (lastPrefix.current === prefix) return
    lastPrefix.current = prefix
    setQ('')
    setOpenText('')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefix])

  useEffect(() => {
    let cancelled = false
    setEntries(null); setError(null); setCursor(undefined)
    // Auto-follow cursors up to a safe cap. R2 (and S3-likes) page their
    // delimiter-grouped listing internally — a "dir" with 1440 child
    // objects still requires multiple LIST calls to exhaust. Most users
    // expect "all entries" when they navigate to a dir, so we follow
    // automatically. Stop at MAX_PAGES so a runaway prefix can't wedge
    // the UI; remaining cursor is exposed via the "load more" button.
    const MAX_PAGES = 20
    ;(async () => {
      try {
        const collected: Entry[] = []
        let cur: string | undefined = undefined
        for (let i = 0; i < MAX_PAGES; i++) {
          const r: { entries: Entry[]; cursor?: string } = await store.list(prefix, cur ? { cursor: cur } : undefined)
          if (cancelled) return
          collected.push(...r.entries)
          if (!r.cursor) { cur = undefined; break }
          cur = r.cursor
        }
        if (cancelled) return
        setEntries(collected)
        setCursor(cur)
      } catch (e) {
        if (cancelled) return
        setError(String(e))
      }
    })()
    return () => { cancelled = true }
  }, [store, prefix])

  async function loadMore() {
    if (!cursor) return
    const r = await store.list(prefix, { cursor })
    setEntries(prev => [...(prev ?? []), ...r.entries])
    setCursor(r.cursor)
  }

  const dirSizes = useDirSizes(treeSource, prefix, rootPrefix)
  const { rowsOf, countable, pending } = useRowCounts(store, countRows)

  const matcher = useMemo(() => makeMatcher(q), [q])
  const filtered = useMemo(() => {
    if (!entries) return null
    if (!q) return entries
    return entries.filter(e => matcher(basename(e.key)))
  }, [entries, q, matcher])

  if (error) return <div style={{ color: 'salmon' }}>error: {error}</div>
  if (!entries || !filtered) return <div style={{ opacity: 0.6 }}>loading {prefix}…</div>

  const filterUI = (
    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5em', marginBottom: '0.5em', fontSize: '0.9em' }}>
      <input
        type="search"
        value={q}
        onChange={e => setQ(e.target.value)}
        placeholder={filterPlaceholder}
        style={{
          padding: '0.3em 0.6em',
          borderRadius: 4,
          border: '1px solid rgba(127,127,127,0.4)',
          background: 'rgba(127,127,127,0.08)',
          color: 'inherit',
          fontFamily: 'ui-monospace, monospace',
          minWidth: '20em',
        }}
      />
      <span style={{ opacity: 0.6, fontVariantNumeric: 'tabular-nums' }}>
        {q ? <>{filtered.length} / {entries.length}</> : <>{entries.length} entries</>}
      </span>
      {q && (
        <button onClick={() => setQ('')} style={{ fontSize: '0.85em', padding: '0.2em 0.6em' }}>clear</button>
      )}
    </div>
  )

  const baseTrimmed = routeBase.replace(/\/+$/, '')
  const hrefOf = (e: Entry) => `${baseTrimmed}/${keyToSplat(e.key, rootPrefix)}`
  const cell = (entry: Entry, column: CellColumn, defaultNode: ReactNode) =>
    renderCell ? renderCell({ entry, column, prefix, href: hrefOf(entry), defaultNode }) : defaultNode
  const modified = (e: Entry) => cell(e, 'modified', e.lastModified?.slice(0, 10) ?? '')
  // Many stores have no mtimes (a manifest, a plain HTTP index), and an
  // empty column still takes its width from the names. Judged over the
  // whole listing, so filtering doesn't add or drop it.
  const showModified = entries.some(e => {
    if (e.lastModified) return true
    const node = modified(e)
    return node !== null && node !== undefined && node !== '' && typeof node !== 'boolean'
  })
  const showRows = entries.some(countable)
  const rows = (e: Entry) => {
    const n = rowsOf(e)
    return n === undefined ? cell(e, 'rows', pending(e)) : cell({ ...e, rows: n }, 'rows', n.toLocaleString())
  }
  const expands = (e: Entry) => !e.isDir && !!renderPreview && (typeof expandable === 'function' ? expandable(e) : expandable)
  // A leading column holds each row's marker: 📁 for a dir, the preview
  // toggle for an expandable file. Out of the name cell, the names line up
  // (dirs and files alike) and keep that width for themselves.
  const showLead = entries.some(e => e.isDir || expands(e))
  const columnCount = 2 + [showLead, showRows, showModified].filter(Boolean).length

  const table = filtered.length === 0
    ? (
      <div style={{ opacity: 0.6 }}>
        {q ? <>no entries match <code>{q}</code></> : <>empty: <code>{prefix}</code></>}
      </div>
    )
    : (
      <table style={{ borderCollapse: 'collapse', width: '100%' }}>
        <thead>
          <tr style={{ textAlign: 'left', opacity: 0.7 }}>
            {showLead && <td style={{ padding: 0, width: 0 }} />}
            <th style={{ padding: '0.2em 0.6em 0.2em 0', fontWeight: 400 }}>name</th>
            {showRows && <th style={{ padding: '0.2em 0.6em', fontWeight: 400, textAlign: 'right' }}>rows</th>}
            <th style={{ padding: '0.2em 0.6em', fontWeight: 400, textAlign: 'right' }}>size</th>
            {showModified && <th style={{ padding: '0.2em 0', fontWeight: 400, textAlign: 'right' }}>modified</th>}
          </tr>
        </thead>
        <tbody>
          {filtered.map((e, i) => {
            const name = basename(e.key)
            const rowPath = keyToSplat(e.key, rootPrefix).replace(/\/+$/, '')
            const canOpen = expands(e)
            const isOpen = canOpen && open.has(name)
            const previewId = `${previews}${i}`
            return (
              <Fragment key={e.key}>
                <tr
                  onMouseEnter={onHoverPath ? () => onHoverPath(rowPath) : undefined}
                  onMouseLeave={onHoverPath ? () => onHoverPath(null) : undefined}
                  style={{
                    borderTop: '1px solid rgba(127,127,127,0.2)',
                    background: scrubMatchesRow(highlightedPath, rowPath) ? 'rgba(127,127,127,0.16)'
                      : scrubMatchesRow(selectedPath, rowPath) ? 'rgba(74,158,255,0.18)'
                        : undefined,
                  }}
                >
                  {showLead && (
                    <td style={e.isDir ? LEAD_DIR : { padding: 0 }}>
                      {e.isDir && (
                        // A second, mouse-only way into the dir: the name link
                        // is the one in the tab order and the a11y tree.
                        <Link to={hrefOf(e)} tabIndex={-1} aria-hidden style={FOLDER}>📁</Link>
                      )}
                      {canOpen && (
                        <Tip content={isOpen ? 'Hide preview' : 'Preview'}>
                          <button
                            type="button"
                            aria-expanded={isOpen}
                            {...(isOpen ? { 'aria-controls': previewId } : {})}
                            aria-label={`Preview ${name}`}
                            onClick={() => setOpenText(toggleOpen(openText, name))}
                            style={DISCLOSURE}
                          >
                            {isOpen ? '▾' : '▸'}
                          </button>
                        </Tip>
                      )}
                    </td>
                  )}
                  <td style={{ padding: '0.3em 0.6em 0.3em 0', fontFamily: 'ui-monospace, monospace' }}>
                    {cell(e, 'name', (
                      <Link to={hrefOf(e)}>
                        {breakable(name)}{e.isDir ? '/' : ''}
                      </Link>
                    ))}
                  </td>
                  {showRows && (
                    <td style={{ padding: '0.3em 0.6em', textAlign: 'right', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
                      {rows(e)}
                    </td>
                  )}
                  <td style={{ padding: '0.3em 0.6em', textAlign: 'right', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums', opacity: e.isDir && !dirSizes?.has(e.key) ? 0.4 : 1 }}>
                    {cell(e, 'size', e.isDir ? dirSize(dirSizes, e.key) : fmtSize(e.size))}
                  </td>
                  {showModified && (
                    <td style={{ padding: '0.3em 0', textAlign: 'right', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums', opacity: 0.6, fontSize: '0.9em' }}>
                      {modified(e)}
                    </td>
                  )}
                </tr>
                {canOpen && renderPreview && (
                  <PreviewRow id={previewId} entry={e} open={isOpen} colSpan={columnCount} render={renderPreview} />
                )}
              </Fragment>
            )
          })}
        </tbody>
      </table>
    )
  const readme = markdownRenderer && (
    <DefaultReadme key="readme" store={store} prefix={prefix} entries={entries} markdownRenderer={markdownRenderer} position={readmePosition} routeBase={routeBase} rootPrefix={rootPrefix} />
  )
  return (
    <>
      {readmePosition === 'above' && readme}
      {filterUI}
      {table}
      {cursor && (
        <button onClick={loadMore} style={{ marginTop: '0.5em' }}>load more</button>
      )}
      {readmePosition === 'below' && readme}
    </>
  )
}

const DISCLOSURE: CSSProperties = {
  font: 'inherit', fontSize: '1.3em', lineHeight: 1, color: 'inherit', background: 'none', border: 0, borderRadius: 3,
  cursor: 'pointer', opacity: 0.7, width: '1.4em', height: '1.4em', padding: 0,
}
/** A dir's marker cell: top-aligned with the name's first line (the name
 *  cell wraps tall on narrow screens), at the name cell's top padding. */
const LEAD_DIR: CSSProperties = { padding: '0.3em 0 0', verticalAlign: 'top', textAlign: 'center' }
/** As wide as the `DISCLOSURE` button (1.4em at 1.3×), so 📁s and ▸s share
 *  one column width. */
const FOLDER: CSSProperties = { display: 'inline-block', width: '1.82em', opacity: 0.6, textDecoration: 'none' }

/** A file's preview, below its row. Mounted when first opened, then kept
 *  (hidden) while closed, so reopening it finds it as it was. Memoized: the
 *  listing renders on every hover in split view, and the previews needn't. */
const PreviewRow = memo(function PreviewRow({ id, entry, open, colSpan, render }: {
  id: string
  entry: Entry
  open: boolean
  colSpan: number
  render: (entry: Entry) => ReactNode
}) {
  const [opened, setOpened] = useState(open)
  if (open && !opened) setOpened(true)
  if (!opened) return null
  return (
    <tr id={id} hidden={!open} data-preview={entry.key}>
      <td colSpan={colSpan} style={{ padding: 0 }}>
        {/* Containment: a wide table in here scrolls in its own box, rather
            than widening the listing. */}
        <div
          style={{
            contain: 'inline-size', margin: '0.2em 0 1em 0.8em', padding: '0.2em 0 0.2em 0.9em',
            borderLeft: '2px solid rgba(127,127,127,0.3)', '--ft-viewer-height': PREVIEW_HEIGHT,
          } as CSSProperties}
        >
          {render(entry)}
        </div>
      </td>
    </tr>
  )
})

/** Find the directory's README (see `pickReadme`: `README.md`, `.rst`,
 *  `.txt`, bare `README`, …) and render it with the listing. Renders
 *  nothing when no README is present or the fetch fails (404/network), so
 *  the dir UI stays clean. */
function DefaultReadme({ store, prefix, entries, markdownRenderer, position, routeBase, rootPrefix }: { store: Store; prefix: string; entries: Entry[]; markdownRenderer: MarkdownRenderer; position: ReadmePosition; routeBase: string; rootPrefix: string }) {
  const navigate = useNavigate()
  const key = pickReadme(entries.filter(e => !e.isDir).map(e => e.key), prefix)
  const [text, setText] = useState<string | null>(null)
  useEffect(() => {
    setText(null)
    if (!key) return
    let cancelled = false
    store.get(key).then(r => {
      if (cancelled) return
      setText(new TextDecoder().decode(r.bytes))
    }).catch(() => { /* swallow — README is best-effort */ })
    return () => { cancelled = true }
  }, [store, key])
  if (!key || text == null) return null
  return (
    <ReadmePanel
      name={key}
      text={text}
      markdownRenderer={markdownRenderer}
      position={position}
      ctx={markdownCtx(key, { store, routeBase, rootPrefix, navigate })}
    />
  )
}
