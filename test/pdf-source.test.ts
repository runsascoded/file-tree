import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
import { describe, expect, it } from 'vitest'
import { numberedPdf } from '../site/src/fixtures/pdf'
import { storeDocument } from '../src/renderers/pdfSource'
import { MockStore } from '../src/stores/mock'
import type { Store } from '../src/types'

const PAGES = 12
/** 3.6 MB: pages heavy enough that skipping them is worth the requests. */
const PDF = numberedPdf(PAGES, 300_000)
const PATH = 'report.pdf'

/** A store that counts the bytes it hands out, and its `head`s. */
function counting(store: Store = MockStore({ [PATH]: PDF })) {
  const read = { bytes: 0, gets: 0, heads: 0 }
  const counted: Store = {
    ...store,
    ...(store.head ? { head: path => { read.heads++; return store.head!(path) } } : {}),
    async get(path, range) {
      const r = await store.get(path, range)
      read.bytes += r.bytes.byteLength
      read.gets++
      return r
    },
  }
  return { read, store: counted }
}

async function pageText(store: Store, fullLoadMaxBytes: number, n: number) {
  const { whole, ...source } = await storeDocument({
    store, path: PATH, fullLoadMaxBytes, Transport: pdfjs.PDFDataRangeTransport, onError: e => { throw e },
  })
  const task = pdfjs.getDocument(source)
  const doc = await task.promise
  const { items } = await (await doc.getPage(n)).getTextContent()
  const out = { whole, pages: doc.numPages, text: items.map(i => ('str' in i ? i.str : '')).join('') }
  await task.destroy()
  return out
}

describe('storeDocument', () => {
  it('opens the first page of a big file without reading the rest', async () => {
    const { store, read } = counting()
    expect(await pageText(store, 1_000_000, 1)).toEqual({ whole: false, pages: PAGES, text: 'page 1' })
    expect(read.bytes).toBeLessThan(PDF.byteLength / 3)
  })

  it('reads a small file whole, in one go after sizing it', async () => {
    const { store, read } = counting()
    expect(await pageText(store, 4_000_000, 7)).toEqual({ whole: true, pages: PAGES, text: 'page 7' })
    expect(read).toEqual({ gets: 1, heads: 1, bytes: PDF.byteLength })
  })

  it('sizes it with a 1-byte read, for a store without `head`', async () => {
    const { head: _, ...headless } = MockStore({ [PATH]: PDF })
    const { store, read } = counting(headless)
    expect(await pageText(store, 4_000_000, 7)).toEqual({ whole: true, pages: PAGES, text: 'page 7' })
    expect(read).toEqual({ gets: 2, heads: 0, bytes: PDF.byteLength + 1 })
  })

  it('reads whole when the store can\'t serve ranges', async () => {
    const { store, read } = counting({ ...MockStore({ [PATH]: PDF }), capabilities: { range: false } })
    expect(await pageText(store, 0, 1)).toEqual({ whole: true, pages: PAGES, text: 'page 1' })
    expect(read).toEqual({ gets: 1, heads: 0, bytes: PDF.byteLength })
  })

  it('leaves the store\'s own bytes intact', async () => {
    const bytes = numberedPdf(1)
    const store = MockStore({ [PATH]: bytes })
    const before = bytes.byteLength
    await pageText(store, 1_000_000, 1)
    expect(bytes.byteLength).toBe(before)
  })
})
