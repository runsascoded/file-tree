import { describe, expect, it } from 'vitest'
import { splitAtExpanded } from '../src/renderers/tableBody'

describe('splitAtExpanded', () => {
  const expanded = (...is: number[]) => (i: number) => is.includes(i)

  it('keeps a run whole when none of its rows is expanded', () => {
    expect(splitAtExpanded([3, 4, 5, 6], expanded())).toEqual([[3, 4, 5, 6]])
  })

  it('ends a part at each expanded row, whose details row comes next', () => {
    expect(splitAtExpanded([3, 4, 5, 6, 7], expanded(4, 6))).toEqual([[3, 4], [5, 6], [7]])
  })

  it('leaves no empty part after an expanded last row', () => {
    expect(splitAtExpanded([3, 4], expanded(4))).toEqual([[3, 4]])
    expect(splitAtExpanded([3], expanded(3))).toEqual([[3]])
  })

  it('splits by row, in the run\'s display order, not by index', () => {
    expect(splitAtExpanded([9, 2, 5], expanded(2))).toEqual([[9, 2], [5]])
  })
})
