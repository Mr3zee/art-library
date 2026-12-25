/** A point on the window or on a paper, in CSS pixels. */
export interface Point {
  x: number
  y: number
}

/** Where a paper is on the window: its middle, its angle, and its size in parts of its usual size. */
export interface Placement extends Point {
  angle: number
  scaleX: number
  scaleY: number
}

/** The tabs of a paper are outside of its box. */
const AROUND = 400

/** The outline around some points, clockwise on the window. */
export function outlineOf(points: readonly Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y)
  const half = (all: readonly Point[]) => {
    const line: Point[] = []
    for (const point of all) {
      for (;;) {
        const [before, last] = [line.at(-2), line.at(-1)]
        if (!before || !last || (last.x - before.x) * (point.y - before.y) - (last.y - before.y) * (point.x - before.x) > 0) break
        line.pop()
      }
      line.push(point)
    }
    return line.slice(0, -1)
  }
  return [...half(sorted), ...half(sorted.reverse())]
}

/**
 * The text of a paper is over the whole 3D scene, so a book that passes in front of the paper needs a hole in the text.
 *
 * @param outlines the things in front of the paper, on the window
 * @returns the value of `clip-path`, or an empty text when nothing is in front of the paper
 */
export function cutOut({ width, height }: { width: number; height: number }, at: Placement, outlines: readonly (readonly Point[])[]): string {
  const [sin, cos] = [Math.sin(-at.angle), Math.cos(-at.angle)]
  const holes = outlines
    .map((outline) =>
      outline.map(({ x, y }) => {
        const [dx, dy] = [x - at.x, y - at.y]
        return { x: (dx * cos - dy * sin) / at.scaleX + width / 2, y: (dx * sin + dy * cos) / at.scaleY + height / 2 }
      }),
    )
    .filter((hole) => {
      const [xs, ys] = [hole.map(({ x }) => x), hole.map(({ y }) => y)]
      return Math.max(...xs) > 0 && Math.min(...xs) < width && Math.max(...ys) > -AROUND && Math.min(...ys) < height
    })
  if (holes.length === 0) return ''
  const path = (points: readonly Point[]) => `M${points.map(({ x, y }) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}Z`
  const around = path([{ x: -AROUND, y: -AROUND }, { x: -AROUND, y: height + AROUND }, { x: width + AROUND, y: height + AROUND }, { x: width + AROUND, y: -AROUND }])
  // The holes go around in the other direction. Where two of them lie on each other, the text would come back, so each place is in only one hole.
  const apart = holes.reduce<Point[][]>((found, hole) => [...found, ...found.filter(isConvex).reduce<Point[][]>((parts, other) => parts.flatMap((part) => without(part, other)), [hole])], [])
  return `path(nonzero, "${around}${apart.map(path).join('')}")`
}

/** Positive when the point is at the right side of the line, so it is inside of an outline that goes clockwise. */
const sideOf = (a: Point, b: Point, { x, y }: Point) => (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x)
const edgesOf = (points: readonly Point[]) => points.map((point, index) => [point, points[(index + 1) % points.length] ?? point] as const)

/** The torn half of a card isn't convex. Nothing lies on it. */
const isConvex = (points: readonly Point[]) => edgesOf(points).every(([a, b]) => points.every((point) => sideOf(a, b, point) > -0.01))

/** The part of an outline at one side of a line. */
function cutAlong(points: readonly Point[], a: Point, b: Point, isInside: boolean): Point[] {
  const depthOf = (point: Point) => (isInside ? 1 : -1) * sideOf(a, b, point)
  return edgesOf(points).flatMap(([from, to]) => {
    const [start, end] = [depthOf(from), depthOf(to)]
    const share = start / (start - end)
    const cross = { x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share }
    return [...(start >= 0 ? [from] : []), ...(start * end < 0 ? [cross] : [])]
  })
}

/** The part of an outline inside of a convex one. */
export const within = (points: readonly Point[], other: readonly Point[]): Point[] => edgesOf(other).reduce<Point[]>((rest, [a, b]) => cutAlong(rest, a, b, true), [...points])

const areaOf = (points: readonly Point[]) => edgesOf(points).reduce((sum, [a, b]) => sum + (a.x * b.y - b.x * a.y) / 2, 0)

/** The parts of an outline that aren't in a convex one. */
function without(points: Point[], other: readonly Point[]): Point[][] {
  const parts: Point[][] = []
  let rest = points
  for (const [a, b] of edgesOf(other)) {
    parts.push(cutAlong(rest, a, b, false))
    rest = cutAlong(rest, a, b, true)
  }
  if (areaOf(rest) < 0.01) return [points]
  return parts.filter((part) => areaOf(part) > 0.01)
}
