# A read-only, anonymous S3 endpoint over any `Store`

From the njt session (`~/c/hccs/njt`), 2026-12-23.

## Context

`createHandlers` (`src/server/index.ts`) serves a `Store` as `/list` (one directory level per call) and `/get` (one file, with Range and HEAD). That's enough for `<FileTree>` and for reading single files by URL: DuckDB already reads [njt.hccs.dev]'s hourly Parquet tables straight from `https://njt.hccs.dev/api/files/get?path=derived/trips/v1/2026-12-23/13.parquet`. Range and HEAD both work there.

It isn't enough for bulk use:
- **No bulk download.** Copying a folder means a script that walks `/list` level by level and fetches each file. njt's raw feeds add about 8,300 files a day under `wal/`: a bus-position snapshot every ~16 s, plus trip updates and alerts each minute.
- **No wildcards.** `read_parquet('…/derived/trips/v1/*/*.parquet')` needs a listing, and plain HTTPS has none.

The storage underneath can't do it either:
- **Credentials.** R2's own S3 API always needs keys.
- **Public buckets.** Making a bucket public (`r2.dev` or a custom domain) gives GET without listing. It also exposes every key, including the ones `prefixes` hides (njt's `state/`).
- **Names.** path ([pa.hccs.dev]) stores a DVX cache, keyed by MD5. Its Worker maps logical paths to blobs from a manifest (`path/www/worker/files.ts`), so the bucket itself shows only hashes.

An S3-compatible facade over a `Store` fixes all three. It shows each site's logical names and keeps hidden prefixes hidden, and it makes the usual S3 tools work with no keys:
- `aws s3 sync --no-sign-request`
- rclone
- DuckDB `s3://` globs
- s3fs / pandas
- polars

It belongs here, next to `createHandlers`, so every file-tree consumer gets it: njt, path, ctbk, crashes, hbt.

`test/s3-store.test.ts`'s `fakeS3Fetch` is already a small S3 server backed by a `Store`. This spec makes it real.

## Requirements

### API

- `createS3Handlers(opts)` returns a `Handlers` (the same `handle(request, ctx) → Response | null` shape as `createHandlers`). Export it from `@rdub/file-tree/server`, or from a new `./server/s3` subpath if it pulls in anything heavy (it shouldn't: the XML is string templates).
- Options:
  - `buckets: Record<string, Store>`: bucket name → store. One per site is the usual case.
  - `basePath?`, `corsOrigin?`: as in `createHandlers`.
  - `region?`: default `us-east-1`.
  - `maxKeys?`: page cap, default and maximum 1000.
- **Path-style addressing only:** `<basePath>/<bucket>/<key>`. Virtual-hosted style (`<bucket>.<host>`) is out of scope.

### Operations

| Request | Operation | Notes |
|---|---|---|
| `GET /` | ListBuckets | The configured buckets |
| `HEAD /<bucket>` | HeadBucket | 200, or 404 `NoSuchBucket` |
| `GET /<bucket>?location` | GetBucketLocation | `region`; `us-east-1` is an empty `LocationConstraint`, as S3 sends it |
| `GET /<bucket>?list-type=2` | ListObjectsV2 | Takes `prefix`, `delimiter` (`/` or none), `max-keys`, `continuation-token`, `start-after`, `encoding-type=url`. Ignores `fetch-owner` |
| `GET /<bucket>` (no `list-type`) | ListObjects (v1) | `marker` / `NextMarker`. Some clients still use v1, and it's a thin layer over v2 |
| `GET /<bucket>/<key>` | GetObject | Range forms `bytes=a-b`, `bytes=a-` and `bytes=-n` → 206 + `Content-Range`. An unsatisfiable range → 416 `InvalidRange` |
| `HEAD /<bucket>/<key>` | HeadObject | Same headers as GetObject, no body |
| `OPTIONS *` | CORS preflight | Answered here: DuckDB-Wasm's `Range` and `x-amz-*` headers aren't CORS-safelisted |
| Any write: `PUT`, `POST`, `DELETE`, multipart | | 403 `AccessDenied`, which is what S3 answers anonymous writers |
| Other `GET` subresources (`?acl`, `?tagging`, `?versioning`, …) | | 501 `NotImplemented` |

**GetObject and HeadObject headers:**
- `Content-Length`, `Content-Type`, `ETag`, `Last-Modified` (HTTP date), `Accept-Ranges: bytes`.
- With CORS on, also expose `ETag`, `Content-Range`, `Content-Length`, `Last-Modified` and `x-amz-request-id`.
- Honor `If-None-Match` / `If-Modified-Since` with a 304 if it's cheap.
- Honor the `response-content-type` / `response-content-disposition` query overrides.

**Errors:**
- Errors are S3's XML: `<Error><Code>…</Code><Message>…</Message><Key>…</Key><RequestId>…</RequestId></Error>`.
- A `NotFoundError` from the store → 404 `NoSuchKey`.
- So is a `ForbiddenPathError`, as `/get` already does, so a response never confirms that a hidden key exists.

### Anonymous, and tolerant of signatures

- Never check credentials. Ignore the `Authorization` header, `x-amz-content-sha256`, `x-amz-date` and the presigned-URL parameters (`X-Amz-Algorithm`, `X-Amz-Signature`, …).
- Requests signed with made-up keys must work. boto3 and DuckDB sign whenever they find any credentials.
- Presigned parameters must not be read as subresources.

### Listing without a delimiter

Many clients list everything under a prefix with no delimiter:
- `aws s3 sync` and `aws s3 ls --recursive`;
- rclone;
- DuckDB globs;
- s3fs `find`.

`Store.list` is one level, so:
- Add an optional `Store.listAll?(prefix, opts?: { cursor?, limit?, startAfter? }) → ListResult`: every file under `prefix`, in key order, with no directory entries.
  - `R2Store`: R2's `list` without `delimiter`, passing `startAfter` through. Add `startAfter` to the `R2Bucket` subset.
  - `S3Store` / `GcsStore`: the same request without `delimiter`.
  - `MockStore`: sort and slice.
  - `MultiStore`: delegate to the child, then re-prefix its keys.
- For a store without `listAll`, the facade walks `list()` depth-first and keeps its place in an opaque continuation token (say base64 JSON of the stack). Pages must be in key order, with no duplicates and no gaps.
  - `walkTreeSource` is the nearest existing walker. It aggregates sizes and caps nodes, so it's a reference, not a fit.
  - A walk has no index to jump to `start-after`, so it skips keys up to that point.
- **Key order.** S3 lists in UTF-8 byte order, with `CommonPrefixes` and `Contents` merged in that order. The facade relies on stores listing in key order. Add that to `runStoreConformance`, and fix any store that fails.

### Metadata that S3 clients expect

- **ETag.**
  - Add optional `etag?: string` to `Entry` and `GetResult`. `R2Store` fills it from R2's `etag`; `S3Store` / `GcsStore` from the listing and the response headers.
  - A store with real MD5s can return those, and then `rclone --checksum` works. path's DVX-backed store can: its blobs are named by MD5.
  - With no etag, the facade derives a stable one from key, size and `lastModified`. It must not be 32 hex digits, or rclone and `aws s3` will take it for an MD5 and see every file as changed: end it in `-1`, as multipart ETags do, and say why in a comment.
- **LastModified** is required in `Contents`. When the store has none, send `1970-01-01T00:00:00.000Z`, and document what that does to `aws s3 sync`'s newer-than check.
- **Streaming.** `Store.get` buffers the whole object into a `Uint8Array`, and a Worker has 128 MB.
  - Add an optional `Store.getStream?(path, range?)` returning `{ body: ReadableStream, size, totalSize, contentType?, etag?, lastModified? }`. `R2Store` can return R2's `body` directly.
  - Add an optional `Store.head?(path)`. `R2Store` uses `bucket.head`, so HEAD needs no 1-byte read.
  - The facade prefers both. `createHandlers`'s `/get` can use them too, in a separate commit.

### Docs

Add a README section with:
- A Worker example: route a hostname (e.g. `s3.njt.hccs.dev`) to `createS3Handlers({ buckets: { njt: store } })`.
- Working, tested commands for:
  - `aws s3 ls|cp|sync --no-sign-request --endpoint-url https://s3.<site> s3://<bucket>/<prefix>`;
  - an rclone remote (`type = s3`, `provider = Other`, `endpoint = …`, no keys);
  - DuckDB: a secret with `ENDPOINT`, `URL_STYLE 'path'` and empty keys, then `read_parquet('s3://<bucket>/…/*/*.parquet')`;
  - pandas / s3fs: `storage_options={"anon": True, "client_kwargs": {"endpoint_url": …}}`;
  - polars.
- **Which of those accept an endpoint with a path** (`https://njt.hccs.dev/s3`). If they all do, a site needs no new hostname.
- **Cost:** each list page and each object is one Worker request. On R2, a list is a Class A operation and a read is Class B. A full `aws s3 sync` of njt's `wal/` is about 8,300 requests per day of data.

## Implementation notes

- Start from `fakeS3Fetch` in `test/s3-store.test.ts`. Then point that test at the real facade. `S3Store` with `endpoint` set already uses path-style URLs, and its `fetch` option can call `handlers.handle` directly.
- Share `parseRange` with `src/server/index.ts`, and extend it for `bytes=a-` and `bytes=-n`. `/get` can take the wider parser too.
- Escape XML in keys, prefixes and continuation tokens. With `encoding-type=url`, URL-encode `Key`, `Prefix`, `Delimiter` and `StartAfter`, as S3 does.
- Hidden prefixes are the store's business (`R2Store`'s `prefixes`). The facade adds no allow-list of its own.
- Out of scope:
  - writes;
  - auth;
  - virtual-hosted style;
  - `ListObjectVersions`. path's `@<commit>/` versions stay ordinary paths if its store lists them at all. path decides; a facade spec there can choose to leave them out of `listAll`.

## Acceptance criteria

- `S3Store({ bucket, endpoint, fetch: req => facade.handle(req) })` over `MockStore(CONFORMANCE_FIXTURE)` passes `runStoreConformance`, through the real facade rather than the fake.
- Exact-equality tests (golden XML or parsed structures, not substring checks) for:
  - ListObjectsV2 with and without a delimiter;
  - a truncated page and its continuation;
  - `start-after`;
  - `encoding-type=url` on a key with spaces and `&`;
  - ListObjects v1;
  - ListBuckets and GetBucketLocation;
  - each error code above;
  - the three Range forms, 416, and HEAD.
- For the same fixture, `listAll` and the walk produce the same pages, page size included. Conformance checks key order and `listAll` where a store has it.
- Run once against a Worker serving `site/worker`'s demo bucket, under `wrangler dev` or deployed:
  - `aws s3 ls --recursive`, `aws s3 sync` and `aws s3 cp` of one file;
  - `rclone lsf -R`, `rclone copy` and `rclone check`;
  - a DuckDB glob over Parquet;
  - `pd.read_parquet("s3://…", storage_options=…)`.

  Record the commands and results in the README.
- A key under a hidden prefix gives 404 `NoSuchKey` to GetObject and HeadObject, and appears in no listing.

## After this

njt and path each get their own spec, in their own repo, to mount it:
- **njt:** its `/files` store is an `R2Store` plus a virtual `data/` folder, so that composite needs `listAll`.
- **path:** a DVX view, where ETag = MD5.

[njt.hccs.dev]: https://njt.hccs.dev/files
[pa.hccs.dev]: https://pa.hccs.dev

## Status

**Built** (first commit):
- `createS3Handlers` in `src/server/s3.ts`, exported from `@rdub/file-tree/server` (string-template XML, nothing heavy). Every operation in the table; request ids; S3 error XML (`InvalidRange` also sends `RangeRequested` / `ActualObjectSize`, and `Content-Range: bytes */size`).
- `Store` gains `listAll?`, `head?`, `getStream?`; `Entry.etag`, `GetResult.etag` / `.lastModified`. `MockStore`, `R2Store`, `S3Store` and `GcsStore` have all three; `MultiStore` when every child does (the same all-or-nothing rule as `getUrl`). `R2Bucket`'s subset gains `startAfter` and an optional `head`.
- Scoped stores (`prefixes`) list across their allowed prefixes for a `listAll` above them, and refuse others, as `list` does (`src/stores/_listAll.ts`).
- Ranges: `src/server/range.ts` parses `bytes=a-b`, `a-`, `-n`. Open and suffix ranges `HEAD` first; closed ones go straight to the store, which may clamp (then the facade checks the start against `totalSize`) or refuse (then it `HEAD`s, and answers 416 or retries with the range that fits).
- Continuation tokens are `ft1.` + base64url JSON, and v1's `NextMarker` is one too; a v1 `marker` that doesn't decode as ours is a key. A `listAll` token is the last key (resumed with `startAfter`). A walk's token is a stack of `[cursor, last]` per directory (a frame's directory is its parent's `last`), so a page re-fetches one store page rather than re-listing directories from their start. Both ask for one key more than `max-keys`, so `IsTruncated` is exact.
- Tests: `test/s3-facade.test.ts` (golden XML and parsed pages for each listing case, ListBuckets, GetBucketLocation, HeadBucket, base paths, every error code, the Range forms with and without `head`/`getStream`, 304s, `response-*`, signed and presigned requests, hidden prefixes, listAll ≡ walk over 7 prefixes × 6 page sizes and 5 `start-after`s, and the walk's resume cost). `S3Store` and `GcsStore` (unsigned, bearer, and SigV4-signed) run the conformance suite through the facade, replacing their hand-rolled fakes; `R2Store` runs it against a new fake bucket (`test/fakeR2.ts`).

**Changed from the spec:**
- **Key order.** Requiring stores to list in key order would reorder every listing in the UI: `<DirListing>` shows a store's order, and the shipped stores put directories first within a page. The facade only needs pages to be consecutive key ranges, and sorts each page itself. That's the documented contract and the conformance check. Only `MockStore` broke it (it sorted directories first before paging); it now pages in key order and then shows each page directories first.
- **Docs** went to `docs/s3.md` (linked from the README's docs table), as the README is now an index of `docs/` pages.

**Built** (second commit): `/get` streams through `getStream`, answers `HEAD` from `head`, takes `bytes=a-` / `bytes=-n` (416 past the end), and sends `ETag` / `Last-Modified` (CORS-exposed). `HttpStore` reads them back, and gains `head` (`HEAD /get`) and `getStream`, each falling back when a proxy drops `Content-Length`. Running `HttpStore` through conformance for the first time showed its whole-object `get` had no `totalSize`; fixed. `asyncBufferFromStore` sizes a file with `Store.head` when there is one (signed S3 and GCS stores have no `getUrl` to `HEAD`).

**Built** (third commit): the demo Worker serves `/v1/s3` (`/s3` is the SPA's in-browser bucket browser) with two buckets: `demo`, the R2 bucket whole, and `mock`, the `/mock` fixture, built on first use, for Parquet to glob. The `ctbk` and `crashes` children of `/v1/files` are left out: a recursive listing would walk their APIs one directory per request.

Real clients, run under `wrangler dev` (remote R2), all against `http://localhost:8732/v1/s3` with no credentials. The commands are in `docs/s3.md`.
- **aws-cli 2.44:** `s3 ls --recursive` (44 keys), `s3 sync` (44 files; a second run copies nothing), and `s3 cp`. Made-up keys work too.
- **rclone 1.76** (keyless `Other` remote): `lsf -R` with and without `--fast-list` (44 each), `copy`, and `check`. `check` reports 44 matching on R2's MD5 ETags; on the fixture's derived ETags it compares sizes and reports "hashes could not be checked". `diff -r` of the aws and rclone copies is empty.
- **DuckDB 1.5.4:** a `read_parquet` glob over `s3://mock/samples/*.parquet` (240 + 204 rows) and a `read_csv` glob over the R2 CSVs (720 rows), with empty keys and with made-up ones.
- **pandas 3.1 / s3fs 2026.9:** `read_parquet` gives 240 × 7; `find` and `glob` work.
- **polars 2.2:** `read_parquet` and a `scan_parquet` glob.
- Every tool accepted an endpoint with a path.

**Found by the real clients:**
- polars' `object_store` refused the fixture's objects ("Content-Length Header missing"). workerd sends a JS-built `ReadableStream` chunked, dropping the declared `Content-Length`, which R2's bodies keep. `src/server/body.ts`'s `withLength` pipes such bodies through `FixedLengthStream` on Workers, for both the S3 handlers and `/get`.
- While idle, `wrangler dev` logs `internal error; reference = …` in bursts of three, starting about 40–60 s after an R2 `head()` call; it doesn't happen after `get` or `list`. No request fails, and the plain `/v1/files` `HEAD /get` triggers it the same way. It's the remote-binding proxy (`remote = true`): `wrangler tail` on the deployed Worker showed no exceptions or logs in the 90 s after the same `HEAD`s.

**Deployed** (`7a1f2d8`, CI run 51406390911): the same battery against `https://file-tree.rbw.sh/v1/s3` gave identical results (44 / 44 / 44, rclone `check` 44 matching, `diff -r` empty, DuckDB 240 + 204 and 720 rows, pandas and polars 240 × 7).

**Done.** The njt mount is njt's to do (see "After this").
