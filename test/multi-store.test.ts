/** Tests for `MultiStore`. Two angles:
 *  1. Run the full conformance harness against a single-child `MultiStore`
 *     (proves the splicing is faithful — list/get/range/404 all forward).
 *  2. Direct unit tests of multi-child semantics: virtual root, namespacing,
 *     unknown child names.
 */
import { describe, expect, it } from 'vitest'
import { MockStore } from '../src/stores/mock'
import { MultiStore } from '../src/stores/multi'
import type { Entry, ListResult, Store } from '../src/types'
import { NotFoundError } from '../src/types'
import { CONFORMANCE_FIXTURE, runStoreConformance } from '../src/test/conformance'

/** Wrap a `MultiStore` so the conformance suite (which uses unprefixed
 *  paths) sees one specific child as if it were the root. */
function childView(multi: Store, name: string): Store {
  const ns = `${name}/`
  return {
    async list(prefix, opts) {
      const r: ListResult = await multi.list(ns + prefix, opts)
      const entries: Entry[] = r.entries.map(e => ({ ...e, key: e.key.slice(ns.length) }))
      const out: ListResult = { entries }
      if (r.cursor) out.cursor = r.cursor
      return out
    },
    async get(path, range) {
      return multi.get(ns + path, range)
    },
    ...(multi.capabilities ? { capabilities: multi.capabilities } : {}),
  }
}

describe('MultiStore (conformance via single-child view)', () => {
  runStoreConformance(() =>
    childView(
      MultiStore({ child: MockStore(CONFORMANCE_FIXTURE, { pageSize: 3 }) }),
      'child',
    ),
  )
})

describe('MultiStore (multi-child semantics)', () => {
  function makeMulti(): Store {
    return MultiStore({
      a: MockStore({ 'one.txt': 'A1', 'sub/two.txt': 'A2' }),
      b: MockStore({ 'three.txt': 'B1' }),
    })
  }

  it('virtual root lists children alphabetically as dirs, no cursor', async () => {
    const multi = makeMulti()
    const r = await multi.list('')
    expect(r.entries).toEqual([
      { key: 'a/', isDir: true },
      { key: 'b/', isDir: true },
    ])
    expect(r.cursor).toBeUndefined()
  })

  it('list("/") behaves like list("")', async () => {
    const multi = makeMulti()
    expect(await multi.list('/')).toEqual(await multi.list(''))
  })

  it('listing a child re-prefixes returned keys with the child name', async () => {
    const multi = makeMulti()
    const r = await multi.list('a/')
    const keys = r.entries.map(e => e.key).sort()
    expect(keys).toEqual(['a/one.txt', 'a/sub/'])
  })

  it('listing nested under a child forwards prefix correctly', async () => {
    const multi = makeMulti()
    const r = await multi.list('a/sub/')
    const keys = r.entries.map(e => e.key)
    expect(keys).toEqual(['a/sub/two.txt'])
  })

  it('listing without trailing slash on a known child still works', async () => {
    const multi = makeMulti()
    const r = await multi.list('b')
    const keys = r.entries.map(e => e.key)
    expect(keys).toEqual(['b/three.txt'])
  })

  it('listing an unknown child returns empty entries', async () => {
    const multi = makeMulti()
    const r = await multi.list('nope/')
    expect(r.entries).toEqual([])
    expect(r.cursor).toBeUndefined()
  })

  it('get forwards to the right child and strips the name prefix', async () => {
    const multi = makeMulti()
    const r = await multi.get('a/one.txt')
    expect(new TextDecoder().decode(r.bytes)).toBe('A1')
  })

  it('get on unknown child throws NotFoundError', async () => {
    const multi = makeMulti()
    await expect(multi.get('nope/anything')).rejects.toMatchObject({ name: 'NotFoundError' })
  })

  it('get on missing key within a known child propagates NotFoundError', async () => {
    const multi = makeMulti()
    await expect(multi.get('a/missing.txt')).rejects.toMatchObject({ name: 'NotFoundError' })
  })

  it('range capability is AND of children', async () => {
    const noRange: Store = {
      list: async () => ({ entries: [] }),
      get: async () => ({ bytes: new Uint8Array() }),
      capabilities: { range: false },
    }
    expect(MultiStore({ a: MockStore({}), b: noRange }).capabilities?.range).toBe(false)
    expect(MultiStore({ a: MockStore({}), b: MockStore({}) }).capabilities?.range).toBe(true)
  })

  it('rejects child names containing "/" or empty string', () => {
    expect(() => MultiStore({ 'a/b': MockStore({}) })).toThrow(/invalid child name/)
    expect(() => MultiStore({ '': MockStore({}) })).toThrow(/invalid child name/)
  })

  it('getDownloadUrl is exposed only when every child has it; delegates with prefix + opts', async () => {
    const calls: Array<{ path: string; opts?: { expiresIn?: number } }> = []
    const withDl: Store = {
      list: async () => ({ entries: [] }),
      get: async () => ({ bytes: new Uint8Array() }),
      async getDownloadUrl(p, o) { calls.push({ path: p, ...(o ? { opts: o } : {}) }); return `signed://${p}` },
    }
    // One child without → composite omits it.
    expect(MultiStore({ a: MockStore({}), b: withDl }).getDownloadUrl).toBeUndefined()
    // All children with → composite forwards.
    const multi = MultiStore({ a: withDl, b: withDl })
    expect(multi.getDownloadUrl).toBeTypeOf('function')
    expect(await multi.getDownloadUrl!('a/foo.txt')).toBe('signed://foo.txt')
    expect(await multi.getDownloadUrl!('b/sub/bar', { expiresIn: 120 })).toBe('signed://sub/bar')
    expect(calls).toEqual([
      { path: 'foo.txt' },
      { path: 'sub/bar', opts: { expiresIn: 120 } },
    ])
    await expect(multi.getDownloadUrl!('nope/x')).rejects.toThrow(/no child for/)
  })

  it('getUrl is exposed only when every child has it; delegates with prefix stripped', () => {
    const withUrl: Store = {
      list: async () => ({ entries: [] }),
      get: async () => ({ bytes: new Uint8Array() }),
      getUrl: (p) => `https://x/${p}`,
    }
    // One child without getUrl → composite omits it.
    expect(MultiStore({ a: MockStore({}), b: withUrl }).getUrl).toBeUndefined()
    // All children with getUrl → composite forwards.
    const multi = MultiStore({ a: withUrl, b: withUrl })
    expect(multi.getUrl).toBeTypeOf('function')
    expect(multi.getUrl!('a/foo.txt')).toBe('https://x/foo.txt')
    expect(multi.getUrl!('b/sub/bar')).toBe('https://x/sub/bar')
    expect(() => multi.getUrl!('unknown/x')).toThrow(/no child for/)
  })
})

describe('MultiStore listAll', () => {
  const multi = () => MultiStore({
    'a-b': MockStore({ 'x.txt': '1' }),
    a: MockStore({ 'one.txt': 'A1', 'sub/two.txt': 'A2' }),
    b: MockStore({ 'three.txt': 'B1' }),
  })
  const keys = async (store: Store, prefix: string, o = {}) => (await store.listAll!(prefix, o)).entries.map(e => e.key)

  it('lists children in key order of `<name>/` (`a-b/` before `a/`)', async () => {
    expect(await keys(multi(), '')).toEqual(['a-b/x.txt', 'a/one.txt', 'a/sub/two.txt', 'b/three.txt'])
  })

  it('routes a prefix past the first `/`, and spans children for a partial name', async () => {
    expect(await keys(multi(), 'a/s')).toEqual(['a/sub/two.txt'])
    expect(await keys(multi(), 'a')).toEqual(['a-b/x.txt', 'a/one.txt', 'a/sub/two.txt'])
    expect(await keys(multi(), 'zz/')).toEqual([])
  })

  it('startAfter, and paging across children', async () => {
    expect(await keys(multi(), '', { startAfter: 'a/one.txt' })).toEqual(['a/sub/two.txt', 'b/three.txt'])
    expect(await keys(multi(), '', { startAfter: 'a-b/' })).toEqual(['a-b/x.txt', 'a/one.txt', 'a/sub/two.txt', 'b/three.txt'])
    const pages: string[][] = []
    let cursor: string | undefined
    do {
      const r: ListResult = await multi().listAll!('', { limit: 3, ...(cursor ? { cursor } : {}) })
      pages.push(r.entries.map(e => e.key))
      cursor = r.cursor
    } while (cursor)
    expect(pages).toEqual([['a-b/x.txt', 'a/one.txt', 'a/sub/two.txt'], ['b/three.txt']])
  })

  it('is absent unless every child has it', () => {
    const httpLike: Store = { list: async () => ({ entries: [] }), get: async p => { throw new NotFoundError(p) } }
    const mixed = MultiStore({ a: MockStore({}), b: httpLike })
    expect([mixed.listAll, mixed.head, mixed.getStream]).toEqual([undefined, undefined, undefined])
  })
})
