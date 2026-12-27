import { BufferAttribute, BufferGeometry, CubicBezierCurve, Vector2 } from 'three'
import { hash } from '../../../design/noise.ts'
import type { StripPoint } from './forms.ts'

/** The reels: their radius, the part of it that the film fills, and their middles, from the middle of the table and from its upper side. */
export const REEL = { radius: 78, film: [0.88, 0.5], places: [[-78, 322], [92, 316]] } as const
/** The wheels with teeth, and the rollers that guide the film or press it on such a wheel. */
export const TOOTHED = { radius: 13, places: [[-8, 182], [-8, 74]] } as const
export const ROLLER = { radius: 6, guides: [[-34, 196], [22, 62]], pressers: [[11.4, 182], [-8, 54.6]] } as const
/** The film stands upright between the two parts of the gate, beside the lens. */
export const GATE = { x: -44.4, low: 90, high: 150 } as const

/** A wheel that the film goes around, with its middle and its radius. The film turns to the left around it, or to the right. */
export interface Wheel {
  x: number
  y: number
  radius: number
  turn: 'left' | 'right'
}

/** The largest angle between two points on a wheel. */
const STEP = Math.PI / 14

/** The direction of the film between two wheels, as an angle. The film is straight there and touches both. */
function headingOf(from: Wheel, to: Wheel): number {
  const signed = ({ radius, turn }: Wheel) => (turn === 'left' ? radius : -radius)
  const [wide, high] = [to.x - from.x, to.y - from.y]
  return Math.atan2(high, wide) + Math.asin((signed(from) - signed(to)) / Math.hypot(wide, high))
}

/**
 * The way of a film that is tight around wheels.
 *
 * @param start the direction on the first wheel, and `end` the one on the last wheel, as angles. Without them, the film comes from the wheel, or it ends at it
 */
export function aroundWheels(wheels: readonly Wheel[], start?: number, end?: number): StripPoint[] {
  const headings = wheels.slice(1).map((wheel, index) => headingOf(wheels[index] ?? wheel, wheel))
  return wheels.flatMap(({ x, y, radius, turn }, index) => {
    const sign = turn === 'left' ? 1 : -1
    const last = headings.at(-1) ?? 0
    const from = headings[index - 1] ?? start ?? headings[0] ?? 0
    const to = headings[index] ?? end ?? last
    // The film goes the short way, and never backwards.
    const angle = ((sign * (to - from)) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2)
    const steps = Math.max(1, Math.ceil(angle / STEP))
    const count = angle < 1e-6 ? 0 : steps
    return Array.from({ length: count + 1 }, (_, step) => {
      const heading = from + sign * angle * (count === 0 ? 0 : step / count)
      const [alongX, alongY] = [Math.cos(heading), Math.sin(heading)]
      return { x: x + sign * radius * alongY, y: y - sign * radius * alongX, alongX, alongY }
    })
  })
}

/** A free loop of the film between two points. `by` is the way of its curve from each end. */
export function looseLoop(from: StripPoint, to: StripPoint, by: readonly [number, number], steps = 18): StripPoint[] {
  const curve = new CubicBezierCurve(
    new Vector2(from.x, from.y), new Vector2(from.x + from.alongX * by[0], from.y + from.alongY * by[0]),
    new Vector2(to.x - to.alongX * by[1], to.y - to.alongY * by[1]), new Vector2(to.x, to.y),
  )
  return Array.from({ length: steps - 1 }, (_, step) => {
    const share = (step + 1) / steps
    const [{ x, y }, along] = [curve.getPoint(share), curve.getTangent(share)]
    return { x, y, alongX: along.x, alongY: along.y }
  })
}

/** The points of the film between the two reels. */
export function filmWay(): StripPoint[] {
  const half = 0.2
  const wheel = ([x, y]: readonly [number, number], radius: number, turn: Wheel['turn']): Wheel => ({ x, y, radius: radius + half, turn })
  const reel = (index: 0 | 1) => wheel(REEL.places[index], REEL.radius * REEL.film[index], 'right')
  const before = aroundWheels([reel(0), wheel(ROLLER.guides[0], ROLLER.radius, 'left'), wheel(TOOTHED.places[0], TOOTHED.radius, 'right')], undefined, Math.PI)
  const after = aroundWheels([wheel(TOOTHED.places[1], TOOTHED.radius, 'left'), wheel(ROLLER.guides[1], ROLLER.radius, 'left'), reel(1)], (-35 * Math.PI) / 180)
  const down = { x: GATE.x, alongX: 0, alongY: -1 }
  const [into, out] = [{ ...down, y: GATE.high + 2 }, { ...down, y: GATE.low - 2 }]
  const [last, first] = [before.at(-1) ?? into, after[0] ?? out]
  // The film is loose before and after the gate, because it stops there for each picture.
  return [...before, ...looseLoop(last, into, [30, 14]), into, out, ...looseLoop(out, first, [18, 16]), ...after]
}

const LETTER_STEPS = 9
/**
 * A line of quick handwriting on the rim of a round can: joined letters with loops, some of them higher or lower than the others.
 *
 * @param letters the number of the letters of each word
 * @param place the radius of the rim, the height of the line, and the angle of its start
 */
export function handwriting(letters: readonly number[], { radius, y, from }: { radius: number; y: number; from: number }, size: number, seed: number): BufferGeometry {
  const [positions, normals, uvs, indices]: [number[], number[], number[], number[]] = [[], [], [], []]
  const pen = size * 0.17
  let begin = 0
  letters.forEach((count, word) => {
    const points = Array.from({ length: count * LETTER_STEPS + 1 }, (_, step) => {
      const at = step / LETTER_STEPS
      const letter = Math.min(count - 1, Math.floor(at))
      const [kind, wide] = [hash(letter, word, seed), hash(word, letter, seed + 3)]
      const angle = (at - letter) * Math.PI * 2
      const [up, down] = [kind > 0.74 || letter === 0 ? 2.1 : 1, kind < 0.14 ? 1.1 : 0]
      const wave = 0.5 - Math.cos(angle) / 2
      const across = begin + size * (at * 0.82 - Math.sin(angle) * (0.2 + wide * 0.16))
      const high = size * (wave * up - Math.max(0, -Math.sin(angle)) * down)
      // The writing leans to the right.
      return new Vector2(across + high * 0.32, high)
    })
    begin += size * (count * 0.82 + 1.1)
    const start = positions.length / 3
    points.forEach((point, index) => {
      const along = (points[index + 1] ?? point).clone().sub(points[index - 1] ?? point).normalize()
      for (const side of [1, -1]) {
        const angle = from + (point.x - along.y * pen * side * 0.5) / radius
        positions.push(Math.sin(angle) * radius, y + point.y + along.x * pen * side * 0.5, Math.cos(angle) * radius)
        normals.push(Math.sin(angle), 0, Math.cos(angle))
        uvs.push(0, 0)
      }
      if (index > 0) {
        const own = start + index * 2
        indices.push(own - 2, own - 1, own + 1, own - 2, own + 1, own)
      }
    })
  })
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3))
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2))
  geometry.setIndex(indices)
  return geometry
}
