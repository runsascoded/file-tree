export { E as Entry, F as ForbiddenPathError, G as GetResult, a as GetStreamResult, b as GetUrlOptions, H as HeadResult, L as ListAllOptions, c as ListOptions, d as ListResult, N as NotFoundError, R as Range, S as Store, e as StoreCapabilities, Z as ZipEntriesResult, f as ZipEntry } from './types-DsBnwET7.cjs';

/** Key order, as S3 and R2 list keys: UTF-8 byte order.
 *
 *  That is code-point order. JS's `<` compares UTF-16 units, which agrees
 *  everywhere except past the BMP: a surrogate (U+D800–U+DFFF, the units of
 *  U+10000 and up) sorts below U+E000–U+FFFF in UTF-16 and above them in
 *  UTF-8. Shifting the two unit ranges past each other fixes that. */
declare function compareKeys(a: string, b: string): number;

export { compareKeys };
