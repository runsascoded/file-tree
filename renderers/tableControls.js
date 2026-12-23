// src/renderers/tableControls.tsx
import { useCallback, useEffect, useMemo, useRef, useState as useState2 } from "react";

// src/react/persistedState.ts
import { useState } from "react";
var defaultUseState = (_key, defaultValue) => useState(defaultValue);

// src/react/tooltip.tsx
import { cloneElement, createContext, useContext } from "react";
import { jsx } from "react/jsx-runtime";
var KEY = /* @__PURE__ */ Symbol.for("@rdub/file-tree/TooltipContext");
var registry = globalThis;
var TooltipContext = registry[KEY] ??= createContext(void 0);
function Tip({ content, children }) {
  const Tooltip = useContext(TooltipContext);
  if (!content) return children;
  return Tooltip ? /* @__PURE__ */ jsx(Tooltip, { content, children }) : cloneElement(children, { title: content });
}

// src/renderers/tableControls.tsx
import { jsx as jsx2, jsxs } from "react/jsx-runtime";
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
  const hidden = useMemo(
    () => new Set(raw.split(",").map((s) => s.trim()).filter(Boolean)),
    [raw]
  );
  const toggle = useCallback((name) => {
    const next = new Set(hidden);
    next.delete(name) || next.add(name);
    setRaw([...next].join(","));
  }, [hidden, setRaw]);
  const showAll = useCallback(() => setRaw(""), [setRaw]);
  const visible = useMemo(
    () => columns.map((c) => c.name).filter((n) => !hidden.has(n)),
    [columns, hidden]
  );
  return { visible, toggle, showAll, hidden };
}
function ColumnPicker({ columns, vis }) {
  const [open, setOpen] = useState2(false);
  const { visible, toggle, showAll, hidden } = vis;
  return (
    // Note the *host* has to be positioned with a z-index for the panel
    // to paint over the table — see the summary line in `parquet.tsx` /
    // `csv.tsx`. A z-index here can't do it alone: this span is a flex
    // item of that line, so it paints in the line's place in the root
    // stacking order, which is before the table.
    /* @__PURE__ */ jsxs("span", { style: { position: "relative", display: "inline-block" }, children: [
      /* @__PURE__ */ jsx2(Tip, { content: "Show or hide columns", children: /* @__PURE__ */ jsxs("button", { type: "button", onClick: () => setOpen((o) => !o), style: BTN, "aria-expanded": open, children: [
        "columns ",
        visible.length,
        "/",
        columns.length
      ] }) }),
      open && /* @__PURE__ */ jsxs(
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
            columns.map((c) => /* @__PURE__ */ jsxs("label", { style: { display: "block", cursor: "pointer", fontSize: "0.9em" }, children: [
              /* @__PURE__ */ jsx2(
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
            hidden.size > 0 && /* @__PURE__ */ jsx2("button", { type: "button", onClick: showAll, style: { ...BTN, marginTop: "0.4em" }, children: "show all" })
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
  return /* @__PURE__ */ jsxs("span", { style: { display: "inline-flex", alignItems: "center", gap: "0.4em" }, children: [
    /* @__PURE__ */ jsx2(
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
    value.trim() !== "" && count && /* @__PURE__ */ jsxs("span", { style: { opacity: 0.7 }, children: [
      count.shown.toLocaleString(),
      " / ",
      count.total.toLocaleString()
    ] })
  ] });
}
function useStableCallback(fn) {
  const ref = useRef(fn);
  ref.current = fn;
  return useCallback((...args) => ref.current?.(...args), []);
}
function usePageNotify(onPage, ctxRef, deps) {
  const notify = useStableCallback(onPage);
  useEffect(() => {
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
  return /* @__PURE__ */ jsxs("span", { style: { display: "inline-flex", alignItems: "center", gap: "0.3em", opacity: 0.8 }, children: [
    /* @__PURE__ */ jsx2(
      "select",
      {
        "aria-label": "Rows per page",
        value: size,
        onChange: (e) => onChange(Number(e.target.value)),
        style: { ...BTN, fontSize: "inherit", padding: "0 0.2em" },
        children: options.map((n) => /* @__PURE__ */ jsx2("option", { value: n, children: n.toLocaleString() }, n))
      }
    ),
    "per page"
  ] });
}
export {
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
};
//# sourceMappingURL=tableControls.js.map