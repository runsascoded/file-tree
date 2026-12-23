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

// src/stores/gcs.ts
var gcs_exports = {};
__export(gcs_exports, {
  GcsStore: () => GcsStore
});
module.exports = __toCommonJS(gcs_exports);
var import_aws4fetch = require("aws4fetch");

// src/types.ts
var NotFoundError = class extends Error {
  constructor(path) {
    super(`not found: ${path}`);
    this.name = "NotFoundError";
  }
};
var ForbiddenPathError = class extends Error {
  constructor(label, path) {
    super(`${label} ${JSON.stringify(path)} not under an allowed prefix`);
    this.name = "ForbiddenPathError";
  }
};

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
function maxKey(a, b) {
  if (a === void 0) return b;
  if (b === void 0) return a;
  return compareKeys(a, b) >= 0 ? a : b;
}

// src/stores/_listAll.ts
function encodeCursor(key) {
  return `k:${key}`;
}
function decodeCursor(cursor) {
  if (cursor === void 0) return void 0;
  if (!cursor.startsWith("k:")) throw new Error(`listAll: bad cursor ${JSON.stringify(cursor)}`);
  return cursor.slice(2);
}
async function concatListAll(segments, opts, defaultLimit) {
  const after = maxKey(opts.startAfter, decodeCursor(opts.cursor));
  const limit = opts.limit ?? defaultLimit;
  const entries = [];
  let more = false;
  for (let i = 0; i < segments.length; i++) {
    const s = segments[i];
    if (after !== void 0 && compareKeys(s.base, after) < 0 && !after.startsWith(s.base)) continue;
    const startAfter = after !== void 0 && after.startsWith(s.base) ? after : void 0;
    let cursor;
    do {
      const r = await s.listAll({
        limit: limit - entries.length,
        ...startAfter !== void 0 ? { startAfter } : {},
        ...cursor ? { cursor } : {}
      });
      entries.push(...r.entries);
      cursor = r.cursor;
    } while (cursor && entries.length < limit);
    if (entries.length >= limit) {
      more = cursor !== void 0 || i < segments.length - 1;
      break;
    }
  }
  const out = { entries };
  if (more && entries.length) out.cursor = encodeCursor(entries[entries.length - 1].key);
  return out;
}
function roots(prefixes) {
  return prefixes.filter((p) => !prefixes.some((q) => q !== p && p.startsWith(q))).filter((p, i, a) => a.indexOf(p) === i).sort(compareKeys);
}
function scopedListAll(allowed, prefix, opts, defaultLimit, inner) {
  if (!allowed || allowed.length === 0 || allowed.some((a) => prefix.startsWith(a))) {
    return inner(prefix, opts);
  }
  const under = roots(allowed).filter((a) => a.startsWith(prefix));
  if (under.length === 0) return Promise.reject(new ForbiddenPathError("listAll prefix", prefix));
  return concatListAll(under.map((a) => ({ base: a, listAll: (o) => inner(a, o) })), opts, defaultLimit);
}

// src/stores/_xmlObjectStore.ts
function buildUrl(opts, key, search) {
  const trail = search ? `?${search}` : "";
  const safeKey = key.split("/").map(encodeURIComponent).join("/");
  if (opts.endpoint) {
    const base = opts.endpoint.replace(/\/+$/, "");
    return `${base}/${opts.bucket}/${safeKey}${trail}`;
  }
  return `https://${opts.bucket}.s3.${opts.region}.amazonaws.com/${safeKey}${trail}`;
}
function extractAll(xml, tag) {
  const out = [];
  const re = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, "g");
  for (const m of xml.matchAll(re)) out.push(decodeXmlEntities(m[1]));
  return out;
}
function extractFirst(xml, tag) {
  const m = xml.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`));
  return m ? decodeXmlEntities(m[1]) : void 0;
}
function decodeXmlEntities(s) {
  return s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
}
function parseContents(xml) {
  const out = [];
  for (const block of extractAll(xml, "Contents")) {
    const key = extractFirst(block, "Key");
    if (!key) continue;
    const sizeStr = extractFirst(block, "Size") ?? "0";
    const e = { key, size: parseInt(sizeStr, 10), lastModified: extractFirst(block, "LastModified") ?? "", isDir: false };
    const etag = unquoteEtag(extractFirst(block, "ETag"));
    if (etag) e.etag = etag;
    out.push(e);
  }
  return out;
}
function unquoteEtag(etag) {
  if (!etag) return void 0;
  return etag.replace(/^W\//, "").replace(/^"(.*)"$/, "$1");
}
function metaOf(res) {
  const out = {};
  const ct = res.headers.get("Content-Type");
  if (ct) out.contentType = ct;
  const etag = unquoteEtag(res.headers.get("ETag"));
  if (etag) out.etag = etag;
  const lm = res.headers.get("Last-Modified");
  if (lm) {
    const d = new Date(lm);
    if (!isNaN(d.getTime())) out.lastModified = d.toISOString();
  }
  return out;
}
function totalSizeOf(res) {
  const cr = res.headers.get("Content-Range");
  const n = cr ? parseInt(cr.split("/")[1], 10) : res.status === 200 ? parseInt(res.headers.get("Content-Length") ?? "", 10) : NaN;
  return Number.isFinite(n) ? n : void 0;
}
function parseCommonPrefixes(xml) {
  const out = [];
  for (const block of extractAll(xml, "CommonPrefixes")) {
    const prefix = extractFirst(block, "Prefix");
    if (prefix) out.push(prefix);
  }
  return out;
}
function xmlObjectStore(opts) {
  const urlOpts = { bucket: opts.bucket, region: opts.region, endpoint: opts.endpoint };
  const allowedPrefixes = opts.allowedPrefixes;
  const checkPrefix = (path, label) => {
    if (!allowedPrefixes || allowedPrefixes.length === 0) return;
    if (allowedPrefixes.some((p) => path === p || path.startsWith(p))) return;
    throw new ForbiddenPathError(label, path);
  };
  async function fetchObject(path, range) {
    checkPrefix(path, "get path");
    const headers = {};
    if (range) headers["Range"] = `bytes=${range.offset}-${range.offset + range.length - 1}`;
    const res = await opts.request(buildUrl(urlOpts, path), { headers });
    if (res.status === 404) throw new NotFoundError(path);
    if (!res.ok && res.status !== 206) {
      throw new Error(`get ${path}: ${res.status} ${await res.text()}`);
    }
    return res;
  }
  return {
    buildUrl: (key, search) => buildUrl(urlOpts, key, search),
    checkPrefix,
    async list(prefix, listOpts = {}) {
      const p = prefix.endsWith("/") || prefix === "" ? prefix : `${prefix}/`;
      if (p === "" && allowedPrefixes && allowedPrefixes.length > 0 && !allowedPrefixes.some((ap) => ap === "")) {
        const entries2 = allowedPrefixes.map((ap) => ({ key: ap.endsWith("/") ? ap : `${ap}/`, isDir: true })).sort((a, b) => a.key.localeCompare(b.key));
        return { entries: entries2 };
      }
      checkPrefix(p, "list prefix");
      const params = new URLSearchParams({ "list-type": "2", delimiter: "/" });
      if (p) params.set("prefix", p);
      if (listOpts.cursor) params.set("continuation-token", listOpts.cursor);
      params.set("max-keys", String(listOpts.limit ?? 1e3));
      const url = buildUrl(urlOpts, "", params.toString());
      const res = await opts.request(url);
      if (!res.ok) throw new Error(`list ${p}: ${res.status} ${await res.text()}`);
      const xml = await res.text();
      const dirs = parseCommonPrefixes(xml).map((prefix2) => ({ key: prefix2, isDir: true }));
      const files = parseContents(xml).filter((o) => o.key !== p);
      const entries = [...dirs, ...files];
      entries.sort((a, b) => {
        if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
        return a.key.localeCompare(b.key);
      });
      const out = { entries };
      const isTruncated = (extractFirst(xml, "IsTruncated") ?? "false").trim() === "true";
      const nextToken = extractFirst(xml, "NextContinuationToken");
      if (isTruncated && nextToken) out.cursor = nextToken;
      return out;
    },
    async listAll(prefix, listOpts = {}) {
      return scopedListAll(allowedPrefixes, prefix, listOpts, 1e3, async (p, o) => {
        const params = new URLSearchParams({ "list-type": "2" });
        if (p) params.set("prefix", p);
        if (o.cursor) params.set("continuation-token", o.cursor);
        if (o.startAfter !== void 0) params.set("start-after", o.startAfter);
        params.set("max-keys", String(o.limit ?? 1e3));
        const res = await opts.request(buildUrl(urlOpts, "", params.toString()));
        if (!res.ok) throw new Error(`listAll ${p}: ${res.status} ${await res.text()}`);
        const xml = await res.text();
        const out = { entries: parseContents(xml).filter((o2) => !o2.key.endsWith("/")) };
        const isTruncated = (extractFirst(xml, "IsTruncated") ?? "false").trim() === "true";
        const nextToken = extractFirst(xml, "NextContinuationToken");
        if (isTruncated && nextToken) out.cursor = nextToken;
        return out;
      });
    },
    async get(path, range) {
      const res = await fetchObject(path, range);
      const bytes = new Uint8Array(await res.arrayBuffer());
      const out = { bytes, ...metaOf(res) };
      const totalSize = totalSizeOf(res);
      if (totalSize !== void 0) out.totalSize = totalSize;
      return out;
    },
    async getStream(path, range) {
      const res = await fetchObject(path, range);
      const size = parseInt(res.headers.get("Content-Length") ?? "", 10);
      const totalSize = totalSizeOf(res);
      if (!res.body || !Number.isFinite(size) || totalSize === void 0) {
        throw new Error(`getStream ${path}: ${res.status} without Content-Length / Content-Range`);
      }
      return { body: res.body, size, totalSize, ...metaOf(res) };
    },
    async head(path) {
      checkPrefix(path, "head path");
      const res = await opts.request(buildUrl(urlOpts, path), { method: "HEAD" });
      if (res.status === 404) throw new NotFoundError(path);
      if (!res.ok) throw new Error(`head ${path}: ${res.status}`);
      const size = parseInt(res.headers.get("Content-Length") ?? "", 10);
      if (!Number.isFinite(size)) throw new Error(`head ${path}: no Content-Length`);
      return { size, ...metaOf(res) };
    }
  };
}

// src/stores/gcs.ts
var DEFAULT_ENDPOINT = "https://storage.googleapis.com";
var DEFAULT_REGION = "auto";
function GcsStore(opts) {
  const endpoint = opts.endpoint ?? DEFAULT_ENDPOINT;
  const region = opts.region ?? DEFAULT_REGION;
  const f = opts.fetch ?? globalThis.fetch.bind(globalThis);
  const bearer = opts.getToken;
  const hmacSigner = !bearer && opts.accessKeyId && opts.secretAccessKey ? new import_aws4fetch.AwsClient({
    accessKeyId: opts.accessKeyId,
    secretAccessKey: opts.secretAccessKey,
    service: "s3",
    // GCS's S3-compat API accepts SigV4 with `service: s3`
    region
  }) : void 0;
  const request = bearer ? async (url, init) => {
    const token = await bearer();
    const headers = new Headers(init?.headers);
    headers.set("Authorization", `Bearer ${token}`);
    return f(url, { ...init, headers });
  } : hmacSigner ? (url, init) => hmacSigner.fetch(url, init) : (url, init) => f(url, init);
  const core = xmlObjectStore({
    bucket: opts.bucket,
    region,
    endpoint,
    request,
    ...opts.prefixes ? { allowedPrefixes: opts.prefixes } : {}
  });
  return {
    list: core.list,
    listAll: core.listAll,
    get: core.get,
    head: core.head,
    getStream: core.getStream,
    capabilities: { range: true },
    // Names the bucket in the breadcrumb root, which otherwise reads
    // "root" and hides the one thing the page can't otherwise tell you.
    describe: () => `gs://${opts.bucket}` + (opts.prefixes?.length === 1 ? `/${opts.prefixes[0]}` : "/"),
    // Unsigned/public: browser can hit the URL directly. Bearer & HMAC
    // both need per-request auth (bearer can't go in a URL safely;
    // HMAC uses presign via `getDownloadUrl`).
    ...bearer || hmacSigner ? {} : { getUrl: (p) => core.buildUrl(p) },
    // SigV4 presigned download URL — HMAC mode only. GCS honors
    // V4 query signing when the credential scope matches the HMAC key.
    // Bearer mode intentionally omits this: bearer tokens can't be
    // embedded in a signed URL, so the proxy `get` path serves
    // downloads instead.
    ...hmacSigner ? {
      async getDownloadUrl(path, dlOpts) {
        core.checkPrefix(path, "getDownloadUrl path");
        const basename = path.split("/").pop() || path;
        const search = new URLSearchParams({
          "X-Amz-Expires": String(dlOpts?.expiresIn ?? opts.presignExpiresIn ?? 3600),
          "response-content-disposition": `attachment; filename="${basename.replace(/"/g, '\\"')}"`
        });
        const signer = new import_aws4fetch.AwsV4Signer({
          method: "GET",
          url: core.buildUrl(path, search.toString()),
          accessKeyId: opts.accessKeyId,
          secretAccessKey: opts.secretAccessKey,
          service: "s3",
          region,
          signQuery: true
        });
        const signed = await signer.sign();
        return signed.url.toString();
      }
    } : {}
  };
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  GcsStore
});
//# sourceMappingURL=gcs.cjs.map