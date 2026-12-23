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

// src/stores/index.ts
var stores_exports = {};
__export(stores_exports, {
  GcsStore: () => GcsStore,
  HttpStore: () => HttpStore,
  MockStore: () => MockStore,
  MultiStore: () => MultiStore,
  R2Store: () => R2Store,
  S3Store: () => S3Store
});
module.exports = __toCommonJS(stores_exports);

// src/stores/r2.ts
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

// src/stores/http.ts
function metaOf(res) {
  const out = {};
  const ct = res.headers.get("Content-Type");
  if (ct) out.contentType = ct;
  const etag = res.headers.get("ETag");
  if (etag) out.etag = etag.replace(/^W\//, "").replace(/^"(.*)"$/, "$1");
  const lm = res.headers.get("Last-Modified");
  if (lm) {
    const t = Date.parse(lm);
    if (!isNaN(t)) out.lastModified = new Date(t).toISOString();
  }
  return out;
}
function HttpStore(apiBase, opts = {}) {
  const base = apiBase.replace(/\/+$/, "");
  const f = opts.fetch ?? globalThis.fetch.bind(globalThis);
  const headers = opts.headers ?? {};
  async function fetchGet(path, range) {
    const params = new URLSearchParams({ path });
    const reqHeaders = { ...headers };
    if (range) {
      reqHeaders["Range"] = `bytes=${range.offset}-${range.offset + range.length - 1}`;
    }
    const res = await f(`${base}/get?${params}`, { headers: reqHeaders });
    if (res.status === 404) throw new NotFoundError(path);
    if (!res.ok && res.status !== 206) {
      throw new Error(`get ${path}: ${res.status} ${await res.text()}`);
    }
    return res;
  }
  async function get(path, range) {
    const res = await fetchGet(path, range);
    const bytes = new Uint8Array(await res.arrayBuffer());
    const out = { bytes, ...metaOf(res) };
    const cr = res.headers.get("Content-Range");
    const totalSize = cr ? parseInt(cr.split("/")[1], 10) : res.status === 200 ? bytes.byteLength : void 0;
    if (totalSize != null && Number.isFinite(totalSize)) out.totalSize = totalSize;
    return out;
  }
  return {
    async list(prefix, listOpts = {}) {
      const params = new URLSearchParams({ prefix });
      if (listOpts.cursor) params.set("cursor", listOpts.cursor);
      if (listOpts.limit) params.set("limit", String(listOpts.limit));
      const res = await f(`${base}/list?${params}`, { headers });
      if (res.status === 404) throw new NotFoundError(prefix);
      if (!res.ok) throw new Error(`list ${prefix}: ${res.status} ${await res.text()}`);
      return res.json();
    },
    describe() {
      return opts.describe;
    },
    get,
    /** `HEAD /get`. A proxy that compresses may drop `Content-Length`;
     *  then a 1-byte ranged read gives the size from `Content-Range`. */
    async head(path) {
      const res = await f(`${base}/get?${new URLSearchParams({ path })}`, { method: "HEAD", headers });
      if (res.status === 404) throw new NotFoundError(path);
      if (!res.ok) throw new Error(`head ${path}: ${res.status}`);
      const size = parseInt(res.headers.get("Content-Length") ?? "", 10);
      if (Number.isFinite(size)) return { size, ...metaOf(res) };
      const probe = await get(path, { offset: 0, length: 1 });
      if (probe.totalSize === void 0) throw new Error(`head ${path}: no Content-Length or Content-Range`);
      return { size: probe.totalSize, ...metaOf(res) };
    },
    /** The `/get` body, unbuffered when its length is known; buffered (then
     *  re-streamed) when a proxy dropped `Content-Length`. */
    async getStream(path, range) {
      const res = await fetchGet(path, range);
      const length = parseInt(res.headers.get("Content-Length") ?? "", 10);
      const cr = res.headers.get("Content-Range");
      const fromRange = cr ? parseInt(cr.split("/")[1], 10) : NaN;
      if (res.body && Number.isFinite(length) && (Number.isFinite(fromRange) || res.status === 200)) {
        return { body: res.body, size: length, totalSize: Number.isFinite(fromRange) ? fromRange : length, ...metaOf(res) };
      }
      const bytes = new Uint8Array(await res.arrayBuffer());
      const totalSize = Number.isFinite(fromRange) ? fromRange : res.status === 200 ? bytes.byteLength : void 0;
      if (totalSize === void 0) throw new Error(`getStream ${path}: 206 without Content-Range`);
      return {
        body: new ReadableStream({ start(c) {
          c.enqueue(bytes);
          c.close();
        } }),
        size: bytes.byteLength,
        totalSize,
        ...metaOf(res)
      };
    },
    capabilities: { range: true },
    getUrl(path, urlOpts) {
      return `${base}/get?path=${encodeURIComponent(path)}${urlOpts?.inline ? "&inline=1" : ""}`;
    },
    // Opt-in via `presign: true`. The server only mounts `/presign` when
    // its store implements `getDownloadUrl`, so without the flag we'd be
    // probing an endpoint that doesn't exist — and a failing async URL
    // resolution causes `<FileTree>`'s download icon to render disabled
    // instead of falling back to `getUrl`'s proxying `/get` route.
    ...opts.presign ? {
      async getDownloadUrl(path, dlOpts) {
        const params = new URLSearchParams({ path });
        if (dlOpts?.expiresIn != null) params.set("expires", String(dlOpts.expiresIn));
        const res = await f(`${base}/presign?${params}`, { headers });
        if (!res.ok) {
          throw new Error(`presign ${path}: ${res.status} ${await res.text()}`);
        }
        const body = await res.json();
        if (typeof body.url !== "string") throw new Error(`presign ${path}: malformed response`);
        return body.url;
      }
    } : {}
  };
}

// src/stores/mock.ts
var TEXT = new TextEncoder();
var DEFAULT_PAGE_SIZE = 100;
var DEFAULT_LM = "2026-01-01T00:00:00.000Z";
function toFile(v, defaultLM) {
  if (typeof v === "string") return { bytes: TEXT.encode(v), lastModified: defaultLM };
  if (v instanceof Uint8Array) return { bytes: v, lastModified: defaultLM };
  return { ...v, lastModified: v.lastModified ?? defaultLM };
}
function fileEntry2(key, file) {
  const e = { key, size: file.bytes.byteLength, isDir: false };
  if (file.lastModified) e.lastModified = file.lastModified;
  return e;
}
function slice(file, range) {
  if (!range) return file.bytes;
  const total = file.bytes.byteLength;
  return file.bytes.slice(Math.max(0, range.offset), Math.min(total, range.offset + range.length));
}
function MockStore(input, opts = {}) {
  const pageSize = opts.pageSize ?? DEFAULT_PAGE_SIZE;
  const defaultLM = opts.defaultLastModified === null ? void 0 : opts.defaultLastModified ?? DEFAULT_LM;
  const files = new Map(
    Object.entries(input).map(([k, v]) => [k, toFile(v, defaultLM)])
  );
  return {
    describe: () => opts.describe,
    async list(prefix, listOpts = {}) {
      const p = prefix === "" || prefix.endsWith("/") ? prefix : `${prefix}/`;
      const dirs = /* @__PURE__ */ new Set();
      const fileEntries = [];
      for (const [key, file] of files) {
        if (!key.startsWith(p)) continue;
        const rest = key.slice(p.length);
        if (rest.length === 0) continue;
        const slashIdx = rest.indexOf("/");
        if (slashIdx >= 0) {
          dirs.add(p + rest.slice(0, slashIdx) + "/");
        } else {
          fileEntries.push(fileEntry2(key, file));
        }
      }
      const all = [
        ...Array.from(dirs).map((key) => ({ key, isDir: true })),
        ...fileEntries
      ].sort((a, b) => compareKeys(a.key, b.key));
      const offset = listOpts.cursor ? parseInt(atob(listOpts.cursor), 10) : 0;
      const limit = listOpts.limit ?? pageSize;
      const page = all.slice(offset, offset + limit);
      const nextOffset = offset + page.length;
      const result = {
        entries: [
          ...page.filter((e) => e.isDir),
          ...page.filter((e) => !e.isDir).sort((a, b) => a.key.localeCompare(b.key))
        ]
      };
      if (nextOffset < all.length) result.cursor = btoa(String(nextOffset));
      return result;
    },
    async listAll(prefix, listOpts = {}) {
      const after = maxKey(listOpts.startAfter, listOpts.cursor);
      const keys = Array.from(files.keys()).filter((k) => k.startsWith(prefix) && !k.endsWith("/") && (after === void 0 || compareKeys(k, after) > 0)).sort(compareKeys);
      const limit = listOpts.limit ?? pageSize;
      const entries = keys.slice(0, limit).map((key) => fileEntry2(key, files.get(key)));
      const result = { entries };
      if (keys.length > limit) result.cursor = entries[entries.length - 1].key;
      return result;
    },
    async get(path, range) {
      const file = files.get(path);
      if (!file) throw new NotFoundError(path);
      const out = { bytes: slice(file, range), totalSize: file.bytes.byteLength };
      if (file.contentType) out.contentType = file.contentType;
      if (file.lastModified) out.lastModified = file.lastModified;
      return out;
    },
    async head(path) {
      const file = files.get(path);
      if (!file) throw new NotFoundError(path);
      const out = { size: file.bytes.byteLength };
      if (file.contentType) out.contentType = file.contentType;
      if (file.lastModified) out.lastModified = file.lastModified;
      return out;
    },
    async getStream(path, range) {
      const file = files.get(path);
      if (!file) throw new NotFoundError(path);
      const bytes = slice(file, range);
      const out = {
        body: new ReadableStream({ start(c) {
          c.enqueue(bytes);
          c.close();
        } }),
        size: bytes.byteLength,
        totalSize: file.bytes.byteLength
      };
      if (file.contentType) out.contentType = file.contentType;
      if (file.lastModified) out.lastModified = file.lastModified;
      return out;
    },
    capabilities: { range: true }
  };
}

// src/stores/multi.ts
function MultiStore(children) {
  const names = Object.keys(children);
  for (const n of names) {
    if (n === "" || n.includes("/")) {
      throw new Error(`MultiStore: invalid child name ${JSON.stringify(n)} (must be non-empty, no '/')`);
    }
  }
  const sortedNames = [...names].sort();
  const every = (has) => names.length > 0 && names.every((n) => has(children[n]));
  function split(path) {
    const slashIdx = path.indexOf("/");
    const name = slashIdx < 0 ? path : path.slice(0, slashIdx);
    const child = children[name];
    if (!child) return null;
    const rest = slashIdx < 0 ? "" : path.slice(slashIdx + 1);
    return { name, child, rest };
  }
  return {
    async list(prefix, opts = {}) {
      if (prefix === "" || prefix === "/") {
        return {
          entries: sortedNames.map((name2) => ({ key: `${name2}/`, isDir: true }))
        };
      }
      const split1 = split(prefix.replace(/\/+$/, ""));
      if (!split1) {
        return { entries: [] };
      }
      const { name, child, rest } = split1;
      const childPrefix = rest === "" ? "" : rest.endsWith("/") ? rest : `${rest}/`;
      const r = await child.list(childPrefix, opts);
      const entries = r.entries.map((e) => ({ ...e, key: `${name}/${e.key}` }));
      const out = { entries };
      if (r.cursor) out.cursor = r.cursor;
      return out;
    },
    async get(path, range) {
      const s = split(path);
      if (!s) throw new NotFoundError(path);
      return s.child.get(s.rest, range);
    },
    capabilities: {
      range: every((s) => s.capabilities?.range === true)
    },
    // `listAll`, `head` and `getStream` follow the same all-or-nothing rule
    // as `getUrl` below: a server checks for each once, not per path.
    ...every((s) => typeof s.listAll === "function") ? {
      async listAll(prefix, opts = {}) {
        const slash = prefix.indexOf("/");
        const targets = slash >= 0 ? children[prefix.slice(0, slash)] ? [{ name: prefix.slice(0, slash), rest: prefix.slice(slash + 1) }] : [] : names.filter((n) => `${n}/`.startsWith(prefix)).sort((a, b) => compareKeys(`${a}/`, `${b}/`)).map((name) => ({ name, rest: "" }));
        return concatListAll(
          targets.map(({ name, rest }) => {
            const base = `${name}/`;
            return {
              base,
              async listAll(o) {
                const r = await children[name].listAll(rest, {
                  limit: o.limit,
                  ...o.cursor ? { cursor: o.cursor } : {},
                  ...o.startAfter !== void 0 ? { startAfter: o.startAfter.slice(base.length) } : {}
                });
                const out = { entries: r.entries.map((e) => ({ ...e, key: base + e.key })) };
                if (r.cursor) out.cursor = r.cursor;
                return out;
              }
            };
          }),
          opts,
          1e3
        );
      }
    } : {},
    ...every((s) => typeof s.head === "function") ? {
      async head(path) {
        const s = split(path);
        if (!s) throw new NotFoundError(path);
        return s.child.head(s.rest);
      }
    } : {},
    ...every((s) => typeof s.getStream === "function") ? {
      async getStream(path, range) {
        const s = split(path);
        if (!s) throw new NotFoundError(path);
        return s.child.getStream(s.rest, range);
      }
    } : {},
    // Only expose `getUrl` if *every* child can produce one — that way
    // the UI's "is download supported here?" check is a simple
    // `typeof store.getUrl === 'function'` instead of a per-path probe.
    ...names.length > 0 && names.every((n) => typeof children[n].getUrl === "function") ? {
      getUrl(path, opts) {
        const s = split(path);
        if (!s) throw new Error(`MultiStore.getUrl: no child for ${JSON.stringify(path)}`);
        return s.child.getUrl(s.rest, opts);
      }
    } : {},
    // Same all-or-nothing rule as `getUrl`: only expose if every child
    // can mint a URL on demand. Async-presigning store + binding-only
    // sibling would otherwise have to be a per-path probe at the UI.
    ...names.length > 0 && names.every((n) => typeof children[n].getDownloadUrl === "function") ? {
      async getDownloadUrl(path, opts) {
        const s = split(path);
        if (!s) throw new Error(`MultiStore.getDownloadUrl: no child for ${JSON.stringify(path)}`);
        return s.child.getDownloadUrl(s.rest, opts);
      }
    } : {}
  };
}

// src/stores/s3.ts
var import_aws4fetch2 = require("aws4fetch");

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
function metaOf2(res) {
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
      const out = { bytes, ...metaOf2(res) };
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
      return { body: res.body, size, totalSize, ...metaOf2(res) };
    },
    async head(path) {
      checkPrefix(path, "head path");
      const res = await opts.request(buildUrl(urlOpts, path), { method: "HEAD" });
      if (res.status === 404) throw new NotFoundError(path);
      if (!res.ok) throw new Error(`head ${path}: ${res.status}`);
      const size = parseInt(res.headers.get("Content-Length") ?? "", 10);
      if (!Number.isFinite(size)) throw new Error(`head ${path}: no Content-Length`);
      return { size, ...metaOf2(res) };
    }
  };
}

// src/stores/s3.ts
function S3Store(opts) {
  const region = opts.region ?? "us-east-1";
  const f = opts.fetch ?? globalThis.fetch.bind(globalThis);
  const signer = opts.accessKeyId && opts.secretAccessKey ? new import_aws4fetch2.AwsClient({
    accessKeyId: opts.accessKeyId,
    secretAccessKey: opts.secretAccessKey,
    ...opts.sessionToken ? { sessionToken: opts.sessionToken } : {},
    service: "s3",
    region
  }) : void 0;
  const request = signer ? (url, init) => signer.fetch(url, init) : (url, init) => f(url, init);
  const core = xmlObjectStore({
    bucket: opts.bucket,
    region,
    ...opts.endpoint ? { endpoint: opts.endpoint } : {},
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
    describe: () => `s3://${opts.bucket}` + (opts.prefixes?.length === 1 ? `/${opts.prefixes[0]}` : "/"),
    // Static URL works for unsigned (public) buckets only — signed
    // buckets need SigV4 presigning, surfaced via `getDownloadUrl` below.
    ...signer ? {} : { getUrl: (p) => core.buildUrl(p) },
    // SigV4 presigned download URL, for signed buckets. Browser-side use
    // case: a user pastes their own access keys at `/s3` or `/r2` to
    // browse a private bucket — `<FileTree>` calls this when the user
    // clicks the download icon, getting a short-lived URL the browser
    // GETs directly. Mirrors `R2Store`'s presign path.
    ...opts.accessKeyId && opts.secretAccessKey ? {
      async getDownloadUrl(path, dlOpts) {
        core.checkPrefix(path, "getDownloadUrl path");
        const basename = path.split("/").pop() || path;
        const search = new URLSearchParams({
          "X-Amz-Expires": String(dlOpts?.expiresIn ?? opts.presignExpiresIn ?? 3600),
          "response-content-disposition": `attachment; filename="${basename.replace(/"/g, '\\"')}"`
        });
        const signer2 = new import_aws4fetch2.AwsV4Signer({
          method: "GET",
          url: core.buildUrl(path, search.toString()),
          accessKeyId: opts.accessKeyId,
          secretAccessKey: opts.secretAccessKey,
          ...opts.sessionToken ? { sessionToken: opts.sessionToken } : {},
          service: "s3",
          region,
          signQuery: true
        });
        const signed = await signer2.sign();
        return signed.url.toString();
      }
    } : {}
  };
}

// src/stores/gcs.ts
var import_aws4fetch3 = require("aws4fetch");
var DEFAULT_ENDPOINT = "https://storage.googleapis.com";
var DEFAULT_REGION = "auto";
function GcsStore(opts) {
  const endpoint = opts.endpoint ?? DEFAULT_ENDPOINT;
  const region = opts.region ?? DEFAULT_REGION;
  const f = opts.fetch ?? globalThis.fetch.bind(globalThis);
  const bearer = opts.getToken;
  const hmacSigner = !bearer && opts.accessKeyId && opts.secretAccessKey ? new import_aws4fetch3.AwsClient({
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
        const signer = new import_aws4fetch3.AwsV4Signer({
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
  GcsStore,
  HttpStore,
  MockStore,
  MultiStore,
  R2Store,
  S3Store
});
//# sourceMappingURL=index.cjs.map