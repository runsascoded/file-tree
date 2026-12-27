/** `@rdub/file-tree/table`: the table viewer, for an app's own rows. No
 *  files, stores or peers; the same component the parquet / CSV / SQLite
 *  viewers are built on. See `docs/tables.md#your-own-rows`. */
export {
  RowsTable,
  inferColumns,
  inferKind,
  memoryTableSource,
  singleTableCatalog,
  type MemoryTableOptions,
  type RowsTableOptions,
} from '../renderers/rowsTable'
export type { TablePaging } from '../renderers/tableBrowser'
export type { RowLinkOptions } from '../renderers/tableBody'
export {
  PAGE_SIZES,
  chainCellRenderers,
  repeatsAbove,
  type RunCellCtx,
  type RunRenderer,
  type TableCellCtx,
  type TableCellRenderer,
  type TableColumn,
  type TableColumnProps,
  type TableHeaderCtx,
  type TableHeaderRenderer,
  type TablePageCtx,
} from '../renderers/table'
export { dittoRenderer, runRenderer } from '../renderers/ditto'
export {
  pathGroups,
  runGroups,
  type DittoOption,
  type GroupRows,
  type PathMode,
  type PathsOption,
  type RowGroup,
  type RunMode,
  type RunSpec,
} from '../renderers/tableRuns'
export type { SortComparators } from '../renderers/tableSort'
