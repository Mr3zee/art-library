import { BufferAttribute, BufferGeometry, CylinderGeometry, Euler, Matrix4, PlaneGeometry, Quaternion, Shape, Vector3 } from 'three'
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js'
import { paintNamed } from '../../materials/paintNamed.ts'
import { at, facing } from '../../objects/parts.ts'
import { extrude, slab, tube } from '../../objects/shapes.ts'
import { GRAIN_TILE, SolidBuilder } from '../../objects/SolidBuilder.ts'
import { turned } from '../../objects/turned.ts'
import type { Extension, Piece } from '../RoomDescription.ts'

/** The body of the chair without its arms, and the height of its lower edge. */
const CHAIR = { width: 262, low: 46, turn: 0.2 }
/** The chair stands at the left, and the table at the right, both from the middle of the extension. */
const PLACES = { chair: { x: -40, z: -92 }, table: { x: 154, z: -70 } }
const TABLE = { height: 196, radius: 57 }
/** The distances of the buttons in the back, how far the pattern is below its middle, and the parts of the leather between two buttons. */
export const TUFT = { x: 47, y: 42, low: 4.2, parts: 12 }

/** A chain of steps from the thing to the room. The last one comes first. */
const chain = (...steps: Matrix4[]) => steps.reduce((all, step) => all.multiply(step), new Matrix4())
const turnX = (angle: number) => new Matrix4().makeRotationX(angle)
const turnY = (angle: number) => new Matrix4().makeRotationY(angle)

/** Two faces with a smaller angle than this, in radians, look like one curve. */
const CREASE = 0.95

/** Rounds the bevels and the curves of an extruded piece. */
const soften = (geometry: BufferGeometry): BufferGeometry => {
  const soft = toCreasedNormals(geometry, CREASE)
  if (soft !== geometry) geometry.dispose()
  return soft
}

/** Lays the leather on a piece from its three sides, so the grain has the same size everywhere. `SolidBuilder.add` makes the coordinates smaller. */
export function layLeather(geometry: BufferGeometry): BufferGeometry {
  const flat = geometry.getIndex() ? geometry.toNonIndexed() : geometry
  if (flat !== geometry) geometry.dispose()
  const points = flat.getAttribute('position')
  const uv = new BufferAttribute(new Float32Array(points.count * 2), 2)
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()]
  for (let first = 0; first < points.count; first += 3) {
    const corners = [a, b, c].map((corner, index) => corner.fromBufferAttribute(points, first + index).clone())
    const face = b.sub(a).cross(c.sub(a))
    const [x, y, z] = [Math.abs(face.x), Math.abs(face.y), Math.abs(face.z)]
    corners.forEach((corner, index) => {
      const [u, v] = x > y && x > z ? [corner.z, corner.y] : y > z ? [corner.x, corner.z] : [corner.x, corner.y]
      uv.setXY(first + index, u / (GRAIN_TILE.length * 0.1), v / (GRAIN_TILE.width * 0.2))
    })
  }
  flat.setAttribute('uv', uv)
  return flat
}

type Point = readonly [number, number]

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

/** The seat: a cushion with a filled top, a band around it, and a seam with a cord at both edges of the band. */
const SEAT = { width: 208, height: 44, depth: 166, round: 24, edge: 11, crown: 7 }

function cushion(): BufferGeometry {
  const { width, height, depth, round, edge, crown } = SEAT
  /** From the middle of the top to the edge of the band: the part of the way out, the inset, and the height. */
  const half: { part: number; inset: number; y: number }[] = [0, 0.2, 0.4, 0.6, 0.76, 0.88, 0.96].map((part) => ({ part, inset: edge, y: height / 2 + crown * (1 - part ** 3) }))
  for (let step = 0; step <= 6; step++) {
    const angle = (step / 6) * (Math.PI / 2)
    half.push({ part: 1, inset: edge * (1 - Math.sin(angle)), y: height / 2 - edge * (1 - Math.cos(angle)) })
  }
  // The weight of the cushion flattens its lower side.
  const rings = [...half, ...half.toReversed().map(({ part, inset, y }) => ({ part, inset, y: -Math.min(y, height / 2) }))]
  const count = roundOutline(width, depth, round).length
  const positions: number[] = []
  for (const { part, inset, y } of rings) {
    for (const [x, z] of roundOutline(width - 2 * inset, depth - 2 * inset, round - inset)) {
      // Somebody sat here: shallow folds run to the edges, and a hollow is in the middle.
      const fold = y > 0 ? part ** 2 * (Math.sin(x * 0.11 + 1) * Math.sin(z * 0.07 + 2) + 0.5 * Math.sin(x * 0.23 - z * 0.09)) : 0
      positions.push(x * part, y + fold, z * part)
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

/** The cord in a seam: a closed way around the cushion, or an open one around the back. */
const cord = (points: readonly Point[], place: (x: number, y: number) => readonly [number, number, number], radius: number) => tube(points.map(([x, y]) => place(x, y)), radius, 2, 8)

/** The back without its frame: the width and the height of the tufted part, and the round of its upper corners. */
export const TUFTS = { width: 4 * TUFT.x, height: 4 * TUFT.y, round: 46 }

/** The height beside a fold, from 0 to 1. The bottom of a fold is round, because leather has a thickness. */
function foldAt(way: number): number {
  const soft = Math.sqrt(way * way + 0.03) - Math.sqrt(0.03)
  return 1 - (1 - Math.min(1, soft / 0.84)) ** 2
}

/** How far the leather of the back comes out at a point. It is deep at the buttons, and shallow folds go from one to the next. */
export function puffAt(x: number, y: number): number {
  const { width, height } = TUFTS
  const [u, v] = [x / TUFT.x + (y + TUFT.low) / TUFT.y, x / TUFT.x - (y + TUFT.low) / TUFT.y]
  const [a, b] = [Math.abs(Math.sin(Math.PI * u)), Math.abs(Math.sin(Math.PI * v))]
  const puff = 0.42 * foldAt(a) * foldAt(b) + 0.58 * ((a * a + b * b) / 2) ** 0.4
  const round = y > 0 ? TUFTS.round : 10
  const [outX, outY] = [Math.abs(x) - width / 2 + round, Math.abs(y) - height / 2 + round]
  const inside = round - Math.hypot(Math.max(outX, 0), Math.max(outY, 0)) - Math.min(Math.max(outX, outY), 0)
  return -4 + Math.sqrt(1 - (1 - Math.min(1, Math.max(0, inside) / 18)) ** 2) * (16 + puff * 13)
}

/** The nearest point of the tufted part. Its upper corners are round, so the corners of a grid would come out of the frame. */
export function intoTufts(x: number, y: number): Point {
  const { width, height, round } = TUFTS
  const [middleX, middleY] = [width / 2 - round, height / 2 - round]
  const [outX, outY] = [Math.abs(x) - middleX, y - middleY]
  const way = Math.hypot(outX, outY)
  if (outX <= 0 || outY <= 0 || way <= round) return [x, y]
  return [Math.sign(x) * (middleX + (outX / way) * round), middleY + (outY / way) * round]
}

function addTufts(leather: SolidBuilder, place: Matrix4) {
  const { width, height } = TUFTS
  // Each fold goes through the corners of the grid, so it has no steps.
  const [columns, rows] = [4 * TUFT.parts, 4 * TUFT.parts]
  const geometry = new PlaneGeometry(width, height, columns, rows)
  const points = geometry.getAttribute('position')
  for (let index = 0; index < points.count; index++) {
    const [x, y] = intoTufts(points.getX(index), points.getY(index))
    points.setXYZ(index, x, y, puffAt(x, y))
  }
  // The edge of two triangles lies in the fold, and not across it.
  const indices: number[] = []
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const a = row * (columns + 1) + column
      const [b, c, d] = [a + columns + 1, a + columns + 2, a + 1]
      if (points.getZ(b) + points.getZ(d) <= points.getZ(a) + points.getZ(c)) indices.push(a, b, d, b, c, d)
      else indices.push(a, b, c, a, c, d)
    }
  }
  geometry.setIndex(indices)
  // The light follows the form itself and not the triangles.
  const normals = geometry.getAttribute('normal')
  const near = 0.5
  for (let index = 0; index < points.count; index++) {
    const [x, y] = [points.getX(index), points.getY(index)]
    const { x: outX, y: outY, z } = new Vector3(puffAt(x - near, y) - puffAt(x + near, y), puffAt(x, y - near) - puffAt(x, y + near), 2 * near).normalize()
    normals.setXYZ(index, outX, outY, z)
  }
  const uv = geometry.getAttribute('uv')
  for (let index = 0; index < points.count; index++) uv.setXY(index, points.getX(index) / (GRAIN_TILE.length * 0.1), points.getY(index) / (GRAIN_TILE.width * 0.2))
  leather.add(geometry, place, 1.12)
  for (let column = -8; column <= 8; column++) {
    for (let row = -8; row <= 8; row++) {
      if ((column + row) % 2 !== 0) continue
      const [x, y] = [(column * TUFT.x) / 2, (row * TUFT.y) / 2 - TUFT.low]
      if (Math.abs(x) > width / 2 - 17 || Math.abs(y) > height / 2 - 15 || puffAt(x, y) < 11) continue
      leather.add(turned([[4.4, 0], [4.2, 1.2], [2.8, 3], [0, 3.7]], 12, 1), chain(place, facing(x, y, puffAt(x, y) - 0.4)), 0.86)
    }
  }
}

/** The front of an arm: a round scroll above a narrow post. */
function scroll(radius: number, height: number, foot: number): Shape {
  const shape = new Shape()
  shape.moveTo(-foot, 0)
  shape.lineTo(foot, 0)
  shape.bezierCurveTo(foot, height * 0.4, radius * 0.55, height - radius * 2, radius * 0.8, height - radius * 1.6)
  shape.absarc(0, height - radius, radius, -0.64, Math.PI + 0.64, false)
  shape.bezierCurveTo(-radius * 0.55, height - radius * 2, -foot, height * 0.4, -foot, 0)
  return shape
}

interface Parts {
  leather: SolidBuilder
  wood: SolidBuilder
  brass: SolidBuilder
}

/** The frame of the back. Its front has a round edge. */
const BACK = { width: 232, height: 222, depth: 46, low: -44, front: 10, bevel: 19 }

/** The way of the cord around the back, from the left arm to the right one. */
function backSeam(): Point[] {
  const inset = 9
  const round = 64 - inset
  const [side, top] = [BACK.width / 2 - inset, BACK.low + BACK.height - inset]
  const corner = (from: number, x: number) => Array.from({ length: 13 }, (_, step): Point => {
    const angle = from - (step / 12) * (Math.PI / 2)
    return [x + Math.cos(angle) * round, top - round + Math.sin(angle) * round]
  })
  return [[-side, -20], [-side, 40], ...corner(Math.PI, -side + round), ...corner(Math.PI / 2, side - round), [side, 40], [side, -20]]
}

/** An old reading chair: tufted leather, brass nails, and turned feet on brass wheels. */
function addChair({ leather, wood, brass }: Parts, place: Matrix4) {
  const { width, low } = CHAIR
  const add = (geometry: BufferGeometry, step: Matrix4, tint = 1) => { leather.add(layLeather(geometry), chain(place, step), tint) }
  const nail = (x: number, y: number, z: number) => { brass.add(turned([[2.7, 0], [2.6, 0.5], [1.8, 1.5], [0, 2]], 10, 1), chain(place, facing(x, y, z))) }

  add(soften(slab({ width: width - 34, height: 62, depth: 168, round: 8, bevel: 7, steps: 3 })), at(-(width - 34) / 2, low, 78), 0.94)
  // The back leans to the wall.
  const back = chain(at(0, low + 92, -52), turnX(-0.13))
  add(soften(slab({ width: BACK.width, height: BACK.height, depth: BACK.depth, round: [64, 64, 10, 10], bevel: BACK.bevel, steps: 5 })), chain(back, at(-BACK.width / 2, BACK.low, BACK.front)))
  addTufts(leather, chain(place, back, at(0, 84, 5)))
  add(cord(backSeam(), (x, y) => [x, y, BACK.front - 3], 2.8), back, 0.9)

  const roll = { radius: 29, height: 136 }
  for (const side of [-1, 1]) {
    const x = side * (width / 2 - 12)
    add(soften(extrude(scroll(roll.radius - 5, roll.height - 5, 13), 160, 5, 3)), at(x, low, -75))
    for (const { x: across, y } of scroll(roll.radius - 7, roll.height - 9, 11).getSpacedPoints(44)) if (y > 6) nail(x + across, low + y + 2, 84.6)
  }
  const seat = chain(at(0, low + 62 + SEAT.height / 2, 14), turnX(0.02))
  add(cushion(), seat, 1.15)
  const seam = roundOutline(SEAT.width - 5, SEAT.depth - 5, SEAT.round - 2.5, 8)
  for (const y of [SEAT.height / 2 - 4, 4 - SEAT.height / 2]) add(cord([...seam, ...seam.slice(0, 1)], (x, z) => [x, y, z], 2.2), seat, 0.95)
  add(soften(slab({ width: 192, height: 40, depth: 8, round: 6, bevel: 3, steps: 2 })), at(-96, low + 4, 84))
  for (let index = 0; index <= 30; index++) nail(-90 + index * 6, low + 9, 84.2)

  for (const [x, z] of [[-width / 2 + 24, 66], [width / 2 - 24, 66], [-width / 2 + 34, -66], [width / 2 - 34, -66]] as const) {
    wood.addTurned(turned([[0, 13], [6, 13], [8, 18], [6.4, 22], [11, 30], [13, 39], [11, 48], [0, 48]], 24, 1), chain(place, at(x, 0, z)), Math.round(x + 200))
    brass.add(turned([[0, 9], [7.4, 9], [7.8, 14], [0, 14]], 24, 1), chain(place, at(x, 0, z)))
    brass.add(new CylinderGeometry(6.4, 6.4, 6, 24), chain(place, facing(x, 6.4, z)))
  }
}

/** A round table on one turned pillar with three feet. */
function addTable(wood: SolidBuilder, place: Matrix4) {
  const { height, radius } = TABLE
  wood.addTurned(turned([[0, height - 9], [radius - 5, height - 9], [radius - 1.2, height - 7.4], [radius + 0.6, height - 4.6], [radius - 0.4, height - 1.6], [radius - 3, height], [0, height]], 72, 4), place, 3, 1.05)
  wood.addTurned(turned([[0, 30], [10, 30], [15, 36], [15, 44], [9, 50], [7, 58], [12, 72], [15, 88], [12, 106], [7, 128], [6, 144], [7, 148.6], [9.2, 151], [10, 154], [9.2, 157], [7.2, 159.6], [8, 165], [12, 175], [20, height - 9], [0, height - 9]], 32, 2), place, 8, 0.98)
  const foot = new Shape()
  foot.moveTo(6, 30)
  foot.bezierCurveTo(26, 34, 32, 14, 50, 0)
  foot.lineTo(58, 0)
  foot.bezierCurveTo(52, 26, 34, 48, 6, 46)
  foot.lineTo(6, 30)
  for (let index = 0; index < 3; index++) wood.add(soften(extrude(foot, 10, 2.4, 3).translate(0, 2.4, -5)), chain(place, turnY(0.52 + index * 2.094)), 0.96, 14 + index)
}

/** The boards of the open book from the middle to the edge: they lie on the table there, and the leaves lift them. */
const BOOK = { reach: 41, top: 11.4, depth: 58, board: 1.9 }

/** The height of the leaves at a way from the middle, from 0 to 1. A sheaf of paper bends softly. */
const bendAt = (share: number) => BOOK.top * (1 - share ** 1.7)

/** A sheet along the bend of the open book, as an outline that is pulled along Z. */
function bent(from: number, to: number, low: number, high: number, depth: number): BufferGeometry {
  const steps = 9
  const line = (lift: number) => Array.from({ length: steps + 1 }, (_, index): Point => {
    const x = from + ((to - from) * index) / steps
    return [x, bendAt(x / BOOK.reach) + lift]
  })
  const shape = new Shape()
  ;[...line(low), ...line(high).reverse()].forEach(([x, y], index) => { if (index === 0) shape.moveTo(x, y); else shape.lineTo(x, y) })
  return soften(extrude(shape, depth, 0.35, 1)).translate(0, 0, -depth / 2)
}

/** A book lies with its pages down, as a reader leaves it for a minute. */
function addOpenBook(cover: SolidBuilder, pages: SolidBuilder, brass: SolidBuilder, place: Matrix4) {
  const { reach, top, depth, board } = BOOK
  for (const side of [0, Math.PI]) {
    const half = chain(place, turnY(side))
    // A shallow joint is between the board and the spine.
    cover.add(bent(7.4, reach, 1.2, 1.2 + board, depth), half)
    cover.add(bent(3.4, 8.4, 1, 1.7, depth - 0.4), half, 0.72)
    // Sheaves of leaves, each one a little shorter than the one above it.
    for (let sheaf = 0; sheaf < 4; sheaf++) {
      const high = 0.9 - sheaf * 1.25
      pages.add(bent(0, reach - 3 - sheaf * 1.1, high - 1.05, high, depth - 5), half, 1 - (sheaf % 2) * 0.14)
    }
  }
  const arch = (radius: number) => {
    const shape = new Shape()
    shape.absarc(0, 0, radius, 0.32, Math.PI - 0.32, false)
    shape.absarc(0, 0, radius - 1.4, Math.PI - 0.32, 0.32, true)
    return shape
  }
  const spine = chain(place, at(0, top - 2.4, 0))
  cover.add(soften(extrude(arch(6), depth, 0.3, 2)).translate(0, 0, -depth / 2), spine)
  for (const z of [-22, -19.6, 19.6, 22]) brass.add(soften(extrude(arch(6.35), 0.7, 0.1, 1)).translate(0, 0, z - 0.35), spine)
}

/** The end of the room beside the shelves of the wishlist: a place to read. */
export const readingChair: Extension = {
  build: (middle, { floor }, materials): Piece[] => {
    const { wood, brass, footShade } = materials
    const parts = { leather: new SolidBuilder(), wood: new SolidBuilder(), brass: new SolidBuilder() }
    const [cover, pages] = [new SolidBuilder(), new SolidBuilder()]
    const chair = new Matrix4().compose(new Vector3(middle + PLACES.chair.x, floor, PLACES.chair.z), new Quaternion().setFromEuler(new Euler(0, CHAIR.turn, 0)), new Vector3(1, 1, 1))
    addChair(parts, chair)
    const table = at(middle + PLACES.table.x, floor, PLACES.table.z)
    addTable(parts.wood, table)
    addOpenBook(cover, pages, parts.brass, chain(table, at(-2, TABLE.height, 4), turnY(0.5)))
    const shade = (x: number, z: number, width: number, depth: number): Piece => ({ geometry: new PlaneGeometry(width, depth).rotateX(-Math.PI / 2).translate(x, floor + 0.35, z), material: footShade, castsShadow: false, receivesShadow: false })
    return [
      { geometry: parts.leather.build(), material: paintNamed(materials, 'leather'), name: 'chair' },
      { geometry: parts.wood.build(), material: wood, name: 'chair' },
      // The nails, the wheels, and the leaves stand in the shadow of the leather and of the cover, so they need none of their own.
      { geometry: parts.brass.build(), material: brass, name: 'chair', castsShadow: false },
      { geometry: cover.build(), material: paintNamed(materials, 'cover'), name: 'chair' },
      { geometry: pages.build(), material: paintNamed(materials, 'pages'), name: 'chair', castsShadow: false },
      shade(middle + PLACES.chair.x, PLACES.chair.z, 420, 330),
      shade(middle + PLACES.table.x, PLACES.table.z, 210, 190),
    ]
  },
}
