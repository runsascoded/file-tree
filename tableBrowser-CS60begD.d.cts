import * as react_jsx_runtime from 'react/jsx-runtime';
import { ReactNode } from 'react';
import { P as PersistedState } from './persistedState-CB_wfbcb.cjs';
import { o as TableViewerOptions } from './table-DBaYIktc.cjs';
import { TableCatalog, TableObject } from './renderers/tableSource.cjs';

/** Rows that open something: a link per row, and details that expand in
 *  place. For tables of an app's own rows ({@link RowsTable}), where a row
 *  stands for a record with a page of its own. */
interface RowLinkOptions {
    /** A row's link. Clicking anywhere in the row opens it; Cmd/Ctrl-click
     *  and middle-click open it in a new tab. Links, buttons and inputs in a
     *  cell keep their own clicks, and a click that ends a text selection
     *  doesn't navigate. The row is focusable, Enter opening it. A ditto run's
     *  merged cell opens the row under the pointer. `undefined` for a row with
     *  no link. */
    rowHref?: (row: Record<string, unknown>) => string | undefined;
    /** Opens a row's link in this tab, for the app's router (react-router's
     *  `navigate`). Default `location.assign`. New tabs always `window.open`. */
    navigate?: (href: string) => void;
    /** A row's details, shown in a full-width row beneath it. A leading
     *  column holds each row's ▸/▾ toggle; with no `rowHref` (or none for
     *  that row), clicking the row toggles too. Expanded rows are remembered
     *  by `rowKey` (default the row's index), across pages. A ditto run
     *  breaks at an expanded row, its value restating below the details. */
    renderExpanded?: (row: Record<string, unknown>) => ReactNode;
}

/** Rows per page.
 *
 *  Larger than the parquet viewer's row-group pages because the cost is
 *  different in kind: another hundred rows is a longer `LIMIT` against
 *  pages the engine is already holding, not another range request. */
declare const DEFAULT_PAGE_SIZE = 100;
/** Paging done by the app ({@link TableBrowserOptions.paging}): the source
 *  holds the page on screen, and the pager reports and asks for pages. */
interface TablePaging {
    /** The page on screen, from 0. */
    page: number;
    pageSize: number;
    /** Rows in all, when known: the pager reads `page 3 / 80`, and `next`
     *  stops at the last. Unknown, `next` stops at a short page. */
    total?: number | null;
    /** The reader asked for another page, or another page size (`page` then
     *  being the one that keeps the current first row on screen). */
    onChange: (page: number, pageSize: number) => void;
}
interface TableBrowserOptions extends Omit<TableViewerOptions, 'fullLoadMaxBytes' | 'sortComparators'>, RowLinkOptions {
    pageSize?: number;
    /** See `ViewerProps.embedded`. */
    embedded?: boolean;
    /** Extra chrome for the summary line — a read counter, a latency
     *  readout, whatever the wiring can say that this component can't. */
    status?: ReactNode;
    /** Who pages. Default: this component, through the source (`?page=`,
     *  `?rows=`). `false`: no pager; every row the source has, on one page.
     *  A {@link TablePaging}: the app, which fetches one page at a time and
     *  hands it over. The source then holds that page alone, so sorting and
     *  filtering it would mislead: their controls are absent, the app's to
     *  offer. Runs and groups compute over the page shown, as always. */
    paging?: false | TablePaging;
    /** A row's identity, for remembering expanded rows across pages and
     *  re-sorts ({@link RowLinkOptions.renderExpanded}). Default its index. */
    rowKey?: (row: Record<string, unknown>) => string;
}
/** Render a value the way the engine handed it over.
 *
 *  `null` is shown rather than left blank: in a database the difference
 *  between NULL and the empty string is meaningful, and a blank cell
 *  reads as neither. */
declare function defaultTableCell(value: unknown): ReactNode;
declare function TableBrowser({ catalog, objects, path, usePersistedState, pageSize: fullPageSize, pageSizes, embedded, status, renderCell, renderHeader, cellProps, headerProps, columnPicker, hiddenColumns, ditto, paths, groups, onPage, onCellHover, elide, resizableColumns, pinColumns, groupDigits, paging, rowKey, rowHref, navigate, renderExpanded, }: {
    catalog: TableCatalog;
    /** Already fetched by the wiring, which had to open the file anyway. */
    objects: readonly TableObject[];
    path: string;
    usePersistedState?: PersistedState;
} & TableBrowserOptions): react_jsx_runtime.JSX.Element;

export { DEFAULT_PAGE_SIZE as D, type RowLinkOptions as R, type TablePaging as T, type TableBrowserOptions as a, TableBrowser as b, defaultTableCell as d };
