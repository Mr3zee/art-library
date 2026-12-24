import type { Point } from '../papers/cutOut.ts'

/** The corners of a sheet on the window: at the top left, the top right, the bottom left, and the bottom right of its text. */
export type Quad = readonly [Point, Point, Point, Point]

/** From the front, the area is positive. From behind, the sheet is mirrored. */
export function isFront([a, b, c]: Quad): boolean {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x) > 1
}

/**
 * The CSS transform that brings an element with its origin at the top left of the window onto four points. So the text turns with its page
 * exactly as the camera sees the page.
 */
export function transformTo(width: number, height: number, [a, b, c, d]: Quad): string {
  const [dx1, dx2, sx] = [b.x - d.x, c.x - d.x, a.x - b.x + d.x - c.x]
  const [dy1, dy2, sy] = [b.y - d.y, c.y - d.y, a.y - b.y + d.y - c.y]
  const det = dx1 * dy2 - dx2 * dy1 || 1e-9
  const g = (sx * dy2 - dx2 * sy) / det
  const h = (dx1 * sy - sx * dy1) / det
  const across = [b.x - a.x + g * b.x, b.y - a.y + g * b.y, g].map((value) => value / width)
  const down = [c.x - a.x + h * c.x, c.y - a.y + h * c.y, h].map((value) => value / height)
  const [ax = 0, ay = 0, aw = 0] = across
  const [bx = 0, by = 0, bw = 0] = down
  return `matrix3d(${[ax, ay, 0, aw, bx, by, 0, bw, 0, 0, 1, 0, a.x, a.y, 0, 1].map((value) => value.toFixed(8)).join(', ')})`
}
