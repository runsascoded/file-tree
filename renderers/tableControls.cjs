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

// src/renderers/tableControls.tsx
var tableControls_exports = {};
__export(tableControls_exports, {
  BTN: () => BTN,
  ColumnPicker: () => ColumnPicker,
  FilterInput: () => FilterInput,
  MAX_PAGE_SIZE: () => MAX_PAGE_SIZE,
  PageSizePicker: () => PageSizePicker,
  filterRows: () => filterRows,
  pageSizeOptions: () => pageSizeOptions,
  useColumnVisibility: () => useColumnVisibility,
  useFilter: () => useFilter,
  usePageNotify: () => usePageNotify,
  usePageSize: () => usePageSize,
  useStableCallback: () => useStableCallback
});
module.exports = __toCommonJS(tableControls_exports);
var import_react3 = require("react");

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

// src/renderers/tableControls.tsx
var import_jsx_runtime2 = require("react/jsx-runtime");
var BTN = {
  font: "inherit",
  fontSize: "0.85em",
  lineHeight: 1.4,
  cursor: "pointer",
  padding: "0.15em 0.5em",
  borderRadius: 3,
  color: "inherit",
  border: "1px solid rgba(127,127,127,0.4)",
  background: "transparent"
};
function useColumnVisibility(columns, usePersistedState, initialHidden = []) {
  const use = usePersistedState ?? defaultUseState;
  const [raw, setRaw] = use("hide", initialHidden.join(","));
  const hidden = (0, import_react3.useMemo)(
    () => new Set(raw.split(",").map((s) => s.trim()).filter(Boolean)),
    [raw]
  );
  const toggle = (0, import_react3.useCallback)((name) => {
    const next = new Set(hidden);
    next.delete(name) || next.add(name);
    setRaw([...next].join(","));
  }, [hidden, setRaw]);
  const showAll = (0, import_react3.useCallback)(() => setRaw(""), [setRaw]);
  const visible = (0, import_react3.useMemo)(
    () => columns.map((c) => c.name).filter((n) => !hidden.has(n)),
    [columns, hidden]
  );
  return { visible, toggle, showAll, hidden };
}
function ColumnPicker({ columns, vis }) {
  const [open, setOpen] = (0, import_react3.useState)(false);
  const { visible, toggle, showAll, hidden } = vis;
  return (
    // Note the *host* has to be positioned with a z-index for the panel
    // to paint over the table — see the summary line in `parquet.tsx` /
    // `csv.tsx`. A z-index here can't do it alone: this span is a flex
    // item of that line, so it paints in the line's place in the root
    // stacking order, which is before the table.
    /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("span", { style: { position: "relative", display: "inline-block" }, children: [
      /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Tip, { content: "Show or hide columns", children: /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("button", { type: "button", onClick: () => setOpen((o) => !o), style: BTN, "aria-expanded": open, children: [
        "columns ",
        visible.length,
        "/",
        columns.length
      ] }) }),
      open && /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(
        "span",
        {
          role: "group",
          "aria-label": "Columns",
          style: {
            position: "absolute",
            top: "100%",
            left: 0,
            zIndex: 5,
            marginTop: "0.25em",
            padding: "0.4em 0.6em",
            borderRadius: 4,
            whiteSpace: "nowrap",
            border: "1px solid rgba(127,127,127,0.4)",
            background: "Canvas",
            boxShadow: "0 2px 8px rgba(0,0,0,0.3)",
            display: "block"
          },
          children: [
            columns.map((c) => /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("label", { style: { display: "block", cursor: "pointer", fontSize: "0.9em" }, children: [
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
                "input",
                {
                  type: "checkbox",
                  checked: !hidden.has(c.name),
                  onChange: () => toggle(c.name)
                }
              ),
              " ",
              c.name
            ] }, c.name)),
            hidden.size > 0 && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("button", { type: "button", onClick: showAll, style: { ...BTN, marginTop: "0.4em" }, children: "show all" })
          ]
        }
      )
    ] })
  );
}
function useFilter(usePersistedState) {
  const use = usePersistedState ?? defaultUseState;
  return use("q", "");
}
function filterRows(rows, q, columns) {
  const needle = q.trim().toLowerCase();
  if (!rows || !needle) return rows;
  return rows.filter((r) => columns.some((c) => {
    const v = r[c];
    return v !== null && v !== void 0 && String(v).toLowerCase().includes(needle);
  }));
}
function FilterInput({ value, onChange, count, placeholder = "filter" }) {
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("span", { style: { display: "inline-flex", alignItems: "center", gap: "0.4em" }, children: [
    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
      "input",
      {
        type: "search",
        value,
        onChange: (e) => onChange(e.target.value),
        placeholder,
        spellCheck: false,
        style: {
          font: "inherit",
          fontSize: "0.9em",
          padding: "0.15em 0.4em",
          borderRadius: 3,
          border: "1px solid rgba(127,127,127,0.4)",
          background: "transparent",
          color: "inherit",
          minWidth: "10em"
        }
      }
    ),
    value.trim() !== "" && count && /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("span", { style: { opacity: 0.7 }, children: [
      count.shown.toLocaleString(),
      " / ",
      count.total.toLocaleString()
    ] })
  ] });
}
function useStableCallback(fn) {
  const ref = (0, import_react3.useRef)(fn);
  ref.current = fn;
  return (0, import_react3.useCallback)((...args) => ref.current?.(...args), []);
}
function usePageNotify(onPage, ctxRef, deps) {
  const notify = useStableCallback(onPage);
  (0, import_react3.useEffect)(() => {
    notify(ctxRef.current);
  }, deps);
}
var MAX_PAGE_SIZE = 1e4;
function usePageSize(usePersistedState, def) {
  const use = usePersistedState ?? defaultUseState;
  const [n, setN] = use("rows", def);
  return [Number.isInteger(n) && n >= 1 && n <= MAX_PAGE_SIZE ? n : def, setN];
}
function pageSizeOptions(sizes, def, size) {
  return [.../* @__PURE__ */ new Set([...sizes, def, size])].sort((a, b) => a - b);
}
function PageSizePicker({ size, options, total, onChange }) {
  if (total !== null && total <= options[0]) return null;
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("span", { style: { display: "inline-flex", alignItems: "center", gap: "0.3em", opacity: 0.8 }, children: [
    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
      "select",
      {
        "aria-label": "Rows per page",
        value: size,
        onChange: (e) => onChange(Number(e.target.value)),
        style: { ...BTN, fontSize: "inherit", padding: "0 0.2em" },
        children: options.map((n) => /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("option", { value: n, children: n.toLocaleString() }, n))
      }
    ),
    "per page"
  ] });
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  BTN,
  ColumnPicker,
  FilterInput,
  MAX_PAGE_SIZE,
  PageSizePicker,
  filterRows,
  pageSizeOptions,
  useColumnVisibility,
  useFilter,
  usePageNotify,
  usePageSize,
  useStableCallback
});
//# sourceMappingURL=tableControls.cjs.map