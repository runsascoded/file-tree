/** In-memory `Store` for tests + demos. Holds a flat map of
 *  `key → bytes`, with directory entries synthesized at list time
 *  via path-segment grouping (matching how R2/S3 expose
 *  delimiter-grouped listings).
 *
 * Usage:
 *   import { MockStore } from '@rdub/file-tree/stores/mock'
 *   const store = MockStore({
 *     'foo/a.txt': 'hello',
 *     'foo/bar/b.txt': new Uint8Array([1, 2, 3]),
 *   })
 */
import { compareKeys, maxKey } from '../keys'
import type { Entry, GetResult, GetStreamResult, HeadResult, ListAllOptions, ListOptions, ListResult, Range, Store } from '../types'
import { NotFoundError } from '../types'

export interface MockStoreFile {
  bytes: Uint8Array
  /** ISO-8601 string. Defaults to a fixed test-friendly date. */
  lastModified?: string
  /** Optional content-type. */
  contentType?: string
}

export interface MockStoreOptions {
  /** Page size for `list`. Default 100 — small enough to exercise
   *  cursor logic in the conformance harness. */
  pageSize?: number
  /** `lastModified` for files that don't specify one: `2026-01-01` unless
   *  set, `null` for none (like a store that has no mtimes to report). */
  defaultLastModified?: string | null
  /** Label for the breadcrumb root (`Store.describe`). */
  describe?: string
}

export type MockStoreInput = Record<string, string | Uint8Array | MockStoreFile>

const TEXT = new TextEncoder()
const DEFAULT_PAGE_SIZE = 100
const DEFAULT_LM = '2026-01-01T00:00:00.000Z'

function toFile(v: string | Uint8Array | MockStoreFile, defaultLM: string | undefined): MockStoreFile {
  if (typeof v === 'string') return { bytes: TEXT.encode(v), lastModified: defaultLM }
  if (v instanceof Uint8Array) return { bytes: v, lastModified: defaultLM }
  return { ...v, lastModified: v.lastModified ?? defaultLM }
}

function fileEntry(key: string, file: MockStoreFile): Entry {
  const e: Entry = { key, size: file.bytes.byteLength, isDir: false }
  if (file.lastModified) e.lastModified = file.lastModified
  return e
}

function slice(file: MockStoreFile, range: Range | undefined): Uint8Array {
  if (!range) return file.bytes
  const total = file.bytes.byteLength
  return file.bytes.slice(Math.max(0, range.offset), Math.min(total, range.offset + range.length))
}

export function MockStore(input: MockStoreInput, opts: MockStoreOptions = {}): Store {
  const pageSize = opts.pageSize ?? DEFAULT_PAGE_SIZE
  const defaultLM = opts.defaultLastModified === null ? undefined : opts.defaultLastModified ?? DEFAULT_LM
  const files = new Map<string, MockStoreFile>(
    Object.entries(input).map(([k, v]) => [k, toFile(v, defaultLM)]),
  )

  return {
    describe: () => opts.describe,

    async list(prefix, listOpts: ListOptions = {}) {
      const p = prefix === '' || prefix.endsWith('/') ? prefix : `${prefix}/`
      // Group keys under `p` by next-segment.
      const dirs = new Set<string>()
      const fileEntries: Entry[] = []
      for (const [key, file] of files) {
        if (!key.startsWith(p)) continue
        const rest = key.slice(p.length)
        if (rest.length === 0) continue
        const slashIdx = rest.indexOf('/')
        if (slashIdx >= 0) {
          dirs.add(p + rest.slice(0, slashIdx) + '/')
        } else {
          fileEntries.push(fileEntry(key, file))
        }
      }
      // Pages are consecutive in key order, as R2's and S3's are; each is
      // then shown directories first.
      const all: Entry[] = [
        ...Array.from(dirs).map(key => ({ key, isDir: true } as Entry)),
        ...fileEntries,
      ].sort((a, b) => compareKeys(a.key, b.key))
      // Page using the (decoded) cursor as a numeric offset. We
      // base64-encode it just to mimic real stores' opaque cursors.
      const offset = listOpts.cursor ? parseInt(atob(listOpts.cursor), 10) : 0
      const limit = listOpts.limit ?? pageSize
      const page = all.slice(offset, offset + limit)
      const nextOffset = offset + page.length
      const result: ListResult = {
        entries: [
          ...page.filter(e => e.isDir),
          ...page.filter(e => !e.isDir).sort((a, b) => a.key.localeCompare(b.key)),
        ],
      }
      if (nextOffset < all.length) result.cursor = btoa(String(nextOffset))
      return result
    },

    async listAll(prefix, listOpts: ListAllOptions = {}): Promise<ListResult> {
      // The cursor is the last key listed; resuming is `startAfter` it.
      const after = maxKey(listOpts.startAfter, listOpts.cursor)
      const keys = Array.from(files.keys())
        .filter(k => k.startsWith(prefix) && !k.endsWith('/') && (after === undefined || compareKeys(k, after) > 0))
        .sort(compareKeys)
      const limit = listOpts.limit ?? pageSize
      const entries = keys.slice(0, limit).map(key => fileEntry(key, files.get(key)!))
      const result: ListResult = { entries }
      if (keys.length > limit) result.cursor = entries[entries.length - 1].key
      return result
    },

    async get(path: string, range?: Range): Promise<GetResult> {
      const file = files.get(path)
      if (!file) throw new NotFoundError(path)
      const out: GetResult = { bytes: slice(file, range), totalSize: file.bytes.byteLength }
      if (file.contentType) out.contentType = file.contentType
      if (file.lastModified) out.lastModified = file.lastModified
      return out
    },

    async head(path: string): Promise<HeadResult> {
      const file = files.get(path)
      if (!file) throw new NotFoundError(path)
      const out: HeadResult = { size: file.bytes.byteLength }
      if (file.contentType) out.contentType = file.contentType
      if (file.lastModified) out.lastModified = file.lastModified
      return out
    },

    async getStream(path: string, range?: Range): Promise<GetStreamResult> {
      const file = files.get(path)
      if (!file) throw new NotFoundError(path)
      const bytes = slice(file, range)
      const out: GetStreamResult = {
        body: new ReadableStream({ start(c) { c.enqueue(bytes); c.close() } }),
        size: bytes.byteLength,
        totalSize: file.bytes.byteLength,
      }
      if (file.contentType) out.contentType = file.contentType
      if (file.lastModified) out.lastModified = file.lastModified
      return out
    },

    capabilities: { range: true },
  }
}
