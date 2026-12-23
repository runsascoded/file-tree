import { R as RowCounter } from '../rowCounts-iolFRRQs.cjs';
import '../types-DsBnwET7.cjs';

/** Row counts for a listing, from parquet footers:
 *  `<FileTree countRows={parquetRows} … />`. hyparquet (the optional peer)
 *  loads with the first file counted. */

declare const parquetRows: RowCounter;

export { RowCounter, parquetRows };
