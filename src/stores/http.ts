/** HTTP client Store: hits a server that exposes the file-tree HTTP API
 *  (see `@rdub/file-tree/server`). Used by browser-side code where you
 *  can't talk to the underlying storage directly.
 *
 * Usage:
 *   import { HttpStore } from '@rdub/file-tree/stores/http'
 *   const store = HttpStore('https://api.example.com/v1/files')
 */
import type { GetResult, GetStreamResult, GetUrlOptions, HeadResult, ListOptions, ListResult, Range, Store } from '../types'
import { NotFoundError } from '../types'

export interface HttpStoreOptions {
  /** Extra headers to include on every request (auth tokens, etc.). */
  headers?: Record<string, string>
  /** Custom fetch impl, defaults to global. */
  fetch?: typeof globalThis.fetch
  /** When `true`, expose `getDownloadUrl(path)` that calls `/presign` on
   *  the backend. The server only mounts `/presign` when its underlying
   *  store can mint signed URLs, so consumers must opt in deliberately
   *  to avoid stalling the UI's download icon against a 404 endpoint. */
  presign?: boolean
  /** What the API is fronting, for the breadcrumb root —
   *  `r2://my-bucket/gbfs/`. A browser client can't discover this: it
   *  has an API base and no idea what's behind it. Supplied rather than
   *  fetched because it's a *label*, and a label that arrives a render
   *  late shows "root" and then jumps. */
  describe?: string
}

/** `Content-Type`, `ETag` (unquoted) and `Last-Modified` (ISO), from a
 *  `/get` response. */
function metaOf(res: Response): Omit<HeadResult, 'size'> {
  const out: Omit<HeadResult, 'size'> = {}
  const ct = res.headers.get('Content-Type')
  if (ct) out.contentType = ct
  const etag = res.headers.get('ETag')
  if (etag) out.etag = etag.replace(/^W\//, '').replace(/^"(.*)"$/, '$1')
  const lm = res.headers.get('Last-Modified')
  if (lm) {
    const t = Date.parse(lm)
    if (!isNaN(t)) out.lastModified = new Date(t).toISOString()
  }
  return out
}

export function HttpStore(apiBase: string, opts: HttpStoreOptions = {}): Store {

  const base = apiBase.replace(/\/+$/, '')
  const f = opts.fetch ?? globalThis.fetch.bind(globalThis)
  const headers = opts.headers ?? {}

  async function fetchGet(path: string, range?: Range): Promise<Response> {
    const params = new URLSearchParams({ path })
    const reqHeaders: Record<string, string> = { ...headers }
    if (range) {
      reqHeaders['Range'] = `bytes=${range.offset}-${range.offset + range.length - 1}`
    }
    const res = await f(`${base}/get?${params}`, { headers: reqHeaders })
    if (res.status === 404) throw new NotFoundError(path)
    if (!res.ok && res.status !== 206) {
      throw new Error(`get ${path}: ${res.status} ${await res.text()}`)
    }
    return res
  }

  async function get(path: string, range?: Range): Promise<GetResult> {
    const res = await fetchGet(path, range)
    const bytes = new Uint8Array(await res.arrayBuffer())
    const out: GetResult = { bytes, ...metaOf(res) }
    // A 200 is the whole object; a 206 says how big that is in `Content-Range`.
    const cr = res.headers.get('Content-Range')
    const totalSize = cr ? parseInt(cr.split('/')[1], 10) : res.status === 200 ? bytes.byteLength : undefined
    if (totalSize != null && Number.isFinite(totalSize)) out.totalSize = totalSize
    return out
  }

  return {
    async list(prefix, listOpts: ListOptions = {}) {
      const params = new URLSearchParams({ prefix })
      if (listOpts.cursor) params.set('cursor', listOpts.cursor)
      if (listOpts.limit) params.set('limit', String(listOpts.limit))
      const res = await f(`${base}/list?${params}`, { headers })
      if (res.status === 404) throw new NotFoundError(prefix)
      if (!res.ok) throw new Error(`list ${prefix}: ${res.status} ${await res.text()}`)
      return res.json() as Promise<ListResult>
    },

    describe() { return opts.describe },

    get,

    /** `HEAD /get`. A proxy that compresses may drop `Content-Length`;
     *  then a 1-byte ranged read gives the size from `Content-Range`. */
    async head(path: string): Promise<HeadResult> {
      const res = await f(`${base}/get?${new URLSearchParams({ path })}`, { method: 'HEAD', headers })
      if (res.status === 404) throw new NotFoundError(path)
      if (!res.ok) throw new Error(`head ${path}: ${res.status}`)
      const size = parseInt(res.headers.get('Content-Length') ?? '', 10)
      if (Number.isFinite(size)) return { size, ...metaOf(res) }
      const probe = await get(path, { offset: 0, length: 1 })
      if (probe.totalSize === undefined) throw new Error(`head ${path}: no Content-Length or Content-Range`)
      return { size: probe.totalSize, ...metaOf(res) }
    },

    /** The `/get` body, unbuffered when its length is known; buffered (then
     *  re-streamed) when a proxy dropped `Content-Length`. */
    async getStream(path: string, range?: Range): Promise<GetStreamResult> {
      const res = await fetchGet(path, range)
      const length = parseInt(res.headers.get('Content-Length') ?? '', 10)
      const cr = res.headers.get('Content-Range')
      const fromRange = cr ? parseInt(cr.split('/')[1], 10) : NaN
      if (res.body && Number.isFinite(length) && (Number.isFinite(fromRange) || res.status === 200)) {
        return { body: res.body, size: length, totalSize: Number.isFinite(fromRange) ? fromRange : length, ...metaOf(res) }
      }
      const bytes = new Uint8Array(await res.arrayBuffer())
      const totalSize = Number.isFinite(fromRange) ? fromRange : res.status === 200 ? bytes.byteLength : undefined
      if (totalSize === undefined) throw new Error(`getStream ${path}: 206 without Content-Range`)
      return {
        body: new ReadableStream({ start(c) { c.enqueue(bytes); c.close() } }),
        size: bytes.byteLength,
        totalSize,
        ...metaOf(res),
      }
    },

    capabilities: { range: true },

    getUrl(path: string, urlOpts?: GetUrlOptions): string {
      return `${base}/get?path=${encodeURIComponent(path)}${urlOpts?.inline ? '&inline=1' : ''}`
    },

    // Opt-in via `presign: true`. The server only mounts `/presign` when
    // its store implements `getDownloadUrl`, so without the flag we'd be
    // probing an endpoint that doesn't exist — and a failing async URL
    // resolution causes `<FileTree>`'s download icon to render disabled
    // instead of falling back to `getUrl`'s proxying `/get` route.
    ...(opts.presign
      ? {
          async getDownloadUrl(path: string, dlOpts?: { expiresIn?: number }): Promise<string> {
            const params = new URLSearchParams({ path })
            if (dlOpts?.expiresIn != null) params.set('expires', String(dlOpts.expiresIn))
            const res = await f(`${base}/presign?${params}`, { headers })
            if (!res.ok) {
              throw new Error(`presign ${path}: ${res.status} ${await res.text()}`)
            }
            const body = await res.json() as { url?: string }
            if (typeof body.url !== 'string') throw new Error(`presign ${path}: malformed response`)
            return body.url
          },
        }
      : {}),
  }
}
