import { R as RowCounter } from '../rowCounts-DkOX1LWE.js';
import '../index.js';

/** Row counts for a listing, from parquet footers:
 *  `<FileTree countRows={parquetRows} … />`. hyparquet (the optional peer)
 *  loads with the first file counted. */

declare const parquetRows: RowCounter;

export { RowCounter, parquetRows };
