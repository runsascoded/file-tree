import { S as Store } from '../types-DsBnwET7.cjs';

/** Cloudflare's `R2Bucket` shape — minimal subset we use. Avoid pulling in
 *  `@cloudflare/workers-types` as a dep so non-CFW consumers can install
 *  the package without a phantom type. Exported for tests / mock impls. */
interface R2Bucket {
    list(opts: {
        prefix?: string;
        delimiter?: string;
        cursor?: string;
        limit?: number;
        startAfter?: string;
    }): Promise<{
        objects: Array<R2ObjectMeta & {
            key: string;
        }>;
        delimitedPrefixes?: string[];
        truncated: boolean;
        cursor?: string;
    }>;
    get(key: string, opts?: {
        range?: {
            offset: number;
            length: number;
        };
    }): Promise<(R2ObjectMeta & {
        body: ReadableStream<Uint8Array>;
        arrayBuffer: () => Promise<ArrayBuffer>;
    }) | null>;
    /** Metadata only. Optional here so test doubles needn't have it; a real
     *  binding always does, and `R2Store` then offers `head`. */
    head?(key: string): Promise<R2ObjectMeta | null>;
}
/** The parts of an `R2Object` `R2Store` reads. `etag` and `uploaded` are
 *  optional here so test doubles needn't fake them; a real binding always
 *  sends both. */
interface R2ObjectMeta {
    size: number;
    etag?: string;
    uploaded?: Date;
    httpMetadata?: {
        contentType?: string;
    };
}
interface R2PresignOptions {
    /** R2 S3-compatible endpoint, e.g. `https://<account>.r2.cloudflarestorage.com`. */
    endpoint: string;
    /** Bucket name (used in the path-style URL the signer presigns). */
    bucket: string;
    /** R2 access-key ID (S3-compat). */
    accessKeyId: string;
    /** R2 secret access key (S3-compat). */
    secretAccessKey: string;
    /** Default URL lifetime in seconds. Default `3600` (1h). Per-call
     *  override via `getDownloadUrl(path, { expiresIn })`. */
    expiresIn?: number;
    /** Region passed to SigV4. R2 ignores it; default `'auto'`. */
    region?: string;
}
interface R2StoreOptions {
    /** Bucket name, for the breadcrumb root (`r2://<name>/<prefix>`).
     *  An R2 *binding* carries no name — the Worker config maps it to a
     *  variable, and the binding object can't say which bucket it is — so
     *  unlike S3/GCS this has to be supplied. Omitted, the root crumb
     *  stays "root". */
    bucketName?: string;
    /** Allow-list of key prefixes. Any list/get for paths outside these is
     *  rejected. Use `['']` to allow the whole bucket (escape-hatch). */
    prefixes?: string[];
    /** Public base URL the bucket is reachable at — either an `r2.dev`
     *  subdomain (dev/casual; CF rate-limits these) or a custom domain
     *  attached to the bucket (production). When set, exposes a sync
     *  `getUrl(path)` returning `${publicBaseUrl}/${key}`. Cheapest path:
     *  no signing, no expiry, no token, browser GETs direct from R2.
     *
     *  Caveat: cross-origin `<a download>` only force-downloads when the
     *  response carries `Content-Disposition: attachment`. R2 sets that
     *  header iff each object's `httpMetadata.contentDisposition` was set
     *  at upload time. Without it, the browser navigates to the file
     *  (which is fine for text/image/video but may show garbage for raw
     *  binary). For guaranteed force-download on already-public buckets,
     *  configure object metadata or use `presign` instead.
     *
     *  Precedence: if both `publicBaseUrl` and `presign` are set, the
     *  UI's async `getDownloadUrl` (presign) wins per `<FileTree>`'s
     *  precedence rule. Usually you want one or the other. */
    publicBaseUrl?: string;
    /** S3-compatible credentials enabling `getDownloadUrl()` (presigned
     *  GETs). When set, the worker can mint URLs the browser uses to
     *  stream bytes directly from R2 — no proxying through `/get`. */
    presign?: R2PresignOptions;
}
declare function R2Store(bucket: R2Bucket, opts?: R2StoreOptions): Store;

export { type R2Bucket, type R2ObjectMeta, type R2PresignOptions, R2Store, type R2StoreOptions };
