/** The listing's `rows` column, for stores that don't say: each file's
 *  count is read when its row scrolls near, a few at a time. */
import { useEffect, useMemo, useReducer, useRef, type ReactNode } from 'react'
import type { Entry, Store } from '../types'

/** How to count a file's rows without reading all of it. Pluggable, so the
 *  listing doesn't bundle a parquet reader: `parquetRows` (from
 *  `@rdub/file-tree/renderers/parquetRows`) is the reference one. */
export interface RowCounter {
  /** Files this can count. Called for every entry of a listing without a
   *  count of its own, so decide from the name. The column shows when
   *  anything matches. */
  match: (entry: Entry, store: Store) => boolean
  /** A file's rows. A rejection leaves its cell blank. */
  count: (store: Store, entry: Entry) => Promise<number>
}

/** Files counted at once. */
export const COUNT_CONCURRENCY = 4

/** Run tasks at most `max` at a time, in the order asked. A task whose turn
 *  comes after it's no longer `wanted` is skipped. */
export function limiter(max: number) {
  const waiting: (() => void)[] = []
  let running = 0
  const next = () => {
    if (running >= max) return
    const start = waiting.shift()
    if (!start) return
    running++
    start()
  }
  return async (task: () => Promise<void>, wanted: () => boolean): Promise<void> => {
    await new Promise<void>(start => { waiting.push(start); next() })
    try {
      if (wanted()) await task()
    } finally {
      running--
      next()
    }
  }
}

export interface RowCounts {
  /** An entry's rows, if known: the store's count, or one read so far. */
  rowsOf: (entry: Entry) => number | undefined
  /** Whether a count is known, or might be. */
  countable: (entry: Entry) => boolean
  /** What to put in the cell of a countable entry with no count yet. */
  pending: (entry: Entry) => ReactNode
}

export function useRowCounts(store: Store, counter: RowCounter | undefined): RowCounts {
  // By file version, so a listing that changed is counted afresh. `null`:
  // it couldn't be counted.
  const counts = useMemo(() => new Map<string, number | null>(), [store])
  const limit = useMemo(() => limiter(COUNT_CONCURRENCY), [store])
  const [, changed] = useReducer((n: number) => n + 1, 0)
  const idOf = (e: Entry) => [e.key, e.size, e.lastModified].join('\0')
  const matches = (e: Entry) => !e.isDir && !!counter?.match(e, store)
  return {
    rowsOf: e => e.rows ?? counts.get(idOf(e)) ?? undefined,
    countable: e => e.rows !== undefined || matches(e),
    pending: e => {
      const id = idOf(e)
      if (!counter || counts.has(id) || !matches(e)) return ''
      return (
        <OnSight key={id} run={wanted => limit(async () => {
          try {
            counts.set(id, await counter.count(store, e))
          } catch {
            counts.set(id, null)
          }
          changed()
        }, () => wanted() && !counts.has(id))} />
      )
    },
  }
}

/** Calls `run` once, when scrolled near. */
function OnSight({ run }: { run: (wanted: () => boolean) => unknown }) {
  const ref = useRef<HTMLSpanElement>(null)
  const latest = useRef(run)
  latest.current = run
  useEffect(() => {
    let mounted = true
    const io = new IntersectionObserver(seen => {
      if (!seen.some(s => s.isIntersecting)) return
      io.disconnect()
      latest.current(() => mounted)
    }, { rootMargin: '200px' })
    io.observe(ref.current!)
    return () => { mounted = false; io.disconnect() }
  }, [])
  return <span ref={ref} style={{ opacity: 0.4 }}>…</span>
}
