import { BufferAttribute, BufferGeometry, Matrix4, Shape, Vector3 } from 'three'
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { at, facing } from '../../objects/parts.ts'
import { extrude } from '../../objects/shapes.ts'
import { GRAIN_TILE, type SolidBuilder } from '../../objects/SolidBuilder.ts'
import { turned } from '../../objects/turned.ts'

/** The distances of the buttons in the back, how far the pattern is below its middle, and the parts of the leather between two buttons. */
export const TUFT = { x: 47, y: 42, low: 4.2, parts: 10 }

/** A chain of steps from the thing to the room. The last one comes first. */
export const chain = (...steps: Matrix4[]) => steps.reduce((all, step) => all.multiply(step), new Matrix4())
export const turnX = (angle: number) => new Matrix4().makeRotationX(angle)
export const turnY = (angle: number) => new Matrix4().makeRotationY(angle)

export type Point = readonly [number, number]

/** The points of a rectangle with round corners around the origin. The corners have most of the points. */
export function roundOutline(width: number, depth: number, round: number, corner = 12): Point[] {
  return [0, 1, 2, 3].flatMap((quarter) => {
    const [sideX, sideY] = [quarter === 0 || quarter === 3 ? 1 : -1, quarter < 2 ? 1 : -1]
    return Array.from({ length: corner + 1 }, (_, step): Point => {
      const angle = ((quarter + step / corner) * Math.PI) / 2
      return [sideX * (width / 2 - round) + Math.cos(angle) * round, sideY * (depth / 2 - round) + Math.sin(angle) * round]
    })
  })
}

interface Pad {
  width: number
  height: number
  depth: number
  round: number
  /** The radius of its edges. */
  edge: number
  /** How far the filling lifts the middle of the leather. */
  crown: number
  /** How far the leather goes up and down in its folds. */
  folds: number
  /** The points of a round corner, and the parts of the long and of the short sides. */
  parts: readonly [corner: number, long: number, short: number]
}

/** The seat: a cushion with a filled top, a band around it, and a seam with a cord at both edges of the band. */
export const SEAT: Pad = { width: 208, height: 44, depth: 166, round: 24, edge: 11, crown: 10, folds: 1.3, parts: [7, 12, 8] }
/** The field on the front below the seat. It is a thin pad on the frame. */
export const FIELD: Pad = { width: 192, height: 9, depth: 41, round: 6, edge: 3.4, crown: 4.6, folds: 0.35, parts: [4, 14, 4] }

/** A filled piece of leather that lies on its back. */
export function pad({ width, height, depth, round, edge, crown, folds, parts: [corner, long, short] }: Pad): BufferGeometry {
  /** From the middle of the top to the edge of the band: the part of the way out, the inset, and the height. */
  const half: { part: number; inset: number; y: number }[] = [0, 0.2, 0.4, 0.58, 0.74, 0.86, 0.95].map((part) => ({ part, inset: edge, y: height / 2 }))
  for (let step = 0; step <= 5; step++) {
    const angle = (step / 5) * (Math.PI / 2)
    half.push({ part: 1, inset: edge * (1 - Math.sin(angle)), y: height / 2 - edge * (1 - Math.cos(angle)) })
  }
  // The weight flattens the lower side.
  const rings = [...half, ...half.filter(({ part }) => part === 0 || part === 1).toReversed().map(({ part, inset, y }) => ({ part, inset, y: -Math.min(y, height / 2) }))]
  // The straight sides have points too. The light follows the filling only where the leather has points.
  const around = (inset: number) => {
    const corners = roundOutline(width - 2 * inset, depth - 2 * inset, round - inset, corner)
    return corners.flatMap(([x, z], index): Point[] => {
      const [nextX, nextZ] = corners[(index + 1) % corners.length] ?? [x, z]
      const parts = index % (corner + 1) === corner ? (Math.abs(nextX - x) > Math.abs(nextZ - z) ? long : short) : 1
      return Array.from({ length: parts }, (_, part): Point => [x + ((nextX - x) * part) / parts, z + ((nextZ - z) * part) / parts])
    })
  }
  const count = around(0).length
  const positions: number[] = []
  for (const { part, inset, y } of rings) {
    for (const [x, z] of around(inset)) {
      // Somebody sat here: shallow folds run to the edges, and a hollow is in the middle.
      const fold = y > 0 ? folds * part ** 2 * (Math.sin(x * 0.11 + 1) * Math.sin(z * 0.07 + 2) + 0.5 * Math.sin(x * 0.23 - z * 0.09)) : 0
      // The filling is highest in the middle and goes down to each side. It has no ridge from corner to corner.
      const filled = y > 0 && part < 1 ? crown * (1 - Math.abs((x * part) / (width / 2 - edge)) ** 3) * (1 - Math.abs((z * part) / (depth / 2 - edge)) ** 3) : 0
      positions.push(x * part, y + filled + fold, z * part)
    }
  }
  const indices: number[] = []
  for (let ring = 0; ring + 1 < rings.length; ring++) {
    for (let index = 0; index < count; index++) {
      const [here, next] = [ring * count + index, ring * count + ((index + 1) % count)]
      indices.push(here, next, next + count, here, next + count, here + count)
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}

/** The back without its frame: the width and the height of the tufted part, and the round of its upper corners. */
export const TUFTS = { width: 4 * TUFT.x, height: 4 * TUFT.y, round: 46 }

/** The height beside a fold, from 0 to 1. The bottom of a fold is round, because leather has a thickness. */
function foldAt(way: number): number {
  const soft = Math.sqrt(way * way + 0.03) - Math.sqrt(0.03)
  return 1 - (1 - Math.min(1, soft / 0.84)) ** 2
}

/** Outside of the last buttons, the diamonds end, and one fold goes from each of these buttons straight to the edge: so far inside of the outline. */
const PLEATS = { from: 27, full: 15, half: 15 }

/** The buttons, as the places in the back where all folds meet. */
export const BUTTONS: readonly Point[] = Array.from({ length: 17 * 17 }, (_, index): Point => [(((index % 17) - 8) * TUFT.x) / 2, ((Math.floor(index / 17) - 8) * TUFT.y) / 2 - TUFT.low])
  .filter(([x, y], index) => ((index % 17) + Math.floor(index / 17)) % 2 === 0 && insideTufts(x, y).inside > 15.2)

/** The outer buttons, each with the direction of its fold to the edge. */
const LAST_BUTTONS = BUTTONS.flatMap(([x, y]) => {
  const { inside, out } = insideTufts(x, y)
  return inside < PLEATS.from ? [{ x, y, out }] : []
})

/** The height beside the fold from an outer button to the edge, from 0 to 1. */
function pleatAt(x: number, y: number): number {
  const ways = LAST_BUTTONS.map((button) => {
    const [dx, dy] = [x - button.x, y - button.y]
    const along = Math.max(0, dx * button.out[0] + dy * button.out[1])
    return Math.hypot(dx - along * button.out[0], dy - along * button.out[1])
  })
  return 0.12 + 0.88 * foldAt(Math.min(1, Math.min(...ways) / PLEATS.half))
}

/** A button pulls the leather into a small hollow, in millimeters. */
const DIMPLE = { deep: 4.2, wide: 5.5 }
/** The leather is level under a button and rises only beside it. On a slope, the leather would cover a part of the button, and the rest would look like an egg. */
const LEVEL = { under: 5.6, beside: 10 }

/** The nearest button to a point of the back, and the way to it. */
function nearestButton(x: number, y: number): { button: Point; way: number } {
  let nearest: { button: Point; way: number } = { button: [0, 0], way: Infinity }
  for (const button of BUTTONS) {
    const way = Math.hypot(x - button[0], y - button[1])
    if (way < nearest.way) nearest = { button, way }
  }
  return nearest
}

/** From a point of the back to the nearest button. */
export const toButton = (x: number, y: number) => nearestButton(x, y).way

/** How far the leather of the back comes out at a point. It is deep at the buttons, and shallow folds go from one to the next. */
export function puffAt(x: number, y: number): number {
  const { button, way } = nearestButton(x, y)
  const share = Math.min(1, Math.max(0, (LEVEL.beside - way) / (LEVEL.beside - LEVEL.under)))
  const level = share * share * (3 - 2 * share)
  const free = level < 1 ? foldsAt(x, y) : 0
  return free + ((level > 0 ? foldsAt(...button) : 0) - free) * level - DIMPLE.deep * Math.exp(-((way / DIMPLE.wide) ** 2))
}

/** The folds and the filling between them, without the buttons. */
function foldsAt(x: number, y: number): number {
  const [u, v] = [x / TUFT.x + (y + TUFT.low) / TUFT.y, x / TUFT.x - (y + TUFT.low) / TUFT.y]
  const [a, b] = [Math.abs(Math.sin(Math.PI * u)), Math.abs(Math.sin(Math.PI * v))]
  const { inside } = insideTufts(x, y)
  const share = Math.min(1, Math.max(0, (PLEATS.from - inside) / (PLEATS.from - PLEATS.full)))
  const quilted = 0.42 * foldAt(a) * foldAt(b) + 0.58 * ((a * a + b * b) / 2) ** 0.4
  const puff = quilted + (pleatAt(x, y) - quilted) * share * share * (3 - 2 * share)
  return -4 + Math.sqrt(1 - (1 - Math.min(1, Math.max(0, inside) / 18)) ** 2) * (16 + puff * 13)
}

/** How far a point is inside of the outline of the tufted part, and the direction from the outline to the outside. */
export function insideTufts(x: number, y: number): { inside: number; out: Point } {
  const { width, height } = TUFTS
  const round = y > 0 ? TUFTS.round : 10
  const [outX, outY] = [Math.abs(x) - width / 2 + round, Math.abs(y) - height / 2 + round]
  const [sideX, sideY] = [Math.sign(x) || 1, Math.sign(y) || 1]
  if (outX <= 0 || outY <= 0) return { inside: round - Math.max(outX, outY), out: outX > outY ? [sideX, 0] : [0, sideY] }
  const way = Math.hypot(outX, outY)
  return { inside: round - way, out: [(sideX * outX) / way, (sideY * outY) / way] }
}

/** The leather goes down to the frame in this border. Rings along the outline are there, because the squares of a grid would cut the edge into teeth. */
const BORDER = { start: 5, rings: [3.4, 2, 1, 0.35, 0] } as const

/** The leather of the back: a grid whose lines go along the folds, and rings along its outline. */
export function tuftedLeather(): BufferGeometry {
  const { width, height } = TUFTS
  const [stepX, stepY] = [TUFT.x / TUFT.parts, TUFT.y / TUFT.parts]
  const points: Point[] = []
  const indices: number[] = []
  const known = new Map<string, number>()
  const pointAt = (key: string, make: () => Point) => {
    const found = known.get(key)
    if (found !== undefined) return found
    known.set(key, points.length)
    points.push(make())
    return points.length - 1
  }
  const depthOf = ([x, y]: Point) => insideTufts(x, y).inside - BORDER.start
  /** The points where the grid ends. The first ring starts there. */
  const rim = new Set<number>()
  type Corner = readonly [column: number, row: number]
  // The folds go through the corners of the grid, so they have no steps.
  const placeOf = ([column, row]: Corner): Point => [column * stepX, row * stepY - TUFT.low]
  const nameOf = (corner: Corner) => corner.join()
  const cut = (one: Corner, two: Corner) => {
    const [from, to] = [nameOf(one), nameOf(two)].sort()
    const index = pointAt(`${String(from)} ${String(to)}`, () => {
      let [inner, outer] = depthOf(placeOf(one)) >= 0 ? [placeOf(one), placeOf(two)] : [placeOf(two), placeOf(one)]
      for (let step = 0; step < 20; step++) {
        const middle: Point = [(inner[0] + outer[0]) / 2, (inner[1] + outer[1]) / 2]
        if (depthOf(middle) >= 0) inner = middle
        else outer = middle
      }
      return inner
    })
    rim.add(index)
    return index
  }
  const triangle = (corners: readonly [Corner, Corner, Corner]) => {
    const kept: number[] = []
    corners.forEach((corner, index) => {
      const next = corners[(index + 1) % 3] ?? corner
      const [isIn, isNextIn] = [depthOf(placeOf(corner)) >= 0, depthOf(placeOf(next)) >= 0]
      if (isIn) kept.push(pointAt(nameOf(corner), () => placeOf(corner)))
      if (isIn !== isNextIn) kept.push(cut(corner, next))
    })
    for (let index = 2; index < kept.length; index++) indices.push(kept[0] ?? 0, kept[index - 1] ?? 0, kept[index] ?? 0)
  }
  const [columns, rows] = [Math.ceil(width / 2 / stepX), Math.ceil(height / 2 / stepY) + 2]
  for (let row = -rows; row < rows; row++) {
    for (let column = -columns; column < columns; column++) {
      const [a, b, c, d]: Corner[] = [[column, row], [column + 1, row], [column + 1, row + 1], [column, row + 1]]
      if (!a || !b || !c || !d) continue
      // The edge of two triangles lies in the fold, and not across it.
      const [one, two] = [[a, c], [b, d]].map((pair) => pair.reduce((sum, corner) => sum + puffAt(...placeOf(corner)), 0)) as [number, number]
      if (two <= one) { triangle([d, a, b]); triangle([b, c, d]) } else { triangle([a, b, c]); triangle([a, c, d]) }
    }
  }
  const angleOf = (index: number) => { const [x, y] = points[index] ?? [0, 0]; return Math.atan2(y / height, x / width) }
  let ring = [...rim].sort((one, two) => angleOf(one) - angleOf(two))
  for (const inside of BORDER.rings) {
    const next = ring.map((index) => {
      const [x, y] = points[index] ?? [0, 0]
      const { inside: here, out } = insideTufts(x, y)
      return points.push([x + out[0] * (here - inside), y + out[1] * (here - inside)]) - 1
    })
    ring.forEach((inner, index) => {
      const after = (index + 1) % ring.length
      const [outer, innerNext, outerNext] = [next[index] ?? 0, ring[after] ?? 0, next[after] ?? 0]
      indices.push(inner, outer, outerNext, inner, outerNext, innerNext)
    })
    ring = next
  }
  const [positions, normals, uv] = [new Float32Array(points.length * 3), new Float32Array(points.length * 3), new Float32Array(points.length * 2)]
  // The light follows the form itself and not the triangles.
  const near = 0.5
  points.forEach(([x, y], index) => {
    positions.set([x, y, puffAt(x, y)], index * 3)
    normals.set(new Vector3(puffAt(x - near, y) - puffAt(x + near, y), puffAt(x, y - near) - puffAt(x, y + near), 2 * near).normalize().toArray(), index * 3)
    uv.set([x / (GRAIN_TILE.length * 0.1), y / (GRAIN_TILE.width * 0.2)], index * 2)
  })
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(positions, 3))
  geometry.setAttribute('normal', new BufferAttribute(normals, 3))
  geometry.setAttribute('uv', new BufferAttribute(uv, 2))
  geometry.setIndex(indices)
  return geometry
}

/** Joins the equal points of a small piece. The brass goes to the graphics card in one frame, when the reader first comes near the chair. */
export function joinPoints(geometry: BufferGeometry): BufferGeometry {
  const joined = mergeVertices(geometry)
  geometry.dispose()
  return joined
}

/** The wheel of a castor: its radius, the half of its width, and the space to the cheeks of the fork. */
const CASTOR = { radius: 5.6, half: 2.3, space: 0.5, cheek: 1.1 }

/** A brass wheel with a round tread between the two cheeks of a fork, which turns under a cup on the foot of the chair. */
export function addCastor(brass: SolidBuilder, place: Matrix4) {
  const { radius, half, space, cheek } = CASTOR
  // The fork covers the hub, so the wheel is flat there.
  const tread = [[0, -half + 0.6], [radius - 1.7, -half + 0.6], [radius - 1.1, -half], [radius - 0.45, -half + 0.35], [radius, 0]] as const
  brass.add(turned([...tread, ...tread.slice(0, -1).toReversed().map(([r, y]) => [r, -y] as const)], 22), chain(place, facing(0, radius, 0)))
  for (const side of [-1, 1]) {
    const inner = side > 0 ? half + space : -half - space - cheek
    const shape = new Shape()
    shape.moveTo(-1.9, radius)
    for (let step = 1; step <= 5; step++) shape.lineTo(-1.9 * Math.cos((step / 5) * Math.PI), radius - 1.9 * Math.sin((step / 5) * Math.PI))
    shape.lineTo(3.6, 12.2)
    shape.lineTo(-3.6, 12.2)
    shape.lineTo(-1.9, radius)
    brass.add(joinPoints(extrude(shape, cheek, 0.25, 1).translate(0, 0, inner)), place, 0.92)
    // The head of the axle.
    brass.add(turned([[1.25, 0], [0.9, 0.6], [0, 0.8]], 8), chain(place, at(0, radius, side * (half + space + cheek)), turnX((side * Math.PI) / 2)))
  }
  // The cup ends in the wood of the foot.
  brass.add(turned([[4.6, 11.4], [5, 11.9], [5, 12.7], [3.2, 13.2], [3.2, 13.8], [6.6, 14.2], [7.4, 14.8], [7.4, 17.4], [7.9, 18], [7.9, 19.2]], 20), place)
}
