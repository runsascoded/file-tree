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

// src/url-state/index.ts
var url_state_exports = {};
__export(url_state_exports, {
  FILE_TREE_PARAMS: () => FILE_TREE_PARAMS,
  OWNER: () => OWNER,
  makeUrlPersistedState: () => makeUrlPersistedState,
  useUrlPersistedState: () => useUrlPersistedState
});
module.exports = __toCommonJS(url_state_exports);
var import_react = require("react");
var import_use_prms = require("use-prms");
var OWNER = "file-tree";
var FILE_TREE_PARAMS = {
  view: {
    label: "View",
    description: "A folder's layout, or a file's table/text view",
    values: { list: "List", tree: "Treemap", split: "List + treemap", diff: "Compare", table: "Table", text: "Text" }
  },
  open: { label: "Expanded rows", description: "Listing rows showing their previews, by file name" },
  q: { label: "Filter", description: "Filter text for the listing or table" },
  hide: { label: "Hidden columns", description: "Comma-separated column names" },
  sort: { label: "Sort", description: "Column to sort by; a leading `-` sorts descending" },
  page: { label: "Page", description: "Page of a table, or of a PDF" },
  rows: { label: "Rows per page", description: "Rows on each page of a table" },
  table: { label: "Table", description: "Which SQLite table or view" },
  fold: { label: "Folded groups", description: "Collapsed row groups" },
  depth: { label: "JSON depth", description: "Levels of a JSON tree shown expanded" },
  jq: { label: "jq filter", description: "jq expression applied to a JSON file" },
  cw: { label: "Column widths", description: "Resized column widths" },
  cmp: { label: "Compared snapshots", description: "The two snapshots a folder compares, `from..to`" }
};
var KEYS = Object.keys(FILE_TREE_PARAMS);
var isFileTreeKey = (k) => k in FILE_TREE_PARAMS;
function codesCodec(codes) {
  const back = Object.fromEntries(Object.entries(codes).map(([v, c]) => [c, v]));
  return { encode: (v) => codes[v] ?? v, decode: (c) => back[c] ?? c };
}
function checkKeys(keys, aliases) {
  const owner = /* @__PURE__ */ new Map();
  for (const k of KEYS) {
    const url = keys[k] ?? k;
    const prev = owner.get(url);
    if (prev) throw new Error(`url-state: \`${prev}\` and \`${k}\` both map to \`?${url}=\``);
    owner.set(url, k);
  }
  if (!aliases) return;
  for (const k of KEYS) {
    const url = keys[k];
    if (url === void 0 || url === k) continue;
    const other = owner.get(k);
    if (other) throw new Error(`url-state: \`${k}\` is renamed to \`?${url}=\`, but \`${other}\` now uses \`?${k}=\`; drop \`aliases\``);
  }
}
function describeKey(key, codec) {
  const { label, description, values } = FILE_TREE_PARAMS[key];
  return {
    label,
    description,
    ...values ? { values: Object.fromEntries(Object.entries(values).map(([v, l]) => [codec ? codec.encode(v) : v, l])) } : {}
  };
}
function makeUrlPersistedState({ keys = {}, codes = {}, codecs = {}, aliases = false } = {}) {
  checkKeys(keys, aliases);
  const codecOf = (k) => codecs[k] ?? (codes[k] ? codesCodec(codes[k]) : void 0);
  const urlKey = (k) => keys[k] ?? k;
  const params = (values) => {
    const out = new URLSearchParams();
    for (const [k, v] of Object.entries(values)) {
      if (v === void 0) continue;
      const codec = codecOf(k);
      out.set(urlKey(k), typeof v === "string" && codec ? codec.encode(v) : String(v));
    }
    return out;
  };
  const catalogue = Object.fromEntries(KEYS.map((k) => [urlKey(k), describeKey(k, codecOf(k))]));
  let holders = 0;
  let undeclare;
  const declare = () => {
    if (holders++ === 0) undeclare = (0, import_use_prms.describeParams)(catalogue, { owner: OWNER });
    let released = false;
    return () => {
      if (released) return;
      released = true;
      if (--holders === 0) {
        undeclare?.();
        undeclare = void 0;
      }
    };
  };
  const hook = (key, defaultValue) => {
    const ft = isFileTreeKey(key) ? key : void 0;
    const url = ft && keys[ft] || key;
    const codec = ft ? codecOf(ft) : void 0;
    const describe = ft ? describeKey(ft, codec) : void 0;
    const opts = describe ? { describe, owner: OWNER } : {};
    (0, import_react.useEffect)(() => ft ? declare() : void 0, [ft]);
    if (ft && aliases && url !== key) {
      const dec2 = decoder(defaultValue, codec);
      const canonical = {
        encode: (v) => v === void 0 || v === defaultValue ? void 0 : encoder(defaultValue, codec)(v),
        decode: (e) => e === void 0 ? void 0 : dec2(e)
      };
      const [value, setValue] = (0, import_use_prms.useUrlAlias)({
        keys: [url, key],
        params: { [url]: canonical, [key]: canonical },
        merge: (vals) => vals[url] ?? vals[key],
        ...opts
      });
      return [value ?? defaultValue, setValue];
    }
    if (!codec) {
      const param2 = typeof defaultValue === "number" ? (0, import_use_prms.intParam)(defaultValue) : (0, import_use_prms.defStringParam)(defaultValue);
      return (0, import_use_prms.useUrlState)(url, param2, opts);
    }
    const dec = decoder(defaultValue, codec);
    const param = {
      encode: (v) => v === defaultValue ? void 0 : encoder(defaultValue, codec)(v),
      decode: (e) => e === void 0 ? defaultValue : dec(e) ?? defaultValue
    };
    return (0, import_use_prms.useUrlState)(url, param, opts);
  };
  return Object.assign(hook, { urlKey, params, declare });
}
function encoder(def, codec) {
  return typeof def === "number" ? (v) => String(v) : (v) => codec ? codec.encode(v) : v;
}
function decoder(def, codec) {
  if (typeof def === "number") {
    return (e) => {
      const n = parseInt(e, 10);
      return Number.isFinite(n) ? n : void 0;
    };
  }
  return (e) => codec ? codec.decode(e) : e;
}
var useUrlPersistedState = makeUrlPersistedState();
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  FILE_TREE_PARAMS,
  OWNER,
  makeUrlPersistedState,
  useUrlPersistedState
});
//# sourceMappingURL=index.cjs.map