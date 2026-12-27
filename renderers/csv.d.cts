import * as react_jsx_runtime from 'react/jsx-runtime';
export { HEADER_PROBE_BYTES, PAGE_BYTES, parseLine, useCsvHeader, useCsvPage } from './csvData.cjs';
import { o as TableViewerOptions, h as TableColumn } from '../table-DBaYIktc.cjs';
export { D as DittoOption, G as GroupRows, a as PathMode, b as PathsOption, R as RowGroup, d as RunMode, f as RunSpec, T as TableCellCtx, g as TableCellRenderer, q as TableRun, m as chainCellRenderers, p as pathGroups, r as repeatsAbove, n as runGroups } from '../table-DBaYIktc.cjs';
import { V as ViewerProps } from '../viewers-DO29Ha1T.cjs';
export { dittoMark, dittoRenderer, runRenderer } from './ditto.cjs';
import '../types-DsBnwET7.cjs';
import 'react';
import '../persistedState-CB_wfbcb.cjs';

/** Note `rowIndex` in `renderCell` is **page-relative** here: pages are
 *  byte ranges, so the viewer never learns how many rows preceded them.
 *
 *  CSV columns carry a name and nothing else: the format has no types,
 *  and guessing one from the bytes is the consumer's call — a column of
 *  digits may well be a zip code. So `kind` stays absent, and numeric
 *  alignment (which parquet does from its schema) is off by default
 *  here rather than inferred. */
interface CsvViewerOptions extends TableViewerOptions<TableColumn> {
}
/** Options bound up front, so `<FileTree csvRenderer={…}>` can take a
 *  customized viewer. Module scope: this mints a component type, and
 *  calling it in render would remount the table on every pass. */
declare function makeCsvViewer(opts?: CsvViewerOptions): (props: ViewerProps & {
    delimiter: string;
}) => react_jsx_runtime.JSX.Element;
declare function CsvViewer(props: ViewerProps & {
    delimiter: string;
} & CsvViewerOptions): react_jsx_runtime.JSX.Element;

export { CsvViewer, type CsvViewerOptions, TableColumn, TableViewerOptions, CsvViewer as default, makeCsvViewer };
