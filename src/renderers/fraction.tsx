/** Decimal alignment for numeric columns: `258` and `257.53` with their
 *  points in line, the whole number padded by the width of the `.00` it
 *  lacks. Decided per column, from its values, like digit grouping
 *  (`./digits`). Display only: the padding is CSS, so a cell's text, its
 *  copy and its tooltip are the value as written. */
import type { ReactNode } from 'react'

/** Past this many fraction digits a column isn't aligned: they're float
 *  noise (`0.30000000000000004`), and padding every cell to match would
 *  only push the column wide. */
export const MAX_ALIGNED_FRACTION = 6

/** Digits after the point in `v` as written (`String(v)` for a number, the
 *  text itself for a numeric string): `258` → 0, `257.53` → 2. `undefined`
 *  for anything that isn't a plain decimal (`1e-7`, `NaN`, `'n/a'`). */
export function fractionDigitsOf(v: unknown): number | undefined {
  if (typeof v === 'bigint') return 0
  const s = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim() : undefined
  if (s === undefined) return undefined
  const m = /^[-+]?\d+(?:\.(\d+))?$/.exec(s)
  return m ? (m[1]?.length ?? 0) : undefined
}

/** The most fraction digits among `values`, or `undefined` when they
 *  can't be aligned: one isn't a plain decimal, there are none, or they
 *  run past {@link MAX_ALIGNED_FRACTION}. Nulls and non-finite numbers
 *  are skipped. `0` means every value is whole. */
export function columnFractionDigits(values: Iterable<unknown>): number | undefined {
  let max: number | undefined
  for (const v of values) {
    if (v === null || v === undefined || v === '') continue
    if (typeof v === 'number' && !Number.isFinite(v)) continue
    const d = fractionDigitsOf(v)
    if (d === undefined) return undefined
    if (max === undefined || d > max) max = d
  }
  return max !== undefined && max <= MAX_ALIGNED_FRACTION ? max : undefined
}

/** `node`, padded on the right by the fraction digits it lacks (`have` of
 *  `want`), and the point too when it has none, so its point lines up
 *  with a sibling's. In `ch`, so exact in the monospace font the tables
 *  use. E.g. a currency renderer dropping a whole value's cents:
 *  `padFraction('$258', 0, 2)` lines up with `$257.53`. */
export function padFraction(node: ReactNode, have: number, want: number): ReactNode {
  const gap = want - have + (have === 0 && want > 0 ? 1 : 0)
  return gap > 0 ? <span style={{ paddingRight: `${gap}ch` }}>{node}</span> : node
}

/** `node` for value `v` in a column of `want` fraction digits, aligned. */
export function alignFraction(node: ReactNode, v: unknown, want: number | undefined): ReactNode {
  if (!want) return node
  const have = fractionDigitsOf(v)
  return have === undefined ? node : padFraction(node, have, want)
}
