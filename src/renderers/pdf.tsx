/** PDF viewer drawn with pdf.js (`pdfjs-dist`, an optional peer), for the
 *  places a browser's own can't be embedded (every phone), and for linking
 *  to a page: `?page=7` opens there, and follows you as you scroll.
 *
 *      <FileTree pdfRenderer={PdfJsViewer} … />
 *      <PdfJsViewer url="https://example.com/report.pdf" />
 *
 *  Without it, `<FileTree>` embeds the file in an `<iframe>`
 *  (`react/PdfViewer.tsx`), which needs no peer.
 *
 *  pdf.js itself loads when the first PDF opens. It's the *legacy* build:
 *  the modern one is 12% smaller, but uses built-ins (`Map.getOrInsert`,
 *  `Math.sumPrecise`) that only the newest browsers have. */
import {
  useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode,
} from 'react'
import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask, TextLayer } from 'pdfjs-dist'
import { basename } from '../react/parsePath'
import { defaultUseState, type PersistedState } from '../react/persistedState'
import { Tip } from '../react/tooltip'
import { viewerHeight } from '../react/viewerHeight'
import type { Store } from '../types'
import {
  anchorAt, anchorTop, fragmentPage, isLinkable, outputScale, pageBoxes, pageInView, pagesHeight, pagesNear, pageTop,
  type Anchor, type PageBox, type PageSize,
} from './pdfPages'
import { storeDocument, type DocumentInitParameters } from './pdfSource'

type PdfJs = typeof import('pdfjs-dist')

export interface PdfViewerOptions {
  /** Where pdf.js's worker script is served. Default: the copy in
   *  `pdfjs-dist`, through `new URL(…, import.meta.url)`, which Vite and
   *  other bundlers emit as an asset. Must match the installed version. */
  workerSrc?: string
  /** Lay each page's text over it, transparent, so it can be selected and
   *  the browser's find reaches it. Default `true`. */
  textLayer?: boolean
  /** Files up to this size are read whole, in one request; bigger ones by
   *  byte range, only as pages are looked at (if the store can). Default
   *  4 MiB: opening by range takes a request per page or so, since pdf.js
   *  checks the page list first, so it only wins when pages are heavy. Find
   *  reaches every page of a file read whole, and the pages seen so far of
   *  one that isn't. */
  fullLoadMaxBytes?: number
  /** Extra `getDocument` parameters: `wasmUrl` for JPEG 2000 / JBIG2 scans,
   *  `cMapUrl` and `standardFontDataUrl` for files that don't embed their
   *  fonts, `httpHeaders`. Read when the document opens. */
  documentOptions?: Partial<DocumentInitParameters>
  /** CSS height the viewer grows to before it scrolls. Default `80vh`. */
  maxHeight?: string
}

/** A file in a store, or any URL `fetch` can read (same-origin, or served
 *  with CORS headers). */
export type PdfSource =
  | { store: Store; path: string; url?: undefined }
  | { url: string; store?: undefined; path?: undefined }

export type PdfJsViewerProps = PdfSource & PdfViewerOptions & {
  /** See `ViewerProps.embedded`. */
  embedded?: boolean
  /** Binds the page in view to `?page=N` when it's the URL hook. */
  usePersistedState?: PersistedState
}

const FULL_LOAD_MAX_BYTES = 4 * 1_048_576
/** Text of pages not yet scrolled to is laid out (for find) up to here. */
const MAX_EAGER_TEXT_PAGES = 200
const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3]

let pdfjsLib: Promise<PdfJs> | undefined

function loadPdfJs(workerSrc: string | undefined): Promise<PdfJs> {
  // A failed import (offline, a redeploy that dropped the chunk) isn't kept.
  pdfjsLib ??= import('pdfjs-dist/legacy/build/pdf.mjs').catch((e: unknown) => { pdfjsLib = undefined; throw e })
  return pdfjsLib.then(lib => {
    const worker = lib.GlobalWorkerOptions
    if (workerSrc) worker.workerSrc = workerSrc
    else worker.workerSrc ||= new URL('pdfjs-dist/legacy/build/pdf.worker.min.mjs', import.meta.url).href
    return lib
  })
}

/** pdf.js positions the text layer's spans through these rules; cut down
 *  from its `pdf_viewer.css`. */
const TEXT_LAYER_CSS = `
[data-ft-pdf-text] { position: absolute; inset: 0; overflow: clip; line-height: 1; text-align: initial; letter-spacing: normal; word-spacing: normal; -webkit-text-size-adjust: none; text-size-adjust: none; forced-color-adjust: none; transform-origin: 0 0; --min-font-size: 1; --text-scale-factor: calc(var(--total-scale-factor) * var(--min-font-size)); --min-font-size-inv: calc(1 / var(--min-font-size)); }
[data-ft-pdf-text] :is(span, br) { color: transparent; position: absolute; white-space: pre; cursor: text; transform-origin: 0% 0%; }
[data-ft-pdf-text] > :not(.markedContent), [data-ft-pdf-text] .markedContent span:not(.markedContent) { --font-height: 0; --scale-x: 1; --rotate: 0deg; font-size: calc(var(--text-scale-factor) * var(--font-height)); transform: rotate(var(--rotate)) scaleX(var(--scale-x)) scale(var(--min-font-size-inv)); }
[data-ft-pdf-text] .markedContent { display: contents; }
[data-ft-pdf-text] ::selection { background: rgba(0, 90, 255, 0.3); color: transparent; }
`

const isCancelled = (e: unknown) =>
  e instanceof Error && (e.name === 'RenderingCancelledException' || e.name === 'AbortException')

interface Loaded {
  lib: PdfJs
  doc: PDFDocumentProxy
  /** The whole file is in memory. */
  whole: boolean
}

export function PdfJsViewer(props: PdfJsViewerProps) {
  // Everything below is about one document; a new one starts over.
  return <PdfDocument key={props.url ?? props.path} {...props} />
}

function PdfDocument(props: PdfJsViewerProps) {
  const { usePersistedState, embedded = false, textLayer = true, maxHeight = '80vh' } = props
  const use = usePersistedState ?? defaultUseState
  const [urlPage, setUrlPage] = use<number>('page', 1)
  const [initialPage] = useState(() =>
    (embedded || typeof location === 'undefined' ? undefined : fragmentPage(location.hash)) ?? Math.max(1, urlPage))

  const { loaded, sizes, setSize, error } = usePdf(props, initialPage)
  const [box, setBox] = useState<HTMLDivElement | null>(null)
  const { width, height } = useBoxSize(box)
  const [zoom, setZoom] = useState(1)
  const boxes = useMemo(() => (width > 0 ? pageBoxes(sizes, width, zoom) : []), [sizes, width, zoom])

  const [page, setPage] = useState(initialPage)
  const [[first, last], setNear] = useState<[number, number]>([0, 0])
  const [drawn, setDrawn] = useState(false)
  // Where the box is scrolled to, as a place in the document.
  const anchor = useRef<Anchor>({ page: initialPage, offset: 0 })
  // The `scrollTop` we last set ourselves. While it holds, `page` is what
  // was asked for, even where the end of the document stops it short of the
  // top of the box.
  const placed = useRef<number | null>(null)

  const refresh = useCallback(() => {
    if (!box || boxes.length === 0) return
    const y = box.scrollTop
    if (placed.current === null || Math.abs(y - placed.current) > 1) {
      placed.current = null
      anchor.current = anchorAt(boxes, y)
      setPage(pageInView(boxes, y, box.clientHeight))
    }
    const near = pagesNear(boxes, y, box.clientHeight, box.clientHeight)
    setNear(prev => (prev[0] === near[0] && prev[1] === near[1] ? prev : near))
  }, [box, boxes])

  const place = useCallback(() => {
    if (!box || boxes.length === 0) return
    // `?page=` can ask for a page past the end, before the end is known.
    if (anchor.current.page > boxes.length) {
      anchor.current = { page: boxes.length, offset: 0 }
      setPage(boxes.length)
    }
    box.scrollTop = anchorTop(boxes, anchor.current)
    placed.current = box.scrollTop
    refresh()
  }, [box, boxes, refresh])

  // Hold the place when the layout changes under it: a resize, a zoom, or a
  // page above turning out to be a different size.
  useLayoutEffect(place, [place, height])

  const goTo = useCallback((n: number) => {
    const to = Math.min(Math.max(1, n), sizes.length || n)
    anchor.current = { page: to, offset: 0 }
    setPage(to)
    place()
  }, [sizes.length, place])

  // `?page=`: written a beat after the page settles, and followed when it
  // changes by other means (back, a link).
  const synced = useRef(urlPage)
  const write = useRef(setUrlPage)
  write.current = setUrlPage
  const flush = useCallback((n: number) => {
    if (n === synced.current) return
    synced.current = n
    write.current(n)
  }, [])
  useEffect(() => {
    if (!loaded) return
    const t = setTimeout(() => flush(page), 200)
    return () => clearTimeout(t)
  }, [loaded, page, flush])
  useEffect(() => {
    if (urlPage === synced.current) return
    synced.current = urlPage
    goTo(urlPage)
  }, [urlPage, goTo])

  // `#page=7`, as links into a browser's own viewer have it. Read into
  // `?page=7` when the page lives in the URL, so there's one answer there.
  const bound = usePersistedState !== undefined
  useEffect(() => {
    if (embedded) return
    const read = () => {
      const n = fragmentPage(location.hash)
      if (n === undefined) return
      if (bound) history.replaceState(history.state, '', location.pathname + location.search)
      goTo(n)
      flush(n)
    }
    if (loaded) read()
    window.addEventListener('hashchange', read)
    return () => window.removeEventListener('hashchange', read)
  }, [embedded, loaded, bound, goTo, flush])

  const linkTo = () => {
    if (bound) { flush(page); return location.href }
    return location.href.replace(/#.*$/, '') + (page > 1 ? `#page=${page}` : '')
  }

  const name = props.url === undefined ? props.path : basename(new URL(props.url, 'http://_').pathname)
  const nativeUrl = props.url ?? props.store.getUrl?.(props.path, { inline: true })
  const native = nativeUrl && isLinkable(nativeUrl) && (
    <Tip content="Open in the browser's own viewer">
      <a href={`${nativeUrl}#page=${page}`} target="_blank" rel="noreferrer">open ↗</a>
    </Tip>
  )
  if (error) return <div style={{ color: 'salmon' }}>{describeError(error)} {native}</div>

  const count = sizes.length
  const eagerText = textLayer && drawn && loaded !== null && loaded.whole && count <= MAX_EAGER_TEXT_PAGES
  return (
    <div>
      <style>{TEXT_LAYER_CSS}</style>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.4em 1em', margin: '0 0 0.5em', fontSize: '0.9em' }}>
        <span style={GROUP}>
          <ToolButton label="Previous page" disabled={!loaded || page <= 1} onClick={() => goTo(page - 1)}>‹</ToolButton>
          <span role="status" style={{ fontVariantNumeric: 'tabular-nums' }}><b>{page}</b> / {count || '…'}</span>
          <ToolButton label="Next page" disabled={!loaded || page >= count} onClick={() => goTo(page + 1)}>›</ToolButton>
          {!embedded && <CopyLink href={linkTo} disabled={!loaded} />}
        </span>
        <span style={GROUP}>
          <ToolButton label="Zoom out" disabled={zoom === ZOOMS[0]} onClick={() => setZoom(z => ZOOMS[ZOOMS.indexOf(z) - 1])}>−</ToolButton>
          <ToolButton label="Fit width" disabled={zoom === 1} onClick={() => setZoom(1)}>{zoom === 1 ? 'fit' : `${zoom * 100}%`}</ToolButton>
          <ToolButton label="Zoom in" disabled={zoom === ZOOMS[ZOOMS.length - 1]} onClick={() => setZoom(z => ZOOMS[ZOOMS.indexOf(z) + 1])}>+</ToolButton>
        </span>
        {native}
        {/* In a store, `<FileTree>` has the download link. */}
        {props.url !== undefined && isLinkable(props.url) && <a href={props.url} download={name}>download</a>}
      </div>
      <div
        ref={setBox}
        onScroll={refresh}
        data-ft-pdf={name}
        style={{
          position: 'relative', overflow: 'auto', maxHeight: viewerHeight(maxHeight), overflowAnchor: 'none', scrollbarGutter: 'stable',
          border: '1px solid rgba(127,127,127,0.3)', borderRadius: 4, background: 'rgba(127,127,127,0.15)',
        }}
      >
        {!loaded && <div style={{ opacity: 0.6, padding: '1em' }}>loading {name}…</div>}
        {loaded && (
          <div style={{ position: 'relative', height: pagesHeight(boxes), width: boxes[0]?.width, margin: '0 auto' }}>
            {boxes.map((b, i) => {
              const n = i + 1
              const near = n >= first && n <= last
              return (
                <PdfPage
                  key={n}
                  {...loaded}
                  n={n}
                  box={b}
                  draw={near}
                  text={textLayer && (near || eagerText)}
                  onSize={setSize}
                  onDraw={setDrawn}
                />
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}

/** Open the document, and track its pages' sizes: all of them up front when
 *  the file is in memory; otherwise each as it's drawn, the rest assumed to
 *  match the page opened at. */
function usePdf(props: PdfJsViewerProps, initialPage: number) {
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [sizes, setSizes] = useState<readonly PageSize[]>([])
  const [error, setError] = useState<unknown>(null)
  const { store, path, url } = props
  const options = useRef(props)
  options.current = props

  useEffect(() => {
    let cancelled = false
    let task: PDFDocumentLoadingTask | undefined
    const fail = (e: unknown) => { if (!cancelled) setError(e) }
    setLoaded(null); setError(null)
    ;(async () => {
      const { workerSrc, fullLoadMaxBytes = FULL_LOAD_MAX_BYTES, documentOptions } = options.current
      const lib = await loadPdfJs(workerSrc)
      const { whole, ...source } = store
        ? await storeDocument({ store, path, fullLoadMaxBytes, Transport: lib.PDFDataRangeTransport, onError: fail })
        // pdf.js's own defaults: stream the file in, with ranges ahead of
        // the stream for what's being looked at, if the server has them.
        : { url, whole: false }
      if (cancelled) return
      task = lib.getDocument({ ...source, ...documentOptions })
      const doc = await task.promise
      const size = async (n: number) => {
        const { width, height } = (await doc.getPage(n)).getViewport({ scale: 1 })
        return { width, height }
      }
      const numbers = Array.from({ length: doc.numPages }, (_, i) => i + 1)
      const assumed = await size(Math.min(initialPage, doc.numPages))
      const known = whole ? await Promise.all(numbers.map(size)) : numbers.map(() => assumed)
      if (cancelled) return
      setSizes(known)
      setLoaded({ lib, doc, whole })
    })().catch(fail)
    return () => { cancelled = true; void task?.destroy() }
  }, [store, path, url, initialPage])

  const setSize = useCallback((n: number, size: PageSize) => {
    setSizes(prev => {
      const was = prev[n - 1]
      return was.width === size.width && was.height === size.height ? prev : prev.map((s, i) => (i === n - 1 ? size : s))
    })
  }, [])
  return { loaded, sizes, setSize, error }
}

function useBoxSize(box: HTMLElement | null): { width: number; height: number } {
  const [size, setSize] = useState({ width: 0, height: 0 })
  useLayoutEffect(() => {
    if (!box) return
    const measure = () => setSize(prev => {
      const next = { width: box.clientWidth, height: box.clientHeight }
      return prev.width === next.width && prev.height === next.height ? prev : next
    })
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(box)
    return () => ro.disconnect()
  }, [box])
  return size
}

/** One page: a placeholder of the right size, with a canvas in it while
 *  `draw`, and its text while `text`. */
function PdfPage({ lib, doc, n, box, draw, text, onSize, onDraw }: Loaded & {
  n: number
  box: PageBox
  draw: boolean
  text: boolean
  onSize: (n: number, size: PageSize) => void
  onDraw: (drawn: true) => void
}) {
  const canvasHost = useRef<HTMLDivElement>(null)
  const textHost = useRef<HTMLDivElement>(null)
  const [error, setError] = useState<unknown>(null)
  const { width, scale } = box

  useEffect(() => {
    if (!draw) return
    let cancelled = false
    let task: RenderTask | undefined
    ;(async () => {
      const page = await doc.getPage(n)
      const { width: w, height: h } = page.getViewport({ scale: 1 })
      if (cancelled) return
      onSize(n, { width: w, height: h })
      const at = width / w
      const ratio = outputScale(width, h * at, devicePixelRatio)
      const viewport = page.getViewport({ scale: at * ratio })
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(viewport.width)
      canvas.height = Math.round(viewport.height)
      Object.assign(canvas.style, { display: 'block', width: '100%', height: '100%' })
      task = page.render({ canvas, viewport })
      await task.promise
      if (cancelled) return
      // Swapped in finished, so a zoom stretches the old one meanwhile
      // rather than blanking it.
      release(canvasHost.current)
      canvasHost.current?.replaceChildren(canvas)
      setError(null)
      onDraw(true)
    })().catch((e: unknown) => { if (!cancelled && !isCancelled(e)) setError(e) })
    return () => { cancelled = true; task?.cancel() }
  }, [doc, n, draw, width, onSize, onDraw])

  useEffect(() => {
    const host = canvasHost.current
    if (!draw) return
    return () => release(host)
  }, [draw])

  useEffect(() => {
    const host = textHost.current
    if (!text || !host) return
    let cancelled = false
    let layer: TextLayer | undefined
    ;(async () => {
      const page = await doc.getPage(n)
      if (cancelled) return
      layer = new lib.TextLayer({ textContentSource: page.streamTextContent(), container: host, viewport: page.getViewport({ scale: 1 }) })
      await layer.render()
    })().catch((e: unknown) => { if (!cancelled && !isCancelled(e)) setError(e) })
    return () => { cancelled = true; layer?.cancel(); host.replaceChildren() }
  }, [lib, doc, n, text])

  return (
    <div
      data-page-number={n}
      aria-label={`Page ${n}`}
      role="region"
      style={{
        position: 'absolute', top: box.top, left: 0, width, height: box.height, background: 'white',
        // Off-screen pages' text costs no layout or paint, but is still found.
        contentVisibility: 'auto',
        '--total-scale-factor': scale, '--scale-round-x': '1px', '--scale-round-y': '1px',
      } as CSSProperties}
    >
      <div ref={canvasHost} style={{ height: '100%' }} />
      <div ref={textHost} data-ft-pdf-text="" />
      {error !== null && <div style={{ position: 'absolute', inset: '0 0 auto', padding: '1em', color: 'firebrick' }}>page {n}: {describeError(error)}</div>}
    </div>
  )
}

/** Give a host's canvas memory back now: iOS Safari caps the total, and
 *  doesn't count a dropped canvas as free until it's collected. */
function release(host: HTMLElement | null) {
  for (const c of host?.querySelectorAll('canvas') ?? []) c.width = c.height = 0
  host?.replaceChildren()
}

function describeError(e: unknown): string {
  if (e instanceof Error && e.name === 'PasswordException') return 'This PDF is password-protected.'
  return `error: ${e instanceof Error ? e.message : String(e)}`
}

const GROUP: CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: '0.4em' }

function ToolButton({ label, ...props }: { label: string; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <Tip content={label}>
      <button type="button" aria-label={label} style={{ minWidth: '2.2em', padding: '0.2em 0.5em' }} {...props} />
    </Tip>
  )
}

function CopyLink({ href, disabled }: { href: () => string; disabled: boolean }) {
  const [copied, setCopied] = useState<boolean | null>(null)
  useEffect(() => {
    if (copied === null) return
    const t = setTimeout(() => setCopied(null), 1500)
    return () => clearTimeout(t)
  }, [copied])
  return (
    <ToolButton label="Copy link to this page" disabled={disabled} onClick={() => { void copy(href()).then(setCopied) }}>
      {copied === null ? 'link' : copied ? 'copied' : 'copy failed'}
    </ToolButton>
  )
}

/** Copy `text`, reporting whether it worked. The async clipboard needs a
 *  secure context, which a dev server reached by hostname isn't. */
async function copy(text: string): Promise<boolean> {
  if (navigator.clipboard) {
    try { await navigator.clipboard.writeText(text); return true } catch { /* not permitted: try the old way */ }
  }
  const el = Object.assign(document.createElement('textarea'), { value: text, readOnly: true })
  Object.assign(el.style, { position: 'fixed', opacity: '0' })
  document.body.append(el)
  el.select()
  const ok = document.execCommand('copy')
  el.remove()
  return ok
}

/** Bind options to a viewer, for `<FileTree pdfRenderer>`. Call it at
 *  module scope: each call makes a new component type. */
export function makePdfViewer(options: PdfViewerOptions) {
  return function BoundPdfViewer(props: PdfJsViewerProps) {
    return <PdfJsViewer {...props} {...options} />
  }
}

/** Default export so the viewer registry can `load: () => import(…)`
 *  without an unwrapping step. */
export default PdfJsViewer
