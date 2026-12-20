/** Parquet plumbing, without any markup.
 *
 *  The viewer in `./parquet.tsx` is roughly two things: reading a
 *  parquet file through a `Store` (footer parsing, row-group indexing,
 *  statistics, decode + LRU cache) and drawing a table. Only the second
 *  is worth forking — but until this file existed, a consumer who
 *  wanted a virtualised table, a different pager, or a chart instead of
 *  a table had to copy all of it to change the markup.
 *
 *  So the reading half lives here as hooks. Take `useParquetMeta` and
 *  `useRowGroup`, render whatever you like, and never think about
 *  `hyparquet`. This is where the bugs and the tests are; the markup is
 *  yours.
 *
 *  See `specs/renderer-extensibility.md`. */
import { useEffect, useRef, useState } from 'react'
import { parquetMetadataAsync, parquetRead, parquetSchema, type Compressors } from 'hyparquet'
import type { Store } from '../types'
import { defaultCompressors, withDefaultCompressors } from './parquetCompressors'
import { asyncBufferFromStore } from '../react/asyncBuffer'
import type { TemporalColumn } from './temporal'
import type { TableColumn } from './table'

export { defaultCompressors, withDefaultCompressors }

/** Physical types we read as numbers — for alignment, and for the
 *  coarse `kind` every table viewer speaks. */
export const NUMERIC_TYPES = new Set(['INT32', 'INT64', 'INT96', 'FLOAT', 'DOUBLE'])

/** How many decoded row groups to keep. Paging back and forth across a
 *  boundary is common; re-decoding on every crossing is not cheap. */
export const RG_CACHE_SIZE = 4

/** A leaf column of the file's schema. The parquet-specific detail
 *  (`physicalType`, `logicalType`, …) rides on top of the
 *  format-neutral `TableColumn` every table viewer shares. */
export interface ParquetColumn extends TemporalColumn, TableColumn {}

/** Per-column statistics from a row group's footer metadata. Not
 *  reconstructible from decoded rows — only the footer has them, and
 *  absent when the writer omitted them. */
export interface ParquetColumnStats {
  min?: unknown
  max?: unknown
  nullCount?: number
}

/** One entry of a row group's declared sort order. Present only when
 *  the writer recorded it — most don't. */
export interface SortingColumn {
  columnIdx: number
  descending: boolean
  nullsFirst: boolean
}

export interface RowGroupInfo {
  index: number
  numRows: number
  rowStart: number  // cumulative row index (inclusive)
  rowEnd: number    // exclusive
  uncompressedBytes: number
  compressedBytes: number | null
  /** Keyed by column name; empty when the writer wrote no statistics. */
  stats: Map<string, ParquetColumnStats>
  /** Columns this row group is sorted by, if the writer said so. When a
   *  file is sorted on a column, its row groups' ranges are disjoint and
   *  ordered — so a predicate on that column prunes down to one or two
   *  groups instead of scanning every footer range. */
  sortingColumns: SortingColumn[]
}

export interface ParquetMeta {
  schema: ParquetColumn[]
  totalRows: number
  byteSize: number
  rowGroups: RowGroupInfo[]
  /** The pandas index the file was written from, outermost level first;
   *  empty for a file pandas didn't write, or a plain `RangeIndex`. See
   *  {@link pandasIndexColumns}. */
  indexColumns: string[]
}

/** The index columns recorded in a parquet file's `pandas` key-value
 *  metadata, outermost level first. pandas writes them as ordinary columns
 *  after the data; this is what `pd.read_parquet` reads to restore them.
 *
 *  A `RangeIndex` is recorded as a dict with no column behind it, so only
 *  string entries count. */
export function pandasIndexColumns(
  keyValueMetadata: readonly { key: string; value?: string }[] | undefined,
): string[] {
  const text = keyValueMetadata?.find(kv => kv.key === 'pandas')?.value
  if (!text) return []
  let md: { index_columns?: unknown } | null
  // A mangled block only costs the column order; the data still reads.
  try { md = JSON.parse(text) } catch { return [] }
  const cols = md?.index_columns
  return Array.isArray(cols) ? cols.filter((c): c is string => typeof c === 'string') : []
}

/** The file's columns in reading order: the pandas index first, as
 *  `pd.read_parquet` has it, then the rest as written. (`schema` stays in
 *  file order, which is what column indices elsewhere in the footer mean.) */
export function indexFirst(meta: Pick<ParquetMeta, 'schema' | 'indexColumns'>): ParquetColumn[] {
  const index = meta.indexColumns.map(n => meta.schema.find(c => c.name === n)!)
  return [...index, ...meta.schema.filter(c => !meta.indexColumns.includes(c.name))]
}

/** Largest magnitude in a column over the whole file, or `undefined` unless
 *  every row group's statistics bound it. */
export function columnMagnitude(meta: Pick<ParquetMeta, 'rowGroups'>, column: string): number | undefined {
  let max: number | undefined
  for (const rg of meta.rowGroups) {
    const st = rg.stats.get(column)
    for (const v of [st?.min, st?.max]) {
      if (typeof v !== 'number' && typeof v !== 'bigint') return undefined
      max = Math.max(max ?? 0, Math.abs(Number(v)))
    }
  }
  return max
}

/** Parquet's physical type collapsed to the coarse reading every table
 *  viewer speaks. Temporal isn't decidable here — a `TIMESTAMP` is an
 *  `INT64` until inference runs over the values — so callers finalise
 *  that once a row group is decoded. */
export function coarseKind(physicalType: string): TableColumn['kind'] {
  if (NUMERIC_TYPES.has(physicalType)) return 'number'
  if (physicalType === 'BOOLEAN') return 'boolean'
  if (physicalType === 'BYTE_ARRAY' || physicalType === 'FIXED_LEN_BYTE_ARRAY') return 'string'
  return undefined
}

/** Footer only — schema, row-group index, and per-column statistics.
 *  One range read; no column data is decoded. */
export function useParquetMeta(store: Store, path: string): { meta: ParquetMeta | null; error: string | null } {
  const [meta, setMeta] = useState<ParquetMeta | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    setMeta(null); setError(null)
    ;(async () => {
      try {
        const file = await asyncBufferFromStore(store, path)
        const md = await parquetMetadataAsync(file)
        if (cancelled) return
        const schema: ParquetColumn[] = parquetSchema(md).children.map(c => {
          const el = c.element
          const lt = el.logical_type
          const physicalType = el.type ? String(el.type) : undefined
          return {
            name: el.name,
            ...(physicalType ? { physicalType, kind: coarseKind(physicalType) } : {}),
            ...(lt ? { logicalType: lt.type } : {}),
            ...(lt && 'unit' in lt ? { timeUnit: lt.unit } : {}),
            ...(el.converted_type ? { convertedType: String(el.converted_type) } : {}),
          }
        })
        const rowGroups: RowGroupInfo[] = []
        let cum = 0
        md.row_groups.forEach((rg, i) => {
          const numRows = Number(rg.num_rows)
          const stats = new Map<string, ParquetColumnStats>()
          for (const chunk of rg.columns) {
            const cm = chunk.meta_data
            const s = cm?.statistics
            if (!cm || !s) continue
            // `min_value`/`max_value` are the modern (correctly-ordered)
            // fields; `min`/`max` are the deprecated ones, kept as a
            // fallback for older writers.
            const min = s.min_value ?? s.min
            const max = s.max_value ?? s.max
            const nullCount = s.null_count != null ? Number(s.null_count) : undefined
            if (min === undefined && max === undefined && nullCount === undefined) continue
            stats.set(cm.path_in_schema.join('.'), {
              ...(min !== undefined ? { min } : {}),
              ...(max !== undefined ? { max } : {}),
              ...(nullCount !== undefined ? { nullCount } : {}),
            })
          }
          rowGroups.push({
            index: i,
            numRows,
            rowStart: cum,
            rowEnd: cum + numRows,
            uncompressedBytes: Number(rg.total_byte_size),
            compressedBytes: rg.total_compressed_size != null ? Number(rg.total_compressed_size) : null,
            stats,
            sortingColumns: (rg.sorting_columns ?? []).map(sc => ({
              columnIdx: Number(sc.column_idx),
              descending: !!sc.descending,
              nullsFirst: !!sc.nulls_first,
            })),
          })
          cum += numRows
        })
        const indexColumns = pandasIndexColumns(md.key_value_metadata).filter(n => schema.some(c => c.name === n))
        setMeta({ schema, totalRows: Number(md.num_rows), byteSize: file.byteLength, rowGroups, indexColumns })
      } catch (e) {
        if (!cancelled) setError(String(e))
      }
    })()
    return () => { cancelled = true }
  }, [store, path])

  return { meta, error }
}

/** Decode rows `[rowStart, rowEnd)` (default: the whole file) as objects.
 *  `compressors` is passed to hyparquet *as-is* — callers wanting the
 *  built-in ZSTD go through {@link withDefaultCompressors} (the hooks do). */
export async function readParquetRows(
  store: Store,
  path: string,
  { rowStart, rowEnd, compressors }: { rowStart?: number; rowEnd?: number; compressors?: Compressors } = {},
): Promise<Record<string, unknown>[]> {
  const file = await asyncBufferFromStore(store, path)
  const out: Record<string, unknown>[] = []
  await parquetRead({
    file,
    ...(rowStart != null ? { rowStart } : {}),
    ...(rowEnd != null ? { rowEnd } : {}),
    ...(compressors ? { compressors } : {}),
    rowFormat: 'object',
    onComplete: (data: unknown) => {
      if (Array.isArray(data)) for (const r of data) out.push(r as Record<string, unknown>)
    },
  })
  return out
}

/** Decoded rows of one row group, LRU-cached.
 *
 *  A row group is parquet's unit of compression, so this is also the
 *  unit of fetch: there's no sub-group slicing to be had, which is why
 *  the writer's row-group size decides how browsing feels (see the
 *  README).
 *
 *  Cache is keyed by row-group index within the current `(store, path)`
 *  and dropped when either changes — the indices mean something
 *  different in a different file, and reusing them would silently
 *  mis-render. */
export function useRowGroup(
  store: Store,
  path: string,
  meta: ParquetMeta | null,
  index: number,
  cacheSize: number = RG_CACHE_SIZE,
  /** Extra/override decompressors, merged over {@link defaultCompressors}.
   *  Should be referentially stable (a module-level constant): it's an
   *  effect dependency, and the row-group cache drops when it changes. */
  compressors?: Compressors,
): { rows: Record<string, unknown>[] | null; error: string | null } {
  const [rows, setRows] = useState<Record<string, unknown>[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const cache = useRef<Map<number, Record<string, unknown>[]>>(new Map())

  useEffect(() => {
    cache.current = new Map()
    setRows(null); setError(null)
  }, [store, path, compressors])

  useEffect(() => {
    if (!meta || meta.rowGroups.length === 0) return
    const rgIdx = Math.min(index, meta.rowGroups.length - 1)
    const rg = meta.rowGroups[rgIdx]!
    // Cache hit → skip fetch + decode, bump to most-recent. JS `Map`
    // preserves insertion order, so delete + set is the bump.
    const cached = cache.current.get(rgIdx)
    if (cached) {
      cache.current.delete(rgIdx)
      cache.current.set(rgIdx, cached)
      setRows(cached)
      return
    }
    let cancelled = false
    setRows(null)
    ;(async () => {
      try {
        const out = await readParquetRows(store, path, {
          rowStart: rg.rowStart, rowEnd: rg.rowEnd, compressors: withDefaultCompressors(compressors),
        })
        if (cancelled) return
        cache.current.set(rgIdx, out)
        while (cache.current.size > cacheSize) {
          const oldest = cache.current.keys().next().value
          if (oldest === undefined) break
          cache.current.delete(oldest)
        }
        setRows(out)
      } catch (e) {
        if (!cancelled) setError(String(e))
      }
    })()
    return () => { cancelled = true }
  }, [store, path, index, meta, cacheSize, compressors])

  return { rows, error }
}

/** Every row of every row group, for small-table mode.
 *
 *  Only runs when `enabled`; the caller decides from `meta.byteSize`
 *  whether the file is small enough. One `parquetRead` over the whole
 *  file rather than per-group, so hyparquet can plan it.
 */
export function useAllRows(
  store: Store, path: string, meta: ParquetMeta | null, enabled: boolean,
  /** As in {@link useRowGroup}: merged over the defaults; keep it stable. */
  compressors?: Compressors,
): { rows: Record<string, unknown>[] | null; error: string | null } {
  const [rows, setRows] = useState<Record<string, unknown>[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!enabled || !meta) { setRows(null); return }
    let cancelled = false
    setRows(null); setError(null)
    ;(async () => {
      try {
        const out = await readParquetRows(store, path, { compressors: withDefaultCompressors(compressors) })
        if (!cancelled) setRows(out)
      } catch (e) {
        if (!cancelled) setError(String(e))
      }
    })()
    return () => { cancelled = true }
  }, [store, path, meta, enabled, compressors])

  return { rows, error }
}

/** A comparison a row-group's footer statistics can be tested against.
 *  Deliberately narrow: `min`/`max` can rule out a *range*, and nothing
 *  else — a substring or regex tells you nothing about a range, so
 *  pruning is only ever sound for these. */
export interface Predicate {
  column: string
  op: '=' | '<' | '<=' | '>' | '>='
  value: string
}

const PREDICATE_RE = /^\s*([^<>=\s]+)\s*(>=|<=|=|<|>)\s*(.+?)\s*$/

/** `col=value`, `col>=3`, … or `null` when the text isn't a comparison
 *  (which is the common case — a bare word is a substring search). */
export function parsePredicate(text: string): Predicate | null {
  const m = PREDICATE_RE.exec(text)
  if (!m) return null
  return { column: m[1]!, op: m[2] as Predicate['op'], value: m[3]! }
}

/** Byte arrays come back from the footer raw; a string column's bounds
 *  are UTF-8. Anything undecodable is treated as unknown rather than
 *  guessed at. */
function statValue(v: unknown): unknown {
  if (v instanceof Uint8Array) {
    try { return new TextDecoder('utf-8', { fatal: true }).decode(v) } catch { return undefined }
  }
  return v
}

/** Numeric when both sides read as numbers, else string order — the
 *  same rule the table's default sort uses, so pruning agrees with what
 *  the reader sees. */
function cmp(a: unknown, b: unknown): number {
  const an = Number(a), bn = Number(b)
  if (Number.isFinite(an) && Number.isFinite(bn)) return an - bn
  return String(a).localeCompare(String(b))
}

/** Could this row group contain a matching row?
 *
 *  Conservative in both directions that matter: a group with no
 *  statistics for the column, or unreadable ones, is kept — pruning may
 *  only ever remove groups that *provably* cannot match. */
export function rowGroupMatches(rg: RowGroupInfo, p: Predicate): boolean {
  const st = rg.stats.get(p.column)
  if (!st) return true
  const min = statValue(st.min)
  const max = statValue(st.max)
  switch (p.op) {
    case '=':  return (min === undefined || cmp(min, p.value) <= 0) && (max === undefined || cmp(max, p.value) >= 0)
    case '>':  return max === undefined || cmp(max, p.value) > 0
    case '>=': return max === undefined || cmp(max, p.value) >= 0
    case '<':  return min === undefined || cmp(min, p.value) < 0
    case '<=': return min === undefined || cmp(min, p.value) <= 0
  }
}

/** Row groups that could contain a match.
 *
 *  This is the one filter that works *above* the size threshold: it
 *  reads only the footer, which is already loaded. On a file sorted by
 *  the predicate's column the ranges are disjoint, so it typically
 *  leaves one or two groups out of hundreds. */
export function pruneRowGroups(rowGroups: readonly RowGroupInfo[], p: Predicate): RowGroupInfo[] {
  return rowGroups.filter(rg => rowGroupMatches(rg, p))
}

/** Is the file sorted by this column, per the writer's own metadata?
 *  Used to tell the reader *why* a filter was cheap. */
export function isSortedBy(meta: ParquetMeta, column: string): boolean {
  const idx = meta.schema.findIndex(c => c.name === column)
  if (idx < 0 || meta.rowGroups.length === 0) return false
  return meta.rowGroups.every(rg => rg.sortingColumns.some(sc => sc.columnIdx === idx))
}

/** Columns whose value is constant across the *whole file*, mapped to that
 *  value — for `foldConstantColumns`. Read purely from the footer: a column
 *  qualifies only when every row group carries stats with `min === max`,
 *  the same value in each, and no nulls anywhere. Any row group missing
 *  stats (or carrying a null, or disagreeing) disqualifies it — a fold has
 *  to be certain, since the dropped column is stated once as fact.
 *
 *  `min`/`max` come back decoded via the same `statValue` the pruner uses
 *  (`BYTE_ARRAY` → string), so a text column folds by its readable value. */
export function constantColumns(meta: ParquetMeta): Map<string, unknown> {
  const out = new Map<string, unknown>()
  if (meta.rowGroups.length === 0) return out
  for (const col of meta.schema) {
    let value: unknown
    let ok = true
    for (const rg of meta.rowGroups) {
      const st = rg.stats.get(col.name)
      if (!st || st.min === undefined || st.max === undefined || (st.nullCount ?? 0) > 0) { ok = false; break }
      const lo = statValue(st.min)
      if (lo === undefined || !Object.is(lo, statValue(st.max))) { ok = false; break }
      if (value === undefined) value = lo
      else if (!Object.is(value, lo)) { ok = false; break }
    }
    if (ok && value !== undefined) out.set(col.name, value)
  }
  return out
}
