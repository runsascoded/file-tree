/** A PDF with `pages` pages, each saying only "page N", so a test (or a
 *  reader) can tell which one is showing. Page 4 is landscape.
 *
 *  Written out by hand, since `pdf-lib`'s `save()` is async and the fixture
 *  isn't: one font, one content stream per page, and an xref table.
 *  `padding` adds that many bytes to every page's stream, to make a file
 *  big enough for byte ranges to matter. */
export function numberedPdf(pages: number, padding = 0): Uint8Array {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Count ${pages} /Kids [${Array.from({ length: pages }, (_, i) => `${4 + 2 * i} 0 R`).join(' ')}] >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  for (let n = 1; n <= pages; n++) {
    const [w, h] = n === 4 ? [792, 612] : [612, 792]
    const stream = `${padding ? `%${'.'.repeat(padding)}\n` : ''}0.85 G 36 36 ${w - 72} ${h - 72} re S\nBT /F1 72 Tf ${w / 2 - 110} ${h / 2} Td (page ${n}) Tj ET`
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Contents ${5 + 2 * (n - 1)} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`,
      `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    )
  }
  let out = '%PDF-1.4\n'
  const offsets = objects.map((body, i) => {
    const at = out.length
    out += `${i + 1} 0 obj\n${body}\nendobj\n`
    return at
  })
  const xref = out.length
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
    + offsets.map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('')
    + `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return new TextEncoder().encode(out)
}
