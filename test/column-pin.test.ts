import { describe, expect, it } from 'vitest'
import { pinLayout, pinnedColumns } from '../src/renderers/columnPin'

const cols = (widths: Record<string, number>) => Object.entries(widths).map(([name, width]) => ({ name, width }))

describe('pinnedColumns', () => {
  it('takes the first N, or names, in display order', () => {
    const all = ['a', 'b', 'c']
    expect([undefined, 0, 2, 9, ['c', 'a', 'gone']].map(pin => pinnedColumns(all, pin))).toEqual(
      [[], [], ['a', 'b'], ['a', 'b', 'c'], ['a', 'c']])
  })
})

describe('pinLayout', () => {
  it('stacks the pinned columns from the left edge', () => {
    expect(pinLayout(cols({ a: 60.5, b: 100, c: 90 }), new Set(['a', 'b']), 390)).toEqual(
      { left: new Map([['a', 0], ['b', 60.5]]), slack: 0 })
  })

  it('counts the unpinned columns that must scroll away before the last one floats', () => {
    expect(pinLayout(cols({ a: 60, b: 100, c: 90, d: 70 }), new Set(['a', 'c']), 390)).toEqual(
      { left: new Map([['a', 0], ['c', 60]]), slack: 100 })
  })

  it('declines when the pinned columns would take more than three quarters of the box', () => {
    const layout = (b: number) => pinLayout(cols({ a: 100, b, c: 90 }), new Set(['a', 'b']), 300)
    expect([125, 126].map(b => layout(b)?.left ?? null)).toEqual([new Map([['a', 0], ['b', 100]]), null])
  })

  it('is null with nothing pinned', () => {
    expect(pinLayout(cols({ a: 60 }), new Set(), 390)).toBeNull()
  })
})
