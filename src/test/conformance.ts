/** Reusable behavioral conformance harness for `Store` impls. Any
 *  implementation can opt in by calling `runStoreConformance(makeStore)`
 *  with a factory that seeds its backing storage from the canonical
 *  fixture below. New impls (S3, GitHub, GitLab, …) get coverage for free
 *  as long as they pass.
 *
 * Usage:
 *   describe('MockStore', () => runStoreConformance(async () => MockStore(FIXTURE)))
 *
 * Real-backend impls do their seeding inside the factory (e.g. write the
 * fixture to a sandbox bucket, return an `R2Store(bucket)`).
 */
import { describe, expect, it } from 'vitest'
import { compareKeys } from '../keys'
import type { Entry, ListResult, Store } from '../types'

/** Walk all pages of `list(prefix)`, accumulating entries. Useful for
 *  tests that don't care about pagination — and most don't. */
async function listAll(store: Store, prefix: string): Promise<Entry[]> {
  const out: Entry[] = []
  let cursor: string | undefined = undefined
  for (let i = 0; i < 100; i++) {
    const r: { entries: Entry[]; cursor?: string } = await store.list(prefix, cursor ? { cursor } : undefined)
    out.push(...r.entries)
    if (!r.cursor) return out
    cursor = r.cursor
  }
  throw new Error(`listAll: cursor exhaustion failed for ${prefix}`)
}

/** Canonical fixture every Store impl should be able to expose. Keys
 *  chosen to exercise: dir grouping, multi-level nesting, file content
 *  variety (text + bytes), and a CSS-special character in a key (this
 *  bit Plotly recently — relevant cousin). */
export const CONFORMANCE_FIXTURE: Record<string, string | Uint8Array> = {
  'README.md': '# fixture\n\nTop-level readme.\n',
  'docs/intro.md': 'introduction',
  'docs/guide/setup.md': 'setup steps',
  'docs/guide/usage.md': 'usage notes',
  'data/2024/q1.csv': 'a,b\n1,2\n',
  'data/2024/q2.csv': 'a,b\n3,4\n',
  'data/2025/q1.csv': 'a,b\n5,6\n',
  'binary.bin': new Uint8Array(Array.from({ length: 256 }, (_, i) => i)),
}

export interface ConformanceOptions {
  /** Skip range-read tests for stores that don't support them. */
  skipRange?: boolean
  /** Skip cursor tests for stores that page differently than expected. */
  skipPagination?: boolean
}

/** Mount the conformance suite. Inputs:
 *
 *  @param makeStore Factory. Each test call gets a fresh store seeded
 *      from `CONFORMANCE_FIXTURE`. For real-backend impls, the factory
 *      is responsible for seeding (and may want to skip / share setup
 *      across tests for cost).
 *  @param opts Capability skips.
 */
export function runStoreConformance(
  makeStore: () => Promise<Store> | Store,
  opts: ConformanceOptions = {},
): void {
  describe('Store conformance', () => {
    it('lists root with delimiter grouping', async () => {
      const store = await makeStore()
      const all = await listAll(store, '')
      const dirs = all.filter(e => e.isDir).map(e => e.key).sort()
      const files = all.filter(e => !e.isDir).map(e => e.key).sort()
      expect(dirs).toEqual(['data/', 'docs/'])
      expect(files).toEqual(['README.md', 'binary.bin'])
    })

    it('lists nested prefix', async () => {
      const store = await makeStore()
      const all = await listAll(store, 'docs/')
      const dirs = all.filter(e => e.isDir).map(e => e.key).sort()
      const files = all.filter(e => !e.isDir).map(e => e.key).sort()
      expect(dirs).toEqual(['docs/guide/'])
      expect(files).toEqual(['docs/intro.md'])
    })

    it('lists deepest leaf prefix', async () => {
      const store = await makeStore()
      const all = await listAll(store, 'data/2024/')
      const files = all.filter(e => !e.isDir).map(e => e.key).sort()
      expect(files).toEqual(['data/2024/q1.csv', 'data/2024/q2.csv'])
    })

    it('returns size + lastModified for files', async () => {
      const store = await makeStore()
      const all = await listAll(store, '')
      const readme = all.find(e => e.key === 'README.md')
      expect(readme).toBeTruthy()
      expect(readme!.size).toBeGreaterThan(0)
      expect(readme!.lastModified).toMatch(/^\d{4}-\d{2}-\d{2}T/)
    })

    if (!opts.skipPagination) {
      it('paginates with cursor when there are more entries than fit', async () => {
        const store = await makeStore()
        // Walk all pages, accumulate entries
        const collected: string[] = []
        let cursor: string | undefined = undefined
        for (let i = 0; i < 100; i++) {
          const r: { entries: { key: string }[]; cursor?: string } = await store.list('', cursor ? { cursor } : undefined)
          collected.push(...r.entries.map(e => e.key))
          if (!r.cursor) { cursor = undefined; break }
          cursor = r.cursor
        }
        // Cursor exhausted (loop bailed via break, not iteration limit)
        expect(cursor).toBeUndefined()
        // Expected entries: 2 dirs + 2 files at root level
        expect(new Set(collected)).toEqual(new Set(['data/', 'docs/', 'README.md', 'binary.bin']))
      })
    }

    it('gets text file as bytes', async () => {
      const store = await makeStore()
      const r = await store.get('README.md')
      const text = new TextDecoder().decode(r.bytes)
      expect(text).toBe('# fixture\n\nTop-level readme.\n')
      expect(r.totalSize).toBe(r.bytes.byteLength)
    })

    it('gets binary file with byte-level fidelity', async () => {
      const store = await makeStore()
      const r = await store.get('binary.bin')
      expect(r.bytes.byteLength).toBe(256)
      // Should be 0..255 in order
      for (let i = 0; i < 256; i++) expect(r.bytes[i]).toBe(i)
    })

    if (!opts.skipRange) {
      it('honors range reads', async () => {
        const store = await makeStore()
        if (!store.capabilities?.range) return  // skip if impl can't
        const r = await store.get('binary.bin', { offset: 10, length: 20 })
        expect(r.bytes.byteLength).toBe(20)
        for (let i = 0; i < 20; i++) expect(r.bytes[i]).toBe(10 + i)
      })
    }

    it('throws NotFoundError on missing key (name === "NotFoundError")', async () => {
      const store = await makeStore()
      await expect(store.get('does-not-exist.txt')).rejects.toMatchObject({
        name: 'NotFoundError',
      })
    })

    if (!opts.skipPagination) {
      // What the S3 facade relies on: a listing's pages are consecutive key
      // ranges, so sorting each page puts the whole listing in key order.
      it('pages list() in consecutive key ranges', async () => {
        const store = await makeStore()
        for (const prefix of ['', 'docs/', 'data/', 'data/2024/']) {
          for (const limit of [1, 2, 3]) {
            const pages = await listPages(store, prefix, limit)
            const sorted = pages.map(p => p.map(e => e.key).sort(compareKeys))
            for (let i = 1; i < sorted.length; i++) {
              expect(compareKeys(sorted[i - 1][sorted[i - 1].length - 1], sorted[i][0])).toBeLessThan(0)
            }
            const all = sorted.flat()
            expect(all).toEqual((await listAll(store, prefix)).map(e => e.key).sort(compareKeys))
          }
        }
      })
    }

    it('listAll: every file under a prefix, in key order (if supported)', async () => {
      const store = await makeStore()
      if (!store.listAll) return
      const keys = async (prefix: string, o: { startAfter?: string } = {}) => {
        const out: string[] = []
        let cursor: string | undefined
        for (let i = 0; i < 100; i++) {
          const r: ListResult = await store.listAll!(prefix, { ...o, ...(cursor ? { cursor } : {}) })
          out.push(...r.entries.map(e => e.key))
          cursor = r.cursor
          if (!cursor) return out
        }
        throw new Error(`listAll: cursor exhaustion failed for ${prefix}`)
      }
      expect(await keys('')).toEqual(FIXTURE_KEYS)
      expect(await keys('docs/')).toEqual(['docs/guide/setup.md', 'docs/guide/usage.md', 'docs/intro.md'])
      // A plain string prefix, as in S3: not only whole directories.
      expect(await keys('data/202')).toEqual(['data/2024/q1.csv', 'data/2024/q2.csv', 'data/2025/q1.csv'])
      expect(await keys('do')).toEqual(['docs/guide/setup.md', 'docs/guide/usage.md', 'docs/intro.md'])
      expect(await keys('nope/')).toEqual([])
      expect(await keys('', { startAfter: 'data/2024/q2.csv' })).toEqual(FIXTURE_KEYS.slice(4))
      // `startAfter` can be any key: here, one no file has.
      expect(await keys('', { startAfter: 'data/' })).toEqual(FIXTURE_KEYS.slice(2))
      expect(await keys('docs/', { startAfter: 'a' })).toEqual(['docs/guide/setup.md', 'docs/guide/usage.md', 'docs/intro.md'])
      expect(await keys('data/', { startAfter: 'zzz' })).toEqual([])
      const readme = (await store.listAll('README')).entries
      expect(readme.map(({ key, size, isDir }) => ({ key, size, isDir }))).toEqual([{ key: 'README.md', size: 29, isDir: false }])
      expect(readme[0].lastModified).toMatch(/^\d{4}-\d{2}-\d{2}T/)
    })

    if (!opts.skipPagination) {
      it('listAll: pages with limit + cursor (if supported)', async () => {
        const store = await makeStore()
        if (!store.listAll) return
        for (const limit of [1, 3, 7, 8]) {
          const pages: string[][] = []
          let cursor: string | undefined
          for (let i = 0; i < 20; i++) {
            const r: ListResult = await store.listAll('', { limit, ...(cursor ? { cursor } : {}) })
            pages.push(r.entries.map(e => e.key))
            cursor = r.cursor
            if (!cursor) break
          }
          expect(cursor).toBeUndefined()
          expect(pages.flat()).toEqual(FIXTURE_KEYS)
          for (const p of pages) expect(p.length).toBeLessThanOrEqual(limit)
        }
      })
    }

    it('head: size and metadata without the bytes (if supported)', async () => {
      const store = await makeStore()
      if (!store.head) return
      const h = await store.head('binary.bin')
      expect(h.size).toBe(256)
      await expect(store.head('does-not-exist.txt')).rejects.toMatchObject({ name: 'NotFoundError' })
    })

    it('getStream: the bytes as a stream (if supported)', async () => {
      const store = await makeStore()
      if (!store.getStream) return
      const whole = await store.getStream('binary.bin')
      expect([whole.size, whole.totalSize]).toEqual([256, 256])
      expect(await readAll(whole.body)).toEqual(new Uint8Array(Array.from({ length: 256 }, (_, i) => i)))
      if (store.capabilities?.range) {
        const part = await store.getStream('binary.bin', { offset: 10, length: 20 })
        expect([part.size, part.totalSize]).toEqual([20, 256])
        expect(await readAll(part.body)).toEqual(new Uint8Array(Array.from({ length: 20 }, (_, i) => 10 + i)))
      }
      await expect(store.getStream('does-not-exist.txt')).rejects.toMatchObject({ name: 'NotFoundError' })
    })
  })
}

/** `CONFORMANCE_FIXTURE`'s keys in key order (UTF-8 bytes: capitals first). */
export const FIXTURE_KEYS = Object.keys(CONFORMANCE_FIXTURE).sort(compareKeys)

async function listPages(store: Store, prefix: string, limit: number): Promise<Entry[][]> {
  const pages: Entry[][] = []
  let cursor: string | undefined
  for (let i = 0; i < 100; i++) {
    const r: ListResult = await store.list(prefix, { limit, ...(cursor ? { cursor } : {}) })
    pages.push(r.entries)
    if (!r.cursor) return pages.filter(p => p.length)
    cursor = r.cursor
  }
  throw new Error(`listPages: cursor exhaustion failed for ${prefix}`)
}

async function readAll(body: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  return new Uint8Array(await new Response(body).arrayBuffer())
}
