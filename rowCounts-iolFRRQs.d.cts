import { E as Entry, S as Store } from './types-DsBnwET7.cjs';

/** The listing's `rows` column, for stores that don't say: each file's
 *  count is read when its row scrolls near, a few at a time. */

/** How to count a file's rows without reading all of it. Pluggable, so the
 *  listing doesn't bundle a parquet reader: `parquetRows` (from
 *  `@rdub/file-tree/renderers/parquetRows`) is the reference one. */
interface RowCounter {
    /** Files this can count. Called for every entry of a listing without a
     *  count of its own, so decide from the name. The column shows when
     *  anything matches. */
    match: (entry: Entry, store: Store) => boolean;
    /** A file's rows. A rejection leaves its cell blank. */
    count: (store: Store, entry: Entry) => Promise<number>;
}

export type { RowCounter as R };
