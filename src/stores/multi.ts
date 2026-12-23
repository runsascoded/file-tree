/** `MultiStore` — a virtual `Store` that splices N child stores under
 *  named top-level dirs. The first path segment routes to a child;
 *  listing the empty prefix synthesizes a directory entry per child.
 *
 * Usage:
 *   import { MultiStore } from '@rdub/file-tree/stores/multi'
 *   const store = MultiStore({
 *     ctbk: R2Store(env.CTBK, { prefixes: ['gbfs/', 'avail/'] }),
 *     crashes: R2Store(env.NJ_CRASHES, { prefixes: ['raw/'] }),
 *   })
 *
 * Listing `''` returns `[{ key: 'ctbk/', isDir: true }, { key: 'crashes/', isDir: true }]`.
 * Listing `'ctbk/'` delegates to the `ctbk` child with prefix `''`.
 * Listing `'ctbk/gbfs/'` delegates to the `ctbk` child with prefix `'gbfs/'`,
 * then re-prefixes returned keys with `ctbk/` so the UI sees a single
 * unified namespace.
 *
 * `range` capability is the AND of all children — if any child can't
 * range-read, neither can the composite.
 */
import { compareKeys } from '../keys'
import type { Entry, GetResult, GetStreamResult, GetUrlOptions, HeadResult, ListAllOptions, ListOptions, ListResult, Range, Store } from '../types'
import { NotFoundError } from '../types'
import { concatListAll } from './_listAll'

export type MultiStoreInput = Record<string, Store>

export function MultiStore(children: MultiStoreInput): Store {
  const names = Object.keys(children)
  for (const n of names) {
    if (n === '' || n.includes('/')) {
      throw new Error(`MultiStore: invalid child name ${JSON.stringify(n)} (must be non-empty, no '/')`)
    }
  }
  const sortedNames = [...names].sort()
  const every = (has: (s: Store) => boolean) => names.length > 0 && names.every(n => has(children[n]))

  function split(path: string): { name: string; child: Store; rest: string } | null {
    const slashIdx = path.indexOf('/')
    const name = slashIdx < 0 ? path : path.slice(0, slashIdx)
    const child = children[name]
    if (!child) return null
    const rest = slashIdx < 0 ? '' : path.slice(slashIdx + 1)
    return { name, child, rest }
  }

  return {
    async list(prefix, opts: ListOptions = {}): Promise<ListResult> {
      // Virtual root: synthesize a dir per child.
      if (prefix === '' || prefix === '/') {
        return {
          entries: sortedNames.map(name => ({ key: `${name}/`, isDir: true })),
        }
      }
      const split1 = split(prefix.replace(/\/+$/, ''))
      if (!split1) {
        // Unknown child name. Match other stores' shape: empty list, no cursor.
        return { entries: [] }
      }
      const { name, child, rest } = split1
      const childPrefix = rest === '' ? '' : (rest.endsWith('/') ? rest : `${rest}/`)
      const r = await child.list(childPrefix, opts)
      const entries: Entry[] = r.entries.map(e => ({ ...e, key: `${name}/${e.key}` }))
      const out: ListResult = { entries }
      if (r.cursor) out.cursor = r.cursor
      return out
    },

    async get(path: string, range?: Range): Promise<GetResult> {
      const s = split(path)
      if (!s) throw new NotFoundError(path)
      return s.child.get(s.rest, range)
    },

    capabilities: {
      range: every(s => s.capabilities?.range === true),
    },

    // `listAll`, `head` and `getStream` follow the same all-or-nothing rule
    // as `getUrl` below: a server checks for each once, not per path.
    ...(every(s => typeof s.listAll === 'function')
      ? {
          async listAll(prefix: string, opts: ListAllOptions = {}): Promise<ListResult> {
            // A prefix past the first `/` is inside one child; one before it
            // (`''`, or a partial name) spans each child it's a prefix of,
            // in key order of `<name>/`.
            const slash = prefix.indexOf('/')
            const targets = slash >= 0
              ? (children[prefix.slice(0, slash)] ? [{ name: prefix.slice(0, slash), rest: prefix.slice(slash + 1) }] : [])
              : names
                  .filter(n => `${n}/`.startsWith(prefix))
                  .sort((a, b) => compareKeys(`${a}/`, `${b}/`))
                  .map(name => ({ name, rest: '' }))
            return concatListAll(
              targets.map(({ name, rest }) => {
                const base = `${name}/`
                return {
                  base,
                  async listAll(o) {
                    const r = await children[name].listAll!(rest, {
                      limit: o.limit,
                      ...(o.cursor ? { cursor: o.cursor } : {}),
                      ...(o.startAfter !== undefined ? { startAfter: o.startAfter.slice(base.length) } : {}),
                    })
                    const out: ListResult = { entries: r.entries.map(e => ({ ...e, key: base + e.key })) }
                    if (r.cursor) out.cursor = r.cursor
                    return out
                  },
                }
              }),
              opts,
              1000,
            )
          },
        }
      : {}),

    ...(every(s => typeof s.head === 'function')
      ? {
          async head(path: string): Promise<HeadResult> {
            const s = split(path)
            if (!s) throw new NotFoundError(path)
            return s.child.head!(s.rest)
          },
        }
      : {}),

    ...(every(s => typeof s.getStream === 'function')
      ? {
          async getStream(path: string, range?: Range): Promise<GetStreamResult> {
            const s = split(path)
            if (!s) throw new NotFoundError(path)
            return s.child.getStream!(s.rest, range)
          },
        }
      : {}),

    // Only expose `getUrl` if *every* child can produce one — that way
    // the UI's "is download supported here?" check is a simple
    // `typeof store.getUrl === 'function'` instead of a per-path probe.
    ...(names.length > 0 && names.every(n => typeof children[n].getUrl === 'function')
      ? {
          getUrl(path: string, opts?: GetUrlOptions): string {
            const s = split(path)
            if (!s) throw new Error(`MultiStore.getUrl: no child for ${JSON.stringify(path)}`)
            // Type-narrowing: the every() check above guarantees getUrl is defined.
            return s.child.getUrl!(s.rest, opts)
          },
        }
      : {}),

    // Same all-or-nothing rule as `getUrl`: only expose if every child
    // can mint a URL on demand. Async-presigning store + binding-only
    // sibling would otherwise have to be a per-path probe at the UI.
    ...(names.length > 0 && names.every(n => typeof children[n].getDownloadUrl === 'function')
      ? {
          async getDownloadUrl(path: string, opts?: { expiresIn?: number }): Promise<string> {
            const s = split(path)
            if (!s) throw new Error(`MultiStore.getDownloadUrl: no child for ${JSON.stringify(path)}`)
            return s.child.getDownloadUrl!(s.rest, opts)
          },
        }
      : {}),
  }
}
