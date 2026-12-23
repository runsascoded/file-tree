import * as react_jsx_runtime from 'react/jsx-runtime';
import { P as PersistedState } from '../persistedState-CB_wfbcb.cjs';
import { S as Store } from '../types-DsBnwET7.cjs';
import { DocumentInitParameters } from 'pdfjs-dist/types/src/display/api';

interface PdfViewerOptions {
    /** Where pdf.js's worker script is served. Default: the copy in
     *  `pdfjs-dist`, through `new URL(…, import.meta.url)`, which Vite and
     *  other bundlers emit as an asset. Must match the installed version. */
    workerSrc?: string;
    /** Lay each page's text over it, transparent, so it can be selected and
     *  the browser's find reaches it. Default `true`. */
    textLayer?: boolean;
    /** Files up to this size are read whole, in one request; bigger ones by
     *  byte range, only as pages are looked at (if the store can). Default
     *  4 MiB: opening by range takes a request per page or so, since pdf.js
     *  checks the page list first, so it only wins when pages are heavy. Find
     *  reaches every page of a file read whole, and the pages seen so far of
     *  one that isn't. */
    fullLoadMaxBytes?: number;
    /** Extra `getDocument` parameters: `wasmUrl` for JPEG 2000 / JBIG2 scans,
     *  `cMapUrl` and `standardFontDataUrl` for files that don't embed their
     *  fonts, `httpHeaders`. Read when the document opens. */
    documentOptions?: Partial<DocumentInitParameters>;
    /** CSS height the viewer grows to before it scrolls. Default `80vh`. */
    maxHeight?: string;
}
/** A file in a store, or any URL `fetch` can read (same-origin, or served
 *  with CORS headers). */
type PdfSource = {
    store: Store;
    path: string;
    url?: undefined;
} | {
    url: string;
    store?: undefined;
    path?: undefined;
};
type PdfJsViewerProps = PdfSource & PdfViewerOptions & {
    /** See `ViewerProps.embedded`. */
    embedded?: boolean;
    /** Binds the page in view to `?page=N` when it's the URL hook. */
    usePersistedState?: PersistedState;
};
declare function PdfJsViewer(props: PdfJsViewerProps): react_jsx_runtime.JSX.Element;
/** Bind options to a viewer, for `<FileTree pdfRenderer>`. Call it at
 *  module scope: each call makes a new component type. */
declare function makePdfViewer(options: PdfViewerOptions): (props: PdfJsViewerProps) => react_jsx_runtime.JSX.Element;

export { PdfJsViewer, type PdfJsViewerProps, type PdfSource, type PdfViewerOptions, PdfJsViewer as default, makePdfViewer };
