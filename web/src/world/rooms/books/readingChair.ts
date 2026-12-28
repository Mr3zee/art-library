import { BufferAttribute, BufferGeometry, Euler, Matrix4, PlaneGeometry, Quaternion, Shape, Vector3 } from 'three'
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js'
import { paintNamed } from '../../materials/paintNamed.ts'
import { joinGeometries } from '../../objects/joinGeometries.ts'
import { at, facing } from '../../objects/parts.ts'
import { packNormals } from '../../objects/roundedMolding.ts'
import { extrude, slab, tube } from '../../objects/shapes.ts'
import { GRAIN_TILE, SolidBuilder } from '../../objects/SolidBuilder.ts'
import { turned } from '../../objects/turned.ts'
import { addCastor, BUTTONS, chain, FIELD, joinPoints, pad, type Point, puffAt, roundOutline, SEAT, toButton, tuftedLeather, turnX, turnY } from './chairForm.ts'
import type { Extension, Piece } from '../RoomDescription.ts'

/** The body of the chair without its arms, and the height of its lower edge. */
const CHAIR = { width: 262, low: 46, turn: 0.2 }
/** The legs, from the middle of the chair. */
const LEGS = [[-CHAIR.width / 2 + 24, 66], [CHAIR.width / 2 - 24, 66], [-CHAIR.width / 2 + 34, -66], [CHAIR.width / 2 - 34, -66]] as const
/** The chair stands at the left, and the table at the right, both from the middle of the extension. */
const PLACES = { chair: { x: -40, z: -92 }, table: { x: 154, z: -70 } }
const TABLE = { height: 196, radius: 57 }
/** The shadow leaves out the seams, the bevels, and most facets of the turned wood. On the wall, its soft edge is 8 mm wide in the light of the lamp and 15 mm in the light of the moon. */
const SHADOW_CELL = 4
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
  // Most triangles have the points of their neighbors. The chair goes to the graphics card in one frame, so it must be small.
  return joinPoints(flat)
}

/** The cord in a seam: a closed way around the cushion, or an open one around the back. */
const cord = (points: readonly Point[], place: (x: number, y: number) => readonly [number, number, number], radius: number) => tube(points.map(([x, y]) => place(x, y)), radius, 1, 8)

function addTufts(leather: SolidBuilder, place: Matrix4) {
  // Little light gets into the hollow around a button.
  leather.add(tuftedLeather(), place, (x, y) => 1.12 * (1 - 0.5 * Math.exp(-((toButton(x, y) / 7) ** 2))))
  for (const [x, y] of BUTTONS) leather.add(turned([[5.2, 0], [5.5, 1.6], [5.3, 2.9], [4.5, 4], [3.1, 4.9], [1.5, 5.4], [0, 5.5]]), chain(place, facing(x, y, puffAt(x, y))), 0.94)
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

/** The frame goes so far into the cushion on it. */
const SUNK = 11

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
  const corner = (from: number, x: number) => Array.from({ length: 31 }, (_, step): Point => {
    const angle = from - (step / 30) * (Math.PI / 2)
    return [x + Math.cos(angle) * round, top - round + Math.sin(angle) * round]
  })
  // The points of the straight parts come nearer to each other before a curve, so the cord has no bend where it starts.
  const straight = [-20, 40, 80, 100, 108]
  return [...straight.map((y): Point => [-side, y]), ...corner(Math.PI, -side + round), ...[-40, -20, 0, 20, 40].map((x): Point => [x, top]), ...corner(Math.PI / 2, side - round), ...straight.toReversed().map((y): Point => [side, y])]
}

/** Lays the grain of a sawn piece along a direction of its outline. `SolidBuilder.add` makes the coordinates smaller. */
function layGrain(geometry: BufferGeometry, [alongX, alongY]: Point): BufferGeometry {
  const [points, normals, uv] = [geometry.getAttribute('position'), geometry.getAttribute('normal'), geometry.getAttribute('uv')]
  for (let index = 0; index < uv.count; index++) {
    const [x, y, z] = [points.getX(index), points.getY(index), points.getZ(index)]
    // On the narrow sides, the lines of the grain are beside each other across the thickness.
    const across = Math.abs(normals.getZ(index)) > 0.7 ? x * -alongY + y * alongX : z + 40
    uv.setXY(index, (x * alongX + y * alongY) / (GRAIN_TILE.length * 0.1), across / (GRAIN_TILE.width * 0.2))
  }
  return geometry
}

/** Lays a round board flat into its wood: the grain goes from one side of the top to the other. */
function layTop(geometry: BufferGeometry): BufferGeometry {
  const [points, uv] = [geometry.getAttribute('position'), geometry.getAttribute('uv')]
  for (let index = 0; index < uv.count; index++) uv.setXY(index, points.getX(index) / (GRAIN_TILE.length * 0.1), (points.getZ(index) - points.getY(index)) / (GRAIN_TILE.width * 0.2))
  return geometry
}

/** An old reading chair: tufted leather, brass nails, and turned feet on brass wheels. */
function addChair({ leather, wood, brass }: Parts, place: Matrix4) {
  const { width, low } = CHAIR
  const add = (geometry: BufferGeometry, step: Matrix4, tint: number | ((x: number, y: number, z: number) => number) = 1) => { leather.add(layLeather(geometry), chain(place, step), tint) }
  const nail = (x: number, y: number, z: number) => { brass.add(turned([[2.7, 0], [2.05, 1.25], [0.75, 1.92], [0, 2]], 12), chain(place, facing(x, y, z))) }

  // Its upper edge is in the cushion, which gives way.
  add(soften(slab({ width: width - 34, height: 62 + SUNK, depth: 168, round: 8, bevel: 7, steps: 3 })), at(-(width - 34) / 2, low, 78), 0.94)
  // The back leans to the wall.
  const back = chain(at(0, low + 92, -52), turnX(-0.13))
  add(soften(slab({ width: BACK.width, height: BACK.height, depth: BACK.depth, round: [64, 64, 10, 10], bevel: BACK.bevel, steps: 5 })), chain(back, at(-BACK.width / 2, BACK.low, BACK.front)))
  addTufts(leather, chain(place, back, at(0, 84, 5)))
  add(cord(backSeam(), (x, y) => [x, y, BACK.front - 3], 2.8), back, 0.9)

  const roll = { radius: 29, height: 136 }
  for (const side of [-1, 1]) {
    const x = side * (width / 2 - 12)
    add(soften(extrude(scroll(roll.radius - 5, roll.height - 5, 13), 160, 5, 3, 20)), at(x, low, -75), (_, y) => 0.95 + 0.95 * Math.min(1, Math.max(0, (y - roll.height + 40) / 34)) ** 1.5)
    for (const { x: across, y } of scroll(roll.radius - 7, roll.height - 9, 11).getSpacedPoints(44)) if (y > 6) nail(x + across, low + y + 2, 84.6)
  }
  const seat = chain(at(0, low + 62 + SEAT.height / 2, 14), turnX(0.02))
  // Leather gets pale and glossy where somebody sits, and it stays dark beside the seams and in its folds.
  add(pad(SEAT), seat, (x, y, z) => {
    if (y < SEAT.height / 2 - 1) return 1.05
    const [across, along] = [Math.abs(x) / (SEAT.width / 2), Math.abs(z) / (SEAT.depth / 2)]
    return 0.95 + 0.85 * Math.max(0, 1 - Math.max(across, along) ** 2.4) + 0.14 * Math.sin(x * 0.11 + 1) * Math.sin(z * 0.07 + 2)
  })
  const seam = roundOutline(SEAT.width - 5, SEAT.depth - 5, SEAT.round - 2.5, 8)
  for (const y of [SEAT.height / 2 - 4, 4 - SEAT.height / 2]) add(cord([...seam, ...seam.slice(0, 1)], (x, z) => [x, y, z], 2.2), seat, 0.95)
  add(pad(FIELD), chain(at(0, low + 24.5, 80), turnX(Math.PI / 2)), 1.06)
  for (let index = 0; index <= 30; index++) nail(-90 + index * 6, low + 9.4, 84.7)

  for (const [x, z] of LEGS) {
    wood.addTurned(turned([[0, 16], [6, 16], [8, 20], [6.6, 23.4], [11, 31], [13, 39], [11, 48], [0, 48]]), chain(place, at(x, 0, z)), Math.round(x + 200))
    addCastor(brass, chain(place, at(x, 0, z), turnY(0.5 + ((x * 0.031 + z * 0.017) % 0.8))))
  }
}

/** A round table on one turned pillar with three feet. */
function addTable(wood: SolidBuilder, place: Matrix4) {
  const { height, radius } = TABLE
  wood.add(layTop(turned([[0, height - 9], [radius - 5, height - 9], [radius - 1.2, height - 7.4], [radius + 0.6, height - 4.6], [radius - 0.4, height - 1.6], [radius - 3, height], [0, height]])), place, 1.05, 3)
  wood.addTurned(turned([[0, 30], [10, 30], [15, 36], [15, 44], [9, 50], [7, 58], [12, 72], [15, 88], [12, 106], [7, 128], [6, 144], [7, 148.6], [9.2, 151], [10, 154], [9.2, 157], [7.2, 159.6], [8, 165], [12, 175], [20, height - 9], [0, height - 9]]), place, 8, 0.98)
  const foot = new Shape()
  foot.moveTo(6, 30)
  foot.bezierCurveTo(26, 34, 30, 18, 46, 5.4)
  // The end of the foot is a round toe that stands on the floor.
  foot.bezierCurveTo(50, 1.4, 53, 0, 56, 0)
  foot.bezierCurveTo(61.4, 0, 63, 6.4, 58.6, 10)
  foot.bezierCurveTo(48, 20, 34, 47, 6, 46)
  foot.lineTo(6, 30)
  for (let index = 0; index < 3; index++) wood.add(layGrain(soften(extrude(foot, 10, 2.4, 3).translate(0, 2.4, -5)), [0.81, -0.586]), chain(place, turnY(0.52 + index * 2.094)), 0.96, 14 + index)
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
  for (const z of [-22, -19.6, 19.6, 22]) brass.add(joinPoints(soften(extrude(arch(6.35), 0.7, 0.1, 1))).translate(0, 0, z - 0.35), spine)
}

/** The end of the room beside the shelves of the wishlist: a place to read. */
export const readingChair: Extension = {
  build: (middle, { floor }, materials): Piece[] => {
    const { wood, footShade } = materials
    const parts = { leather: new SolidBuilder(), wood: new SolidBuilder(), brass: new SolidBuilder() }
    const [cover, pages] = [new SolidBuilder(), new SolidBuilder()]
    const chair = new Matrix4().compose(new Vector3(middle + PLACES.chair.x, floor, PLACES.chair.z), new Quaternion().setFromEuler(new Euler(0, CHAIR.turn, 0)), new Vector3(1, 1, 1))
    addChair(parts, chair)
    const table = at(middle + PLACES.table.x, floor, PLACES.table.z)
    addTable(parts.wood, table)
    addOpenBook(cover, pages, parts.brass, chain(table, at(-2, TABLE.height, 4), turnY(0.5)))
    const shade = (x: number, z: number, width: number, depth: number, height = 0.35) => new PlaneGeometry(width, depth).rotateX(-Math.PI / 2).translate(x, floor + height, z)
    // The wheels stand on the floor, so a small and dark shade is under each of them.
    const wheels = LEGS.map(([x, z]) => new Vector3(x, 0, z).applyMatrix4(chair)).map(({ x, z }) => shade(x, z, 34, 27, 0.5))
    const shades = joinGeometries([shade(middle + PLACES.chair.x, PLACES.chair.z, 420, 330), shade(middle + PLACES.table.x, PLACES.table.z, 210, 190), ...wheels])
    return [
      { geometry: packNormals(parts.leather.build()), material: paintNamed(materials, 'leather'), name: 'chair', shadowCell: SHADOW_CELL },
      { geometry: packNormals(parts.wood.build()), material: wood, name: 'chair', shadowCell: SHADOW_CELL },
      // The nails, the wheels, and the leaves stand in the shadow of the leather and of the cover, so they need none of their own.
      { geometry: packNormals(parts.brass.build()), material: paintNamed(materials, 'nails'), name: 'chair', castsShadow: false },
      { geometry: packNormals(cover.build()), material: paintNamed(materials, 'cover'), name: 'chair', shadowCell: SHADOW_CELL },
      { geometry: packNormals(pages.build()), material: paintNamed(materials, 'pages'), name: 'chair', castsShadow: false },
      { geometry: shades, material: footShade, of: 'chair', castsShadow: false, receivesShadow: false },
    ]
  },
}
