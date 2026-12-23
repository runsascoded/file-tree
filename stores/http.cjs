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

// src/stores/http.ts
var http_exports = {};
__export(http_exports, {
  HttpStore: () => HttpStore
});
module.exports = __toCommonJS(http_exports);

// src/types.ts
var NotFoundError = class extends Error {
  constructor(path) {
    super(`not found: ${path}`);
    this.name = "NotFoundError";
  }
};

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
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  HttpStore
});
//# sourceMappingURL=http.cjs.map