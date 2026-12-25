/** `useUrlPersistedState` — `use-prms` bridge for
 *  `<FileTree usePersistedState={...}>`. Stringly-shaped (`?key=value`)
 *  URL persistence with omit-on-default; `number` defaults read as
 *  integers, everything else as strings.
 *
 *  This is the one and only place in the lib that imports `use-prms`.
 *  Consumers who don't import this sub-path tree-shake the dep out of
 *  their bundle.
 *
 *  Usage:
 *    import { useUrlPersistedState } from '@rdub/file-tree/url-state'
 *    <FileTree usePersistedState={useUrlPersistedState} ... />
 *
 *  An app with its own params picks file-tree's URL keys and value codes
 *  with `makeUrlPersistedState` (module scope: it returns a hook):
 *    const usePersisted = makeUrlPersistedState({
 *      keys: { view: 'v', open: 'o', page: 'p' },
 *      codes: { view: { list: 'l', tree: 't', split: 's' } },
 *    })
 */
import { useEffect } from 'react'
import { describeParams, useUrlAlias, useUrlState, defStringParam, intParam, type Param } from 'use-prms'
import type { PersistedState } from '../react/persistedState'

export type { PersistedState }

/** The `owner` file-tree's params register under in `use-prms`, so
 *  reflection attributes them and reports a key the app also uses. */
export const OWNER = 'file-tree'

/** Every URL key file-tree's components persist. */
export type FileTreeKey = 'view' | 'open' | 'q' | 'hide' | 'sort' | 'page' | 'rows' | 'table' | 'fold' | 'depth' | 'jq' | 'cw' | 'cmp'

interface KeyDescribe {
  label: string
  description: string
  /** Labels for the key's values, by value (not URL code). */
  values?: Record<string, string>
}

/** What each key holds, for `use-prms` reflection (e.g. use-kbd's "URL
 *  parameters" view). Several components can share a key: `view` is the
 *  folder layout on a folder and table/text on a file; `page`, `q` are
 *  whichever viewer is showing. */
export const FILE_TREE_PARAMS: Readonly<Record<FileTreeKey, KeyDescribe>> = {
  view: {
    label: 'View',
    description: 'A folder\'s layout, or a file\'s table/text view',
    values: { list: 'List', tree: 'Treemap', split: 'List + treemap', diff: 'Compare', table: 'Table', text: 'Text' },
  },
  open: { label: 'Expanded rows', description: 'Listing rows showing their previews, by file name' },
  q: { label: 'Filter', description: 'Filter text for the listing or table' },
  hide: { label: 'Hidden columns', description: 'Comma-separated column names' },
  sort: { label: 'Sort', description: 'Column to sort by; a leading `-` sorts descending' },
  page: { label: 'Page', description: 'Page of a table, or of a PDF' },
  rows: { label: 'Rows per page', description: 'Rows on each page of a table' },
  table: { label: 'Table', description: 'Which SQLite table or view' },
  fold: { label: 'Folded groups', description: 'Collapsed row groups' },
  depth: { label: 'JSON depth', description: 'Levels of a JSON tree shown expanded' },
  jq: { label: 'jq filter', description: 'jq expression applied to a JSON file' },
  cw: { label: 'Column widths', description: 'Resized column widths' },
  cmp: { label: 'Compared snapshots', description: 'The two snapshots a folder compares, `from..to`' },
}

/** A string value's URL form, for values that aren't a fixed set (sort
 *  columns, hidden-column lists). `decode` is given URL text and returns
 *  the value. */
export interface ValueCodec {
  encode: (value: string) => string
  decode: (encoded: string) => string
}

export interface UrlStateOptions {
  /** URL key for each of file-tree's keys, e.g. `{ view: 'v', page: 'p' }`.
   *  Unlisted keys keep their names. */
  keys?: Partial<Record<FileTreeKey, string>>
  /** Short codes for a key's values, e.g. `{ view: { list: 'l', tree: 't' } }`.
   *  Values without a code are written as-is. */
  codes?: Partial<Record<FileTreeKey, Record<string, string>>>
  /** Functional codecs, for string values that aren't a fixed set. */
  codecs?: Partial<Record<FileTreeKey, ValueCodec>>
  /** Read a renamed key's original name too, rewriting it to the new one,
   *  so links from before the rename keep working. Off by default: if the
   *  app itself uses an old name (it renamed `q` to `fq` to free its own
   *  `?q=`), the alias would read the app's value and move it to `?fq=`.
   *  Only for renames that just shorten keys the app doesn't use. */
  aliases?: boolean
}

const KEYS = Object.keys(FILE_TREE_PARAMS) as FileTreeKey[]
const isFileTreeKey = (k: string): k is FileTreeKey => k in FILE_TREE_PARAMS

function codesCodec(codes: Record<string, string>): ValueCodec {
  const back = Object.fromEntries(Object.entries(codes).map(([v, c]) => [c, v]))
  return { encode: v => codes[v] ?? v, decode: c => back[c] ?? c }
}

/** Throws on a key map that would put two of file-tree's keys, or a
 *  renamed key's alias, on the same URL key. The app's own keys aren't
 *  visible here, which is why `aliases` is opt-in. */
function checkKeys(keys: Partial<Record<FileTreeKey, string>>, aliases: boolean): void {
  const owner = new Map<string, FileTreeKey>()
  for (const k of KEYS) {
    const url = keys[k] ?? k
    const prev = owner.get(url)
    if (prev) throw new Error(`url-state: \`${prev}\` and \`${k}\` both map to \`?${url}=\``)
    owner.set(url, k)
  }
  if (!aliases) return
  for (const k of KEYS) {
    const url = keys[k]
    if (url === undefined || url === k) continue
    const other = owner.get(k)
    if (other) throw new Error(`url-state: \`${k}\` is renamed to \`?${url}=\`, but \`${other}\` now uses \`?${k}=\`; drop \`aliases\``)
  }
}

/** The reflection copy for one of file-tree's keys, with value labels
 *  keyed by what the URL holds. */
function describeKey(key: FileTreeKey, codec: ValueCodec | undefined) {
  const { label, description, values } = FILE_TREE_PARAMS[key]
  return {
    label,
    description,
    ...(values ? { values: Object.fromEntries(Object.entries(values).map(([v, l]) => [codec ? codec.encode(v) : v, l])) } : {}),
  }
}

/** A `PersistedState` hook, plus what an app needs to link to file-tree
 *  state under the same keys. */
export type UrlPersistedState = PersistedState & {
  /** The URL key file-tree's `key` is written under. */
  urlKey: (key: FileTreeKey) => string
  /** Query params for a link that sets file-tree state, keys and values
   *  as the hook writes them: `?${usePersisted.params({ table: 'stations' })}`. */
  params: (values: Partial<Record<FileTreeKey, string | number>>) => URLSearchParams
  /** Declare every file-tree key, under these names, to `use-prms`, so a
   *  clash with one of the app's keys is reported even where the component
   *  using it isn't mounted. Done automatically while any file-tree
   *  component using this hook is mounted; call it at startup to declare
   *  them always. Returns a disposer. */
  declare: () => () => void
}

/** A hook for `<FileTree usePersistedState>`, writing file-tree's state
 *  under the keys and codes given. Call at module scope. */
export function makeUrlPersistedState({ keys = {}, codes = {}, codecs = {}, aliases = false }: UrlStateOptions = {}): UrlPersistedState {
  checkKeys(keys, aliases)
  const codecOf = (k: FileTreeKey): ValueCodec | undefined => codecs[k] ?? (codes[k] ? codesCodec(codes[k]!) : undefined)
  const urlKey = (k: FileTreeKey): string => keys[k] ?? k
  const params = (values: Partial<Record<FileTreeKey, string | number>>): URLSearchParams => {
    const out = new URLSearchParams()
    for (const [k, v] of Object.entries(values) as [FileTreeKey, string | number | undefined][]) {
      if (v === undefined) continue
      const codec = codecOf(k)
      out.set(urlKey(k), typeof v === 'string' && codec ? codec.encode(v) : String(v))
    }
    return out
  }

  const catalogue = Object.fromEntries(KEYS.map(k => [urlKey(k), describeKey(k, codecOf(k))]))
  // One declaration while anything holds it: every mounted file-tree hook,
  // plus explicit `declare()` calls.
  let holders = 0
  let undeclare: (() => void) | undefined
  const declare = (): (() => void) => {
    if (holders++ === 0) undeclare = describeParams(catalogue, { owner: OWNER })
    let released = false
    return () => {
      if (released) return
      released = true
      if (--holders === 0) { undeclare?.(); undeclare = undefined }
    }
  }

  const hook = <T extends string | number>(key: string, defaultValue: T): [T, (value: T) => void] => {
    const ft = isFileTreeKey(key) ? key : undefined
    const url = (ft && keys[ft]) || key
    const codec = ft ? codecOf(ft) : undefined
    const describe = ft ? describeKey(ft, codec) : undefined
    // An app key passed through this hook registers as the app's (no owner).
    const opts = describe ? { describe, owner: OWNER } : {}
    useEffect(() => (ft ? declare() : undefined), [ft])

    // A key's branch is fixed by the options, so each call site calls the
    // same hooks every render.
    if (ft && aliases && url !== key) {
      const dec = decoder(defaultValue, codec)
      const canonical: Param<T | undefined> = {
        encode: v => (v === undefined || v === defaultValue ? undefined : encoder(defaultValue, codec)(v)),
        decode: e => (e === undefined ? undefined : dec(e)),
      }
      const [value, setValue] = useUrlAlias<T>({
        keys: [url, key],
        params: { [url]: canonical, [key]: canonical },
        merge: vals => vals[url] ?? vals[key],
        ...opts,
      })
      return [value ?? defaultValue, setValue as (value: T) => void]
    }
    // `as unknown as`: TS can't narrow `T` from a runtime `typeof`.
    if (!codec) {
      const param = (typeof defaultValue === 'number' ? intParam(defaultValue) : defStringParam(defaultValue as string)) as unknown as Param<T>
      return useUrlState(url, param, opts) as unknown as [T, (value: T) => void]
    }
    const dec = decoder(defaultValue, codec)
    const param: Param<T> = {
      encode: v => (v === defaultValue ? undefined : encoder(defaultValue, codec)(v)),
      decode: e => (e === undefined ? defaultValue : dec(e) ?? defaultValue),
    }
    return useUrlState(url, param, opts) as unknown as [T, (value: T) => void]
  }
  return Object.assign(hook, { urlKey, params, declare })
}

function encoder<T extends string | number>(def: T, codec: ValueCodec | undefined): (v: T) => string {
  return typeof def === 'number' ? v => String(v) : v => (codec ? codec.encode(v as string) : (v as string))
}

/** URL text → value; `undefined` for an unreadable integer. */
function decoder<T extends string | number>(def: T, codec: ValueCodec | undefined): (e: string) => T | undefined {
  if (typeof def === 'number') {
    return e => {
      const n = parseInt(e, 10)
      return (Number.isFinite(n) ? n : undefined) as T | undefined
    }
  }
  return e => (codec ? codec.decode(e) : e) as T
}

/** file-tree's own key names and values. */
export const useUrlPersistedState: UrlPersistedState = makeUrlPersistedState()
