/** `Range: bytes=…` parsing, shared by `/get` (`createHandlers`) and the S3
 *  facade (`createS3Handlers`). */
import type { Range } from '../types'

/** One byte range, as a client asked for it: `bytes=a-b`, `bytes=a-`, or
 *  `bytes=-n` (the last `n` bytes). */
export type RangeSpec =
  | { kind: 'closed'; start: number; end: number }
  | { kind: 'from'; start: number }
  | { kind: 'suffix'; length: number }

/** Parse a `Range` header. Anything else (absent, malformed, several ranges,
 *  `b < a`) is `null`: RFC 9110 says to ignore it and send the whole object,
 *  which is what S3 does. */
export function parseRangeHeader(h: string | null): RangeSpec | null {
  if (!h) return null
  const m = h.trim().match(/^bytes=(\d*)-(\d*)$/)
  if (!m) return null
  const [, a, b] = m
  if (a === '' && b === '') return null
  if (a === '') return { kind: 'suffix', length: parseInt(b, 10) }
  if (b === '') return { kind: 'from', start: parseInt(a, 10) }
  const start = parseInt(a, 10), end = parseInt(b, 10)
  if (end < start) return null
  return { kind: 'closed', start, end }
}

/** The bytes `spec` selects from an object of `size` bytes, or `null` when
 *  none can be sent (→ 416): a start at or past the end, or `bytes=-0`. */
export function resolveRange(spec: RangeSpec, size: number): Range | null {
  switch (spec.kind) {
    case 'suffix': {
      const n = Math.min(spec.length, size)
      return n === 0 ? null : { offset: size - n, length: n }
    }
    case 'from':
      return spec.start >= size ? null : { offset: spec.start, length: size - spec.start }
    case 'closed':
      return spec.start >= size ? null : { offset: spec.start, length: Math.min(spec.end, size - 1) - spec.start + 1 }
  }
}

/** A closed range as a `Range`, before the object's size is known. */
export function closedRange(spec: Extract<RangeSpec, { kind: 'closed' }>): Range {
  return { offset: spec.start, length: spec.end - spec.start + 1 }
}
