/** `Tip` / `TooltipProvider`: an app's tooltip wraps file-tree's controls,
 *  or they fall back to the browser's `title`. Rendered with
 *  `react-dom/server`, as in `pdf-viewer.test.ts`. */
import { createElement as h, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, test, vi } from 'vitest'
import { Tip, TooltipProvider, type TooltipProps } from '../src/react/tooltip'
import { ColumnResizeHandle, type ColumnWidths } from '../src/renderers/columnResize'
import { PathNote } from '../src/renderers/tableBody'

/** Stands in for an app's floating-ui tooltip: marks what it wraps. */
const AppTip = ({ content, children }: TooltipProps) => h('span', { 'data-tip': content }, children)
const OtherTip = ({ content, children }: TooltipProps) => h('i', { 'data-other': content }, children)

const render = (node: ReactNode) => renderToStaticMarkup(h('div', null, node))
const button = h('button', { type: 'button' }, '▸')

test('without a provider, the control gets a native title', () => {
  expect(render(h(Tip, { content: 'Preview' }, button))).toBe(
    '<div><button type="button" title="Preview">▸</button></div>',
  )
})

test("with a provider, the app's tooltip wraps the control, which gets no title", () => {
  expect(render(h(TooltipProvider, { value: AppTip }, h(Tip, { content: 'Preview' }, button)))).toBe(
    '<div><span data-tip="Preview"><button type="button">▸</button></span></div>',
  )
})

test('no content, no tooltip', () => {
  expect(render(h(TooltipProvider, { value: AppTip }, h(Tip, { content: undefined }, button)))).toBe(
    '<div><button type="button">▸</button></div>',
  )
  expect(render(h(Tip, { content: '' }, button))).toBe('<div><button type="button">▸</button></div>')
})

test('an inner provider overrides; an undefined one keeps the outer', () => {
  const tip = h(Tip, { content: 'Preview' }, button)
  expect(render(h(TooltipProvider, { value: AppTip }, h(TooltipProvider, { value: OtherTip }, tip)))).toBe(
    '<div><i data-other="Preview"><button type="button">▸</button></i></div>',
  )
  expect(render(h(TooltipProvider, { value: AppTip }, h(TooltipProvider, { value: undefined }, tip)))).toBe(
    '<div><span data-tip="Preview"><button type="button">▸</button></span></div>',
  )
})

test("a provider from one copy of the module reaches a Tip from another (each subpath bundle inlines its own)", async () => {
  vi.resetModules()
  const a = await import('../src/react/tooltip')
  vi.resetModules()
  const b = await import('../src/react/tooltip')
  expect(a.Tip === b.Tip).toBe(false)
  expect(render(h(a.TooltipProvider, { value: AppTip }, h(b.Tip, { content: 'Preview' }, button)))).toBe(
    '<div><span data-tip="Preview"><button type="button">▸</button></span></div>',
  )
})

test("the column-resize handle's tooltip is on an inner span, clear of the drag's pointer handlers", () => {
  const widths = { startResize: () => {}, autoFit: () => {} } as unknown as ColumnWidths
  const style = 'position:absolute;top:0;right:0;height:100%;width:9px;cursor:col-resize;touch-action:none;user-select:none;border-right:2px solid transparent'
  const outer = `<span role="separator" aria-orientation="vertical" aria-label="Resize ts column" style="${style}">`
  expect(render(h(ColumnResizeHandle, { col: 'ts', widths }))).toBe(
    `<div>${outer}<span style="position:absolute;inset:0" title="Drag to resize · double-click to fit"></span></span></div>`,
  )
  expect(render(h(TooltipProvider, { value: AppTip }, h(ColumnResizeHandle, { col: 'ts', widths })))).toBe(
    `<div>${outer}<span data-tip="Drag to resize · double-click to fit"><span style="position:absolute;inset:0"></span></span></span></div>`,
  )
})

test("a path note's chip carries the note as its tooltip", () => {
  const style = 'margin-left:0.5em;font-size:0.8em;font-weight:400;opacity:0.75;padding:0 0.4em;border:1px dashed currentColor;border-radius:3px;background:transparent;color:inherit;font:inherit'
  expect(render(h(PathNote, { note: 'sort by path to see the tree' }))).toBe(
    `<div><span style="${style}" title="sort by path to see the tree">tree needs sort</span></div>`,
  )
  expect(render(h(TooltipProvider, { value: AppTip }, h(PathNote, { note: 'sort by path to see the tree', onSort: () => {} })))).toBe(
    `<div><span data-tip="sort by path to see the tree"><button type="button" style="${style};cursor:pointer">sort for tree</button></span></div>`,
  )
})
