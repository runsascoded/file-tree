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

// src/renderers/diffTreemap.tsx
var diffTreemap_exports = {};
__export(diffTreemap_exports, {
  DiffMapView: () => DiffMapView,
  diffInput: () => diffInput,
  walkDiff: () => walkDiff
});
module.exports = __toCommonJS(diffTreemap_exports);
var import_react = require("react");
var import_treemap = require("@open-athena/treemap");

// src/react/fmt.ts
function fmtSize(n) {
  if (n === void 0) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}

// src/renderers/treeDiff.ts
var bytes = (n) => n ?? 0;
var entries = (present, nDesc) => present ? nDesc ?? 1 : 0;
function relTo(base, path) {
  return base ? path.slice(base.length + 1) : path;
}
function recRow(n, base) {
  const path = relTo(base, n.path);
  return {
    path,
    uri: n.path,
    depth: path.split("/").length,
    kind: n.kind,
    status: n.status,
    oldSize: bytes(n.sizeA),
    newSize: bytes(n.sizeB),
    delta: bytes(n.sizeB) - bytes(n.sizeA),
    countDelta: entries(n.status !== "removed", n.nDescB) - entries(n.status !== "added", n.nDescA),
    pruned: false
  };
}
var readable = (n) => n.kind === "dir" && (n.status === "changed" || n.status === "touched");
async function walkDiff(source, { a, b, path = "" }, { maxLevels = 48, concurrency = 6, unchangedTop = 24 } = {}) {
  const diff = source.diff?.bind(source);
  if (!diff || !source.capabilities.diff) throw new Error("walkDiff: this source has no diff()");
  const base = path.replace(/^\/+|\/+$/g, "");
  const top = await diff({ a, b, path: base });
  const recRows = [];
  const named = [];
  const unchangedRest = {};
  const queue = [];
  const take = (dir, kids) => {
    const same = [];
    for (const c of kids) {
      if (c.status === "unchanged") {
        same.push(c);
        continue;
      }
      const r = recRow(c, base);
      recRows.push(r);
      if (readable(c)) queue.push(r);
    }
    same.sort((x, y) => bytes(y.sizeB) - bytes(x.sizeB) || x.path.localeCompare(y.path));
    named.push(...same.slice(0, unchangedTop).map((c) => recRow(c, base)));
    const rest = same.slice(unchangedTop);
    if (rest.length) {
      unchangedRest[dir] = {
        count: rest.length,
        size: rest.reduce((s, c) => s + bytes(c.sizeB), 0),
        n_desc: rest.reduce((s, c) => s + entries(true, c.nDescB), 0) - rest.length
      };
    }
  };
  take("", top.children);
  let levels = 1;
  while (queue.length) {
    queue.sort((x, y) => Math.abs(y.delta) - Math.abs(x.delta) || x.path.localeCompare(y.path));
    const room = maxLevels - levels;
    if (room <= 0) {
      for (const r of queue) r.pruned = true;
      break;
    }
    const wave = queue.splice(0, Math.min(concurrency, room));
    const read = await Promise.all(wave.map((r) => diff({ a, b, path: r.uri })));
    levels += wave.length;
    wave.forEach((r, i) => take(r.path, read[i].children));
  }
  const byDepth = (x, y) => x.depth - y.depth || x.path.localeCompare(y.path);
  return {
    node: top.node,
    children: top.children,
    recRows: recRows.sort(byDepth),
    unchangedTop: named.sort(byDepth),
    unchangedRest
  };
}
function diffInput(walk, base, label) {
  const { node } = walk;
  const flatRows = walk.children.map((c) => ({
    path: relTo(base, c.path),
    uri: c.path,
    kind: c.kind,
    status: c.status,
    oldSize: bytes(c.sizeA),
    newSize: bytes(c.sizeB)
  }));
  return {
    uri: label,
    flatRows,
    recRows: walk.recRows,
    unchangedTop: walk.unchangedTop,
    unchangedRest: walk.unchangedRest,
    totalDelta: bytes(node.sizeB) - bytes(node.sizeA),
    oldRootSize: bytes(node.sizeA),
    newRootSize: bytes(node.sizeB),
    oldRootCount: node.nDescA ?? 0,
    newRootCount: node.nDescB ?? 0
  };
}

// src/renderers/diffTreemap.tsx
var import_jsx_runtime = require("react/jsx-runtime");
var fmtCount = (n) => n == null ? "" : n.toLocaleString();
var MAP_CSS = [
  ".ft-diff-map { --dt-accent-bg: rgba(127,127,127,0.3); --dt-border: rgba(127,127,127,0.45); }",
  ".ft-diff-map .dt-diff-map { position: relative; height: var(--ft-diff-map-height, 45vh); }",
  ".ft-diff-map .dt-treemap-bar { flex-wrap: wrap; }",
  ".ft-diff-map .dt-treemap-legend > span { flex-wrap: wrap; row-gap: 4px; }"
].join("\n");
function DiffMapView({ source, a, b, path = "", rootLabel = "root", height = "45vh", onNavigate, walk, className, style }) {
  const base = path.replace(/^\/+|\/+$/g, "");
  const [state, setState] = (0, import_react.useState)({});
  const [attempt, setAttempt] = (0, import_react.useState)(0);
  const [tiling, setTiling] = (0, import_react.useState)("gaps");
  const mapRef = (0, import_react.useRef)(null);
  const walkKey = JSON.stringify(walk ?? {});
  (0, import_react.useEffect)(() => {
    let cancelled = false;
    setState({});
    walkDiff(source, { a, b, path: base }, walk).then(
      (w) => {
        if (!cancelled) setState({ input: diffInput(w, base, base || rootLabel) });
      },
      (e) => {
        if (!cancelled) setState({ error: e instanceof Error ? e : new Error(String(e)) });
      }
    );
    return () => {
      cancelled = true;
    };
  }, [source, a, b, base, rootLabel, walkKey, attempt]);
  const fetchSubtree = (0, import_react.useCallback)(async (n) => {
    const { recRows, unchangedTop, unchangedRest } = await walkDiff(source, { a, b, path: n.uri }, walk);
    return { recRows, unchangedTop, unchangedRest };
  }, [source, a, b, walkKey]);
  const box = { ...style, ["--ft-diff-map-height"]: typeof height === "number" ? `${height}px` : height };
  if (state.error) {
    return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className, style: { ...box, opacity: 0.8 }, children: [
      "Compare unavailable: ",
      state.error.message,
      " ",
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", onClick: () => setAttempt((n) => n + 1), children: "retry" })
    ] });
  }
  if (!state.input) return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className, style: { ...box, opacity: 0.7 }, children: [
    "Comparing #",
    a,
    " \u2192 #",
    b,
    "\u2026"
  ] });
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: ["ft-diff-map", className].filter(Boolean).join(" "), style: box, children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("style", { children: MAP_CSS }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
      import_treemap.DiffTreemap,
      {
        input: state.input,
        recState: "ready",
        onRecRetry: () => setAttempt((n) => n + 1),
        onDrill: (uri) => onNavigate?.(uri),
        fetchSubtree,
        formatSize: (n) => n == null ? "" : fmtSize(n),
        formatCount: fmtCount,
        tiling,
        setTiling,
        mapRef
      }
    )
  ] });
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  DiffMapView,
  diffInput,
  walkDiff
});
//# sourceMappingURL=diffTreemap.cjs.map