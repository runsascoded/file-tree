import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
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
