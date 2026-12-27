/** Pinned table columns: they stay put while the rest of the table scrolls
 *  right, so a number keeps the key that says what it's for.
 *
 *  The vertical half of this already exists (the sticky header row); this
 *  is `position: sticky; left`, where each column's `left` is the width of
 *  the pinned ones before it. Widths are content-sized, so they're measured
 *  off the header cells. */
import { useCallback, useLayoutEffect, useMemo, useState, type CSSProperties } from 'react'

/** The viewers' `pinColumns` option: the first N displayed columns, or
 *  these by name (wherever they're displayed). */
export type PinOption = number | readonly string[]

/** Pinning is skipped when it would leave less than this share of the box
 *  for the columns that scroll. A quarter of a phone's width still shows a
 *  whole numeric column beside a date and a name. */
export const MIN_SCROLL_SHARE = 1 / 4

/** The header row's background. The tint sits on an *opaque* base, or
 *  scrolled rows show through. `Canvas` is the UA's document background, so
 *  it tracks `color-scheme` and stays theme-neutral. */
export const HEAD_BACKGROUND = 'linear-gradient(rgba(127,127,127,0.15), rgba(127,127,127,0.15)), Canvas'

const RULE = 'rgba(127,127,127,0.55)'

/** The displayed columns `pin` names, in display order. */
export function pinnedColumns(columns: readonly string[], pin: PinOption | undefined): string[] {
  if (pin === undefined) return []
  return typeof pin === 'number' ? columns.slice(0, Math.max(0, pin)) : columns.filter(c => pin.includes(c))
}

export interface PinLayout {
  /** `left` of each pinned column. */
  left: ReadonlyMap<string, number>
  /** How far the box scrolls before something slides under the last pinned
   *  column: the width of the unpinned columns before it. */
  slack: number
}

/** Lay out the pinned columns, or `null` when there are none, or they'd
 *  crowd out the rest ({@link MIN_SCROLL_SHARE}). */
export function pinLayout(
  columns: readonly { name: string; width: number }[],
  pinned: ReadonlySet<string>,
  boxWidth: number,
): PinLayout | null {
  const left = new Map<string, number>()
  let width = 0
  let unpinned = 0
  let slack = 0
  for (const c of columns) {
    if (pinned.has(c.name)) {
      left.set(c.name, width)
      width += c.width
      slack = unpinned
    } else {
      unpinned += c.width
    }
  }
  if (left.size === 0 || width > boxWidth * (1 - MIN_SCROLL_SHARE)) return null
  return { left, slack }
}

const sameLayout = (a: PinLayout | null, b: PinLayout | null) =>
  a === b || (a !== null && b !== null && a.slack === b.slack && a.left.size === b.left.size
    && [...a.left].every(([c, x]) => b.left.get(c) === x))

/** A color as a background layer, so it can sit between others (only a
 *  background's last layer may be a bare color). */
const layer = (bg: string) => (/gradient\(|url\(/.test(bg) ? bg : `linear-gradient(${bg}, ${bg})`)

export interface ColumnPins {
  /** `ref` for the scrolling box around the table. */
  boxRef: (el: HTMLElement | null) => void
  /** `base` plus whatever pinning adds to this column's `<th>` / `<td>`. */
  style: (col: string, part: 'head' | 'cell', base: CSSProperties) => CSSProperties
}

export function useColumnPins({ columns, pin, ruleAfter, headBackground = HEAD_BACKGROUND }: {
  /** Displayed columns, in order. */
  columns: readonly string[]
  pin: PinOption | undefined
  /** Draw a rule on this column's right edge, pinned or not (e.g. the last
   *  index column). */
  ruleAfter?: string | undefined
  headBackground?: string
}): ColumnPins {
  const [box, boxRef] = useState<HTMLElement | null>(null)
  const [layout, setLayout] = useState<PinLayout | null>(null)
  // Callers rebuild these arrays each render; key the effect on contents.
  const key = JSON.stringify([columns, pinnedColumns(columns, pin)])

  useLayoutEffect(() => {
    const [names, pinned] = JSON.parse(key) as [string[], string[]]
    if (!box || pinned.length === 0) { setLayout(null); return }
    const set = new Set(pinned)
    // A leading ▸/▾ column (`data-ft-lead`) isn't one of `columns`.
    const ths = [...box.querySelectorAll<HTMLElement>(':scope > table > thead > tr > th:not([data-ft-lead])')]
    let slack = 0
    // On the box rather than in state: crossing it shouldn't re-render
    // every cell.
    const markScrolled = () => box.style.setProperty('--ft-pin-rule', box.scrollLeft > slack ? '2px' : '')
    const update = () => {
      const next = pinLayout(
        names.map((name, i) => ({ name, width: ths[i]?.getBoundingClientRect().width ?? 0 })), set, box.clientWidth)
      slack = next?.slack ?? 0
      setLayout(prev => (sameLayout(prev, next) ? prev : next))
      markScrolled()
    }
    update()
    box.addEventListener('scroll', markScrolled, { passive: true })
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update)
    ro?.observe(box)
    for (const th of ths) ro?.observe(th)
    return () => { box.removeEventListener('scroll', markScrolled); ro?.disconnect() }
  }, [box, key])

  const last = layout ? [...layout.left.keys()].pop() : undefined
  const style = useCallback((col: string, part: 'head' | 'cell', base: CSSProperties): CSSProperties => {
    const left = layout?.left.get(col)
    const rule = col === ruleAfter
    if (left === undefined && !rule) return base
    const { background, backgroundColor, ...rest } = base
    const own = background ?? backgroundColor
    // The last pinned column's rule thickens while something is under it.
    const width = col === last ? `var(--ft-pin-rule, ${rule ? '1px' : '0px'})` : rule ? '1px' : '0px'
    // Everything in one `background`: in a collapsed-border table, borders
    // don't travel with a sticky cell and `box-shadow` isn't drawn.
    // `--ft-tint` is the hovered row's (see `TableRows`), which can't reach
    // past an inline background.
    const layers = [
      `linear-gradient(to left, ${RULE} ${width}, transparent ${width})`,
      'linear-gradient(var(--ft-tint, transparent), var(--ft-tint, transparent))',
      ...(own === undefined ? [] : [layer(String(own))]),
      ...(left === undefined ? [] : [part === 'head' ? headBackground : 'var(--ft-run-bg, Canvas)']),
    ]
    return {
      ...rest,
      background: layers.join(', '),
      ...(left === undefined ? {} : { position: 'sticky', left, zIndex: 1 }),
    }
  }, [layout, last, ruleAfter, headBackground])

  return useMemo(() => ({ boxRef, style }), [style])
}
