import { BufferAttribute, BufferGeometry } from 'three'
import { GRAIN_TILE } from './SolidBuilder.ts'

/** The thickness of the papers in millimeters. A card is thicker than a slip. */
export const PAPER_MM = { slip: 0.28, card: 0.55 }

export interface SheetForm {
  width: number
  height: number
  /** The front is at a depth of 0, and the back is behind it. With 0, the sheet lies flat on another thing and has only its front. */
  thickness?: number
  /** The radius of the corners. A pair of scissors makes a small one. */
  corner?: number
  /** How far the two sides bend to the front, in millimeters. Paper that hangs is never flat. */
  curl?: number
  /** Another part of the paper texture for each sheet, so two sheets don't have the same fibers. */
  seed?: number
  /** The left upper corner of the sheet in its picture of the ink, see `spread` in `solidMaterial.ts`. */
  ink?: { left: number; top: number }
  /** The part below this height is always behind another paper. The picture has the ink of that paper there, so this sheet has none. */
  inkFrom?: number
  /** The part of a picture with the words. The other sides show the blank paper at its corner. */
  rect?: readonly [number, number, number, number]
}

/** The cut edge catches the light at the top and at the left, and it is dark at the other sides. So a sheet has an edge from the front too. */
const EDGE = { width: 0.32, light: 1.09, dark: 0.62, side: 0.8, back: 0.95 }
/** The rows inside of a round corner, in parts of its radius. */
const CORNER_ROWS = [0, 0.06, 0.2, 0.42, 0.7, 1]
/** Only a sheet that bends needs points between its two sides. */
const COLUMNS = { bent: [0, 0.12, 0.3, 0.5, 0.7, 0.88, 1], flat: [0, 1] }

/**
 * A cut sheet of paper with its left lower corner at the origin: a front with fine edges, the cut sides, and the back.
 *
 * The front is a grid. Each row in a corner is a little shorter, so the outline is round.
 */
export function buildSheet({ width, height, thickness = 0, corner = 0.7, curl = 0, seed = 0, ink, inkFrom = 0, rect }: SheetForm): BufferGeometry {
  const positions: number[] = []
  const normals: number[] = []
  const uvs: number[] = []
  const tints: number[] = []
  const spread: number[] = []
  const rects: number[] = []
  const indices: number[] = []
  const edge = Math.min(EDGE.width, width / 8, height / 8)
  const round = Math.max(edge * 1.2, Math.min(corner, width / 3, height / 3))
  const columns = curl === 0 ? COLUMNS.flat : COLUMNS.bent
  const bend = (x: number) => curl * (2 * x / width - 1) ** 2
  const slope = (x: number) => (-4 * curl * (2 * x / width - 1)) / width
  const own = (seed * 0.37) % 1
  const blank = rect ? [rect[0] + rect[2] * 0.004, rect[1] + rect[3] * 0.996, 0, 0] : [0, 0, 0, 0]
  /** @param isPrinted the front. The other sides have no words. */
  const push = (x: number, y: number, z: number, normal: readonly [number, number, number], tint: number, isPrinted: boolean) => {
    positions.push(x, y, z + bend(x))
    const [nx, ny, nz] = normal
    const length = Math.hypot(nx, ny, nz) || 1
    normals.push(nx / length, ny / length, nz / length)
    // The front and the cut sides show the same fibers, so the sheet is one piece.
    const grain = [(x + z) / GRAIN_TILE.length + own, (y + z) / GRAIN_TILE.width + own] as const
    if (rect) uvs.push(x / width, y / height)
    else uvs.push(...grain)
    tints.push(tint)
    if (rect) {
      spread.push(grain[0] + 1, grain[1] + 1)
      rects.push(...(isPrinted ? rect : blank))
    } else {
      const hasInk = isPrinted && ink && y >= inkFrom
      spread.push(hasInk ? ink.left + x : -1e6, hasInk ? ink.top + height - y : -1e6)
    }
    return positions.length / 3 - 1
  }
  /** The outline at a distance from the edge of the sheet: the ends of each row. */
  const rowsOf = (inset: number) => {
    const radius = round - inset
    const share = CORNER_ROWS.map((part) => part * radius)
    // Two rows close to each other, so the ink ends there with a sharp edge.
    const ends = inkFrom > 0 ? [inkFrom - 0.01, inkFrom].map((y) => y - inset) : []
    const heights = [...share, ...ends, height / 2 - inset, ...share.map((part) => height - 2 * inset - part).reverse()]
    return heights.map((up) => {
      const toEdge = Math.min(up, height - 2 * inset - up)
      const cut = toEdge >= radius ? 0 : radius - Math.sqrt(Math.max(0, radius * radius - (radius - toEdge) ** 2))
      return { y: inset + up, left: inset + cut, right: width - inset - cut }
    })
  }
  const face = (inset: number, z: number, side: 1 | -1, tint: number) => {
    const rows = rowsOf(inset)
    const start = positions.length / 3
    for (const { y, left, right } of rows) {
      for (const share of columns) {
        const x = left + (right - left) * share
        push(x, y, z, [side * slope(x), 0, side], tint, side === 1)
      }
    }
    const wide = columns.length
    for (let row = 0; row + 1 < rows.length; row++) {
      for (let column = 0; column + 1 < wide; column++) {
        const at = start + row * wide + column
        const corners = side === 1 ? [at, at + 1, at + wide + 1, at, at + wide + 1, at + wide] : [at, at + wide + 1, at + 1, at, at + wide, at + wide + 1]
        indices.push(...corners)
      }
    }
  }
  /** The points around the sheet, against the clock from the left lower corner. The curl needs the columns on the long sides too. */
  const around = (inset: number) => {
    const rows = rowsOf(inset)
    const [low, high] = [rows[0], rows.at(-1)]
    if (!low || !high) return []
    const along = ({ y, left, right }: { y: number; left: number; right: number }) => columns.map((share) => ({ x: left + (right - left) * share, y }))
    return [...along(low), ...rows.slice(1, -1).map(({ y, right }) => ({ x: right, y })), ...along(high).reverse(), ...rows.slice(1, -1).reverse().map(({ y, left }) => ({ x: left, y }))]
  }
  face(edge, 0, 1, 1)
  const [inner, outer] = [around(edge), around(0)]
  const outOf = (index: number) => {
    const [before, after] = [outer.at(index - 1), outer[(index + 1) % outer.length]]
    const [dx, dy] = [(after?.x ?? 0) - (before?.x ?? 0), (after?.y ?? 0) - (before?.y ?? 0)]
    const length = Math.hypot(dx, dy) || 1
    return [dy / length, -dx / length] as const
  }
  /** Two lines of points around the sheet, with a face between them. */
  const band = (lines: readonly { at: readonly { x: number; y: number }[]; z: number; out: number; tint: (light: number) => number; isPrinted: boolean }[]) => {
    const start = positions.length / 3
    const count = outer.length
    for (const { at, z, out, tint, isPrinted } of lines) {
      at.forEach(({ x, y }, index) => {
        const [nx, ny] = outOf(index)
        push(x, y, z, [nx * out, ny * out, 1 - out], tint(Math.max(0, Math.min(1, 0.5 + (ny * 0.8 - nx * 0.4) * 0.6))), isPrinted)
      })
    }
    for (let index = 0; index < count; index++) {
      const next = (index + 1) % count
      indices.push(start + index, start + count + index, start + count + next, start + index, start + count + next, start + next)
    }
  }
  const lit = (light: number) => EDGE.dark + (EDGE.light - EDGE.dark) * light
  const drop = Math.min(thickness, edge) * 0.4
  band([
    { at: inner, z: 0, out: 0, tint: () => 1, isPrinted: true },
    { at: outer, z: -drop, out: 0.4, tint: lit, isPrinted: true },
  ])
  if (thickness > 0) {
    band([
      { at: outer, z: -drop, out: 1, tint: (light) => EDGE.side * lit(light), isPrinted: false },
      { at: outer, z: -thickness, out: 1, tint: (light) => EDGE.side * lit(light), isPrinted: false },
    ])
    face(0, -thickness, -1, EDGE.back)
  }
  const geometry = new BufferGeometry()
  for (const [name, values, size] of [['position', positions, 3], ['normal', normals, 3], ['uv', uvs, 2], ['tint', tints, 1], ['spread', spread, 2], ...(rect ? [['pictureRect', rects, 4] as const] : [])] as const) {
    geometry.setAttribute(name, new BufferAttribute(new Float32Array(values), size))
  }
  geometry.setIndex(indices)
  return geometry
}

/** Gives a paper with a picture the real size of its fibers. Its texture coordinates go from 0 to 1 over the picture, see `vertexUv` in `solidMaterial.ts`. */
export function addGrain(geometry: BufferGeometry): BufferGeometry {
  const points = geometry.getAttribute('position')
  const grain = Float32Array.from({ length: points.count * 2 }, (_, at) => (at % 2 === 0 ? points.getX(at / 2) / GRAIN_TILE.length : points.getY((at - 1) / 2) / GRAIN_TILE.width) + 1)
  geometry.setAttribute('spread', new BufferAttribute(grain, 2))
  return geometry
}

/** A sheet that shows a part of a picture. The middle of its upper edge is the origin. */
export function createPaper(width: number, height: number, rect: readonly [number, number, number, number], form: Pick<SheetForm, 'thickness' | 'corner' | 'curl' | 'seed'> = {}): BufferGeometry {
  return buildSheet({ width, height, rect, ...form }).translate(-width / 2, -height, 0)
}

/** Hides the part of a sheet that is still in a pocket or behind another thing. The rest keeps its size, its fibers, and its edges. */
export class SheetCrop {
  private readonly geometry: BufferGeometry
  private readonly heights: Float32Array
  private readonly grains: Float32Array
  private last = ''

  /** @param geometry a sheet that isn't turned, with its height along Y */
  constructor(geometry: BufferGeometry) {
    this.geometry = geometry
    const [position, uv] = [geometry.getAttribute('position'), geometry.getAttribute('uv')]
    this.heights = Float32Array.from({ length: position.count }, (_, index) => position.getY(index))
    this.grains = Float32Array.from({ length: uv.count }, (_, index) => uv.getY(index))
  }

  /** Shows only the part between two heights of the geometry. */
  show(low: number, high: number) {
    const key = `${low.toFixed(3)} ${high.toFixed(3)}`
    if (key === this.last) return
    this.last = key
    const [position, uv] = [this.geometry.getAttribute('position'), this.geometry.getAttribute('uv')]
    this.heights.forEach((own, index) => {
      const y = Math.max(low, Math.min(high, own))
      position.setY(index, y)
      uv.setY(index, (this.grains[index] ?? 0) + (y - own) / GRAIN_TILE.width)
    })
    position.needsUpdate = uv.needsUpdate = true
  }
}
