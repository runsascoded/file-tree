/** How tall a viewer's scroll box may grow: `--ft-viewer-height` where the
 *  page sets it (an expanded listing row does, to keep previews short), else
 *  the viewer's own default. A CSS variable rather than a prop, so it reaches
 *  renderers that are plain functions (`codeRenderer`, `jsonRenderer`). */
export const viewerHeight = (otherwise: string): string => `var(--ft-viewer-height, ${otherwise})`

/** `--ft-viewer-height` inside an expanded listing row, unless the page has
 *  its own idea (`--ft-preview-height`). */
export const PREVIEW_HEIGHT = 'var(--ft-preview-height, 22em)'
