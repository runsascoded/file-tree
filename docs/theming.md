# Theming

The library ships no CSS and defines no palette beyond one [accent](#accent), and a green and red for [change](#change). Every other surface it draws is either inherited (text color, font) or a 50%-gray alpha — `rgba(127,127,127,0.08)` fills, `…,0.4)` borders — which reads correctly against a light *or* a dark background without knowing which it's on. So `<FileTree>` adopts the host page's theme rather than imposing one, and there's nothing to configure in the common case.

The one thing it can't infer is a theme your app keeps in application state. If you have your own toggle, mirror it onto [`color-scheme`] at the root — that's what tells the browser which UA defaults to hand down, and it's what FileTree ends up inheriting:

```ts
document.documentElement.setAttribute('data-theme', theme)   // your styles
document.documentElement.style.colorScheme = theme           // the UA's, and ours
```

Set only the first and a dark app gets a light-looking file tree: your CSS recolors your components, but the UA defaults FileTree inherits are still the light ones.

## Heights

Viewers scroll in a box of their own, 70vh or 80vh tall at most. Two CSS variables change that:

| Variable | Sets | Default |
|---|---|---|
| `--ft-viewer-height` | a file page's viewer | the viewer's own |
| `--ft-preview-height` | a [preview in a listing](listings.md#previews-in-place) | `22em` |

## Accent

One color isn't gray: a blue (`#4a9eff`) that marks what's selected. It's on the treemap's pinned tile and its listing row, and on the pressed button of the view toggle (list / map / split / compare), as a solid fill under a white icon (a pale fill under the inherited icon color washes out in light mode or dark). The toggle's colors are variables:

| Variable | Sets | Default |
|---|---|---|
| `--ft-toggle-on` | the pressed view button's fill | `#4a9eff` |
| `--ft-toggle-on-fg` | its icon | `#fff` |
| `--ft-border` | the toggle's outline | `#8884` |

## Change

[Compare](tree-sources.md#compare) adds two: green (`#3fb950`) for what grew or was added, red (`#f85149`) for what shrank or was removed, on the table's Δ and status tags and the diff map's tiles. They're the diff map's own colors, so the table matches the map, and mid-tone enough to read on light or dark.

## Tooltips

The tree's controls explain themselves on hover: the listing's preview toggle, a table's sort arrows, column-resize handles and column picker, the JSON viewer's depth buttons, the PDF toolbar. By default that's the browser's `title`, slow to appear and unstyleable. Pass your own tooltip and they use it instead:

```tsx
import { FileTree, type TooltipProps } from '@rdub/file-tree/react'

function Tooltip({ content, children }: TooltipProps) {
  // e.g. floating-ui: attach `getReferenceProps({ ...children.props, ref })`
  // to `children`, and render `content` in a `FloatingPortal` while open.
}

<FileTree store={store} routeBase="/files" tooltipRenderer={Tooltip} />
```

`children` is the control itself, a single DOM element. Merge its own props into what you attach rather than replacing them, since several controls have an `onClick`. The demo site's [`Tooltip`] is a complete floating-ui one.

`tooltipRenderer` reaches every viewer the tree renders, including those from `@rdub/file-tree/renderers/*`. For viewers you render on their own, outside a `<FileTree>`, wrap them (or the whole app) in `<TooltipProvider value={Tooltip}>`. Table cells are separate: a clipped value's tooltip is set by the table's `elide.tooltip` (see the [Elide demo]).

[`color-scheme`]: https://developer.mozilla.org/en-US/docs/Web/CSS/color-scheme
[`Tooltip`]: https://github.com/runsascoded/file-tree/blob/main/site/src/components/Tooltip.tsx
[Elide demo]: https://file-tree.rbw.sh/elide
