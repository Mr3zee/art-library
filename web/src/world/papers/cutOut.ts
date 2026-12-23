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
  // The holes go around in the other direction, so two holes on each other stay a hole.
  return `path(nonzero, "${around}${holes.map(path).join('')}")`
}
