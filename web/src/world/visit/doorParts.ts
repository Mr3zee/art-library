import { BufferAttribute, BufferGeometry, CylinderGeometry, Matrix4, TorusGeometry } from 'three'
import { LiveForm, type Patch } from '../objects/LiveForm.ts'
import { addScrew, at, facing } from '../objects/parts.ts'
import { hash } from '../../design/noise.ts'
import { GRAIN_TILE, SolidBuilder } from '../objects/SolidBuilder.ts'
import { turned } from '../objects/turned.ts'
import { CARD, DOOR } from './doorPlan.ts'
import { buildShades, SHADE_POINTS, type ShadeBox } from './softShade.ts'

/** The door is near to the reader, so its grain is finer than the one of the bookcase. */
const GRAIN = 1.5

const HALF = DOOR.height / 2
/** The wood goes on above and below the window. */
const TOP = HALF + 26
const BOTTOM = -HALF - 26
/** The rows of panels, from the bottom to the top. Between them is the flat rail for the card. */
const ROWS = [
  { bottom: -HALF + 36, top: -34 },
  { bottom: 34, top: HALF - 78 },
] as const
const SUNK = -12
const MOLD = 7
/** The slope from the edge of a panel to its raised field. */
const SLOPE = 17

/** The rail and the wheels. The rail stays with the reader, and the wheels roll on its upper edge. */
export const RAIL = { bottom: HALF - 46, height: 13, z: 6, depth: 4, drop: 64 } as const
export const WHEEL = { radius: 12.5, groove: 1.2, /** The rims at both sides are so much higher. */ rim: 1.6, z: 3.4, depth: 9.2 } as const
export const WHEEL_Y = RAIL.bottom + RAIL.height + WHEEL.radius - WHEEL.groove
const STRAP = { width: 20, z: 14, depth: 3.2, bottom: HALF - 76 }
/** The first wheel is on the part of the door that stays in the window during a visit, so the reader sees what carries the door. */
const FIRST_HANGER = 15
/** The mounted part of the rail comes out so far beside the edge of the open door. Its first arm is there, in front of the room. */
export const MOUNT = { out: 17, arm: 8.5, /** The rest of it would be outside of each window. */ length: 90 } as const
/** The places of the wheels along the door. */
export const HANGERS = Array.from({ length: Math.ceil(DOOR.modules / 2) }, (_, index) => (index === 0 ? FIRST_HANGER : DOOR.first - DOOR.stile / 2 + index * 2 * DOOR.module))

export const HANDLE = { x: 9, bottom: -178, height: 92, z: 19, radius: 4.2 } as const
/** The middle of the bolt, and how far it goes out of the door. */
export const BOLT = { x: 5, y: 100, length: 62, travel: 20, z: 8.4, radius: 4, knob: 32 } as const
const BOLT_PLATE = { x: 3, y: BOLT.y - 11, width: 44, height: 22 }
/** The flat arms behind the wheels carry the rail. They go up to the beam above the window. */
const ARM = { width: 15, z: 0.5, depth: 2.4, every: 183, first: 62 }
/** The brushed lines of the brass are finer on the things near to the reader. */
const BRUSHED = 3

/** The oak of the door: uprights, three rails, and two rows of raised panels. */
export function buildDoorWood(): BufferGeometry {
  const wood = new SolidBuilder()
  const { first, stile, module, modules, thickness } = DOOR
  const depth = thickness
  // The back of the panels closes the joints.
  wood.block({ x: 4, y: BOTTOM + 4, z: -depth + 0.6, width: first + modules * module - 8, height: TOP - BOTTOM - 8, depth: 4, bevel: 0.4, grain: 'y', seed: 1200, tint: 0.6 })
  wood.block({ x: 0, y: BOTTOM, z: -depth, width: first, height: TOP - BOTTOM, depth, bevel: 2.2, grain: 'y', seed: 1201 })
  for (let index = 0; index < modules; index++) {
    const left = first + index * module
    const width = module - stile
    wood.block({ x: left + width, y: BOTTOM, z: -depth, width: stile, height: TOP - BOTTOM, depth, bevel: 0.9, grain: 'y', seed: 1210 + index })
    for (const [row, [bottom, top]] of [[BOTTOM, ROWS[0].bottom], [ROWS[0].top, ROWS[1].bottom], [ROWS[1].top, TOP]].entries()) {
      wood.block({ x: left, y: bottom ?? 0, z: -depth + 0.4, width, height: (top ?? 0) - (bottom ?? 0), depth: depth - 0.8, bevel: 0.7, grain: 'x', seed: 1240 + index * 5 + row })
    }
    for (const [row, { bottom, top }] of ROWS.entries()) addPanel(wood, left, bottom, width, top - bottom, 1310 + index * 7 + row)
  }
  return fine(wood.build(), GRAIN)
}

/**
 * The surface of a frame from its outer edge inwards: how far a line is inside of the edge, and its depth. A board for the molding is cut to this
 * profile first, and then its ends are cut at 45 degrees.
 */
type Profile = readonly (readonly [inside: number, z: number])[]
/** From the flat upright a small groove, a round, and the steep side that goes down to the panel. */
const OVOLO: Profile = [[0, -0.6], [0.5, -2], [1, -2.2], [1.5, -1.5], [2.3, -1.4], [3.3, -1.9], [4.3, -3], [5.2, -4.7], [5.9, -6.8], [6.5, -9.4], [MOLD, SUNK]]
/** The panel comes up from the groove in a hollow, and it gets level before its field. A small round step is around the field. */
const HOLLOW = 5
const FIELD: Profile = [
  ...Array.from({ length: HOLLOW + 1 }, (_, step) => {
    const way = step / HOLLOW
    return [SLOPE * way, SUNK + 6.2 * (1 - (1 - way) ** 2.2)] as const
  }),
  [SLOPE + 0.5, SUNK + 6.6], [SLOPE + 1, SUNK + 7.3], [SLOPE + 1.8, SUNK + 7.8], [SLOPE + 3, SUNK + 8],
]
/** The two pieces of a molding meet in a fine dark line. So far from it, the wood has its usual tone, in millimeters. */
const JOINT = 0.7

interface Rect {
  x: number
  y: number
  width: number
  height: number
}

/** The four sides of a frame: the direction to the inside, and the direction along the side. */
const FRAME_SIDES = [
  { in: [1, 0], along: [0, 1] },
  { in: [-1, 0], along: [0, 1] },
  { in: [0, 1], along: [1, 0] },
  { in: [0, -1], along: [1, 0] },
] as const

/**
 * The sides of a frame, which meet at 45 degrees in the corners. Each line of the profile has its own normal, so the light goes softly over it.
 *
 * @param joint how far the dark line of a joint goes from a corner, or `null` for a surface of one piece
 * @param grain the coordinates of the wood at a place of a side
 * @param tone the brightness at a place, by the number of the side and by the distance to the corner
 */
function frameOf({ x, y, width, height }: Rect, profile: Profile, joint: number | null, grain: (x: number, y: number, side: number) => readonly [number, number], tone: (side: number, fromCorner: number, inside: number) => number) {
  const [positions, normals, uvs, tints, indices]: [number[], number[], number[], number[], number[]] = [[], [], [], [], []]
  const ends: readonly (readonly [from: number, sign: number])[] = joint === null ? [[0, 1], [0, -1]] : [[0, 1], [joint, 1], [joint, -1], [0, -1]]
  for (const [side, { in: [inX, inY], along: [alongX, alongY] }] of FRAME_SIDES.entries()) {
    const long = alongX === 1 ? width : height
    const start = positions.length / 3
    for (const [line, [inside, z]] of profile.entries()) {
      const [before, after] = [profile[Math.max(0, line - 1)] ?? [inside, z], profile[Math.min(profile.length - 1, line + 1)] ?? [inside, z]]
      const [level, up] = [after[0] - before[0], after[1] - before[1]]
      const length = Math.hypot(level, up) || 1
      for (const [from, sign] of ends) {
        const along = sign > 0 ? inside + from : long - inside - from
        const across = [inX < 0 ? x + width - inside : x + inside, inY < 0 ? y + height - inside : y + inside] as const
        const at = alongX === 1 ? ([x + along, across[1]] as const) : ([across[0], y + along] as const)
        positions.push(...at, z)
        normals.push((-up / length) * inX, (-up / length) * inY, level / length)
        uvs.push(...grain(...at, side))
        tints.push(tone(side, from, inside))
      }
    }
    // Seen from the front, the first direction and the second one make a left turn or a right one.
    const isLeft = alongX * inY - alongY * inX > 0
    for (let line = 0; line < profile.length - 1; line++) {
      for (let column = 0; column < ends.length - 1; column++) {
        const [a, c] = [start + line * ends.length + column, start + (line + 1) * ends.length + column]
        indices.push(...(isLeft ? [a, a + 1, c + 1, a, c + 1, c] : [a, c + 1, a + 1, a, c, c + 1]))
      }
    }
  }
  return { positions, normals, uvs, tints, indices }
}

type Surface = ReturnType<typeof frameOf>

function addSurface(wood: SolidBuilder, { positions, normals, uvs, tints, indices }: Surface, seed: number) {
  const geometry = new BufferGeometry()
  for (const [name, values, size] of [['position', positions, 3], ['normal', normals, 3], ['uv', uvs, 2]] as const) geometry.setAttribute(name, new BufferAttribute(new Float32Array(values), size))
  geometry.setIndex(indices)
  let index = 0
  wood.add(geometry, new Matrix4(), () => tints[index++] ?? 1, seed)
  geometry.dispose()
}

/** A raised panel with a molding around it. */
function addPanel(wood: SolidBuilder, x: number, y: number, width: number, height: number, seed: number) {
  // `SolidBuilder.add` makes the coordinates smaller.
  const ofWood = (along: number, across: number) => [(along / GRAIN_TILE.length) * 10, (across / GRAIN_TILE.width) * 5] as const
  // The four pieces of the molding are from four places of a board.
  const piece = [1.02, 0.95, 1.04, 0.93]
  addSurface(wood, frameOf({ x, y, width, height }, OVOLO, JOINT, (px, py, side) => (side < 2 ? ofWood(py, px + side * 61) : ofWood(px, py + side * 47 + 23)), (side, fromCorner, inside) => (piece[side] ?? 1) * (fromCorner === 0 ? 0.72 : 1) * (inside === MOLD ? 0.7 : 1)), seed + 401)

  // Each panel is another board: its own brightness, and a grain that leans a little.
  const own = 0.82 + 0.25 * hash(seed, 4, 5)
  const lean = (hash(seed, 6, 5) - 0.5) * 0.09
  const isMirrored = hash(seed, 7, 5) < 0.5
  const board = { x: x + MOLD - 0.4, y: y + MOLD - 0.4, width: width - 2 * MOLD + 0.8, height: height - 2 * MOLD + 0.8 }
  const grain = (px: number, py: number) => ofWood(py, (isMirrored ? -px : px) + py * lean)
  // Beside the molding, less light comes in, and it comes back over a few millimeters.
  const deep = (inside: number) => 1 - 0.34 * Math.exp(-inside / 3)
  const surface = frameOf(board, FIELD, null, grain, (_, __, inside) => own * deep(inside))
  // One corner of a field is always brighter than the other one.
  const [last = [0, 0]] = FIELD.slice(-1)
  const start = surface.positions.length / 3
  for (const [px, py] of [[0, 0], [1, 0], [1, 1], [0, 1]] as const) {
    const at = [board.x + last[0] + px * (board.width - 2 * last[0]), board.y + last[0] + py * (board.height - 2 * last[0])] as const
    surface.positions.push(...at, last[1])
    surface.normals.push(0, 0, 1)
    surface.uvs.push(...grain(...at))
    surface.tints.push(own * (1.02 - 0.05 * px + 0.03 * py))
  }
  surface.indices.push(start, start + 1, start + 2, start, start + 2, start + 3)
  addSurface(wood, surface, seed)
}

function fine(geometry: BufferGeometry, times: number): BufferGeometry {
  const uv = geometry.getAttribute('uv')
  for (let index = 0; index < uv.count; index++) uv.setXY(index, uv.getX(index) * times, uv.getY(index) * times)
  return geometry
}

/** A round piece between two parts. Nobody sees its ends, so it has none, and the first frame of a visit has fewer bytes for the graphics card. */
const between = (radius: number, length: number) => new CylinderGeometry(radius, radius, length, 12, 1, true)

/** The brass that is fixed to the door: the straps with their screws and axles, the handle, and the plate of the bolt. */
export function buildDoorBrass(): BufferGeometry {
  const brass = new SolidBuilder()
  const { width, z, depth, bottom } = STRAP
  const top = WHEEL_Y + 11
  for (const [index, x] of HANGERS.entries()) {
    brass.plate({ x: x - width / 2, y: bottom, z, width, height: top - bottom, depth, bevel: 1.1, round: 8, crown: 0.34, corners: 6 })
    // Below the rail, two spacers hold the strap on the wood.
    for (const y of [bottom + 7, bottom + 21]) {
      brass.add(between(4.4, z), facing(x, y, z / 2))
      addScrew(brass, x, y, z + depth, 3.6, index * 1.3 + y)
    }
    brass.add(turned([[0, 0], [5.4, 0], [5.4, 1.6], [4.4, 2.8], [0, 3.2]], 6), facing(x, WHEEL_Y, z + depth - 0.2))
    // The axle.
    const axle = { from: ARM.z + ARM.depth + 0.3, to: z + 1 }
    brass.add(between(2.4, axle.to - axle.from), facing(x, WHEEL_Y, (axle.from + axle.to) / 2))
  }
  const { x, bottom: low, height, radius } = HANDLE
  for (const y of [low + 9, low + height - 9]) {
    brass.add(turned([[0, 0], [7.4, 0], [7.4, 1.2], [5.4, 2.6], [3.4, 4.4], [2.9, HANDLE.z]], 28), facing(x, y, 0))
  }
  brass.add(turned([[0, 0], [radius * 0.7, 0.3], [radius * 1.1, 2.4], [radius * 0.8, 5], [radius * 0.8, 9], [radius, 14], [radius * 1.12, height / 2], [radius, height - 14], [radius * 0.8, height - 9], [radius * 0.8, height - 5], [radius * 1.1, height - 2.4], [radius * 0.7, height - 0.3], [0, height]], 28), at(x, low, HANDLE.z))
  const plate = BOLT_PLATE
  brass.plate({ ...plate, z: 0, depth: 1.8, bevel: 0.7, round: 3, crown: 0.22 })
  for (const [dx, dy] of [[4, 4], [plate.width - 4, 4], [4, plate.height - 4], [plate.width - 4, plate.height - 4]] as const) addScrew(brass, plate.x + dx, plate.y + dy, 1.8, 1.8, dx + dy)
  // Two bridges guide the bolt.
  for (const bridge of [5.5, 43.5]) brass.add(new TorusGeometry(BOLT.radius + 1.9, 1.7, 10, 28), at(bridge, BOLT.y, BOLT.z).multiply(new Matrix4().makeRotationY(Math.PI / 2)))
  // The plate on the narrow side of the door. The bolt comes out of it.
  const side = { x: -0.9, width: 1.3, height: 64, depth: 17 }
  const middle = -DOOR.thickness / 2
  brass.block({ ...side, y: BOLT.y - side.height / 2, z: middle - side.depth / 2, bevel: 0.5, grain: 'y', seed: 74, crown: 0.5, tint: 1.7 })
  for (const up of [-25, 25]) brass.add(turned([[0, 0], [2.6, 0], [2.4, 0.5], [0, 0.8]], 16), at(side.x, BOLT.y + up, middle).multiply(new Matrix4().makeRotationZ(Math.PI / 2)))
  return fine(brass.build(), 1.5)
}

/** The round bar of the bolt with its knob. Its left end is the origin. */
export function buildBolt(): BufferGeometry {
  const brass = new SolidBuilder()
  const { radius, length } = BOLT
  // A solid bar: both of its ends are round.
  const bar = turned([[0, 0], [radius * 0.55, 0.35], [radius * 0.9, 1.6], [radius, 3.4], [radius, length / 2], [radius, length - 3.4], [radius * 0.9, length - 1.6], [radius * 0.55, length - 0.35], [0, length]], 26)
  brass.add(bar, new Matrix4().makeRotationZ(-Math.PI / 2))
  brass.add(turned([[0, 0], [2, 0], [2, 4.4], [4.2, 6], [4.6, 8], [3.4, 10], [0, 10.6]], 24), facing(BOLT.knob, 0, BOLT.radius - 0.6))
  return brass.build()
}

/** How bright a bar of brass is from its lower to its upper edge: the reflection of a room is dark below and has one bright band. */
const REFLECTION = [0.62, 0.7, 0.8, 0.86, 0.95, 1.2, 1.34, 1.12, 0.9, 0.78]

/** A flat bar with a round front, from the left to the right. */
function bar(x: number, y: number, z: number, width: number, height: number, depth: number): BufferGeometry {
  const rows = REFLECTION.length
  const front: Patch = {
    columns: 2, rows, out: [0, 0, 1],
    at: (column, row, spot) => {
      const side = (row / (rows - 1)) * 2 - 1
      Object.assign(spot, { x: x + column * width, y: y + height * (0.5 + 0.5 * Math.sin((side * Math.PI) / 2)), z: z + depth * (0.45 + 0.55 * Math.cos((side * Math.PI) / 2) ** 0.7), tint: REFLECTION[row] ?? 1 })
    },
  }
  const flat = (up: number, out: number): Patch => ({ columns: 2, rows: 2, out: [0, out, 0], at: (column, row, spot) => Object.assign(spot, { x: x + column * width, y: up, z: z + row * depth * 0.45, tint: 0.7 }) })
  const end = (across: number, out: number): Patch => ({ columns: 2, rows: 2, out: [out, 0, 0], at: (column, row, spot) => Object.assign(spot, { x: across, y: y + column * height, z: z + row * depth * 0.45, tint: 0.8 }) })
  const back: Patch = { columns: 2, rows: 2, out: [0, 0, -1], at: (column, row, spot) => Object.assign(spot, { x: x + column * width, y: y + row * height, z, tint: 0.6 }) }
  return new LiveForm([front, flat(y, -1), flat(y + height, 1), end(x, -1), end(x + width, 1), back], 8).geometry
}

/** The places of the arms along a rail. */
export function armsOf(length: number, first: number = ARM.first): number[] {
  return Array.from({ length: Math.max(0, Math.ceil((length - ARM.width - first) / ARM.every)) }, (_, index) => first + index * ARM.every)
}

/**
 * The two parts of the rail meet between two collars, each with a pin. So the reader sees the joint before the parts divide, and each part has a finished end.
 * They are below the upper edge of the rail, because the wheels roll over the joint, and behind the straps.
 */
const COLLAR = { width: 4.6, below: 2.6, free: 3.4, z: 5, depth: 6.4, pin: 1.35 }

/** The stop comes up so far above the rail. */
const STOP = { width: 6, over: 5 }

/**
 * The flat bar with the arms that carry it.
 *
 * @param wheel the place of the first wheel of the shut door on this bar. A block stops the wheel there. The mounted part of the rail has none.
 * @param joint the end of the bar where it meets the other part of the rail
 * @param firstArm the place of the first arm
 */
export function buildRail(length: number, wheel: number | null, joint: 'left' | 'right', firstArm: number = ARM.first): BufferGeometry {
  const brass = new SolidBuilder()
  const { bottom, height, z, depth } = RAIL
  const flat = bar(0, bottom, z, length, height, depth)
  brass.add(flat, new Matrix4(), (() => {
    const tint = flat.getAttribute('tint')
    let index = 0
    return () => tint.getX(index++)
  })(), 71)
  flat.dispose()
  // The wheel touches the upper edge of the block with its rim.
  const touch = Math.sqrt((WHEEL.radius + WHEEL.rim) ** 2 - (WHEEL.radius - WHEEL.groove - STOP.over) ** 2)
  if (wheel !== null) brass.block({ x: wheel - touch - STOP.width, y: bottom - 2, z: z - 1.4, width: STOP.width, height: height + 2 + STOP.over, depth: depth + 2.6, bevel: 1.2, grain: 'y', seed: 72 })
  const collar = joint === 'left' ? 0.05 : length - COLLAR.width - 0.05
  const collarHeight = height + COLLAR.below - COLLAR.free
  brass.block({ x: collar, y: bottom - COLLAR.below, z: COLLAR.z, width: COLLAR.width, height: collarHeight, depth: COLLAR.depth, bevel: 0.7, grain: 'y', seed: 76, crown: 0.3, tint: 1.08 })
  addScrew(brass, collar + COLLAR.width / 2, bottom - COLLAR.below + collarHeight / 2, COLLAR.z + COLLAR.depth - 0.1, COLLAR.pin, length)
  for (const x of armsOf(length, firstArm)) {
    // The wheels and their straps go past in front of the arm.
    brass.block({ x: x - ARM.width / 2, y: bottom + 0.6, z: ARM.z, width: ARM.width, height: TOP + RAIL.drop - bottom, depth: ARM.depth, bevel: 0.7, grain: 'y', seed: 75, crown: 0.3, tint: 1.1 })
    brass.add(between(4.6, z - ARM.z - ARM.depth + 0.4), facing(x, bottom + height / 2, (z + ARM.z + ARM.depth) / 2))
    addScrew(brass, x, bottom + height / 2, z + depth - 0.1, 3.4, x)
  }
  return fine(brass.build(), 1.5)
}

/** The mounted part of the rail always has its shadow on this part of the door. */
const MOUNTED_SHADE = 36

/** The shadow of the rail over the window is the first one in `buildDoorShades`. It goes up with the rail. @param up how far the rail is above its place */
export function liftRailShade(shades: BufferGeometry, up: number) {
  const position = shades.getAttribute('position')
  const [low, high] = [position.getY(0), RAIL.bottom - 11 + up]
  if (low === high) return
  for (let index = 0; index < SHADE_POINTS; index++) position.setY(index, position.getY(index) + high - low)
  position.needsUpdate = true
}

/** The shadows of the brass on the wood. They go to the right and down, because the light comes from the upper left. */
export function buildDoorShades(): BufferGeometry {
  const z = 0.35
  const top = WHEEL_Y + 11
  const { bottom, width } = STRAP
  const rail = { y: RAIL.bottom - 11, z, height: RAIL.height + 9, soft: 7 }
  const boxes: ShadeBox[] = [
    { ...rail, x: MOUNTED_SHADE - rail.soft, width: DOOR.first + DOOR.modules * DOOR.module - MOUNTED_SHADE + rail.soft },
    { ...rail, x: 0, width: MOUNTED_SHADE },
    { x: BOLT_PLATE.x - 1, y: BOLT_PLATE.y - 5, z: z - 0.1, width: BOLT_PLATE.width + 6, height: BOLT_PLATE.height + 5, soft: 4 },
    { x: HANDLE.x - 1, y: HANDLE.bottom - 11, z, width: 22, height: HANDLE.height + 6, soft: 9 },
  ]
  for (const x of HANGERS) boxes.push({ x: x - width / 2 + 2, y: bottom - 13, z: z + 0.05, width: width + 12, height: top - bottom + 6, soft: 9 })
  // The shadows of the arms are the last ones. `placeArmShades` gives them their places.
  for (let arm = 0; arm < MOST_ARMS; arm++) boxes.push({ x: 0, y: ARM_SHADE.bottom, z: z - 0.05, width: 0, height: TOP - ARM_SHADE.bottom, soft: ARM_SHADE.soft })
  return buildShades(boxes)
}

/** No window is so wide that it shows more arms. */
const MOST_ARMS = 16
const ARM_SHADE = { bottom: RAIL.bottom + RAIL.height - 7, aside: 1, wider: 7, soft: 5 }

/** The arms stay with the rail while the door goes past behind them, so their shadows go over the wood. @param arms the places of the arms from the edge of the door */
export function placeArmShades(shades: BufferGeometry, arms: readonly number[]) {
  const position = shades.getAttribute('position')
  const { aside, wider, soft } = ARM_SHADE
  const width = ARM.width + wider
  for (let arm = 0; arm < MOST_ARMS; arm++) {
    const start = position.count - (MOST_ARMS - arm) * SHADE_POINTS
    const middle = arms[arm]
    const left = middle === undefined ? 0 : middle - ARM.width / 2 + aside
    const lines = middle === undefined ? [0, 0, 0, 0] : [left, left + soft, left + width - soft, left + width]
    // The wood ends at the edge of the door, and the shadow too.
    for (let index = 0; index < SHADE_POINTS; index++) position.setX(start + index, Math.max(0, lines[index % 4] ?? 0))
  }
  position.needsUpdate = true
}

/** A wheel with a groove and five holes in its web. Its axis is Z. */
export function buildWheel(): BufferGeometry {
  const brass = new SolidBuilder()
  const { radius, depth, groove, rim } = WHEEL
  const [half, neck] = [depth / 2, radius - groove]
  brass.add(turned([[0, -half + 1.4], [radius - 4, -half + 1.4], [radius - 3, -half], [radius + 0.6, -half], [radius + rim, -half + 1.1], [radius + rim, -half + 1.6], [neck, -2.2], [neck, 2.2], [radius + rim, half - 1.6], [radius + rim, half - 1.1], [radius + 0.6, half], [radius - 3, half], [radius - 4, half - 1.4], [0, half - 1.4]], 44), facing(0, 0, 0))
  for (let hole = 0; hole < 5; hole++) {
    const angle = (hole / 5) * Math.PI * 2
    brass.add(new TorusGeometry(1.9, 0.55, 6, 12), at(Math.cos(angle) * 6, Math.sin(angle) * 6, half - 1.3), 0.7)
  }
  // The rail polishes a wheel. Lines of the brush on so narrow a rim would break its light into dots.
  return fine(brass.build(), 0.04)
}

/** The brass holder for the card: a rim below it and at the lower half of its sides, with a plate on each corner. Its origin is the middle of the card. */
export function buildHolder(): BufferGeometry {
  const brass = new SolidBuilder()
  const [x, y] = [CARD.width / 2, CARD.height / 2]
  const side = 34
  const rim = { depth: 5.2, bevel: 0.9, crown: 0.3 }
  brass.block({ ...rim, x: -x - 4, y: -y - 4.4, z: 0, width: CARD.width + 8, height: 4, grain: 'x', seed: 81 })
  // The lip in front of the lower edge of the card.
  brass.block({ x: -x + 0.6, y: -y - 0.6, z: 4, width: CARD.width - 1.2, height: 4, depth: 1.2, bevel: 0.5, grain: 'x', seed: 82, crown: 0.3, tint: 1.08 })
  for (const direction of [-1, 1]) {
    const outside = direction < 0 ? -x - 4 : x + 0.4
    brass.block({ ...rim, x: outside, y: -y - 0.6, z: 0, width: 3.6, height: side, grain: 'y', seed: 83 + direction })
    brass.block({ x: direction < 0 ? -x - 4 : x - 1.4, y: -y + 7, z: 4, width: 5.4, height: side - 7.6, depth: 1.2, bevel: 0.5, grain: 'y', seed: 86 + direction, crown: 0.3 })
    // The plate covers the joint of the two rims, and one screw holds both of them.
    brass.plate({ x: direction < 0 ? -x - 5 : x - 6.6, y: -y - 5.2, z: 5, width: 11.6, height: 11.6, depth: 1, bevel: 0.4, round: 2.4, crown: 0.26 })
    addScrew(brass, direction * (x - 0.8), -y + 0.6, 6, 2.3, direction)
  }
  return fine(brass.build(), BRUSHED)
}

/** The pin of the note: a thin needle, and a round head above the paper. The point where the needle goes in is the origin. */
export const PIN = { radius: 3.3, needle: 0.55, length: 4.4, lean: 0.24 } as const

export function buildPin(): BufferGeometry {
  const brass = new SolidBuilder()
  const { radius, needle, length, lean } = PIN
  // The hand of the librarian comes from the lower right, so the pin leans to the upper left.
  const tilt = facing(0, 0, 0).multiply(new Matrix4().makeRotationZ(lean)).multiply(new Matrix4().makeRotationX(-lean * 0.8))
  brass.add(new CylinderGeometry(needle, needle, length + 2, 10), tilt.clone().multiply(at(0, length / 2 - 1, 0)), 1.2)
  brass.add(turned([[0, 0], [1.3, 0], [1.4, 1.4], [radius * 0.8, 2], [radius, 3.6], [radius * 0.86, 5.4], [radius * 0.45, 6.5], [0, 6.8]], 28), tilt.clone().multiply(at(0, length - 1, 0)))
  return brass.build()
}
