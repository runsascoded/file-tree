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
