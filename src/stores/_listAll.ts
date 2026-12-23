/** `listAll` across several key ranges, one after another: a `MultiStore`'s
 *  children, or a scoped store's allowed prefixes. Internal. */
import { compareKeys, maxKey } from '../keys'
import type { Entry, ListAllOptions, ListResult } from '../types'
import { ForbiddenPathError } from '../types'

/** One key range. Every key it lists starts with `base`. */
export interface ListAllSegment {
  base: string
  /** List this range, in the composite's key space. `startAfter` is passed
   *  only when it falls inside the range. */
  listAll(opts: ListAllOptions & { limit: number }): Promise<ListResult>
}

/** A composite's cursor is just its last key: resuming is `startAfter`,
 *  which every `listAll` takes, so no child's cursor needs keeping. */
function encodeCursor(key: string): string {
  return `k:${key}`
}

function decodeCursor(cursor: string | undefined): string | undefined {
  if (cursor === undefined) return undefined
  if (!cursor.startsWith('k:')) throw new Error(`listAll: bad cursor ${JSON.stringify(cursor)}`)
  return cursor.slice(2)
}

/** Page through `segments` (sorted by `base`, no base a prefix of another,
 *  so their ranges are disjoint and in order) as one listing. */
export async function concatListAll(
  segments: ListAllSegment[],
  opts: ListAllOptions,
  defaultLimit: number,
): Promise<ListResult> {
  const after = maxKey(opts.startAfter, decodeCursor(opts.cursor))
  const limit = opts.limit ?? defaultLimit
  const entries: Entry[] = []
  let more = false
  for (let i = 0; i < segments.length; i++) {
    const s = segments[i]
    // A range wholly at or before `after`: its keys all start with `base`,
    // which already sorts below `after`.
    if (after !== undefined && compareKeys(s.base, after) < 0 && !after.startsWith(s.base)) continue
    const startAfter = after !== undefined && after.startsWith(s.base) ? after : undefined
    let cursor: string | undefined
    do {
      const r = await s.listAll({
        limit: limit - entries.length,
        ...(startAfter !== undefined ? { startAfter } : {}),
        ...(cursor ? { cursor } : {}),
      })
      entries.push(...r.entries)
      cursor = r.cursor
    } while (cursor && entries.length < limit)
    if (entries.length >= limit) {
      more = cursor !== undefined || i < segments.length - 1
      break
    }
  }
  const out: ListResult = { entries }
  if (more && entries.length) out.cursor = encodeCursor(entries[entries.length - 1].key)
  return out
}

/** Allowed prefixes with any that another one covers dropped, in key order:
 *  the disjoint ranges `concatListAll` wants. */
function roots(prefixes: string[]): string[] {
  return prefixes
    .filter(p => !prefixes.some(q => q !== p && p.startsWith(q)))
    .filter((p, i, a) => a.indexOf(p) === i)
    .sort(compareKeys)
}

/** `listAll` for a store with a `prefixes` allow-list (`R2Store`, `S3Store`,
 *  `GcsStore`): a prefix inside one allowed prefix lists directly; one above
 *  several lists each in turn; anything else is a `ForbiddenPathError`, as
 *  `list` throws. */
export function scopedListAll(
  allowed: string[] | undefined,
  prefix: string,
  opts: ListAllOptions,
  defaultLimit: number,
  inner: (prefix: string, opts: ListAllOptions) => Promise<ListResult>,
): Promise<ListResult> {
  if (!allowed || allowed.length === 0 || allowed.some(a => prefix.startsWith(a))) {
    return inner(prefix, opts)
  }
  const under = roots(allowed).filter(a => a.startsWith(prefix))
  if (under.length === 0) return Promise.reject(new ForbiddenPathError('listAll prefix', prefix))
  return concatListAll(under.map(a => ({ base: a, listAll: o => inner(a, o) })), opts, defaultLimit)
}
