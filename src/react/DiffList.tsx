/** The compare table: one row per child of the compared dir, its size before
 *  and after and the change, read from one `TreeSource.diff()` level. It's
 *  the part of `<FileTree>`'s Compare mode that needs no treemap peer.
 *
 *  Theme-neutral like the listing (inherited ink, gray alphas), except the
 *  change itself: green where a row grew, red where it shrank, as in the
 *  diff map. Rows run from the biggest growth down to the biggest shrink;
 *  unchanged ones are dimmed, and an `added` / `removed` / `touched` row says
 *  so after its name (a `changed` one's Δ says it), which keeps the name
 *  column wide enough for a phone.
 */
import { useEffect, useState, type CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { breakable } from './breakable'
import { fmtSize } from './fmt'
import type { DiffLevel, TreeDiffNode, TreeSource } from '../renderers/treeSource'

export interface DiffListProps {
  source: TreeSource
  /** Snapshot ids: compare `a` (before) to `b` (after). */
  a: string
  b: string
  /** Tree-relative path of the compared dir (`''` for the root). */
  path: string
  /** Where a row links: a dir's compare view, or a file's page. `null`
   *  leaves the row unlinked. */
  hrefFor: (node: TreeDiffNode) => string | null
}

export const GREW = '#3fb950'
export const SHRANK = '#f85149'

/** The tag after a row's name, for the statuses its Δ doesn't make plain. */
const TAG: Partial<Record<TreeDiffNode['status'], { color?: string }>> = {
  added: { color: GREW }, removed: { color: SHRANK }, touched: {},
}

const bytes = (n: number | null | undefined): number => n ?? 0
export const deltaOf = (n: TreeDiffNode): number => bytes(n.sizeB) - bytes(n.sizeA)

/** `+1.2 KB` / `−3.5 KB` (a real minus), `''` for no change. */
export function fmtDelta(d: number): string {
  if (d === 0) return ''
  return (d > 0 ? '+' : '−') + fmtSize(Math.abs(d))
}

const side = (n: number | null | undefined, present: boolean): string => (present && n != null ? fmtSize(n) : '—')

const num: CSSProperties = { padding: '0.3em 0 0.3em 1.2em', textAlign: 'right', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }

export function DiffList({ source, a, b, path, hrefFor }: DiffListProps) {
  const [level, setLevel] = useState<DiffLevel | null>(null)
  const [error, setError] = useState<Error | null>(null)
  useEffect(() => {
    let cancelled = false
    setLevel(null)
    setError(null)
    if (!source.diff) {
      setError(new Error('this tree source has no diff()'))
      return
    }
    source.diff({ a, b, path }).then(
      l => { if (!cancelled) setLevel(l) },
      e => { if (!cancelled) setError(e instanceof Error ? e : new Error(String(e))) },
    )
    return () => { cancelled = true }
  }, [source, a, b, path])

  if (error) return <div style={{ opacity: 0.7 }}>Compare unavailable: {error.message}</div>
  if (!level) return <div style={{ opacity: 0.7 }}>Comparing #{a} → #{b}…</div>
  const rows = [...level.children].sort((x, y) => deltaOf(y) - deltaOf(x) || x.name.localeCompare(y.name))
  const changed = rows.filter(r => r.status !== 'unchanged').length
  const total = level.node
  return (
    <table data-testid="diff-list" style={{ borderCollapse: 'collapse', width: '100%' }}>
      <thead>
        <tr style={{ textAlign: 'left', opacity: 0.7 }}>
          <th style={{ padding: '0.2em 0', fontWeight: 400 }}>name</th>
          <th style={{ ...num, padding: '0.2em 0 0.2em 1.2em', fontWeight: 400 }}>#{a}</th>
          <th style={{ ...num, padding: '0.2em 0 0.2em 1.2em', fontWeight: 400 }}>#{b}</th>
          <th style={{ ...num, padding: '0.2em 0 0.2em 1.2em', fontWeight: 400 }}>Δ</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(n => {
          const d = deltaOf(n)
          const href = hrefFor(n)
          const label = <>{breakable(n.name)}{n.kind === 'dir' ? '/' : ''}</>
          const tag = TAG[n.status]
          return (
            <tr key={n.path} data-status={n.status} style={{ borderTop: '1px solid rgba(127,127,127,0.2)', opacity: n.status === 'unchanged' ? 0.6 : 1 }}>
              <td style={{ padding: '0.3em 0', fontFamily: 'ui-monospace, monospace' }}>
                {href == null ? label : <Link to={href}>{label}</Link>}
                {tag && <span style={{ marginLeft: '0.5em', fontFamily: 'system-ui, sans-serif', fontSize: '0.85em', color: tag.color, opacity: tag.color ? 1 : 0.7 }}>{n.status}</span>}
              </td>
              <td style={num}>{side(n.sizeA, n.status !== 'added')}</td>
              <td style={num}>{side(n.sizeB, n.status !== 'removed')}</td>
              <td style={{ ...num, color: d > 0 ? GREW : d < 0 ? SHRANK : undefined }}>{fmtDelta(d)}</td>
            </tr>
          )
        })}
      </tbody>
      <tfoot>
        <tr style={{ borderTop: '1px solid rgba(127,127,127,0.4)', fontWeight: 600 }}>
          <td style={{ padding: '0.3em 0' }}>
            total<span style={{ marginLeft: '0.5em', fontWeight: 400, fontSize: '0.85em', opacity: 0.7 }}>{changed} of {rows.length} changed</span>
          </td>
          <td style={num}>{side(total.sizeA, total.status !== 'added')}</td>
          <td style={num}>{side(total.sizeB, total.status !== 'removed')}</td>
          <td style={{ ...num, color: deltaOf(total) > 0 ? GREW : deltaOf(total) < 0 ? SHRANK : undefined }}>{fmtDelta(deltaOf(total))}</td>
        </tr>
      </tfoot>
    </table>
  )
}
