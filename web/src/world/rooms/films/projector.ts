import { CatmullRomCurve3, CylinderGeometry, Matrix4, PlaneGeometry, TorusGeometry, Vector3, type BufferGeometry } from 'three'
import { hash } from '../../../design/noise.ts'
import { at, facing, WALL_Z } from '../../objects/parts.ts'
import { tube } from '../../objects/shapes.ts'
import { SolidBuilder } from '../../objects/SolidBuilder.ts'
import { turned } from '../../objects/turned.ts'
import type { Extension, Piece } from '../RoomDescription.ts'
import { addSoftBlock, drilledDisc, ribbon, softPlate, woundFilm, type SoftPlateForm } from './forms.ts'
import { paintOf } from './paints.ts'

/** The table: the height of its upper side, its size, and the places of its legs. */
const TABLE = { height: 262, width: 330, depth: 200, back: -236, legs: [[-138, -56], [138, -56], [-138, -214], [138, -214]] } as const
/** The front of the body of the projector. */
const FRONT = -66
const REEL = { radius: 78, film: [0.88, 0.5], places: [[-78, 322], [92, 316]], z: FRONT + 23 } as const
/** The arms of the reels start here. */
const ARMS = [[-46, 218], [40, 218]] as const

const chain = (...steps: Matrix4[]) => steps.reduce((all, step) => all.multiply(step), new Matrix4())
const turnZ = (angle: number) => new Matrix4().makeRotationZ(angle)
const turnX = (angle: number) => new Matrix4().makeRotationX(angle)
/** Along X, from the right to the left. */
const toLeft = (x: number, y: number, z: number) => at(x, y, z).multiply(turnZ(Math.PI / 2))
/** A plate whose front is at z = 0. */
const front = (form: SoftPlateForm) => softPlate(form).translate(0, 0, -form.depth)

class Parts {
  readonly wood = new SolidBuilder()
  readonly brass = new SolidBuilder()
  readonly sage = new SolidBuilder()
  readonly graphite = new SolidBuilder()
  readonly dark = new SolidBuilder()
  readonly steel = new SolidBuilder()
  readonly ivory = new SolidBuilder()
  readonly orange = new SolidBuilder()
  readonly film = new SolidBuilder()
  readonly glass = new SolidBuilder()
}

const block = (x: number, y: number, z: number, width: number, height: number, depth: number, bevel: number, seed = 1) => ({ x, y, z, width, height, depth, bevel, grain: 'x', seed }) as const

/** A can of tinned steel for a reel: the lid goes over the body, and a paper label is on its rim. */
function addCan({ steel, ivory, dark }: Parts, place: Matrix4, radius: number, turn: number) {
  steel.add(turned([[0, 0], [radius - 1, 0], [radius, 0.8], [radius, 5.6], [radius + 1, 6], [radius + 1.2, 12], [radius + 0.4, 13.2], [radius - 6, 13.4], [radius - 7.4, 12.6], [radius * 0.5, 12.5], [0, 12.4]], 80, 1), place)
  // The label lies around the rim of the lid, and its two lines are the writing.
  const label = (high: number, middle: number, out: number, wide: number) => new CylinderGeometry(radius + 1.25 + out, radius + 1.25 + out, high, 24, 1, true, turn - wide / 2, wide).translate(0, middle, 0)
  ivory.add(label(4.6, 9.2, 0, 0.72), place)
  dark.add(label(0.5, 10.3, 0.06, 0.5), place)
  dark.add(label(0.35, 8.4, 0.06, 0.58), place)
}

/** A walnut table with thin legs and a lower board. */
function addTable(parts: Parts, place: Matrix4, middle: number, floor: number) {
  const { wood, brass } = parts
  const { height, width, depth, back, legs } = TABLE
  addSoftBlock(wood, { ...block(middle - width / 2, floor + height - 17, back, width, 17, depth, 6, 5), tint: 1.05 }, 5)
  addSoftBlock(wood, block(middle - 145, floor + 74, -216, 290, 11, 160, 4, 15))
  for (const [x, z] of legs) {
    // The legs stand out a little.
    const lean = x * 0.00062
    wood.addTurned(new CylinderGeometry(9.5, 6, 222, 40), chain(place, at(x + lean * 110, 135, z), turnZ(lean)), 6 + Math.round(x))
    brass.add(turned([[0, -13], [4.8, -13], [5.4, -12.2], [6.5, 12], [6.1, 13], [5, 13.2]], 40, 1), chain(place, at(x + lean * 225, 13.4, z), turnZ(lean)))
    brass.add(turned([[8, -2.6], [10, -2.4], [10.5, -1.6], [10.5, 1.6], [10, 2.4], [8, 2.6]], 40, 1), chain(place, at(x, height - 20, z)))
  }
  // Two cans of film on the lower board.
  addCan(parts, chain(place, at(-46, 85, -138)), 74, 0.3)
  addCan(parts, chain(place, at(-42, 98.4, -136)), 70, -0.2)
}

/** Two flanges with windows, the film between them, and the hub. */
function addReel({ steel, film, dark }: Parts, place: Matrix4, full: number) {
  const { radius } = REEL
  const holes = { reach: radius * 0.6, radius: radius * 0.255, first: 0.31, step: (Math.PI * 2) / 5, count: 5 }
  for (const z of [0, -17]) {
    steel.add(drilledDisc({ radius, inner: radius * 0.2, depth: 1.6, holes, bevel: 0.5, parts: 28 }), chain(place, at(0, 0, z - 1.6)))
    steel.add(new TorusGeometry(radius - 0.8, 1.5, 6, 72), chain(place, at(0, 0, z - 0.8)))
  }
  // Each turn of the film has its own tone, because the light goes through it at another angle.
  film.add(woundFilm(radius * 0.26, radius * full, 14), chain(place, facing(0, 0, -9.4)), (x, _, z) => 0.62 + hash(Math.round(Math.hypot(x, z) / 1.3), 2, 9) * 0.76)
  steel.add(new CylinderGeometry(radius * 0.27, radius * 0.27, 17.4, 48), chain(place, facing(0, 0, -9)))
  for (let screw = 0; screw < 3; screw++) dark.add(turned([[1.7, 0], [1.5, 0.7], [0, 0.9]], 20, 1), chain(place, turnZ((screw * Math.PI * 2) / 3 + 0.9), facing(13.4, 0, 0)))
  steel.add(turned([[9, 0], [8.6, 2.4], [7.6, 3.4], [4.8, 4.4], [3.6, 6], [3.4, 8.2], [2.6, 9], [0, 9.2]], 40, 2), chain(place, facing(0, 0, 0)))
}

/** A knob or the cap of a roller: its side goes round into a face that is a little higher in the middle. */
const cap = (radius: number, high: number) => turned([[radius, 0], [radius, high * 0.55], [radius * 0.93, high * 0.82], [radius * 0.78, high * 0.94], [radius * 0.4, high], [0, high * 1.02]], Math.max(28, Math.round(radius * 3.6)), 2)

/** The body with its film side to the reader, the lamp house with its slots, and the lens. */
function addBody(parts: Parts, place: Matrix4) {
  const { sage, graphite, dark, steel, ivory, orange, glass } = parts
  const add = (to: SolidBuilder, geometry: BufferGeometry, step: Matrix4, tint = 1) => { to.add(geometry, chain(place, step), tint) }
  for (const x of [-98, 88]) for (const z of [FRONT - 12, FRONT - 106]) add(dark, turned([[0, 0], [9, 0], [10, 3], [8, 8], [0, 8]], 32, 1), at(x, 0, z))
  // The base of hammered enamel has a line of chrome around its front.
  add(graphite, front({ width: 226, height: 20, depth: 134, round: 6, bevel: 4 }), at(-118, 7, FRONT + 8))
  add(steel, front({ width: 214, height: 1.8, depth: 3, round: 0.8, bevel: 0.5, corners: 4, steps: 3 }), at(-112, 21, FRONT + 8.8))
  add(sage, front({ width: 126, height: 206, depth: 112, round: [30, 12, 6, 6], bevel: 6, corners: 16, steps: 7 }), at(-66, 26, FRONT))
  add(ivory, front({ width: 104, height: 178, depth: 4, round: [20, 6, 4, 4], bevel: 1.2 }), at(-57, 38, FRONT + 3))
  add(sage, front({ width: 54, height: 152, depth: 118, round: [6, 24, 6, 6], bevel: 5, corners: 16, steps: 7 }), at(56, 26, FRONT + 3))
  // Behind the slats, the lamp house is black.
  add(dark, front({ width: 43, height: 92, depth: 1, round: 2.4, bevel: 0.3, corners: 5, steps: 2 }), at(61.5, 74, FRONT + 3.5))
  for (let index = 0; index < 10; index++) add(sage, front({ width: 40, height: 6.4, depth: 3.4, round: 1.6, bevel: 1, corners: 5, steps: 3 }), chain(at(63, 76 + index * 8.8, FRONT + 5.8), turnX(-0.42)))
  add(graphite, front({ width: 42, height: 9, depth: 70, round: 3, bevel: 2.4, corners: 8 }), at(62, 177, FRONT - 18))

  // The lens looks to the left: a barrel with rings, a deep black mouth, and the glass in it.
  const lens = [-66, 116, FRONT - 42] as const
  add(dark, turned([[0, 0], [27, 0], [27, 12], [21, 15], [21, 34], [24, 36], [24, 52], [21.4, 54], [21.4, 62], [25, 65], [26, 82], [24.6, 85], [23.2, 85], [22.4, 84], [21.8, 79], [20.6, 78.6], [20, 73], [0, 73]], 72, 1), toLeft(...lens))
  for (let ridge = 0; ridge < 40; ridge++) {
    const angle = (ridge / 40) * Math.PI * 2
    add(dark, front({ width: 13, height: 1.7, depth: 1.4, round: 0.4, bevel: 0.4, corners: 2, steps: 1 }), chain(at(...lens), new Matrix4().makeRotationX(angle), at(-51, -0.85, 24.9)))
  }
  for (const [out, radius] of [[13, 27.4], [35, 24.4], [53, 24.4], [64, 25.4], [84.6, 24.7]] as const) add(steel, new TorusGeometry(radius - 0.7, 0.9, 6, 56), chain(at(lens[0] - out, lens[1], lens[2]), new Matrix4().makeRotationY(Math.PI / 2)))
  // The front glass is a cap of a ball. Its edge is in the mouth.
  add(glass, turned(Array.from({ length: 9 }, (_, step) => {
    const angle = 0.62 * (1 - step / 8)
    return [Math.sin(angle) * 34.6, 73.4 + (Math.cos(angle) - Math.cos(0.62)) * 34.6] as const
  }), 72, 1), toLeft(...lens))

  // One knob, two switches, and the gate for the film.
  add(orange, turned([[13.6, 0], [13.6, 1.4], [12, 2.2], [11.8, 8.6], [11, 10.6], [9, 11.4], [0, 11.8]], 64, 2), facing(84, 50, FRONT + 3))
  add(ivory, front({ width: 1.8, height: 8, depth: 1.2, round: 0.7, bevel: 0.3, corners: 4, steps: 2 }), at(83.1, 51.4, FRONT + 15.2))
  for (const x of [66, 100]) add(steel, cap(4.6, 7), facing(x, 68, FRONT + 3))
  add(steel, front({ width: 15, height: 72, depth: 8, round: 3, bevel: 1.2 }), at(-52, 80, FRONT + 9))
  add(steel, front({ width: 11, height: 30, depth: 4, round: 2, bevel: 0.8 }), at(-50, 101, FRONT + 12.4))
  add(orange, cap(6, 9), facing(-44.6, 90, FRONT + 9))
}

/** The film goes from the left reel over wheels and rollers through the gate to the right one. */
function addFilmWay({ film, steel, dark }: Parts, place: Matrix4) {
  const add = (to: SolidBuilder, geometry: BufferGeometry, step: Matrix4) => { to.add(geometry, chain(place, step)) }
  for (const [x, y] of [[-8, 182], [-8, 74]] as const) {
    add(steel, new CylinderGeometry(13, 13, 14, 64), facing(x, y, FRONT + 10))
    add(steel, cap(15.4, 4), facing(x, y, FRONT + 17))
  }
  for (const [x, y] of [[-34, 196], [14, 198], [16, 60], [-30, 56], [26, 88]] as const) {
    add(dark, new CylinderGeometry(6, 6, 15, 36), facing(x, y, FRONT + 11))
    add(steel, cap(7.2, 3), facing(x, y, FRONT + 18))
  }
  const [[leftX, leftY], [rightX, rightY]] = REEL.places
  const { radius } = REEL
  const way = [[leftX - radius * 0.62, leftY - 8], [leftX - radius * 0.5, leftY - 34], [-54, 240], [-41, 204], [-30, 189.6], [-18, 192], [-7, 196], [5, 189], [6, 176], [-4, 168], [-22, 172], [-40, 168], [-45, 152], [-45, 122], [-45, 88], [-42, 72], [-34, 62], [-26, 62], [-16, 63], [-7, 60], [4, 66], [10, 55], [18, 53], [23, 62], [32, 84], [54, 170], [80, 262], [rightX - 14, rightY - radius * 0.5]] as const
  const line = new CatmullRomCurve3(way.map(([x, y]) => new Vector3(x, y, 0)), false, 'centripetal')
  line.arcLengthDivisions = 600
  add(film, ribbon(line, 260, 12.6, 0.4), at(0, 0, FRONT + 10))
}

function addReels(parts: Parts, place: Matrix4) {
  const { sage, steel } = parts
  REEL.places.forEach(([x, y], index) => {
    const [fromX, fromY] = ARMS[index] ?? ARMS[0]
    const [wide, high] = [x - fromX, y - fromY]
    sage.add(front({ width: 22, height: Math.hypot(wide, high) + 22, depth: 9, round: 11, bevel: 2.6, corners: 16 }).translate(-11, -11, 0), chain(place, at(fromX, fromY, FRONT - 12), turnZ(-Math.atan2(wide, high))))
    steel.add(cap(9.6, 5), chain(place, facing(fromX, fromY, FRONT - 12)))
    steel.add(new CylinderGeometry(5, 5, 44, 32), chain(place, facing(x, y, FRONT)))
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
    parts.dark.add(tube([[106, top + 30, -146], [134, top + 22, -156], [156, top + 6, -162], [171, top - 14, -166], [172, floor + 120, -176], [176, floor + 20, -182], [190, floor + 4.4, -188], [208, floor + 4, -216], [212, floor + 5, WALL_Z + 6]].map(([x = 0, y = 0, z = 0]) => [middle + x, y, z] as const), 2.7, 14, 14), new Matrix4())
    const shade: Piece = { geometry: new PlaneGeometry(430, 330).rotateX(-Math.PI / 2).translate(middle, floor + 0.35, -136), material: materials.footShade, castsShadow: false, receivesShadow: false }
    const { wood, brass, sage, graphite, dark, steel, ivory, orange, film, glass } = parts
    // These parts lie on the ones with a shadow, so nobody sees their own. The parts that a narrow window doesn't show keep it: then the
    // graphics card has them before the window gets wider.
    const small = new Set([brass, graphite, ivory])
    return [
      ...([[wood, materials.wood], [brass, materials.brass], [sage, paintOf(materials, 'sage')], [graphite, paintOf(materials, 'graphite')], [dark, paintOf(materials, 'black')], [steel, paintOf(materials, 'chrome')], [ivory, paintOf(materials, 'ivory')], [orange, paintOf(materials, 'orange')], [film, paintOf(materials, 'stock')], [glass, paintOf(materials, 'glass')]] as const)
        .map(([builder, material]) => ({ geometry: builder.build(), material, name: 'projector', castsShadow: !small.has(builder) })),
      shade,
    ]
  },
}
