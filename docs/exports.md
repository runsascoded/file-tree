# Subpath exports

Every entry point, and the optional peer each one needs.

| Path | What |
|---|---|
| `@rdub/file-tree` | `Store` types, `NotFoundError`, `ZipEntry` types, `compareKeys` (key order) |
| `@rdub/file-tree/react` | `<FileTree>`, `<DirListing>`, `<TextViewer>`, `<Breadcrumb>`, `<MediaViewer>`, `<ZipEntryList>`, `<ZipEntryPreview>`, `<DiffList>`, `parsePath`, `asyncBufferFromStore`, `breakable`, `Tip`/`TooltipProvider`/`TooltipProps` ([tooltips](theming.md#tooltips)), `AUDIO`/`CODE_LANG`/`MarkdownRenderer`/`ParquetRenderer`/`ViewerActionCtx`/`CellRenderer`/`CrumbRenderer` |
| `@rdub/file-tree/stores` | Every `Store` impl, plus the `Store` / `Entry` / … types |
| `@rdub/file-tree/stores/r2` | `R2Store`, `R2StoreOptions`, `R2PresignOptions` |
| `@rdub/file-tree/stores/s3` | `S3Store`, `S3StoreOptions` (works for AWS S3, R2 via S3 API, MinIO) |
| `@rdub/file-tree/stores/http` | `HttpStore`, `HttpStoreOptions` |
| `@rdub/file-tree/stores/multi` | `MultiStore` |
| `@rdub/file-tree/stores/mock` | `MockStore` (in-memory) |
| `@rdub/file-tree/server` | `createHandlers` (HTTP endpoints over any Store); `createS3Handlers` (a read-only, anonymous [S3 API](s3.md) over Stores) |
| `@rdub/file-tree/server/tree` | `createTreeHandlers` (HTTP endpoints over any `TreeSource`) |
| `@rdub/file-tree/renderers/treeSource` | `TreeSource` types, `TreeTooLargeError`, `SnapshotNotFoundError`, `diffLevels` |
| `@rdub/file-tree/renderers/walkTreeSource` | `walkTreeSource` (also re-exported from `/react`) |
| `@rdub/file-tree/renderers/snapshotTreeSource` | `snapshotTreeSource` (peer: `hyparquet`) |
| `@rdub/file-tree/renderers/httpTreeSource` | `httpTreeSource` (also re-exported from `/react`) |
| `@rdub/file-tree/renderers/treemap` | `TreeMapView`, for `<FileTree treemapRenderer>` (peer: `@open-athena/treemap`) |
| `@rdub/file-tree/renderers/diffTreemap` | `DiffMapView`, for `<FileTree diffRenderer>`; `walkDiff` / `diffInput` (`TreeSource.diff()` → the peer's `DiffInput`) (peer: `@open-athena/treemap`) |
| `@rdub/file-tree/renderers/parquet` | `ParquetViewer` (peer: `hyparquet`) |
| `@rdub/file-tree/renderers/parquetRows` | `parquetRows`, for `<FileTree countRows>` (peer: `hyparquet`) |
| `@rdub/file-tree/renderers/markdown` | `renderMarkdown` (peers: `react-markdown`, `remark-gfm`) |
| `@rdub/file-tree/renderers/csv` | `CsvViewer` (pure JS) |
| `@rdub/file-tree/renderers/table` | Format-neutral table hooks: `TableCellCtx`, `chainCellRenderers`, `repeatsAbove`, elide helpers, `padFraction` / `columnFractionDigits` (decimal alignment), `PAGE_SIZES` |
| `@rdub/file-tree/renderers/ditto` | `runRenderer` (built-in merged-run renderers), `dittoRenderer`, `dittoMark` (also re-exported from `parquet` / `csv`) |
| `@rdub/file-tree/renderers/tableRuns` | Pure run / path / group layout: `computeRuns`, `pathGroups`, `runGroups`, `sharedPathPrefix`, `tableLayout`, `RunSpec`, `RowGroup` |
| `@rdub/file-tree/table` | For an app's own rows: `RowsTable`, `memoryTableSource`, `inferColumns`, the cell / run / group helpers (`chainCellRenderers`, `dittoRenderer`, `runGroups`, `pathGroups`, …) and their types, `TablePaging`, `RowLinkOptions`. No peers |
| `@rdub/file-tree/renderers/rowsTable` | `RowsTable` (a table of in-memory rows), `memoryTableSource`, `inferColumns` |
| `@rdub/file-tree/renderers/notebook` | `NotebookViewer` (peers via `markdown`) |
| `@rdub/file-tree/renderers/pdf` | `PdfJsViewer`, `makePdfViewer` (peer: `pdfjs-dist`) |
| `@rdub/file-tree/renderers/code` | `renderCode` (peer: `highlight.js`) |
| `@rdub/file-tree/renderers/json` | `renderJsonTree` — search, jq filter (optional `jq-web` peer), expand/collapse-all, copy-jq-path on key click |
| `@rdub/file-tree/omnibar` | `treePathEndpoint` (⌘K path search over a `TreeSource`, as a `use-kbd` omnibar endpoint), `treePathIndex`, `scorePath` (optional peer: `use-kbd`) |
| `@rdub/file-tree/url-state` | `useUrlPersistedState` — opt-in URL-state hook via `use-prms` (`?q=`, `?open=`, `?view=`, `?page=`, …); `makeUrlPersistedState` to rename keys and code values; `FILE_TREE_PARAMS` (labels for reflection); params owned by `file-tree` (`OWNER`), so clashes with the app's keys are reported |
| `@rdub/file-tree/test/conformance` | `runStoreConformance(makeStore)` — vitest battery any new Store impl can opt into |
