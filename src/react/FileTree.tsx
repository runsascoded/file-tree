/** `<FileTree>` — top-level browser component.
 *
 * Drop into a route. Reads the URL splat after `routeBase` and dispatches
 * to the appropriate view (dir listing, text preview, etc.) using the
 * provided `Store`.
 *
 * Usage:
 *   <Route path="/files/*" element={
 *     <FileTree store={store} routeBase="/files" />
 *   } />
 */
import { cloneElement, isValidElement, useEffect, useMemo, useState, type ComponentProps, type ComponentType, type ReactElement, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { markdownCtx, type MarkdownCtx } from './markdownLinks'
import type { Entry, Store } from '../types'
import type { Snapshot, TreeDiffNode, TreeSource } from '../renderers/treeSource'
import { DiffList } from './DiffList'
import { fmtSize } from './fmt'
import { Breadcrumb, type Crumb, type CrumbRenderer } from './Breadcrumb'
import { DirListing, type CellRenderer } from './DirListing'
import { MediaViewer } from './MediaViewer'
import { PdfViewer } from './PdfViewer'
import type { ReadmePosition } from './ReadmePanel'
import type { RowCounter } from './rowCounts'
import { TextViewer } from './TextViewer'
import { ZipEntryList } from './ZipEntryList'
import { ZipEntryPreview } from './ZipEntryPreview'
import { type Parsed, parsePath, parseFileKey, basename, keyToSplat, extOf, CODE_LANG, JSONL, TEXTY } from './parsePath'
import { BinaryView } from './BinaryView'
import { TarEntryList } from './TarEntryList'
import { CompressedView, TarMember } from './VirtualFile'
import { defaultUseState, type PersistedState } from './persistedState'
import { Tip, TooltipProvider, type TooltipComponent } from './tooltip'
import { findViewer, RegistryViewer, type ViewerEntry, type ViewerProps } from './viewers'
import { viewerHeight } from './viewerHeight'

export type { PersistedState } from './persistedState'

/** Optional renderer that converts a markdown source string into a
 *  React node. Pluggable so the lib doesn't bundle a markdown library;
 *  consumers wire `react-markdown` (or any equivalent). When provided,
 *  `<TextViewer>` uses it for `.md`/`.markdown` files and
 *  `<DirListing>` uses it for default-README rendering below the
 *  directory table.
 *
 *  `ctx` (absent outside a tree, e.g. a zip entry) resolves relative links
 *  and images against the file's place in the tree; see `MarkdownCtx`.
 *  `renderMarkdown` applies it; a custom renderer may ignore it. */
export type MarkdownRenderer = (source: string, ctx?: MarkdownCtx) => ReactNode

/** Optional component that renders a Parquet (`.parquet` / `.pqt`)
 *  file. Pluggable so the lib doesn't bundle `hyparquet` (or any
 *  equivalent). When provided, parquet paths render via this component
 *  instead of a "not supported" placeholder.
 *
 *  Recommended implementation: use `asyncBufferFromStore(store, path)`
 *  (exported from this module) to feed `hyparquet`'s `parquetMetadataAsync`
 *  + `parquetRead`. See `src/renderers/parquet.tsx` for a reference impl.
 *
 *  `usePersistedState` is injected by `<FileTree>` and threads its
 *  `usePersistedState` prop down — use it for any state the renderer
 *  wants to persist (e.g. `?page=N`). Renderers that don't care
 *  ignore the prop; likewise the `parquetOptions` spread onto every
 *  renderer, which a custom one is free to ignore. */
export interface ParquetRendererProps extends ViewerProps {}
export type ParquetRenderer = ComponentType<ParquetRendererProps>

/** Optional component that renders a `TreeSource` as a treemap.
 *  Pluggable so the lib doesn't bundle `@open-athena/treemap` (an optional
 *  peer): `<TreeMapView>` from `@rdub/file-tree/renderers/treemap` is
 *  the reference impl. When provided *and* a `treeSource` is set, the
 *  directory view gains a list / map / split toggle; `path` is the
 *  current dir (tree-relative splat) so the map opens where the browser
 *  is. `height` lets the split view render a shorter map beneath the
 *  listing (the reference impl defaults to `70vh`). `highlightedPath` is
 *  the split view's cross-highlight ("scrub") input: the tree-relative
 *  path (no trailing slash) of the listing row under the cursor, so the
 *  map can emphasize the matching tile. `null` when nothing is hovered.
 *  `selectedPath` + `onSelectPath` are the persistent (click-to-pin)
 *  companion: the reference map toggles selection when a *file* tile is
 *  clicked (dir tiles still drill), emphasizing it more strongly than a
 *  hover, so the split listing can keep that row lit. */
export interface TreemapRendererProps {
  source: TreeSource
  path?: string
  rootLabel?: string
  height?: number | string
  highlightedPath?: string | null
  selectedPath?: string | null
  onSelectPath?: (path: string | null) => void
  /** Navigate the browser to a directory tile's tree-relative path — the
   *  reference map calls this when a *dir* tile is clicked, so drilling the
   *  map moves the URL (and with it the listing, breadcrumb, and the map's
   *  own root) in lockstep rather than drilling the map alone. */
  onNavigate?: (path: string) => void
  /** The reverse brush edge (map → listing): the tree-relative path of the
   *  tile under the cursor, `null` when the cursor leaves the map. The split
   *  view wires it to the same hover state the listing drives, so hovering a
   *  tile lights its row just as hovering a row lights its tile. */
  onHoverPath?: (path: string | null) => void
}
export type TreemapRenderer = ComponentType<TreemapRendererProps>

/** Optional component that draws a diff of two snapshots of a `TreeSource`
 *  as a map. `<DiffMapView>` from `@rdub/file-tree/renderers/diffTreemap`
 *  is the reference impl (`@open-athena/treemap`'s `<DiffTreemap>`); lazy-load
 *  it, as for `TreemapRenderer`. Shown above the compare table in Compare
 *  mode, which a source with `capabilities.diff` and two or more snapshots
 *  gets with or without it. */
export interface DiffRendererProps {
  source: TreeSource
  /** Snapshot ids: compare `a` (before) to `b` (after). */
  a: string
  b: string
  /** The compared dir, tree-relative (`''` for the root). */
  path?: string
  rootLabel?: string
  height?: number | string
  /** Navigate the browser to a dir cell's tree-relative path, staying in
   *  Compare mode. */
  onNavigate?: (path: string) => void
}
export type DiffRenderer = ComponentType<DiffRendererProps>

/** Whatever `R` accepts *beyond* the three props `<FileTree>` supplies
 *  itself — i.e. exactly what's left to configure. Collapses to `never`
 *  for a renderer that takes nothing extra, so handing options to one
 *  that can't use them is a compile error rather than a bag of unknown
 *  props spread onto someone's component. */
export type ParquetOptionsOf<R extends ParquetRenderer> =
  keyof Omit<ComponentProps<R>, keyof ParquetRendererProps> extends never
    ? never
    : Omit<ComponentProps<R>, keyof ParquetRendererProps>

export interface FileTreeProps<R extends ParquetRenderer = ParquetRenderer> {
  store: Store
  /** Path the browser is mounted under, e.g. `/files`. */
  routeBase: string
  /** Optional store-key prefix prepended to the URL splat (e.g. `'raw/'`).
   *  Use this when the route exposes only a sub-tree of the store. */
  rootPrefix?: string
  /** Additional file extensions to render as text. */
  extraTexty?: string[]
  /** Optional title to show above the breadcrumb (text, or e.g. a logo). */
  title?: ReactNode
  /** Make `title` a link (inherits color, underlines on hover) — typically
   *  the host site's root, or the same `href` as `home`. */
  titleHref?: string
  /** Link back to the site this tree is mounted in, rendered as the first
   *  breadcrumb segment before the root: `Site / root / dir / file`. A plain
   *  `<a href>` (it usually leaves `routeBase`), styled like the other
   *  crumbs. `renderCrumb` sees it with `crumb.kind === 'home'`. */
  home?: { href: string; label: ReactNode }
  /** Optional className for the outer wrapper. */
  className?: string
  /** Optional inline style for the outer wrapper. */
  style?: React.CSSProperties
  /** Optional markdown renderer (see `MarkdownRenderer`). When set, `.md`
   *  files render as rich markdown (instead of plaintext `<pre>`) and a
   *  directory's or archive's README (`README.md`, `.rst`, `.txt`, bare
   *  `README`, …; see `pickReadme`) is rendered with its listing. */
  markdownRenderer?: MarkdownRenderer
  /** Put that README `'below'` the listing (the default) or `'above'` it,
   *  for trees whose READMEs say what the files are. */
  readmePosition?: ReadmePosition
  /** Show how many rows each table file holds, in listings, for stores that
   *  don't give `Entry.rows` themselves: `parquetRows` from
   *  `@rdub/file-tree/renderers/parquetRows` reads parquet footers. Off by
   *  default, since it's a request or two per file scrolled to. */
  countRows?: RowCounter
  /** Let files expand in place, to a short preview below their listing row
   *  (the same viewer their own page has): all files, or those this returns
   *  `true` for. Which are open persists as `?open=`; a preview's own page,
   *  sort and filter don't, since several can be open at once. */
  expandable?: boolean | ((entry: Entry) => boolean)
  /** Optional parquet renderer (see `ParquetRenderer`). When set,
   *  `.parquet`/`.pqt` paths render via this component (typically a
   *  hyparquet-backed table). */
  parquetRenderer?: R
  /** Options forwarded to `parquetRenderer`, so customizing a cell
   *  doesn't require wrapping the viewer in a component of your own.
   *
   *  Prefer this over `makeParquetViewer` when a hook must close over
   *  something that changes — a format toggle, or a lookup fetched
   *  separately from the file. The renderer type stays stable across
   *  renders, so the table isn't remounted, whereas calling the factory
   *  inside render mints a new component type each pass. Styling that
   *  CSS can own (color, alignment, theme) belongs in CSS, not here.
   *  Options baked in by `makeParquetViewer` win over these. */
  parquetOptions?: ParquetOptionsOf<R>
  /** Optional recursive-size source for the directory listing. When set,
   *  directory rows show their *recursive* size (from a scan) instead of
   *  `—`. Root it at the same `rootPrefix` the tree is mounted under, so
   *  its node paths line up with the browser's splat space.
   *
   *  `walkTreeSource(store)` (from `@rdub/file-tree/renderers/walkTreeSource`)
   *  is the zero-infrastructure default — it walks the store live and is
   *  right for small/medium trees; large trees want a snapshot-backed
   *  source. See `specs/tree-sources-and-treemap.md`. */
  treeSource?: TreeSource
  /** Optional treemap renderer (see `TreemapRenderer`). When set
   *  alongside `treeSource`, the directory view gains a list↔map toggle
   *  and can render the current subtree as a treemap. Pluggable so the
   *  lib doesn't bundle `@open-athena/treemap`; wire `<TreeMapView>` from
   *  `@rdub/file-tree/renderers/treemap` (lazy-loaded). */
  treemapRenderer?: TreemapRenderer
  /** Optional diff map (see `DiffRenderer`), for Compare mode: a
   *  `treeSource` with `capabilities.diff` and two or more snapshots gets a
   *  Compare button beside list / map / split, which compares two picked
   *  snapshots of the current dir in a table, and with this, a map above it. */
  diffRenderer?: DiffRenderer
  /** Viewer registry — an ordered list of `{ id, match, load, options }`,
   *  consulted for every file before the built-in renderers, so a
   *  consumer can add formats (or override one) without the library
   *  knowing about them.
   *
   *  `load` is a dynamic import, so each viewer lands in its own chunk
   *  and a page only downloads the formats it opens — unlike the
   *  `*Renderer` props above, which are eagerly imported.
   *
   *  Define the array at module scope (or memoize it): entries are
   *  matched in order and resolved by `id`, but re-creating the array
   *  every render still re-runs `match` on every render. */
  viewers?: readonly ViewerEntry<never>[]
  /** Optional JSON renderer. When set, `.json` files render via this fn
   *  (typically a collapsible tree) instead of plaintext `<pre>`. The
   *  second arg is the resolved `usePersistedState` hook (forward it
   *  if you want URL-state for the JSON viewer's search / jq inputs;
   *  otherwise ignore). */
  jsonRenderer?: (source: string, usePersistedState?: PersistedState) => ReactNode
  /** Optional CSV/TSV renderer. When set, `.csv` and `.tsv` paths
   *  render via this component (typically a range-paginated sticky-
   *  header table) instead of plaintext `<pre>`. */
  csvRenderer?: ComponentType<ViewerProps & { delimiter: string }>
  /** Optional JSONL renderer. When set, `.jsonl` / `.ndjson` paths
   *  (including `.jsonl.gz` and members of a tarball) render via this
   *  component (typically one record per table row, as `JsonlViewer`
   *  from `@rdub/file-tree/renderers/jsonl`) instead of plaintext. */
  jsonlRenderer?: ComponentType<ViewerProps>
  /** Optional notebook renderer. When set, `.ipynb` paths render via
   *  this component (typically a cell-by-cell view with rendered
   *  markdown cells + code outputs). */
  notebookRenderer?: ComponentType<ViewerProps>
  /** Optional PDF renderer. When set, `.pdf` paths render via this
   *  component (e.g. `PdfJsViewer` from `renderers/pdf`, which works on
   *  phones and links to pages) instead of the built-in `<PdfViewer>`,
   *  which embeds the file in a native `<iframe>` — the browser's own PDF
   *  chrome, no peer needed, desktop only. */
  pdfRenderer?: ComponentType<ViewerProps>
  /** Optional code-highlighting renderer. When set, TEXTY paths whose
   *  extension maps to a language in `CODE_LANG` (e.g. `.ts`, `.py`,
   *  `.go`) render via this fn (`(source, lang) => ReactNode`) instead
   *  of plaintext `<pre>`. */
  codeRenderer?: (source: string, lang: string) => ReactNode
  /** Optional per-viewer action factory. Called for every non-`dir`
   *  view; the returned node renders next to the download icon in the
   *  breadcrumb row. Use this for "open in SQL", "view raw", "share",
   *  etc. — actions specific to a consumer's surrounding app. */
  viewerActions?: (ctx: ViewerActionCtx) => ReactNode
  /** Optional per-cell render hook for the directory listing (see
   *  `CellRenderer`). Receives the node the listing would have rendered
   *  plus the row's entry/column, so consumers can decorate specific
   *  cells (e.g. append a human-readable name to a directory whose key
   *  encodes an ID) without reimplementing the default. */
  renderCell?: CellRenderer
  /** Optional per-crumb render hook for the breadcrumb (see
   *  `CrumbRenderer`) — same shape as `renderCell`, so the same
   *  decoration can be applied to path segments. */
  renderCrumb?: CrumbRenderer
  /** Placeholder for the directory-listing filter input. Default
   *  `"filter"`. Consumers can supply something more specific
   *  (e.g. `"filter (e.g. *.parquet)"` or project-specific nouns). */
  filterPlaceholder?: string
  /** Persisted-state hook. Default is in-memory `useState` (no URL
   *  state, lib's main entry doesn't import `use-prms`). Pass
   *  `useUrlPersistedState` from `@rdub/file-tree/url-state` to bind
   *  the dir-listing filter, parquet pagination, and JSON viewer
   *  search/jq inputs to URL query params. Bring-your-own (nuqs,
   *  custom `URLSearchParams` hook, etc.) by passing a function that
   *  matches the `PersistedState` signature. */
  usePersistedState?: PersistedState
  /** Tooltip for the tree's controls (the listing's preview toggle, sort
   *  and resize handles, the PDF toolbar, …), e.g. an app's floating-ui
   *  one; see `TooltipProps`. Default: the browser's `title`. Covers
   *  viewers from every `@rdub/file-tree/renderers/*` entry too. */
  tooltipRenderer?: TooltipComponent
}

export interface ViewerActionCtx {
  store: Store
  path: string
  kind: Parsed['kind']
  /** Set only when `kind` is `'zipEntry'` / `'tarEntry'`: the member name inside the archive. */
  entry?: string
}

export function FileTree<R extends ParquetRenderer = ParquetRenderer>({ store, routeBase, rootPrefix = '', extraTexty, title, titleHref, home, className, style, markdownRenderer, readmePosition, countRows, expandable, parquetRenderer, parquetOptions, viewers, jsonRenderer, jsonlRenderer, csvRenderer, notebookRenderer, pdfRenderer, codeRenderer, viewerActions, renderCell, renderCrumb, filterPlaceholder, usePersistedState, treeSource, treemapRenderer, diffRenderer, tooltipRenderer }: FileTreeProps<R>) {
  const location = useLocation()
  const baseRe = new RegExp(`^${routeBase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/?`)
  const splat = location.pathname.replace(baseRe, '')
  const parsed = useMemo(() => parsePath(splat, { rootPrefix, extraTexty }), [splat, rootPrefix, extraTexty])
  const texty = useMemo(() => extraTexty ? new Set([...TEXTY, ...extraTexty]) : TEXTY, [extraTexty])
  const crumbs = useMemo(() => {
    const tree = buildCrumbs(parsed, routeBase, rootPrefix, store.describe?.() ?? 'root')
    return home ? [{ label: home.label, to: home.href, kind: 'home' as const }, ...tree] : tree
  }, [parsed, routeBase, rootPrefix, home])
  // An archive member would point `getUrl` at the wrapping archive —
  // misleading. Suppress there; entry extraction is the consumer's concern.
  const downloadable = parsed.kind !== 'dir' && parsed.kind !== 'zipEntry' && parsed.kind !== 'tarEntry'
  const downloadName = downloadable ? basename(parsed.path) : ''
  const downloadHref = useDownloadHref(store, downloadable ? parsed.path : null)
  const ctx: ViewerActionCtx | null = parsed.kind === 'dir'
    ? null
    : {
        store,
        path: parsed.path,
        kind: parsed.kind,
        ...(parsed.kind === 'zipEntry' || parsed.kind === 'tarEntry' ? { entry: parsed.entry } : {}),
      }
  const actionsNode = ctx && viewerActions ? viewerActions(ctx) : null
  const right = (downloadHref || actionsNode)
    ? (
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.6em' }}>
        {actionsNode}
        {downloadHref && <DownloadIcon href={downloadHref} name={downloadName} />}
      </span>
    )
    : undefined

  return (
    <TooltipProvider value={tooltipRenderer}>
      <div className={className} style={style}>
        {title && (
          <h1 style={{ fontSize: '1.4em', margin: '0 0 0.3em' }}>
            {titleHref
              ? (
                  <a
                    href={titleHref}
                    style={{ color: 'inherit', textDecoration: 'none' }}
                    onMouseEnter={e => { e.currentTarget.style.textDecoration = 'underline' }}
                    onMouseLeave={e => { e.currentTarget.style.textDecoration = 'none' }}
                  >
                    {title}
                  </a>
                )
              : title}
          </h1>
        )}
        <Breadcrumb crumbs={crumbs} rightSlot={right} renderCrumb={renderCrumb} />
        <Body store={store} parsed={parsed} texty={texty} routeBase={routeBase} rootPrefix={rootPrefix} markdownRenderer={markdownRenderer} readmePosition={readmePosition} countRows={countRows} expandable={expandable} parquetRenderer={parquetRenderer} parquetOptions={parquetOptions} viewers={viewers} jsonRenderer={jsonRenderer} jsonlRenderer={jsonlRenderer} csvRenderer={csvRenderer} notebookRenderer={notebookRenderer} pdfRenderer={pdfRenderer} codeRenderer={codeRenderer} renderCell={renderCell} filterPlaceholder={filterPlaceholder} usePersistedState={usePersistedState} treeSource={treeSource} treemapRenderer={treemapRenderer} diffRenderer={diffRenderer} />
      </div>
    </TooltipProvider>
  )
}

interface BodyProps {
  store: Store
  parsed: Parsed
  texty: ReadonlySet<string>
  routeBase: string
  rootPrefix: string
  markdownRenderer?: MarkdownRenderer
  readmePosition?: ReadmePosition
  countRows?: RowCounter
  expandable?: boolean | ((entry: Entry) => boolean)
  /** This is a preview, in a listing row. */
  embedded?: boolean
  parquetRenderer?: ParquetRenderer
  parquetOptions?: Record<string, unknown>
  viewers?: readonly ViewerEntry<never>[]
  jsonRenderer?: (s: string, ups?: PersistedState) => ReactNode
  jsonlRenderer?: ComponentType<ViewerProps>
  csvRenderer?: ComponentType<ViewerProps & { delimiter: string }>
  notebookRenderer?: ComponentType<ViewerProps>
  pdfRenderer?: ComponentType<ViewerProps>
  codeRenderer?: (s: string, lang: string) => ReactNode
  renderCell?: CellRenderer
  filterPlaceholder?: string
  usePersistedState?: PersistedState
  treeSource?: TreeSource
  treemapRenderer?: TreemapRenderer
  diffRenderer?: DiffRenderer
}

function Body(props: BodyProps) {
  const { store, parsed, texty, routeBase, rootPrefix, markdownRenderer, readmePosition, countRows, expandable, embedded, parquetRenderer, parquetOptions, viewers, jsonRenderer, jsonlRenderer, csvRenderer, notebookRenderer, pdfRenderer, codeRenderer, renderCell, filterPlaceholder, usePersistedState, treeSource, treemapRenderer, diffRenderer } = props
  // Bytes that aren't an object in `store` (a decompressed file, an
  // archive member) render through this same dispatch, over a one-file
  // store holding them — so every viewer, registry entries included,
  // covers `foo.csv.gz` and `bundle.tgz!/data.parquet` too.
  const inner = (s: Store, key: string) => <Body {...props} store={s} parsed={parseFileKey(key, texty)} />
  const navigate = useNavigate()
  // Previews keep their page, sort and filter to themselves: several share
  // the listing's URL.
  const renderPreview = (entry: Entry) => <Body {...props} parsed={parseFileKey(entry.key, texty)} usePersistedState={undefined} embedded />
  // For views with no scroll box of their own, which a preview needs.
  const boxed = (view: ReactNode) => (embedded ? <div style={{ maxHeight: viewerHeight('none'), overflow: 'auto' }}>{view}</div> : view)
  // The registry wins over the built-ins: a consumer registering a
  // `.parquet` viewer means they want theirs, not the prop's. `dir` and
  // `zipEntry` are excluded — the first isn't a file, and the second is
  // a path *inside* one, which the container work will handle properly
  // (`specs/viewer-registry.md`).
  if (parsed.kind !== 'dir' && parsed.kind !== 'zipEntry' && parsed.kind !== 'tarEntry') {
    const entry = findViewer(viewers, parsed.path)
    if (entry) return <RegistryViewer entry={entry} store={store} path={parsed.path} usePersistedState={usePersistedState} embedded={embedded} />
  }

  switch (parsed.kind) {
    case 'dir': {
      const listing = <DirListing store={store} prefix={parsed.prefix} routeBase={routeBase} rootPrefix={rootPrefix} markdownRenderer={markdownRenderer} readmePosition={readmePosition} countRows={countRows} expandable={expandable} renderPreview={renderPreview} renderCell={renderCell} filterPlaceholder={filterPlaceholder} usePersistedState={usePersistedState} treeSource={treeSource} />
      if (!treeSource || (!treemapRenderer && !diffable(treeSource))) return listing
      return (
        <DirView
          treeSource={treeSource}
          {...(treemapRenderer ? { treemapRenderer } : {})}
          {...(diffRenderer ? { diffRenderer } : {})}
          prefix={parsed.prefix}
          routeBase={routeBase}
          rootPrefix={rootPrefix}
          rootLabel={store.describe?.() ?? 'root'}
          usePersistedState={usePersistedState}
          listing={listing}
        />
      )
    }
    case 'text': {
      const ext = extOf(parsed.path)
      const isMd = ext === 'md' || ext === 'markdown'
      const isJson = ext === 'json'
      const isCsv = ext === 'csv' || ext === 'tsv'
      const lang = CODE_LANG[ext]
      if (isCsv && csvRenderer) {
        const Component = csvRenderer
        return <Component store={store} path={parsed.path} embedded={embedded} delimiter={ext === 'tsv' ? '\t' : ','} usePersistedState={usePersistedState} />
      }
      if (JSONL.has(ext) && jsonlRenderer) {
        const Component = jsonlRenderer
        return <Component store={store} path={parsed.path} embedded={embedded} usePersistedState={usePersistedState} />
      }
      const text = (
        <TextViewer
          store={store}
          path={parsed.path}
          markdownRenderer={isMd && markdownRenderer ? s => markdownRenderer(s, markdownCtx(parsed.path, { store, routeBase, rootPrefix, navigate })) : undefined}
          jsonRenderer={isJson ? jsonRenderer : undefined}
          codeRenderer={!isMd && !isJson && lang ? codeRenderer : undefined}
          codeLang={lang}
          usePersistedState={usePersistedState}
        />
      )
      return isMd && markdownRenderer ? boxed(text) : text
    }
    case 'zip':
      return boxed(<ZipEntryList store={store} path={parsed.path} routeBase={routeBase} rootPrefix={rootPrefix} markdownRenderer={markdownRenderer} readmePosition={readmePosition} />)
    case 'zipEntry':
      return <ZipEntryPreview store={store} path={parsed.path} entry={parsed.entry} markdownRenderer={markdownRenderer} />
    case 'tar':
      return boxed(<TarEntryList store={store} path={parsed.path} codec={parsed.codec} routeBase={routeBase} rootPrefix={rootPrefix} markdownRenderer={markdownRenderer} readmePosition={readmePosition} />)
    case 'tarEntry':
      return <TarMember store={store} path={parsed.path} entry={parsed.entry} codec={parsed.codec} render={inner} />
    case 'compressed':
      return <CompressedView store={store} path={parsed.path} codec={parsed.codec} inner={parsed.inner} render={inner} />
    case 'parquet': {
      if (!parquetRenderer) return <UnsupportedView label="Parquet preview" />
      const Component = parquetRenderer
      return <Component store={store} path={parsed.path} embedded={embedded} usePersistedState={usePersistedState} {...parquetOptions} />
    }
    case 'notebook': {
      if (!notebookRenderer) return <UnsupportedView label="Notebook preview" />
      const Component = notebookRenderer
      return boxed(<Component store={store} path={parsed.path} embedded={embedded} usePersistedState={usePersistedState} />)
    }
    case 'image':
      return <MediaViewer store={store} path={parsed.path} kind="image" />
    case 'video':
      return <MediaViewer store={store} path={parsed.path} kind="video" />
    case 'audio':
      return <MediaViewer store={store} path={parsed.path} kind="audio" />
    case 'pdf': {
      if (pdfRenderer) {
        const Component = pdfRenderer
        return <Component store={store} path={parsed.path} embedded={embedded} usePersistedState={usePersistedState} />
      }
      return <PdfViewer store={store} path={parsed.path} />
    }
    case 'binary':
      return <BinaryView store={store} path={parsed.path} />
  }
}

/** A folder's view modes: `list` (the listing alone), `tree` (the map
 *  alone), `split` (listing above a shorter map, both off the one shared
 *  source), and `diff` (two snapshots compared). `tree`/`split` need a
 *  `treemapRenderer`; `diff` needs a source that can diff, with two or more
 *  snapshots. */
type DirViewMode = 'list' | 'tree' | 'split' | 'diff'

/** The source can compare snapshots: Compare mode is on offer (once
 *  `snapshots()` shows two or more). */
function diffable(source: TreeSource): boolean {
  return source.capabilities.diff && typeof source.diff === 'function' && typeof source.snapshots === 'function'
}

/** The source's snapshots, newest first, for the compare pickers: `null`
 *  while loading, `[]` when it can't diff (or listing them failed). */
function useSnapshots(source: TreeSource): readonly Snapshot[] | null {
  const [snaps, setSnaps] = useState<readonly Snapshot[] | null>(null)
  useEffect(() => {
    if (!diffable(source)) { setSnaps([]); return }
    let cancelled = false
    setSnaps(null)
    source.snapshots!().then(
      s => { if (!cancelled) setSnaps(s) },
      () => { if (!cancelled) setSnaps([]) },
    )
    return () => { cancelled = true }
  }, [source])
  return snaps
}

/** `?cmp=a..b` ↔ the two snapshot ids; `''` (the default) is the newest
 *  two, older first. An id that isn't in `snaps` falls back the same way. */
function pickPair(cmp: string, snaps: readonly Snapshot[]): [string, string] | null {
  if (snaps.length < 2) return null
  const ids = new Set(snaps.map(s => s.id))
  const [a, b] = cmp.split('..')
  return a && b && ids.has(a) && ids.has(b) ? [a, b] : [snaps[1]!.id, snaps[0]!.id]
}

/** The directory body when a `treeSource` is wired with a `treemapRenderer`,
 *  a diffable source, or both: a toggle over the modes on offer (see
 *  `DirViewMode`), all off the one shared source. `view` (and Compare's
 *  `cmp`) persist via the same `usePersistedState` the rest of the browser
 *  uses, so `useUrlPersistedState` puts them in `?view=split` /
 *  `?view=diff&cmp=11..12`. The listing is passed in already-built; the
 *  map's own drill state is cheap to rebuild on toggle, so each mode mounts
 *  only what it shows. */
function DirView({ treeSource, treemapRenderer: Map, diffRenderer: Diff, prefix, routeBase, rootPrefix, rootLabel, usePersistedState, listing }: {
  treeSource: TreeSource
  treemapRenderer?: TreemapRenderer
  diffRenderer?: DiffRenderer
  prefix: string
  routeBase: string
  rootPrefix: string
  rootLabel: string
  usePersistedState?: PersistedState
  listing: ReactNode
}) {
  const use = usePersistedState ?? defaultUseState
  const navigate = useNavigate()
  const fallback: DirViewMode = Map ? 'split' : 'list'
  const [stored, setView] = use('view', fallback as DirViewMode)
  const [cmp, setCmp] = use<string>('cmp', '')
  const snaps = useSnapshots(treeSource)
  const pair = snaps ? pickPair(cmp, snaps) : null
  const modes: DirViewMode[] = ['list', ...(Map ? ['tree', 'split'] as const : []), ...(pair ? ['diff'] as const : [])]
  // A stored `diff` holds while the snapshots load, rather than flashing the
  // fallback and back.
  const view: DirViewMode = modes.includes(stored) || (stored === 'diff' && snaps === null) ? stored : fallback
  const treePath = keyToSplat(prefix, rootPrefix).replace(/\/+$/, '')
  // Cross-highlight ("scrub") state, both tree-relative paths. `hovered`
  // is transient (a listing row under the cursor); `selected` is
  // persistent (a file tile clicked in the map). Both flow to the map
  // (emphasize that tile) and to the listing (light that row); neither is
  // persisted — `selected` resets when the viewed directory changes.
  const [hovered, setHovered] = useState<string | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  useEffect(() => { setSelected(null); setHovered(null) }, [treePath])
  // `onHover` (the map → listing reverse brush) is wired only in split view,
  // where a listing row is there to light up. In tree-only view the map keeps
  // its own built-in hover affordance; feeding hover back as `highlightedPath`
  // would just have a tile ring itself, doubling up.
  // A dir tile navigates the browser like a listing row would: `<baseTrimmed>/
  // <treePath>/` (trailing slash so `parsePath` reads it as a dir even when the
  // name looks like it has an extension). The URL change re-roots the map (its
  // `path` prop) and re-lists the table — one source of truth — and the
  // `[treePath]` effect above clears any stale pin.
  //
  // The link keeps this view's mode (and Compare's pair): URL state lives in
  // the query string, which a bare path would drop, landing a map or compare
  // drill back in the default mode. A `params`-bearing hook (`makeUrlPersistedState`)
  // writes them under its own keys; plain state survives the move as is.
  const baseTrimmed = routeBase.replace(/\/+$/, '')
  const carried = (): string => {
    const params = (use as { params?: (v: Record<string, string>) => URLSearchParams }).params
    if (typeof params !== 'function') return ''
    const keep: Record<string, string> = {}
    if (view !== fallback) keep.view = view
    if (view === 'diff' && cmp) keep.cmp = cmp
    const qs = params(keep).toString()
    return qs ? `?${qs}` : ''
  }
  const dirHref = (p: string) => `${baseTrimmed}/${p}/${carried()}`
  const navigateTo = (p: string) => navigate(dirHref(p))
  const map = (height?: string, onHover?: (p: string | null) => void) => Map &&
    <Map source={treeSource} path={treePath} rootLabel={rootLabel} height={height}
      highlightedPath={hovered} selectedPath={selected} onSelectPath={setSelected}
      onNavigate={navigateTo} onHoverPath={onHover} />
  // Inject scrub props into the already-built listing element (Body owns
  // its construction; only split view needs the wiring, so clone rather
  // than thread the props through every mode).
  const scrubListing = isValidElement(listing)
    ? cloneElement(
        listing as ReactElement<{ highlightedPath?: string | null; selectedPath?: string | null; onHoverPath?: (p: string | null) => void }>,
        { highlightedPath: hovered, selectedPath: selected, onHoverPath: setHovered },
      )
    : listing
  // Compare rows link a dir to its own compare view, a file (if it's still
  // there) to its page.
  const diffHref = (n: TreeDiffNode): string | null =>
    n.kind === 'dir' ? dirHref(n.path) : n.status === 'removed' ? null : `${baseTrimmed}/${n.path}`
  return (
    <div>
      {modes.length > 1 && <ViewToggle modes={modes} view={view} setView={setView} />}
      {view === 'tree' && map()}
      {view === 'list' && listing}
      {view === 'split' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1em' }}>
          {scrubListing}
          {map('45vh', setHovered)}
        </div>
      )}
      {view === 'diff' && (
        !snaps || !pair
          ? <div style={{ opacity: 0.7 }}>Loading snapshots…</div>
          : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1em' }}>
              <ComparePicker snaps={snaps} pair={pair} onPick={(a, b) => setCmp(a === snaps[1]!.id && b === snaps[0]!.id ? '' : `${a}..${b}`)} />
              {Diff && <Diff source={treeSource} a={pair[0]} b={pair[1]} path={treePath} rootLabel={rootLabel} height="45vh" onNavigate={navigateTo} />}
              <DiffList source={treeSource} a={pair[0]} b={pair[1]} path={treePath} hrefFor={diffHref} />
            </div>
          )
      )}
    </div>
  )
}

/** Compare mode's "from" / "to" snapshot pickers. */
function ComparePicker({ snaps, pair: [a, b], onPick }: {
  snaps: readonly Snapshot[]
  pair: [string, string]
  onPick: (a: string, b: string) => void
}) {
  const option = (s: Snapshot) => (
    <option key={s.id} value={s.id}>#{s.id} · {s.time.slice(0, 10)}{s.size == null ? '' : ` · ${fmtSize(s.size)}`}</option>
  )
  const select = (label: string, value: string, set: (v: string) => void) => (
    <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4em' }}>
      <span style={{ opacity: 0.7 }}>{label}</span>
      <select value={value} onChange={e => set(e.target.value)} aria-label={`Compare ${label}`}>{snaps.map(option)}</select>
    </label>
  )
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.4em 1em' }}>
      {select('from', a, v => onPick(v, b))}
      {select('to', b, v => onPick(a, v))}
    </div>
  )
}

const VIEW_BUTTONS: Record<DirViewMode, { label: string; icon: ReactNode }> = {
  list: { label: 'List view', icon: <><path d="M8 6h13" /><path d="M8 12h13" /><path d="M8 18h13" /><path d="M3 6h.01" /><path d="M3 12h.01" /><path d="M3 18h.01" /></> },
  tree: { label: 'Treemap view', icon: <><rect x="3" y="3" width="8" height="8" rx="1" /><rect x="13" y="3" width="8" height="5" rx="1" /><rect x="13" y="10" width="8" height="11" rx="1" /><rect x="3" y="13" width="8" height="8" rx="1" /></> },
  split: { label: 'Split view (list + map)', icon: <><path d="M4 6h16" /><path d="M4 9h16" /><rect x="4" y="13" width="7" height="7" rx="1" /><rect x="13" y="13" width="7" height="7" rx="1" /></> },
  diff: { label: 'Compare snapshots', icon: <><path d="M12 3v18" /><path d="M3 12h6" /><path d="M15 12h6" /><path d="M18 9v6" /></> },
}

/** Segmented toggle over the modes on offer. Inline SVGs, `currentColor` so
 *  they track the theme. The selected button is a solid accent with a light
 *  icon (`--ft-toggle-on` / `--ft-toggle-on-fg`), so it reads in light and
 *  dark mode alike. */
function ViewToggle({ modes, view, setView }: { modes: readonly DirViewMode[]; view: DirViewMode; setView: (v: DirViewMode) => void }) {
  const btn = (v: DirViewMode) => (
    <Tip key={v} content={VIEW_BUTTONS[v].label}>
      <button
        type="button"
        onClick={() => setView(v)}
        aria-pressed={view === v}
        aria-label={VIEW_BUTTONS[v].label}
        style={{
          display: 'inline-flex', alignItems: 'center', padding: '0.25em 0.5em',
          background: view === v ? 'var(--ft-toggle-on, #4a9eff)' : 'transparent',
          color: view === v ? 'var(--ft-toggle-on-fg, #fff)' : 'inherit',
          opacity: view === v ? 1 : 0.75,
          border: 'none', cursor: 'pointer', lineHeight: 1,
        }}
      >
        <svg viewBox="0 0 24 24" width="1.15em" height="1.15em" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          {VIEW_BUTTONS[v].icon}
        </svg>
      </button>
    </Tip>
  )
  return (
    <div style={{ display: 'inline-flex', gap: 0, marginBottom: '0.5em', border: '1px solid var(--ft-border, #8884)', borderRadius: 6, overflow: 'hidden' }} role="group" aria-label="View">
      {modes.map(btn)}
    </div>
  )
}

/** Resolve a downloadable URL for `path`, preferring async `getDownloadUrl`
 *  (presigning, redirects) over sync `getUrl` (static path). Returns `null`
 *  while the async URL is pending or unavailable. */
function useDownloadHref(store: Store, path: string | null): string | null {
  const syncHref = path != null && typeof store.getUrl === 'function' ? store.getUrl(path) : null
  const [asyncHref, setAsyncHref] = useState<string | null>(null)
  useEffect(() => {
    if (path == null || typeof store.getDownloadUrl !== 'function') {
      setAsyncHref(null)
      return
    }
    let cancelled = false
    setAsyncHref(null)
    store.getDownloadUrl(path).then(
      url => { if (!cancelled) setAsyncHref(url) },
      () => { if (!cancelled) setAsyncHref(null) },
    )
    return () => { cancelled = true }
  }, [store, path])
  if (path == null) return null
  if (typeof store.getDownloadUrl === 'function') return asyncHref
  return syncHref
}

/** Compact download affordance shown right of the breadcrumbs for any
 *  non-dir view whose store exposes a download URL. Anchor uses `download`
 *  so the browser streams the response — safe for arbitrarily large files.
 *  Inline SVG (Heroicons `arrow-down-tray`) — universally recognizable,
 *  uses `currentColor` so it inherits theme/link color. */
function DownloadIcon({ href, name }: { href: string; name: string }) {
  return (
    <Tip content={`Download ${name}`}>
      <a
        href={href}
        download={name}
        aria-label={`Download ${name}`}
        style={{ textDecoration: 'none', display: 'inline-block', lineHeight: 1, verticalAlign: 'middle' }}
      >
        <svg
          viewBox="0 0 24 24"
          width="1.15em"
          height="1.15em"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M3 16.5v2.25A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75V16.5" />
          <path d="M16.5 12 12 16.5 7.5 12" />
          <path d="M12 3v13.5" />
        </svg>
      </a>
    </Tip>
  )
}

function UnsupportedView({ label }: { label: string }) {
  return <div style={{ opacity: 0.7 }}>{label} not yet supported in this version.</div>
}

function buildCrumbs(parsed: Parsed, routeBase: string, rootPrefix: string, rootLabel: string): Crumb[] {
  const baseTrimmed = routeBase.replace(/\/+$/, '')
  if (parsed.kind === 'zipEntry' || parsed.kind === 'tarEntry') {
    // The archive's own crumbs, then the member as one leaf: paths inside
    // an archive have no listing of their own to link to.
    const archive = buildCrumbs({ kind: 'binary', path: parsed.path }, routeBase, rootPrefix, rootLabel)
    const archiveSplat = keyToSplat(parsed.path, rootPrefix)
    return [...archive, { label: parsed.entry, to: `${baseTrimmed}/${archiveSplat}!/${parsed.entry}`, path: `${parsed.path}!/${parsed.entry}` }]
  }
  const path = parsed.kind === 'dir' ? parsed.prefix : parsed.path
  const splat = keyToSplat(path, rootPrefix)
  const parts = splat.split('/').filter(p => p.length > 0)
  const crumbs: Crumb[] = [{ label: rootLabel, to: `${baseTrimmed}/`, path: rootPrefix }]
  let cum = ''
  for (const p of parts) {
    cum = cum ? `${cum}/${p}` : p
    // Every crumb but a file leaf addresses a directory, so its store key
    // carries a trailing slash (`to` only gets one for the current dir).
    const isFileLeaf = parsed.kind !== 'dir' && cum === splat
    crumbs.push({
      label: basename(p),
      to: `${baseTrimmed}/${cum}${parsed.kind === 'dir' && cum === splat ? '/' : ''}`,
      path: `${rootPrefix}${cum}${isFileLeaf ? '' : '/'}`,
    })
  }
  return crumbs
}
