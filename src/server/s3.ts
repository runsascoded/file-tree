/** A read-only, anonymous S3 API over any `Store`s.
 *
 * `createS3Handlers({ buckets: { njt: store } })` answers the slice of S3
 * that bulk readers use, so `aws s3 sync --no-sign-request`, rclone, DuckDB
 * `s3://` globs, s3fs / pandas and polars work against a site with no keys:
 *
 *   GET  /                           ListBuckets
 *   HEAD /<bucket>                   HeadBucket
 *   GET  /<bucket>?location          GetBucketLocation
 *   GET  /<bucket>?list-type=2       ListObjectsV2 (`prefix`, `delimiter` `/`
 *                                    or none, `max-keys`, `continuation-token`,
 *                                    `start-after`, `encoding-type=url`)
 *   GET  /<bucket>                   ListObjects (v1: `marker`, `NextMarker`)
 *   GET  /<bucket>/<key>             GetObject (`Range`, `If-None-Match`,
 *                                    `If-Modified-Since`, `response-*`)
 *   HEAD /<bucket>/<key>             HeadObject
 *   OPTIONS *                        CORS preflight
 *
 * Path-style addressing only (`<basePath>/<bucket>/<key>`). Writes get 403
 * `AccessDenied`, as S3 answers anonymous writers; other subresources
 * (`?acl`, `?tagging`, …) get 501 `NotImplemented`. Credentials are never
 * checked: signed requests (boto3 and DuckDB sign whenever they find any
 * keys) work like unsigned ones.
 *
 * What a bucket shows is its store's business: a key a store hides (e.g.
 * outside `R2Store`'s `prefixes`) is 404 `NoSuchKey` and in no listing,
 * so a response never confirms it exists.
 */
import { compareKeys, dirOf } from '../keys'
import type { Entry, HeadResult, Range, Store } from '../types'
import { withLength } from './body'
import type { HandlerContext, Handlers } from './index'
import { closedRange, parseRangeHeader, resolveRange } from './range'

export interface CreateS3HandlersOptions {
  /** Bucket name → store. One per site is the usual case. */
  buckets: Record<string, Store>
  /** Path the S3 API lives under, e.g. `/s3`. Defaults to the root, as an
   *  S3 endpoint usually is (`s3.<site>`). */
  basePath?: string
  /** CORS origin to advertise. Defaults to `*`. `null` sends no CORS
   *  headers and refuses preflights. */
  corsOrigin?: string | null
  /** What `GetBucketLocation` and `HeadBucket` report. Default `us-east-1`,
   *  which clients assume when they're told nothing. */
  region?: string
  /** Largest listing page, and the default. At most (and by default) 1000,
   *  as in S3. */
  maxKeys?: number
}

const XMLNS = 'http://s3.amazonaws.com/doc/2006-03-01/'
const XML_DECL = '<?xml version="1.0" encoding="UTF-8"?>'
const EPOCH = '1970-01-01T00:00:00.000Z'

/** S3 subresources this facade doesn't implement: a `GET` with any of them
 *  is 501. Everything else in a query is ignored, which keeps presigned-URL
 *  parameters (`X-Amz-Signature`, …), `x-id` and the like harmless. */
const UNSUPPORTED = new Set([
  'accelerate', 'acl', 'analytics', 'attributes', 'cors', 'delete', 'encryption',
  'intelligent-tiering', 'inventory', 'legal-hold', 'lifecycle', 'logging', 'metrics',
  'notification', 'object-lock', 'ownershipControls', 'partNumber', 'policy',
  'policyStatus', 'publicAccessBlock', 'replication', 'requestPayment', 'restore',
  'retention', 'select', 'session', 'tagging', 'torrent', 'uploadId', 'uploads',
  'versionId', 'versioning', 'versions', 'website',
])

/** `response-*` query overrides → the header each sets on GetObject. */
const RESPONSE_OVERRIDES: Record<string, string> = {
  'response-cache-control': 'Cache-Control',
  'response-content-disposition': 'Content-Disposition',
  'response-content-encoding': 'Content-Encoding',
  'response-content-language': 'Content-Language',
  'response-content-type': 'Content-Type',
  'response-expires': 'Expires',
}

const ERRORS = {
  AccessDenied: [403, 'Access Denied'],
  InternalError: [500, 'We encountered an internal error. Please try again.'],
  InvalidArgument: [400, 'Invalid Argument'],
  InvalidRange: [416, 'The requested range is not satisfiable'],
  InvalidURI: [400, "Couldn't parse the specified URI."],
  NoSuchBucket: [404, 'The specified bucket does not exist'],
  NoSuchKey: [404, 'The specified key does not exist.'],
  NotImplemented: [501, 'A header or query you provided implies functionality that is not implemented.'],
} as const satisfies Record<string, readonly [number, string]>

type ErrorCode = keyof typeof ERRORS

export function createS3Handlers(opts: CreateS3HandlersOptions): Handlers {
  const base = (opts.basePath ?? '').replace(/\/+$/, '')
  const cors = opts.corsOrigin === undefined ? '*' : opts.corsOrigin
  const region = opts.region ?? 'us-east-1'
  const cap = Math.min(opts.maxKeys ?? 1000, 1000)
  const buckets = new Map(Object.entries(opts.buckets))
  const corsHeaders: Record<string, string> = cors
    ? {
        'Access-Control-Allow-Origin': cors,
        'Access-Control-Expose-Headers': 'ETag, Content-Range, Content-Length, Content-Type, Last-Modified, Accept-Ranges, x-amz-request-id',
      }
    : {}

  return {
    async handle(request: Request, _ctx?: HandlerContext): Promise<Response | null> {
      const url = new URL(request.url)
      if (base && url.pathname !== base && !url.pathname.startsWith(`${base}/`)) return null
      const rest = url.pathname.slice(base.length).replace(/^\//, '')
      const r = new Reply(newRequestId(), request.method === 'HEAD', corsHeaders)

      if (request.method === 'OPTIONS') {
        if (!cors) return r.error('AccessDenied')
        return new Response(null, {
          status: 204,
          headers: {
            ...corsHeaders,
            'Access-Control-Allow-Methods': 'GET, HEAD',
            'Access-Control-Allow-Headers': request.headers.get('Access-Control-Request-Headers') ?? '*',
            'Access-Control-Max-Age': '86400',
            'x-amz-request-id': r.requestId,
          },
        })
      }
      if (request.method !== 'GET' && request.method !== 'HEAD') return r.error('AccessDenied')

      let bucketName: string, key: string
      try {
        const slash = rest.indexOf('/')
        bucketName = decodeURIComponent(slash < 0 ? rest : rest.slice(0, slash))
        key = slash < 0 ? '' : decodeURIComponent(rest.slice(slash + 1))
      } catch {
        return r.error('InvalidURI')
      }

      if (bucketName === '') return r.xml(listBucketsXml([...buckets.keys()].sort(compareKeys)))
      const store = buckets.get(bucketName)
      if (!store) return r.error('NoSuchBucket', { BucketName: bucketName })
      const q = url.searchParams
      for (const name of q.keys()) {
        if (UNSUPPORTED.has(name)) return r.error('NotImplemented', key ? { Key: key } : { BucketName: bucketName })
      }

      if (key === '') {
        if (request.method === 'HEAD') return r.empty(200, { 'x-amz-bucket-region': region })
        if (q.has('location')) {
          return r.xml(`${XML_DECL}\n<LocationConstraint xmlns="${XMLNS}">${region === 'us-east-1' ? '' : esc(region)}</LocationConstraint>`)
        }
        return listObjects(store, bucketName, q, cap, r)
      }
      return getObject(store, key, request, q, r)
    },
  }
}

/** Builds one request's responses: each carries the request's id, and the
 *  CORS headers. */
class Reply {
  constructor(readonly requestId: string, readonly head: boolean, readonly cors: Record<string, string>) {}

  headers(extra: Record<string, string> = {}): Headers {
    return new Headers({ ...this.cors, 'x-amz-request-id': this.requestId, ...extra })
  }

  xml(body: string, status = 200): Response {
    return new Response(this.head ? null : body, { status, headers: this.headers({ 'Content-Type': 'application/xml' }) })
  }

  empty(status: number, extra: Record<string, string> = {}): Response {
    return new Response(null, { status, headers: this.headers(extra) })
  }

  /** S3's error document. A HEAD gets the status alone, as from S3. */
  error(code: ErrorCode, fields: Record<string, string> = {}, message?: string, extra: Record<string, string> = {}): Response {
    const [status, defaultMessage] = ERRORS[code]
    const body = [
      XML_DECL,
      '<Error>',
      `  <Code>${code}</Code>`,
      `  <Message>${esc(message ?? defaultMessage)}</Message>`,
      ...Object.entries(fields).map(([k, v]) => `  <${k}>${esc(v)}</${k}>`),
      `  <RequestId>${this.requestId}</RequestId>`,
      '</Error>',
    ].join('\n')
    return new Response(this.head ? null : body, { status, headers: this.headers({ 'Content-Type': 'application/xml', ...extra }) })
  }
}

function newRequestId(): string {
  const b = crypto.getRandomValues(new Uint8Array(8))
  return Array.from(b, x => x.toString(16).padStart(2, '0')).join('').toUpperCase()
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')
}

/** `encoding-type=url`'s encoding: what boto3 (`unquote_plus`) and Go
 *  (`url.QueryUnescape`) both decode. `/` stays readable. */
function urlEncode(s: string): string {
  return encodeURIComponent(s).replace(/%2F/g, '/')
}

function isMissing(e: unknown): boolean {
  return e instanceof Error && (e.name === 'NotFoundError' || e.name === 'ForbiddenPathError')
}

function listBucketsXml(names: string[]): string {
  return [
    XML_DECL,
    `<ListAllMyBucketsResult xmlns="${XMLNS}">`,
    '  <Owner><ID>anonymous</ID><DisplayName>anonymous</DisplayName></Owner>',
    '  <Buckets>',
    ...names.map(n => `    <Bucket><Name>${esc(n)}</Name><CreationDate>${EPOCH}</CreationDate></Bucket>`),
    '  </Buckets>',
    '</ListAllMyBucketsResult>',
  ].join('\n')
}

// ---------------------------------------------------------------------------
// Listing

/** One listed thing: a file, or (with a delimiter) a common prefix. */
type Item = { key: string; entry: Entry } | { key: string; entry?: undefined }

interface Listed {
  items: Item[]
  /** Where the next page starts, when there is one. */
  next?: Token
}

/** A listing's place, between pages. Sent as an opaque string (`encodeToken`):
 *  `continuation-token` in v2, `NextMarker` in v1.
 *
 *  - `a`: from `listAll`; `k` is the last key sent, the next page's
 *    `startAfter`.
 *  - `d` (one level, with a delimiter) and `w` (a walk of `list()`, without
 *    one): a stack of frames from the prefix's directory down, each
 *    `[cursor, last]` — the store cursor its current page was fetched with,
 *    and the last entry taken from it. A frame's directory is its parent's
 *    `last`, so it isn't kept. Resuming re-fetches each page once. */
type Token =
  | { m: 'a'; p: string; k: string }
  | { m: 'd' | 'w'; p: string; f: Array<[string | null, string | null]> }

const TOKEN_TAG = 'ft1.'

function encodeToken(t: Token): string {
  const bytes = new TextEncoder().encode(JSON.stringify(t))
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return TOKEN_TAG + btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** A token of ours, or `undefined` for anything else (which, as a v1
 *  `marker`, is then a key). */
function decodeToken(s: string): Token | undefined {
  if (!s.startsWith(TOKEN_TAG)) return undefined
  try {
    const bin = atob(s.slice(TOKEN_TAG.length).replace(/-/g, '+').replace(/_/g, '/'))
    const t = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0))))
    if (typeof t?.p !== 'string') return undefined
    if (t.m === 'a' && typeof t.k === 'string') return t
    if ((t.m === 'd' || t.m === 'w') && Array.isArray(t.f)) return t
  } catch {
    // Not one of ours.
  }
  return undefined
}

async function listObjects(store: Store, bucket: string, q: URLSearchParams, cap: number, r: Reply): Promise<Response> {
  const v2 = q.has('list-type')
  if (v2 && q.get('list-type') !== '2') return r.error('InvalidArgument', { ArgumentName: 'list-type' }, 'Invalid List Type specified in Request')
  const prefix = q.get('prefix') ?? ''
  const delimiter = q.get('delimiter') ?? ''
  if (delimiter !== '' && delimiter !== '/') {
    return r.error('NotImplemented', { BucketName: bucket }, 'Only "/" is supported as a delimiter.')
  }
  const encodingType = q.get('encoding-type')
  if (encodingType !== null && encodingType !== 'url') {
    return r.error('InvalidArgument', { ArgumentName: 'encoding-type' }, 'Invalid Encoding Method specified in Request')
  }
  const maxKeysParam = q.get('max-keys')
  if (maxKeysParam !== null && !/^\d+$/.test(maxKeysParam)) {
    return r.error('InvalidArgument', { ArgumentName: 'max-keys' }, 'Provided max-keys not an integer or within integer range')
  }
  const maxKeys = Math.min(maxKeysParam === null ? cap : parseInt(maxKeysParam, 10), cap)
  const mode = delimiter ? 'd' : store.listAll ? 'a' : 'w'

  // Where to start: our token (v2's `continuation-token`, or a v1 `marker`
  // we sent as `NextMarker`), else a key (`start-after`, or a v1 `marker`
  // that is one).
  const tokenParam = v2 ? q.get('continuation-token') : null
  const marker = v2 ? null : q.get('marker')
  const startAfterParam = v2 ? q.get('start-after') : null
  let token: Token | undefined
  if (tokenParam !== null) {
    token = decodeToken(tokenParam)
    if (!token || token.m !== mode || token.p !== prefix) {
      return r.error('InvalidArgument', { ArgumentName: 'continuation-token' }, 'The continuation token provided is incorrect')
    }
  } else if (marker) {
    const t = decodeToken(marker)
    if (t && t.m === mode && t.p === prefix) token = t
  }
  const startAfter = token ? undefined : (v2 ? startAfterParam : marker) || undefined

  let listed: Listed
  try {
    listed = maxKeys === 0
      ? { items: [] }
      : mode === 'a'
        ? await listAllPage(store, prefix, token?.m === 'a' ? token.k : startAfter, maxKeys)
        : await walkPage(store, prefix, mode, token && token.m !== 'a' ? token.f : undefined, startAfter, maxKeys)
  } catch (e) {
    return r.error('InternalError', { BucketName: bucket }, e instanceof Error ? e.message : String(e))
  }

  const enc = encodingType === 'url'
  const e = (s: string) => esc(enc ? urlEncode(s) : s)
  const contents = listed.items.filter((i): i is Item & { entry: Entry } => i.entry !== undefined)
  const prefixes = listed.items.filter(i => i.entry === undefined)
  const next = listed.next ? encodeToken(listed.next) : undefined
  const head = [`  <Name>${esc(bucket)}</Name>`, `  <Prefix>${e(prefix)}</Prefix>`]
  if (v2) {
    if (delimiter) head.push(`  <Delimiter>${e(delimiter)}</Delimiter>`)
    head.push(`  <MaxKeys>${maxKeys}</MaxKeys>`)
    if (enc) head.push('  <EncodingType>url</EncodingType>')
    head.push(`  <KeyCount>${listed.items.length}</KeyCount>`)
    if (tokenParam !== null) head.push(`  <ContinuationToken>${esc(tokenParam)}</ContinuationToken>`)
    if (next) head.push(`  <NextContinuationToken>${esc(next)}</NextContinuationToken>`)
    if (startAfterParam) head.push(`  <StartAfter>${e(startAfterParam)}</StartAfter>`)
  } else {
    head.push(`  <Marker>${e(marker ?? '')}</Marker>`)
    if (next) head.push(`  <NextMarker>${e(next)}</NextMarker>`)
    head.push(`  <MaxKeys>${maxKeys}</MaxKeys>`)
    if (delimiter) head.push(`  <Delimiter>${e(delimiter)}</Delimiter>`)
    if (enc) head.push('  <EncodingType>url</EncodingType>')
  }
  head.push(`  <IsTruncated>${next ? 'true' : 'false'}</IsTruncated>`)
  return r.xml([
    XML_DECL,
    `<ListBucketResult xmlns="${XMLNS}">`,
    ...head,
    ...contents.flatMap(({ entry }) => {
      const lastModified = isoOrEpoch(entry.lastModified)
      return [
        '  <Contents>',
        `    <Key>${e(entry.key)}</Key>`,
        `    <LastModified>${lastModified}</LastModified>`,
        `    <ETag>${esc(quoteEtag(entry.etag ?? derivedEtag(entry.key, entry.size ?? 0, lastModified)))}</ETag>`,
        `    <Size>${entry.size ?? 0}</Size>`,
        '    <StorageClass>STANDARD</StorageClass>',
        '  </Contents>',
      ]
    }),
    ...prefixes.map(({ key }) => `  <CommonPrefixes><Prefix>${e(key)}</Prefix></CommonPrefixes>`),
    '</ListBucketResult>',
  ].join('\n'))
}

/** A delimiter-less page from `listAll`: native `startAfter`, so resuming
 *  is cheap. One extra key is asked for, to know whether there's a next
 *  page without sending an empty one. */
async function listAllPage(store: Store, prefix: string, after: string | undefined, maxKeys: number): Promise<Listed> {
  const items: Item[] = []
  let cursor: string | undefined
  try {
    do {
      const res = await store.listAll!(prefix, {
        limit: maxKeys + 1 - items.length,
        ...(after !== undefined ? { startAfter: after } : {}),
        ...(cursor ? { cursor } : {}),
      })
      for (const entry of res.entries) {
        if (!entry.isDir && (after === undefined || compareKeys(entry.key, after) > 0)) items.push({ key: entry.key, entry })
      }
      cursor = res.cursor
    } while (cursor && items.length <= maxKeys)
  } catch (e) {
    if (isMissing(e)) return { items: [] }
    throw e
  }
  if (items.length <= maxKeys) return { items }
  const page = items.slice(0, maxKeys)
  return { items: page, next: { m: 'a', p: prefix, k: page[maxKeys - 1].key } }
}

interface Frame {
  dir: string
  /** The store cursor this frame's current page was fetched with. */
  cursor?: string
  /** The last entry taken from this frame. */
  last?: string
}

/** A page by depth-first walk of `list()` (`w`), or of one level (`d`,
 *  where directories are common prefixes instead of being entered). Each
 *  store page is sorted, and stores page in consecutive key ranges, so
 *  this visits keys in key order: everything under `a/` sorts together,
 *  right where `a/` itself does. A walk can't jump to `startAfter`; it
 *  skips there, passing over whole directories that sort before it. */
async function walkPage(
  store: Store,
  prefix: string,
  mode: 'd' | 'w',
  resume: Array<[string | null, string | null]> | undefined,
  startAfter: string | undefined,
  maxKeys: number,
): Promise<Listed> {
  const frames: Frame[] = []
  if (resume) {
    let dir = dirOf(prefix)
    for (const [cursor, last] of resume) {
      const f: Frame = { dir }
      if (cursor !== null) f.cursor = cursor
      if (last !== null) f.last = last
      frames.push(f)
      if (last === null) break
      dir = last
    }
  } else {
    frames.push({ dir: dirOf(prefix) })
  }

  const pages = new Map<Frame, { entries: Entry[]; next?: string; i: number }>()
  const items: Item[] = []
  let snapshot: Frame[] | undefined
  while (frames.length) {
    const f = frames[frames.length - 1]
    let page = pages.get(f)
    if (!page) {
      const res = await listLevel(store, f.dir, f.cursor)
      const entries = [...res.entries].sort((a, b) => compareKeys(a.key, b.key))
      let i = 0
      if (f.last !== undefined) while (i < entries.length && compareKeys(entries[i].key, f.last) <= 0) i++
      page = { entries, i, ...(res.cursor ? { next: res.cursor } : {}) }
      pages.set(f, page)
    }
    if (page.i >= page.entries.length) {
      pages.delete(f)
      if (page.next) f.cursor = page.next
      else frames.pop()
      continue
    }
    const entry = page.entries[page.i++]
    f.last = entry.key
    // At the top, a partial prefix (`data/20`) admits only some entries.
    if (!entry.key.startsWith(prefix)) continue
    if (entry.isDir) {
      if (mode === 'w') {
        // Enter it unless all of it sorts before `startAfter`.
        if (startAfter === undefined || compareKeys(entry.key, startAfter) > 0 || startAfter.startsWith(entry.key)) {
          frames.push({ dir: entry.key })
        }
        continue
      }
      // As a common prefix: S3 sends one past `startAfter`, or one
      // `startAfter` is inside (keys after it may roll up into it), but not
      // the one a v1 `NextMarker` named.
      if (startAfter !== undefined && compareKeys(entry.key, startAfter) <= 0 && !(startAfter.startsWith(entry.key) && startAfter !== entry.key)) continue
      items.push({ key: entry.key })
    } else {
      if (startAfter !== undefined && compareKeys(entry.key, startAfter) <= 0) continue
      items.push({ key: entry.key, entry })
    }
    if (items.length === maxKeys) snapshot = frames.map(fr => ({ ...fr }))
    if (items.length > maxKeys) {
      return {
        items: items.slice(0, maxKeys),
        next: { m: mode, p: prefix, f: snapshot!.map(fr => [fr.cursor ?? null, fr.last ?? null]) },
      }
    }
  }
  return { items }
}

/** One page of one directory. One the store hides, or that has gone, lists
 *  as empty, as a prefix with no keys does in S3. */
async function listLevel(store: Store, dir: string, cursor: string | undefined): Promise<{ entries: Entry[]; cursor?: string }> {
  try {
    return await store.list(dir, cursor ? { cursor } : undefined)
  } catch (e) {
    if (isMissing(e)) return { entries: [] }
    throw e
  }
}

// ---------------------------------------------------------------------------
// Objects

/** An object's bytes and metadata, however the store gives them. */
interface Body {
  body: BodyInit
  /** Bytes in `body`. */
  size: number
  /** The whole object's size, when known. */
  totalSize?: number
  meta: Omit<HeadResult, 'size'>
}

async function getObject(store: Store, key: string, request: Request, q: URLSearchParams, r: Reply): Promise<Response> {
  const isHead = request.method === 'HEAD'
  const spec = parseRangeHeader(request.headers.get('Range'))
  try {
    // HEAD, and the ranges that count from the end, need the size first.
    let head: HeadResult | undefined = isHead || (spec && spec.kind !== 'closed') ? await headOf(store, key) : undefined
    let range: Range | undefined
    if (spec) {
      if (head) {
        const resolved = resolveRange(spec, head.size)
        if (!resolved) return invalidRange(r, key, head.size, request)
        range = resolved
      } else if (spec.kind === 'closed') {
        range = closedRange(spec)
      }
    }

    let body: Body | undefined
    if (!isHead) {
      try {
        body = await bodyOf(store, key, range)
      } catch (e) {
        // A store may refuse a range past the end rather than clamp it:
        // find the size, and answer 416 or retry with the range it allows.
        if (!range || head || isMissing(e)) throw e
        head = await headOf(store, key)
        const resolved = resolveRange(spec!, head.size)
        if (!resolved) return invalidRange(r, key, head.size, request)
        range = resolved
        body = await bodyOf(store, key, range)
      }
      if (range && body.totalSize === undefined) {
        head ??= await headOf(store, key)
        body.totalSize = head.size
      }
    }

    const totalSize = body?.totalSize ?? head!.size
    if (range && range.offset >= totalSize) {
      await cancel(body?.body)
      return invalidRange(r, key, totalSize, request)
    }
    const meta = { ...(body?.meta ?? {}), ...stripUndefined(head ?? {}) }
    const lastModified = isoOrEpoch(meta.lastModified)
    const etag = quoteEtag(meta.etag ?? derivedEtag(key, totalSize, lastModified))
    const headers = r.headers({
      'Accept-Ranges': 'bytes',
      'Content-Type': meta.contentType ?? 'application/octet-stream',
      ETag: etag,
      'Last-Modified': new Date(lastModified).toUTCString(),
    })

    if (notModified(request, etag, lastModified)) {
      await cancel(body?.body)
      return new Response(null, { status: 304, headers })
    }
    for (const [param, header] of Object.entries(RESPONSE_OVERRIDES)) {
      const v = q.get(param)
      if (v !== null) headers.set(header, v)
    }
    if (range) {
      const length = body ? body.size : range.length
      headers.set('Content-Range', `bytes ${range.offset}-${range.offset + length - 1}/${totalSize}`)
      headers.set('Content-Length', String(length))
      return new Response(body ? withLength(body.body, length) : null, { status: 206, headers })
    }
    headers.set('Content-Length', String(body ? body.size : totalSize))
    return new Response(body ? withLength(body.body, body.size) : null, { status: 200, headers })
  } catch (e) {
    if (isMissing(e)) return r.error('NoSuchKey', { Key: key })
    return r.error('InternalError', { Key: key }, e instanceof Error ? e.message : String(e))
  }
}

function invalidRange(r: Reply, key: string, size: number, request: Request): Response {
  return r.error(
    'InvalidRange',
    { Key: key, RangeRequested: request.headers.get('Range') ?? '', ActualObjectSize: String(size) },
    undefined,
    { 'Content-Range': `bytes */${size}` },
  )
}

/** `HEAD` without `Store.head`: a 1-byte ranged `get`. */
async function headOf(store: Store, key: string): Promise<HeadResult> {
  if (store.head) return store.head(key)
  const res = await store.get(key, { offset: 0, length: 1 })
  return { size: res.totalSize ?? res.bytes.byteLength, ...metaOf(res) }
}

async function bodyOf(store: Store, key: string, range: Range | undefined): Promise<Body> {
  if (store.getStream) {
    const res = await store.getStream(key, range)
    return { body: res.body, size: res.size, totalSize: res.totalSize, meta: metaOf(res) }
  }
  const res = await store.get(key, range)
  const out: Body = { body: res.bytes as BodyInit, size: res.bytes.byteLength, meta: metaOf(res) }
  const totalSize = res.totalSize ?? (range ? undefined : res.bytes.byteLength)
  if (totalSize !== undefined) out.totalSize = totalSize
  return out
}

function metaOf(res: { contentType?: string; etag?: string; lastModified?: string }): Omit<HeadResult, 'size'> {
  const out: Omit<HeadResult, 'size'> = {}
  if (res.contentType) out.contentType = res.contentType
  if (res.etag) out.etag = res.etag
  if (res.lastModified) out.lastModified = res.lastModified
  return out
}

function stripUndefined<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>
}

async function cancel(body: BodyInit | undefined): Promise<void> {
  if (body instanceof ReadableStream) await body.cancel().catch(() => {})
}

/** `If-None-Match` (any listed tag, or `*`), else `If-Modified-Since`
 *  (to the second, as HTTP dates are). */
function notModified(request: Request, etag: string, lastModified: string): boolean {
  const inm = request.headers.get('If-None-Match')
  if (inm !== null) {
    return inm.split(',').some(t => {
      const tag = t.trim().replace(/^W\//, '')
      return tag === '*' || tag === etag
    })
  }
  const ims = request.headers.get('If-Modified-Since')
  if (ims !== null) {
    const since = Date.parse(ims)
    if (!isNaN(since)) return Math.floor(Date.parse(lastModified) / 1000) <= Math.floor(since / 1000)
  }
  return false
}

/** S3 always sends `LastModified`. A store without one gets the epoch: then
 *  `aws s3 sync` (which copies when the source is newer, or the size
 *  differs) re-copies only files whose size changed. */
function isoOrEpoch(lastModified: string | undefined): string {
  if (!lastModified) return EPOCH
  const t = Date.parse(lastModified)
  return isNaN(t) ? EPOCH : new Date(t).toISOString()
}

function quoteEtag(etag: string): string {
  return etag.startsWith('"') ? etag : `"${etag}"`
}

/** An ETag for a store that has none, stable across listings, HEADs and
 *  GETs: a hash of the key, size and mtime (to the second, since a HEAD's
 *  `Last-Modified` has no milliseconds).
 *
 *  It must not look like an MD5 (32 hex digits): rclone and `aws s3` read
 *  such an ETag as the content's MD5, and would see every file as changed.
 *  Ending in `-1` makes it read as a multipart upload's, which they don't
 *  compare (`rclone check` then compares sizes). */
export function derivedEtag(key: string, size: number, lastModified: string): string {
  const s = `${key}\0${size}\0${Math.floor(Date.parse(lastModified) / 1000)}`
  return `${fnv1a(s, 0x811c9dc5)}${fnv1a(s, 0x01000193)}-1`
}

function fnv1a(s: string, seed: number): string {
  let h = seed >>> 0
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(16).padStart(8, '0')
}
