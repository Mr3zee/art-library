import { CylinderGeometry, Euler, Matrix4, PlaneGeometry, Quaternion, Shape, SphereGeometry, Vector3, type BufferGeometry } from 'three'
import { paintNamed } from '../../materials/paintNamed.ts'
import { at, facing } from '../../objects/parts.ts'
import { extrude, slab, tube } from '../../objects/shapes.ts'
import { SolidBuilder } from '../../objects/SolidBuilder.ts'
import { turned } from '../../objects/turned.ts'
import type { Extension, Piece } from '../RoomDescription.ts'

/** The body of the chair without its arms, and the height of its lower edge. */
const CHAIR = { width: 262, low: 46, turn: 0.2 }
/** The chair stands at the left, and the table at the right, both from the middle of the extension. */
const PLACES = { chair: { x: -52, z: -92 }, table: { x: 146, z: -70 } }
const TABLE = { height: 196, radius: 57 }
/** The distances of the buttons in the back. */
const TUFT = { x: 47, y: 42 }

/** A chain of steps from the thing to the room. The last one comes first. */
const chain = (...steps: Matrix4[]) => steps.reduce((all, step) => all.multiply(step), new Matrix4())
const turnX = (angle: number) => new Matrix4().makeRotationX(angle)
const turnY = (angle: number) => new Matrix4().makeRotationY(angle)
const turnZ = (angle: number) => new Matrix4().makeRotationZ(angle)

/** A cushion between a box and an egg, with shallow folds at its edges. */
function cushion(width: number, height: number, depth: number): BufferGeometry {
  const soft = 0.3
  const geometry = new SphereGeometry(1, 72, 44)
  const points = geometry.getAttribute('position')
  const pull = (value: number, power: number) => Math.sign(value) * Math.abs(value) ** power
  for (let index = 0; index < points.count; index++) {
    const [a, b, c] = [points.getX(index), points.getY(index), points.getZ(index)]
    const [x, y, z] = [pull(a, soft), pull(b, soft * 1.5), pull(c, soft)]
    const fold = 1.2 * Math.max(Math.abs(x), Math.abs(z)) ** 3 * (Math.sin(x * 17 + z * 5 + 3) + Math.sin(z * 21 - x * 4 + 6))
    points.setXYZ(index, (x * width) / 2, (y * height) / 2 + fold * Math.sign(y) * (Math.abs(b) > 0.2 ? 1 : 0.3), (z * depth) / 2)
  }
  geometry.computeVertexNormals()
  return geometry
}

/** How far the leather of the back comes out at a point. Between the buttons, it is round, with deep folds. */
function puffAt(x: number, y: number, width: number, height: number): number {
  const [u, v] = [x / TUFT.x + (y + 4) / TUFT.y, x / TUFT.x - (y + 4) / TUFT.y]
  const puff = Math.abs(Math.sin(Math.PI * u) * Math.sin(Math.PI * v)) ** 0.38
  const round = y > 0 ? 46 : 10
  const [outX, outY] = [Math.abs(x) - width / 2 + round, Math.abs(y) - height / 2 + round]
  const inside = round - Math.hypot(Math.max(outX, 0), Math.max(outY, 0)) - Math.min(Math.max(outX, outY), 0)
  if (inside <= 0) return -16
  return -4 + Math.sqrt(1 - (1 - Math.min(1, inside / 18)) ** 2) * (17 + puff * 11)
}

function addTufts(leather: SolidBuilder, place: Matrix4, width: number, height: number) {
  const geometry = new PlaneGeometry(width, height, 116, 104)
  const points = geometry.getAttribute('position')
  for (let index = 0; index < points.count; index++) points.setZ(index, puffAt(points.getX(index), points.getY(index), width, height))
  geometry.computeVertexNormals()
  leather.add(geometry, place, 1.12)
  for (let column = -8; column <= 8; column++) {
    for (let row = -8; row <= 8; row++) {
      if ((column + row) % 2 !== 0) continue
      const [x, y] = [(column * TUFT.x) / 2, (row * TUFT.y) / 2 - 4]
      if (Math.abs(x) > width / 2 - 17 || Math.abs(y) > height / 2 - 15 || puffAt(x, y, width, height) < 11) continue
      leather.add(turned([[4.2, 0], [4, 1], [2.6, 2.8], [0, 3.4]], 16, 1), chain(place, facing(x, y, puffAt(x, y, width, height) - 0.6)), 0.9)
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

/** An old reading chair: tufted leather, brass nails, and turned feet on brass wheels. */
function addChair({ leather, wood, brass }: Parts, place: Matrix4) {
  const { width, low } = CHAIR
  const add = (geometry: BufferGeometry, step: Matrix4, tint = 1) => { leather.add(geometry, chain(place, step), tint) }
  const nail = (x: number, y: number, z: number) => { brass.add(turned([[2.7, 0], [2.6, 0.4], [1.7, 1.5], [0, 1.9]], 10, 1), chain(place, facing(x, y, z))) }

  add(slab({ width: width - 34, height: 62, depth: 168, round: 8, bevel: 7 }), at(-(width - 34) / 2, low, 78), 0.94)
  // The back leans to the wall.
  const back = chain(at(0, low + 92, -52), turnX(-0.13))
  add(slab({ width: 232, height: 222, depth: 46, round: [64, 64, 10, 10], bevel: 19, steps: 6 }), chain(back, at(-116, -44, 10)))
  addTufts(leather, chain(place, back, at(0, 84, 5)), 186, 168)
  add(tube([[-106, -20, 11], [-107, 60, 12], [-104, 116, 12], [-86, 150, 12], [-56, 166, 12], [0, 170, 12], [56, 166, 12], [86, 150, 12], [104, 116, 12], [107, 60, 12], [106, -20, 11]], 2.6), back, 0.9)

  const roll = { radius: 29, height: 136 }
  for (const side of [-1, 1]) {
    const x = side * (width / 2 - 12)
    add(extrude(scroll(roll.radius - 5, roll.height - 5, 13), 160, 5, 5), at(x, low, -75))
    for (const { x: across, y } of scroll(roll.radius - 7, roll.height - 9, 11).getSpacedPoints(44)) if (y > 6) nail(x + across, low + y + 2, 84.6)
  }
  add(cushion(190, 50, 168), chain(at(0, low + 80, 16), turnX(0.03)), 1.2)
  add(slab({ width: 192, height: 40, depth: 8, round: 6, bevel: 3 }), at(-96, low + 4, 84))
  for (let index = 0; index <= 30; index++) nail(-90 + index * 6, low + 9, 84.2)

  for (const [x, z] of [[-width / 2 + 24, 66], [width / 2 - 24, 66], [-width / 2 + 34, -66], [width / 2 - 34, -66]] as const) {
    wood.addTurned(turned([[0, 13], [6, 13], [8, 18], [6.4, 22], [11, 30], [13, 39], [11, 48], [0, 48]], 28, 2), chain(place, at(x, 0, z)), Math.round(x + 200))
    brass.add(turned([[0, 9], [7.4, 9], [7.8, 14], [0, 14]], 24, 1), chain(place, at(x, 0, z)))
    brass.add(new CylinderGeometry(6.4, 6.4, 6, 24), chain(place, facing(x, 6.4, z)))
  }
}

/** A round table on one turned pillar with three feet. */
function addTable(wood: SolidBuilder, place: Matrix4) {
  const { height, radius } = TABLE
  wood.addTurned(turned([[0, height - 9], [radius - 3, height - 9], [radius, height - 6], [radius - 1.6, height - 4], [radius + 1, height - 2], [radius, height], [0, height]], 64, 2), place, 3, 1.05)
  wood.addTurned(turned([[0, 30], [10, 30], [15, 36], [15, 44], [9, 50], [7, 58], [12, 72], [15, 88], [12, 106], [7, 128], [6, 146], [10, 154], [7, 160], [12, 172], [20, height - 9], [0, height - 9]], 32, 2), place, 8, 0.98)
  const foot = new Shape()
  foot.moveTo(6, 30)
  foot.bezierCurveTo(26, 34, 32, 14, 50, 0)
  foot.lineTo(58, 0)
  foot.bezierCurveTo(52, 26, 34, 48, 6, 46)
  foot.lineTo(6, 30)
  for (let index = 0; index < 3; index++) wood.add(extrude(foot, 10, 1.6, 3).translate(0, 1.6, -5), chain(place, turnY(0.52 + index * 2.094)), 0.96, 14 + index)
}

/** A book lies with its pages down, as a reader leaves it for a minute. */
function addOpenBook(cover: SolidBuilder, pages: SolidBuilder, brass: SolidBuilder, place: Matrix4) {
  for (const side of [-1, 1]) {
    const half = chain(place, at(0, 13, 0), turnZ(-side * 0.3))
    cover.add(slab({ width: 40, height: 2, depth: 58, round: 0.8, bevel: 0.6, steps: 2 }), chain(half, at(side > 0 ? 0 : -40, 0, 29)))
    pages.add(slab({ width: 36, height: 5.4, depth: 53, round: 0.8, bevel: 0.5, steps: 2 }), chain(half, at(side > 0 ? 1 : -37, -5.6, 26.5)))
  }
  cover.add(new CylinderGeometry(5, 5, 58, 20, 1), chain(place, facing(0, 10.4, 0)))
  for (const z of [-20, 20]) brass.add(new CylinderGeometry(5.3, 5.3, 1.2, 20, 1), chain(place, facing(0, 10.4, z)))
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
      { geometry: parts.brass.build(), material: brass, name: 'chair' },
      { geometry: cover.build(), material: paintNamed(materials, 'cover'), name: 'chair' },
      { geometry: pages.build(), material: paintNamed(materials, 'pages'), name: 'chair' },
      shade(middle + PLACES.chair.x, PLACES.chair.z, 420, 330),
      shade(middle + PLACES.table.x, PLACES.table.z, 210, 190),
    ]
  },
}
