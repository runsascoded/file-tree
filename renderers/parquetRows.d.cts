import { R as RowCounter } from '../rowCounts-B83WqLh_.cjs';
import '../index.cjs';

/** Row counts for a listing, from parquet footers:
 *  `<FileTree countRows={parquetRows} … />`. hyparquet (the optional peer)
 *  loads with the first file counted. */

declare const parquetRows: RowCounter;

export { RowCounter, parquetRows };
