import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { __resetRegistry, describeParams, reflectParams } from 'use-prms'
import { FILE_TREE_PARAMS, makeUrlPersistedState } from '../src/url-state'

/** Every `use('key', …)` / `use<T>('key', …)` in the lib: the keys its
 *  components persist through `usePersistedState`. */
function persistedKeys(dir: string): string[] {
  const keys = new Set<string>()
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) { persistedKeys(path).forEach(k => keys.add(k)); continue }
    if (!/\.tsx?$/.test(name)) continue
    for (const m of readFileSync(path, 'utf8').matchAll(/\buse(?:<[^>]+>)?\('([A-Za-z_-]+)'/g)) keys.add(m[1]!)
  }
  return [...keys].sort()
}

describe('url-state', () => {
  it('describes every key the lib persists', () => {
    expect(Object.keys(FILE_TREE_PARAMS).sort()).toEqual(persistedKeys('src'))
  })

  it('refuses a key map that puts two keys on one URL key', () => {
    expect(() => makeUrlPersistedState({ keys: { page: 'p', sort: 'p' } }))
      .toThrow(new Error('url-state: `sort` and `page` both map to `?p=`'))
    // An unrenamed key keeps its name, so it collides too.
    expect(() => makeUrlPersistedState({ keys: { open: 'q' } }))
      .toThrow(new Error('url-state: `open` and `q` both map to `?q=`'))
  })

  it('refuses a rename whose alias another key now uses, when aliases are on', () => {
    expect(() => makeUrlPersistedState({ keys: { view: 'v', q: 'view' }, aliases: true }))
      .toThrow(new Error('url-state: `view` is renamed to `?v=`, but `q` now uses `?view=`; drop `aliases`'))
    // Off by default: renaming a key to free its name for the app's own
    // param mustn't read that param as the old name.
    expect(typeof makeUrlPersistedState({ keys: { view: 'v', q: 'view' } })).toBe('function')
  })
})

/** Each reflected key with its owner and any conflict, in registry order. */
const owners = () => reflectParams({ strategy: 'query' }).map(r => [r.key, r.owner ?? null, r.conflicts ?? []])

describe('url-state: owner', () => {
  afterEach(() => __resetRegistry())

  it('declares every key, under the app\'s names, as file-tree\'s; an app key on one is a conflict', () => {
    const use = makeUrlPersistedState({ keys: { view: 'v', open: 'o' } })
    use.declare()
    describeParams({ q: { label: 'App search' } })
    expect(owners()).toEqual([
      ['v', 'file-tree', []],
      ['o', 'file-tree', []],
      ['q', 'file-tree', [{ key: 'q', owners: ['file-tree', null] }]],
      ['hide', 'file-tree', []],
      ['sort', 'file-tree', []],
      ['page', 'file-tree', []],
      ['rows', 'file-tree', []],
      ['table', 'file-tree', []],
      ['fold', 'file-tree', []],
      ['depth', 'file-tree', []],
      ['jq', 'file-tree', []],
      ['cw', 'file-tree', []],
      ['cmp', 'file-tree', []],
    ])
  })

  it('stays declared until every holder lets go', () => {
    const use = makeUrlPersistedState()
    const a = use.declare()
    const b = use.declare()
    a()
    a()
    expect(owners().map(([key]) => key)).toEqual(['view', 'open', 'q', 'hide', 'sort', 'page', 'rows', 'table', 'fold', 'depth', 'jq', 'cw', 'cmp'])
    b()
    expect(owners()).toEqual([])
  })
})
