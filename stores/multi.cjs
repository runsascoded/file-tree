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

// src/stores/multi.ts
var multi_exports = {};
__export(multi_exports, {
  MultiStore: () => MultiStore
});
module.exports = __toCommonJS(multi_exports);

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

// src/types.ts
var NotFoundError = class extends Error {
  constructor(path) {
    super(`not found: ${path}`);
    this.name = "NotFoundError";
  }
};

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
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  MultiStore
});
//# sourceMappingURL=multi.cjs.map