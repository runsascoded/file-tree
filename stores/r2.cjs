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

// src/stores/r2.ts
var r2_exports = {};
__export(r2_exports, {
  R2Store: () => R2Store
});
module.exports = __toCommonJS(r2_exports);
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

// src/stores/r2.ts
function R2Store(bucket, opts = {}) {
  const allowedPrefixes = opts.prefixes;
  const checkPrefix = (path, label) => {
    if (!allowedPrefixes || allowedPrefixes.length === 0) return;
    if (allowedPrefixes.some((p) => path === p || path.startsWith(p))) return;
    throw new ForbiddenPathError(label, path);
  };
  return {
    describe: () => opts.bucketName ? `r2://${opts.bucketName}` + (opts.prefixes?.length === 1 ? `/${opts.prefixes[0]}` : "/") : void 0,
    async list(prefix, opts2 = {}) {
      const p = prefix.endsWith("/") || prefix === "" ? prefix : `${prefix}/`;
      if (p === "" && allowedPrefixes && allowedPrefixes.length > 0 && !allowedPrefixes.some((ap) => ap === "")) {
        const entries2 = allowedPrefixes.map((ap) => ({ key: ap.endsWith("/") ? ap : `${ap}/`, isDir: true })).sort((a, b) => a.key.localeCompare(b.key));
        return { entries: entries2 };
      }
      checkPrefix(p, "list prefix");
      const result = await bucket.list({
        prefix: p,
        delimiter: "/",
        cursor: opts2.cursor,
        limit: opts2.limit ?? 1e3
      });
      const entries = [];
      for (const dir of result.delimitedPrefixes ?? []) {
        entries.push({ key: dir, isDir: true });
      }
      for (const obj of result.objects ?? []) {
        if (obj.key === p) continue;
        entries.push(fileEntry(obj.key, obj));
      }
      entries.sort((a, b) => {
        if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
        return a.key.localeCompare(b.key);
      });
      const out = { entries };
      if (result.truncated && result.cursor) out.cursor = result.cursor;
      return out;
    },
    async listAll(prefix, opts2 = {}) {
      return scopedListAll(allowedPrefixes, prefix, opts2, 1e3, async (p, o) => {
        const result = await bucket.list({
          prefix: p,
          limit: o.limit ?? 1e3,
          ...o.cursor ? { cursor: o.cursor } : {},
          ...o.startAfter !== void 0 ? { startAfter: o.startAfter } : {}
        });
        const entries = (result.objects ?? []).filter((obj) => !obj.key.endsWith("/")).map((obj) => fileEntry(obj.key, obj));
        const out = { entries };
        if (result.truncated && result.cursor) out.cursor = result.cursor;
        return out;
      });
    },
    async get(path, range) {
      checkPrefix(path, "get path");
      const obj = await bucket.get(path, range ? { range: { offset: range.offset, length: range.length } } : void 0);
      if (!obj) throw new NotFoundError(path);
      const bytes = new Uint8Array(await obj.arrayBuffer());
      return { bytes, totalSize: obj.size, ...meta(obj) };
    },
    async getStream(path, range) {
      checkPrefix(path, "get path");
      const obj = await bucket.get(path, range ? { range: { offset: range.offset, length: range.length } } : void 0);
      if (!obj) throw new NotFoundError(path);
      const size = range ? Math.max(0, Math.min(range.length, obj.size - range.offset)) : obj.size;
      return { body: obj.body, size, totalSize: obj.size, ...meta(obj) };
    },
    ...bucket.head ? {
      async head(path) {
        checkPrefix(path, "head path");
        const obj = await bucket.head(path);
        if (!obj) throw new NotFoundError(path);
        return { size: obj.size, ...meta(obj) };
      }
    } : {},
    capabilities: { range: true },
    ...opts.publicBaseUrl ? {
      getUrl(path) {
        const base = opts.publicBaseUrl.replace(/\/+$/, "");
        const safeKey = path.split("/").map(encodeURIComponent).join("/");
        return `${base}/${safeKey}`;
      }
    } : {},
    ...opts.presign ? {
      async getDownloadUrl(path, dlOpts) {
        checkPrefix(path, "getDownloadUrl path");
        return presignR2Url(opts.presign, path, dlOpts?.expiresIn);
      }
    } : {}
  };
}
function fileEntry(key, obj) {
  const e = { key, size: obj.size, isDir: false };
  if (obj.uploaded) e.lastModified = obj.uploaded.toISOString();
  if (obj.etag) e.etag = obj.etag;
  return e;
}
function meta(obj) {
  const out = {};
  if (obj.httpMetadata?.contentType) out.contentType = obj.httpMetadata.contentType;
  if (obj.etag) out.etag = obj.etag;
  if (obj.uploaded) out.lastModified = obj.uploaded.toISOString();
  return out;
}
async function presignR2Url(presign, path, expiresIn) {
  const endpoint = presign.endpoint.replace(/\/+$/, "");
  const safeKey = path.split("/").map(encodeURIComponent).join("/");
  const basename = path.split("/").pop() || path;
  const search = new URLSearchParams({
    "X-Amz-Expires": String(expiresIn ?? presign.expiresIn ?? 3600),
    "response-content-disposition": `attachment; filename="${basename.replace(/"/g, '\\"')}"`
  });
  const url = `${endpoint}/${presign.bucket}/${safeKey}?${search}`;
  const signer = new import_aws4fetch.AwsV4Signer({
    method: "GET",
    url,
    accessKeyId: presign.accessKeyId,
    secretAccessKey: presign.secretAccessKey,
    service: "s3",
    region: presign.region ?? "auto",
    signQuery: true
  });
  const signed = await signer.sign();
  return signed.url.toString();
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  R2Store
});
//# sourceMappingURL=r2.cjs.map