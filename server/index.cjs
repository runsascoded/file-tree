"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/server/index.ts
var server_exports = {};
__export(server_exports, {
  createHandlers: () => createHandlers,
  createS3Handlers: () => createS3Handlers
});
module.exports = __toCommonJS(server_exports);

// src/server/body.ts
function withLength(body, size) {
  const FixedLengthStream = globalThis.FixedLengthStream;
  if (!FixedLengthStream || !(body instanceof ReadableStream)) return body;
  return body.pipeThrough(new FixedLengthStream(size));
}

// src/server/range.ts
function parseRangeHeader(h) {
  if (!h) return null;
  const m = h.trim().match(/^bytes=(\d*)-(\d*)$/);
  if (!m) return null;
  const [, a, b] = m;
  if (a === "" && b === "") return null;
  if (a === "") return { kind: "suffix", length: parseInt(b, 10) };
  if (b === "") return { kind: "from", start: parseInt(a, 10) };
  const start = parseInt(a, 10), end = parseInt(b, 10);
  if (end < start) return null;
  return { kind: "closed", start, end };
}
function resolveRange(spec, size) {
  switch (spec.kind) {
    case "suffix": {
      const n = Math.min(spec.length, size);
      return n === 0 ? null : { offset: size - n, length: n };
    }
    case "from":
      return spec.start >= size ? null : { offset: spec.start, length: size - spec.start };
    case "closed":
      return spec.start >= size ? null : { offset: spec.start, length: Math.min(spec.end, size - 1) - spec.start + 1 };
  }
}
function closedRange(spec) {
  return { offset: spec.start, length: spec.end - spec.start + 1 };
}

// src/keys.ts
function compareKeys(a, b) {
  if (a === b) return 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const x = a.charCodeAt(i), y = b.charCodeAt(i);
    if (x !== y) return fixup(x) - fixup(y);
  }
  return a.length - b.length;
}
function fixup(u) {
  if (u >= 57344) return u - 2048;
  if (u >= 55296) return u + 8192;
  return u;
}
function dirOf(prefix) {
  return prefix.slice(0, prefix.lastIndexOf("/") + 1);
}

// src/server/s3.ts
var XMLNS = "http://s3.amazonaws.com/doc/2006-03-01/";
var XML_DECL = '<?xml version="1.0" encoding="UTF-8"?>';
var EPOCH = "1970-01-01T00:00:00.000Z";
var UNSUPPORTED = /* @__PURE__ */ new Set([
  "accelerate",
  "acl",
  "analytics",
  "attributes",
  "cors",
  "delete",
  "encryption",
  "intelligent-tiering",
  "inventory",
  "legal-hold",
  "lifecycle",
  "logging",
  "metrics",
  "notification",
  "object-lock",
  "ownershipControls",
  "partNumber",
  "policy",
  "policyStatus",
  "publicAccessBlock",
  "replication",
  "requestPayment",
  "restore",
  "retention",
  "select",
  "session",
  "tagging",
  "torrent",
  "uploadId",
  "uploads",
  "versionId",
  "versioning",
  "versions",
  "website"
]);
var RESPONSE_OVERRIDES = {
  "response-cache-control": "Cache-Control",
  "response-content-disposition": "Content-Disposition",
  "response-content-encoding": "Content-Encoding",
  "response-content-language": "Content-Language",
  "response-content-type": "Content-Type",
  "response-expires": "Expires"
};
var ERRORS = {
  AccessDenied: [403, "Access Denied"],
  InternalError: [500, "We encountered an internal error. Please try again."],
  InvalidArgument: [400, "Invalid Argument"],
  InvalidRange: [416, "The requested range is not satisfiable"],
  InvalidURI: [400, "Couldn't parse the specified URI."],
  NoSuchBucket: [404, "The specified bucket does not exist"],
  NoSuchKey: [404, "The specified key does not exist."],
  NotImplemented: [501, "A header or query you provided implies functionality that is not implemented."]
};
function createS3Handlers(opts) {
  const base = (opts.basePath ?? "").replace(/\/+$/, "");
  const cors = opts.corsOrigin === void 0 ? "*" : opts.corsOrigin;
  const region = opts.region ?? "us-east-1";
  const cap = Math.min(opts.maxKeys ?? 1e3, 1e3);
  const buckets = new Map(Object.entries(opts.buckets));
  const corsHeaders = cors ? {
    "Access-Control-Allow-Origin": cors,
    "Access-Control-Expose-Headers": "ETag, Content-Range, Content-Length, Content-Type, Last-Modified, Accept-Ranges, x-amz-request-id"
  } : {};
  return {
    async handle(request, _ctx) {
      const url = new URL(request.url);
      if (base && url.pathname !== base && !url.pathname.startsWith(`${base}/`)) return null;
      const rest = url.pathname.slice(base.length).replace(/^\//, "");
      const r = new Reply(newRequestId(), request.method === "HEAD", corsHeaders);
      if (request.method === "OPTIONS") {
        if (!cors) return r.error("AccessDenied");
        return new Response(null, {
          status: 204,
          headers: {
            ...corsHeaders,
            "Access-Control-Allow-Methods": "GET, HEAD",
            "Access-Control-Allow-Headers": request.headers.get("Access-Control-Request-Headers") ?? "*",
            "Access-Control-Max-Age": "86400",
            "x-amz-request-id": r.requestId
          }
        });
      }
      if (request.method !== "GET" && request.method !== "HEAD") return r.error("AccessDenied");
      let bucketName, key;
      try {
        const slash = rest.indexOf("/");
        bucketName = decodeURIComponent(slash < 0 ? rest : rest.slice(0, slash));
        key = slash < 0 ? "" : decodeURIComponent(rest.slice(slash + 1));
      } catch {
        return r.error("InvalidURI");
      }
      if (bucketName === "") return r.xml(listBucketsXml([...buckets.keys()].sort(compareKeys)));
      const store = buckets.get(bucketName);
      if (!store) return r.error("NoSuchBucket", { BucketName: bucketName });
      const q = url.searchParams;
      for (const name of q.keys()) {
        if (UNSUPPORTED.has(name)) return r.error("NotImplemented", key ? { Key: key } : { BucketName: bucketName });
      }
      if (key === "") {
        if (request.method === "HEAD") return r.empty(200, { "x-amz-bucket-region": region });
        if (q.has("location")) {
          return r.xml(`${XML_DECL}
<LocationConstraint xmlns="${XMLNS}">${region === "us-east-1" ? "" : esc(region)}</LocationConstraint>`);
        }
        return listObjects(store, bucketName, q, cap, r);
      }
      return getObject(store, key, request, q, r);
    }
  };
}
var Reply = class {
  constructor(requestId, head, cors) {
    this.requestId = requestId;
    this.head = head;
    this.cors = cors;
  }
  requestId;
  head;
  cors;
  headers(extra = {}) {
    return new Headers({ ...this.cors, "x-amz-request-id": this.requestId, ...extra });
  }
  xml(body, status = 200) {
    return new Response(this.head ? null : body, { status, headers: this.headers({ "Content-Type": "application/xml" }) });
  }
  empty(status, extra = {}) {
    return new Response(null, { status, headers: this.headers(extra) });
  }
  /** S3's error document. A HEAD gets the status alone, as from S3. */
  error(code, fields = {}, message, extra = {}) {
    const [status, defaultMessage] = ERRORS[code];
    const body = [
      XML_DECL,
      "<Error>",
      `  <Code>${code}</Code>`,
      `  <Message>${esc(message ?? defaultMessage)}</Message>`,
      ...Object.entries(fields).map(([k, v]) => `  <${k}>${esc(v)}</${k}>`),
      `  <RequestId>${this.requestId}</RequestId>`,
      "</Error>"
    ].join("\n");
    return new Response(this.head ? null : body, { status, headers: this.headers({ "Content-Type": "application/xml", ...extra }) });
  }
};
function newRequestId() {
  const b = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("").toUpperCase();
}
function esc(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}
function urlEncode(s) {
  return encodeURIComponent(s).replace(/%2F/g, "/");
}
function isMissing(e) {
  return e instanceof Error && (e.name === "NotFoundError" || e.name === "ForbiddenPathError");
}
function listBucketsXml(names) {
  return [
    XML_DECL,
    `<ListAllMyBucketsResult xmlns="${XMLNS}">`,
    "  <Owner><ID>anonymous</ID><DisplayName>anonymous</DisplayName></Owner>",
    "  <Buckets>",
    ...names.map((n) => `    <Bucket><Name>${esc(n)}</Name><CreationDate>${EPOCH}</CreationDate></Bucket>`),
    "  </Buckets>",
    "</ListAllMyBucketsResult>"
  ].join("\n");
}
var TOKEN_TAG = "ft1.";
function encodeToken(t) {
  const bytes = new TextEncoder().encode(JSON.stringify(t));
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return TOKEN_TAG + btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function decodeToken(s) {
  if (!s.startsWith(TOKEN_TAG)) return void 0;
  try {
    const bin = atob(s.slice(TOKEN_TAG.length).replace(/-/g, "+").replace(/_/g, "/"));
    const t = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))));
    if (typeof t?.p !== "string") return void 0;
    if (t.m === "a" && typeof t.k === "string") return t;
    if ((t.m === "d" || t.m === "w") && Array.isArray(t.f)) return t;
  } catch {
  }
  return void 0;
}
async function listObjects(store, bucket, q, cap, r) {
  const v2 = q.has("list-type");
  if (v2 && q.get("list-type") !== "2") return r.error("InvalidArgument", { ArgumentName: "list-type" }, "Invalid List Type specified in Request");
  const prefix = q.get("prefix") ?? "";
  const delimiter = q.get("delimiter") ?? "";
  if (delimiter !== "" && delimiter !== "/") {
    return r.error("NotImplemented", { BucketName: bucket }, 'Only "/" is supported as a delimiter.');
  }
  const encodingType = q.get("encoding-type");
  if (encodingType !== null && encodingType !== "url") {
    return r.error("InvalidArgument", { ArgumentName: "encoding-type" }, "Invalid Encoding Method specified in Request");
  }
  const maxKeysParam = q.get("max-keys");
  if (maxKeysParam !== null && !/^\d+$/.test(maxKeysParam)) {
    return r.error("InvalidArgument", { ArgumentName: "max-keys" }, "Provided max-keys not an integer or within integer range");
  }
  const maxKeys = Math.min(maxKeysParam === null ? cap : parseInt(maxKeysParam, 10), cap);
  const mode = delimiter ? "d" : store.listAll ? "a" : "w";
  const tokenParam = v2 ? q.get("continuation-token") : null;
  const marker = v2 ? null : q.get("marker");
  const startAfterParam = v2 ? q.get("start-after") : null;
  let token;
  if (tokenParam !== null) {
    token = decodeToken(tokenParam);
    if (!token || token.m !== mode || token.p !== prefix) {
      return r.error("InvalidArgument", { ArgumentName: "continuation-token" }, "The continuation token provided is incorrect");
    }
  } else if (marker) {
    const t = decodeToken(marker);
    if (t && t.m === mode && t.p === prefix) token = t;
  }
  const startAfter = token ? void 0 : (v2 ? startAfterParam : marker) || void 0;
  let listed;
  try {
    listed = maxKeys === 0 ? { items: [] } : mode === "a" ? await listAllPage(store, prefix, token?.m === "a" ? token.k : startAfter, maxKeys) : await walkPage(store, prefix, mode, token && token.m !== "a" ? token.f : void 0, startAfter, maxKeys);
  } catch (e2) {
    return r.error("InternalError", { BucketName: bucket }, e2 instanceof Error ? e2.message : String(e2));
  }
  const enc = encodingType === "url";
  const e = (s) => esc(enc ? urlEncode(s) : s);
  const contents = listed.items.filter((i) => i.entry !== void 0);
  const prefixes = listed.items.filter((i) => i.entry === void 0);
  const next = listed.next ? encodeToken(listed.next) : void 0;
  const head = [`  <Name>${esc(bucket)}</Name>`, `  <Prefix>${e(prefix)}</Prefix>`];
  if (v2) {
    if (delimiter) head.push(`  <Delimiter>${e(delimiter)}</Delimiter>`);
    head.push(`  <MaxKeys>${maxKeys}</MaxKeys>`);
    if (enc) head.push("  <EncodingType>url</EncodingType>");
    head.push(`  <KeyCount>${listed.items.length}</KeyCount>`);
    if (tokenParam !== null) head.push(`  <ContinuationToken>${esc(tokenParam)}</ContinuationToken>`);
    if (next) head.push(`  <NextContinuationToken>${esc(next)}</NextContinuationToken>`);
    if (startAfterParam) head.push(`  <StartAfter>${e(startAfterParam)}</StartAfter>`);
  } else {
    head.push(`  <Marker>${e(marker ?? "")}</Marker>`);
    if (next) head.push(`  <NextMarker>${e(next)}</NextMarker>`);
    head.push(`  <MaxKeys>${maxKeys}</MaxKeys>`);
    if (delimiter) head.push(`  <Delimiter>${e(delimiter)}</Delimiter>`);
    if (enc) head.push("  <EncodingType>url</EncodingType>");
  }
  head.push(`  <IsTruncated>${next ? "true" : "false"}</IsTruncated>`);
  return r.xml([
    XML_DECL,
    `<ListBucketResult xmlns="${XMLNS}">`,
    ...head,
    ...contents.flatMap(({ entry }) => {
      const lastModified = isoOrEpoch(entry.lastModified);
      return [
        "  <Contents>",
        `    <Key>${e(entry.key)}</Key>`,
        `    <LastModified>${lastModified}</LastModified>`,
        `    <ETag>${esc(quoteEtag(entry.etag ?? derivedEtag(entry.key, entry.size ?? 0, lastModified)))}</ETag>`,
        `    <Size>${entry.size ?? 0}</Size>`,
        "    <StorageClass>STANDARD</StorageClass>",
        "  </Contents>"
      ];
    }),
    ...prefixes.map(({ key }) => `  <CommonPrefixes><Prefix>${e(key)}</Prefix></CommonPrefixes>`),
    "</ListBucketResult>"
  ].join("\n"));
}
async function listAllPage(store, prefix, after, maxKeys) {
  const items = [];
  let cursor;
  try {
    do {
      const res = await store.listAll(prefix, {
        limit: maxKeys + 1 - items.length,
        ...after !== void 0 ? { startAfter: after } : {},
        ...cursor ? { cursor } : {}
      });
      for (const entry of res.entries) {
        if (!entry.isDir && (after === void 0 || compareKeys(entry.key, after) > 0)) items.push({ key: entry.key, entry });
      }
      cursor = res.cursor;
    } while (cursor && items.length <= maxKeys);
  } catch (e) {
    if (isMissing(e)) return { items: [] };
    throw e;
  }
  if (items.length <= maxKeys) return { items };
  const page = items.slice(0, maxKeys);
  return { items: page, next: { m: "a", p: prefix, k: page[maxKeys - 1].key } };
}
async function walkPage(store, prefix, mode, resume, startAfter, maxKeys) {
  const frames = [];
  if (resume) {
    let dir = dirOf(prefix);
    for (const [cursor, last] of resume) {
      const f = { dir };
      if (cursor !== null) f.cursor = cursor;
      if (last !== null) f.last = last;
      frames.push(f);
      if (last === null) break;
      dir = last;
    }
  } else {
    frames.push({ dir: dirOf(prefix) });
  }
  const pages = /* @__PURE__ */ new Map();
  const items = [];
  let snapshot;
  while (frames.length) {
    const f = frames[frames.length - 1];
    let page = pages.get(f);
    if (!page) {
      const res = await listLevel(store, f.dir, f.cursor);
      const entries = [...res.entries].sort((a, b) => compareKeys(a.key, b.key));
      let i = 0;
      if (f.last !== void 0) while (i < entries.length && compareKeys(entries[i].key, f.last) <= 0) i++;
      page = { entries, i, ...res.cursor ? { next: res.cursor } : {} };
      pages.set(f, page);
    }
    if (page.i >= page.entries.length) {
      pages.delete(f);
      if (page.next) f.cursor = page.next;
      else frames.pop();
      continue;
    }
    const entry = page.entries[page.i++];
    f.last = entry.key;
    if (!entry.key.startsWith(prefix)) continue;
    if (entry.isDir) {
      if (mode === "w") {
        if (startAfter === void 0 || compareKeys(entry.key, startAfter) > 0 || startAfter.startsWith(entry.key)) {
          frames.push({ dir: entry.key });
        }
        continue;
      }
      if (startAfter !== void 0 && compareKeys(entry.key, startAfter) <= 0 && !(startAfter.startsWith(entry.key) && startAfter !== entry.key)) continue;
      items.push({ key: entry.key });
    } else {
      if (startAfter !== void 0 && compareKeys(entry.key, startAfter) <= 0) continue;
      items.push({ key: entry.key, entry });
    }
    if (items.length === maxKeys) snapshot = frames.map((fr) => ({ ...fr }));
    if (items.length > maxKeys) {
      return {
        items: items.slice(0, maxKeys),
        next: { m: mode, p: prefix, f: snapshot.map((fr) => [fr.cursor ?? null, fr.last ?? null]) }
      };
    }
  }
  return { items };
}
async function listLevel(store, dir, cursor) {
  try {
    return await store.list(dir, cursor ? { cursor } : void 0);
  } catch (e) {
    if (isMissing(e)) return { entries: [] };
    throw e;
  }
}
async function getObject(store, key, request, q, r) {
  const isHead = request.method === "HEAD";
  const spec = parseRangeHeader(request.headers.get("Range"));
  try {
    let head = isHead || spec && spec.kind !== "closed" ? await headOf(store, key) : void 0;
    let range;
    if (spec) {
      if (head) {
        const resolved = resolveRange(spec, head.size);
        if (!resolved) return invalidRange(r, key, head.size, request);
        range = resolved;
      } else if (spec.kind === "closed") {
        range = closedRange(spec);
      }
    }
    let body;
    if (!isHead) {
      try {
        body = await bodyOf(store, key, range);
      } catch (e) {
        if (!range || head || isMissing(e)) throw e;
        head = await headOf(store, key);
        const resolved = resolveRange(spec, head.size);
        if (!resolved) return invalidRange(r, key, head.size, request);
        range = resolved;
        body = await bodyOf(store, key, range);
      }
      if (range && body.totalSize === void 0) {
        head ??= await headOf(store, key);
        body.totalSize = head.size;
      }
    }
    const totalSize = body?.totalSize ?? head.size;
    if (range && range.offset >= totalSize) {
      await cancel(body?.body);
      return invalidRange(r, key, totalSize, request);
    }
    const meta = { ...body?.meta ?? {}, ...stripUndefined(head ?? {}) };
    const lastModified = isoOrEpoch(meta.lastModified);
    const etag = quoteEtag(meta.etag ?? derivedEtag(key, totalSize, lastModified));
    const headers = r.headers({
      "Accept-Ranges": "bytes",
      "Content-Type": meta.contentType ?? "application/octet-stream",
      ETag: etag,
      "Last-Modified": new Date(lastModified).toUTCString()
    });
    if (notModified(request, etag, lastModified)) {
      await cancel(body?.body);
      return new Response(null, { status: 304, headers });
    }
    for (const [param, header] of Object.entries(RESPONSE_OVERRIDES)) {
      const v = q.get(param);
      if (v !== null) headers.set(header, v);
    }
    if (range) {
      const length = body ? body.size : range.length;
      headers.set("Content-Range", `bytes ${range.offset}-${range.offset + length - 1}/${totalSize}`);
      headers.set("Content-Length", String(length));
      return new Response(body ? withLength(body.body, length) : null, { status: 206, headers });
    }
    headers.set("Content-Length", String(body ? body.size : totalSize));
    return new Response(body ? withLength(body.body, body.size) : null, { status: 200, headers });
  } catch (e) {
    if (isMissing(e)) return r.error("NoSuchKey", { Key: key });
    return r.error("InternalError", { Key: key }, e instanceof Error ? e.message : String(e));
  }
}
function invalidRange(r, key, size, request) {
  return r.error(
    "InvalidRange",
    { Key: key, RangeRequested: request.headers.get("Range") ?? "", ActualObjectSize: String(size) },
    void 0,
    { "Content-Range": `bytes */${size}` }
  );
}
async function headOf(store, key) {
  if (store.head) return store.head(key);
  const res = await store.get(key, { offset: 0, length: 1 });
  return { size: res.totalSize ?? res.bytes.byteLength, ...metaOf(res) };
}
async function bodyOf(store, key, range) {
  if (store.getStream) {
    const res2 = await store.getStream(key, range);
    return { body: res2.body, size: res2.size, totalSize: res2.totalSize, meta: metaOf(res2) };
  }
  const res = await store.get(key, range);
  const out = { body: res.bytes, size: res.bytes.byteLength, meta: metaOf(res) };
  const totalSize = res.totalSize ?? (range ? void 0 : res.bytes.byteLength);
  if (totalSize !== void 0) out.totalSize = totalSize;
  return out;
}
function metaOf(res) {
  const out = {};
  if (res.contentType) out.contentType = res.contentType;
  if (res.etag) out.etag = res.etag;
  if (res.lastModified) out.lastModified = res.lastModified;
  return out;
}
function stripUndefined(o) {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== void 0));
}
async function cancel(body) {
  if (body instanceof ReadableStream) await body.cancel().catch(() => {
  });
}
function notModified(request, etag, lastModified) {
  const inm = request.headers.get("If-None-Match");
  if (inm !== null) {
    return inm.split(",").some((t) => {
      const tag = t.trim().replace(/^W\//, "");
      return tag === "*" || tag === etag;
    });
  }
  const ims = request.headers.get("If-Modified-Since");
  if (ims !== null) {
    const since = Date.parse(ims);
    if (!isNaN(since)) return Math.floor(Date.parse(lastModified) / 1e3) <= Math.floor(since / 1e3);
  }
  return false;
}
function isoOrEpoch(lastModified) {
  if (!lastModified) return EPOCH;
  const t = Date.parse(lastModified);
  return isNaN(t) ? EPOCH : new Date(t).toISOString();
}
function quoteEtag(etag) {
  return etag.startsWith('"') ? etag : `"${etag}"`;
}
function derivedEtag(key, size, lastModified) {
  const s = `${key}\0${size}\0${Math.floor(Date.parse(lastModified) / 1e3)}`;
  return `${fnv1a(s, 2166136261)}${fnv1a(s, 16777619)}-1`;
}
function fnv1a(s, seed) {
  let h = seed >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

// src/server/index.ts
function createHandlers(store, opts = {}) {
  const base = (opts.basePath ?? "").replace(/\/+$/, "");
  const cors = opts.corsOrigin === void 0 ? "*" : opts.corsOrigin;
  const corsHeaders = cors ? {
    "Access-Control-Allow-Origin": cors,
    // `Content-Range` is NOT CORS-safelisted: without exposing it,
    // browser clients can't read the total size off a 206 — the
    // `HttpStore` → `asyncBufferFromStore` chain then falls back to
    // `bytes.byteLength` of a 1-byte probe and hyparquet trips
    // `RangeError: Offset is outside the bounds of the DataView`.
    "Access-Control-Expose-Headers": "Content-Range, Content-Length, Content-Type, Content-Disposition, ETag, Last-Modified"
  } : {};
  return {
    async handle(request) {
      const url = new URL(request.url);
      const path = url.pathname.startsWith(base) ? url.pathname.slice(base.length) : null;
      if (path == null) return null;
      if (path === "/list") {
        const prefix = url.searchParams.get("prefix") ?? "";
        const cursor = url.searchParams.get("cursor") ?? void 0;
        const limitStr = url.searchParams.get("limit");
        const limit = limitStr ? parseInt(limitStr, 10) : void 0;
        try {
          const opts2 = cursor !== void 0 || limit !== void 0 ? { cursor, limit } : void 0;
          const result = await store.list(prefix, opts2);
          return jsonResponse(result, 200, corsHeaders);
        } catch (e) {
          return errorResponse(e, corsHeaders);
        }
      }
      if (path === "/presign") {
        if (typeof store.getDownloadUrl !== "function") {
          return jsonResponse({ error: "presign not supported by this store" }, 404, corsHeaders);
        }
        const p = url.searchParams.get("path");
        if (!p) return jsonResponse({ error: "path required" }, 400, corsHeaders);
        const expStr = url.searchParams.get("expires");
        const opts2 = expStr ? { expiresIn: parseInt(expStr, 10) } : void 0;
        try {
          const signed = await store.getDownloadUrl(p, opts2);
          return jsonResponse({ url: signed }, 200, corsHeaders);
        } catch (e) {
          return errorResponse(e, corsHeaders);
        }
      }
      if (path === "/get") {
        const p = url.searchParams.get("path");
        if (!p) return jsonResponse({ error: "path required" }, 400, corsHeaders);
        try {
          if (request.method === "HEAD") {
            const head = await headOf2(store, p);
            const headers2 = new Headers(corsHeaders);
            setMeta(headers2, head);
            headers2.set("Content-Length", String(head.size));
            headers2.set("Accept-Ranges", "bytes");
            return new Response(null, { status: 200, headers: headers2 });
          }
          const spec = parseRangeHeader(request.headers.get("Range"));
          let range = spec?.kind === "closed" ? closedRange(spec) : void 0;
          if (spec && spec.kind !== "closed") {
            const size = (await headOf2(store, p)).size;
            const resolved = resolveRange(spec, size);
            if (!resolved) {
              return jsonResponse({ error: `range not satisfiable: ${request.headers.get("Range")}` }, 416, { ...corsHeaders, "Content-Range": `bytes */${size}` });
            }
            range = resolved;
          }
          const result = store.getStream ? await store.getStream(p, range) : await store.get(p, range).then((r) => ({ ...r, body: r.bytes, size: r.bytes.byteLength }));
          const headers = new Headers(corsHeaders);
          setMeta(headers, result);
          headers.set("Content-Length", String(result.size));
          headers.set("Accept-Ranges", "bytes");
          const basename = p.split("/").pop() || p;
          const disposition = url.searchParams.get("inline") === "1" ? "inline" : "attachment";
          headers.set("Content-Disposition", `${disposition}; filename="${basename.replace(/"/g, '\\"')}"`);
          if (range && result.totalSize != null) {
            headers.set("Content-Range", `bytes ${range.offset}-${range.offset + result.size - 1}/${result.totalSize}`);
            return new Response(withLength(result.body, result.size), { status: 206, headers });
          }
          return new Response(withLength(result.body, result.size), { status: 200, headers });
        } catch (e) {
          return errorResponse(e, corsHeaders);
        }
      }
      return null;
    }
  };
}
function jsonResponse(body, status, extra) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...extra }
  });
}
function errorResponse(e, extra) {
  if (e instanceof Error && e.name === "NotFoundError") {
    return jsonResponse({ error: e.message }, 404, extra);
  }
  if (e instanceof Error && e.name === "ForbiddenPathError") {
    return jsonResponse({ error: e.message }, 404, extra);
  }
  const msg = e instanceof Error ? e.message : String(e);
  return jsonResponse({ error: msg }, 500, extra);
}
async function headOf2(store, path) {
  if (store.head) return store.head(path);
  const probe = await store.get(path, { offset: 0, length: 1 });
  const out = { size: probe.totalSize ?? probe.bytes.byteLength };
  if (probe.contentType) out.contentType = probe.contentType;
  if (probe.etag) out.etag = probe.etag;
  if (probe.lastModified) out.lastModified = probe.lastModified;
  return out;
}
function setMeta(headers, meta) {
  if (meta.contentType) headers.set("Content-Type", meta.contentType);
  if (meta.etag) headers.set("ETag", meta.etag.startsWith('"') ? meta.etag : `"${meta.etag}"`);
  if (meta.lastModified) {
    const t = Date.parse(meta.lastModified);
    if (!isNaN(t)) headers.set("Last-Modified", new Date(t).toUTCString());
  }
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  createHandlers,
  createS3Handlers
});
//# sourceMappingURL=index.cjs.map