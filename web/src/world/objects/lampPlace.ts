import type { Layout } from '../layout.ts'

export const LAMP_Z = 26
/** The part of the lamp that is always below the upper edge of the view. */
const VISIBLE_MM = 88
export const CORD_MM = 46

/** The height of the point where the lamp hangs. It is above the view, so the swing is slow and wide. */
export function lampTop(layout: Layout): number {
  return layout.view.height + 150
}

/** The length of the cable. On a high view, the lamp hangs lower. */
export function lampDrop(layout: Layout): number {
  const spare = Math.max(0, layout.view.height - layout.bookcase.top - 62)
  return 150 + VISIBLE_MM - 44 + spare * 0.45
}
