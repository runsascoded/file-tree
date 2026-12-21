import { cloneElement, useState } from 'react'
import {
  autoUpdate, flip, FloatingPortal, offset, shift,
  useDismiss, useFloating, useFocus, useHover, useInteractions, useRole,
} from '@floating-ui/react'
import type { TooltipProps } from '@rdub/file-tree/react'

/** The demo's tooltip for file-tree's controls, set for every page in
 *  `App` (`<TooltipProvider>`; `<FileTree tooltipRenderer>` does the same
 *  for one tree). file-tree doesn't depend on floating-ui; this is what an
 *  app supplies. The control's own handlers are merged, not replaced
 *  (`getReferenceProps(children.props)`): several have an `onClick`. */
export function Tooltip({ content, children }: TooltipProps) {
  const [open, setOpen] = useState(false)
  const { refs, floatingStyles, context } = useFloating({
    open,
    onOpenChange: setOpen,
    placement: 'top',
    whileElementsMounted: autoUpdate,
    middleware: [offset(6), flip(), shift({ padding: 8 })],
  })
  const { getReferenceProps, getFloatingProps } = useInteractions([
    useHover(context, { move: false, delay: { open: 120 } }),
    useFocus(context),
    useDismiss(context),
    useRole(context, { role: 'tooltip' }),
  ])
  const own = children.props as Record<string, unknown>
  return (
    <>
      {cloneElement(children, getReferenceProps({ ...own, ref: refs.setReference }))}
      {open && (
        <FloatingPortal>
          <div
            ref={refs.setFloating}
            style={{
              ...floatingStyles,
              zIndex: 50, maxWidth: '28em', pointerEvents: 'none',
              background: '#1d2633', color: '#eef2f7', borderRadius: 5,
              padding: '0.25em 0.6em', fontSize: '0.8rem', lineHeight: 1.4,
              boxShadow: '0 4px 14px rgba(0,0,0,0.35)',
            }}
            {...getFloatingProps()}
          >
            {content}
          </div>
        </FloatingPortal>
      )}
    </>
  )
}
