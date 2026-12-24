import { BufferAttribute, BufferGeometry, CylinderGeometry, Matrix4, TorusGeometry, Vector3 } from 'three'
import { addScrew, at, facing, lying } from '../objects/furniture.ts'
import { GRAIN_TILE, SolidBuilder } from '../objects/SolidBuilder.ts'
import { turned } from '../objects/turned.ts'
import { CARD, DOOR } from './doorPlan.ts'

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
export const RAIL = { bottom: HALF - 46, height: 13, z: 6, depth: 4, length: DOOR.widest + 60 } as const
export const WHEEL = { radius: 12.5, groove: 1.2, z: 3.4, depth: 9.2 } as const
export const WHEEL_Y = RAIL.bottom + RAIL.height + WHEEL.radius - WHEEL.groove
const STRAP = { width: 20, z: 14, depth: 3.2, bottom: HALF - 82 }
/** The places of the wheels along the door. */
export const HANGERS = Array.from({ length: Math.ceil(DOOR.modules / 2) }, (_, index) => (index === 0 ? DOOR.first / 2 : DOOR.first - DOOR.stile / 2 + index * 2 * DOOR.module))

export const HANDLE = { x: 9, bottom: -178, height: 92, z: 19, radius: 4.2 } as const
/** The middle of the bolt, and how far it goes out of the door. */
export const BOLT = { x: 5, y: 100, length: 58, travel: 24, z: 8.4, radius: 4 } as const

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
  return fine(wood.build())
}

/** A raised panel with a molding around it. */
function addPanel(wood: SolidBuilder, x: number, y: number, width: number, height: number, seed: number) {
  const mold = { z: SUNK - 3, depth: 13.4, bevel: 5.2 } as const
  wood.block({ ...mold, x, y, width: MOLD, height, grain: 'y', seed: seed + 401, tint: 1.04 })
  wood.block({ ...mold, x: x + width - MOLD, y, width: MOLD, height, grain: 'y', seed: seed + 402, tint: 0.97 })
  wood.block({ ...mold, x: x + MOLD - 1.5, y, width: width - 2 * MOLD + 3, height: MOLD, grain: 'x', seed: seed + 403, tint: 1.03 })
  wood.block({ ...mold, x: x + MOLD - 1.5, y: y + height - MOLD, width: width - 2 * MOLD + 3, height: MOLD, grain: 'x', seed: seed + 404, tint: 0.92 })
  wood.add(raised(x + MOLD - 1, y + MOLD - 1, width - 2 * MOLD + 2, height - 2 * MOLD + 2), new Matrix4(), 0.97 + (seed % 5) * 0.015, seed)
}

/** The sloped border and the flat field of a panel. The grain goes up. */
function raised(x: number, y: number, width: number, height: number): BufferGeometry {
  const low = SUNK
  const step = SUNK + 6.4
  const high = SUNK + 8
  const positions: number[] = []
  const normals: number[] = []
  const uvs: number[] = []
  const quad = (corners: readonly (readonly [number, number, number])[]) => {
    const [a, b, c, d] = corners.map((corner) => new Vector3(...corner))
    if (!a || !b || !c || !d) return
    const normal = b.clone().sub(a).cross(c.clone().sub(a)).normalize()
    for (const point of [a, b, c, a, c, d]) {
      positions.push(...point.toArray())
      normals.push(...normal.toArray())
      // `SolidBuilder.add` makes the coordinates smaller.
      uvs.push((point.y / GRAIN_TILE.length) * 10, (point.x / GRAIN_TILE.width) * 5)
    }
  }
  const ring = (inset: number, z: number) => [[x + inset, y + inset, z], [x + width - inset, y + inset, z], [x + width - inset, y + height - inset, z], [x + inset, y + height - inset, z]] as const
  const rings = [ring(0, low), ring(SLOPE, step), ring(SLOPE + 1.4, high)]
  for (const [index, outer] of rings.slice(0, -1).entries()) {
    const inner = rings[index + 1]
    if (!inner) continue
    for (const side of [0, 1, 2, 3]) quad([outer[side] ?? outer[0], outer[(side + 1) % 4] ?? outer[0], inner[(side + 1) % 4] ?? inner[0], inner[side] ?? inner[0]])
  }
  quad(ring(SLOPE + 1.4, high))
  const geometry = new BufferGeometry()
  for (const [name, values, size] of [['position', positions, 3], ['normal', normals, 3], ['uv', uvs, 2]] as const) geometry.setAttribute(name, new BufferAttribute(new Float32Array(values), size))
  return geometry
}

function fine(geometry: BufferGeometry): BufferGeometry {
  const uv = geometry.getAttribute('uv')
  for (let index = 0; index < uv.count; index++) uv.setXY(index, uv.getX(index) * GRAIN, uv.getY(index) * GRAIN)
  return geometry
}

/** The brass that is fixed to the door: the straps with their screws and axles, the handle, and the plate of the bolt. */
export function buildDoorBrass(): BufferGeometry {
  const brass = new SolidBuilder()
  const { width, z, depth, bottom } = STRAP
  const top = WHEEL_Y + 11
  for (const [index, x] of HANGERS.entries()) {
    brass.plate({ x: x - width / 2, y: bottom, z, width, height: top - bottom, depth, bevel: 0.9, round: 8, crown: 0.1, corners: 6 })
    // Below the rail, two spacers hold the strap on the wood.
    for (const y of [bottom + 9, bottom + 24]) {
      brass.add(new CylinderGeometry(4.4, 4.4, z, 20), facing(x, y, z / 2))
      addScrew(brass, x, y, z + depth, 3.6, index * 1.3 + y)
    }
    brass.add(turned([[0, 0], [5.4, 0], [5.4, 1.6], [4.4, 2.8], [0, 3.2]], 6), facing(x, WHEEL_Y, z + depth - 0.2))
    // The axle.
    brass.add(new CylinderGeometry(2.4, 2.4, z, 16), facing(x, WHEEL_Y, z / 2 + 1))
  }
  const { x, bottom: low, height, radius } = HANDLE
  for (const y of [low + 9, low + height - 9]) {
    brass.add(turned([[0, 0], [7.4, 0], [7.4, 1.2], [5.4, 2.6], [3.4, 4.4], [2.9, HANDLE.z]], 28), facing(x, y, 0))
  }
  brass.add(turned([[0, 0], [radius * 0.7, 0.3], [radius * 1.1, 2.4], [radius * 0.8, 5], [radius * 0.8, 9], [radius, 14], [radius * 1.12, height / 2], [radius, height - 14], [radius * 0.8, height - 9], [radius * 0.8, height - 5], [radius * 1.1, height - 2.4], [radius * 0.7, height - 0.3], [0, height]], 28), at(x, low, HANDLE.z))
  const plate = { x: 3, y: BOLT.y - 11, width: 42, height: 22 }
  brass.plate({ ...plate, z: 0, depth: 1.8, bevel: 0.7, round: 3, crown: 0.08 })
  for (const [dx, dy] of [[4, 4], [plate.width - 4, 4], [4, plate.height - 4], [plate.width - 4, plate.height - 4]] as const) addScrew(brass, plate.x + dx, plate.y + dy, 1.8, 1.8, dx + dy)
  // Two bridges guide the bolt.
  for (const bridge of [9, 36]) brass.add(new TorusGeometry(BOLT.radius + 1.9, 1.7, 10, 28), at(bridge, BOLT.y, BOLT.z).multiply(new Matrix4().makeRotationY(Math.PI / 2)))
  return brass.build()
}

/** The round bar of the bolt with its knob. Its left end is the origin. */
export function buildBolt(): BufferGeometry {
  const brass = new SolidBuilder()
  brass.add(new CylinderGeometry(BOLT.radius, BOLT.radius, BOLT.length, 26), lying(BOLT.length / 2, 0, 0))
  brass.add(turned([[0, 0], [2, 0], [2, 4.4], [4.2, 6], [4.6, 8], [3.4, 10], [0, 10.6]], 24), facing(BOLT.length * 0.42, 0, BOLT.radius - 0.6))
  return brass.build()
}

/** The flat bar with its fixed screws. Its left end has a stop for the wheels. */
export function buildRail(): BufferGeometry {
  const brass = new SolidBuilder()
  const { length, bottom, height, z, depth } = RAIL
  brass.block({ x: 0, y: bottom, z, width: length, height, depth, bevel: 0.8, grain: 'x', seed: 71, crown: 0.06 })
  brass.block({ x: 0, y: bottom - 2, z: z - 1.4, width: 6, height: height + 7, depth: depth + 2.6, bevel: 1.2, grain: 'y', seed: 72 })
  for (let x = 40; x < length; x += 122) addScrew(brass, x, bottom + height * 0.42, z + depth, 2.7, x)
  return brass.build()
}

/** A wheel with a groove and five holes in its web. Its axis is Z. */
export function buildWheel(): BufferGeometry {
  const brass = new SolidBuilder()
  const { radius, depth, groove } = WHEEL
  const [half, neck] = [depth / 2, radius - groove]
  brass.add(turned([[0, -half + 1.4], [radius - 4, -half + 1.4], [radius - 3, -half], [radius + 1.4, -half], [radius + 1.6, -half + 1.4], [neck, -2.2], [neck, 2.2], [radius + 1.6, half - 1.4], [radius + 1.4, half], [radius - 3, half], [radius - 4, half - 1.4], [0, half - 1.4]], 44), facing(0, 0, 0))
  for (let hole = 0; hole < 5; hole++) {
    const angle = (hole / 5) * Math.PI * 2
    brass.add(new TorusGeometry(1.9, 0.55, 8, 18), at(Math.cos(angle) * 6, Math.sin(angle) * 6, half - 1.3), 0.7)
  }
  return brass.build()
}

/** The brass holder for the card: a rim below it and at the lower half of its sides. Its origin is the middle of the card. */
export function buildHolder(): BufferGeometry {
  const brass = new SolidBuilder()
  const [x, y] = [CARD.width / 2, CARD.height / 2]
  const side = 34
  const rim = { depth: 5.2, bevel: 0.9, crown: 0.1 }
  brass.block({ ...rim, x: -x - 4, y: -y - 4.4, z: 0, width: CARD.width + 8, height: 4, grain: 'x', seed: 81 })
  // The lip in front of the lower edge of the card.
  brass.block({ x: -x - 4, y: -y - 0.6, z: 4, width: CARD.width + 8, height: 4, depth: 1.2, bevel: 0.4, grain: 'x', seed: 82 })
  for (const direction of [-1, 1]) {
    const outside = direction < 0 ? -x - 4 : x + 0.4
    brass.block({ ...rim, x: outside, y: -y - 0.6, z: 0, width: 3.6, height: side, grain: 'y', seed: 83 + direction })
    brass.block({ x: direction < 0 ? -x - 4 : x - 1.4, y: -y - 0.6, z: 4, width: 5.4, height: side, depth: 1.2, bevel: 0.4, grain: 'y', seed: 86 + direction })
    addScrew(brass, direction * (x - 24), -y - 2.4, 5.2, 1.5, direction)
  }
  return brass.build()
}
