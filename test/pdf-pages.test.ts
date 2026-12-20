import { describe, expect, it } from 'vitest'
import {
  anchorAt, anchorTop, fragmentPage, isLinkable, outputScale, pageBoxes, pageInView, pagesHeight, pagesNear, pageTop,
} from '../src/renderers/pdfPages'

const PORTRAIT = { width: 600, height: 800 }
const LANDSCAPE = { width: 800, height: 600 }
/** At 300px wide: heights 400, 400, 225, 400; tops 8, 416, 824, 1057. */
const boxes = pageBoxes([PORTRAIT, PORTRAIT, LANDSCAPE, PORTRAIT], 300)

describe('pageBoxes', () => {
  it('fits every page to the width, whatever its shape', () => {
    expect(boxes).toEqual([
      { top: 8, width: 300, height: 400, scale: 0.5 },
      { top: 416, width: 300, height: 400, scale: 0.5 },
      { top: 824, width: 300, height: 225, scale: 0.375 },
      { top: 1057, width: 300, height: 400, scale: 0.5 },
    ])
    expect(pagesHeight(boxes)).toBe(1465)
  })

  it('zooms from that', () => {
    expect(pageBoxes([PORTRAIT], 300, 1.5)).toEqual([{ top: 8, width: 450, height: 600, scale: 0.75 }])
  })
})

describe('pageInView', () => {
  it('is the page scrolled to, for any box height', () => {
    const seen = [200, 500, 900].map(h => [1, 2, 3, 4].map(n => pageInView(boxes, pageTop(boxes, n), h)))
    expect(seen).toEqual([[1, 2, 3, 4], [1, 2, 3, 4], [1, 2, 3, 4]])
  })

  it('switches once the next page shows more of itself', () => {
    expect([190, 220].map(y => pageInView(boxes, y, 400))).toEqual([1, 2])
  })
})

describe('pagesNear', () => {
  it('spans the pages within the margin', () => {
    expect([0, 300, 2000].map(m => pagesNear(boxes, 420, 300, m))).toEqual([[2, 2], [1, 3], [1, 4]])
  })
})

describe('anchor', () => {
  it('keeps the same place on the same page across a zoom', () => {
    const at = anchorAt(boxes, pageTop(boxes, 3) + 90)
    expect(at).toEqual({ page: 3, offset: 0.4 })
    const zoomed = pageBoxes([PORTRAIT, PORTRAIT, LANDSCAPE, PORTRAIT], 300, 2)
    expect(anchorTop(zoomed, at)).toBe(pageTop(zoomed, 3) + 180)
  })
})

describe('fragmentPage', () => {
  it('reads the fragment browsers\' PDF viewers take', () => {
    expect(['#page=7', '#zoom=100&page=7', '#page=7&zoom=100', '#page=0', '#page=x', '#/files/page=7', '#subpage=7', ''].map(fragmentPage)).toEqual(
      [7, 7, 7, undefined, undefined, undefined, undefined, undefined])
  })
})

describe('isLinkable', () => {
  it('takes web and relative URLs, and nothing that could run', () => {
    const ok = ['https://a.com/b.pdf', 'HTTP://a.com/b.pdf', 'blob:https://a.com/1', '/b.pdf', 'b.pdf', 'a/b:c.pdf', '?x=javascript:1']
    const bad = ['javascript:alert(1)', ' JavaScript:alert(1)', 'java\nscript:alert(1)', '\u0001javascript:alert(1)', 'data:text/html,x', 'file:///etc/x']
    expect([ok.map(isLinkable), bad.map(isLinkable)]).toEqual([ok.map(() => true), bad.map(() => false)])
  })
})

describe('outputScale', () => {
  it('is the screen\'s until the canvas would be too big for iOS', () => {
    expect([outputScale(390, 505, 3), outputScale(4096, 4096, 3)]).toEqual([3, 1])
  })
})
