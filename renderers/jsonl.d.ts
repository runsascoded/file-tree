import * as react_jsx_runtime from 'react/jsx-runtime';
import { V as ViewerProps } from '../viewers-Dj_UDNSA.js';
import { RowsTableOptions } from './rowsTable.js';
import 'react';
import '../types-DsBnwET7.js';
import '../persistedState-CB_wfbcb.js';
import '../tableBrowser-80-egXHP.js';
import '../table-agxbi3jB.js';
import './tableSource.js';
import './memoryTableSource.js';

/** Bytes read. Above this, the head is read and its last partial line
 *  dropped. */
declare const JSONL_MAX_BYTES: number;
/** Records kept. */
declare const JSONL_MAX_ROWS = 10000;
interface JsonlParse {
    rows: Record<string, unknown>[];
    /** Lines that weren't valid JSON: 1-based line number + parser message. */
    errors: {
        line: number;
        message: string;
    }[];
    /** More records followed than `maxRows` kept. */
    truncated: boolean;
}
/** Parse line-delimited JSON. Blank lines are skipped; a final line
 *  without a newline counts. */
declare function parseJsonl(text: string, opts?: {
    maxRows?: number;
}): JsonlParse;
interface JsonlViewerOptions extends Omit<RowsTableOptions, 'columns'> {
    maxBytes?: number;
    maxRows?: number;
}
/** Options bound up front, like `makeCsvViewer`. Module scope: this
 *  mints a component type. */
declare function makeJsonlViewer(opts?: JsonlViewerOptions): (props: ViewerProps) => react_jsx_runtime.JSX.Element;
declare function JsonlViewer({ store, path, usePersistedState, maxBytes, maxRows, elide, ...table }: ViewerProps & JsonlViewerOptions): react_jsx_runtime.JSX.Element;

export { JSONL_MAX_BYTES, JSONL_MAX_ROWS, type JsonlParse, JsonlViewer, type JsonlViewerOptions, JsonlViewer as default, makeJsonlViewer, parseJsonl };
