/** Answer the site's `/http` page out of a store in this process, through the
 *  library's own server handlers, instead of the deployed Worker's. */
import type { Page } from '@playwright/test'
import { createHandlers } from '../src/server'
import type { Store } from '../src/types'

/** What was asked for: `list <prefix>`, `head <path>`, `get <path>` and, for
 *  a ranged read, its bytes. */
export async function serveStore(page: Page, store: Store): Promise<string[]> {
  const asked: string[] = []
  const handlers = createHandlers(store, { basePath: '/v1/files' })
  await page.route(url => url.pathname.startsWith('/v1/files/'), async route => {
    const request = route.request()
    const url = new URL(request.url())
    if (request.method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' } })
    }
    const range = request.headers().range
    const what = url.pathname.endsWith('/list')
      ? `list ${url.searchParams.get('prefix')}`
      : `${request.method().toLowerCase()} ${url.searchParams.get('path')}`
    asked.push(range ? `${what} ${range.replace('bytes=', '')}` : what)
    const response = (await handlers.handle(new Request(url, { method: request.method(), headers: range ? { Range: range } : {} })))!
    return route.fulfill({
      status: response.status,
      headers: Object.fromEntries(response.headers),
      body: Buffer.from(await response.arrayBuffer()),
    })
  })
  return asked
}
