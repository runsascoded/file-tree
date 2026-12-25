# Tree sources, and the treemap they feed

*A third source seam — recursive sizes over a scanned tree — and the disk-tree
viz that renders it. The seam is the reason the viz is worth doing carefully.*

## The gap, stated plainly

A directory row in the listing shows `—` for its size (`DirListing.tsx:204`,
`e.isDir ? '—' : fmtSize(e.size)`). It has to: `Store.list(prefix)` returns a
prefix's immediate children and *their own* sizes, and file-tree never holds
more than the level you're looking at. A subtree total is not knowable from a
lazy, ranged, one-level-at-a-time `Store` without walking the whole subtree —
which is a **scan**, a distinct thing with its own cost, storage, and lifetime.

That single missing number — a directory's recursive size — is the whole
difference between the browser we have and a treemap. A treemap is nothing but
recursive sizes laid out as nested rectangles; give the dir view access to them
and the map falls out, and the `—` cells fill in as a side effect.

## The two halves already exist, in two repos, unjoined

**disk-tree** (`~/c/disk-tree`, "DT") is the scan half. A Python engine walks a
filesystem or bucket, rolls sizes up bottom-up (one row per file *and per
directory*, the directory rows carrying the recursive totals), stores each scan
as a timestamped parquet blob with a SQLite metadata row, and serves subtrees,
history and diffs over HTTP. It already ships the viz half too: `@disk-tree/react`
is a **chart-lib-free, accessor-based** React widget library whose `<Treemap>`
is generic over an opaque node type `T` — "marin's dense per-path node and
disk-tree's `{path,size,kind,children}` node share this component"
(`packages/react/src/Treemap.tsx:7-12`).

**marin-gcs-usage** (`~/c/oa/marin-gcs-usage`, the `gcs`/`cw-s3` branches) already
runs *both* libraries — DT's `<Treemap>` as its dashboard, and our `<FileTree>`
(pinned `#5709d4e`) as the raw scan browser at `/files`. But they sit side by
side sharing only a bucket and a `← treemap` link. The treemap reads
`/api/subtree` + snapshot JSON; the file browser reads `/v1/files` via
`createHandlers` over an `S3Store`. Nothing connects "the directory I'm browsing"
to "the rectangle in the treemap." Closing that gap — for marin, and for the
~dozen other consumers who today get only the browser — is what this spec is for.

## Prior art we're deliberately reusing, not rebuilding

`@disk-tree/react`'s `<Treemap>` is already the component we'd otherwise write,
and it's already shaped for a foreign data source:

- Generic `TreemapProps<T>` (`Treemap.tsx:31-222`): every field is reached
  through an accessor — `getSize`, `getChildren`, `getLabel`, `hasChildren`,
  `loadChildren(n, path) => Promise<T[]>`, `cellHref`, `onCellClick`,
  `onPathChange`, `renderTooltip`, `formatSize`, plus `colorForCell`/`lens`
  hooks (which is how DT paints its diff view).
- Lazy drill is built in: `hasChildren` + `loadChildren` (one fetch per drill,
  cached by `getId`), so a source that answers a bounded depth serves deep trees
  without shipping them whole (`Treemap.tsx:51-74`, `:462-511`).
- It is **dependency-free** (React + local modules only); the d3 peers are for
  the separate `@disk-tree/react/voronoi` subpath and are optional.

So we do **not** vendor a treemap. We wrap this one, adapt our neutral node to
its accessors, and pin it — which also makes the DT⇄FT relationship
bidirectional (they get our browser; we get their map). Packaging caveat in
[§ Depending on the treemap package](#depending-on-the-treemap-package).

## The seam: `TreeSource`, a third sibling to `Store` and `TableSource`

file-tree already has two source abstractions, and this is the third:

| seam | answers | impls |
| --- | --- | --- |
| `Store` | "list a prefix, read bytes `[o,o+n)`" | R2, S3, GCS, HTTP, Mock, Multi |
| `TableSource` | "give me rows `[o,o+n)`, sorted/filtered" | sqlite, http |
| **`TreeSource`** | "a recursively-sized tree, over time, diffable" | **walk, snapshot, http, disk-tree** |

Why its own interface, and not either existing one:

- **Not a `Store` capability.** Hard rule (`CLAUDE.md`): backend-specific and
  view concerns stay off `Store`; the `Store` interface is all the UI/server
  know. Recursive sizes are not something every store can produce — they require
  an external, expensive, *stateful* scan. Bolting `stat`/`tree` onto `Store`
  would force every backend to answer a question most can't, and would smuggle a
  view concern into the storage layer. `TreeSource` is a *separate* thing a
  consumer wires up when they have a scan, exactly as they wire a `Store` when
  they have a bucket.
- **Not a `TableSource`.** A scan's rows *are* a table (they're literally a
  parquet of `path,size,parent,depth,…`), and a "flat table of the scan" is a
  fine bonus view — but `TableSource.page(offset,limit,sort,filter)` is flat
  pagination, the wrong shape for **hierarchical drill**. And a tree has two
  axes a table doesn't: a **time axis** (snapshots) and a **diff**. Different
  capabilities, different access pattern. Sibling, not subtype. (A
  `treeSourceAsTable(src)` adapter can expose the rows through `TableSource` for
  the flat view; that's additive.)

The family philosophy carries over intact: **capability-gated chrome** (hide a
control rather than offer one that lies), **local/remote symmetry** (the same
viewer over a browser walk or an HTTP endpoint), and **one wire protocol** with
matched client/server halves — the three properties the SQLite work established.

## The interfaces

Field names are camelCase in TS; the wire and DT's parquet use snake_case
(`n_desc`, `n_children`, `mtime_mean`), so the http/snapshot/disk-tree impls map
at the boundary — the same snake→camel hop DT's own `buildDTNodes` does
(`ScanDetails.tsx:641-653`).

```ts
/** One node in a scanned tree. A file, or a directory whose `size` is the
 *  recursive subtree total. Mirrors disk-tree's `Row`
 *  (storage/base.py columns: path,size,mtime,kind,parent,uri,n_desc,n_children,depth). */
export interface TreeNode {
  /** Key relative to the tree's root. `''` is the root itself. */
  path: string
  /** Basename, for labels. Derived from `path` when a source doesn't send it. */
  name: string
  kind: 'file' | 'dir'
  /** Bytes. For a `dir`, the recursive total; `null` when a partial scan
   *  couldn't compute it (DT's `scan_status: 'partial'`). */
  size: number | null
  /** Immediate children count. `> 0` on a dir is the "drillable" signal. */
  nChildren?: number
  /** Descendant count (files + dirs). Tooltip/label material. */
  nDesc?: number
  /** Newest descendant mtime, epoch seconds. Age/staleness lens input. */
  mtime?: number | null
  /** Size-weighted mean mtime (DT `--mean-mtime` scans). Preferred age signal. */
  mtimeMean?: number | null
}

/** What a source can do, so the viewer renders only chrome that works — the
 *  same discipline as `TableSourceCapabilities`. */
export interface TreeSourceCapabilities {
  /** More than one snapshot may exist; `snapshots()` is meaningful. */
  history: boolean
  /** `diff()` is supported. */
  diff: boolean
  /** `scan()` can dispatch a fresh scan. */
  scan: boolean
  /** `children({depth})` can fetch a bounded subtree lazily. `false` means the
   *  whole tree arrived in one `children()` and drill is in-memory. */
  lazy: boolean
}

/** A point in a tree's history. `id` is opaque (DT: a scan id or ISO time). */
export interface Snapshot { id: string; time: string; size?: number | null }

/** One level of the tree: the viewed node and its immediate children. */
export interface TreeLevel {
  node: TreeNode
  children: readonly TreeNode[]
  /** Which snapshot answered, when the source has history. */
  snapshot?: string
}

export interface ChildrenRequest {
  /** The node to expand. Absent ⇒ root. */
  path?: string
  /** Prefetch this many levels below `path` (treemap wants ~1–2). Default 1. */
  depth?: number
  /** Read this snapshot rather than the newest. */
  snapshot?: string
}

/** A diffed node. `status` is DT's enum verbatim. */
export interface TreeDiffNode {
  path: string
  name: string
  kind: 'file' | 'dir'
  status: 'added' | 'removed' | 'changed' | 'touched' | 'unchanged'
  sizeA: number | null
  sizeB: number | null
  nDescA?: number | null
  nDescB?: number | null
}

export interface ScanJob {
  id: string
  status: 'pending' | 'running' | 'completed' | 'failed'
  /** Items found so far / throughput, when the backend streams progress. */
  itemsFound?: number
  error?: string | null
}

export interface TreeSource {
  readonly capabilities: TreeSourceCapabilities
  /** The viewed node + its immediate children (optionally deeper). This is
   *  the one method every source implements; it is exactly `<Treemap>`'s
   *  `loadChildren` need. */
  children(req?: ChildrenRequest): Promise<TreeLevel>
  /** Timestamped scans, newest first. `[]` (and `history:false`) when the
   *  source has no history. */
  snapshots?(): Promise<readonly Snapshot[]>
  /** Diff two snapshots under `path`. */
  diff?(req: { a: string; b: string; path?: string; depth?: number }): Promise<{
    node: TreeDiffNode
    children: readonly TreeDiffNode[]
  }>
  /** Dispatch a scan; poll `scanStatus`. What this *does* is the impl's
   *  business — POST to a Flask server, enqueue a Queue, `workflow_dispatch`
   *  a GH Action — the viewer never learns which. */
  scan?(req?: { path?: string }): Promise<ScanJob>
  scanStatus?(id: string): Promise<ScanJob>
}
```

One tree = one `TreeSource`. There is no `TreeCatalog`: a bucket has one tree,
and a second independently-scanned root is simply a second source. (Contrast
`TableCatalog`, which exists because one `.db` file holds many tables.)

## Three implementations, mirroring the three SQLite modes

### 1. `walkTreeSource(store, opts?)` — Layer 0, no new infrastructure

Recursively `list()` a `Store` and roll sizes up in JS. Powers the treemap for
small/medium trees with **zero Python and zero backend** — the tier that makes
this a drop-in for every current `<FileTree>` consumer.

The honest tension: cheap lazy listing gives you tree *shape* per level, but a
directory's recursive *size* needs the whole subtree walked. So Layer 0 walks
the subtree under the viewed node once, caches it, and serves levels from
memory — bounded by `maxNodes` / `maxBytesListed` (default e.g. 50k nodes).
Above the cap it declines with a typed "too big to walk live — point me at a
snapshot" error, the same honesty as CSV's `fullLoadMaxBytes`. `capabilities:
{ history:false, diff:false, scan:false, lazy:true }` (lazy per drilled subtree).

### 2. `snapshotTreeSource({ store, path } | { baseUrl, path })` — Layer 1

Read precomputed rollup rows from a bucket — DT's `snapshots/<id>/tree.parquet`
(or a `tree.json`). History + diff, **no live compute**; this is the mode
marin-gcs already runs by hand. DT's parquet is *built* for this: sorted
`(depth,path)` in 64K-row groups with `path_prefix_bounds` giving "descendant of"
as a min/max-prunable range predicate (`storage/base.py:20-29`). So `children()`
is a depth==d + path-prefix predicate over the parquet — readable with hyparquet
row-group pruning, or (nicely) by pointing our own `TableSource`/SQLite VFS at it
and reusing the block cache from `specs/sqlite-and-table-sources.md`. `snapshots()`
reads a `snapshots.json` index; `diff()` reads `diffs/<a>-<b>.parquet`.
`capabilities: { history:true, diff: <diffs present>, scan:false, lazy:true }`.

### 3. `httpTreeSource({ baseUrl })` + `createTreeHandlers(...)` — Layer 2

The remote protocol, symmetric to `createTableHandlers`. Client `httpTreeSource`
speaks our neutral endpoints; `createTreeHandlers(source, opts)` mounts them in a
Worker/Node beside `createHandlers`. Endpoints (all GET, JSON):

```
/children?path=&depth=&snapshot=   → TreeLevel
/snapshots                          → { snapshots: Snapshot[] }
/diff?a=&b=&path=&depth=            → { node, children }
/scan            (POST) ?path=      → ScanJob
/scan/status?id=                    → ScanJob
```

`createTreeHandlers` wraps *any* `TreeSource`, so the server can sit over a
`snapshotTreeSource` (serve a bucket's snapshots), a `walkTreeSource` (walk R2 in
the Worker), or a scan dispatcher. `scan()` dispatch is a consumer-provided
`scanner(path) => Promise<jobId>` + `status(jobId)` callback — file-tree never
learns the backend, exactly as it never learns a `Store`'s.

### 3′. `diskTreeTreeSource({ baseUrl })` — the existing-DT adapter (removed)

DT's live Flask server already exposed a near-complete `TreeSource`: `/api/scan?
uri=&depth=N` returned `{root, children, rows}` of `Row`s, `/api/scans/history`,
`/api/compare`, `/api/scan/start` + `/api/scan/status/<id>` + the SSE progress
stream. A thin client mapped those endpoints onto `TreeSource`, so a live DT server could light up with no server change.

It was built, then removed on 2026-12-24: disky deleted the Flask server in `176a0c3` (2026-10-01) because no deployment ran it, so the adapter had nothing left to talk to. disky's site now serves `/api/subtree`, which returns a view already folded to fit a pixel size (`w`, `h`, `minArea`), behind a viewer login. That is not a plain children-of-a-path API, so it is not a good `TreeSource` backing.

## The treemap renderer + FileTree integration

The treemap is a **directory-level alternate view**, not a `Parsed` file kind.
It hangs off `Body`'s `case 'dir'` (`FileTree.tsx:213`).

**`renderers/treemap.tsx`** — `<TreemapView source, path, usePersistedState>`,
lazy-loaded (its own chunk, like the sqlite/parquet viewers), wrapping
`@disk-tree/react`'s `<Treemap<TreeNode>>`. Accessor mapping:

| `<Treemap>` prop | our wiring |
| --- | --- |
| `getSize` | `n => n.size ?? 0` |
| `getChildren` | `n => n.__children` (cached level, if prefetched) |
| `hasChildren` | `n => n.kind === 'dir' && (n.nChildren ?? 0) > 0` |
| `loadChildren` | `n => source.children({ path: n.path, snapshot }).then(l => l.children)` |
| `getLabel` | `n => n.name` |
| `formatSize` | `fmtSize` (our existing `react/fmt`) |
| `cellHref` | `n => \`${routeBase}/${keyToSplat(n.path)}\`` — drilling the map navigates the browser |
| `renderTooltip` | size · nDesc · mtime |
| `colorForCell`/`lens` | age lens (mtime) and, in diff mode, the diverging status color |

**`FileTree` gains `treeSource?: TreeSource | ((prefix: string) => TreeSource)`.**
When present, the dir view gets:

- **Real dir sizes.** `DirListing` fills its `—` cells from
  `source.children(prefix)` rollups (one call per directory shown, or a single
  `children({depth:1})` for the whole level).
- **A list↔treemap toggle** in the dir header, URL-persisted (`?view=treemap`),
  the same shape as the sqlite demo's engine toggle.
- **Snapshot / compare / rescan chrome**, capability-gated: a snapshot dropdown
  only if `capabilities.history`; a compare toggle only if `diff`; a "rescan"
  button (calls `scan()`, polls `scanStatus`, shows progress) only if `scan`.

Nothing above imports a storage backend or a scan engine — `TreeSource` is the
only thing the dir view knows, mirroring how `Store` is the only thing the
listing knows.

## The deployment reality (say it in the spec, not around it)

"One-click deploy DT's scan infra" is true only at Layers 1–2, which are Python.
Be honest about the tiers:

- **Layer 0** (walk): zero Python, works today for every consumer, bounded to
  trees small enough to walk live. The "dozens of apps for free" tier.
- **Layer 1** (snapshot): a scan job — cron, GH Action, GCP Batch, a Fly machine
  — publishes `snapshots/<id>/{tree,diffs,snapshots.json}` to the same bucket the
  `Store` already serves. FT reads them; no live Python at request time. Big
  trees, history, diff.
- **Layer 2** (dispatch): the rescan button wired to whatever the consumer has.
  Full DT power (attribution, staleness, monoid sums) lives in DT proper.

FT owns the interface, the walk/snapshot/http impls, `createTreeHandlers`, and
the treemap wiring. DT owns the scan engine.

The snapshot format was DT's at first (`disk-tree snapshots`). disky removed that command in `360be7d` (2026-10-01), along with the Flask server, so file-tree now owns snapshot layout version 1 (documented in `docs/tree-sources.md`).

## Depending on the treemap package

The package was renamed twice after this was written: `@disk-tree/react` → `@rdub/treemap` (`046514b`) → `@open-athena/treemap`, now built by disky's `dist/treemap` branch and published to npm. What follows is the original plan; the Status section has the current pin.

`@disk-tree/react` was **source-only** at first: `main`/`types` → `./src/index.ts`,
no build/dist, `files: [src]`, ESM (`packages/react/package.json`). A consumer's
Vite compiles the TS fine, but that shape doesn't pin cleanly for a `tsup`-built
library like ours. Plan:

- Treat it as an **optional peer** (like `wa-sqlite`, `hyparquet`, `jq-web`):
  `renderers/treemap` is `external`, in its own chunk, imported only when opened.
  Add it as a devDependency so our own typecheck/build of the wrapper resolves.
- Ask DT to publish a **dist branch via `npm-dist`** (the standard tool), so
  external consumers — us, and anyone — pin by SHA the way they pin every other
  `@rdub` dep. Recorded as Half C of the DT spec. Until then, consumers who want
  the treemap install `@disk-tree/react` from its repo directly.
- `<Treemap>` itself pulls no d3; only `@disk-tree/react/voronoi` does, and we
  don't use it. So the treemap chunk stays dependency-light.

## Demo + testing

- **Demo** (`site/`): `walkTreeSource` over the existing mock fixture tree, with
  the list↔treemap toggle — proving Layer 0 with no backend, the same way the
  SQLite viewer proved itself before any consumer touched it. Then a committed
  snapshot fixture for Layer 1, and the dev-middleware `createTreeHandlers` for
  Layer 2 (mirroring the sqlite engine toggle).
- **`runTreeSourceConformance(makeSource)`** — a harness beside the `Store` one
  (`src/test/conformance.ts`). The canonical `CONFORMANCE_FIXTURE` tree has
  *known* recursive sizes, so a walk/snapshot/http source is asserted against
  exact rollups (per the testing rules: parse to structure, compare equality —
  no substring checks). Every new `TreeSource` adds a one-line vitest file, same
  contract as new `Store`s.

## Non-goals / guardrails

- No recursive-size or scan capability on `Store`. `TreeSource` is separate.
- Don't vendor a treemap; wrap `@disk-tree/react`.
- `e instanceof Error && e.name === '…'` for the "too big to walk" / "no such
  snapshot" typed errors — never `instanceof`, per the subpath-bundle rule.
- The flat "table of the scan" view is a `treeSourceAsTable` bonus, not core.

## Open questions

- **Snapshot identity across sources.** DT keys scans by `(path, time)` and by
  integer id. Is `Snapshot.id` the id, the ISO time, or a content digest? A
  digest would let the Layer-1 reader reuse the block cache's version keying
  (`specs/sqlite-and-table-sources.md`) for free; DT emits ids/times. Probably:
  `id` opaque, `time` for display, and the http/snapshot impls pass `id` as the
  cache version.
- **How much of the level to prefetch.** `children({depth:2})` cuts drill
  latency but inflates the first payload. DT defaults `depth=2`; adopt that and
  expose it.
- **Diff rendering.** ~~Reuse `<Treemap>` + a diverging `lens`?~~ Settled:
  disky moved its compare view into the treemap package as `<DiffTreemap>`
  (`buildDiffTree`, `churn`, `divergingColor`), so file-tree adapts
  `diff()` to its `DiffInput` rather than re-deriving a lens. See Status.
- **Does the `—` fill want its own capability?** Filling dir sizes calls
  `children()` per level even when the user never opens the map. Cheap for a
  snapshot/http source, a full walk for Layer 0. Maybe gate the auto-fill behind
  `lazy===false || capabilities.history` and otherwise fill on demand.

## Status

**Built — the interface, Layer 0, and the dir-size fill:**

- `src/renderers/treeSource.ts` — the seam: `TreeNode`, `TreeSource`,
  `TreeSourceCapabilities`, `Snapshot`, `TreeLevel`, `TreeDiffNode`, `ScanJob`,
  and `TreeTooLargeError` (name-based, per the subpath-bundle rule).
- `src/renderers/walkTreeSource.ts` — Layer 0. Recursively walks a `Store`,
  rolls sizes/mtime up in JS, caches each walked subtree *and* every descendant
  dir (so drills are cache hits), coalesces concurrent walks, and throws
  `TreeTooLargeError` past `maxNodes` (default 50k) without caching the partial.
  `capabilities: { history:false, diff:false, scan:false, lazy:true }`.
- `src/test/treeConformance.ts` — `runTreeSourceConformance`, ground truth by
  independent prefix-sum over `CONFORMANCE_FIXTURE` (can't share a bug with the
  walk). Every future `TreeSource` adds a one-line vitest file.
- `<FileTree treeSource>` fills `DirListing`'s `—` cells with recursive sizes
  (`useDirSizes`), keyed by store key via `keyToSplat`; a `TreeTooLargeError` or
  any failure silently keeps the `—`. File sizes still come from the store.
- Exports (`/react` re-exports `walkTreeSource` + the types; subpaths
  `./renderers/treeSource`, `./renderers/walkTreeSource`, `./test/treeConformance`),
  tsup entries, tests: 233 unit (+12), 45 e2e (+1, asserts a dir's rolled-up
  size renders). Demo: `walkTreeSource(store)` over the mock fixture — verified
  in-browser, dir rows show recursive totals (`docs/` = 459 B = 120+207+132).

**Built — the `<Treemap>` wrapper + list↔treemap toggle:**

- `src/renderers/treemap.tsx` — `<TreeMapView source={TreeSource}>` wraps
  `@disk-tree/react`'s generic `<Treemap<TreeNode>>` through a handful of
  accessors + a `path → children` cache that `getChildren` reads synchronously
  as `loadChildren` fills it; the map drives its own lazy drill (click a dir
  tile to descend), so it needs no router. `@disk-tree/react` is an *optional
  peer*, statically imported here and marked `external`, so it never lands in
  the main bundle — a consumer installs it and lazy-loads this subpath.
- `<FileTree treemapRenderer={…} treeSource={…}>` gains a **list / map / split**
  toggle in the dir view (`DirView`/`ViewToggle`), persisted to `?view=tree` /
  `?view=split` via the same `usePersistedState` everything else uses.
  `treemapRenderer` is pluggable (like `parquetRenderer`) so the core never
  imports the peer. `split` stacks the listing above a shorter (`45vh`) map off
  the one shared `treeSource` — `TreemapRendererProps` grew an optional `height`
  for that. **Cross-highlight ("scrub"), table → map**, is built: `DirView` owns
  an ephemeral `hovered` path, `DirListing` fires `onHoverPath` on row
  enter/leave (and lights the matched row), and `<TreeMapView>` takes
  `highlightedPath` and passes a `lens` that rings the matched tile white — safe,
  since non-matches are left unchanged, so a drilled-elsewhere map never dims
  wrongly. The **map → table** half is built too: DT added `onCellHover`
  (disky `78f1fc2`, from `specs/done/treemap-cell-hover.md`), `<TreeMapView>`
  forwards it as `onHoverPath`, and the row highlight completes the loop.
- The pin: DT added an npm-dist `package_dir` input that flattens the treemap package to the dist branch's root, so a `github:<repo>#<dist-sha>` spec resolves it directly. file-tree and the site now pin `@open-athena/treemap` at `github:Open-Athena/disky#fe41b38` (`0.1.1-dist.c978064`, 2026-12-08), moved from `@rdub/treemap` at `runsascoded/disk-tree#b047e37` (2026-09-04) on 2026-12-24. The Dec 8 build is ahead of npm `0.1.1` (2026-10-19): it adds `cellHref`, `spotlight` and canvas hover rings. It is ESM-only with a built `dist/`, and its root entry imports only React (the d3 peers are optional, for `./voronoi`). `--frozen-lockfile` CI fetches the same tarball.
- Exports: subpath `./renderers/treemap`, `/react` re-exports the
  `TreemapRenderer`/`TreemapRendererProps` types (not the component — it pulls
  the peer). Demo passes `treemapRenderer={TreeMapView}`; e2e asserts the
  toggle renders the map, drills `samples`→`catalog.sqlite`, and restores the
  list. 233 unit, 35 e2e (+1 treemap), verified in-browser.

**Built — Layers 1 & 2** (DT published its snapshot contract in disky
`790d943`, 2026-08-31 — its spec's B1, and B2/B3 were already live):

- `src/renderers/snapshotTreeSource.ts` — `snapshotTreeSource({ store, path,
  root?, snapshot?, rootLabel?, compressors? })` reads a published snapshot library
  (`<path>/snapshots.json` + `snapshots/<id>/tree.parquet`, layout version 1)
  through **any `Store`**. A level is one `(depth, path-prefix)` range per
  depth (`[P/, P0)`, DT's `path_prefix_bounds`); row-group min/max stats on
  `depth` + `path` prune it (path stats trusted only in single-depth groups,
  compared in code-point = UTF-8 byte order), and only the surviving groups
  are fetched and decoded via hyparquet (`metadata` parsed once per
  snapshot, only the `TreeNode` columns projected). `depth` > 1 prefetches
  and caches every fully-read descendant level. Snapshots are immutable, so
  levels cache forever (failures aren't cached). `snapshots()` newest first;
  default snapshot = newest, or the `snapshot` option (pins a whole view —
  listing sizes + treemap — without threading it through each call). A
  multi-root index requires `root`. Int64 columns arrive as `bigint` →
  `Number`. `n_desc` passed through as DT reports it (includes self for
  imported scans — "subtree node count", advisory).
  `capabilities: { history:true, diff:true, scan:false, lazy:true }`.
- **`diff()` is derived, not read**: `diffLevels(levelA, levelB)` (new, in
  `treeSource.ts`, with `diffStatus`/`diffNode`) joins one level of two
  snapshots with DT's status rules (one side → added/removed; size, n_desc
  or kind → changed; mtime only → touched). This works for **any** pair,
  whereas DT's `-d` diff blobs only cover consecutive published snapshots
  and store only changed rows + "context" siblings — so the blobs are not
  read at all. (A possible optimization for huge trees: read the blob when
  the pair has one. Not needed at level granularity.)
- `diskTreeTreeSource`, the adapter over DT's Flask API, was built here and removed on 2026-12-24 after disky deleted that server (see §3′).
- `src/renderers/httpTreeSource.ts` + `src/server/tree.ts` — FT's own
  protocol, as speced above (`GET /children`, `/snapshots`, `/diff`,
  `/scan/status`; `POST /scan`; `OPTIONS` preflight). `createTreeHandlers(
  source, { basePath, corsOrigin, scanner?, maxDepth? })` wraps any
  `TreeSource`; `scanner` supplies dispatch when the source has none. Typed
  errors cross the wire by `name` (`NotFoundError`/`SnapshotNotFoundError` →
  404, `TreeTooLargeError` → 413 + `nodesWalked`) and `httpTreeSource`
  re-throws the same class. Capabilities are **declared** client-side
  (default: plain lazy tree), and methods for undeclared ones are omitted —
  the client can't discover them synchronously.
- `src/renderers/parquetCompressors.ts` — `defaultCompressors`/
  `withDefaultCompressors` moved out of `parquetData.ts` (re-exported there)
  so non-React readers don't pull the hooks.
- Tests (+56 unit: 343 → 399): conformance for snapshot (64K-row-group and 3-row-group
  libraries) and http over both a walk and a snapshot
  library; plus history, derived diffs (every status), typed errors,
  pinning, prefetch caching, `rowSpans` pruning, multi-root refusal, URL
  construction, scan dispatch. Fixtures: `test/fixtures/
  gen-snapshots.py` runs **DT's own** `import` + `snapshots -a` (needs a
  `disk-tree` binary from before disky's `360be7d`) to publish `test/fixtures/snapshots/` (newest scan =
  `CONFORMANCE_FIXTURE`; older scan has one of each diff status) and a
  3-row-group copy `snapshots-rg3/`.
- Exports: subpaths `./renderers/{snapshot,http}TreeSource`,
  `./renderers/parquetCompressors`, `./server/tree`; `/react` re-exports
  `httpTreeSource`, the diff helpers,
  `SnapshotNotFoundError`, and all tree types — but only the *types* of
  `snapshotTreeSource` (it pulls the optional `hyparquet` peer).
- Demo: `/snapshots` (`site/src/routes/SnapshotDemo.tsx`) —
  `snapshotTreeSource` over an in-browser-built library of two scans of the
  `/mock` tree (`site/src/fixtures/snapshots.ts`, DT's layout written by
  `hyparquet-writer` in 8-row groups), a demo-level snapshot picker, and
  the split treemap. e2e `snapshot-demo.spec.ts`: newest rollups agree with `/mock`'s live walk (`docs/` 4.8 KB);
  picking the older scan changes sizes and shows its since-deleted `tmp/` as
  a map tile with no listing row.
- **Compare mode in `<FileTree>`**, shown when the source has `diff` and at
  least two snapshots: a fourth view (`?view=diff`), `from`/`to` pickers
  (newest two by default; the pair persists as `?cmp=a..b` only when it
  isn't), and `<DiffList>` (`src/react/DiffList.tsx`, no peer): one
  `diff()` level, rows by signed Δ, green/red Δ, `added`/`removed`/`touched`
  tagged after the name. `diffRenderer={DiffMapView}`
  (`@rdub/file-tree/renderers/diffTreemap`) puts the peer's `<DiffTreemap>`
  above it, fed by `walkDiff` (`src/renderers/treeDiff.ts`): `diff()` at
  the base, then changed dirs in waves, biggest |Δ| first, up to `maxLevels`
  (48) reads, the rest `pruned` and fetched on drill via `fetchSubtree`;
  unchanged children past `unchangedTop` (24) per dir summed into
  `unchangedRest`; `countDelta` from `nDesc`. `diffInput` maps a walk to
  `DiffInput`. Drills (table row or map cell) keep `view`/`cmp`; a map
  drill in tree/split view now keeps `view` too, via the hook's `params`.
  Unit `test/tree-diff.test.ts` (walk order, pruning, fillers, subdir base,
  `buildDiffTree` over the result); e2e `snapshot-demo.spec.ts` (Compare
  rows exactly, the map's churn strip, pair in/out of the URL, drill by
  row and by cell). The demo's diff table is gone; its snapshot pin picker
  stays, as the history half of the chrome.

**Not built yet:**

- **Snapshot / rescan chrome in `<FileTree>`**, capability-gated: a
  snapshot dropdown when `history` (the `/snapshots` demo's picker stands
  in for it), a rescan button (`scan()` + `scanStatus()` polling) when
  `scan`.
- A writer for snapshot libraries, now that file-tree owns the format: the demo's in-browser writer (`site/src/fixtures/snapshots.ts`) promoted to a library export or a CLI, so a scan job can publish one without disky.
- A demo/dev-middleware mount of `createTreeHandlers` (the SQLite engine
  toggle's analogue) — the protocol is covered by unit tests only.

Companion: `~/c/disky/specs/done/file-tree-integration.md` (the reciprocal half — DT adopts `<FileTree>`, published the snapshot contract, ships the treemap dist branch).
