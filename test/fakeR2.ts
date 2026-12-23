/** A fake `R2Bucket` that behaves like the binding where `R2Store` cares:
 *  keys in byte order, `delimiter` roll-ups, `limit` / `cursor` /
 *  `startAfter` paging, ranged `get`, and `head`. */
import { compareKeys } from '../src/keys'
import type { R2Bucket, R2ObjectMeta } from '../src/stores/r2'

const TEXT = new TextEncoder()

export function fakeR2Bucket(files: Record<string, string | Uint8Array>, uploaded = new Date('2026-01-01T00:00:00Z')): R2Bucket {
  const objects = new Map(Object.entries(files).map(([k, v]) => [k, typeof v === 'string' ? TEXT.encode(v) : v]))
  const keys = [...objects.keys()].sort(compareKeys)
  const meta = (key: string): R2ObjectMeta & { key: string } => ({
    key,
    size: objects.get(key)!.byteLength,
    etag: `etag-${key.length}-${objects.get(key)!.byteLength}`,
    uploaded,
  })

  return {
    async list({ prefix = '', delimiter, cursor, limit = 1000, startAfter }) {
      // The cursor is the last item sent; a rolled-up prefix covers its keys.
      const after = cursor ?? startAfter
      const out: { objects: Array<R2ObjectMeta & { key: string }>; delimitedPrefixes: string[] } = { objects: [], delimitedPrefixes: [] }
      let last: string | undefined
      let truncated = false
      for (const key of keys) {
        if (!key.startsWith(prefix)) continue
        if (after !== undefined && (compareKeys(key, after) <= 0 || (after.endsWith(delimiter ?? '\0') && key.startsWith(after)))) continue
        const rest = key.slice(prefix.length)
        const cut = delimiter ? rest.indexOf(delimiter) : -1
        const item = cut >= 0 ? prefix + rest.slice(0, cut + 1) : key
        if (item === last) continue
        if (out.objects.length + out.delimitedPrefixes.length === limit) { truncated = true; break }
        if (cut >= 0) out.delimitedPrefixes.push(item)
        else out.objects.push(meta(key))
        last = item
      }
      return { ...out, truncated, ...(truncated && last !== undefined ? { cursor: last } : {}) }
    },
    async get(key, opts) {
      const bytes = objects.get(key)
      if (!bytes) return null
      const r = opts?.range
      const body = r ? bytes.slice(r.offset, r.offset + r.length) : bytes
      return {
        ...meta(key),
        body: new ReadableStream({ start(c) { c.enqueue(body); c.close() } }),
        arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength) as ArrayBuffer,
      }
    },
    async head(key) {
      return objects.has(key) ? meta(key) : null
    },
  }
}
