/** Key order, as S3 and R2 list keys: UTF-8 byte order.
 *
 *  That is code-point order. JS's `<` compares UTF-16 units, which agrees
 *  everywhere except past the BMP: a surrogate (U+D800–U+DFFF, the units of
 *  U+10000 and up) sorts below U+E000–U+FFFF in UTF-16 and above them in
 *  UTF-8. Shifting the two unit ranges past each other fixes that. */
export function compareKeys(a: string, b: string): number {
  if (a === b) return 0
  const n = Math.min(a.length, b.length)
  for (let i = 0; i < n; i++) {
    const x = a.charCodeAt(i), y = b.charCodeAt(i)
    if (x !== y) return fixup(x) - fixup(y)
  }
  return a.length - b.length
}

function fixup(u: number): number {
  if (u >= 0xe000) return u - 0x800
  if (u >= 0xd800) return u + 0x2000
  return u
}

/** The later of two keys, either of which may be absent. */
export function maxKey(a: string | undefined, b: string | undefined): string | undefined {
  if (a === undefined) return b
  if (b === undefined) return a
  return compareKeys(a, b) >= 0 ? a : b
}

/** The directory part of an S3-style prefix: through its last `/`.
 *  `data/20` → `data/`; `data/` → `data/`; `da` → `''`. */
export function dirOf(prefix: string): string {
  return prefix.slice(0, prefix.lastIndexOf('/') + 1)
}
