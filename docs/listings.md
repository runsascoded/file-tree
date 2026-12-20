# Listings

What a directory's table shows: row counts, previews in place, the README, and your own cells.

Live: [a directory of tables](https://file-tree.rbw.sh/mock/samples/?view=list&open=events.parquet), with counts and one preview open.

## Row counts

A listing with any row counts gets a `rows` column, next to size. They come from two places:

**The store**, when it knows. Set `rows` on the `Entry`, from a manifest say:

```ts
const store: Store = {
  ...HttpStore('/api/files'),
  list: async prefix => ({ entries: manifest.filter(f => f.dir === prefix).map(f => ({ key: f.key, size: f.size, rows: f.rows, isDir: false })) }),
}
```

`HttpStore` and `createHandlers` pass it through, so a store on the server can do this too.

**The files**, with `countRows`. `parquetRows` reads each parquet file's footer:

```tsx
import { parquetRows } from '@rdub/file-tree/renderers/parquetRows'   // hyparquet

<FileTree countRows={parquetRows} … />
```

It's off by default because it costs a request per file (two if the footer is over 64 KB). Files are counted as they're scrolled to, four at a time. It needs a store that can read ranges. CSVs stay blank, since counting one means reading all of it.

To count another format, pass your own `{ match, count }`:

```ts
const myRows: RowCounter = {
  match: (entry, store) => entry.key.endsWith('.arrow') || parquetRows.match(entry, store),
  count: (store, entry) => entry.key.endsWith('.arrow') ? arrowRows(store, entry) : parquetRows.count(store, entry),
}
```

## Previews in place

`expandable` puts a ▸ at the start of each file's row, which opens a preview below it. The name still links to the file's own page.

```tsx
<FileTree expandable … />
<FileTree expandable={entry => /\.(parquet|csv)$/.test(entry.key)} … />
```

A preview is the same viewer the file's page has, from the same props or registry entry, but shorter: tables show 20 rows a page, and everything scrolls in a box 22em tall (set `--ft-preview-height` to change that). It loads when first opened; closing and reopening keeps it as it was.

Several can be open at once. Each keeps its page, sort and filter to itself, out of the URL. Which rows are open does go there, with `usePersistedState`: `?open=2013.pqt,2014.pqt`.

A viewer of your own gets `embedded: true` in a preview. Use it to show less, and to leave the URL alone (`usePersistedState` is absent too). For height, `max-height: var(--ft-viewer-height, 80vh)` follows the preview's.

## README

With a `markdownRenderer`, a directory's README renders below its listing, as on GitHub. Where READMEs say what the files are, put them first:

```tsx
<FileTree markdownRenderer={renderMarkdown} readmePosition="above" … />
```

Zip and tar listings follow the same setting. [Viewers](viewers.md) has which files count as a README.

## Your own cells

`renderCell` takes over any cell: see [Tables](tables.md#cell--crumb-render-hooks). The `rows` and `modified` columns come and go with the data: `rows` shows when any entry has a count or `countRows` matches one, `modified` when any entry has a date or your `renderCell` returns something for it.
