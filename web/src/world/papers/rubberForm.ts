import { BufferAttribute, BufferGeometry, Vector3 } from 'three'
import type { SolidPart } from '../objects/SolidBuilder.ts'

/** The size of the rubber in millimeters of the book. Its rubbing end is at x = 0, and its lower side is at z = 0. */
export const RUBBER = { width: 17, height: 8.4, depth: 6.4 }
/** The corners are worn round. */
export const WORN = 1.7
/** A sleeve of thin card is around the middle, so the hand stays clean and both ends of the rubber are free. */
const SLEEVE = { from: 5.4, to: 15.2, thick: 0.35, round: 1.15 }
const ARC = 6

interface Bar {
  from: number
  to: number
  height: number
  low: number
  high: number
  round: number
}

/**
 * A bar along the X axis with round edges and round corners.
 *
 * @param cuts more places along the bar where the brightness can change
 * @param tint the brightness at a place along the bar
 */
function roundBar({ from, to, height, low, high, round }: Bar, cuts: readonly number[], tint: (x: number) => number): BufferGeometry {
  const [positions, normals, tints, indices]: [number[], number[], number[], number[]] = [[], [], [], []]
  const quarter = Math.PI / 2
  const corners = [[1, 1], [-1, 1], [-1, -1], [1, -1]] as const
  const around = corners.flatMap(([y, z], corner) => Array.from({ length: ARC + 1 }, (_, step) => {
    const angle = quarter * (corner + step / ARC)
    return { y: y * (height / 2 - round), z: (low + high) / 2 + z * ((high - low) / 2 - round), dy: Math.cos(angle), dz: Math.sin(angle) }
  }))
  // From the flat end over the round edge along the bar, and the same at the other end.
  const arc = Array.from({ length: ARC + 1 }, (_, step) => quarter * (1 - step / ARC))
  const rings = [
    ...arc.map((angle) => ({ x: from + round - round * Math.sin(angle), out: -Math.sin(angle), wide: Math.cos(angle) })),
    ...cuts.map((x) => ({ x, out: 0, wide: 1 })),
    ...arc.reverse().map((angle) => ({ x: to - round + round * Math.sin(angle), out: Math.sin(angle), wide: Math.cos(angle) })),
  ]
  for (const { x, out, wide } of rings) {
    for (const { y, z, dy, dz } of around) {
      positions.push(x, y + dy * wide * round, z + dz * wide * round)
      normals.push(out, dy * wide, dz * wide)
      tints.push(tint(x))
    }
  }
  const count = around.length
  for (let ring = 0; ring < rings.length - 1; ring++) {
    for (let at = 0; at < count; at++) {
      const [here, next] = [ring * count + at, ring * count + ((at + 1) % count)]
      indices.push(here, next, here + count, next, next + count, here + count)
    }
  }
  for (const [ring, isEnd] of [[0, false], [rings.length - 1, true]] as const) {
    for (let at = 1; at < count - 1; at++) indices.push(...(isEnd ? [0, at, at + 1] : [0, at + 1, at]).map((each) => ring * count + each))
  }
  const bar = build(positions, normals, tints, indices)
  // One piece from each ring to the next one, so the check of collisions knows the round ends.
  bar.userData['parts'] = rings.slice(1).map((_, ring): SolidPart => ({ start: ring * count, end: (ring + 2) * count }))
  return bar
}

/** The attributes of the shader for solid things. */
function build(positions: number[], normals: number[], tints: number[], indices: number[]): BufferGeometry {
  const geometry = new BufferGeometry()
  for (const [name, values, size] of [['position', positions, 3], ['normal', normals, 3], ['tint', tints, 1]] as const) geometry.setAttribute(name, new BufferAttribute(new Float32Array(values), size))
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(positions.flatMap((_, index) => (index % 3 === 0 ? [(positions[index] ?? 0) / 160, (positions[index + 1] ?? 0) / 40] : []))), 2))
  geometry.setIndex(indices)
  return geometry
}

/** The rubber itself: the end that rubs is gray from the ink, and it is darker where the sleeve begins. */
export const buildRubber = () => {
  const { width, height, depth } = RUBBER
  return roundBar({ from: 0, to: width, height, low: 0, high: depth, round: WORN }, [2.6, 4.4, SLEEVE.from - 0.05, SLEEVE.to + 0.05], (x) => {
    if (x < 1.2) return 0.72
    if (x < 2.7) return 0.88
    return x > 5 && x < 15.4 ? 0.7 : 1
  })
}

/** The card has a light band at both of its ends. */
export const buildSleeve = () => {
  const { from, to, thick, round } = SLEEVE
  const bands = [from + 1.3, from + 1.31, from + 1.9, from + 1.91, to - 1.91, to - 1.9, to - 1.31, to - 1.3]
  return roundBar({ from, to, height: RUBBER.height + 2 * thick, low: -thick, high: RUBBER.depth + thick, round }, bands, (x) => {
    const beside = Math.min(x - from, to - x)
    return beside > 1.305 && beside < 1.905 ? 1.75 : 1
  })
}

/** The points of both forms that can be on their outline. */
export const OUTLINE: readonly Vector3[] = ([
  { from: 0, to: RUBBER.width, height: RUBBER.height, low: 0, high: RUBBER.depth, round: WORN },
  { from: SLEEVE.from, to: SLEEVE.to, height: RUBBER.height + 2 * SLEEVE.thick, low: -SLEEVE.thick, high: RUBBER.depth + SLEEVE.thick, round: SLEEVE.round },
] satisfies Bar[]).flatMap(({ from, to, height, low, high, round }) => [-1, 1].flatMap((x) => [-1, 1].flatMap((y) => [-1, 1].flatMap((z) => {
  const corner = new Vector3((from + to) / 2 + x * ((to - from) / 2 - round), y * (height / 2 - round), (low + high) / 2 + z * ((high - low) / 2 - round))
  // The corner is a part of a ball. These are its directions along the edges, between them, and to the outside.
  return [[1, 0, 0], [0, 1, 0], [0, 0, 1], [1, 1, 0], [1, 0, 1], [0, 1, 1], [1, 1, 1]].map(([dx = 0, dy = 0, dz = 0]) => corner.clone().addScaledVector(new Vector3(x * dx, y * dy, z * dz).normalize(), round))
}))))
