/** Tests for `HttpStore` (client) + `createHandlers` (server) presign
 *  wiring. The handlers loop directly to the client via a `fetch` shim,
 *  exercising the `/presign` round-trip end-to-end (no real network). */
import { describe, expect, it, vi } from 'vitest'
import { MockStore } from '../src/stores/mock'
import { HttpStore } from '../src/stores/http'
import { R2Store } from '../src/stores/r2'
import { createHandlers, createS3Handlers } from '../src/server'
import { CONFORMANCE_FIXTURE, runStoreConformance } from '../src/test/conformance'
import type { Store } from '../src/types'
import { fakeR2Bucket } from './fakeR2'

const FIXTURE = { 'a.txt': 'hello', 'sub/b.txt': 'world' }

/** Adapt a `Handlers` to a `fetch`-shaped function the `HttpStore` can
 *  consume. Mismatching paths fall through to a 404 (so we exercise the
 *  base-path stripping). */
function fetchFromHandlers(store: Store, opts: { basePath: string }): typeof globalThis.fetch {
  const handlers = createHandlers(store, opts)
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    const req = new Request(url, init)
    const r = await handlers.handle(req)
    if (r) return r
    return new Response('not found', { status: 404 })
  }) as typeof globalThis.fetch
}

describe('HttpStore presign opt-in', () => {
  it('omits getDownloadUrl when presign:false (default)', () => {
    const client = HttpStore('https://example.com/v1/files')
    expect(client.getDownloadUrl).toBeUndefined()
  })

  it('exposes getDownloadUrl when presign:true', () => {
    const client = HttpStore('https://example.com/v1/files', { presign: true })
    expect(client.getDownloadUrl).toBeTypeOf('function')
  })
})

describe('/presign endpoint', () => {
  it('round-trips a signed URL from a store that implements getDownloadUrl', async () => {
    const upstream: Store = {
      ...MockStore(FIXTURE),
      async getDownloadUrl(path, opts) {
        return `https://signed.example/${path}?exp=${opts?.expiresIn ?? 3600}`
      },
    }
    const fetchFn = fetchFromHandlers(upstream, { basePath: '/v1/files' })
    const client = HttpStore('https://h.example/v1/files', { fetch: fetchFn, presign: true })
    expect(await client.getDownloadUrl!('a.txt')).toBe('https://signed.example/a.txt?exp=3600')
    expect(await client.getDownloadUrl!('sub/b.txt', { expiresIn: 60 })).toBe('https://signed.example/sub/b.txt?exp=60')
  })

  it('returns 404 when upstream store omits getDownloadUrl', async () => {
    const upstream = MockStore(FIXTURE)
    const fetchFn = fetchFromHandlers(upstream, { basePath: '/v1/files' })
    const client = HttpStore('https://h.example/v1/files', { fetch: fetchFn, presign: true })
    await expect(client.getDownloadUrl!('a.txt')).rejects.toThrow(/404 .*presign not supported/)
  })

  it('returns 400 when path query param is missing', async () => {
    const upstream: Store = {
      ...MockStore(FIXTURE),
      async getDownloadUrl(p) { return `signed://${p}` },
    }
    const handlers = createHandlers(upstream, { basePath: '/v1/files' })
    const resp = await handlers.handle(new Request('https://h.example/v1/files/presign'))
    expect(resp).not.toBeNull()
    expect(resp!.status).toBe(400)
    expect(await resp!.json()).toEqual({ error: 'path required' })
  })

  it('surfaces store errors as 500', async () => {
    const upstream: Store = {
      ...MockStore(FIXTURE),
      async getDownloadUrl() { throw new Error('signing failed') },
    }
    const fetchFn = fetchFromHandlers(upstream, { basePath: '/v1/files' })
    const client = HttpStore('https://h.example/v1/files', { fetch: fetchFn, presign: true })
    await expect(client.getDownloadUrl!('a.txt')).rejects.toThrow(/500 .*signing failed/)
  })

  it('forwards expiresIn as the `expires` query param', async () => {
    const captured = vi.fn(async (_p: string, opts?: { expiresIn?: number }) => `signed://${opts?.expiresIn}`)
    const upstream: Store = {
      ...MockStore(FIXTURE),
      getDownloadUrl: captured,
    }
    const fetchFn = fetchFromHandlers(upstream, { basePath: '/v1/files' })
    const client = HttpStore('https://h.example/v1/files', { fetch: fetchFn, presign: true })
    await client.getDownloadUrl!('a.txt', { expiresIn: 900 })
    expect(captured).toHaveBeenCalledWith('a.txt', { expiresIn: 900 })
    await client.getDownloadUrl!('a.txt')
    expect(captured).toHaveBeenLastCalledWith('a.txt', undefined)
  })
})

describe('/get Content-Disposition', () => {
  const handlers = createHandlers(MockStore({ 'doc.pdf': '%PDF-1.4' }), { basePath: '/v1/files' })
  const disposition = async (qs: string) => {
    const resp = await handlers.handle(new Request(`https://h.example/v1/files/get?${qs}`))
    return resp!.headers.get('Content-Disposition')
  }

  it('defaults to attachment, so a download keeps its name', async () => {
    expect(await disposition('path=doc.pdf')).toBe('attachment; filename="doc.pdf"')
  })

  it('is inline with ?inline=1, so an <iframe> renders the PDF', async () => {
    expect(await disposition('path=doc.pdf&inline=1')).toBe('inline; filename="doc.pdf"')
  })

  it('HttpStore.getUrl asks for inline only when told to', () => {
    const client = HttpStore('https://h.example/v1/files')
    expect(client.getUrl!('a b.pdf')).toBe('https://h.example/v1/files/get?path=a%20b.pdf')
    expect(client.getUrl!('a b.pdf', { inline: true })).toBe('https://h.example/v1/files/get?path=a%20b.pdf&inline=1')
  })
})

describe('prefix allow-list denials', () => {
  // A store whose allow-list excludes the path: `/list` and `/get` answer
  // 404 (not 500), and the body names the path but not the allow-list.
  const deny = (label: string, path: string) => Object.assign(new Error(`${label} "${path}" not under an allowed prefix`), { name: 'ForbiddenPathError' })
  const denying: Store = {
    ...MockStore(FIXTURE),
    async list(prefix) { throw deny('list prefix', prefix) },
    async get(path) { throw deny('get path', path) },
    async getStream(path) { throw deny('get path', path) },
    async head(path) { throw deny('head path', path) },
  }
  const handlers = createHandlers(denying, { basePath: '/v1/files' })
  const call = async (qs: string) => {
    const resp = await handlers.handle(new Request(`https://h.example/v1/files/${qs}`))
    return { status: resp!.status, body: await resp!.json() }
  }

  it('maps a denied list to 404', async () => {
    expect(await call('list?prefix=.dvc/')).toEqual({ status: 404, body: { error: 'list prefix ".dvc/" not under an allowed prefix' } })
  })

  it('maps a denied get to 404', async () => {
    expect(await call('get?path=.dvc/x')).toEqual({ status: 404, body: { error: 'get path ".dvc/x" not under an allowed prefix' } })
  })
})

describe('HttpStore (conformance via createHandlers over a MockStore)', () => {
  runStoreConformance(() => HttpStore('https://h.example/v1/files', {
    fetch: fetchFromHandlers(MockStore(CONFORMANCE_FIXTURE, { pageSize: 3 }), { basePath: '/v1/files' }),
  }))
})

describe('/get', () => {
  const bin = new Uint8Array(Array.from({ length: 256 }, (_, i) => i))
  async function get(store: Store, init?: RequestInit, path = 'bin') {
    const handlers = createHandlers(store, { basePath: '/v1/files', corsOrigin: null })
    const res = (await handlers.handle(new Request(`https://h.example/v1/files/get?path=${path}`, init)))!
    const body = new Uint8Array(await res.arrayBuffer())
    return { status: res.status, headers: Object.fromEntries(res.headers), body: Array.from(body) }
  }
  const range = (a: number, b: number) => Array.from({ length: b - a }, (_, i) => a + i)
  const base = { 'accept-ranges': 'bytes', 'content-disposition': 'attachment; filename="bin"', 'last-modified': 'Thu, 01 Jan 2026 00:00:00 GMT' }
  /** `list` and `get` only: `/get` buffers, and `HEAD` probes. */
  const bare = (store: Store): Store => ({ list: store.list, get: store.get, capabilities: { range: true } })

  for (const [name, make] of [['streamed', () => MockStore({ bin })], ['buffered', () => bare(MockStore({ bin }))]] as const) {
    it(`Range a-b, a-, -n (${name})`, async () => {
      expect(await get(make(), { headers: { Range: 'bytes=10-12' } })).toEqual({
        status: 206, headers: { ...base, 'content-length': '3', 'content-range': 'bytes 10-12/256' }, body: range(10, 13),
      })
      expect(await get(make(), { headers: { Range: 'bytes=250-' } })).toEqual({
        status: 206, headers: { ...base, 'content-length': '6', 'content-range': 'bytes 250-255/256' }, body: range(250, 256),
      })
      expect(await get(make(), { headers: { Range: 'bytes=-6' } })).toEqual({
        status: 206, headers: { ...base, 'content-length': '6', 'content-range': 'bytes 250-255/256' }, body: range(250, 256),
      })
      const past = await get(make(), { headers: { Range: 'bytes=999-' } })
      expect([past.status, past.headers['content-range']]).toEqual([416, 'bytes */256'])
    })

    it(`HEAD (${name})`, async () => {
      expect(await get(make(), { method: 'HEAD' })).toEqual({ status: 200, headers: { 'accept-ranges': 'bytes', 'content-length': '256', 'last-modified': base['last-modified'] }, body: [] })
    })
  }

  it('sends the store\'s ETag, which HttpStore reads back', async () => {
    const r2 = R2Store(fakeR2Bucket({ bin }))
    const res = await get(r2, { method: 'HEAD' })
    expect(res.headers.etag).toBe('"etag-3-256"')
    const client = HttpStore('https://h.example/v1/files', { fetch: fetchFromHandlers(r2, { basePath: '/v1/files' }) })
    expect(await client.head!('bin')).toEqual({ size: 256, etag: 'etag-3-256', lastModified: '2026-01-01T00:00:00.000Z' })
    const got = await client.get('bin', { offset: 0, length: 2 })
    expect([got.totalSize, got.etag, got.lastModified]).toEqual([256, 'etag-3-256', '2026-01-01T00:00:00.000Z'])
  })

  it('HEAD uses Store.head when there is one', async () => {
    const mock = MockStore({ bin })
    const calls: string[] = []
    const store: Store = { ...mock, get: (p, r) => { calls.push('get'); return mock.get(p, r) }, head: p => { calls.push('head'); return mock.head!(p) } }
    await get(store, { method: 'HEAD' })
    expect(calls).toEqual(['head'])
  })
})

describe('S3 facade over an HttpStore', () => {
  it('a derived ETag agrees between the listing and a HEAD', async () => {
    // The listing has the store's ms-precision mtime; a HEAD's comes from
    // `Last-Modified`, to the second. The derived ETag uses seconds.
    const backing = MockStore({ 'a.txt': { bytes: new TextEncoder().encode('hi'), lastModified: '2026-03-04T05:06:07.890Z' } })
    const client = HttpStore('https://h.example/v1/files', { fetch: fetchFromHandlers(backing, { basePath: '/v1/files' }) })
    const s3 = createS3Handlers({ buckets: { b: client } })
    const listing = await (await s3.handle(new Request('https://s3.test/b?list-type=2')))!.text()
    const head = (await s3.handle(new Request('https://s3.test/b/a.txt', { method: 'HEAD' })))!
    const listed = listing.match(/<ETag>&quot;(.*?)&quot;<\/ETag>/)![1]
    expect(head.headers.get('ETag')).toBe(`"${listed}"`)
    expect(listed).toMatch(/^[0-9a-f]{16}-1$/)
  })
})
