"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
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
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/renderers/pdf.tsx
var pdf_exports = {};
__export(pdf_exports, {
  PdfJsViewer: () => PdfJsViewer,
  default: () => pdf_default,
  makePdfViewer: () => makePdfViewer
});
module.exports = __toCommonJS(pdf_exports);
var import_react3 = require("react");

// src/react/parsePath.ts
function basename(key) {
  const trimmed = key.replace(/\/+$/, "");
  const i = trimmed.lastIndexOf("/");
  return i < 0 ? trimmed : trimmed.slice(i + 1);
}

// src/react/persistedState.ts
var import_react = require("react");
var defaultUseState = (_key, defaultValue) => (0, import_react.useState)(defaultValue);

// src/react/tooltip.tsx
var import_react2 = require("react");
var import_jsx_runtime = require("react/jsx-runtime");
var KEY = /* @__PURE__ */ Symbol.for("@rdub/file-tree/TooltipContext");
var registry = globalThis;
var TooltipContext = registry[KEY] ??= (0, import_react2.createContext)(void 0);
function Tip({ content, children }) {
  const Tooltip = (0, import_react2.useContext)(TooltipContext);
  if (!content) return children;
  return Tooltip ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Tooltip, { content, children }) : (0, import_react2.cloneElement)(children, { title: content });
}

// src/react/viewerHeight.ts
var viewerHeight = (otherwise) => `var(--ft-viewer-height, ${otherwise})`;

// src/renderers/pdfPages.ts
var PAGE_GAP = 8;
function pageBoxes(sizes, boxWidth, zoom = 1) {
  let top = PAGE_GAP;
  return sizes.map((size) => {
    const width = Math.max(1, Math.floor(boxWidth * zoom));
    const scale = width / size.width;
    const box = { top, width, height: Math.round(size.height * scale), scale };
    top += box.height + PAGE_GAP;
    return box;
  });
}
function pagesHeight(boxes) {
  const last = boxes[boxes.length - 1];
  return last ? last.top + last.height + PAGE_GAP : 0;
}
function pageTop(boxes, n) {
  return boxes[n - 1].top - PAGE_GAP;
}
function pageInView(boxes, scrollTop, boxHeight) {
  let best = 1;
  let most = 0;
  boxes.forEach(({ top, height }, i) => {
    const visible = Math.min(top + height, scrollTop + boxHeight) - Math.max(top, scrollTop);
    const share = visible / Math.min(height, boxHeight);
    if (share > most + 1e-3) {
      most = share;
      best = i + 1;
    }
  });
  return best;
}
function pagesNear(boxes, scrollTop, boxHeight, margin) {
  let first = 0;
  let last = 0;
  boxes.forEach(({ top, height }, i) => {
    if (top + height < scrollTop - margin || top > scrollTop + boxHeight + margin) return;
    first ||= i + 1;
    last = i + 1;
  });
  return [first, last];
}
function anchorAt(boxes, scrollTop) {
  let i = boxes.findIndex((b) => scrollTop < b.top + b.height);
  if (i < 0) i = boxes.length - 1;
  return { page: i + 1, offset: (scrollTop - pageTop(boxes, i + 1)) / boxes[i].height };
}
function anchorTop(boxes, { page, offset }) {
  return pageTop(boxes, page) + offset * boxes[page - 1].height;
}
function fragmentPage(hash) {
  const m = /^#(?:[^&]*&)*page=(\d+)(?:&|$)/.exec(hash);
  const n = m ? Number(m[1]) : 0;
  return n > 0 ? n : void 0;
}
function isLinkable(url) {
  const scheme = /^[\s\u0000-\u001f]*([^/?#:]*):/.exec(url)?.[1];
  return scheme === void 0 || /^(https?|blob)$/i.test(scheme);
}
function outputScale(width, height, devicePixelRatio2) {
  return Math.min(devicePixelRatio2, Math.sqrt(16777216 / (width * height)));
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

// src/renderers/pdfSource.ts
var RANGE_LOADING = { disableAutoFetch: true, disableStream: true, rangeChunkSize: 65536 };
async function storeDocument({ store, path, fullLoadMaxBytes, Transport, onError }) {
  const whole = async () => ({ data: (await store.get(path)).bytes.slice(), whole: true });
  if (!store.capabilities?.range) return whole();
  const file = await asyncBufferFromStore(store, path);
  if (file.byteLength <= fullLoadMaxBytes) return whole();
  class StoreTransport extends Transport {
    requestDataRange(begin, end) {
      file.slice(begin, end).then((chunk) => this.onDataRange(begin, new Uint8Array(chunk)), onError);
    }
  }
  return { range: new StoreTransport(file.byteLength, null), ...RANGE_LOADING, whole: false };
}

// src/renderers/pdf.tsx
var import_jsx_runtime2 = require("react/jsx-runtime");
var import_meta = {};
var FULL_LOAD_MAX_BYTES = 4 * 1048576;
var MAX_EAGER_TEXT_PAGES = 200;
var ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];
var pdfjsLib;
function loadPdfJs(workerSrc) {
  pdfjsLib ??= import("pdfjs-dist/legacy/build/pdf.mjs").catch((e) => {
    pdfjsLib = void 0;
    throw e;
  });
  return pdfjsLib.then((lib) => {
    const worker = lib.GlobalWorkerOptions;
    if (workerSrc) worker.workerSrc = workerSrc;
    else worker.workerSrc ||= new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import_meta.url).href;
    return lib;
  });
}
var TEXT_LAYER_CSS = `
[data-ft-pdf-text] { position: absolute; inset: 0; overflow: clip; line-height: 1; text-align: initial; letter-spacing: normal; word-spacing: normal; -webkit-text-size-adjust: none; text-size-adjust: none; forced-color-adjust: none; transform-origin: 0 0; --min-font-size: 1; --text-scale-factor: calc(var(--total-scale-factor) * var(--min-font-size)); --min-font-size-inv: calc(1 / var(--min-font-size)); }
[data-ft-pdf-text] :is(span, br) { color: transparent; position: absolute; white-space: pre; cursor: text; transform-origin: 0% 0%; }
[data-ft-pdf-text] > :not(.markedContent), [data-ft-pdf-text] .markedContent span:not(.markedContent) { --font-height: 0; --scale-x: 1; --rotate: 0deg; font-size: calc(var(--text-scale-factor) * var(--font-height)); transform: rotate(var(--rotate)) scaleX(var(--scale-x)) scale(var(--min-font-size-inv)); }
[data-ft-pdf-text] .markedContent { display: contents; }
[data-ft-pdf-text] ::selection { background: rgba(0, 90, 255, 0.3); color: transparent; }
`;
var isCancelled = (e) => e instanceof Error && (e.name === "RenderingCancelledException" || e.name === "AbortException");
function PdfJsViewer(props) {
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(PdfDocument, { ...props }, props.url ?? props.path);
}
function PdfDocument(props) {
  const { usePersistedState, embedded = false, textLayer = true, maxHeight = "80vh" } = props;
  const use = usePersistedState ?? defaultUseState;
  const [urlPage, setUrlPage] = use("page", 1);
  const [initialPage] = (0, import_react3.useState)(() => (embedded || typeof location === "undefined" ? void 0 : fragmentPage(location.hash)) ?? Math.max(1, urlPage));
  const { loaded, sizes, setSize, error } = usePdf(props, initialPage);
  const [box, setBox] = (0, import_react3.useState)(null);
  const { width, height } = useBoxSize(box);
  const [zoom, setZoom] = (0, import_react3.useState)(1);
  const boxes = (0, import_react3.useMemo)(() => width > 0 ? pageBoxes(sizes, width, zoom) : [], [sizes, width, zoom]);
  const [page, setPage] = (0, import_react3.useState)(initialPage);
  const [[first, last], setNear] = (0, import_react3.useState)([0, 0]);
  const [drawn, setDrawn] = (0, import_react3.useState)(false);
  const anchor = (0, import_react3.useRef)({ page: initialPage, offset: 0 });
  const placed = (0, import_react3.useRef)(null);
  const refresh = (0, import_react3.useCallback)(() => {
    if (!box || boxes.length === 0) return;
    const y = box.scrollTop;
    if (placed.current === null || Math.abs(y - placed.current) > 1) {
      placed.current = null;
      anchor.current = anchorAt(boxes, y);
      setPage(pageInView(boxes, y, box.clientHeight));
    }
    const near = pagesNear(boxes, y, box.clientHeight, box.clientHeight);
    setNear((prev) => prev[0] === near[0] && prev[1] === near[1] ? prev : near);
  }, [box, boxes]);
  const place = (0, import_react3.useCallback)(() => {
    if (!box || boxes.length === 0) return;
    if (anchor.current.page > boxes.length) {
      anchor.current = { page: boxes.length, offset: 0 };
      setPage(boxes.length);
    }
    box.scrollTop = anchorTop(boxes, anchor.current);
    placed.current = box.scrollTop;
    refresh();
  }, [box, boxes, refresh]);
  (0, import_react3.useLayoutEffect)(place, [place, height]);
  const goTo = (0, import_react3.useCallback)((n) => {
    const to = Math.min(Math.max(1, n), sizes.length || n);
    anchor.current = { page: to, offset: 0 };
    setPage(to);
    place();
  }, [sizes.length, place]);
  const synced = (0, import_react3.useRef)(urlPage);
  const write = (0, import_react3.useRef)(setUrlPage);
  write.current = setUrlPage;
  const flush = (0, import_react3.useCallback)((n) => {
    if (n === synced.current) return;
    synced.current = n;
    write.current(n);
  }, []);
  (0, import_react3.useEffect)(() => {
    if (!loaded) return;
    const t = setTimeout(() => flush(page), 200);
    return () => clearTimeout(t);
  }, [loaded, page, flush]);
  (0, import_react3.useEffect)(() => {
    if (urlPage === synced.current) return;
    synced.current = urlPage;
    goTo(urlPage);
  }, [urlPage, goTo]);
  const bound = usePersistedState !== void 0;
  (0, import_react3.useEffect)(() => {
    if (embedded) return;
    const read = () => {
      const n = fragmentPage(location.hash);
      if (n === void 0) return;
      if (bound) history.replaceState(history.state, "", location.pathname + location.search);
      goTo(n);
      flush(n);
    };
    if (loaded) read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, [embedded, loaded, bound, goTo, flush]);
  const linkTo = () => {
    if (bound) {
      flush(page);
      return location.href;
    }
    return location.href.replace(/#.*$/, "") + (page > 1 ? `#page=${page}` : "");
  };
  const name = props.url === void 0 ? props.path : basename(new URL(props.url, "http://_").pathname);
  const nativeUrl = props.url ?? props.store.getUrl?.(props.path, { inline: true });
  const native = nativeUrl && isLinkable(nativeUrl) && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Tip, { content: "Open in the browser's own viewer", children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("a", { href: `${nativeUrl}#page=${page}`, target: "_blank", rel: "noreferrer", children: "open \u2197" }) });
  if (error) return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { style: { color: "salmon" }, children: [
    describeError(error),
    " ",
    native
  ] });
  const count = sizes.length;
  const eagerText = textLayer && drawn && loaded !== null && loaded.whole && count <= MAX_EAGER_TEXT_PAGES;
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { children: [
    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("style", { children: TEXT_LAYER_CSS }),
    /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { style: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: "0.4em 1em", margin: "0 0 0.5em", fontSize: "0.9em" }, children: [
      /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("span", { style: GROUP, children: [
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(ToolButton, { label: "Previous page", disabled: !loaded || page <= 1, onClick: () => goTo(page - 1), children: "\u2039" }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("span", { role: "status", style: { fontVariantNumeric: "tabular-nums" }, children: [
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("b", { children: page }),
          " / ",
          count || "\u2026"
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(ToolButton, { label: "Next page", disabled: !loaded || page >= count, onClick: () => goTo(page + 1), children: "\u203A" }),
        !embedded && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(CopyLink, { href: linkTo, disabled: !loaded })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("span", { style: GROUP, children: [
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(ToolButton, { label: "Zoom out", disabled: zoom === ZOOMS[0], onClick: () => setZoom((z) => ZOOMS[ZOOMS.indexOf(z) - 1]), children: "\u2212" }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(ToolButton, { label: "Fit width", disabled: zoom === 1, onClick: () => setZoom(1), children: zoom === 1 ? "fit" : `${zoom * 100}%` }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(ToolButton, { label: "Zoom in", disabled: zoom === ZOOMS[ZOOMS.length - 1], onClick: () => setZoom((z) => ZOOMS[ZOOMS.indexOf(z) + 1]), children: "+" })
      ] }),
      native,
      props.url !== void 0 && isLinkable(props.url) && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("a", { href: props.url, download: name, children: "download" })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(
      "div",
      {
        ref: setBox,
        onScroll: refresh,
        "data-ft-pdf": name,
        style: {
          position: "relative",
          overflow: "auto",
          maxHeight: viewerHeight(maxHeight),
          overflowAnchor: "none",
          scrollbarGutter: "stable",
          border: "1px solid rgba(127,127,127,0.3)",
          borderRadius: 4,
          background: "rgba(127,127,127,0.15)"
        },
        children: [
          !loaded && /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { style: { opacity: 0.6, padding: "1em" }, children: [
            "loading ",
            name,
            "\u2026"
          ] }),
          loaded && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { style: { position: "relative", height: pagesHeight(boxes), width: boxes[0]?.width, margin: "0 auto" }, children: boxes.map((b, i) => {
            const n = i + 1;
            const near = n >= first && n <= last;
            return /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
              PdfPage,
              {
                ...loaded,
                n,
                box: b,
                draw: near,
                text: textLayer && (near || eagerText),
                onSize: setSize,
                onDraw: setDrawn
              },
              n
            );
          }) })
        ]
      }
    )
  ] });
}
function usePdf(props, initialPage) {
  const [loaded, setLoaded] = (0, import_react3.useState)(null);
  const [sizes, setSizes] = (0, import_react3.useState)([]);
  const [error, setError] = (0, import_react3.useState)(null);
  const { store, path, url } = props;
  const options = (0, import_react3.useRef)(props);
  options.current = props;
  (0, import_react3.useEffect)(() => {
    let cancelled = false;
    let task;
    const fail = (e) => {
      if (!cancelled) setError(e);
    };
    setLoaded(null);
    setError(null);
    (async () => {
      const { workerSrc, fullLoadMaxBytes = FULL_LOAD_MAX_BYTES, documentOptions } = options.current;
      const lib = await loadPdfJs(workerSrc);
      const { whole, ...source } = store ? await storeDocument({ store, path, fullLoadMaxBytes, Transport: lib.PDFDataRangeTransport, onError: fail }) : { url, whole: false };
      if (cancelled) return;
      task = lib.getDocument({ ...source, ...documentOptions });
      const doc = await task.promise;
      const size = async (n) => {
        const { width, height } = (await doc.getPage(n)).getViewport({ scale: 1 });
        return { width, height };
      };
      const numbers = Array.from({ length: doc.numPages }, (_, i) => i + 1);
      const assumed = await size(Math.min(initialPage, doc.numPages));
      const known = whole ? await Promise.all(numbers.map(size)) : numbers.map(() => assumed);
      if (cancelled) return;
      setSizes(known);
      setLoaded({ lib, doc, whole });
    })().catch(fail);
    return () => {
      cancelled = true;
      void task?.destroy();
    };
  }, [store, path, url, initialPage]);
  const setSize = (0, import_react3.useCallback)((n, size) => {
    setSizes((prev) => {
      const was = prev[n - 1];
      return was.width === size.width && was.height === size.height ? prev : prev.map((s, i) => i === n - 1 ? size : s);
    });
  }, []);
  return { loaded, sizes, setSize, error };
}
function useBoxSize(box) {
  const [size, setSize] = (0, import_react3.useState)({ width: 0, height: 0 });
  (0, import_react3.useLayoutEffect)(() => {
    if (!box) return;
    const measure = () => setSize((prev) => {
      const next = { width: box.clientWidth, height: box.clientHeight };
      return prev.width === next.width && prev.height === next.height ? prev : next;
    });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(box);
    return () => ro.disconnect();
  }, [box]);
  return size;
}
function PdfPage({ lib, doc, n, box, draw, text, onSize, onDraw }) {
  const canvasHost = (0, import_react3.useRef)(null);
  const textHost = (0, import_react3.useRef)(null);
  const [error, setError] = (0, import_react3.useState)(null);
  const { width, scale } = box;
  (0, import_react3.useEffect)(() => {
    if (!draw) return;
    let cancelled = false;
    let task;
    (async () => {
      const page = await doc.getPage(n);
      const { width: w, height: h } = page.getViewport({ scale: 1 });
      if (cancelled) return;
      onSize(n, { width: w, height: h });
      const at = width / w;
      const ratio = outputScale(width, h * at, devicePixelRatio);
      const viewport = page.getViewport({ scale: at * ratio });
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      Object.assign(canvas.style, { display: "block", width: "100%", height: "100%" });
      task = page.render({ canvas, viewport });
      await task.promise;
      if (cancelled) return;
      release(canvasHost.current);
      canvasHost.current?.replaceChildren(canvas);
      setError(null);
      onDraw(true);
    })().catch((e) => {
      if (!cancelled && !isCancelled(e)) setError(e);
    });
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [doc, n, draw, width, onSize, onDraw]);
  (0, import_react3.useEffect)(() => {
    const host = canvasHost.current;
    if (!draw) return;
    return () => release(host);
  }, [draw]);
  (0, import_react3.useEffect)(() => {
    const host = textHost.current;
    if (!text || !host) return;
    let cancelled = false;
    let layer;
    (async () => {
      const page = await doc.getPage(n);
      if (cancelled) return;
      layer = new lib.TextLayer({ textContentSource: page.streamTextContent(), container: host, viewport: page.getViewport({ scale: 1 }) });
      await layer.render();
    })().catch((e) => {
      if (!cancelled && !isCancelled(e)) setError(e);
    });
    return () => {
      cancelled = true;
      layer?.cancel();
      host.replaceChildren();
    };
  }, [lib, doc, n, text]);
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(
    "div",
    {
      "data-page-number": n,
      "aria-label": `Page ${n}`,
      role: "region",
      style: {
        position: "absolute",
        top: box.top,
        left: 0,
        width,
        height: box.height,
        background: "white",
        // Off-screen pages' text costs no layout or paint, but is still found.
        contentVisibility: "auto",
        "--total-scale-factor": scale,
        "--scale-round-x": "1px",
        "--scale-round-y": "1px"
      },
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { ref: canvasHost, style: { height: "100%" } }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { ref: textHost, "data-ft-pdf-text": "" }),
        error !== null && /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { style: { position: "absolute", inset: "0 0 auto", padding: "1em", color: "firebrick" }, children: [
          "page ",
          n,
          ": ",
          describeError(error)
        ] })
      ]
    }
  );
}
function release(host) {
  for (const c of host?.querySelectorAll("canvas") ?? []) c.width = c.height = 0;
  host?.replaceChildren();
}
function describeError(e) {
  if (e instanceof Error && e.name === "PasswordException") return "This PDF is password-protected.";
  return `error: ${e instanceof Error ? e.message : String(e)}`;
}
var GROUP = { display: "inline-flex", alignItems: "center", gap: "0.4em" };
function ToolButton({ label, ...props }) {
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Tip, { content: label, children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("button", { type: "button", "aria-label": label, style: { minWidth: "2.2em", padding: "0.2em 0.5em" }, ...props }) });
}
function CopyLink({ href, disabled }) {
  const [copied, setCopied] = (0, import_react3.useState)(null);
  (0, import_react3.useEffect)(() => {
    if (copied === null) return;
    const t = setTimeout(() => setCopied(null), 1500);
    return () => clearTimeout(t);
  }, [copied]);
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(ToolButton, { label: "Copy link to this page", disabled, onClick: () => {
    void copy(href()).then(setCopied);
  }, children: copied === null ? "link" : copied ? "copied" : "copy failed" });
}
async function copy(text) {
  if (navigator.clipboard) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
    }
  }
  const el = Object.assign(document.createElement("textarea"), { value: text, readOnly: true });
  Object.assign(el.style, { position: "fixed", opacity: "0" });
  document.body.append(el);
  el.select();
  const ok = document.execCommand("copy");
  el.remove();
  return ok;
}
function makePdfViewer(options) {
  return function BoundPdfViewer(props) {
    return /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(PdfJsViewer, { ...props, ...options });
  };
}
var pdf_default = PdfJsViewer;
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  PdfJsViewer,
  makePdfViewer
});
//# sourceMappingURL=pdf.cjs.map