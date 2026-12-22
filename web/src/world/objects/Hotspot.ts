import type { Box3 } from 'three'

/** The objects of the room that the pointer and the keyboard use. */
export type ObjectName = 'lamp' | 'bell' | 'duster' | 'note' | 'lever' | 'cart-lever' | `drawer-${string}` | `tag-${string}`

/** The place where an object reacts to the pointer. The focus of the keyboard draws a line of light around it. */
export interface Hotspot {
  name: ObjectName
  box: Box3
  /** A higher number is nearer to the reader. */
  order: number
  onHover?: (isHovered: boolean) => void
}
