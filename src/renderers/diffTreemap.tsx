/** A compare view over a `TreeSource`: `@open-athena/treemap`'s
 *  `<DiffTreemap>`, fed by `walkDiff`.
 *
 *  The diff half of the browser, as `TreeMapView` is the size half: wire it
 *  as `<FileTree diffRenderer={DiffMapView}>` and a source whose
 *  `capabilities.diff` is on gets a Compare mode. Each cell is sized by
 *  `max(before, after)` with the change painted as a band (green grew, red
 *  shrank), or by the change alone in the widget's Δ mode. A dir cell moves
 *  the browser there (`onNavigate`), so the URL, breadcrumb and compare
 *  table move with it.
 *
 *  `@open-athena/treemap` is an optional peer, as for `TreeMapView`: lazy-load
 *  this subpath (`@rdub/file-tree/renderers/diffTreemap`) so a page that never
 *  compares downloads neither.
 */
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import { DiffTreemap, type DiffInput, type DiffNode, type Tiling } from '@open-athena/treemap'
import { fmtSize } from '../react/fmt'
import { diffInput, walkDiff, type DiffWalkOptions } from './treeDiff'
import type { TreeSource } from './treeSource'

export { diffInput, walkDiff, type DiffWalk, type DiffWalkOptions } from './treeDiff'

export interface DiffMapViewProps {
  source: TreeSource
  /** Snapshot ids: compare `a` (before) to `b` (after). */
  a: string
  b: string
  /** Tree-relative path of the dir to compare (default `''`, the root). */
  path?: string
  /** Label for the root, which has no basename. Default `'root'`. */
  rootLabel?: string
  /** Height of the map. Default `'45vh'`. */
  height?: number | string
  /** Called with a dir cell's tree-relative path when it's clicked. */
  onNavigate?: (path: string) => void
  /** Budget for the walk behind the map (see `DiffWalkOptions`). */
  walk?: DiffWalkOptions
  className?: string
  style?: CSSProperties
}

const fmtCount = (n: number | null | undefined): string => (n == null ? '' : n.toLocaleString())

/** The widget's map box is `.dt-diff-map`, sized by the package's stylesheet;
 *  file-tree ships no CSS, so give it its height here, scoped to this view.
 *  The header bar and its legend are one unwrapped flex row, which on a
 *  phone runs past the screen and over the root's label; let both wrap. The
 *  header's buttons take their pressed fill and outline from two variables
 *  whose defaults are dark-page grays (a pressed button is near-black under
 *  black text on a light page); gray alphas read on either, as the listing's
 *  own do. */
const MAP_CSS = [
  '.ft-diff-map { --dt-accent-bg: rgba(127,127,127,0.3); --dt-border: rgba(127,127,127,0.45); }',
  '.ft-diff-map .dt-diff-map { position: relative; height: var(--ft-diff-map-height, 45vh); }',
  '.ft-diff-map .dt-treemap-bar { flex-wrap: wrap; }',
  '.ft-diff-map .dt-treemap-legend > span { flex-wrap: wrap; row-gap: 4px; }',
].join('\n')

type State = { input: DiffInput; error?: undefined } | { input?: undefined; error: Error } | { input?: undefined; error?: undefined }

export function DiffMapView({ source, a, b, path = '', rootLabel = 'root', height = '45vh', onNavigate, walk, className, style }: DiffMapViewProps) {
  const base = path.replace(/^\/+|\/+$/g, '')
  const [state, setState] = useState<State>({})
  const [attempt, setAttempt] = useState(0)
  const [tiling, setTiling] = useState<Tiling>('gaps')
  const mapRef = useRef<HTMLDivElement>(null)
  // The options object is usually an inline literal; key the walk on its values.
  const walkKey = JSON.stringify(walk ?? {})

  useEffect(() => {
    let cancelled = false
    setState({})
    walkDiff(source, { a, b, path: base }, walk).then(
      w => { if (!cancelled) setState({ input: diffInput(w, base, base || rootLabel) }) },
      e => { if (!cancelled) setState({ error: e instanceof Error ? e : new Error(String(e)) }) },
    )
    return () => { cancelled = true }
  }, [source, a, b, base, rootLabel, walkKey, attempt])

  const fetchSubtree = useCallback(async (n: DiffNode) => {
    const { recRows, unchangedTop, unchangedRest } = await walkDiff(source, { a, b, path: n.uri }, walk)
    return { recRows, unchangedTop, unchangedRest }
  }, [source, a, b, walkKey])

  const box: CSSProperties = { ...style, ['--ft-diff-map-height' as string]: typeof height === 'number' ? `${height}px` : height }
  if (state.error) {
    return (
      <div className={className} style={{ ...box, opacity: 0.8 }}>
        Compare unavailable: {state.error.message}{' '}
        <button type="button" onClick={() => setAttempt(n => n + 1)}>retry</button>
      </div>
    )
  }
  if (!state.input) return <div className={className} style={{ ...box, opacity: 0.7 }}>Comparing #{a} → #{b}…</div>
  return (
    <div className={['ft-diff-map', className].filter(Boolean).join(' ')} style={box}>
      <style>{MAP_CSS}</style>
      <DiffTreemap
        input={state.input}
        recState="ready"
        onRecRetry={() => setAttempt(n => n + 1)}
        onDrill={uri => onNavigate?.(uri)}
        fetchSubtree={fetchSubtree}
        formatSize={n => (n == null ? '' : fmtSize(n))}
        formatCount={fmtCount}
        tiling={tiling}
        setTiling={setTiling}
        mapRef={mapRef}
      />
    </div>
  )
}
