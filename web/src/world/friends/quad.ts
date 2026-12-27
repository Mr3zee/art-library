import type { Point } from '../papers/cutOut.ts'

/** The corners of a sheet on the window: at the top left, the top right, the bottom left, and the bottom right of its text. */
export type Quad = readonly [Point, Point, Point, Point]

/** From the front, the area is positive. From behind, the sheet is mirrored. */
export function isFront([a, b, c]: Quad): boolean {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x) > 1
}

/** Three numbers for each axis of a sheet and for its corner, as the camera sees the sheet: x, y, and the depth that divides them. */
function matrixOf(width: number, height: number, [a, b, c, d]: Quad) {
  const [dx1, dx2, sx] = [b.x - d.x, c.x - d.x, a.x - b.x + d.x - c.x]
  const [dy1, dy2, sy] = [b.y - d.y, c.y - d.y, a.y - b.y + d.y - c.y]
  const det = dx1 * dy2 - dx2 * dy1 || 1e-9
  const g = (sx * dy2 - dx2 * sy) / det
  const h = (dx1 * sy - sx * dy1) / det
  const across = [b.x - a.x + g * b.x, b.y - a.y + g * b.y, g].map((value) => value / width)
  const down = [c.x - a.x + h * c.x, c.y - a.y + h * c.y, h].map((value) => value / height)
  const [ax = 0, ay = 0, aw = 0] = across
  const [bx = 0, by = 0, bw = 0] = down
  return { ax, ay, aw, bx, by, bw, x: a.x, y: a.y }
}

/** A point behind the eye, or almost beside it, is only far outside of the sheet. */
const FAR = 1e5

/**
 * The way back from the window to a sheet that the camera sees at an angle. A hole in the words of this sheet has its points in the sheet, so it
 * needs this way.
 */
export function pointOn(width: number, height: number, quad: Quad): (point: Point) => Point {
  const { ax, ay, aw, bx, by, bw, x, y } = matrixOf(width, height, quad)
  const far = (value: number) => (Number.isFinite(value) ? Math.max(-FAR, Math.min(FAR, value)) : FAR)
  return (point) => {
    const [px, py] = [ax - aw * point.x, ay - aw * point.y]
    const [qx, qy] = [bx - bw * point.x, by - bw * point.y]
    const [dx, dy] = [point.x - x, point.y - y]
    const det = px * qy - qx * py
    return { x: far((dx * qy - qx * dy) / det), y: far((px * dy - dx * py) / det) }
  }
}

/**
 * The CSS transform that brings an element with its origin at the top left of the window onto four points. So the text turns with its page
 * exactly as the camera sees the page.
 */
export function transformTo(width: number, height: number, quad: Quad): string {
  const { ax, ay, aw, bx, by, bw, x, y } = matrixOf(width, height, quad)
  return `matrix3d(${[ax, ay, 0, aw, bx, by, 0, bw, 0, 0, 1, 0, x, y, 0, 1].map((value) => value.toFixed(8)).join(', ')})`
}
