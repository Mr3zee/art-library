import { CylinderGeometry, Matrix4, PlaneGeometry, TorusGeometry, type BufferGeometry } from 'three'
import { at, facing, WALL_Z } from '../../objects/parts.ts'
import { slab, tube } from '../../objects/shapes.ts'
import { SolidBuilder } from '../../objects/SolidBuilder.ts'
import { turned } from '../../objects/turned.ts'
import type { Extension, Piece } from '../RoomDescription.ts'
import { paintOf } from './paints.ts'

/** The table: the height of its upper side, its size, and the places of its legs. */
const TABLE = { height: 262, width: 330, depth: 200, back: -236, legs: [[-138, -56], [138, -56], [-138, -214], [138, -214]] } as const
/** The front of the body of the projector. */
const FRONT = -66
const REEL = { radius: 78, film: [0.74, 0.5], places: [[-78, 322], [92, 316]], z: FRONT + 23 } as const
/** The arms of the reels start here. */
const ARMS = [[-46, 218], [40, 218]] as const

const chain = (...steps: Matrix4[]) => steps.reduce((all, step) => all.multiply(step), new Matrix4())
const turnZ = (angle: number) => new Matrix4().makeRotationZ(angle)
const turnX = (angle: number) => new Matrix4().makeRotationX(angle)
/** Along X, from the right to the left. */
const toLeft = (x: number, y: number, z: number) => at(x, y, z).multiply(turnZ(Math.PI / 2))

class Parts {
  readonly wood = new SolidBuilder()
  readonly brass = new SolidBuilder()
  readonly sage = new SolidBuilder()
  readonly dark = new SolidBuilder()
  readonly steel = new SolidBuilder()
  readonly ivory = new SolidBuilder()
  readonly orange = new SolidBuilder()
  readonly film = new SolidBuilder()
}

const block = (x: number, y: number, z: number, width: number, height: number, depth: number, bevel: number, seed = 1) => ({ x, y, z, width, height, depth, bevel, grain: 'x', seed }) as const

/** A walnut table with thin legs and a lower board. */
function addTable({ wood, brass }: Parts, place: Matrix4, middle: number, floor: number) {
  const { height, width, depth, back, legs } = TABLE
  wood.block({ ...block(middle - width / 2, floor + height - 17, back, width, 17, depth, 6, 5), tint: 1.05 })
  wood.block(block(middle - 145, floor + 74, -216, 290, 11, 160, 4, 15))
  for (const [x, z] of legs) {
    // The legs stand out a little.
    const lean = x * 0.00062
    wood.addTurned(new CylinderGeometry(9.5, 6, 222, 24), chain(place, at(x + lean * 110, 135, z), turnZ(lean)), 6 + Math.round(x))
    brass.add(new CylinderGeometry(6.4, 5.4, 26, 24), chain(place, at(x + lean * 225, 13.4, z), turnZ(lean)))
    brass.add(new CylinderGeometry(10.4, 10.4, 5, 24), chain(place, at(x, height - 20, z)))
  }
  // Two cans of film on the lower board.
  for (const [y, radius] of [[85, 74], [99, 70]] as const) brass.add(turned([[0, 0], [radius, 0], [radius + 0.8, 1.4], [radius + 0.8, 6], [radius + 1.6, 6.4], [radius + 1.6, 11.4], [radius, 13], [radius - 8, 13], [radius - 9, 12.2], [0, 12.2]], 56, 1), chain(place, at(-46, y, -138)), 0.8)
}

/** Two flanges with windows, the film between them, and the hub. */
function addReel({ steel, film }: Parts, place: Matrix4, full: number) {
  const { radius } = REEL
  const holes = Array.from({ length: 5 }, (_, index) => {
    const angle = (index / 5) * Math.PI * 2 + 0.31
    return [radius + Math.cos(angle) * radius * 0.6, radius + Math.sin(angle) * radius * 0.6, radius * 0.255] as const
  })
  for (const z of [0, -17]) {
    steel.add(slab({ width: 2 * radius, height: 2 * radius, depth: 1.6, round: radius - 0.01, bevel: 0.6, holes, steps: 5 }), chain(place, at(-radius, -radius, z)))
    steel.add(new TorusGeometry(radius - 0.8, 1.5, 8, 72), chain(place, at(0, 0, z - 0.8)))
  }
  film.add(new CylinderGeometry(radius * full, radius * full, 14, 72), chain(place, facing(0, 0, -9.4)))
  steel.add(new CylinderGeometry(radius * 0.27, radius * 0.27, 20, 40), chain(place, facing(0, 0, -9)))
  steel.add(turned([[9, 0], [8, 3.4], [4.4, 5], [3.4, 8.6], [0, 9]], 28, 1), chain(place, facing(0, 0, 1)))
}

/** A ring with a face to the reader. */
const cap = (radius: number, high: number) => turned([[radius, 0], [radius * 0.86, high * 0.8], [radius * 0.24, high], [0, high]], 32, 1)

/** The body with its film side to the reader, the lamp house with its slots, and the lens. */
function addBody(parts: Parts, place: Matrix4) {
  const { sage, dark, steel, ivory, orange } = parts
  const add = (to: SolidBuilder, geometry: BufferGeometry, step: Matrix4, tint = 1) => { to.add(geometry, chain(place, step), tint) }
  for (const x of [-98, 88]) for (const z of [FRONT - 12, FRONT - 106]) add(dark, turned([[0, 0], [9, 0], [10, 3], [8, 8], [0, 8]], 24, 1), at(x, 0, z))
  add(dark, slab({ width: 226, height: 20, depth: 134, round: 6, bevel: 3 }), at(-118, 7, FRONT + 8))
  add(sage, slab({ width: 126, height: 206, depth: 112, round: [30, 12, 6, 6], bevel: 6 }), at(-66, 26, FRONT))
  add(ivory, slab({ width: 104, height: 178, depth: 4, round: [20, 6, 4, 4], bevel: 1.2 }), at(-57, 38, FRONT + 3))
  add(sage, slab({ width: 54, height: 152, depth: 118, round: [6, 24, 6, 6], bevel: 5 }), at(56, 26, FRONT + 3))
  add(dark, slab({ width: 40, height: 88, depth: 1, round: 2, bevel: 0.2 }), at(63, 76, FRONT + 3.6))
  for (let index = 0; index < 10; index++) add(sage, slab({ width: 40, height: 6.4, depth: 3.4, round: 2, bevel: 0.8, steps: 2 }), chain(at(63, 76 + index * 8.8, FRONT + 5.8), turnX(-0.42)))
  add(dark, slab({ width: 42, height: 9, depth: 70, round: 3 }), at(62, 177, FRONT - 18))

  const lens = [-66, 116, FRONT - 42] as const
  add(dark, turned([[0, 0], [27, 0], [27, 12], [21, 15], [21, 34], [24, 36], [24, 52], [21.4, 54], [21.4, 62], [25, 65], [26, 82], [24, 85], [22, 85], [21, 80], [0, 78]], 56, 1), toLeft(...lens))
  for (const [out, radius] of [[13, 27.4], [35, 24.4], [53, 24.4], [64, 25.4], [84, 26]] as const) add(steel, new TorusGeometry(radius - 0.7, 0.9, 8, 56), chain(at(lens[0] - out, lens[1], lens[2]), new Matrix4().makeRotationY(Math.PI / 2)))

  // One knob, two switches, and the gate for the film.
  add(orange, cap(13, 12), facing(84, 50, FRONT + 4))
  add(ivory, slab({ width: 2, height: 9, depth: 1.4, round: 0.4, bevel: 0.2, steps: 1 }), at(83, 51, FRONT + 17.2))
  for (const x of [66, 100]) add(steel, cap(4.6, 7), facing(x, 68, FRONT + 4))
  add(steel, slab({ width: 15, height: 72, depth: 8, round: 3 }), at(-52, 80, FRONT + 9))
  add(steel, slab({ width: 11, height: 30, depth: 4, round: 2 }), at(-50, 101, FRONT + 12))
  add(orange, cap(6, 9), facing(-44.6, 90, FRONT + 11))
}

/** The film goes from the left reel over wheels and rollers through the gate to the right one. */
function addFilmWay({ film, steel, dark }: Parts, place: Matrix4) {
  const add = (to: SolidBuilder, geometry: BufferGeometry, step: Matrix4) => { to.add(geometry, chain(place, step)) }
  for (const [x, y] of [[-8, 182], [-8, 74]] as const) {
    add(steel, new CylinderGeometry(13, 13, 14, 36), facing(x, y, FRONT + 10))
    add(steel, cap(15.4, 4), facing(x, y, FRONT + 17))
  }
  for (const [x, y] of [[-34, 196], [14, 198], [16, 60], [-30, 56], [26, 88]] as const) {
    add(dark, new CylinderGeometry(6, 6, 15, 24), facing(x, y, FRONT + 11))
    add(steel, cap(7.2, 3), facing(x, y, FRONT + 18))
  }
  const [[leftX, leftY], [rightX, rightY]] = REEL.places
  const { radius } = REEL
  const way = [[leftX - radius * 0.62, leftY - 8], [leftX - radius * 0.5, leftY - 34], [-54, 240], [-41, 204], [-30, 189.6], [-18, 192], [-7, 196], [5, 189], [6, 176], [-4, 168], [-22, 172], [-40, 168], [-45, 152], [-45, 122], [-45, 88], [-42, 72], [-34, 62], [-26, 62], [-16, 63], [-7, 60], [4, 66], [10, 55], [18, 53], [23, 62], [32, 84], [54, 170], [80, 262], [rightX - 14, rightY - radius * 0.5]] as const
  // A round wire that is wide along Z is a strip.
  add(film, tube(way.map(([x, y]) => [x, y, 0]), 1.1, 5, 6), at(0, 0, FRONT + 10).multiply(new Matrix4().makeScale(1, 1, 6.4)))
}

function addReels(parts: Parts, place: Matrix4) {
  const { sage, steel } = parts
  REEL.places.forEach(([x, y], index) => {
    const [fromX, fromY] = ARMS[index] ?? ARMS[0]
    const [wide, high] = [x - fromX, y - fromY]
    sage.add(slab({ width: 22, height: Math.hypot(wide, high) + 22, depth: 9, round: 11, bevel: 2.6 }).translate(-11, -11, 0), chain(place, at(fromX, fromY, FRONT - 12), turnZ(-Math.atan2(wide, high))))
    steel.add(cap(9.6, 5), chain(place, facing(fromX, fromY, FRONT - 12)))
    steel.add(new CylinderGeometry(5, 5, 44, 24), chain(place, facing(x, y, FRONT)))
    addReel(parts, chain(place, at(x, y, REEL.z), turnZ(index === 0 ? 0.2 : -0.5)), REEL.film[index] ?? 0.5)
  })
}

/** The end of the film room: a projector for 16 mm film on its table. It looks to the left. */
export const projector: Extension = {
  build: (middle, { floor }, materials): Piece[] => {
    const parts = new Parts()
    addTable(parts, at(middle, floor, 0), middle, floor)
    const place = at(middle, floor + TABLE.height, 0)
    addBody(parts, place)
    addFilmWay(parts, place)
    addReels(parts, place)
    // The cable goes over the edge of the table to the wall.
    const top = floor + TABLE.height
    parts.dark.add(tube([[106, top + 30, -146], [134, top + 22, -156], [156, top + 6, -162], [171, top - 14, -166], [172, floor + 120, -176], [176, floor + 20, -182], [190, floor + 4.4, -188], [208, floor + 4, -216], [212, floor + 5, WALL_Z + 6]].map(([x = 0, y = 0, z = 0]) => [middle + x, y, z] as const), 2.7, 8, 8), new Matrix4())
    const shade: Piece = { geometry: new PlaneGeometry(430, 330).rotateX(-Math.PI / 2).translate(middle, floor + 0.35, -136), material: materials.footShade, castsShadow: false, receivesShadow: false }
    const { wood, brass, sage, dark, steel, ivory, orange, film } = parts
    return [
      ...([[wood, materials.wood], [brass, materials.brass], [sage, paintOf(materials, 'sage')], [dark, paintOf(materials, 'black')], [steel, paintOf(materials, 'chrome')], [ivory, paintOf(materials, 'ivory')], [orange, paintOf(materials, 'orange')], [film, paintOf(materials, 'film')]] as const)
        .map(([builder, material]) => ({ geometry: builder.build(), material, name: 'projector' })),
      shade,
    ]
  },
}
