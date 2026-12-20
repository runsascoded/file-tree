/** `?open=`: which rows of a listing are expanded, as their file names. */

/** Comma-separated, escaping only what that takes, so the usual names stay
 *  readable in the URL. */
export function formatOpen(names: readonly string[]): string {
  return names.map(n => n.replace(/[%,]/g, encodeURIComponent)).join(',')
}

export function parseOpen(text: string): string[] {
  return text === '' ? [] : text.split(',').map(n => n.replace(/%2C|%25/gi, decodeURIComponent))
}

/** `text` with `name` added, or removed if it's there. */
export function toggleOpen(text: string, name: string): string {
  const names = parseOpen(text)
  return formatOpen(names.includes(name) ? names.filter(n => n !== name) : [...names, name])
}
