import { BufferAttribute, BufferGeometry } from 'three'
import { GRAIN_OF_ROUND } from './roundness.ts'

/** One ring of a small head, in parts of its radius. */
interface HeadRing {
  r: number
  y: number
  /** The direction of the surface: outward and up. */
  normal: readonly [number, number]
  /** The same number as the ring before, or a half of it. */
  facets: number
}

/** So many facets that the outline of a head has no corner in a very near picture. */
const OUTLINE = 24

const direction = (out: number, up: number) => {
  const length = Math.hypot(out, up)
  return [out / length, up / length] as const
}

/** The height of a screw head over its foot, by the distance to its middle. */
const heightOfScrew = (reach: number) => 0.51 * Math.sqrt(Math.max(0, 1 - reach * reach * 0.72))
/** The ring where the round of the head starts. The dark gap is outside of it. */
const SHOULDER = 0.9
/** The height of the facets of the head, so the slot lies on them. */
export const heightOfSlot = (reach: number) => heightOfScrew(0) + ((heightOfScrew(SHOULDER) - heightOfScrew(0)) * reach) / SHOULDER

const SCREW: readonly HeadRing[] = [
  { r: 1, y: 0, normal: direction(1, 0.35), facets: OUTLINE },
  { r: SHOULDER, y: heightOfScrew(SHOULDER), normal: direction(0.66, 0.75), facets: OUTLINE / 2 },
  { r: 0, y: heightOfScrew(0), normal: [0, 1], facets: OUTLINE / 2 },
]

/** The rings of a ball that is `flat` times as high as wide. The part behind the last ring is on the nail. */
const ball = (flat: number): readonly HeadRing[] =>
  ([[-0.6, OUTLINE], [0, OUTLINE], [0.6, OUTLINE], [1.1, OUTLINE / 2], [Math.PI / 2, OUTLINE / 2]] as const).map(([angle, facets]) => {
    const [r, y] = [Math.max(0, Math.cos(angle)), Math.sin(angle)]
    return { r: r < 1e-9 ? 0 : r, y: y * flat, normal: direction(r, y / flat), facets }
  })

/** The head of a screw without its slot. Its axis is y, and its foot is at 0. It has no lower side. */
export const screwHead = (radius: number) => headOf(SCREW, radius)

/** The flat ball of a nail. Its axis is y, and its middle is at 0. */
export const nailHead = (radius: number, flat: number) => headOf(ball(flat), radius)

/**
 * A small head that is round at its outline. A person sees corners only at the outline, so the rings near the middle have half of the facets.
 * It has fewer triangles than a turned piece with 10 facets.
 */
function headOf(rings: readonly HeadRing[], radius: number): BufferGeometry {
  const [positions, normals, uvs, indices]: [number[], number[], number[], number[]] = [[], [], [], []]
  const around = GRAIN_OF_ROUND.around(radius)
  let way = 0
  rings.forEach(({ r, y, normal, facets }, index) => {
    const before = rings[index - 1]
    const start = positions.length / 3
    if (before) way += Math.hypot(r - before.r, y - before.y) * radius
    for (let facet = 0; facet <= facets; facet++) {
      const angle = ((facet % facets) / facets) * Math.PI * 2
      const [sin, cos] = [Math.sin(angle), Math.cos(angle)]
      positions.push(r * radius * sin, y * radius, r * radius * cos)
      normals.push(normal[0] * sin, normal[1], normal[0] * cos)
      uvs.push((facet / facets) * around, way * GRAIN_OF_ROUND.across)
    }
    if (!before) return
    const step = before.facets / facets
    const under = start - before.facets - 1
    for (let facet = 0; facet < facets; facet++) {
      const [left, right] = [under + facet * step, under + (facet + 1) * step]
      const [upper, beside] = [start + facet, start + facet + 1]
      for (let part = left; part < right; part++) indices.push(part, part + 1, part < left + step / 2 ? upper : beside)
      if (r > 0) indices.push(left + Math.ceil(step / 2), beside, upper)
    }
  })
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3))
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2))
  geometry.setIndex(indices)
  return geometry
}
