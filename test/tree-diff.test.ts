/** `walkDiff` / `diffInput`: `TreeSource.diff()` levels → `<DiffTreemap>`'s
 *  input, over the disk-tree snapshot fixture (`test/fixtures/snapshots`,
 *  scans 1 → 2), and through the widget's own `buildDiffTree`. */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import { buildDiffTree, type DiffNode, type DiffRecRow } from '@open-athena/treemap'
import { MockStore } from '../src/stores/mock'
import { snapshotTreeSource } from '../src/renderers/snapshotTreeSource'
import { diffInput, walkDiff } from '../src/renderers/treeDiff'
import { walkTreeSource } from '../src/renderers/walkTreeSource'

const FIXTURE = fileURLToPath(new URL('./fixtures/snapshots/', import.meta.url))
const LIB: Record<string, Uint8Array> = {}
const read = (d: string) => {
  for (const name of readdirSync(d)) {
    const p = join(d, name)
    if (statSync(p).isDirectory()) read(p)
    else LIB[`scans/${relative(FIXTURE, p)}`] = new Uint8Array(readFileSync(p))
  }
}
read(FIXTURE)
const make = () => snapshotTreeSource({ store: MockStore(LIB), path: 'scans' })

/** A row, with the defaults most of them share. */
const row = (r: Pick<DiffRecRow, 'path' | 'kind' | 'status' | 'oldSize' | 'newSize'> & Partial<DiffRecRow>): DiffRecRow => ({
  uri: r.path,
  depth: r.path.split('/').length,
  delta: r.newSize - r.oldSize,
  countDelta: 0,
  pruned: false,
  ...r,
})

const DATA = row({ path: 'data', kind: 'dir', status: 'changed', oldSize: 16, newSize: 24, countDelta: 2 })
const DOCS = row({ path: 'docs', kind: 'dir', status: 'changed', oldSize: 27, newSize: 34 })
const OLD = row({ path: 'old', kind: 'dir', status: 'removed', oldSize: 40, newSize: 0, countDelta: -2 })
const README = row({ path: 'README.md', kind: 'file', status: 'touched', oldSize: 29, newSize: 29 })
const DATA_2025 = row({ path: 'data/2025', kind: 'dir', status: 'added', oldSize: 0, newSize: 8, countDelta: 2 })
const INTRO = row({ path: 'docs/intro.md', kind: 'file', status: 'changed', oldSize: 5, newSize: 12 })
const BINARY = row({ path: 'binary.bin', kind: 'file', status: 'unchanged', oldSize: 256, newSize: 256 })
const DATA_2024 = row({ path: 'data/2024', kind: 'dir', status: 'unchanged', oldSize: 16, newSize: 16 })
const GUIDE = row({ path: 'docs/guide', kind: 'dir', status: 'unchanged', oldSize: 22, newSize: 22 })

describe('walkDiff', () => {
  it('reads every changed dir: the whole frontier, unchanged siblings named', async () => {
    const { recRows, unchangedTop, unchangedRest } = await walkDiff(make(), { a: '1', b: '2' })
    // `old/` was removed and `data/2025/` added: whole-subtree changes, one
    // row each, not read into. The count deltas sum to the root's (14 → 14).
    expect(recRows).toEqual([DATA, DOCS, OLD, README, DATA_2025, INTRO])
    expect(unchangedTop).toEqual([BINARY, DATA_2024, GUIDE])
    expect(unchangedRest).toEqual({})
  })

  it('reads biggest change first, leaving dirs past the budget `pruned`', async () => {
    const src = make()
    const diff = vi.spyOn(src, 'diff')
    const { recRows } = await walkDiff(src, { a: '1', b: '2' }, { maxLevels: 2 })
    // The root, then `data/` (Δ +8) over `docs/` (Δ +7).
    expect(diff.mock.calls.map(([r]) => r.path)).toEqual(['', 'data'])
    expect(recRows).toEqual([DATA, { ...DOCS, pruned: true }, OLD, README, DATA_2025])
  })

  it('sums the unchanged children past `unchangedTop`, per dir', async () => {
    const { unchangedTop, unchangedRest } = await walkDiff(make(), { a: '1', b: '2' }, { unchangedTop: 0 })
    expect(unchangedTop).toEqual([])
    // `count + n_desc` is every entry the filler stands for: `data/2024/` and
    // its two files.
    expect(unchangedRest).toEqual({
      '': { count: 1, size: 256, n_desc: 0 },
      data: { count: 1, size: 16, n_desc: 2 },
      docs: { count: 1, size: 22, n_desc: 2 },
    })
  })

  it('walks from a subdir, with paths relative to it', async () => {
    const { node, recRows, unchangedTop } = await walkDiff(make(), { a: '1', b: '2', path: 'docs/' })
    expect(node.path).toBe('docs')
    expect(recRows).toEqual([{ ...INTRO, path: 'intro.md', depth: 1 }])
    expect(unchangedTop).toEqual([{ ...GUIDE, path: 'guide', depth: 1 }])
  })

  it('refuses a source that can\'t diff', async () => {
    await expect(walkDiff(walkTreeSource(MockStore({})), { a: '1', b: '2' }))
      .rejects.toThrow(new Error('walkDiff: this source has no diff()'))
  })
})

describe('diffInput', () => {
  it('adds the root totals and every top-level row, for the widget\'s context', async () => {
    const w = await walkDiff(make(), { a: '1', b: '2' })
    const input = diffInput(w, '', 'fixture')
    expect({ ...input, recRows: undefined, unchangedTop: undefined }).toEqual({
      uri: 'fixture',
      flatRows: [
        { path: 'README.md', uri: 'README.md', kind: 'file', status: 'touched', oldSize: 29, newSize: 29 },
        { path: 'binary.bin', uri: 'binary.bin', kind: 'file', status: 'unchanged', oldSize: 256, newSize: 256 },
        { path: 'data', uri: 'data', kind: 'dir', status: 'changed', oldSize: 16, newSize: 24 },
        { path: 'docs', uri: 'docs', kind: 'dir', status: 'changed', oldSize: 27, newSize: 34 },
        { path: 'old', uri: 'old', kind: 'dir', status: 'removed', oldSize: 40, newSize: 0 },
      ],
      recRows: undefined,
      unchangedTop: undefined,
      unchangedRest: {},
      totalDelta: -25,
      oldRootSize: 368,
      newRootSize: 343,
      oldRootCount: 14,
      newRootCount: 14,
    })
  })

  it('builds the tree the widget draws: max(before, after) areas, growth first', async () => {
    const input = diffInput(await walkDiff(make(), { a: '1', b: '2' }), '', 'fixture')
    const shape = (n: DiffNode): unknown => [n.label, n.status, n.weight, n.delta, ...(n.children ? [n.children.map(shape)] : [])]
    expect(buildDiffTree(input, 'max', true).cells.map(shape)).toEqual([
      ['data', 'changed', 24, 8, [['2025', 'added', 8, 8], ['2024', 'unchanged', 16, 0]]],
      ['docs', 'changed', 34, 7, [['intro.md', 'changed', 12, 7], ['guide', 'unchanged', 22, 0]]],
      ['binary.bin', 'unchanged', 256, 0],
      ['README.md', 'touched', 29, 0],
      ['old', 'removed', 40, -40],
    ])
  })
})
