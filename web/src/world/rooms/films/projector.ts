import { BoxGeometry, CylinderGeometry, ExtrudeGeometry, LatheGeometry, Matrix4, Path, PlaneGeometry, Shape, TorusGeometry, Vector2, type BufferGeometry, type Material } from 'three'
import { hash } from '../../../design/noise.ts'
import { DRAW_ORDER } from '../../drawOrder.ts'
import { joinGeometries } from '../../objects/joinGeometries.ts'
import { at, facing } from '../../objects/parts.ts'
import { coarseForm } from '../../objects/plainShadow.ts'
import { SolidBuilder } from '../../objects/SolidBuilder.ts'
import type { Extension, Piece } from '../RoomDescription.ts'
import { filmStrip, filmWay, GATE, REEL, ribbonOnRim, ROLLER, TOOTHED } from './filmWay.ts'
import { CABLE_RADIUS, contactShade, floorCable, PLUG, SOCKET } from './floorCable.ts'
import { addSoftBlock, BRASS_SHADOW_CELL, drilledDisc, farFacets, farTurned, plain, softPlate, woundFilm, type SoftPlateForm } from './forms.ts'
import { paintOf } from './paints.ts'

/** The table: the height of its upper side, its size, and the places of its legs. */
const TABLE = { height: 262, width: 330, depth: 200, back: -236, legs: [[-138, -56], [138, -56], [-138, -214], [138, -214]] } as const
/** The front of the body of the projector. */
export const FRONT = -66
/** The shadow of the body doesn't show details that are smaller than this. */
const BODY_SHADOW_CELL = 4
/** The front of a reel. The film between its two discs is in line with the wheels. */
const REEL_Z = FRONT + 19.4
/** The arms of the reels start here. */
export const ARMS = [[-46, 218], [40, 218]] as const
const chain = (...steps: Matrix4[]) => steps.reduce((all, step) => all.multiply(step), new Matrix4())
const turnZ = (angle: number) => new Matrix4().makeRotationZ(angle)
const turnY = (angle: number) => new Matrix4().makeRotationY(angle)
const turnX = (angle: number) => new Matrix4().makeRotationX(angle)
/** Along X, from the right to the left. */
const toLeft = (x: number, y: number, z: number) => at(x, y, z).multiply(turnZ(Math.PI / 2))
/** A plate whose front is at z = 0. */
const front = (form: SoftPlateForm) => softPlate(form).translate(0, 0, -form.depth)

/** The pieces of the projector, one builder for each paint. */
export class Parts {
  readonly wood = new SolidBuilder()
  readonly brass = new SolidBuilder()
  readonly sage = new SolidBuilder()
  readonly graphite = new SolidBuilder()
  readonly dark = new SolidBuilder()
  readonly steel = new SolidBuilder()
  readonly ivory = new SolidBuilder()
  readonly orange = new SolidBuilder()
  /** The film in front of the plate, from reel to reel. */
  readonly film = new SolidBuilder()
  /** The film on the two reels. */
  readonly rolls = new SolidBuilder()
  /** The two discs of each reel and the cans on the lower board, of steel. */
  readonly discs = new SolidBuilder()
  /** The black tube of the lens. */
  readonly tube = new SolidBuilder()
  /** The plain forms of `discs`, `rolls`, and `tube`, for the shadow. */
  readonly plain = { discs: [] as BufferGeometry[], rolls: [] as BufferGeometry[], tube: [] as BufferGeometry[] }
  readonly glass = new SolidBuilder()
}

const block = (x: number, y: number, z: number, width: number, height: number, depth: number, bevel: number, seed = 1) => ({ x, y, z, width, height, depth, bevel, grain: 'x', seed }) as const

/** The numbers on the cans as strokes of a pen, from 0 to 1. */
const NUMBERS = {
  1: [[0.02, 0.7], [0.18, 0.8], [0.36, 1], [0.36, 0]],
  2: [[0.02, 0.74], [0.08, 0.9], [0.24, 1], [0.42, 0.97], [0.54, 0.84], [0.54, 0.68], [0.44, 0.5], [0.24, 0.27], [0.02, 0.02], [0.6, 0.02]],
} as const

/** A can of tinned steel for a reel: the lid goes over the body, and a paper label is on its rim. */
function addCan({ discs, ivory, dark, plain: shadows }: Parts, place: Matrix4, radius: number, turn: number, number: keyof typeof NUMBERS) {
  discs.add(farTurned([[0, 0], [radius - 1, 0], [radius, 0.8], [radius, 5.6], [radius + 1, 6], [radius + 1.2, 12], [radius + 0.4, 13.2], [radius - 6, 13.4], [radius - 7.4, 12.6], [radius * 0.5, 12.5], [0, 12.4]]), place)
  shadows.discs.push(plain(new CylinderGeometry(radius, radius - 1, 12, 40).translate(0, 6.1, 0)).applyMatrix4(place))
  // The label lies around the rim of the lid: the number of the reel, and a line for a title that nobody wrote.
  const [out, wide] = [radius + 1.25, 0.72]
  ivory.add(new CylinderGeometry(out, out, 4.6, 24, 1, true, turn - wide / 2, wide).translate(0, 9.2, 0), place)
  const rim = { radius: out + 0.1, from: turn - wide * 0.4 }
  dark.add(ribbonOnRim(NUMBERS[number].map(([x, y]) => [x * 3.5, 7.45 + y * 3.5] as const), rim, 0.62), place)
  dark.add(ribbonOnRim([[6.5, 7.9], [40, 7.9]], rim, 0.22, 10), place, 2.4)
}

/** A walnut table with thin legs and a lower board. */
function addTable(parts: Parts, place: Matrix4, middle: number, floor: number) {
  const { wood, brass } = parts
  const { height, width, depth, back, legs } = TABLE
  addSoftBlock(wood, { ...block(middle - width / 2, floor + height - 17, back, width, 17, depth, 6, 5), tint: 1.05 })
  addSoftBlock(wood, block(middle - 145, floor + 74, -216, 290, 11, 160, 4, 15), 3)
  for (const [x, z] of legs) {
    // The legs stand out a little.
    const lean = x * 0.00062
    wood.addTurned(new CylinderGeometry(9.5, 6, 222, 40), chain(place, at(x + lean * 110, 135, z), turnZ(lean)), 6 + Math.round(x))
    brass.add(farTurned([[0, -13], [4.8, -13], [5.4, -12.2], [6.5, 12], [6.1, 13], [5, 13.2]]), chain(place, at(x + lean * 225, 13.4, z), turnZ(lean)))
    brass.add(farTurned([[8, -2.6], [10, -2.4], [10.5, -1.6], [10.5, 1.6], [10, 2.4], [8, 2.6]]), chain(place, at(x, height - 20, z)))
  }
  // Two cans of film on the lower board.
  addCan(parts, chain(place, at(-46, 85, -138)), 74, 0.3, 2)
  addCan(parts, chain(place, at(-42, 98.4, -136)), 70, -0.2, 1)
}

/** A plain disc of a reel for its shadow, with the same windows. It is inside of the real disc and its round edge: the front is at z = 0, and the disc goes back by 1.6 mm. */
function plainDisc(radius: number, holes: { reach: number; radius: number; first: number; step: number; count: number }): BufferGeometry {
  const shape = new Shape().absarc(0, 0, radius, 0, Math.PI * 2)
  // The corners of a window are outside of the real circle, so its straight sides don't go into the window.
  const wide = holes.radius / Math.cos(Math.PI / (2 * WINDOW_SIDES))
  for (let hole = 0; hole < holes.count; hole++) {
    const angle = holes.first + hole * holes.step
    shape.holes.push(new Path().absarc(Math.cos(angle) * holes.reach, Math.sin(angle) * holes.reach, wide, 0, Math.PI * 2, true))
  }
  return plain(new ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false, curveSegments: WINDOW_SIDES }).translate(0, 0, -1.3))
}
/** Each round line of `plainDisc` has two times so many sides. */
const WINDOW_SIDES = 12

/** Two flanges with windows, the film between them, and the hub. */
function addReel({ steel, rolls, discs, dark, plain: shadows }: Parts, place: Matrix4, full: number) {
  const { radius } = REEL
  const holes = { reach: radius * 0.6, radius: radius * 0.255, first: 0.31, step: (Math.PI * 2) / 5, count: 5 }
  // The front is pressed sheet, so a line of light goes over it.
  const crown = 0.22
  for (const z of [0, -17]) {
    discs.add(drilledDisc({ radius, inner: 7.4, depth: 1.6, holes, bevel: 0.5, crown, parts: z === 0 ? 40 : 28, around: farFacets(radius), isBehind: z !== 0 }), chain(place, at(0, 0, z - 1.6)))
    discs.add(ring(radius - 0.8, 1.5), chain(place, at(0, 0, z - 0.8)))
    shadows.discs.push(plainDisc(radius, holes).applyMatrix4(chain(place, at(0, 0, z))))
  }
  // Each turn of the film has its own tone, because the light goes through it at another angle.
  rolls.add(woundFilm(radius * 0.26, radius * full, 14), chain(place, facing(0, 0, -9.4)), (x, _, z) => 0.62 + hash(Math.round(Math.hypot(x, z) / 1.3), 2, 9) * 0.76)
  shadows.rolls.push(plain(new CylinderGeometry(radius * full - 0.4, radius * full - 0.4, 13, 36)).applyMatrix4(chain(place, facing(0, 0, -9.4))))
  steel.add(rod(radius * 0.27, 17.4), chain(place, facing(0, 0, -9)))
  for (let screw = 0; screw < 3; screw++) dark.add(farTurned([[1.7, 0], [1.5, 0.7], [0, 0.9]]), chain(place, turnZ((screw * Math.PI * 2) / 3 + 0.9), facing(13.4, 0, 0)))
  steel.add(farTurned([[9, 0], [8.6, 2.4], [7.6, 3.4], [4.8, 4.4], [3.6, 6], [3.4, 8.2], [2.6, 9], [0, 9.2]]), chain(place, facing(0, 0, 0)))
}

const rod = (radius: number, long: number) => plain(new CylinderGeometry(radius, radius, long, farFacets(radius)))
const ring = (radius: number, thick: number) => plain(new TorusGeometry(radius, thick, 6, farFacets(radius)))

/** A knob or the cap of a roller: its side goes round into a face that is a little higher in the middle. */
const cap = (radius: number, high: number) => farTurned([[radius, 0], [radius, high * 0.55], [radius * 0.93, high * 0.82], [radius * 0.78, high * 0.94], [radius * 0.4, high], [0, high * 1.02]])

/** The cap of a wheel or a roller: a turned groove goes around the end of its axle. */
const axleCap = (radius: number, high: number) => farTurned([[radius, 0], [radius, high * 0.55], [radius * 0.92, high * 0.85], [radius * 0.8, high], [radius * 0.72, high * 0.95], [radius * 0.66, high * 0.7], [radius * 0.36, high * 0.74], [radius * 0.32, high * 1.1], [radius * 0.24, high * 1.24], [0, high * 1.3]])

/** The body with its film side to the reader, the lamp house with its slots, and the lens. */
export function addBody(parts: Parts, place: Matrix4) {
  const { sage, graphite, dark, steel, ivory, orange, tube, glass, plain: shadows } = parts
  const add = (to: SolidBuilder, geometry: BufferGeometry, step: Matrix4, tint = 1) => { to.add(geometry, chain(place, step), tint) }
  for (const x of [-98, 88]) for (const z of [FRONT - 12, FRONT - 106]) add(dark, farTurned([[0, 0], [9, 0], [10, 3], [8, 8], [0, 8]]), at(x, 0, z))
  // The base of hammered enamel has a line of chrome around its front.
  add(graphite, front({ width: 226, height: 20, depth: 134, round: 6, bevel: 4 }), at(-118, 7, FRONT + 8))
  add(steel, front({ width: 214, height: 1.8, depth: 3, round: 0.8, bevel: 0.5, corners: 4, steps: 3 }), at(-112, 21, FRONT + 8.8))
  add(sage, front({ width: 126, height: 206, depth: 112, round: [30, 12, 6, 6], bevel: 6, corners: 16, steps: 5 }), at(-66, 26, FRONT))
  add(ivory, front({ width: 104, height: 178, depth: 4, round: [20, 6, 4, 4], bevel: 1.2 }), at(-57, 38, FRONT + 3))
  add(sage, front({ width: 54, height: 152, depth: 118, round: [6, 24, 6, 6], bevel: 5, corners: 16, steps: 5 }), at(56, 26, FRONT + 3))
  // Behind the slats, the lamp house is black.
  add(dark, front({ width: 43, height: 92, depth: 1, round: 2.4, bevel: 0.3, corners: 5, steps: 2 }), at(61.5, 74, FRONT + 3.5))
  for (let index = 0; index < 10; index++) add(sage, front({ width: 40, height: 6.4, depth: 3.4, round: 1.6, bevel: 1, corners: 5, steps: 3 }), chain(at(63, 76 + index * 8.8, FRONT + 5.8), turnX(-0.42)))
  add(graphite, front({ width: 42, height: 9, depth: 70, round: 3, bevel: 2.4, corners: 8 }), at(62, 177, FRONT - 18))

  // The lens looks to the left: a barrel with rings, a deep black mouth, and the glass in it.
  const lens = [-66, 116, FRONT - 42] as const
  add(tube, farTurned([[0, 0], [27, 0], [27, 12], [21, 15], [21, 34], [24, 36], [24, 52], [21.4, 54], [21.4, 62], [25, 65], [26, 82], [24.6, 85], [23.2, 85], [22.4, 84], [21.8, 79], [20.6, 78.6], [20, 73], [0, 73]]), toLeft(...lens))
  const plainTube = [[0, 0.3], [26.7, 0.3], [26.7, 11.8], [20.7, 14.8], [20.7, 34], [23.7, 36], [23.7, 52], [21.1, 54], [21.1, 62], [24.7, 65], [25.7, 82], [23, 84.6], [0, 74]] as const
  shadows.tube.push(plain(new LatheGeometry(plainTube.map(([radius, high]) => new Vector2(radius, high)), 20)).applyMatrix4(chain(place, toLeft(...lens))))
  for (let ridge = 0; ridge < 30; ridge++) {
    const angle = (ridge / 30) * Math.PI * 2
    // The barrel hides the ridges at the back.
    if (Math.cos(angle) < -0.4) continue
    add(dark, front({ width: 13, height: 1.7, depth: 1.4, round: 0.4, bevel: 0.4, corners: 2, steps: 1 }), chain(at(...lens), new Matrix4().makeRotationX(angle), at(-51, -0.85, 24.9)))
  }
  for (const [out, radius] of [[13, 27.4], [35, 24.4], [53, 24.4], [64, 25.4], [84.6, 24.7]] as const) add(steel, ring(radius - 0.7, 0.9), chain(at(lens[0] - out, lens[1], lens[2]), new Matrix4().makeRotationY(Math.PI / 2)))
  // The front glass is a cap of a ball. Its edge is in the mouth.
  add(glass, farTurned(Array.from({ length: 9 }, (_, step) => {
    const angle = 0.62 * (1 - step / 8)
    return [Math.sin(angle) * 34.6, 73.4 + (Math.cos(angle) - Math.cos(0.62)) * 34.6] as const
  })), toLeft(...lens))

  // One knob, two switches, and the gate for the film.
  add(orange, farTurned([[13.6, 0], [13.6, 1.4], [12, 2.2], [11.8, 8.6], [11, 10.6], [9, 11.4], [0, 11.8]]), facing(84, 50, FRONT + 3))
  add(ivory, front({ width: 1.8, height: 8, depth: 1.2, round: 0.7, bevel: 0.3, corners: 4, steps: 2 }), at(83.1, 51.4, FRONT + 15.2))
  for (const x of [66, 100]) add(steel, cap(4.6, 7), facing(x, 68, FRONT + 3))
  // The film goes through the slit between a fixed block and a plate that presses it. The small knob opens the plate.
  const { x: slit, low, high } = GATE
  add(steel, front({ width: 9, height: high - low, depth: 14.4, round: 2.4, bevel: 1 }), at(slit - 0.4 - 9, low, FRONT + 17.2))
  add(steel, front({ width: 10, height: 46, depth: 14.4, round: 2.4, bevel: 1 }), at(slit + 0.4, 97, FRONT + 17.2))
  for (const y of [103, 137]) add(dark, farTurned([[1.5, 0], [1.3, 0.6], [0, 0.8]]), facing(slit + 5.4, y, FRONT + 17.1))
  add(orange, cap(4, 7), facing(slit + 5.4, 120, FRONT + 17))
}

/** The film goes from the left reel over wheels and rollers through the gate to the right one. */
function addFilmWay({ film, steel, dark }: Parts, place: Matrix4) {
  const add = (to: SolidBuilder, geometry: BufferGeometry, step: Matrix4) => { to.add(geometry, chain(place, step)) }
  for (const [x, y] of TOOTHED.places) {
    add(steel, rod(TOOTHED.radius, 14), facing(x, y, FRONT + 10))
    add(steel, axleCap(TOOTHED.radius + 0.7, 4), facing(x, y, FRONT + 17))
  }
  for (const [x, y] of [...ROLLER.guides, ...ROLLER.pressers]) {
    const isGuide = ROLLER.guides.some((guide) => guide[0] === x && guide[1] === y)
    add(dark, rod(ROLLER.radius, 15), facing(x, y, FRONT + 10.5))
    // The caps of a wheel and of the roller on it don't touch.
    add(steel, axleCap(isGuide ? 7.2 : 5.3, 3), facing(x, y, FRONT + 18))
  }
  film.add(filmStrip(filmWay()), chain(place, at(0, 0, FRONT + 10)))
}

function addReels(parts: Parts, place: Matrix4) {
  const { sage, steel } = parts
  REEL.places.forEach(([x, y], index) => {
    const [fromX, fromY] = ARMS[index] ?? ARMS[0]
    const [wide, high] = [x - fromX, y - fromY]
    sage.add(front({ width: 22, height: Math.hypot(wide, high) + 22, depth: 9, round: 11, bevel: 2.6, corners: 16 }).translate(-11, -11, 0), chain(place, at(fromX, fromY, FRONT - 12), turnZ(-Math.atan2(wide, high))))
    steel.add(cap(9.6, 5), chain(place, facing(fromX, fromY, FRONT - 12)))
    steel.add(rod(5, 44), chain(place, facing(x, y, FRONT)))
    addReel(parts, chain(place, at(x, y, REEL_Z), turnZ(index === 0 ? 0.2 : -0.5)), REEL.film[index] ?? 0.5)
  })
}

/** The cable leaves the side of the lamp house here, through a sleeve of rubber. */
const EXIT = { x: 110, y: TABLE.height + 44, z: -147 } as const
/** From the edge of the table up to the lamp house. The cable stays free of the round edge. */
const OVER_EDGE = [[172.5, TABLE.height - 16, -166], [168.5, TABLE.height + 3, -163], [158, TABLE.height + 22, -157], [141, TABLE.height + 37, -151], [122, EXIT.y - 0.6, -147.4], [EXIT.x - 4, EXIT.y, EXIT.z]] as const

/** The cable goes over the edge of the table and lies on the floor in a slack curve. Its plug is in a socket that two screws hold on the boards. */
function addCable({ dark, steel, ivory }: Parts, place: Matrix4) {
  dark.add(floorCable(OVER_EDGE), place)
  dark.add(farTurned([[6, -1], [6, 1.4], [5.2, 2.2], [4.5, 3], [4.1, 10], [3.6, 11.6], [CABLE_RADIUS, 12]]), chain(place, at(EXIT.x, EXIT.y, EXIT.z), turnZ(-Math.PI / 2)))
  const { radius, height, screws } = SOCKET
  const socket = chain(place, at(SOCKET.x, 0, SOCKET.z))
  ivory.add(farTurned([[radius, 0], [radius, height * 0.4], [radius - 0.7, height * 0.75], [radius - 2.2, height], [PLUG.radius + 2.6, height], [PLUG.radius + 2, height + 1.2], [PLUG.radius + 1, height + 1.2], [PLUG.radius + 0.6, height - 1], [0, height - 1]]), socket)
  for (const side of [-1, 1]) {
    const screw = chain(socket, turnY(0.5), at(side * screws, height, 0))
    steel.add(farTurned([[2.9, 0], [2.8, 0.6], [1.9, 1.3], [0, 1.6]]), screw)
    dark.add(new BoxGeometry(5, 0.5, 0.8), chain(screw, at(0, 1.5, 0)))
  }
  // The body of the plug is flat, and its sleeve goes out at the side, so the cable is on the floor at once.
  const plug = chain(socket, at(0, height, 0))
  const { radius: wide, height: high, axis, sleeve } = PLUG
  dark.add(farTurned([[wide, -0.8], [wide, high * 0.62], [wide - 0.8, high * 0.82], [wide - 2.6, high * 0.95], [wide - 5, high], [0, high * 1.02]]), plug)
  dark.add(farTurned([[5.4, 0], [5.2, wide], [4.6, wide + 4], [4.3, sleeve - 2], [3.9, sleeve - 0.6], [CABLE_RADIUS, sleeve]]), chain(plug, at(0, axis, 0), turnY(PLUG.turn), turnZ(-Math.PI / 2)))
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
    addCable(parts, at(middle, floor, 0))
    const table = new PlaneGeometry(430, 330).rotateX(-Math.PI / 2).translate(0, 0.35, -136)
    const shade: Piece = { geometry: joinGeometries([table, contactShade()]).translate(middle, floor, 0), material: materials.footShade, of: 'projector', castsShadow: false, receivesShadow: false }
    const { wood, brass, sage, graphite, dark, steel, ivory, orange, film, rolls, discs, tube, glass, plain: shadows } = parts
    const pieceOf = (builder: SolidBuilder, material: Material, shadowCell: number): Piece => ({ geometry: builder.build(), material, name: 'projector', shadowCell })
    /** A piece whose large round parts have plain forms in the shadow. */
    const joined = (builder: SolidBuilder, large: SolidBuilder, material: Material, plains: readonly BufferGeometry[]): Piece => {
      const small = builder.build()
      return { geometry: joinGeometries([small, large.build()]), material, name: 'projector', shadow: joinGeometries([coarseForm(small, BODY_SHADOW_CELL), ...plains]) }
    }
    return [
      // The wood and the brass are in one piece with the cabinet, see `StandingRoom.surround`.
      { geometry: wood.build(), material: materials.wood, name: 'projector', order: DRAW_ORDER.bookcase },
      { ...pieceOf(brass, materials.brass, BRASS_SHADOW_CELL), order: DRAW_ORDER.bookcase },
      // The body stands free, so its shadow doesn't show the small parts.
      pieceOf(sage, paintOf(materials, 'sage'), BODY_SHADOW_CELL),
      pieceOf(graphite, paintOf(materials, 'graphite'), BODY_SHADOW_CELL),
      joined(dark, tube, paintOf(materials, 'black'), shadows.tube),
      joined(steel, discs, paintOf(materials, 'chrome'), shadows.discs),
      pieceOf(ivory, paintOf(materials, 'ivory'), BODY_SHADOW_CELL),
      pieceOf(orange, paintOf(materials, 'orange'), BODY_SHADOW_CELL),
      { geometry: rolls.build(), material: paintOf(materials, 'stock'), name: 'projector', shadow: joinGeometries(shadows.rolls) },
      // The film is near to the front plate, and its holes show in its shadow, so it keeps its form. The glass is thin.
      pieceOf(film, paintOf(materials, 'stock'), 0),
      pieceOf(glass, paintOf(materials, 'glass'), 0),
      shade,
    ]
  },
}
