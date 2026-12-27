import { BufferAttribute, BufferGeometry, Matrix4, PlaneGeometry, SphereGeometry, Vector3 } from 'three'
import { hash } from '../../design/noise.ts'
import { DESK } from '../deskPlan.ts'
import { LiveForm, type Patch } from './LiveForm.ts'
import { at } from './parts.ts'
import { GRAIN_TILE, SolidBuilder } from './SolidBuilder.ts'

/** The desk goes on beyond a very wide window, also while the reader is at the keeper's side at its left. */
export const ENDS = { left: -1800, right: 1500 } as const
/** The thickness of the desk top. */
export const TOP = 12
/** A half of the slot in the desk top, and the round brass bead around it. The slot has space for two cards. */
export const SLOT = { width: 103, depth: 4.6, rim: 5.6, height: 1.2, round: 2 } as const
/** The front of the desk is behind the edge of the top, so the top throws a shadow on it. */
export const APRON = { z: 164, depth: 12, bottom: -64 } as const
export const FRONT = APRON.z + APRON.depth
const FLOOR = -460
/** The posts divide the front into equal parts, and the drawer is one of them. */
export const POST = { width: 56, pitch: 390, proud: 2 } as const
/** The desk is nearer than the bookcase, and its wood has the same grain on the window. */
const GRAIN = 2.1
/** The picture of the wood starts again after this length, so no board is longer. */
export const LONGEST_BOARD = GRAIN_TILE.length / GRAIN - 25
/** The worked edge of the top as [z, y], from below: a flat lower side, a small step, and a round nose. */
const NOSE = [[176, -12], [191.6, -12], [192, -11.6], [192, -10.4], [193.4, -10.2], [196.6, -9.2], [199, -6.9], [200, -4], [199.6, -1.7], [198.4, -0.4], [196.6, 0], [176, 0]] as const
/** The half-round bar below the drawer. */
const BEAD = [[170, -63.4], [179.4, -63.4], [180.6, -62.7], [181.2, -61.4], [180.6, -60.1], [179.4, -59.4], [170, -59.4]] as const
const FOOT = [[170, -460], [189, -460], [189, -436], [188, -434.6], [185, -433], [183.4, -430.6], [183, -428], [170, -428]] as const

/** Makes the grain of the wood finer. */
export function fineGrain(geometry: BufferGeometry): BufferGeometry {
  const uv = geometry.getAttribute('uv')
  for (let index = 0; index < uv.count; index++) uv.setXY(index, uv.getX(index) * GRAIN, uv.getY(index) * GRAIN)
  return geometry
}

/** Divides a length into boards. @param shift moves the joints, so they aren't in one line with the ones of the next row */
export function boardsOf(from: number, to: number, shift: number): (readonly [from: number, to: number])[] {
  const joints = [from]
  for (let next = from + LONGEST_BOARD * (0.45 + 0.55 * shift); next < to - 60; next += LONGEST_BOARD) joints.push(next)
  return joints.map((start, index) => [start, joints[index + 1] ?? to] as const)
}

/** The middle of each post that the desk has. */
export const postsOf = (): number[] => {
  const first = POST.pitch / 2
  const count = Math.floor((ENDS.right + first - ENDS.left) / POST.pitch)
  return Array.from({ length: count }, (_, index) => first - POST.pitch * (Math.ceil((first - ENDS.left) / POST.pitch) - 1) + index * POST.pitch).filter((x) => x < ENDS.right)
}

const STILL = new Matrix4()
/**
 * A board of the desk top with the grain of a block of `SolidBuilder`. It has only its upper side: the other boards, the bars, and the brass hide
 * the other sides. The corners of its lower side show the collision check how thick it is.
 */
function addStave(wood: SolidBuilder, from: number, to: number, back: number, front: number, seed: number) {
  const [middleX, middleZ] = [(from + to) / 2, (back + front) / 2]
  const corners = [0, -TOP].flatMap((y) => ([[from, front], [to, front], [to, back], [from, back]] as const).map(([x, z]) => [x, y, z] as const))
  const stave = new BufferGeometry()
  stave.setAttribute('position', new BufferAttribute(new Float32Array(corners.flat()), 3))
  stave.setAttribute('normal', new BufferAttribute(new Float32Array(corners.flatMap(() => [0, 1, 0])), 3))
  // `add` makes a picture 10 times longer and 5 times wider.
  stave.setAttribute('uv', new BufferAttribute(new Float32Array(corners.flatMap(([x, , z]) => [((x - middleX) / GRAIN_TILE.length) * 10, ((z - middleZ) / GRAIN_TILE.width) * 5])), 2))
  stave.setIndex([0, 1, 2, 0, 2, 3])
  wood.add(stave, STILL, 0.93 + hash(seed, 1, 5) * 0.14, seed)
}

/** A half of the narrow joint between the ends of two boards, and its floor, which is wider because the reader looks into the joint from the side. */
const JOINT = { half: 0.35, wide: 5, behind: 14, deep: 0.5 }
function addJoint(wood: SolidBuilder, x: number, back: number, front: number) {
  const far = Math.max(DESK.back, back - JOINT.behind)
  const floor = new PlaneGeometry(2 * JOINT.wide, front - far).rotateX(-Math.PI / 2)
  const position = floor.getAttribute('position')
  // At the back edge of the desk, the floor goes up to the top, or the wall would show through the joint.
  if (far === DESK.back) for (let index = 0; index < position.count; index++) if (position.getZ(index) < 0) position.setY(index, JOINT.deep - 0.03)
  wood.add(floor, at(x, -JOINT.deep, (far + front) / 2), 0.22)
}

/**
 * The bar around the front edge. The light falls flat over its round side, and there the open pores of the wood look like cracks. So this bar has
 * finer wood, with thin and short pores.
 */
function buildNose(): BufferGeometry {
  const bar = new SolidBuilder()
  bar.molding(NOSE, ENDS.left, ENDS.right, 859)
  const nose = bar.build()
  const uv = nose.getAttribute('uv')
  // `add` makes a picture 10 times longer and 5 times wider.
  for (let index = 0; index < uv.count; index++) uv.setXY(index, uv.getX(index) * FINER.along * 10, uv.getY(index) * FINER.across * 5)
  return nose
}
const FINER = { along: 4.3, across: 2.6 }

/** The top from staves with a bar around its front edge, and the front from posts, rails, and panels. */
export function addDesk(wood: SolidBuilder) {
  let seed = 811
  const { left, right } = ENDS
  const stave = (from: number, to: number, back: number, front: number) => {
    const [start, end] = [from === left ? 0 : JOINT.half, to === right ? 0 : JOINT.half]
    addStave(wood, from + start, to - end, back, front, seed++)
    if (start > 0) addJoint(wood, from, back, front)
  }
  const rows = [[DESK.back, -150], [-150, -108], [-108, -62], [-62, -20], [20, 70], [70, 122], [122, 176]] as const
  rows.forEach(([back, front], row) => {
    // No board ends beside the bottle of ink.
    for (const [from, to] of boardsOf(left, right, row === 4 ? 0.366 : (row * 0.37) % 1)) stave(from, to, back, front)
  })
  // The row with the slot.
  for (const [from, to] of [...boardsOf(left, -SLOT.width, 0.2), ...boardsOf(SLOT.width, right, 0.7)]) stave(from, to, -20, 20)
  for (const [back, front] of [[-20, -SLOT.depth], [SLOT.depth, 20]] as const) stave(-SLOT.width, SLOT.width, back, front)
  // The bars are narrow, so nobody sees the grain start again, and a joint would show.
  wood.add(buildNose(), STILL, 1, 859)

  const posts = postsOf()
  for (const x of posts) wood.block({ x: x - POST.width / 2, y: FLOOR, z: APRON.z - 14, width: POST.width, height: -TOP - FLOOR, depth: FRONT + POST.proud - APRON.z + 14, bevel: 0.9, grain: 'y', seed: seed++ })
  const bays = [left, ...posts.map((x) => x + POST.width / 2)].map((from, index) => [from, (posts[index] ?? right + POST.width / 2) - POST.width / 2] as const)
  for (const [from, to] of bays) {
    const width = to - from
    if (width < 20) continue
    // Behind the drawer, the same bay is open.
    if (from !== -to) {
      wood.block({ x: from, y: DESK.drawer.bottom, z: APRON.z - 2, width, height: -TOP - DESK.drawer.bottom, depth: 10, bevel: 0.4, grain: 'x', seed: seed++, tint: 0.92 })
      addField(wood, from + 9, DESK.drawer.bottom + 5, FRONT - 4, width - 18, -TOP - DESK.drawer.bottom - 10, seed++)
    }
    wood.block({ x: from, y: APRON.bottom - 6, z: APRON.z - 14, width, height: DESK.drawer.bottom - 1.4 - APRON.bottom + 6, depth: APRON.depth + 14, bevel: 0.5, grain: 'x', seed: seed++ })
    wood.block({ x: from, y: FLOOR + 32, z: APRON.z - 2, width, height: 34, depth: APRON.depth + 1, bevel: 0.7, grain: 'x', seed: seed++ })
    // The panel is from three upright boards. The seam between two of them is wide enough for a clear line, also from the side.
    const board = width / 3
    for (let index = 0; index < 3; index++) wood.block({ x: from + index * board, y: FLOOR + 60, z: APRON.z - 6, width: board, height: APRON.bottom - FLOOR - 62, depth: 8, bevel: 1, grain: 'y', seed: seed++, tint: 0.94 })
  }
  wood.molding(BEAD, left, right, 861)
  wood.molding(FOOT, left, right, 863)
  // The drawer runs between two walls. They go as far down as the box of the cards, so nobody looks past them or below them to the back of the room.
  const inside = SLOT.depth + 10
  for (const x of [-DESK.drawer.width / 2 - 6, DESK.drawer.width / 2 + 2]) {
    wood.block({ x, y: -170, z: inside, width: 4, height: 170 - TOP, depth: APRON.z - 14 - inside, bevel: 0.2, grain: 'z', seed: 847, tint: 0.3 })
  }
  // A box below the slot holds the cards, so nobody sees them through the open drawer.
  wood.block({ x: -DESK.drawer.width / 2 - 2, y: -170, z: SLOT.depth + 4, width: DESK.drawer.width + 4, height: 170 - TOP, depth: 6, bevel: 0.8, grain: 'x', seed: 845, tint: 0.3 })
}

/** The raised middle of a panel: a flat face with a wide slope around it. The slope takes the light at the top and at the left. */
export function addField(wood: SolidBuilder, x: number, y: number, z: number, width: number, height: number, seed: number) {
  wood.block({ x, y, z, width, height, depth: 4, bevel: 3.2, grain: 'x', seed })
}

/**
 * The brass around the slot as [distance to the slot, y], from the inside over the bead to the desk top. The bead is round, because a flat top would show
 * only the dark ceiling. A round one has a bright line on each side that looks to the reader.
 */
const LIP: readonly (readonly [number, number])[] = [
  [0, -TOP], [0, -5], [0, -1.4],
  ...Array.from({ length: 13 }, (_, index) => {
    const angle = (index / 12) * Math.PI
    return [(SLOT.rim / 2) * (1 - Math.cos(angle)), (SLOT.height + 0.75) * Math.sin(angle) ** 0.8 - 0.05] as const
  }),
]

/**
 * The throat of the slot: one bead of brass with a lip that goes down into the desk top. Cards and hands polish the lip, and no light
 * comes into the depth. Each side is a part of its own, so the collision check sees the hole.
 */
export function addThroat(brass: SolidBuilder) {
  const { width, depth, round } = SLOT
  const shine = (x: number, y: number) => (y < -0.4 ? 0.5 * Math.exp((y + 0.4) / 1.6) : y > SLOT.height ? 1 + 0.16 * Math.exp(-((x / 80) ** 2)) : 1)
  const add = (columns: number, wayOf: (share: number) => { x: number; z: number; nx: number; nz: number }) => {
    const patch: Patch = {
      columns, rows: LIP.length, out: [0, 1, 0],
      at: (column, row, spot) => {
        const { x, z, nx, nz } = wayOf(column / (columns - 1))
        const [away, y] = LIP[row] ?? [0, 0]
        Object.assign(spot, { x: x + nx * away, y, z: z + nz * away })
      },
    }
    brass.add(new LiveForm([patch]).geometry, at(0, 0, 0), shine)
  }
  for (const side of [1, -1]) {
    add(9, (share) => ({ x: (width - round) * (share * 2 - 1), z: side * depth, nx: 0, nz: side }))
    // Around the end of the slot, from the front to the back.
    add(61, (share) => {
      const straight = depth - round
      const length = Math.PI * round + 2 * straight
      const way = share * length
      const arc = (Math.PI / 2) * round
      const turn = way < arc ? way / round : way < arc + 2 * straight ? Math.PI / 2 : (way - 2 * straight) / round
      const z = way < arc ? straight : way < arc + 2 * straight ? straight - (way - arc) : -straight
      return { x: side * (width - round + round * Math.sin(turn)), z: z + round * Math.cos(turn), nx: side * Math.sin(turn), nz: Math.cos(turn) }
    })
  }
}

/** The end of the rail: a high part and a flat foot. */
const BRACKET = { height: 4.6, foot: 15 }
/** One side of the rail as [distance to its middle, y]: a flat strip on the wood, and a round bead on it for the shoe that runs there. */
const STRIP = [[DESK.rail.base, -0.05], [DESK.rail.base, 0.25], [4.7, 0.4]] as const
const BEAD_ON_STRIP = [[DESK.rail.bead, 0.4], [DESK.rail.bead, 0.8], [1.42, 1.15], [0.95, 1.52], [0, DESK.rail.height]] as const

/** The rail along the desk top. A bracket with a screw holds each of its ends, and the high part of the bracket stops what runs on the rail. */
export function addRail(brass: SolidBuilder) {
  const { left, right, z, base, stop } = DESK.rail
  // Two pieces: the collision check sees each one as solid from its front to its back.
  for (const side of [STRIP, BEAD_ON_STRIP]) {
    const front = side.map(([away, y]) => [z + away, y] as const)
    const back = side.filter(([away]) => away > 0).map(([away, y]) => [z - away, y] as const)
    brass.molding([...front, ...back.reverse()], left - stop, right + stop, 887)
  }
  const wide = 2 * base + 3
  for (const [end, side] of [[left, -1], [right, 1]] as const) {
    const [high, flat] = [end + (side * stop) / 2, end + side * (stop + BRACKET.foot / 2 - 1)]
    brass.block({ x: high - stop / 2, y: 0, z: z - wide / 2, width: stop, height: BRACKET.height, depth: wide, bevel: 1.4, grain: 'z', seed: 889, crown: 0.3 })
    brass.block({ x: flat - BRACKET.foot / 2, y: 0, z: z - wide / 2, width: BRACKET.foot, height: 1.3, depth: wide, bevel: 0.5, grain: 'z', seed: 889, crown: 0.3 })
    addScrewOnTop(brass, flat + side, 1.3, z, 2.2, 0.6)
  }
}

/** A screw that looks up. Its slot follows the round head. */
export function addScrewOnTop(brass: SolidBuilder, x: number, y: number, z: number, radius = 1.3, turn = x) {
  brass.add(new SphereGeometry(radius, 14, 4, 0, Math.PI * 2, 0, Math.PI / 2), at(x, y, z).scale(new Vector3(1, 0.5, 1)), 1)
  const slot = new PlaneGeometry(radius * 1.8, radius * 0.3, 8, 1).rotateX(-Math.PI / 2)
  const position = slot.getAttribute('position')
  for (let index = 0; index < position.count; index++) {
    const away = Math.hypot(position.getX(index), position.getZ(index)) / radius
    position.setY(index, 0.5 * radius * Math.sqrt(Math.max(0, 1 - away * away)) + 0.03)
  }
  brass.add(slot, at(x, y, z).multiply(new Matrix4().makeRotationY(turn)), 0.12)
}

/** The penholder of black rubber as [radius, way along the pen]. It is thickest where the fingers hold it. */
export const PEN = [[0, -54], [1.1, -53.7], [1.7, -52.4], [2, -48], [2.6, -20], [3.05, 14], [3.1, 30], [2.8, 40], [2.7, 43]] as const
/** The ring that holds the nib. */
export const FERRULE = [[2.7, 42.4], [3.05, 42.4], [3.2, 42.8], [3.2, 45.8], [3, 46.2], [2.5, 46.4], [0, 46.4]] as const
const NIB = { from: 45, length: 19, radius: 2.5, turn: 1.5, slit: 0.09 }

/** The nib: a bent leaf of metal that ends in a point. Its slit goes from the hole to the point. */
export function addNib(brass: SolidBuilder, pose: Matrix4) {
  const { from, length, radius, turn, slit } = NIB
  const leaf = (side: 1 | -1): Patch => ({
    columns: 11, rows: 11, out: [side, 0, 0],
    at: (column, row, spot) => {
      const way = row / 10
      const wide = radius * (way < 0.45 ? 1 : 0.07 + 0.93 * Math.cos(((way - 0.45) / 0.55) * (Math.PI / 2)) ** 1.1)
      const angle = (column / 5 - 1) * turn
      const reach = wide + side * 0.1
      Object.assign(spot, { x: Math.cos(angle) * reach - 0.5 * way * way, y: from + way * length, z: Math.sin(angle) * wide })
    },
  })
  brass.add(new LiveForm([leaf(1), leaf(-1)]).geometry, pose, (_x, y, z) => (y > from + length * 0.42 && Math.abs(z) < slit ? 0.1 : 1))
}

/** A flat piece for `footShade`. One value of the texture is the complete shadow, and the other one is none. */
interface Fade {
  /** The corners: two where the shadow is complete, and then two where it ends, in the same order. */
  dark: readonly [Point, Point]
  clear: readonly [Point, Point]
}
type Point = readonly [x: number, y: number, z: number]

/** Shadows that are dark at one edge and end softly, for `footShade`: the edge of the picture of a round shadow, stretched along a line. */
export function fades(parts: readonly Fade[]): BufferGeometry {
  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []
  for (const { dark, clear } of parts) {
    const start = positions.length / 3
    for (const point of [...dark, ...clear]) positions.push(...point)
    uvs.push(0.5, 0.5, 0.5, 0.5, 0.5, 1, 0.5, 1)
    indices.push(start, start + 2, start + 1, start + 1, start + 2, start + 3)
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2))
  geometry.setIndex(indices)
  return geometry
}

/** The shadow of the top on the front of the desk, on both sides of the drawer. The drawer has its own one, because it goes out of the shadow. */
export const SHADOW = { height: 21, start: -TOP - 0.2, drawer: FRONT + 4.3 } as const
export function buildTopShadow(): BufferGeometry {
  const z = FRONT + POST.proud + 0.3
  const inner = DESK.drawer.width / 2 + 1.5
  const { start, height } = SHADOW
  return fades([[ENDS.left, -inner], [inner, ENDS.right]].map(([from = 0, to = 0]) => ({ dark: [[from, start, z], [to, start, z]], clear: [[from, start - height, z], [to, start - height, z]] })))
}
export function buildDrawerShadow(): BufferGeometry {
  const half = DESK.drawer.width / 2
  return fades([{ dark: [[-half, 0, 0], [half, 0, 0]], clear: [[-half, -SHADOW.height, 0], [half, -SHADOW.height, 0]] }])
}
