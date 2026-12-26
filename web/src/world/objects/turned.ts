import { BufferAttribute, BufferGeometry, CatmullRomCurve3, CylinderGeometry, ExtrudeGeometry, LatheGeometry, SphereGeometry, TorusGeometry, Vector2, Vector3 } from 'three'
import { CHORD_MM, facetsOf, GRAIN_OF_ROUND } from './roundness.ts'
import { soften } from './soften.ts'

/** Two parts of a profile that meet at a sharper angle than this have an edge between them. It is a cosine. */
const EDGE = 0.45
/** An edge has a small round, which catches a line of light. A piece that is thinner than `least` is too small for it. */
const ROUND = { size: 0.35, share: 0.3, least: 3 }
/** Dirt and tarnish stay in a hollow that is narrower than this, in millimeters. */
const HOLLOW = { radius: 1.6, dark: 0.45 }
/** The samples of the curve between two points, before the ones that nobody sees go away. */
const SAMPLES = 8

/** One ring of a round piece: its radius and height, the direction of its surface, and its brightness. */
interface Ring {
  r: number
  y: number
  normal: readonly [number, number]
  shade: number
}

interface Sample {
  x: number
  y: number
  /** The direction of the way. */
  to: readonly [number, number]
}

const unit = (x: number, y: number) => {
  const length = Math.hypot(x, y) || 1
  return [x / length, y / length] as const
}
const turnOf = (one: readonly [number, number], two: readonly [number, number]) => Math.atan2(one[0] * two[1] - one[1] * two[0], one[0] * two[0] + one[1] * two[1])
const outOf = ([x, y]: readonly [number, number]) => [y, -x] as const

/** The largest angle between two rings. The light between them is exact at both, so they need less than the facets around the axis. */
const MOST_BEND = Math.PI / 5

/** Leaves out each sample that changes neither the outline nor the light. */
function thinOut(samples: readonly Sample[]): Sample[] {
  const kept = samples.slice(0, 1)
  let from = 0
  for (let next = 2; next < samples.length; next++) {
    const [first, last] = [samples[from], samples[next]]
    if (!first || !last) break
    const [dx, dy] = unit(last.x - first.x, last.y - first.y)
    const isEven = samples.slice(from + 1, next).every(({ x, y }) => Math.abs((x - first.x) * dy - (y - first.y) * dx) <= CHORD_MM)
    if (isEven && Math.abs(turnOf(first.to, last.to)) <= MOST_BEND) continue
    const before = samples[next - 1]
    if (before) kept.push(before)
    from = next - 1
  }
  const end = samples.at(-1)
  return end && samples.length > 1 ? [...kept, end] : kept
}

/** The smooth way through the points between two edges. */
function sampleRun(points: readonly (readonly [number, number])[], isCoarse: boolean): Sample[] {
  if (points.length < 3) {
    const [[x0, y0] = [0, 0], [x1, y1] = [0, 0]] = points
    const to = unit(x1 - x0, y1 - y0)
    return [{ x: x0, y: y0, to }, { x: x1, y: y1, to }]
  }
  const curve = new CatmullRomCurve3(points.map(([x, y]) => new Vector3(x, y, 0)), false, 'centripetal')
  const count = (points.length - 1) * (isCoarse ? 1 : SAMPLES)
  const at = Array.from({ length: count + 1 }, (_, index) => {
    const { x, y } = curve.getPoint(index / count)
    const to = curve.getTangent(index / count)
    return { x: Math.max(0, x), y, to: unit(to.x, to.y) }
  })
  return isCoarse ? at : thinOut(at)
}

/** The parts of a profile between its sharp corners. Two neighbors share the corner. */
function runsOf(points: readonly (readonly [number, number])[]): (readonly (readonly [number, number])[])[] {
  const runs: (readonly (readonly [number, number])[])[] = []
  let start = 0
  points.forEach(([x, y], index) => {
    const [before, after] = [points[index - 1], points[index + 1]]
    if (!before) return
    if (after && Math.cos(turnOf(unit(x - before[0], y - before[1]), unit(after[0] - x, after[1] - y))) > EDGE) return
    runs.push(points.slice(start, index + 1))
    start = index
  })
  return runs
}

/** The rings of a piece from the lathe. The way through the points has the inner side at its left. */
function ringsOf(profile: readonly (readonly [number, number])[], isCoarse: boolean): Ring[] {
  const points = profile.filter(([x, y], index) => index === 0 || Math.hypot(x - (profile[index - 1]?.[0] ?? 0), y - (profile[index - 1]?.[1] ?? 0)) > 1e-4)
  const runs = runsOf(points).map((run) => sampleRun(run, isCoarse))
  const rings: Ring[] = []
  const push = ({ x, y, to }: Sample, shade = 1) => rings.push({ r: Math.max(0, x), y, normal: outOf(to), shade })
  const isSmall = isCoarse || Math.max(...points.map(([x]) => x)) < ROUND.least
  let entry: Sample | null = null
  runs.forEach((run, index) => {
    const next = runs[index + 1]
    const own = entry ? [entry, ...run.slice(1)] : [...run]
    entry = null
    const [last, corner] = [own.at(-2), own.at(-1)]
    let edge: Sample[] = []
    if (next && last && corner && !isSmall) {
      const [first, second] = next
      if (first && second) {
        const reach = (one: Sample, two: Sample) => Math.min(ROUND.size, ROUND.share * Math.hypot(one.x - two.x, one.y - two.y))
        const [back, forth] = [reach(last, corner), reach(first, second)]
        const from = { x: corner.x - corner.to[0] * back, y: corner.y - corner.to[1] * back, to: corner.to }
        const until = { x: first.x + first.to[0] * forth, y: first.y + first.to[1] * forth, to: first.to }
        own[own.length - 1] = from
        entry = until
        edge = [0.5].map((share) => {
          const mix = (a: number, b: number, c: number) => (1 - share) ** 2 * a + 2 * share * (1 - share) * b + share ** 2 * c
          const slope = (a: number, b: number, c: number) => (1 - share) * (b - a) + share * (c - b)
          return { x: mix(from.x, corner.x, until.x), y: mix(from.y, corner.y, until.y), to: unit(slope(from.x, corner.x, until.x), slope(from.y, corner.y, until.y)) }
        })
      }
    }
    own.forEach((sample, at) => {
      const [before, after] = [own[at - 1], own[at + 1]]
      // A turn to the right is a hollow.
      const bend = before && after ? -turnOf(before.to, after.to) / Math.max(0.01, Math.hypot(after.x - before.x, after.y - before.y)) : 0
      push(sample, 1 - HOLLOW.dark * Math.min(1, Math.max(0, bend * HOLLOW.radius)))
    })
    const isHollow = edge.length > 0 && corner && next?.[0] && turnOf(corner.to, next[0].to) < 0
    for (const sample of edge) push(sample, isHollow ? 1 - HOLLOW.dark : 1)
  })
  return rings
}

/**
 * A round piece from the lathe. The profile goes through all points with a smooth curve, so the outline has no straight
 * parts. A sharp corner of the profile stays an edge with a small round.
 *
 * The size of the piece decides how many facets and rings it needs to look round, see `facetsOf`.
 *
 * @param profile points of [radius, height]. The side to the left of the way through them is the inner one.
 * @param segments `ROUND_FROM` or more, or none: the size decides. A smaller number is exact: the piece has corners on purpose, for example a nut, or
 * there are many of them
 * @param steps the parts between two points. They count only for a piece with many more segments than its size needs: its caller drew it for a very near
 * view, and it stays exactly so. The lock of the red cabinet is one, and the stakeholder approved it.
 */
export function turned(profile: readonly (readonly [number, number])[], segments = 0, steps = 1): BufferGeometry {
  const widest = Math.max(...profile.map(([x]) => x))
  return steps > 1 && segments >= facetsOf(widest) * FINE ? drawn(profile, segments, steps) : lathe(profile, segments, 1)
}

/** A caller that gives so many times the facets that the size needs has drawn the piece itself. */
const FINE = 1.35

/** The piece with exactly the given parts: smooth between its edges, and with sharp edges. */
function drawn(profile: readonly (readonly [number, number])[], segments: number, steps: number): BufferGeometry {
  const path = runsOf(profile).flatMap((run, index) => {
    const corners = run.map(([x, y]) => new Vector3(x, y, 0))
    const smooth = corners.length > 2 ? new CatmullRomCurve3(corners, false, 'centripetal').getPoints((corners.length - 1) * steps) : corners
    // The last point of a run is the first one of the next run.
    return smooth.slice(index > 0 ? 1 : 0).map(({ x, y }) => new Vector2(Math.max(0, x), y))
  })
  // `SolidBuilder.add` makes a `LatheGeometry` again by its size. A plain geometry stays as it is.
  return new BufferGeometry().copy(new LatheGeometry(path, segments))
}

/** A form with fewer facets than this keeps its number. */
const ROUND_FROM = 13

function lathe(profile: readonly (readonly [number, number])[], segments: number, scale: number): BufferGeometry {
  const isExact = segments > 0 && segments < ROUND_FROM
  const rings = ringsOf(profile, isExact)
  const widest = Math.max(...rings.map(({ r }) => r))
  return revolve(rings, isExact ? segments : facetsOf(widest * scale), widest)
}

/** The complete circle of a form of three.js. */
const isWhole = (length: number) => length >= Math.PI * 2 - 1e-6

/**
 * Gives a round form of three.js the facets that its size needs, and its edges a small round. A form that isn't round, that has corners on
 * purpose, or that somebody changed after three.js made it, stays as it is.
 *
 * @param scale how much larger the form is in the room
 */
export function rounded(geometry: BufferGeometry, scale = 1): BufferGeometry {
  if (geometry instanceof ExtrudeGeometry) return geometry.index ? geometry : soften(geometry)
  const round = roundFormOf(geometry, scale)
  if (!round) return geometry
  geometry.dispose()
  return round
}

function roundFormOf(geometry: BufferGeometry, scale: number): BufferGeometry | null {
  if (geometry instanceof LatheGeometry) {
    const { points, segments, phiStart, phiLength } = geometry.parameters
    if (segments < ROUND_FROM || !isWhole(phiLength) || isChanged(geometry, new LatheGeometry(points, segments, phiStart, phiLength))) return null
    return lathe(points.map(({ x, y }) => [x, y] as const), segments, scale)
  }
  if (geometry instanceof CylinderGeometry) {
    const { radiusTop, radiusBottom, height, radialSegments, heightSegments, openEnded, thetaStart, thetaLength } = geometry.parameters
    if (radialSegments < ROUND_FROM || !isWhole(thetaLength) || isChanged(geometry, new CylinderGeometry(radiusTop, radiusBottom, height, radialSegments, heightSegments, openEnded, thetaStart, thetaLength))) return null
    const side = [[radiusBottom, -height / 2], [radiusTop, height / 2]] as const
    return lathe(openEnded ? side : [[0, -height / 2], ...side, [0, height / 2]], radialSegments, scale)
  }
  if (geometry instanceof SphereGeometry) {
    const { radius, widthSegments, heightSegments, phiStart, phiLength, thetaStart, thetaLength } = geometry.parameters
    if (widthSegments < ROUND_FROM || isChanged(geometry, new SphereGeometry(radius, widthSegments, heightSegments, phiStart, phiLength, thetaStart, thetaLength))) return null
    const facets = facetsOf(radius * scale)
    return scaleGrain(new SphereGeometry(radius, Math.max(3, Math.ceil((facets * phiLength) / (Math.PI * 2))), Math.max(4, Math.ceil((facets * thetaLength) / (Math.PI * 2))), phiStart, phiLength, thetaStart, thetaLength), radius, Math.PI * radius)
  }
  if (geometry instanceof TorusGeometry) {
    const { radius, tube, radialSegments, tubularSegments, arc } = geometry.parameters
    if (tubularSegments < ROUND_FROM || isChanged(geometry, new TorusGeometry(radius, tube, radialSegments, tubularSegments, arc))) return null
    // A ring hangs on its top and stands on its foot, so it has a corner at each quarter, and the contact is exact.
    const around = isWhole(arc) ? Math.ceil(facetsOf((radius + tube) * scale) / 4) * 4 : Math.ceil((facetsOf((radius + tube) * scale) * arc) / (Math.PI * 2))
    return scaleGrain(new TorusGeometry(radius, tube, facetsOf(tube * scale), around, arc), radius, Math.PI * 2 * tube)
  }
  return null
}

/** A form that somebody bent, cut, or scaled doesn't agree with its own parameters any more. */
function isChanged(geometry: BufferGeometry, fresh: BufferGeometry): boolean {
  const [own, other] = [geometry.getAttribute('position'), fresh.getAttribute('position')]
  fresh.dispose()
  if (own.count !== other.count) return true
  const { array } = other
  return own.array.some((value, index) => Math.abs(value - (array[index] ?? 0)) > 1e-4)
}

function scaleGrain(geometry: BufferGeometry, radius: number, across: number): BufferGeometry {
  const uv = geometry.getAttribute('uv')
  for (let index = 0; index < uv.count; index++) uv.setXY(index, uv.getX(index) * GRAIN_OF_ROUND.around(radius), uv.getY(index) * across * GRAIN_OF_ROUND.across)
  return geometry
}

function revolve(rings: readonly Ring[], facets: number, widest: number): BufferGeometry {
  const count = (facets + 1) * rings.length
  const [positions, normals, uvs, shades] = [new Float32Array(count * 3), new Float32Array(count * 3), new Float32Array(count * 2), new Float32Array(count)]
  const around = GRAIN_OF_ROUND.around(widest)
  const indices: number[] = []
  for (let facet = 0; facet <= facets; facet++) {
    const angle = ((facet % facets) / facets) * Math.PI * 2
    const [sin, cos] = [Math.sin(angle), Math.cos(angle)]
    let way = 0
    rings.forEach(({ r, y, normal, shade }, ring) => {
      const at = facet * rings.length + ring
      const before = rings[ring - 1]
      if (before) way += Math.hypot(r - before.r, y - before.y)
      positions.set([r * sin, y, r * cos], at * 3)
      normals.set([normal[0] * sin, normal[1], normal[0] * cos], at * 3)
      uvs.set([(facet / facets) * around, way * GRAIN_OF_ROUND.across], at * 2)
      shades[at] = shade
      const after = rings[ring + 1]
      if (facet === facets || !after || (after.r === r && after.y === y)) return
      const beside = at + rings.length
      if (r > 0) indices.push(at, beside, at + 1)
      if (after.r > 0) indices.push(beside + 1, at + 1, beside)
    })
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(positions, 3))
  geometry.setAttribute('normal', new BufferAttribute(normals, 3))
  geometry.setAttribute('uv', new BufferAttribute(uvs, 2))
  geometry.setAttribute('shade', new BufferAttribute(shades, 1))
  geometry.setIndex(indices)
  return geometry
}
