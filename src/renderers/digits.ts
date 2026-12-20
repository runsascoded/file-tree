/** Digit grouping for numeric columns: `121939` → `121,939`.
 *
 *  Decided per column, so a column reads consistently: every value is
 *  grouped or none is. Display only; sorting, filtering and the raw
 *  tooltip see the value itself. */

/** A column groups once its largest magnitude reaches this. Below it are
 *  years, small codes and counts that read fine bare. */
export const GROUP_DIGITS_MIN = 10_000

/** Names of columns whose digits are a label, not a quantity: `id`, `year`,
 *  `zip`, `fips`, `code`, a compact date (`ym`, `yyyymmdd`), or any of them
 *  as a suffix (`station_id`, `zip code`, `stationId`). */
const LABEL = /(^|[\s_.-])(id|year|zip|fips|code|ymd?|yyyymm(dd)?)$/i
const CAMEL_LABEL = /[a-z0-9](I[dD]|Year|Zip|Fips|Code)$/

/** Whether a numeric column named `name`, whose largest magnitude is
 *  `maxAbs`, reads better with its digits grouped. */
export function columnGroupsDigits(name: string, maxAbs: number): boolean {
  return maxAbs >= GROUP_DIGITS_MIN && !LABEL.test(name) && !CAMEL_LABEL.test(name)
}

/** Largest magnitude among the numbers in `values`; 0 when there are none. */
export function maxMagnitude(values: Iterable<unknown>): number {
  let max = 0
  for (const v of values) {
    if (typeof v !== 'number' && typeof v !== 'bigint') continue
    const a = Math.abs(Number(v))
    if (a > max) max = a
  }
  return max
}

const INTEGER = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 })
const POINT = new Intl.NumberFormat().formatToParts(1.5).find(p => p.type === 'decimal')?.value ?? '.'

/** `v` with its integer part grouped, in the reader's locale. A fraction's
 *  digits are kept as written: grouping never rounds. */
export function groupDigits(v: number | bigint): string {
  if (typeof v === 'bigint') return INTEGER.format(v)
  // Not plain digits (`1e+21`, `NaN`, `Infinity`): nothing to group.
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(String(v))
  if (!m) return String(v)
  const [, sign, int, frac] = m
  return `${sign}${INTEGER.format(BigInt(int))}${frac ? POINT + frac : ''}`
}
