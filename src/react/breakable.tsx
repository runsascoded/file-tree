import { Fragment, type ReactNode } from 'react'

/** `name` with a `<wbr>` after each `_` and `.`, neither of which a browser
 *  will break a line at. A long file name then wraps between its words, and
 *  only when it doesn't fit; otherwise it would widen the page, or (with
 *  `overflow-wrap: anywhere`) break mid-word. Leading ones stay attached
 *  (`.gitignore`). */
export function breakable(name: string): ReactNode {
  const parts = name.match(/^[_.]*[^_.]*[_.]*|[^_.]+[_.]*/g) ?? [name]
  return parts.map((s, i) => <Fragment key={i}>{i > 0 && <wbr />}{s}</Fragment>)
}
