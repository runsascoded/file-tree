/** Core types for `@rdub/file-tree`.
 *
 * A `Store` is the unifying abstraction: anything you can list + range-read
 * looks the same to the React UI. Implementations live under
 * `@rdub/file-tree/stores/*`.
 */
interface Entry {
    /** Store-relative path. Directories end with `/`. */
    key: string;
    /** Bytes. Absent for directories. */
    size?: number;
    /** ISO-8601 string. Absent if the store doesn't track it. */
    lastModified?: string;
    /** Rows in the table this file holds, when the store knows without
     *  opening it (from a manifest, say). Listings with any show a column. */
    rows?: number;
    /** The object's entity tag, unquoted: R2's and S3's are the MD5 of a
     *  single-part upload, which is what `rclone --checksum` compares. */
    etag?: string;
    isDir: boolean;
}
interface ListResult {
    entries: Entry[];
    /** Opaque continuation token for pagination. Absent → list complete. */
    cursor?: string;
}
interface ListOptions {
    cursor?: string;
    /** Max entries per page. Stores may cap this. */
    limit?: number;
}
interface ListAllOptions extends ListOptions {
    /** List only keys after this one (in key order). Any key, listed or not. */
    startAfter?: string;
}
/** An object's metadata, without its bytes. */
interface HeadResult {
    /** The whole object's size, in bytes. */
    size: number;
    contentType?: string;
    /** Unquoted, as in `Entry.etag`. */
    etag?: string;
    /** ISO-8601. */
    lastModified?: string;
}
/** An object's bytes as a stream, for a server to pass through without
 *  buffering them (a Worker has 128 MB). */
interface GetStreamResult {
    body: ReadableStream<Uint8Array>;
    /** Bytes in `body`: the range's length, or the whole object's. */
    size: number;
    /** The whole object's size. */
    totalSize: number;
    contentType?: string;
    etag?: string;
    lastModified?: string;
}
interface Range {
    /** Byte offset into the object (inclusive). */
    offset: number;
    /** Number of bytes to read. */
    length: number;
}
interface GetResult {
    bytes: Uint8Array;
    /** Total object size — populated when known (e.g. R2 head, S3 Content-Range). */
    totalSize?: number;
    /** MIME type from the store, when known. */
    contentType?: string;
    /** Unquoted, as in `Entry.etag`. */
    etag?: string;
    /** ISO-8601, as in `Entry.lastModified`. */
    lastModified?: string;
}
interface StoreCapabilities {
    /** Whether `get(_, range)` honors range reads. Required for text Range
     *  views and zip-entry parsing. */
    range: boolean;
}
interface Store {
    /** List one page of entries under `prefix`. The store presents directories
     *  as entries with `isDir: true` and `key` ending in `/`.
     *
     *  Pages are consecutive in key order (`compareKeys`, UTF-8 byte order):
     *  every key on a page sorts before every key on the next. Within a page
     *  the order is the store's to choose, and `<DirListing>` shows it as is;
     *  the built-in stores put directories first. The S3 facade
     *  (`createS3Handlers`) sorts each page, and relies on the rest. */
    list(prefix: string, opts?: ListOptions): Promise<ListResult>;
    /** Optional: every file under `prefix`, recursively, in key order, with
     *  no directory entries. `prefix` is a plain string prefix, as in S3:
     *  `data/20` matches `data/2024/q1.csv`. What the S3 facade answers
     *  delimiter-less listings with (`aws s3 sync`, rclone, DuckDB globs);
     *  without it, the facade walks `list()` instead. */
    listAll?(prefix: string, opts?: ListAllOptions): Promise<ListResult>;
    /** Fetch one object's bytes, optionally a byte range. Throws on 404. */
    get(path: string, range?: Range): Promise<GetResult>;
    /** Optional: one object's metadata, without reading it. Throws on 404.
     *  Servers otherwise answer `HEAD` with a 1-byte ranged `get`. */
    head?(path: string): Promise<HeadResult>;
    /** Optional: like `get`, but streamed, so a server can pass a large
     *  object through without holding it. Throws on 404. */
    getStream?(path: string, range?: Range): Promise<GetStreamResult>;
    /** Optional metadata. UI can use this to disable features the store
     *  doesn't support (e.g. zip preview when `range` is false). */
    capabilities?: StoreCapabilities;
    /** Where this store's data actually lives, for display —
     *  `r2://my-bucket/prefix/`, `s3://…`, `gs://…`.
     *
     *  The breadcrumb's root reads "root" otherwise, which obscures the
     *  one thing a reader can't infer from the page: *which* bucket they
     *  are looking at. Only the store knows — an `HttpStore` client sees
     *  an API base and nothing about what's behind it, so this has to come
     *  from the store rather than be guessed by the UI.
     *
     *  Display only. It isn't parsed, isn't a URL to fetch, and stores
     *  that would rather not disclose their backing location simply omit
     *  it — in which case the root crumb stays "root". */
    describe?(): string | undefined;
    /** Direct downloadable URL for `path`, when the store can produce one.
     *  The UI uses this to render a `<a href download>` link (browser
     *  streams the bytes — no client buffering). Stores that can't expose a
     *  GET-able URL (in-memory, CFW R2 binding, presigning-required) omit
     *  this and the UI hides the download affordance. */
    getUrl?(path: string, opts?: GetUrlOptions): string;
    /** Like `getUrl(path)` but async — for stores that mint URLs on demand
     *  (SigV4 presigning, redirect lookups). The returned URL should point
     *  directly at the underlying storage so the browser streams bytes
     *  without the worker in the data path. Implementations should set a
     *  `response-content-disposition` query param (or equivalent) so the
     *  saved file is named after the object basename, regardless of origin.
     *
     *  Precedence: `<FileTree>` prefers `getDownloadUrl` when present,
     *  falling back to `getUrl` for stores whose URL is static.
     *
     *  `opts.expiresIn` is a hint to stores that mint short-lived URLs
     *  (presigning); ignored by stores that don't. */
    getDownloadUrl?(path: string, opts?: {
        expiresIn?: number;
    }): Promise<string>;
    /** Optional zip-aware shortcut: return the central-directory listing
     *  for a zip at `path`. When defined, `<FileTree>`'s default zip view
     *  delegates here (e.g. a server-side inflate worker). When undefined,
     *  the lib parses the central directory client-side via range reads
     *  on `get(path, range)`. Implement only if you have an existing
     *  server-side path; the client default works for any store. */
    getZipEntries?(path: string): Promise<ZipEntriesResult>;
    /** Optional zip-aware shortcut: return the raw uncompressed bytes for
     *  one entry inside a zip at `path`. Same delegation rules as
     *  `getZipEntries`. Stores omitting this fall back to client-side
     *  inflate via `DecompressionStream('deflate-raw')`. */
    getZipEntry?(path: string, entry: string, opts?: {
        max?: number;
    }): Promise<GetResult>;
}
interface ZipEntry {
    /** Entry name (path inside the zip). */
    name: string;
    /** Uncompressed size in bytes. */
    size: number;
    /** Compressed size in bytes. */
    compressedSize: number;
    /** zip compression method: `0` = stored, `8` = DEFLATE. */
    method: number;
    /** Byte offset of the entry's local file header within the zip. */
    localHeaderOffset: number;
    /** Last-modified timestamp (DOS time), ISO-8601 when known. */
    lastModified?: string;
}
interface ZipEntriesResult {
    entries: ZipEntry[];
    /** Sum of `size` across all entries. */
    totalSize: number;
    /** Sum of `compressedSize` across all entries. */
    totalCompressed: number;
}
/** Sentinel error type stores throw for missing keys, so UI can render
 *  a 404-like state distinct from network/auth errors. */
declare class NotFoundError extends Error {
    constructor(path: string);
}
/** Thrown by a store whose `prefixes` allow-list excludes `path`. Servers
 *  map it to 404 (not 403) so a hidden key's existence isn't confirmed; the
 *  message names the path but not the allow-list. Match on
 *  `e.name === 'ForbiddenPathError'` (see `NotFoundError`). */
declare class ForbiddenPathError extends Error {
    constructor(label: string, path: string);
}
/** Options for `Store.getUrl`. */
interface GetUrlOptions {
    /** The URL is for in-page rendering (`<iframe>`/`<img>`/`<video>`), not a
     *  download: stores that proxy through a server which sets
     *  `Content-Disposition` (e.g. `HttpStore` → `/get`) ask for `inline`
     *  instead of `attachment`. Direct object URLs ignore it. */
    inline?: boolean;
}

export { type Entry as E, ForbiddenPathError as F, type GetResult as G, type HeadResult as H, type ListAllOptions as L, NotFoundError as N, type Range as R, type Store as S, type ZipEntriesResult as Z, type GetStreamResult as a, type GetUrlOptions as b, type ListOptions as c, type ListResult as d, type StoreCapabilities as e, type ZipEntry as f };
