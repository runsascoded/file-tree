/** How pdf.js gets a PDF's bytes out of a `Store`. */
import type { PDFDataRangeTransport } from 'pdfjs-dist'
import type { DocumentInitParameters } from 'pdfjs-dist/types/src/display/api'
import { asyncBufferFromStore } from '../react/asyncBuffer'
import type { Store } from '../types'

export type { DocumentInitParameters }

/** Read only what's asked for: no streaming the file in behind the page
 *  being looked at. */
const RANGE_LOADING = { disableAutoFetch: true, disableStream: true, rangeChunkSize: 65_536 } as const

/** What to pass `getDocument` for `path`: the whole file up to
 *  `fullLoadMaxBytes` (one request beats several), byte ranges above it, or
 *  whole regardless when the store can't serve ranges.
 *
 *  `onError` hears of a failed range read, which pdf.js has no way to
 *  report: it would wait forever. */
export async function storeDocument({ store, path, fullLoadMaxBytes, Transport, onError }: {
  store: Store
  path: string
  fullLoadMaxBytes: number
  Transport: typeof PDFDataRangeTransport
  onError: (e: unknown) => void
}): Promise<DocumentInitParameters & { whole: boolean }> {
  // A copy, since pdf.js transfers the buffer to its worker, which would
  // empty a store's cached bytes.
  const whole = async () => ({ data: (await store.get(path)).bytes.slice(), whole: true })
  if (!store.capabilities?.range) return whole()
  const file = await asyncBufferFromStore(store, path)
  if (file.byteLength <= fullLoadMaxBytes) return whole()
  class StoreTransport extends Transport {
    requestDataRange(begin: number, end: number) {
      file.slice(begin, end).then(chunk => this.onDataRange(begin, new Uint8Array(chunk)), onError)
    }
  }
  return { range: new StoreTransport(file.byteLength, null), ...RANGE_LOADING, whole: false }
}
