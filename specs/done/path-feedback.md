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

## As built

1. **Tooltips** — the use-kbd way: apps supply one, file-tree falls back to `title`. `<FileTree tooltipRenderer={Tooltip}>` (or `<TooltipProvider value={Tooltip}>` around an app, for viewers used on their own) gives every control a `TooltipProps` (`{ content: string, children: ReactElement }`) wrapper; path's `Tooltip` fits it as-is. `src/react/tooltip.tsx` has `Tip`, which the controls use: the preview toggle, the view toggle, the download icon, table sort headers, column-resize handles, the column picker, the path-note chip, the crumb bar's rows, the JSON viewer's depth buttons and key labels, sqlite's read counter, the PDF toolbar and "open ↗". `aria-label`s stay.
   - The context lives on `globalThis` under `Symbol.for('@rdub/file-tree/TooltipContext')`: with `splitting: false`, 14 bundles (`/react`, `/renderers/parquet`, …) inline their own copy of the module, and a plain context set by `<FileTree>` wouldn't reach the renderers'. `test/tooltip.test.ts` loads two copies and checks a provider from one reaches a `Tip` from the other (it fails with a plain `createContext`).
   - Where a control has its own key or pointer handlers (the parquet/CSV sort buttons' `onKeyDown`, the resize handle's drag), the tooltip is on an inner element, so a tooltip that replaces rather than merges the child's props can't break them. path's `Tooltip` does replace them (`cloneElement(children, { ref, ...getReferenceProps() })`); merging (`getReferenceProps(children.props)`) is still better for the `onClick`-only controls it wraps directly.
   - A parquet header with row-group stats has them on the name and "Sort by" on the arrow, rather than nesting two tooltips.
   - Not changed: table cells' `title`s (elided values, ditto marks, group cells), which `elide.tooltip` already covers, and the PDF iframe's `title`, its accessible name.
   - The demo site supplies a floating-ui `Tooltip` (`site/src/components/Tooltip.tsx`) in `App`. e2e tests that found controls by `title` now use roles; `e2e/listing.spec.ts` "tooltips" checks the app's tooltip shows for the listing's and a preview table's controls and that the sort button still works from the keyboard. Docs: `docs/theming.md#tooltips`.
2. **`breakable`** is exported from `@rdub/file-tree/react`, unchanged (breaks after `_` and `.`; browsers already break after `/`).
3. **`?open=` commas** — not file-tree's: it joins names with literal commas (escaping commas within names), and use-prms's serializer (`URLSearchParams.toString()`) escapes every comma, path's `ym=` included when path's app writes it. Written up as a use-prms spec (`~/c/js/use-prms/specs/literal-commas.md`).
4. **`use-kbd` peer** is `^0.12 || ^0.13`: file-tree imports only `OmnibarEntry`, `EndpointPagination`, `EndpointResponse` and `OmnibarEndpointAsyncConfig`, identical in both (`src/types.ts` is unchanged between `v0.12.0` and `v0.13.0`).
