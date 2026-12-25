/** `TreeSource.diff()` → what `@open-athena/treemap`'s `<DiffTreemap>` draws.
 *
 *  `diff()` answers one level at a time: a dir and its children, each
 *  `added` / `removed` / `changed` / `touched` / `unchanged`. The widget wants
 *  the change frontier at once: every changed row at every depth, plus enough
 *  unchanged context to keep areas true. `walkDiff` gathers it by reading
 *  levels outward from the compared dir, biggest change first, up to a budget.
 *  A changed dir it doesn't get to is marked `pruned`; the widget's
 *  `fetchSubtree` walks again from there.
 *
 *  An added or removed dir stays one row, as disky stores it: its whole
 *  subtree is the change. Only `changed` and `touched` dirs are read into.
 *
 *  Only types come from the peer, so this module costs nothing at runtime;
 *  it ships in the `renderers/diffTreemap` entry, beside the component.
 */
import type { DiffFlatRow, DiffInput, DiffRecRow, DiffSubtree } from '@open-athena/treemap'
import type { TreeDiffNode, TreeSource } from './treeSource'

export interface DiffWalkOptions {
  /** Most `diff()` levels one walk reads, the compared dir's own included.
   *  Changed dirs past it are left `pruned`. Default 48. */
  maxLevels?: number
  /** Levels read at once. Default 6. */
  concurrency?: number
  /** Unchanged children named per level read (the biggest); the rest are
   *  summed into `unchangedRest`, which the widget draws as one grey filler.
   *  Default 24. */
  unchangedTop?: number
}

/** One walk from a dir: the widget's `DiffSubtree`, plus the dir's own
 *  diff node and its children (every status), for the root's totals and
 *  `flatRows`. */
export interface DiffWalk extends DiffSubtree {
  node: TreeDiffNode
  children: readonly TreeDiffNode[]
}

const bytes = (n: number | null | undefined): number => n ?? 0

/** Entries a node stands for on one side, or none where it's absent. A
 *  snapshot's `nDesc` is disk-tree's `n_desc`, which counts the node itself
 *  (a file's is 1), so it's the count as is; a file without one is 1. Summed
 *  over a level's children, the deltas give the parent's, so the widget's
 *  ▲/▼ count roll-ups add up. */
const entries = (present: boolean, nDesc: number | null | undefined): number => (present ? nDesc ?? 1 : 0)

/** `path` relative to the compared dir `base` (`''` for the tree root). */
function relTo(base: string, path: string): string {
  return base ? path.slice(base.length + 1) : path
}

function recRow(n: TreeDiffNode, base: string): DiffRecRow {
  const path = relTo(base, n.path)
  return {
    path,
    uri: n.path,
    depth: path.split('/').length,
    kind: n.kind,
    status: n.status,
    oldSize: bytes(n.sizeA),
    newSize: bytes(n.sizeB),
    delta: bytes(n.sizeB) - bytes(n.sizeA),
    countDelta: entries(n.status !== 'removed', n.nDescB) - entries(n.status !== 'added', n.nDescA),
    pruned: false,
  }
}

const readable = (n: TreeDiffNode): boolean => n.kind === 'dir' && (n.status === 'changed' || n.status === 'touched')

/** Walk `source.diff()` outward from `path`, comparing snapshot `a`
 *  (before) to `b` (after). Rows come sorted by `(depth, path)`. */
export async function walkDiff(
  source: TreeSource,
  { a, b, path = '' }: { a: string; b: string; path?: string },
  { maxLevels = 48, concurrency = 6, unchangedTop = 24 }: DiffWalkOptions = {},
): Promise<DiffWalk> {
  const diff = source.diff?.bind(source)
  if (!diff || !source.capabilities.diff) throw new Error('walkDiff: this source has no diff()')
  const base = path.replace(/^\/+|\/+$/g, '')
  const top = await diff({ a, b, path: base })

  const recRows: DiffRecRow[] = []
  const named: DiffRecRow[] = []
  const unchangedRest: DiffSubtree['unchangedRest'] = {}
  /** Changed dirs not yet read. */
  const queue: DiffRecRow[] = []
  const take = (dir: string, kids: readonly TreeDiffNode[]) => {
    const same: TreeDiffNode[] = []
    for (const c of kids) {
      if (c.status === 'unchanged') { same.push(c); continue }
      const r = recRow(c, base)
      recRows.push(r)
      if (readable(c)) queue.push(r)
    }
    same.sort((x, y) => bytes(y.sizeB) - bytes(x.sizeB) || x.path.localeCompare(y.path))
    named.push(...same.slice(0, unchangedTop).map(c => recRow(c, base)))
    const rest = same.slice(unchangedTop)
    if (rest.length) {
      // The widget reads `count + n_desc` as every entry the filler stands for.
      unchangedRest[dir] = {
        count: rest.length,
        size: rest.reduce((s, c) => s + bytes(c.sizeB), 0),
        n_desc: rest.reduce((s, c) => s + entries(true, c.nDescB), 0) - rest.length,
      }
    }
  }

  take('', top.children)
  let levels = 1
  while (queue.length) {
    queue.sort((x, y) => Math.abs(y.delta) - Math.abs(x.delta) || x.path.localeCompare(y.path))
    const room = maxLevels - levels
    if (room <= 0) {
      for (const r of queue) r.pruned = true
      break
    }
    const wave = queue.splice(0, Math.min(concurrency, room))
    const read = await Promise.all(wave.map(r => diff({ a, b, path: r.uri })))
    levels += wave.length
    wave.forEach((r, i) => take(r.path, read[i]!.children))
  }

  const byDepth = (x: DiffRecRow, y: DiffRecRow) => x.depth - y.depth || x.path.localeCompare(y.path)
  return {
    node: top.node,
    children: top.children,
    recRows: recRows.sort(byDepth),
    unchangedTop: named.sort(byDepth),
    unchangedRest,
  }
}

/** A walk from the compared dir → the widget's whole `input`. `label`
 *  names the root (the widget shows `uri` as the root crumb). */
export function diffInput(walk: DiffWalk, base: string, label: string): DiffInput {
  const { node } = walk
  const flatRows: DiffFlatRow[] = walk.children.map(c => ({
    path: relTo(base, c.path),
    uri: c.path,
    kind: c.kind,
    status: c.status,
    oldSize: bytes(c.sizeA),
    newSize: bytes(c.sizeB),
  }))
  return {
    uri: label,
    flatRows,
    recRows: walk.recRows,
    unchangedTop: walk.unchangedTop,
    unchangedRest: walk.unchangedRest,
    totalDelta: bytes(node.sizeB) - bytes(node.sizeA),
    oldRootSize: bytes(node.sizeA),
    newRootSize: bytes(node.sizeB),
    oldRootCount: node.nDescA ?? 0,
    newRootCount: node.nDescB ?? 0,
  }
}
