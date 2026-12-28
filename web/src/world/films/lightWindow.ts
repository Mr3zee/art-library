/** The middle of the window as shares of the picture, and its size as a share of the largest window. */
export interface LightWindow {
  x: number
  y: number
  size: number
}

const STEP = 0.01
const LONG_STEP = 0.1
const SIZE_STEP = 0.05

/** The place after a key, or `null` for a key that doesn't move the window. The table stops it at the edge of the picture. */
export function stepWindow({ x, y, size }: LightWindow, key: string, isShifted: boolean): LightWindow | null {
  const step = isShifted ? LONG_STEP : STEP
  switch (key) {
    case 'ArrowLeft': return { x: x - step, y, size }
    case 'ArrowRight': return { x: x + step, y, size }
    case 'ArrowUp': return { x, y: y - step, size }
    case 'ArrowDown': return { x, y: y + step, size }
    // A keyboard has plus and equals on one key, and minus and the underscore on another one.
    case '+': case '=': return { x, y, size: size + SIZE_STEP }
    case '-': case '_': return { x, y, size: size - SIZE_STEP }
    default: return null
  }
}

export interface Point {
  x: number
  y: number
}

const between = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
const apart = (a: Point, b: Point) => Math.max(1, Math.hypot(a.x - b.x, a.y - b.y))

/** The window after one finger, or the mouse, went over the glass. The glass has its size in pixels. */
export const pullWindow = (start: LightWindow, from: Point, to: Point, glass: { width: number; height: number }): LightWindow =>
  ({ ...start, x: start.x + (to.x - from.x) / glass.width, y: start.y + (to.y - from.y) / glass.height })

/** The window after two fingers: it goes with the middle between them, and its size with their distance. */
export function pinchWindow(start: LightWindow, from: readonly [Point, Point], to: readonly [Point, Point], glass: { width: number; height: number }): LightWindow {
  const pulled = pullWindow(start, between(...from), between(...to), glass)
  return { ...pulled, size: (start.size * apart(...to)) / apart(...from) }
}

/** The window after a pull at its corner. The middle stays. All points are in pixels. */
export const stretchWindow = (start: LightWindow, middle: Point, from: Point, to: Point): LightWindow =>
  ({ ...start, size: (start.size * apart(middle, to)) / apart(middle, from) })
