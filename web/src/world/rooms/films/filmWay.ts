import { BufferAttribute, BufferGeometry, CubicBezierCurve, Vector2, Vector3 } from 'three'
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

/** Film for a projector, in millimeters: from one hole to the next one, a hole along the film, and the places across it. The holes are at the edge that looks to the reader. */
export const STRIP = { pitch: 7.62, hole: 1.9, thick: 0.4, edge: 6.3, holeFrom: 3.5, holeTo: 5.3, frameFrom: -5.3, frameTo: 2.9 } as const

/** Collects flat pieces, each with its own normal and brightness. */
class Pieces {
  private readonly positions: number[] = []
  private readonly normals: number[] = []
  private readonly shades: number[] = []
  private readonly indices: number[] = []

  /** Four corners in a circle. The side of the normal is the visible one. */
  quad(corners: readonly Vector3[], normal: Vector3, shade = 1) {
    const start = this.positions.length / 3
    for (const { x, y, z } of corners) {
      this.positions.push(x, y, z)
      this.normals.push(normal.x, normal.y, normal.z)
      this.shades.push(shade)
    }
    const [a, b, c] = corners as [Vector3, Vector3, Vector3]
    const isForward = b.clone().sub(a).cross(c.clone().sub(a)).dot(normal) > 0
    this.indices.push(...(isForward ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]).map((each) => start + each))
  }

  build(): BufferGeometry {
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(this.positions), 3))
    geometry.setAttribute('normal', new BufferAttribute(new Float32Array(this.normals), 3))
    geometry.setAttribute('uv', new BufferAttribute(new Float32Array((this.positions.length / 3) * 2), 2))
    geometry.setAttribute('shade', new BufferAttribute(new Float32Array(this.shades), 1))
    geometry.setIndex(this.indices)
    return geometry
  }
}

/** A developed film along a way: one row of open holes, and a picture between two of them. Its middle is at z = 0. */
export function filmStrip(way: readonly StripPoint[]): BufferGeometry {
  const { pitch, hole, thick, edge, holeFrom, holeTo, frameFrom, frameTo } = STRIP
  const places: number[] = []
  way.forEach((point, index) => {
    const before = way[index - 1]
    places.push(before ? (places[index - 1] ?? 0) + Math.hypot(point.x - before.x, point.y - before.y) : 0)
  })
  const long = places.at(-1) ?? 0
  const pictures = Math.ceil(long / pitch)
  const stops = [...places, ...Array.from({ length: pictures }, (_, picture) => [picture * pitch, picture * pitch + hole]).flat()]
    .filter((stop) => stop <= long).sort((a, b) => a - b).filter((stop, index, all) => index === 0 || stop - (all[index - 1] ?? 0) > 1e-3)
  let from = 0
  const points = stops.map((stop) => {
    while (from < way.length - 2 && (places[from + 1] ?? 0) < stop) from++
    const [a, b] = [way[from] as StripPoint, way[from + 1] as StripPoint]
    const length = (places[from + 1] ?? 0) - (places[from] ?? 0)
    const share = length > 0 ? (stop - (places[from] ?? 0)) / length : 0
    const between = (key: keyof StripPoint) => a[key] + (b[key] - a[key]) * share
    return { place: new Vector3(between('x'), between('y'), 0), out: new Vector3(-between('alongY'), between('alongX'), 0).normalize() }
  })
  const pieces = new Pieces()
  points.slice(1).forEach((next, index) => {
    const last = points[index] ?? next
    const middle = ((stops[index] ?? 0) + (stops[index + 1] ?? 0)) / 2
    const picture = Math.floor(middle / pitch)
    const isAtHole = middle - picture * pitch < hole
    const bands: readonly (readonly [number, number, number])[] = isAtHole
      ? [[holeTo, edge, 1], [-edge, holeFrom, 1]]
      : [[frameTo, edge, 1], [frameFrom, frameTo, 2.3 + hash(picture, 5, 83) * 1.5], [-edge, frameFrom, 1]]
    const at = ({ place, out }: typeof next, up: number, z: number) => place.clone().addScaledVector(out, (up * thick) / 2).setZ(z)
    for (const up of [1, -1]) {
      const normal = last.out.clone().add(next.out).multiplyScalar(up).normalize()
      for (const [low, high, shade] of bands) pieces.quad([at(last, up, low), at(last, up, high), at(next, up, high), at(next, up, low)], normal, shade)
    }
    for (const side of [1, -1]) pieces.quad([at(last, 1, side * edge), at(last, -1, side * edge), at(next, -1, side * edge), at(next, 1, side * edge)], new Vector3(0, 0, side))
  })
  return pieces.build()
}

/**
 * A stroke of a pen on the rim of a round can.
 *
 * @param line the points of the stroke: the way along the rim from the start, and the height, in millimeters
 * @param rim the radius of the rim, and the angle of its start
 * @param steps the parts between two points. A long stroke needs them, because the rim is round
 */
export function ribbonOnRim(line: readonly (readonly [number, number])[], { radius, from }: { radius: number; from: number }, pen: number, steps = 1): BufferGeometry {
  const points = line.flatMap(([x, y], index) => {
    const [toX, toY] = line[index + 1] ?? [x, y]
    return Array.from({ length: index === line.length - 1 ? 1 : steps }, (_, step) => new Vector2(x + ((toX - x) * step) / steps, y + ((toY - y) * step) / steps))
  })
  const [positions, normals, indices]: [number[], number[], number[]] = [[], [], []]
  // Each part is a piece of its own and goes a little over its ends. A joined line folds over itself at a sharp corner.
  points.slice(1).forEach((next, index) => {
    const last = points[index] ?? next
    const along = next.clone().sub(last).normalize()
    const start = positions.length / 3
    for (const [end, over] of [[last, -pen / 3], [next, pen / 3]] as const) {
      for (const side of [1, -1]) {
        const angle = from + (end.x + along.x * over - (along.y * pen * side) / 2) / radius
        positions.push(Math.sin(angle) * radius, end.y + along.y * over + (along.x * pen * side) / 2, Math.cos(angle) * radius)
        normals.push(Math.sin(angle), 0, Math.cos(angle))
      }
    }
    indices.push(start, start + 1, start + 3, start, start + 3, start + 2)
  })
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3))
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array((positions.length / 3) * 2), 2))
  geometry.setIndex(indices)
  return geometry
}
