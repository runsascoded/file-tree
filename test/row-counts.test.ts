import { describe, expect, it } from 'vitest'
import { PATH_2013_PARQUET } from '../site/src/fixtures/path2013'
import { limiter } from '../src/react/rowCounts'
import { parquetRows } from '../src/renderers/parquetRows'
import { MockStore } from '../src/stores/mock'
import type { Range } from '../src/types'

const KEY = 'ridership/2013.pqt'

/** A store of the one file, recording each read. */
function recording(bytes = PATH_2013_PARQUET) {
  const store = MockStore({ [KEY]: bytes })
  const reads: (Range | undefined)[] = []
  return { reads, store: { ...store, get: (path: string, range?: Range) => { reads.push(range); return store.get(path, range) } } }
}

describe('parquetRows', () => {
  it('counts from the footer, in one read off the end of the file', async () => {
    // Padded in front, so its end is all that could have been read. Offsets
    // in the footer are wrong then, but counting doesn't follow them.
    const padded = new Uint8Array(300_000)
    padded.set(PATH_2013_PARQUET, padded.length - PATH_2013_PARQUET.length)
    const { store, reads } = recording(padded)
    expect(await parquetRows.count(store, { key: KEY, size: padded.length, isDir: false })).toBe(204)
    expect(reads).toEqual([{ offset: 300_000 - 65_536, length: 65_536 }])
  })

  it('finds the size first when the listing has none', async () => {
    const { store } = recording()
    expect(await parquetRows.count(store, { key: KEY, isDir: false })).toBe(204)
  })

  it('counts parquet files, in stores that can read part of one', () => {
    const store = MockStore({})
    const whole = { ...store, capabilities: { range: false } }
    const match = (key: string, s = store) => parquetRows.match({ key, isDir: false }, s)
    expect([match('a/b.parquet'), match('b.PQT'), match('b.csv'), match('parquet'), match('a/b.parquet', whole)])
      .toEqual([true, true, false, false, false])
  })
})

describe('limiter', () => {
  /** Tasks that finish when told to. */
  function tasks(max: number) {
    const limit = limiter(max)
    const started: string[] = []
    const finish = new Map<string, (failure?: Error) => void>()
    const add = (name: string, wanted: () => boolean = () => true) => limit(
      () => new Promise<void>((resolve, reject) => {
        started.push(name)
        finish.set(name, failure => (failure ? reject(failure) : resolve()))
      }),
      wanted,
    )
    return { add, finish, started }
  }
  const settle = () => new Promise(resolve => setTimeout(resolve))

  it('runs so many at once, in order', async () => {
    const { add, finish, started } = tasks(2)
    for (const name of ['a', 'b', 'c', 'd']) void add(name)
    await settle()
    expect(started).toEqual(['a', 'b'])
    finish.get('b')!()
    await settle()
    expect(started).toEqual(['a', 'b', 'c'])
  })

  it('moves on after a failure', async () => {
    const { add, finish, started } = tasks(1)
    const failed = add('a').catch((e: Error) => e.message)
    void add('b')
    await settle()
    finish.get('a')!(new Error('no'))
    expect(await failed).toBe('no')
    await settle()
    expect(started).toEqual(['a', 'b'])
  })

  it('skips what nobody wants by the time its turn comes', async () => {
    const { add, finish, started } = tasks(1)
    let wanted = true
    void add('a')
    void add('b', () => wanted)
    void add('c')
    await settle()
    wanted = false
    finish.get('a')!()
    await settle()
    expect(started).toEqual(['a', 'c'])
  })
})
