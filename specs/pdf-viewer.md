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

## Then, in path

path drops nothing (it uses the built-in viewer today) and picks this up with a dist bump: its PDF pages then render on phones and get `?page=N` links. Its e2e `performance.spec.ts` JS budget may need raising for the lazy chunk.
