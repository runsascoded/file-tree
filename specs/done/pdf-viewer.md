# PDF viewer: render on phones, and link to a page

*(From the `$c/hccs/path` session, 2026-12-20.)*

path's `/files` page shows PANYNJ's monthly ridership reports (10–50-page PDFs) with `<FileTree>`'s built-in `PdfViewer`, which embeds the file in an `<iframe>`. That works in desktop Chrome / Firefox / Safari, and nowhere else:

- **iOS Safari** (and every iOS browser, all WebKit) renders a grey box with a "PDF" icon, the URL's last path segment as the file's name, and an "Open" button. With `HttpStore` that segment is `get` (`/api/files/get?path=…`), so the page says "get". `Content-Disposition: inline; filename=…` doesn't change it.
- **Android Chrome** doesn't render PDFs in iframes at all.

The other half: I often want to link to *a page* of a PDF (a table on p. 7 of a report), for PDFs in my own stores and for external ones. Browsers' `#page=N` fragment works only in desktop viewers, and a link into an `<iframe>`'s viewer isn't possible from the parent page's URL.

## Want

A pdf.js-based viewer as the default for `.pdf`, with:

1. **Renders everywhere**: one `<canvas>` per page, fit to the container's width, at `devicePixelRatio`, so it's sharp on phones.
2. **Page links**: the page in view is part of the URL, and a URL with a page opens there.
   - URL state via the existing `usePersistedState` hook, as `ParquetViewer`'s is: `?page=7`, 1-based like the PDF's own numbering, omitted for page 1. Also accept the standard fragment (`#page=7`, RFC 8118) on load, so links written for browsers' viewers work, and normalize it to `?page=7`.
   - `ParquetViewer`'s `?page=` is a 0-based row-group index, so its second page is `?page=1` while it says "page 2/3". Make that 1-based too (`parquet-display-defaults.md` §2), so `?page=N` means "page N as displayed" in every viewer.
   - Scrolling updates it with `replaceState` (no history entry per page), throttled. Opening a link scrolls to that page once it's laid out.
   - A small "link to this page" button next to the page indicator copies the URL for the page in view.
3. **Fast first page for big files**: pdf.js range loading (`disableAutoFetch: true`, `disableStream: true`, a modest `rangeChunkSize`) when the store can serve ranges, so page 1 of a 15 MB report needs its header, xref and page 1's objects, not the whole file. Pages render as they approach the viewport (`IntersectionObserver`), with placeholders sized from each page's viewport so the scroll height is right before they render, and far-off canvases released to bound memory.
4. **Text layer**, so text can be selected and copied, and the browser's find (⌘F) finds it. Optional per consumer if bundle size matters, but on by default.
5. **Chrome**: page indicator ("7 / 48"), previous / next, zoom (fit width, then steps), download, and "open in the browser's viewer" (the inline URL plus `#page=N`, for desktop users who prefer it). Pinch-zoom on phones is the browser's own page zoom; don't fight it.
6. **Works standalone**, not only inside `<FileTree>`: export the component taking either `{ store, path }` or a `url`, so an app can show (and link to pages of) an external PDF. External URLs need CORS for pdf.js's `fetch`; when they lack it, the consumer passes a proxied URL. panynj.gov's PDFs have neither CORS nor `Range` (a `Range` request gets the whole file, 200), so they'd need the proxy, and get no fast first page through it unless it caches the file. Note that in the docs rather than building a proxy here.

## Packaging

- `pdfjs-dist` as an optional peer, lazy-imported only when a PDF is opened, like the other heavy viewers. It's large (the worker alone is ~1 MB), which is fine as a lazy chunk; check what it adds to a consumer's total, since path's e2e budget sums all chunks.
- pdf.js runs its parser in a Web Worker. Resolve the worker with `new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url)` so Vite and other bundlers emit it, and let consumers override `workerSrc`.
- Keep the `<iframe>` viewer as an option (`pdf: 'native'` or `pdfRenderer`), for consumers who want zero dependencies. The existing `pdfRenderer` slot stays for fully custom viewers.

## Smaller, separate: a real file name in URLs

`HttpStore.getUrl` is `${base}/get?path=…`, so anything that names a file by its URL (iOS's placeholder, a native viewer's title, "Save as" in some browsers) says "get". A path-style route, `${base}/get/<path>` (the path's segments percent-encoded individually), answered by `createHandlers` alongside the query form, would fix that everywhere. Low priority once the pdf.js viewer is in, since it no longer uses an iframe.

## Tests

- Unit: the URL state round-trips (`?page=7` ↔ page 7, page 1 omitted, `#page=7` read on load and normalized to `?page=7`).
- Playwright, against a fixture PDF with known per-page text (e.g. generated with each page saying "page N"): opening `…?page=3` shows page 3's text in view; scrolling to page 5 updates the URL to `?page=5`; the text layer's text for page 2 is exactly "page 2"; at a 390×844 viewport the first page renders as a canvas as wide as the container.
- Range loading: with a store that records requests, opening page 1 of a multi-page fixture fetches fewer bytes than the file's size.

## As built

`PdfJsViewer`, at `@rdub/file-tree/renderers/pdf` (docs: `docs/viewers.md`, "PDF"). Demos: `/mock/formats/pages.pdf?page=7`, and `/pdf` for any URL.

- **Opt-in, not the default.** It's passed as `pdfRenderer={PdfJsViewer}`, like every other renderer with a peer; without it the `<iframe>` viewer stays. `pdfjs-dist` is an optional peer, and an import of it from the core bundle would break the build of every consumer that doesn't install it, even those that never open a PDF. So there's no `pdf: 'native'` option: that's what leaving `pdfRenderer` out means.
- **pdf.js's legacy build** (`pdfjs-dist/legacy/build/…`), worker included. The modern one uses `Map.getOrInsert` and `Math.sumPrecise`, which only the newest browsers have.
- **Size**: a 558 KB chunk (170 KB gzipped) plus the 1,328 KB worker, both loaded when the first PDF opens.
- **Range loading starts above 4 MiB** (`fullLoadMaxBytes`). pdf.js reads the page list before showing anything, which for many light pages touches most of the file: PANYNJ's 2 MB, 197-page hourly report took 23 requests and 1.4 MB of the 2.0 to open at page 1. Whole files are one request, and let find reach every page (up to 200). All of path's reports load whole.
- **Positions are computed, not observed**: each page's box follows from its size and the zoom, so which pages to draw, which one is in view and where to scroll are arithmetic (`pdfPages.ts`, unit tested) rather than an `IntersectionObserver`. In a range-loaded file, pages not seen yet are assumed to match the one opened at, and the scroll position is held as real sizes come in.
- **The viewer scrolls in its own box** (`maxHeight`, default 80vh), as the tables do.
- **`#page=N`** becomes `?page=N` when `usePersistedState` is passed. Without it the fragment is left alone, and the copy-link button makes `#page=N` links.
- **Download** is in the toolbar only for the `url` form; in `<FileTree>` the header has it.
- **`url` sources use pdf.js's own loading** (streaming, with ranges when the server has them) rather than ranges only, since the point there is often a server without them.
- Links built from `url` are limited to `http(s)`, `blob:` and relative URLs: an app may take it from its own query string, where `javascript:…` would run on a click.
- The path-style `${base}/get/<path>` route isn't done; nothing here needs it.

Checked at phone size (in desktop Chrome, not on a phone) against two of path's reports, a 13-page monthly and the 197-page hourly one: text lines up with the drawn page.

Tests: `test/pdf-{pages,source}.test.ts`, `e2e/pdf.spec.ts`.

## Then, in path

Bump the dist, `pnpm add pdfjs-dist`, and pass `pdfRenderer={PdfJsViewer}`: its PDF pages then render on phones and get `?page=N` links. Add `optimizeDeps: { exclude: ['pdfjs-dist'] }` to its Vite config. Its e2e `performance.spec.ts` JS budget may need raising for the lazy chunk.
