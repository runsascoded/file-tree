import { cloneElement, createContext, useContext, type ComponentType, type Context, type ReactElement, type ReactNode } from 'react'

/** What file-tree hands an app's tooltip component, for each of its
 *  controls that has one (the listing's preview toggle, a table's sort and
 *  column-resize handles, the PDF toolbar, …). */
export interface TooltipProps {
  /** The tooltip's text. */
  content: string
  /** The control it describes: one DOM element. Attach the tooltip's ref
   *  and hover/focus handlers to it, keeping its own: some have an
   *  `onClick` (with floating-ui, `getReferenceProps(children.props)`). */
  children: ReactElement
}

/** An app's tooltip, e.g. a floating-ui one. file-tree doesn't depend on a
 *  tooltip library; without one its controls use the browser's `title`. */
export type TooltipComponent = ComponentType<TooltipProps>

// One context for every copy of this module. Each subpath bundle
// (`/react`, `/renderers/parquet`, …) inlines its own (`splitting: false`),
// and a `<FileTree>` from one has to reach viewers from the others.
const KEY = Symbol.for('@rdub/file-tree/TooltipContext')
const registry = globalThis as unknown as Record<symbol, Context<TooltipComponent | undefined> | undefined>
const TooltipContext = registry[KEY] ??= createContext<TooltipComponent | undefined>(undefined)

/** Sets the tooltip for file-tree's controls below it. `<FileTree
 *  tooltipRenderer>` does this; wrap an app in it to also cover viewers
 *  used on their own. `value` undefined keeps any outer provider's. */
export function TooltipProvider({ value, children }: { value: TooltipComponent | undefined; children: ReactNode }) {
  const outer = useContext(TooltipContext)
  return <TooltipContext.Provider value={value ?? outer}>{children}</TooltipContext.Provider>
}

/** `children` with a tooltip saying `content`: the app's (see
 *  {@link TooltipProvider}), or else the browser's `title`. No `content`,
 *  no tooltip. */
export function Tip({ content, children }: { content: string | undefined; children: ReactElement<{ title?: string }> }) {
  const Tooltip = useContext(TooltipContext)
  if (!content) return children
  return Tooltip ? <Tooltip content={content}>{children}</Tooltip> : cloneElement(children, { title: content })
}
