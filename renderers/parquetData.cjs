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

// src/renderers/parquetData.ts
var parquetData_exports = {};
__export(parquetData_exports, {
  NUMERIC_TYPES: () => NUMERIC_TYPES,
  RG_CACHE_SIZE: () => RG_CACHE_SIZE,
  coarseKind: () => coarseKind,
  columnMagnitude: () => columnMagnitude,
  constantColumns: () => constantColumns,
  defaultCompressors: () => defaultCompressors,
  indexFirst: () => indexFirst,
  isSortedBy: () => isSortedBy,
  pandasIndexColumns: () => pandasIndexColumns,
  parsePredicate: () => parsePredicate,
  pruneRowGroups: () => pruneRowGroups,
  readParquetRows: () => readParquetRows,
  rowGroupMatches: () => rowGroupMatches,
  useAllRows: () => useAllRows,
  useParquetMeta: () => useParquetMeta,
  useRowGroup: () => useRowGroup,
  withDefaultCompressors: () => withDefaultCompressors
});
module.exports = __toCommonJS(parquetData_exports);
var import_react = require("react");
var import_hyparquet = require("hyparquet");

// src/renderers/parquetCompressors.ts
var import_fzstd = require("fzstd");
var defaultCompressors = {
  ZSTD: (input, outputLength) => (0, import_fzstd.decompress)(input, new Uint8Array(outputLength))
};
function withDefaultCompressors(compressors) {
  return compressors ? { ...defaultCompressors, ...compressors } : defaultCompressors;
}

// src/react/asyncBuffer.ts
async function asyncBufferFromStore(store, path) {
  let byteLength;
  if (store.head) {
    try {
      const { size } = await store.head(path);
      if (size > 0) byteLength = size;
    } catch {
    }
  }
  if (byteLength === void 0 && typeof store.getUrl === "function") {
    try {
      const r = await fetch(store.getUrl(path), { method: "HEAD" });
      if (r.ok) {
        const cl = parseInt(r.headers.get("Content-Length") ?? "", 10);
        if (Number.isFinite(cl) && cl > 0) byteLength = cl;
      }
    } catch {
    }
  }
  if (byteLength === void 0) {
    const head = await store.get(path, { offset: 0, length: 1 });
    byteLength = head.totalSize ?? head.bytes.byteLength;
  }
  return bufferOfSize(store, path, byteLength);
}
function bufferOfSize(store, path, byteLength) {
  return {
    byteLength,
    async slice(start, end) {
      const e = end ?? byteLength;
      const length = e - start;
      if (length <= 0) return new ArrayBuffer(0);
      const r = await store.get(path, { offset: start, length });
      return r.bytes.buffer.slice(
        r.bytes.byteOffset,
        r.bytes.byteOffset + r.bytes.byteLength
      );
    }
  };
}

// src/renderers/parquetData.ts
var NUMERIC_TYPES = /* @__PURE__ */ new Set(["INT32", "INT64", "INT96", "FLOAT", "DOUBLE"]);
var RG_CACHE_SIZE = 4;
function pandasIndexColumns(keyValueMetadata) {
  const text = keyValueMetadata?.find((kv) => kv.key === "pandas")?.value;
  if (!text) return [];
  let md;
  try {
    md = JSON.parse(text);
  } catch {
    return [];
  }
  const cols = md?.index_columns;
  return Array.isArray(cols) ? cols.filter((c) => typeof c === "string") : [];
}
function indexFirst(meta) {
  const index = meta.indexColumns.map((n) => meta.schema.find((c) => c.name === n));
  return [...index, ...meta.schema.filter((c) => !meta.indexColumns.includes(c.name))];
}
function columnMagnitude(meta, column) {
  let max;
  for (const rg of meta.rowGroups) {
    const st = rg.stats.get(column);
    for (const v of [st?.min, st?.max]) {
      if (typeof v !== "number" && typeof v !== "bigint") return void 0;
      max = Math.max(max ?? 0, Math.abs(Number(v)));
    }
  }
  return max;
}
function coarseKind(physicalType) {
  if (NUMERIC_TYPES.has(physicalType)) return "number";
  if (physicalType === "BOOLEAN") return "boolean";
  if (physicalType === "BYTE_ARRAY" || physicalType === "FIXED_LEN_BYTE_ARRAY") return "string";
  return void 0;
}
function useParquetMeta(store, path) {
  const [meta, setMeta] = (0, import_react.useState)(null);
  const [error, setError] = (0, import_react.useState)(null);
  (0, import_react.useEffect)(() => {
    let cancelled = false;
    setMeta(null);
    setError(null);
    (async () => {
      try {
        const file = await asyncBufferFromStore(store, path);
        const md = await (0, import_hyparquet.parquetMetadataAsync)(file);
        if (cancelled) return;
        const schema = (0, import_hyparquet.parquetSchema)(md).children.map((c) => {
          const el = c.element;
          const lt = el.logical_type;
          const physicalType = el.type ? String(el.type) : void 0;
          return {
            name: el.name,
            ...physicalType ? { physicalType, kind: coarseKind(physicalType) } : {},
            ...lt ? { logicalType: lt.type } : {},
            ...lt && "unit" in lt ? { timeUnit: lt.unit } : {},
            ...el.converted_type ? { convertedType: String(el.converted_type) } : {}
          };
        });
        const rowGroups = [];
        let cum = 0;
        md.row_groups.forEach((rg, i) => {
          const numRows = Number(rg.num_rows);
          const stats = /* @__PURE__ */ new Map();
          for (const chunk of rg.columns) {
            const cm = chunk.meta_data;
            const s = cm?.statistics;
            if (!cm || !s) continue;
            const min = s.min_value ?? s.min;
            const max = s.max_value ?? s.max;
            const nullCount = s.null_count != null ? Number(s.null_count) : void 0;
            if (min === void 0 && max === void 0 && nullCount === void 0) continue;
            stats.set(cm.path_in_schema.join("."), {
              ...min !== void 0 ? { min } : {},
              ...max !== void 0 ? { max } : {},
              ...nullCount !== void 0 ? { nullCount } : {}
            });
          }
          rowGroups.push({
            index: i,
            numRows,
            rowStart: cum,
            rowEnd: cum + numRows,
            uncompressedBytes: Number(rg.total_byte_size),
            compressedBytes: rg.total_compressed_size != null ? Number(rg.total_compressed_size) : null,
            stats,
            sortingColumns: (rg.sorting_columns ?? []).map((sc) => ({
              columnIdx: Number(sc.column_idx),
              descending: !!sc.descending,
              nullsFirst: !!sc.nulls_first
            }))
          });
          cum += numRows;
        });
        const indexColumns = pandasIndexColumns(md.key_value_metadata).filter((n) => schema.some((c) => c.name === n));
        setMeta({ schema, totalRows: Number(md.num_rows), byteSize: file.byteLength, rowGroups, indexColumns });
      } catch (e) {
        if (!cancelled) setError(String(e));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [store, path]);
  return { meta, error };
}
async function readParquetRows(store, path, { rowStart, rowEnd, compressors } = {}) {
  const file = await asyncBufferFromStore(store, path);
  const out = [];
  await (0, import_hyparquet.parquetRead)({
    file,
    ...rowStart != null ? { rowStart } : {},
    ...rowEnd != null ? { rowEnd } : {},
    ...compressors ? { compressors } : {},
    rowFormat: "object",
    onComplete: (data) => {
      if (Array.isArray(data)) for (const r of data) out.push(r);
    }
  });
  return out;
}
function useRowGroup(store, path, meta, index, cacheSize = RG_CACHE_SIZE, compressors) {
  const [rows, setRows] = (0, import_react.useState)(null);
  const [error, setError] = (0, import_react.useState)(null);
  const cache = (0, import_react.useRef)(/* @__PURE__ */ new Map());
  (0, import_react.useEffect)(() => {
    cache.current = /* @__PURE__ */ new Map();
    setRows(null);
    setError(null);
  }, [store, path, compressors]);
  (0, import_react.useEffect)(() => {
    if (!meta || meta.rowGroups.length === 0) return;
    const rgIdx = Math.min(index, meta.rowGroups.length - 1);
    const rg = meta.rowGroups[rgIdx];
    const cached = cache.current.get(rgIdx);
    if (cached) {
      cache.current.delete(rgIdx);
      cache.current.set(rgIdx, cached);
      setRows(cached);
      return;
    }
    let cancelled = false;
    setRows(null);
    (async () => {
      try {
        const out = await readParquetRows(store, path, {
          rowStart: rg.rowStart,
          rowEnd: rg.rowEnd,
          compressors: withDefaultCompressors(compressors)
        });
        if (cancelled) return;
        cache.current.set(rgIdx, out);
        while (cache.current.size > cacheSize) {
          const oldest = cache.current.keys().next().value;
          if (oldest === void 0) break;
          cache.current.delete(oldest);
        }
        setRows(out);
      } catch (e) {
        if (!cancelled) setError(String(e));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [store, path, index, meta, cacheSize, compressors]);
  return { rows, error };
}
function useAllRows(store, path, meta, enabled, compressors) {
  const [rows, setRows] = (0, import_react.useState)(null);
  const [error, setError] = (0, import_react.useState)(null);
  (0, import_react.useEffect)(() => {
    if (!enabled || !meta) {
      setRows(null);
      return;
    }
    let cancelled = false;
    setRows(null);
    setError(null);
    (async () => {
      try {
        const out = await readParquetRows(store, path, { compressors: withDefaultCompressors(compressors) });
        if (!cancelled) setRows(out);
      } catch (e) {
        if (!cancelled) setError(String(e));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [store, path, meta, enabled, compressors]);
  return { rows, error };
}
var PREDICATE_RE = /^\s*([^<>=\s]+)\s*(>=|<=|=|<|>)\s*(.+?)\s*$/;
function parsePredicate(text) {
  const m = PREDICATE_RE.exec(text);
  if (!m) return null;
  return { column: m[1], op: m[2], value: m[3] };
}
function statValue(v) {
  if (v instanceof Uint8Array) {
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(v);
    } catch {
      return void 0;
    }
  }
  return v;
}
function cmp(a, b) {
  const an = Number(a), bn = Number(b);
  if (Number.isFinite(an) && Number.isFinite(bn)) return an - bn;
  return String(a).localeCompare(String(b));
}
function rowGroupMatches(rg, p) {
  const st = rg.stats.get(p.column);
  if (!st) return true;
  const min = statValue(st.min);
  const max = statValue(st.max);
  switch (p.op) {
    case "=":
      return (min === void 0 || cmp(min, p.value) <= 0) && (max === void 0 || cmp(max, p.value) >= 0);
    case ">":
      return max === void 0 || cmp(max, p.value) > 0;
    case ">=":
      return max === void 0 || cmp(max, p.value) >= 0;
    case "<":
      return min === void 0 || cmp(min, p.value) < 0;
    case "<=":
      return min === void 0 || cmp(min, p.value) <= 0;
  }
}
function pruneRowGroups(rowGroups, p) {
  return rowGroups.filter((rg) => rowGroupMatches(rg, p));
}
function isSortedBy(meta, column) {
  const idx = meta.schema.findIndex((c) => c.name === column);
  if (idx < 0 || meta.rowGroups.length === 0) return false;
  return meta.rowGroups.every((rg) => rg.sortingColumns.some((sc) => sc.columnIdx === idx));
}
function constantColumns(meta) {
  const out = /* @__PURE__ */ new Map();
  if (meta.rowGroups.length === 0) return out;
  for (const col of meta.schema) {
    let value;
    let ok = true;
    for (const rg of meta.rowGroups) {
      const st = rg.stats.get(col.name);
      if (!st || st.min === void 0 || st.max === void 0 || (st.nullCount ?? 0) > 0) {
        ok = false;
        break;
      }
      const lo = statValue(st.min);
      if (lo === void 0 || !Object.is(lo, statValue(st.max))) {
        ok = false;
        break;
      }
      if (value === void 0) value = lo;
      else if (!Object.is(value, lo)) {
        ok = false;
        break;
      }
    }
    if (ok && value !== void 0) out.set(col.name, value);
  }
  return out;
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  NUMERIC_TYPES,
  RG_CACHE_SIZE,
  coarseKind,
  columnMagnitude,
  constantColumns,
  defaultCompressors,
  indexFirst,
  isSortedBy,
  pandasIndexColumns,
  parsePredicate,
  pruneRowGroups,
  readParquetRows,
  rowGroupMatches,
  useAllRows,
  useParquetMeta,
  useRowGroup,
  withDefaultCompressors
});
//# sourceMappingURL=parquetData.cjs.map