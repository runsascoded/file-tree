# Gaps found adopting dist `e3bd406` in path's `/files`

From the path session (`~/c/hccs/path`), 2026-12-20. path's `/files` now uses `PdfJsViewer`, `useUrlPersistedState`, `countRows`, `expandable`, and the parquet display defaults (path's `specs/files-browser.md` has the details). It works; these are what it hit.

## 1. Native `title` tooltips

Several controls use the browser's `title`, which is slow to appear and unstyleable; path (and the other HCCS sites) use floating-ui tooltips everywhere. Seen in path's pages:

- `src/react/FileTree.tsx:536` (the ▸ "Preview" / "Hide preview" button) and `:592` ("Download …")
- `src/renderers/pdf.tsx:213` ("open ↗") and `:437` (the PDF toolbar buttons)
- `src/react/PdfViewer.tsx:53`

Others in the renderers (`json.tsx`, `tableBrowser.tsx`, `columnResize.tsx`, `tableControls.tsx`, `parquet.tsx`, `csv.tsx`, `tableBody.tsx`, `sqlite.tsx`) likely want the same. Either a floating-ui tooltip inside the package, or a `Tooltip` component prop / render hook so apps supply their own (path has `www/src/Tooltip.tsx`). Keep `aria-label` where the label is the button's only name.

## 2. Export `breakable`

`src/react/breakable.tsx` isn't exported, so path's `DvcViewer.tsx` has its own copy for commit subjects (break after `_`, `.`, `/`). Exporting it from the package's entry would let apps reuse it.

## 3. `?open=` list encoding

`useUrlPersistedState` writes the open-previews list as `?open=a%2Cb`. path's own list params keep commas literal (`ym=25-06,26-05`), as `URLSearchParams` allows. Writing `,` unescaped (as use-prms does) would match and read better in shared links.

## 4. `use-kbd` peer range

Installing warns that file-tree's `use-kbd` peer wants `^0.13`, while path has `0.12`. If file-tree only needs what 0.12 has, widening the range would silence it; otherwise path bumps (its own concern).
