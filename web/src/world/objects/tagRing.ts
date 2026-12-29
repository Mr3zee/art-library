import { BoxGeometry, BufferAttribute, BufferGeometry, SphereGeometry, TorusGeometry, Vector3 } from 'three'
import { CASE, CASE_DEPTH } from './caseForm.ts'
import { addScrew, at } from './parts.ts'
import { RING, RING_MIDDLE, TWINE_MM } from './ringPlan.ts'
import { tube } from './shapes.ts'
import { SolidBuilder } from './SolidBuilder.ts'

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
  brass.add(new TorusGeometry(RING.radius, RING.wire, 10, 48), at(0, RING_MIDDLE, 0))
  return brass.build()
}

/** The soft shadows of the hook and of the ring show no more than these forms. */
export const buildHookShadow = (): BufferGeometry[] => [
  new BoxGeometry(PLATE.width, PLATE.top - PLATE.bottom, PLATE.depth).translate(0, (PLATE.top + PLATE.bottom) / 2, PLATE.depth / 2 - RING.out),
  new BoxGeometry(2 * RING.hook, 2 * RING.hook, RING.out).translate(0, 0, -RING.out / 2),
]
export const buildRingShadow = (): BufferGeometry => new TorusGeometry(RING.radius, RING.wire, 5, 24).translate(0, RING_MIDDLE, 0)

/** A case on its twine, in the room of the ring. */
export interface LoopEnd {
  /** The middle of the hole at the front of the case. */
  x: number
  y: number
  z: number
  /** The angle of the case against the clock, in radians. */
  turn: number
}

/** The picture of the twine has this many strands side by side, and one strand is so long on the twine, in millimeters. */
const STRANDS = 24
const STRAND_MM = 1.7
const PICTURE_MM = STRANDS * STRAND_MM
const SIDES = 6
/** The hitch is so far outside of the edge of the case. */
const KNOT_MM = 2.6

/** Collects cords with the attributes of the papers, because the twine is one drawing with the cases. */
class CordBuilder {
  private readonly values: Record<'position' | 'normal' | 'uv', number[]> = { position: [], normal: [], uv: [] }
  private readonly tints: number[] = []
  private readonly indices: number[] = []

  /** A cord through all points. Each piece shows its own part of the strands, so the twist goes on without a break. @param ends the radius at the last point, in parts of the usual one */
  add(points: readonly Vector3[], isClosed: boolean, radius = TWINE_MM, ends = 1) {
    const count = points.length
    const last = isClosed ? count : count - 1
    const at = (index: number) => points[isClosed ? (index + count) % count : Math.max(0, Math.min(count - 1, index))] ?? new Vector3()
    const ways = Array.from({ length: last + 1 }, (_, index) => {
      const [here, before, after] = [at(index), at(index - 1), at(index + 1)]
      return here.clone().sub(before).normalize().add(after.clone().sub(here).normalize()).normalize()
    })
    // The side of each ring follows from the ring before it, so the cord doesn't turn over in a bend.
    const first = ways[0] ?? new Vector3(0, 0, 1)
    const sides = [(Math.abs(first.x) < 0.9 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0)).projectOnPlane(first).normalize()]
    for (const way of ways.slice(1)) sides.push((sides.at(-1) ?? first).clone().projectOnPlane(way).normalize())
    // The last ring of a closed cord is the first one.
    const [start = first, end = first] = [sides[0], sides.at(-1)]
    const rest = isClosed ? Math.atan2(new Vector3().crossVectors(end, start).dot(first), end.dot(start)) : 0
    const rings = ways.map((way, index) => {
      const across = (sides[index] ?? start).clone().applyAxisAngle(way, (rest * index) / last)
      return { here: at(index), across, out: new Vector3().crossVectors(way, across), size: radius * (index === last && !isClosed ? ends : 1) }
    })
    let long = 0
    for (let index = 0; index < last; index++) {
      const [from, to] = [rings[index], rings[index + 1]]
      if (!from || !to) continue
      const piece = from.here.distanceTo(to.here)
      const u = (long % STRAND_MM) / PICTURE_MM
      const base = this.tints.length
      for (const [ring, along] of [[from, u], [to, Math.min(1, u + piece / PICTURE_MM)]] as const) {
        for (let side = 0; side <= SIDES; side++) {
          const angle = (side / SIDES) * 2 * Math.PI
          const normal = ring.across.clone().multiplyScalar(Math.cos(angle)).addScaledVector(ring.out, Math.sin(angle))
          this.values.position.push(...ring.here.clone().addScaledVector(normal, ring.size).toArray())
          this.values.normal.push(...normal.toArray())
          this.values.uv.push(along, side / SIDES)
          this.tints.push(1)
        }
      }
      for (let side = 0; side < SIDES; side++) {
        const corner = base + side
        this.indices.push(corner, corner + 1, corner + SIDES + 1, corner + 1, corner + SIDES + 2, corner + SIDES + 1)
      }
      long += piece
    }
  }

  build(rect: readonly [number, number, number, number]): BufferGeometry {
    const cord = new BufferGeometry()
    const count = this.tints.length
    const each = (values: readonly number[]) => new Float32Array(Array.from({ length: count }, () => values).flat())
    for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2]] as const) cord.setAttribute(name, new BufferAttribute(new Float32Array(this.values[name]), size))
    cord.setAttribute('tint', new BufferAttribute(new Float32Array(this.tints), 1))
    cord.setAttribute('spread', new BufferAttribute(each([1, 1]), 2))
    cord.setAttribute('pictureRect', new BufferAttribute(each(rect), 4))
    cord.setIndex(this.indices)
    return cord
  }
}

/** The way from the hole of a case to its edge in a direction of the case. @param across to the right side @param up to the upper end */
const toEdge = (across: number, up: number) => Math.min(up > 0 ? CASE.eye / up : Infinity, CASE.width / 2 / Math.max(0.001, Math.abs(across)))

/** The points of a hanging twine, from the hitch to the wire. The short pieces are at the wire, where it goes back to its case. */
const HANG_SHARES = [0, 0.2, 0.4, 0.6, 0.8, 0.9, 1] as const

/** A cord with a fixed length between two points. If it is longer than the way, it hangs down. */
function hang(from: Vector3, to: Vector3, length: number): Vector3[] {
  const pointsFor = (sag: number) => HANG_SHARES.map((share) => {
    // The twine of a chosen case goes behind it at once. Each other twine stays at the depth of its case, so it is behind the cases in front of that one.
    const z = from.z > to.z ? to.z + (from.z - to.z) * (1 - share) ** 3 : from.z + (to.z - from.z) * share ** 24
    return new Vector3(from.x + (to.x - from.x) * share, from.y + (to.y - from.y) * share - sag * 4 * share * (1 - share), z)
  })
  const longOf = (points: readonly Vector3[]) => points.reduce((sum, point, index) => sum + (index === 0 ? 0 : point.distanceTo(points[index - 1] ?? point)), 0)
  let [least, most] = [0, length]
  for (let step = 0; step < 12; step++) {
    const middle = (least + most) / 2
    if (longOf(pointsFor(middle)) < length) least = middle
    else most = middle
  }
  return pointsFor(least)
}

/** The end of a twine that isn't tied yet hangs so far behind its bow. */
const LOOSE_END_MM = 5

/** The length of the twine from the wire to the hole of a case that hangs still. */
export const twineLength = (on: number, to: LoopEnd) => Math.hypot(to.x - on, to.y - wireAt(on))

/** The height of the wire of the ring at a place from its middle. */
const wireAt = (on: number) => RING_MIDDLE - Math.sqrt(RING.radius ** 2 - on ** 2)

/**
 * The twine of a case: both sides of the loop go around the wire of the ring, a hitch holds them at the edge of the case, and one turn goes through its hole.
 *
 * @param on the place on the wire, from the middle @param length see `twineLength` @param rect the strands in the picture
 * @param off the bow is so far away from the wire, while the case comes to the ring or leaves it. Then the side behind the wire isn't tied yet, and only its end hangs over the bow
 */
export function buildTwine(on: number, to: LoopEnd, length: number, rect: readonly [number, number, number, number], off: { y: number; z: number } | null = null): BufferGeometry {
  const twine = new CordBuilder()
  const wire = new Vector3(on, wireAt(on) + (off?.y ?? 0), off?.z ?? 0)
  const way = new Vector3(wire.x - to.x, wire.y - to.y, 0).normalize()
  // The direction of the twine, as the case has it.
  const [sin, cos] = [Math.sin(to.turn), Math.cos(to.turn)]
  const edge = toEdge(way.x * cos + way.y * sin, -way.x * sin + way.y * cos)
  const at = (along: number, z: number) => new Vector3(to.x, to.y, z).addScaledVector(way, along)
  const [front, back] = [to.z + TWINE_MM, to.z - CASE_DEPTH - TWINE_MM]
  const knot = at(edge + KNOT_MM, to.z - CASE_DEPTH / 2)
  const around = RING.wire + TWINE_MM
  const free = Math.max(length - edge - KNOT_MM - 0.01, 0)
  const aside = new Vector3(TWINE_MM * 1.05, 0, 0)
  // One side goes up in front, over the wire, and down behind.
  const up = hang(knot.clone().add(aside), wire.clone().add(new Vector3(0, 0, around)), free)
  const down = hang(knot.clone().sub(aside), wire.clone().sub(new Vector3(0, 0, around)), free).reverse()
  const over = [0.25, 0.5, 0.75].map((share) => new Vector3(on, wire.y + Math.sin(Math.PI * share) * around, wire.z + Math.cos(Math.PI * share) * around))
  const hole = [at(edge, back), at(0.6, back), at(0, to.z - CASE_DEPTH / 2), at(0.6, front), at(edge, front)]
  if (off) twine.add([...hole, ...up, ...over, wire.clone().add(new Vector3(0, -LOOSE_END_MM, -around))], false)
  else twine.add([...up, ...over, ...down, ...hole], true)
  // The hitch: one thick turn around both sides, and two short ends.
  const side = new Vector3(way.y, -way.x, 0)
  const turnAround = Array.from({ length: 6 }, (_, step) => {
    const angle = (step / 6) * 2 * Math.PI
    return knot.clone().addScaledVector(side, Math.cos(angle) * 1.35).addScaledVector(way, Math.cos(angle) * 0.35).add(new Vector3(0, 0, Math.sin(angle) * 1.15))
  })
  twine.add(turnAround, true, TWINE_MM * 1.25)
  for (const sign of [1, -1]) {
    const tail = [[1, 0.2, 1], [3, 0.5, 1.3], [4.6, -2.2, 0.8]].map(([wide = 0, along = 0, z = 0]) => knot.clone().addScaledVector(side, sign * wide).addScaledVector(way, along).add(new Vector3(0, 0, z)))
    twine.add(tail, false, TWINE_MM * 0.9, 0.5)
  }
  return twine.build(rect)
}
