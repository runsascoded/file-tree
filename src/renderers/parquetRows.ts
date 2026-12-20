/** Row counts for a listing, from parquet footers:
 *  `<FileTree countRows={parquetRows} … />`. hyparquet (the optional peer)
 *  loads with the first file counted. */
import type { RowCounter } from '../react/rowCounts'
import { extOf } from '../react/parsePath'
import { bufferOfSize, asyncBufferFromStore } from '../react/asyncBuffer'

export type { RowCounter }

/** Read off the end of a file: room for most footers. A longer one takes a
 *  second read. */
const FOOTER_FETCH = 1 << 16

export const parquetRows: RowCounter = {
  // Without ranges, each count would download its whole file.
  match: (entry, store) => ['parquet', 'pqt'].includes(extOf(entry.key)) && !!store.capabilities?.range,
  count: async (store, entry) => {
    const { parquetMetadataAsync } = await import('hyparquet')
    const file = entry.size === undefined
      ? await asyncBufferFromStore(store, entry.key)
      : bufferOfSize(store, entry.key, entry.size)
    return Number((await parquetMetadataAsync(file, { initialFetchSize: FOOTER_FETCH })).num_rows)
  },
}
