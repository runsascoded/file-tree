import { S as Store } from '../types-DsBnwET7.cjs';

interface CreateS3HandlersOptions {
    /** Bucket name → store. One per site is the usual case. */
    buckets: Record<string, Store>;
    /** Path the S3 API lives under, e.g. `/s3`. Defaults to the root, as an
     *  S3 endpoint usually is (`s3.<site>`). */
    basePath?: string;
    /** CORS origin to advertise. Defaults to `*`. `null` sends no CORS
     *  headers and refuses preflights. */
    corsOrigin?: string | null;
    /** What `GetBucketLocation` and `HeadBucket` report. Default `us-east-1`,
     *  which clients assume when they're told nothing. */
    region?: string;
    /** Largest listing page, and the default. At most (and by default) 1000,
     *  as in S3. */
    maxKeys?: number;
}
declare function createS3Handlers(opts: CreateS3HandlersOptions): Handlers;

/** Server-side HTTP handlers that expose any `Store` over HTTP.
 *
 * Wire these into your CFW (or Node) router. The companion `HttpStore`
 * client (`@rdub/file-tree/stores/http`) speaks to this protocol.
 *
 * Endpoints (all GET):
 *   /list?prefix=<p>&cursor=<c>&limit=<n>     → ListResult JSON
 *   /get?path=<p>                              → object bytes (Range `a-b`, `a-`
 *                                                 or `-n`; ETag, Last-Modified)
 *   /presign?path=<p>&expires=<s>              → { url } JSON
 *     Only mounted when the underlying store implements `getDownloadUrl`.
 *     `expires` is forwarded to the store (caller hint); stores that
 *     ignore it use their built-in default.
 */

/** The parts of Cloudflare's `ExecutionContext` a handler can use.
 *
 *  Structural on purpose: a Worker passes its `ctx` straight through,
 *  and a Node or test caller passes nothing. */
interface HandlerContext {
    /** Keep `p` alive past the response — cache writes, metrics. */
    waitUntil?(p: Promise<unknown>): void;
}
interface Handlers {
    /** Try to handle `request`. Returns `null` if the URL doesn't match a
     *  file-tree endpoint, so callers can chain other routes. */
    handle(request: Request, ctx?: HandlerContext): Promise<Response | null>;
}
interface CreateHandlersOptions {
    /** Path under which the endpoints live. Defaults to `/`. The `/list`,
     *  `/get` endpoints are appended to this base. */
    basePath?: string;
    /** CORS origin to advertise. Defaults to `*`. Set to `null` to skip
     *  CORS headers. */
    corsOrigin?: string | null;
}
declare function createHandlers(store: Store, opts?: CreateHandlersOptions): Handlers;

export { type CreateHandlersOptions, type CreateS3HandlersOptions, type HandlerContext, type Handlers, createHandlers, createS3Handlers };
