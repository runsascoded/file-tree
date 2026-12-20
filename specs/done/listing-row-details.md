# Directory listings: row counts, and expandable previews

From `hudcostreets/nj-crashes` (`specs/data-browser.md` there), which is replacing its bespoke `/raw` browser with `<FileTree>`.

## Want

In a directory of tables:

1. A **rows** column, next to size.
2. Each file row **expands in place** to show a paginated preview, without leaving the listing. Clicking the name still goes to the file's own page.

## Row counts

- `Entry` gains `rows?: number`, for stores that know it without opening the file (e.g. one backed by a manifest).
- `CellColumn` gains `'rows'`. The column shows only when some entry in the listing has a count, so existing consumers see no change.
- Fallback for stores that don't: opt-in prop `countRows` on `<DirListing>` / `<FileTree>`, which reads parquet footers for visible rows (one or two small range requests each), with limited concurrency. Off by default, since it's N requests per directory. CSVs stay blank: counting means reading the whole file.

## Expandable rows

- Opt-in `expandable?: boolean | ((entry: Entry) => boolean)`. A disclosure button at the start of the row; `aria-expanded`, and keyboard-operable.
- The expanded row spans the table and mounts **the same viewer the file page would** (viewer registry / `parquetRenderer` / `parquetOptions`), so there's one implementation of each preview. Mounted lazily on first open.
- Compact variant: fewer rows per page (say 20) and a capped height. Needs a way to tell the viewer it's embedded, e.g. `embedded?: boolean` in the viewer props.
- Several can be open at once (comparing tables is the point).
- URL state: per-viewer params (`?page=`, `?sort=`) would collide between two open previews. Embedded viewers should use in-memory state regardless of `usePersistedState`. Open rows themselves can be persisted (`?open=a,b`) when it's set.

## Two smaller gaps

From comparing `/raw` feature by feature with `<FileTree>` at `f578127`:

- **README placement**: `readmePosition?: 'above' | 'below'` (default `'below'`, as now). Where a README explains what the files are, readers want it first; below a 100-file listing it's easily missed.
- **CSV table ↔ text**: a toggle on the CSV view to the plain text viewer (`?view=text` when state is persisted), for checking exact bytes or files that aren't really CSV.

## As built

Docs: `docs/listings.md`. Demo: `/mock/samples/?view=list&open=events.parquet`.

- **`countRows` takes a counter, not a boolean**: `countRows={parquetRows}`, from `@rdub/file-tree/renderers/parquetRows`. Reading footers needs hyparquet, an optional peer that core can't import. It's `{ match, count }`, so a consumer can count other formats. `match` is asked first, so the column is there from the start rather than popping in with the first count.
- A count is one 64 KB read off the end of the file (two for a bigger footer), using the size from the listing. Files are counted when scrolled near, four at a time.
- **Previews keep their state** while closed: the row is hidden, not unmounted.
- **Height is a CSS variable** (`--ft-viewer-height`, which previews set from `--ft-preview-height`, default 22em), since `codeRenderer` and `jsonRenderer` are plain functions with no props to pass `embedded` to. `embedded` is for the rest: 20 rows a page, and the PDF viewer ignoring `#page=` and hiding its copy-link button.
- **A small CSV pages by rows in a preview** (its own page shows them all at once). A big one still pages by byte range.
- **`readmePosition`** applies to zip and tar listings as well. The README also stays put now when the filter matches nothing.
- **The Table / Text switch is inside `CsvViewer`**, so it's there however that's wired (`csvRenderer` or a registry entry). JSONL's existing switch uses the same control, so it's in the URL now too.
- **Fixed on the way**: a link to a filtered listing (`?q=2024`) lost its filter on load. The listing cleared it on mount, not only when moving to another directory.

## Tests

In `test/{open-rows,row-counts}.test.ts` and `e2e/listing.spec.ts`.


- Listing with and without `rows` (column present / absent).
- Expand mounts the registered viewer once; collapse + re-expand doesn't refetch.
- Two expanded parquet rows page independently, and the URL is untouched.
- `readmePosition` puts the README before / after the table in the DOM.
- CSV toggle swaps viewers and round-trips through the URL.
