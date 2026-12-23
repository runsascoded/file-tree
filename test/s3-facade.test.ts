/** The S3 facade (`createS3Handlers`): exact responses, golden XML or
 *  parsed pages. `S3Store` / `GcsStore` also run the conformance suite
 *  through it (`s3-store.test.ts`, `gcs-store.test.ts`). */
import { describe, expect, it } from 'vitest'
import { compareKeys } from '../src/keys'
import { createS3Handlers, derivedEtag } from '../src/server/s3'
import { MockStore } from '../src/stores/mock'
import { R2Store } from '../src/stores/r2'
import { CONFORMANCE_FIXTURE, FIXTURE_KEYS } from '../src/test/conformance'
import type { Store } from '../src/types'
import { fakeR2Bucket } from './fakeR2'

const LM = '2026-01-01T00:00:00.000Z'
const XMLNS = 'http://s3.amazonaws.com/doc/2006-03-01/'
const etag = (key: string, size: number) => `&quot;${derivedEtag(key, size, LM)}&quot;`

/** The store with only `list` and `get`: no `listAll` (so listings walk),
 *  no `head`, no `getStream`. */
function bare(store: Store): Store & { calls: string[] } {
  const calls: string[] = []
  return {
    calls,
    list: (prefix, opts) => { calls.push(`list ${prefix}${opts?.cursor ? ` @${opts.cursor}` : ''}`); return store.list(prefix, opts) },
    get: (path, range) => { calls.push(`get ${path}`); return store.get(path, range) },
    capabilities: { range: true },
  }
}

interface Res {
  status: number
  headers: Record<string, string>
  body: string
}

async function call(store: Store | Record<string, Store>, path: string, init?: RequestInit, opts: { basePath?: string; region?: string } = {}): Promise<Res> {
  const buckets = 'list' in store ? { b: store as Store } : store
  const facade = createS3Handlers({ buckets, ...opts })
  const res = await facade.handle(new Request(`https://s3.example.test${path}`, init))
  if (!res) throw new Error(`no route: ${path}`)
  const headers = Object.fromEntries([...res.headers].filter(([k]) => k !== 'x-amz-request-id'))
  expect(res.headers.get('x-amz-request-id')).toMatch(/^[0-9A-F]{16}$/)
  const body = (await res.text()).replace(/<RequestId>[0-9A-F]{16}<\/RequestId>/, '<RequestId>ID</RequestId>')
  return { status: res.status, headers, body }
}

const fixture = () => MockStore(CONFORMANCE_FIXTURE, { pageSize: 3 })

interface Page {
  truncated: boolean
  keys: string[]
  prefixes: string[]
  next?: string
}

function parsePage(xml: string): Page {
  const all = (re: RegExp) => [...xml.matchAll(re)].map(m => m[1])
  const next = xml.match(/<(?:NextContinuationToken|NextMarker)>(.*?)<\//)?.[1]
  return {
    truncated: xml.includes('<IsTruncated>true</IsTruncated>'),
    keys: all(/<Key>(.*?)<\/Key>/g),
    prefixes: all(/<CommonPrefixes><Prefix>(.*?)<\/Prefix>/g),
    ...(next ? { next } : {}),
  }
}

/** Every page of a v2 listing, following continuation tokens. */
async function pagesV2(store: Store, query: string): Promise<Page[]> {
  const pages: Page[] = []
  let token: string | undefined
  for (let i = 0; i < 50; i++) {
    const res = await call(store, `/b?list-type=2&${query}${token ? `&continuation-token=${encodeURIComponent(token)}` : ''}`)
    expect(res.status).toBe(200)
    const page = parsePage(res.body)
    pages.push(page)
    token = page.next
    if (!token) return pages
  }
  throw new Error('pagesV2: no last page')
}

const strip = (pages: Page[]) => pages.map(({ next: _, ...p }) => p)

describe('ListObjectsV2', () => {
  it('with a delimiter: files, then common prefixes', async () => {
    const res = await call(fixture(), '/b?list-type=2&delimiter=%2F')
    expect(res.status).toBe(200)
    expect(res.headers['content-type']).toBe('application/xml')
    expect(res.body).toBe([
      '<?xml version="1.0" encoding="UTF-8"?>',
      `<ListBucketResult xmlns="${XMLNS}">`,
      '  <Name>b</Name>',
      '  <Prefix></Prefix>',
      '  <Delimiter>/</Delimiter>',
      '  <MaxKeys>1000</MaxKeys>',
      '  <KeyCount>4</KeyCount>',
      '  <IsTruncated>false</IsTruncated>',
      '  <Contents>',
      '    <Key>README.md</Key>',
      `    <LastModified>${LM}</LastModified>`,
      `    <ETag>${etag('README.md', 29)}</ETag>`,
      '    <Size>29</Size>',
      '    <StorageClass>STANDARD</StorageClass>',
      '  </Contents>',
      '  <Contents>',
      '    <Key>binary.bin</Key>',
      `    <LastModified>${LM}</LastModified>`,
      `    <ETag>${etag('binary.bin', 256)}</ETag>`,
      '    <Size>256</Size>',
      '    <StorageClass>STANDARD</StorageClass>',
      '  </Contents>',
      '  <CommonPrefixes><Prefix>data/</Prefix></CommonPrefixes>',
      '  <CommonPrefixes><Prefix>docs/</Prefix></CommonPrefixes>',
      '</ListBucketResult>',
    ].join('\n'))
  })

  it('without a delimiter: every key under the prefix, in key order', async () => {
    expect(strip(await pagesV2(fixture(), ''))).toEqual([{ truncated: false, keys: FIXTURE_KEYS, prefixes: [] }])
    expect(strip(await pagesV2(fixture(), 'prefix=data/202'))).toEqual([
      { truncated: false, keys: ['data/2024/q1.csv', 'data/2024/q2.csv', 'data/2025/q1.csv'], prefixes: [] },
    ])
    expect(strip(await pagesV2(fixture(), 'prefix=docs/&delimiter=/'))).toEqual([
      { truncated: false, keys: ['docs/intro.md'], prefixes: ['docs/guide/'] },
    ])
    // A partial name, as `aws s3 ls s3://b/do` sends.
    expect(strip(await pagesV2(fixture(), 'prefix=do&delimiter=/'))).toEqual([{ truncated: false, keys: [], prefixes: ['docs/'] }])
    expect(strip(await pagesV2(fixture(), 'prefix=nope/'))).toEqual([{ truncated: false, keys: [], prefixes: [] }])
  })

  it('a truncated page, and its continuation', async () => {
    const first = await call(fixture(), '/b?list-type=2&max-keys=3')
    const { next } = parsePage(first.body)
    expect(first.body).toBe([
      '<?xml version="1.0" encoding="UTF-8"?>',
      `<ListBucketResult xmlns="${XMLNS}">`,
      '  <Name>b</Name>',
      '  <Prefix></Prefix>',
      '  <MaxKeys>3</MaxKeys>',
      '  <KeyCount>3</KeyCount>',
      `  <NextContinuationToken>${next}</NextContinuationToken>`,
      '  <IsTruncated>true</IsTruncated>',
      ...FIXTURE_KEYS.slice(0, 3).flatMap(key => {
        const size = key === 'README.md' ? 29 : key === 'binary.bin' ? 256 : 8
        return [
          '  <Contents>',
          `    <Key>${key}</Key>`,
          `    <LastModified>${LM}</LastModified>`,
          `    <ETag>${etag(key, size)}</ETag>`,
          `    <Size>${size}</Size>`,
          '    <StorageClass>STANDARD</StorageClass>',
          '  </Contents>',
        ]
      }),
      '</ListBucketResult>',
    ].join('\n'))
    expect(next).toMatch(/^ft1\.[\w-]+$/)
    const second = await call(fixture(), `/b?list-type=2&max-keys=3&continuation-token=${next}`)
    expect(second.body.split('\n').slice(2, 9)).toEqual([
      '  <Name>b</Name>',
      '  <Prefix></Prefix>',
      '  <MaxKeys>3</MaxKeys>',
      '  <KeyCount>3</KeyCount>',
      `  <ContinuationToken>${next}</ContinuationToken>`,
      `  <NextContinuationToken>${parsePage(second.body).next}</NextContinuationToken>`,
      '  <IsTruncated>true</IsTruncated>',
    ])
    expect(strip(await pagesV2(fixture(), 'max-keys=3'))).toEqual([
      { truncated: true, keys: FIXTURE_KEYS.slice(0, 3), prefixes: [] },
      { truncated: true, keys: FIXTURE_KEYS.slice(3, 6), prefixes: [] },
      { truncated: false, keys: FIXTURE_KEYS.slice(6), prefixes: [] },
    ])
    // With a delimiter, common prefixes count toward `max-keys`.
    expect(strip(await pagesV2(fixture(), 'delimiter=/&max-keys=3'))).toEqual([
      { truncated: true, keys: ['README.md', 'binary.bin'], prefixes: ['data/'] },
      { truncated: false, keys: [], prefixes: ['docs/'] },
    ])
  })

  it('a full last page is not truncated', async () => {
    expect(strip(await pagesV2(fixture(), 'max-keys=4'))).toEqual([
      { truncated: true, keys: FIXTURE_KEYS.slice(0, 4), prefixes: [] },
      { truncated: false, keys: FIXTURE_KEYS.slice(4), prefixes: [] },
    ])
  })

  it('start-after', async () => {
    const res = await call(fixture(), '/b?list-type=2&start-after=data/2024/q2.csv')
    expect(res.body.split('\n').slice(2, 8)).toEqual([
      '  <Name>b</Name>',
      '  <Prefix></Prefix>',
      '  <MaxKeys>1000</MaxKeys>',
      '  <KeyCount>4</KeyCount>',
      '  <StartAfter>data/2024/q2.csv</StartAfter>',
      '  <IsTruncated>false</IsTruncated>',
    ])
    expect(parsePage(res.body).keys).toEqual(FIXTURE_KEYS.slice(4))
    // Any key: here one inside `docs/guide/`, and with a delimiter, where
    // the prefix it falls in is still listed.
    expect(strip(await pagesV2(fixture(), 'start-after=docs/guide/a'))).toEqual([{ truncated: false, keys: FIXTURE_KEYS.slice(5), prefixes: [] }])
    expect(strip(await pagesV2(fixture(), 'delimiter=/&start-after=binary.bin'))).toEqual([{ truncated: false, keys: [], prefixes: ['data/', 'docs/'] }])
    expect(strip(await pagesV2(fixture(), 'delimiter=/&start-after=data/2024/q1.csv'))).toEqual([{ truncated: false, keys: [], prefixes: ['data/', 'docs/'] }])
  })

  it('encoding-type=url on a key with spaces and &', async () => {
    const store = MockStore({ 'odd dir/a b&c.txt': 'x', 'odd dir/sub/d.txt': 'y' })
    const lines = async (q: string) => (await call(store, `/b?list-type=2&${q}`)).body.split('\n')
    expect(await lines('prefix=odd%20dir/&delimiter=/&encoding-type=url')).toEqual([
      '<?xml version="1.0" encoding="UTF-8"?>',
      `<ListBucketResult xmlns="${XMLNS}">`,
      '  <Name>b</Name>',
      '  <Prefix>odd%20dir/</Prefix>',
      '  <Delimiter>/</Delimiter>',
      '  <MaxKeys>1000</MaxKeys>',
      '  <EncodingType>url</EncodingType>',
      '  <KeyCount>2</KeyCount>',
      '  <IsTruncated>false</IsTruncated>',
      '  <Contents>',
      '    <Key>odd%20dir/a%20b%26c.txt</Key>',
      `    <LastModified>${LM}</LastModified>`,
      `    <ETag>${etag('odd dir/a b&c.txt', 1)}</ETag>`,
      '    <Size>1</Size>',
      '    <StorageClass>STANDARD</StorageClass>',
      '  </Contents>',
      '  <CommonPrefixes><Prefix>odd%20dir/sub/</Prefix></CommonPrefixes>',
      '</ListBucketResult>',
    ])
    expect((await lines('prefix=odd%20dir/&delimiter=/')).filter(l => l.includes('Key>') || l.includes('Prefix>'))).toEqual([
      '  <Prefix>odd dir/</Prefix>',
      '    <Key>odd dir/a b&amp;c.txt</Key>',
      '  <CommonPrefixes><Prefix>odd dir/sub/</Prefix></CommonPrefixes>',
    ])
  })
})

describe('ListObjects (v1)', () => {
  it('marker and NextMarker', async () => {
    const first = await call(fixture(), '/b?max-keys=2&delimiter=/')
    const { next } = parsePage(first.body)
    expect(first.body).toBe([
      '<?xml version="1.0" encoding="UTF-8"?>',
      `<ListBucketResult xmlns="${XMLNS}">`,
      '  <Name>b</Name>',
      '  <Prefix></Prefix>',
      '  <Marker></Marker>',
      `  <NextMarker>${next}</NextMarker>`,
      '  <MaxKeys>2</MaxKeys>',
      '  <Delimiter>/</Delimiter>',
      '  <IsTruncated>true</IsTruncated>',
      '  <Contents>',
      '    <Key>README.md</Key>',
      `    <LastModified>${LM}</LastModified>`,
      `    <ETag>${etag('README.md', 29)}</ETag>`,
      '    <Size>29</Size>',
      '    <StorageClass>STANDARD</StorageClass>',
      '  </Contents>',
      '  <Contents>',
      '    <Key>binary.bin</Key>',
      `    <LastModified>${LM}</LastModified>`,
      `    <ETag>${etag('binary.bin', 256)}</ETag>`,
      '    <Size>256</Size>',
      '    <StorageClass>STANDARD</StorageClass>',
      '  </Contents>',
      '</ListBucketResult>',
    ].join('\n'))
    const second = parsePage((await call(fixture(), `/b?max-keys=2&delimiter=/&marker=${next}`)).body)
    expect(second).toEqual({ truncated: false, keys: [], prefixes: ['data/', 'docs/'] })
  })

  it('a marker that is a key, as clients send without NextMarker', async () => {
    expect(parsePage((await call(fixture(), '/b?marker=data/2025/q1.csv')).body)).toEqual({ truncated: false, keys: FIXTURE_KEYS.slice(5), prefixes: [] })
    // A common prefix as the marker skips all of it.
    expect(parsePage((await call(fixture(), '/b?delimiter=/&marker=data/')).body)).toEqual({ truncated: false, keys: [], prefixes: ['docs/'] })
  })
})

describe('buckets', () => {
  it('ListBuckets', async () => {
    const res = await call({ zeta: fixture(), alpha: fixture() }, '/')
    expect(res.body).toBe([
      '<?xml version="1.0" encoding="UTF-8"?>',
      `<ListAllMyBucketsResult xmlns="${XMLNS}">`,
      '  <Owner><ID>anonymous</ID><DisplayName>anonymous</DisplayName></Owner>',
      '  <Buckets>',
      '    <Bucket><Name>alpha</Name><CreationDate>1970-01-01T00:00:00.000Z</CreationDate></Bucket>',
      '    <Bucket><Name>zeta</Name><CreationDate>1970-01-01T00:00:00.000Z</CreationDate></Bucket>',
      '  </Buckets>',
      '</ListAllMyBucketsResult>',
    ].join('\n'))
  })

  it('GetBucketLocation: us-east-1 is empty, as S3 sends it', async () => {
    expect((await call(fixture(), '/b?location')).body).toBe(`<?xml version="1.0" encoding="UTF-8"?>\n<LocationConstraint xmlns="${XMLNS}"></LocationConstraint>`)
    expect((await call(fixture(), '/b?location', undefined, { region: 'eu-west-1' })).body).toBe(`<?xml version="1.0" encoding="UTF-8"?>\n<LocationConstraint xmlns="${XMLNS}">eu-west-1</LocationConstraint>`)
  })

  it('HeadBucket', async () => {
    const res = await call(fixture(), '/b', { method: 'HEAD' })
    expect([res.status, res.headers['x-amz-bucket-region'], res.body]).toEqual([200, 'us-east-1', ''])
    expect((await call(fixture(), '/nope', { method: 'HEAD' })).status).toBe(404)
  })

  it('under a base path', async () => {
    const res = await call(fixture(), '/s3/b/README.md', undefined, { basePath: '/s3/' })
    expect([res.status, res.body]).toEqual([200, '# fixture\n\nTop-level readme.\n'])
    const facade = createS3Handlers({ buckets: { b: fixture() }, basePath: '/s3' })
    expect(await facade.handle(new Request('https://x.test/s3x/b'))).toBeNull()
    expect(await facade.handle(new Request('https://x.test/other'))).toBeNull()
  })
})

describe('objects', () => {
  const bytes = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => String.fromCharCode(from + i)).join('')
  async function get(store: Store, path: string, init?: RequestInit) {
    const facade = createS3Handlers({ buckets: { b: store } })
    const res = (await facade.handle(new Request(`https://s3.example.test${path}`, init)))!
    const headers = Object.fromEntries([...res.headers].filter(([k]) => !['x-amz-request-id', 'access-control-allow-origin', 'access-control-expose-headers'].includes(k)))
    const body = new Uint8Array(await res.arrayBuffer())
    return { status: res.status, headers, body: String.fromCharCode(...body) }
  }
  const binHeaders = {
    'accept-ranges': 'bytes',
    'content-type': 'application/octet-stream',
    etag: `"${derivedEtag('binary.bin', 256, LM)}"`,
    'last-modified': 'Thu, 01 Jan 2026 00:00:00 GMT',
  }

  for (const [name, make] of [['with head + getStream', fixture], ['with only get', () => bare(fixture())]] as const) {
    describe(name, () => {
      it('GetObject and HeadObject', async () => {
        expect(await get(make(), '/b/binary.bin')).toEqual({ status: 200, headers: { ...binHeaders, 'content-length': '256' }, body: bytes(0, 256) })
        expect(await get(make(), '/b/binary.bin', { method: 'HEAD' })).toEqual({ status: 200, headers: { ...binHeaders, 'content-length': '256' }, body: '' })
      })

      it('Range: a-b, a-, -n', async () => {
        expect(await get(make(), '/b/binary.bin', { headers: { Range: 'bytes=10-19' } })).toEqual({
          status: 206, headers: { ...binHeaders, 'content-length': '10', 'content-range': 'bytes 10-19/256' }, body: bytes(10, 20),
        })
        expect(await get(make(), '/b/binary.bin', { headers: { Range: 'bytes=250-' } })).toEqual({
          status: 206, headers: { ...binHeaders, 'content-length': '6', 'content-range': 'bytes 250-255/256' }, body: bytes(250, 256),
        })
        expect(await get(make(), '/b/binary.bin', { headers: { Range: 'bytes=-6' } })).toEqual({
          status: 206, headers: { ...binHeaders, 'content-length': '6', 'content-range': 'bytes 250-255/256' }, body: bytes(250, 256),
        })
        // Past the end is clamped; more than the whole is the whole.
        expect(await get(make(), '/b/binary.bin', { headers: { Range: 'bytes=250-999' } })).toEqual({
          status: 206, headers: { ...binHeaders, 'content-length': '6', 'content-range': 'bytes 250-255/256' }, body: bytes(250, 256),
        })
        expect((await get(make(), '/b/binary.bin', { headers: { Range: 'bytes=-999' } })).headers['content-range']).toBe('bytes 0-255/256')
        // Several ranges, or nonsense: the whole object, as from S3.
        expect((await get(make(), '/b/binary.bin', { headers: { Range: 'bytes=0-1,5-6' } })).status).toBe(200)
      })

      it('416 for a range that starts past the end', async () => {
        for (const range of ['bytes=256-300', 'bytes=999-', 'bytes=-0']) {
          const res = await call(make(), '/b/binary.bin', { headers: { Range: range } })
          expect([res.status, res.headers['content-range'], res.body]).toEqual([416, 'bytes */256', [
            '<?xml version="1.0" encoding="UTF-8"?>',
            '<Error>',
            '  <Code>InvalidRange</Code>',
            '  <Message>The requested range is not satisfiable</Message>',
            '  <Key>binary.bin</Key>',
            `  <RangeRequested>${range}</RangeRequested>`,
            '  <ActualObjectSize>256</ActualObjectSize>',
            '  <RequestId>ID</RequestId>',
            '</Error>',
          ].join('\n')])
        }
      })
    })
  }

  it('If-None-Match / If-Modified-Since → 304', async () => {
    const tag = binHeaders.etag
    expect((await get(fixture(), '/b/binary.bin', { headers: { 'If-None-Match': tag } })).status).toBe(304)
    expect((await get(fixture(), '/b/binary.bin', { headers: { 'If-None-Match': '"other"' } })).status).toBe(200)
    expect((await get(fixture(), '/b/binary.bin', { headers: { 'If-Modified-Since': 'Thu, 01 Jan 2026 00:00:00 GMT' } })).status).toBe(304)
    expect((await get(fixture(), '/b/binary.bin', { headers: { 'If-Modified-Since': 'Wed, 31 Dec 2025 23:59:59 GMT' } })).status).toBe(200)
  })

  it('response-content-type / response-content-disposition', async () => {
    const res = await get(fixture(), '/b/README.md?response-content-type=text%2Fmarkdown&response-content-disposition=attachment%3B%20filename%3D%22r.md%22')
    expect([res.headers['content-type'], res.headers['content-disposition']]).toEqual(['text/markdown', 'attachment; filename="r.md"'])
  })

  it('the store\'s own etag and type, when it has them', async () => {
    const store = R2Store(fakeR2Bucket({ 'a.txt': 'hello' }))
    expect((await get(store, '/b/a.txt', { method: 'HEAD' })).headers).toEqual({
      'accept-ranges': 'bytes',
      'content-length': '5',
      'content-type': 'application/octet-stream',
      etag: '"etag-5-5"',
      'last-modified': 'Thu, 01 Jan 2026 00:00:00 GMT',
    })
    const typed = MockStore({ 'p.json': { bytes: new TextEncoder().encode('{}'), contentType: 'application/json' } })
    expect((await get(typed, '/b/p.json')).headers['content-type']).toBe('application/json')
  })

  it('signed and presigned requests work like anonymous ones', async () => {
    const signed = await get(fixture(), '/b/README.md', {
      headers: {
        Authorization: 'AWS4-HMAC-SHA256 Credential=AKIAFAKE/20261223/us-east-1/s3/aws4_request, SignedHeaders=host, Signature=abc',
        'x-amz-content-sha256': 'UNSIGNED-PAYLOAD',
        'x-amz-date': '20261223T000000Z',
      },
    })
    expect([signed.status, signed.body]).toEqual([200, '# fixture\n\nTop-level readme.\n'])
    const presigned = await get(fixture(), '/b/README.md?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=x&X-Amz-Date=20261223T000000Z&X-Amz-Expires=60&X-Amz-SignedHeaders=host&X-Amz-Signature=abc&x-id=GetObject')
    expect([presigned.status, presigned.body]).toEqual([200, '# fixture\n\nTop-level readme.\n'])
    const listed = await call(fixture(), '/b?list-type=2&delimiter=/&X-Amz-Signature=abc')
    expect(parsePage(listed.body).prefixes).toEqual(['data/', 'docs/'])
  })
})

describe('errors', () => {
  const error = (code: string, message: string, fields: Record<string, string>) => [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<Error>',
    `  <Code>${code}</Code>`,
    `  <Message>${message}</Message>`,
    ...Object.entries(fields).map(([k, v]) => `  <${k}>${v}</${k}>`),
    '  <RequestId>ID</RequestId>',
    '</Error>',
  ].join('\n')

  it('NoSuchKey; a HEAD gets no body', async () => {
    expect(await call(fixture(), '/b/nope.txt')).toEqual({
      status: 404,
      headers: { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'ETag, Content-Range, Content-Length, Content-Type, Last-Modified, Accept-Ranges, x-amz-request-id', 'content-type': 'application/xml' },
      body: error('NoSuchKey', 'The specified key does not exist.', { Key: 'nope.txt' }),
    })
    expect([(await call(fixture(), '/b/nope.txt', { method: 'HEAD' })).status, (await call(fixture(), '/b/nope.txt', { method: 'HEAD' })).body]).toEqual([404, ''])
  })

  it('NoSuchBucket', async () => {
    const res = await call(fixture(), '/nope?list-type=2')
    expect([res.status, res.body]).toEqual([404, error('NoSuchBucket', 'The specified bucket does not exist', { BucketName: 'nope' })])
  })

  it('AccessDenied for any write', async () => {
    for (const [method, path] of [['PUT', '/b/new.txt'], ['DELETE', '/b/README.md'], ['POST', '/b/big.bin?uploads'], ['POST', '/b?delete'], ['PATCH', '/b/README.md']]) {
      const res = await call(fixture(), path, { method })
      expect([method, path, res.status, res.body]).toEqual([method, path, 403, error('AccessDenied', 'Access Denied', {})])
    }
  })

  it('NotImplemented for other subresources', async () => {
    const res = await call(fixture(), '/b?acl')
    expect([res.status, res.body]).toEqual([501, error('NotImplemented', 'A header or query you provided implies functionality that is not implemented.', { BucketName: 'b' })])
    expect((await call(fixture(), '/b/README.md?tagging')).body).toBe(error('NotImplemented', 'A header or query you provided implies functionality that is not implemented.', { Key: 'README.md' }))
    expect((await call(fixture(), '/b?versions')).status).toBe(501)
    expect((await call(fixture(), '/b?list-type=2&delimiter=-')).body).toBe(error('NotImplemented', 'Only &quot;/&quot; is supported as a delimiter.', { BucketName: 'b' }))
  })

  it('InvalidArgument', async () => {
    expect((await call(fixture(), '/b?list-type=2&continuation-token=bogus')).body).toBe(error('InvalidArgument', 'The continuation token provided is incorrect', { ArgumentName: 'continuation-token' }))
    expect((await call(fixture(), '/b?list-type=2&max-keys=ten')).body).toBe(error('InvalidArgument', 'Provided max-keys not an integer or within integer range', { ArgumentName: 'max-keys' }))
    expect((await call(fixture(), '/b?list-type=2&encoding-type=base64')).status).toBe(400)
    // A token for another prefix.
    const { next } = parsePage((await call(fixture(), '/b?list-type=2&max-keys=1')).body)
    expect((await call(fixture(), `/b?list-type=2&prefix=docs/&continuation-token=${next}`)).status).toBe(400)
  })

  it('InternalError for a store that fails', async () => {
    const broken: Store = { list: async () => { throw new Error('backend down') }, get: async () => { throw new Error('backend down') } }
    expect((await call(broken, '/b?list-type=2')).body).toBe(error('InternalError', 'backend down', { BucketName: 'b' }))
    expect((await call(broken, '/b/x')).body).toBe(error('InternalError', 'backend down', { Key: 'x' }))
  })
})

const NO_SUCH_SECRET = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<Error>',
  '  <Code>NoSuchKey</Code>',
  '  <Message>The specified key does not exist.</Message>',
  '  <Key>state/secret.json</Key>',
  '  <RequestId>ID</RequestId>',
  '</Error>',
].join('\n')

describe('hidden prefixes', () => {
  const store = () => R2Store(fakeR2Bucket({ 'pub/a.txt': 'a', 'pub/b/c.txt': 'c', 'state/secret.json': 's' }), { prefixes: ['pub/'] })

  it('a hidden key is NoSuchKey to GetObject and HeadObject', async () => {
    const res = await call(store(), '/b/state/secret.json')
    expect([res.status, res.body]).toEqual([404, NO_SUCH_SECRET])
    const missing = await call(store(), '/b/pub/missing.json')
    expect([missing.status, missing.body.replace('pub/missing.json', 'state/secret.json')]).toEqual([404, NO_SUCH_SECRET])
    const head = await call(store(), '/b/state/secret.json', { method: 'HEAD' })
    expect([head.status, head.body]).toEqual([404, ''])
    expect((await call(store(), '/b/pub/a.txt')).status).toBe(200)
  })

  it('and appears in no listing', async () => {
    for (const s of [store, () => bare(store())]) {
      expect(strip(await pagesV2(s(), ''))).toEqual([{ truncated: false, keys: ['pub/a.txt', 'pub/b/c.txt'], prefixes: [] }])
      expect(strip(await pagesV2(s(), 'delimiter=/'))).toEqual([{ truncated: false, keys: [], prefixes: ['pub/'] }])
      expect(strip(await pagesV2(s(), 'prefix=state/'))).toEqual([{ truncated: false, keys: [], prefixes: [] }])
      expect(strip(await pagesV2(s(), 'prefix=state/&delimiter=/'))).toEqual([{ truncated: false, keys: [], prefixes: [] }])
    }
  })
})

describe('listAll and the walk', () => {
  /** Enough keys to page, with dirs of uneven depth and `-` (which sorts
   *  before `/`) to test key order. */
  const KEYS = [
    ...Object.keys(CONFORMANCE_FIXTURE),
    'a-b.txt', 'a/1.txt', 'a/b/2.txt', 'a/b/c/3.txt', 'a/b-c/4.txt', 'a0/5.txt', 'z/6.txt', 'Zed.txt',
    ...Array.from({ length: 12 }, (_, i) => `many/${String(i).padStart(2, '0')}.txt`),
  ]
  const files = Object.fromEntries(KEYS.map(k => [k, k]))
  const sorted = [...KEYS].sort(compareKeys)

  it('produce the same pages, page size included', async () => {
    for (const prefix of ['', 'a', 'a/', 'a/b', 'data/2', 'many/', 'nope']) {
      const expected = sorted.filter(k => k.startsWith(prefix))
      for (const maxKeys of [1, 2, 3, 5, 7, 100]) {
        const query = `prefix=${encodeURIComponent(prefix)}&max-keys=${maxKeys}`
        const viaListAll = strip(await pagesV2(MockStore(files, { pageSize: 4 }), query))
        const viaWalk = strip(await pagesV2(bare(MockStore(files, { pageSize: 4 })), query))
        expect(viaWalk).toEqual(viaListAll)
        expect(viaListAll.flatMap(p => p.keys)).toEqual(expected)
        expect(viaListAll.slice(0, -1).map(p => p.keys.length)).toEqual(viaListAll.slice(0, -1).map(() => maxKeys))
      }
      for (const startAfter of ['a/b', 'a/b/', 'a/b/2.txt', 'm', 'many/05.txt']) {
        const query = `prefix=${encodeURIComponent(prefix)}&start-after=${encodeURIComponent(startAfter)}&max-keys=3`
        expect(strip(await pagesV2(bare(MockStore(files, { pageSize: 4 })), query))).toEqual(strip(await pagesV2(MockStore(files, { pageSize: 4 }), query)))
      }
    }
  })

  it('a walk resumes from its token, not from the start of each directory', async () => {
    const big = MockStore(Object.fromEntries(Array.from({ length: 250 }, (_, i) => [`d/${String(i).padStart(3, '0')}`, 'x'])), { pageSize: 50 })
    const store = bare(big)
    const pages = await pagesV2(store, 'max-keys=100')
    expect(pages.map(p => [p.keys.length, p.truncated])).toEqual([[100, true], [100, true], [50, false]])
    // Each page re-fetches the store page it stopped in (its token keeps
    // that page's cursor) and peeks one key past its end; nothing re-lists
    // `d/` from its start. The root is listed at the start and the end.
    expect(store.calls).toEqual([
      'list ', 'list d/', 'list d/ @NTA=', 'list d/ @MTAw',
      'list d/ @NTA=', 'list d/ @MTAw', 'list d/ @MTUw', 'list d/ @MjAw',
      'list d/ @MTUw', 'list d/ @MjAw', 'list ',
    ])
  })
})
