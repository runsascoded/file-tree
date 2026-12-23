import { R as RowCounter } from '../rowCounts-DDzBDgeQ.js';
import '../types-DsBnwET7.js';

/** Row counts for a listing, from parquet footers:
 *  `<FileTree countRows={parquetRows} … />`. hyparquet (the optional peer)
 *  loads with the first file counted. */

declare const parquetRows: RowCounter;

export { RowCounter, parquetRows };
