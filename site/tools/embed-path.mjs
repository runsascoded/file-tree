#!/usr/bin/env node
/** Embed a parquet file pandas wrote into `path2013.ts` as base64.
 *
 *      node tools/embed-path.mjs <path-repo>/data/2013.pqt
 *
 *  The other parquet fixtures are built in the browser by
 *  `hyparquet-writer`. This one is real pandas output, because the point of
 *  it is what pandas writes: a `MultiIndex` as trailing columns, named in
 *  the `pandas` footer metadata. */
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const [, , src] = process.argv
if (!src) {
  console.error('usage: embed-path.mjs <2013.pqt>')
  process.exit(1)
}
const bytes = readFileSync(src)
const b64 = bytes.toString('base64')
const lines = b64.match(/.{1,100}/g) ?? []
const out = join(dirname(fileURLToPath(import.meta.url)), '../src/fixtures/path2013.ts')
writeFileSync(out, `/** PATH (Port Authority Trans-Hudson) ridership by month and station, 2013:
 *  204 rows, from [hudcostreets/path]'s \`data/2013.pqt\`, which pandas wrote
 *  with a \`(month, station)\` index. Base64-encoded.
 *
 *  Generated: \`node tools/embed-path.mjs <path-repo>/data/2013.pqt\`.
 *
 *  [hudcostreets/path]: https://github.com/hudcostreets/path */
const BASE64 = [
${lines.map(l => `  '${l}',`).join('\n')}
].join('')

export const PATH_2013_PARQUET: Uint8Array = Uint8Array.from(
  atob(BASE64), c => c.charCodeAt(0))
`)
console.log(`path2013.ts: ${(b64.length / 1024).toFixed(1)} KiB base64`)
