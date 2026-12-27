import { BufferAttribute, BufferGeometry, SphereGeometry, TorusGeometry, Vector3 } from 'three'
import { joinGeometries } from './joinGeometries.ts'
import { addScrew, at } from './parts.ts'
import { RING, RING_MIDDLE, STRING_MM } from './ringPlan.ts'
import { tube } from './shapes.ts'
import { SolidBuilder } from './SolidBuilder.ts'
import { TAG } from './tagForm.ts'

/** The screw plate on the wall. It is low, because the rail of the boards is just below it. Its screws are beside the ring, so the reader sees both. */
const PLATE = { width: 27, top: 5, bottom: -8.4, depth: 1.8, screw: 10 }

/** The hook with its plate and its two screws. The origin is the place where the ring rests. */
export function buildHook(): BufferGeometry {
  const brass = new SolidBuilder()
  const wall = -RING.out
  brass.plate({ x: -PLATE.width / 2, y: PLATE.bottom, z: wall, width: PLATE.width, height: PLATE.top - PLATE.bottom, depth: PLATE.depth, bevel: 0.6, round: 4, crown: 0.2, corners: 6 })
  const middle = (PLATE.top + PLATE.bottom) / 2
  addScrew(brass, -PLATE.screw, middle, wall + PLATE.depth - 0.1, 2, 0.5)
  addScrew(brass, PLATE.screw, middle, wall + PLATE.depth - 0.1, 2, -0.7)
  // The wire comes out of the plate, goes up a little, and has its lowest place at the ring.
  const end = [0, 6, 7] as const
  brass.add(tube([[0, -5, wall + 1], [0, -4.4, wall + 6], [0, 0.6, wall + 14], [0, 1.7, -9], [0, 0, 0], [0, 1.2, 3.8], end], RING.hook), at(0, 0, 0))
  brass.add(new SphereGeometry(RING.hook * 1.3, 20, 14), at(...end))
  return brass.build()
}

/** The ring at its place on the hook. */
export function buildRing(): BufferGeometry {
  const brass = new SolidBuilder()
  brass.add(new TorusGeometry(RING.radius, RING.wire, 14, 72), at(0, RING_MIDDLE, 0))
  return brass.build()
}

export interface LoopEnd {
  /** The middle of the eyelet at the front of the card. */
  x: number
  y: number
  z: number
}

/** The points of a half circle around the X axis, from the front over the top or the bottom to the back. */
const bow = (x: number, y: number, z: number, radius: number, up: 1 | -1, parts: number) =>
  Array.from({ length: parts + 1 }, (_, step) => {
    const angle = (Math.PI * step) / parts
    return new Vector3(x, y + up * Math.sin(angle) * radius, z + Math.cos(angle) * radius)
  })

/** The loops of string, each around the wire of the ring and through an eyelet. @param loops `on` is the place of the loop on the wire, from the middle */
export function buildLoops(loops: readonly { on: number; to: LoopEnd }[]): BufferGeometry {
  const around = RING.wire + STRING_MM
  const parts = loops.map(({ on, to }) => {
    const wire = RING_MIDDLE - Math.sqrt(RING.radius ** 2 - on ** 2)
    const [front, back] = [to.z + STRING_MM, to.z - TAG.thickness - STRING_MM]
    const reach = (front - back) / 2
    // Over the wire, down behind the card, through the hole, and up in front of it. Near the card, both sides are straight.
    const above = Math.min(wire - 0.4, to.y + TAG.eye + 0.6)
    const top = bow(on, wire, 0, around, 1, 10)
    const hole = bow(to.x, to.y + TAG.hole - STRING_MM + reach, (front + back) / 2, reach, -1, 8).reverse()
    return buildClosedCord([...top, new Vector3(to.x, above, back), ...hole, new Vector3(to.x, above, front)], STRING_MM, 7)
  })
  const whole = joinGeometries(parts)
  for (const part of parts) part.dispose()
  return whole
}

/** A cord through all points and back to the first one. All of it lies near a plane across the X axis. */
function buildClosedCord(points: readonly Vector3[], radius: number, sides: number): BufferGeometry {
  const [positions, normals, uvs, indices]: [number[], number[], number[], number[]] = [[], [], [], []]
  let long = 0
  const count = points.length
  for (let index = 0; index <= count; index++) {
    const [before, here, after] = [points[(index + count - 1) % count], points[index % count], points[(index + 1) % count]]
    if (!before || !here || !after) continue
    const way = here.clone().sub(before).normalize().add(after.clone().sub(here).normalize()).normalize()
    const across = new Vector3(1, 0, 0).addScaledVector(way, -way.x).normalize()
    const out = new Vector3().crossVectors(way, across)
    for (let side = 0; side <= sides; side++) {
      const angle = (side / sides) * 2 * Math.PI
      const normal = across.clone().multiplyScalar(Math.cos(angle)).addScaledVector(out, Math.sin(angle))
      positions.push(...here.clone().addScaledVector(normal, radius).toArray())
      normals.push(...normal.toArray())
      uvs.push(long * 0.1, side / sides)
      if (index === count || side === sides) continue
      const at = index * (sides + 1) + side
      indices.push(at, at + 1, at + sides + 1, at + 1, at + sides + 2, at + sides + 1)
    }
    long += here.distanceTo(after)
  }
  const cord = new BufferGeometry()
  cord.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  cord.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3))
  cord.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2))
  cord.setAttribute('tint', new BufferAttribute(new Float32Array(positions.length / 3).fill(1), 1))
  cord.setIndex(indices)
  return cord
}

/** A place on the wire for each loop, so the loops lie side by side. */
export const loopPlace = (index: number, count: number) => (index - (count - 1) / 2) * (2 * STRING_MM + 0.15)
