/** Where a PDF's pages sit in the viewer's scroll box, and which one is in
 *  view. Pages are 1-based throughout, like the PDF's own numbering. */

/** A page's size in PDF points, rotation applied. */
export interface PageSize {
  width: number
  height: number
}

export interface PageBox {
  top: number
  width: number
  height: number
  /** CSS pixels per PDF point. */
  scale: number
}

/** Space above, between and below pages, in CSS pixels. */
export const PAGE_GAP = 8

/** Each page as wide as the box, times `zoom`, one above the next. (Pages
 *  of different sizes get different scales: a landscape page in a portrait
 *  report still fills the width.) */
export function pageBoxes(sizes: readonly PageSize[], boxWidth: number, zoom = 1): PageBox[] {
  let top = PAGE_GAP
  return sizes.map(size => {
    const width = Math.max(1, Math.floor(boxWidth * zoom))
    const scale = width / size.width
    const box = { top, width, height: Math.round(size.height * scale), scale }
    top += box.height + PAGE_GAP
    return box
  })
}

/** Height of the whole column of pages. */
export function pagesHeight(boxes: readonly PageBox[]): number {
  const last = boxes[boxes.length - 1]
  return last ? last.top + last.height + PAGE_GAP : 0
}

/** The scroll position that puts page `n` at the top. */
export function pageTop(boxes: readonly PageBox[], n: number): number {
  return boxes[n - 1].top - PAGE_GAP
}

/** The page in view: the one showing the most of itself, or filling the
 *  most of the box if it's taller. The first on a tie, so a page scrolled
 *  to the top counts even when the next one fits under it. */
export function pageInView(boxes: readonly PageBox[], scrollTop: number, boxHeight: number): number {
  let best = 1
  let most = 0
  boxes.forEach(({ top, height }, i) => {
    const visible = Math.min(top + height, scrollTop + boxHeight) - Math.max(top, scrollTop)
    const share = visible / Math.min(height, boxHeight)
    if (share > most + 0.001) { most = share; best = i + 1 }
  })
  return best
}

/** First and last page within `margin` pixels of the box, for rendering. */
export function pagesNear(boxes: readonly PageBox[], scrollTop: number, boxHeight: number, margin: number): [number, number] {
  let first = 0
  let last = 0
  boxes.forEach(({ top, height }, i) => {
    if (top + height < scrollTop - margin || top > scrollTop + boxHeight + margin) return
    first ||= i + 1
    last = i + 1
  })
  return [first, last]
}

/** A scroll position as a page and how far into it (in page heights), which
 *  survives a change of zoom, width, or the sizes of pages above. */
export interface Anchor {
  page: number
  offset: number
}

export function anchorAt(boxes: readonly PageBox[], scrollTop: number): Anchor {
  let i = boxes.findIndex(b => scrollTop < b.top + b.height)
  if (i < 0) i = boxes.length - 1
  return { page: i + 1, offset: (scrollTop - pageTop(boxes, i + 1)) / boxes[i].height }
}

export function anchorTop(boxes: readonly PageBox[], { page, offset }: Anchor): number {
  return pageTop(boxes, page) + offset * boxes[page - 1].height
}

/** The page named by a URL fragment in the form browsers' own PDF viewers
 *  take (`#page=7`, RFC 8118), if it is one. */
export function fragmentPage(hash: string): number | undefined {
  const m = /^#(?:[^&]*&)*page=(\d+)(?:&|$)/.exec(hash)
  const n = m ? Number(m[1]) : 0
  return n > 0 ? n : undefined
}

/** Whether `url` is fit to link to. An app may well take it from its own
 *  query string, where `javascript:…` would otherwise be a link that runs. */
export function isLinkable(url: string): boolean {
  const scheme = /^[\s\u0000-\u001f]*([^/?#:]*):/.exec(url)?.[1]
  return scheme === undefined || /^(https?|blob)$/i.test(scheme)
}

/** Canvas pixels per CSS pixel: the screen's, but held under the area past
 *  which iOS Safari draws nothing (4096 × 4096). */
export function outputScale(width: number, height: number, devicePixelRatio: number): number {
  return Math.min(devicePixelRatio, Math.sqrt(16_777_216 / (width * height)))
}
