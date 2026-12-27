import { BufferAttribute, BufferGeometry, Color, MathUtils, Vector3 } from 'three'
import { tokens } from '../../design/design.ts'
import { hash } from '../../design/noise.ts'
import { FEATHER_KINDS, SOLID_UV } from '../materials/featherMaterial.ts'

const FEATHERS = 400
/** For a slow graphics card, or without one, fewer and wider plumes fill the same head. */
const FEW = { feathers: 170, width: 1.45 }
const STEPS = 9
/** The feathers at the back are behind the others for each place of the camera. */
const BACK = -0.5
/** The golden angle puts each feather between the ones before it. */
const TURN = 2.399963

/** The dark heart of the head: no light comes through the middle. In parts of the length of the head. */
const HEART = { points: [[0, 0.03], [0.05, 0], [0.13, -0.14], [0.2, -0.3], [0.23, -0.46], [0.2, -0.62], [0.12, -0.74], [0, -0.8]], segments: 20 } as const

interface Vertex {
  place: Vector3
  normal: Vector3
  uv: readonly [number, number]
  color: Color
  soft: number
}

/**
 * The head of the duster: many plumes in tiers. The long ones go down from the middle, and the short ones arch over them
 * at the outside. The order of the triangles is from the back to the front, because the material is transparent.
 *
 * @param length from the ferrule, which is the origin, to the lowest tips
 * @param isLight the head has fewer plumes, because the computer is slow
 */
export function buildFeatherHead(length: number, isLight: boolean): BufferGeometry {
  const { feathers, width } = isLight ? FEW : { feathers: FEATHERS, width: 1 }
  const plumes = Array.from({ length: feathers }, (_, index) => createPlume(index, length, index / feathers, width)).filter((plume) => plume !== null)
  plumes.sort((one, other) => one.depth - other.depth)
  const vertices = [createHeart(length), ...plumes]
  const count = vertices.reduce((sum, each) => sum + each.vertices.length, 0)
  const positions = new Float32Array(count * 3)
  const normals = new Float32Array(count * 3)
  const uvs = new Float32Array(count * 2)
  const colors = new Float32Array(count * 3)
  const softs = new Float32Array(count)
  const indices: number[] = []
  let start = 0
  for (const { vertices: own, rowSize } of vertices) {
    own.forEach(({ place, normal, uv, color, soft }, index) => {
      const to = start + index
      place.toArray(positions, to * 3)
      normal.toArray(normals, to * 3)
      uvs.set(uv, to * 2)
      color.toArray(colors, to * 3)
      softs[to] = soft
      // Connects the vertex with the ones before it in its row and in the row before.
      if (index >= rowSize && index % rowSize > 0) indices.push(to - rowSize - 1, to - 1, to, to - rowSize - 1, to, to - rowSize)
    })
    start += own.length
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(positions, 3))
  geometry.setAttribute('normal', new BufferAttribute(normals, 3))
  geometry.setAttribute('uv', new BufferAttribute(uvs, 2))
  geometry.setAttribute('color', new BufferAttribute(colors, 3))
  geometry.setAttribute('soft', new BufferAttribute(softs, 1))
  geometry.setIndex(indices)
  return geometry
}

const smooth = (from: number, to: number, value: number) => {
  const share = Math.min(1, Math.max(0, (value - from) / (to - from)))
  return share * share * (3 - 2 * share)
}

/** The direction from the middle of the head: the head has the light of one soft ball. */
function roundNormal(place: Vector3, length: number): Vector3 {
  return new Vector3(place.x, (place.y + length * 0.46) * 0.72, place.z).normalize()
}

/** @param tier the first plumes (0) are long and inside, and the last ones (1) are short and outside */
function createPlume(index: number, length: number, tier: number, wider: number) {
  const random = (kind: number) => hash(index, kind, 3)
  const turn = index * TURN + random(9) * 0.7
  const out = new Vector3(Math.cos(turn), 0, Math.sin(turn))
  if (out.z < BACK) return null
  const reach = length * (1 - 0.5 * tier ** 1.4) * (0.86 + random(1) * 0.24)
  const spread = 1.6 * tier ** 0.52 + (random(2) - 0.5) * (0.22 + 0.5 * tier)
  const droop = 0.95 + random(6) * 0.35
  const curl = (random(7) - 0.4) * 1.1
  const width = (0.12 + random(3) * 0.06) * length * (1 - 0.2 * tier) * wider
  const roll = (random(5) - 0.5) * 0.9
  const kind = Math.floor(random(8) * FEATHER_KINDS)
  const [dark, base, light] = [tokens['color.feather.dark'], tokens['color.feather.base'], tokens['color.feather.light']].map((color) => new Color(color)) as [Color, Color, Color]
  const color = dark.lerp(base, random(4) * 0.75)
  const shade = 0.62 + random(12) * 0.38
  const across = new Vector3(-Math.sin(turn), 0, Math.cos(turn))
  // No two plumes look the same: half of them show the picture mirrored, each one begins at another height of it, and each one bends to a side.
  const mirror = random(13) < 0.5 ? -1 : 1
  const from = random(14) * 0.24
  const bend = (random(15) - 0.5) * 0.7
  // The plumes come out of the ferrule at different heights, so the top of the head is no smooth ball.
  const center = out.clone().multiplyScalar(length * 0.025).setY(-random(16) * 0.09 * length * tier)
  const vertices: Vertex[] = []
  let depth = 0
  for (let step = 0; step <= STEPS; step++) {
    const along = step / STEPS
    const angle = spread * Math.max(-0.2, 1 - (droop * 1.25 * along * reach) / length) + curl * along ** 3
    const way = out.clone().multiplyScalar(Math.sin(angle)).add(new Vector3(0, -Math.cos(angle), 0))
    if (step > 0) center.addScaledVector(way, reach / STEPS).addScaledVector(across, (bend * along ** 1.5 * reach) / STEPS)
    if (step === Math.round(STEPS * 0.6)) depth = center.z
    // The vane turns around its shaft.
    const side = across.clone().applyAxisAngle(way, roll * (0.4 + 0.6 * along))
    const face = side.clone().cross(way)
    for (const edge of [-1, 0, 1]) {
      const cup = edge === 0 ? 0 : -0.24 * width * Math.sin(along * Math.PI * 0.8)
      const place = center.clone().addScaledVector(side, edge * width).addScaledVector(face, face.dot(out) > 0 ? cup : -cup)
      const normal = roundNormal(place, length).addScaledVector(side, edge * 0.3).addScaledVector(out, 0.25).normalize()
      // Little light comes to the roots and between the plumes.
      const open = 0.16 + 0.8 * Math.max(smooth(0.1, 0.95, along), 0.34 * tier) * (0.7 + 0.3 * smooth(0.1, 0.36, Math.hypot(place.x, place.z) / length))
      const tone = color.clone().lerp(light, smooth(0.5, 1, along) * (0.1 + random(11) * 0.5)).multiplyScalar(open * shade)
      const below = Math.max(0, -place.y)
      vertices.push({ place, normal, uv: [(kind + (edge * mirror + 1) / 2) / FEATHER_KINDS, MathUtils.lerp(from, 1, along)], color: tone, soft: (below ** 2 / length) * (0.7 + random(10) * 0.6) })
    }
  }
  return { vertices, rowSize: 3, depth }
}

function createHeart(length: number) {
  const color = new Color(tokens['color.feather.dark']).multiplyScalar(0.12)
  const vertices = HEART.points.flatMap(([radius, height]) =>
    Array.from({ length: HEART.segments + 1 }, (_, index): Vertex => {
      const angle = (index / HEART.segments) * Math.PI * 2
      const place = new Vector3(Math.cos(angle) * radius, height, Math.sin(angle) * radius).multiplyScalar(length)
      return { place, normal: roundNormal(place, length), uv: SOLID_UV, color, soft: Math.max(0, -place.y) ** 2 / length }
    }),
  )
  return { vertices, rowSize: HEART.segments + 1 }
}
