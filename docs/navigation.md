# Navigation

Opt-in ⌘K path search, and view state in the URL.

Live: press ⌘K on [file-tree.rbw.sh](https://file-tree.rbw.sh) or the [MockStore demo](https://file-tree.rbw.sh/mock).

## ⌘K path search — opt-in

`@rdub/file-tree/omnibar` turns the `treeSource` you already pass for dir sizes into a [`use-kbd`] omnibar endpoint: fuzzy search over every path, hits linking where a listing click would.

```tsx
import { HotkeysProvider, Omnibar, useOmnibarEndpoint } from 'use-kbd'
import { treePathEndpoint } from '@rdub/file-tree/omnibar'

function PathSearch({ treeSource }) {
  useOmnibarEndpoint('files', treePathEndpoint(treeSource, { routeBase: '/files' }))
  const navigate = useNavigate()
  // SPA navigation; the Omnibar's default is a full-page `window.location` assignment.
  return <Omnibar onExecuteRemote={e => 'href' in e && e.href && navigate(e.href)} />
}
```

Scope with `path` (a subtree) and register more endpoints for ancestors at lower `priority`, each with `excludePath` set to the nearer scope so nothing lists twice; see `site/src/components/PathSearch.tsx`. The index is enumerated on first query (bounded by `maxNodes`) and cached per source.

## URL state — opt-in

By default `<FileTree>` keeps the dir-listing filter, parquet pagination, and the JSON viewer's search/jq inputs in `useState` (in-memory, no URL writes). Opt in to shareable URL state by passing the bundled hook:

```tsx
import { FileTree } from '@rdub/file-tree/react'
import { useUrlPersistedState } from '@rdub/file-tree/url-state'

<FileTree
  store={store}
  routeBase="/files"
  usePersistedState={useUrlPersistedState}
/>
```

The shipped helper binds:

| Key | Holds |
|-----|-------|
| `q` | filter text: the dir listing's, a table's, or the JSON viewer's search |
| `open` | listing rows [previewed in place](listings.md#previews-in-place), `a,b` |
| `view` | `list` / `tree` / `split` / `diff` on a folder; `text` for a CSV or JSONL shown as text |
| `page` | page of a table or PDF, 1-based, as the pager shows it |
| `rows` | rows per page of a table, when not the default |
| `sort` | sort column, `-` prefix for descending |
| `hide` | hidden columns, `a,b` |
| `table` | SQLite table or view |
| `fold` | collapsed row groups |
| `depth`, `jq` | JSON viewer: expansion depth, jq filter |
| `cw` | resized column widths |
| `cmp` | the [compared](tree-sources.md#compare) snapshots, `from..to`, when not the newest two |

Defaults are omitted from the URL.

### Your own keys

An app with its own params picks file-tree's keys and value codes with `makeUrlPersistedState`, at module scope:

```tsx
import { makeUrlPersistedState } from '@rdub/file-tree/url-state'

export const usePersisted = makeUrlPersistedState({
  keys: { view: 'v', open: 'o', page: 'p', table: 't' },
  codes: { view: { list: 'l', tree: 't', split: 's', diff: 'd', text: 'x' } },
})
// ?view=list&open=a.pqt,b.pqt → ?v=l&o=a.pqt,b.pqt
```

- **Old links**, with `aliases: true`: a renamed key's original name is still read, and rewritten to the new one on load. Off by default, and only for renames that shorten keys the app doesn't use itself: an app that renames `q` to `fq` to free its own `?q=` would otherwise have file-tree read the app's `?q=` and move it to `?fq=`.
- **Collisions throw** when the hook is made: two of file-tree's keys on one URL key, or a rename whose old name another key now uses.
- **Collisions with the app's keys are reported**, not thrown: file-tree's params register with `use-prms` under the owner `file-tree`, so a key the app also uses gets a `conflicts` entry in reflection and a console warning (`[use-prms] ?t= is registered by the app and file-tree…`). While any file-tree component using the hook is mounted, all of file-tree's keys are declared, not just the ones that component reads, so a clash shows even before the page that would hit it. To declare them for the app's whole lifetime, call `usePersisted.declare()` at startup.
- **`codecs`** takes `{ encode, decode }` for values that aren't a fixed set; the [Runs demo] golfs sort and hidden-column lists to one character per column.
- **Links:** `usePersisted.params({ table: 'stations', q: 'x' })` builds query params with the same keys and codes, and `usePersisted.urlKey('page')` names one key.
- **Reflection:** each key registers a label and description with `use-prms` (`FILE_TREE_PARAMS`), so [`use-kbd`]'s "URL parameters" view (⌘K → "URL parameters") lists them as "Page `p=2`", "Sort `s=-value`", rather than bare keys. Since all keys are declared, it lists the ones the current page doesn't use too, as "not set".

`@rdub/file-tree/url-state` is the only path in the lib that imports `use-prms` — consumers who don't import it tree-shake the dep out. Bring-your-own (nuqs, your own `URLSearchParams` hook, etc.) by passing a function matching the `PersistedState` signature:

```ts
type PersistedState = <T extends string | number>(
  key: string,
  defaultValue: T,
) => [T, (value: T) => void]
```

[`use-kbd`]: https://github.com/runsascoded/use-kbd
[Runs demo]: https://file-tree.rbw.sh/runs
