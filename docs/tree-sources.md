# Tree sources

Live: [Snapshots](https://file-tree.rbw.sh/snapshots) (history and diffs) and the [MockStore demo](https://file-tree.rbw.sh/mock) (walked sizes and the treemap).

A `TreeSource` answers what a `Store` can't: a directory's recursive size, over time, diffable. Pass one as `<FileTree treeSource>` and dir rows show rolled-up sizes instead of `—`; add `treemapRenderer={TreeMapView}` (`@rdub/file-tree/renderers/treemap`, peer `@open-athena/treemap`) for a list / map / split toggle. Three impls:

| Source | Reads | `history` / `diff` / `scan` |
|---|---|---|
| `walkTreeSource(store)` | Recursively `list()`s any `Store`, rolls up in JS (capped by `maxNodes`) | – / – / – |
| `snapshotTreeSource({ store, path })` | A [snapshot library](#snapshot-libraries) (`snapshots.json` + `snapshots/<id>/tree.parquet`) through any `Store`; row-group stats prune each level read (peer: `hyparquet`) | ✓ / ✓ (any pair, derived) / – |
| `httpTreeSource({ baseUrl })` | `createTreeHandlers(source)` (`@rdub/file-tree/server/tree`), serving any of the above | as declared |

```ts
import { snapshotTreeSource } from '@rdub/file-tree/renderers/snapshotTreeSource'

// A bucket holding `scans/snapshots.json` + `scans/snapshots/<id>/tree.parquet`:
const treeSource = snapshotTreeSource({ store, path: 'scans' })   // newest scan; `snapshot: '<id>'` pins one
```

In split view the two halves point at each other: hovering (or tapping) a row rings its tile, and hovering a tile lights its row. Clicking a file's tile pins it; clicking anywhere else, or Esc, lets it go. A folder's tile opens the folder, as its row does.

## Compare

A source with `diff` (a snapshot library, or `httpTreeSource` over one) adds a fourth view, Compare (`?view=diff`): two pickers for the snapshots to compare, newest two by default, and a table of the folder's children, sized before and after. Rows run from the biggest growth to the biggest shrink, unchanged ones dimmed; Δ is green where a row grew, red where it shrank. Folders open in Compare, keeping the pair; a removed file has no page to open. The table is `<DiffList>` (`/react`), and needs no peer.

Add `diffRenderer={DiffMapView}` for a diff treemap above it:

```tsx
import { DiffMapView } from '@rdub/file-tree/renderers/diffTreemap'

<FileTree store={store} treeSource={snapshotTreeSource({ store, path: 'scans' })} treemapRenderer={TreeMapView} diffRenderer={DiffMapView} />
```

That's the peer's `<DiffTreemap>`, the one [disky] draws its scan diffs with: tiles sized by the larger of before and after, colored by change, the root strip summing growth (▲), shrink (▼) and net (Δ). `walkDiff` fills it from `diff()`, one level per call, reading changed folders biggest change first until `maxLevels` (48) reads; a folder past the budget is marked unread and reads when you open it. Unchanged children past `unchangedTop` (24) per folder become one filler tile. `diffInput` turns a walk into the peer's `DiffInput`, for a page that draws `<DiffTreemap>` itself.

## Snapshot libraries

A snapshot library is a directory of precomputed rollups, one parquet per scan, that any `Store` can serve:

```
<path>/snapshots.json                index: { version: 1, columns, snapshots: [{ id, path, time, size, n_desc, n_children, tree }] }
<path>/snapshots/<id>/tree.parquet   one row per file and per dir; dir rows carry recursive totals
```

Each `tree.parquet` has columns `path, size, mtime, kind, parent, uri, n_desc, n_children, depth` (plus an optional `mtime_mean`). `path` is relative to the scan root (whose row is `.`). Rows are sorted by `(depth, path)` so the footer's row-group statistics can prune a level read down to a group or two.

The layout started as [disky]'s `disk-tree snapshots` output. disky has since removed that command, so file-tree now owns layout version 1 (`SNAPSHOT_LAYOUT_VERSION`). [`site/src/fixtures/snapshots.ts`][snapshots.ts] writes one in the browser with `hyparquet-writer`, for the `/snapshots` demo.

New sources opt into `runTreeSourceConformance` (`@rdub/file-tree/test/treeConformance`). See [`specs/tree-sources-and-treemap.md`](https://github.com/runsascoded/file-tree/blob/main/specs/tree-sources-and-treemap.md).

[disky]: https://github.com/Open-Athena/disky
[snapshots.ts]: https://github.com/runsascoded/file-tree/blob/main/site/src/fixtures/snapshots.ts
