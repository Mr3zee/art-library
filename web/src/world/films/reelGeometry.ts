import { BufferAttribute, BufferGeometry, ExtrudeGeometry, Path, Shape } from 'three'
import { WOUND } from './leaderPath.ts'

/** The reel in the can, in parts of the radius of the can. It has five openings, as a projector reel. */
const REEL = { edge: 0.86, hub: 0.24, hole: 0.045, rim: 0.76, spokes: 5, spoke: 0.11 }
const FLANGE_MM = 1.4
const FACES = 64
/** The turns of the film show as rings of a different light. */
const TURNS = 24

/** The front flange of the reel. Its axis is Z, and its front is at Z = 0. */
export function createFlange(radius: number): BufferGeometry {
  const shape = new Shape().absarc(0, 0, REEL.edge * radius, 0, Math.PI * 2, false)
  const step = (Math.PI * 2) / REEL.spokes
  for (let index = 0; index < REEL.spokes; index++) {
    const middle = Math.PI / 2 + (index + 0.5) * step
    // A spoke is equally wide from the hub to the rim.
    const half = (share: number) => step / 2 - Math.asin(REEL.spoke / 2 / share)
    const [inner, outer] = [REEL.hub, REEL.rim]
    const hole = new Path()
    hole.absarc(0, 0, outer * radius, middle - half(outer), middle + half(outer), false)
    hole.absarc(0, 0, inner * radius, middle + half(inner), middle - half(inner), true)
    hole.closePath()
    shape.holes.push(hole)
  }
  shape.holes.push(new Path().absarc(0, 0, REEL.hole * radius, 0, Math.PI * 2, true))
  const geometry = new ExtrudeGeometry(shape, { depth: FLANGE_MM - 0.6, bevelEnabled: true, bevelThickness: 0.3, bevelSize: 0.3, bevelSegments: 1, curveSegments: 14 })
  return geometry.translate(0, 0, -FLANGE_MM + 0.3)
}

/** The film on the reel, seen from its edge: a flat ring from the hub to the last turn. `tint` makes the turns. */
export function createWoundFilm(radius: number): BufferGeometry {
  const [positions, normals, uvs, tints, indices]: number[][] = [[], [], [], [], []]
  const rings = TURNS + 1
  for (let ring = 0; ring < rings; ring++) {
    const share = 0.12 + ((WOUND - 0.12) * ring) / (rings - 1)
    // Tight and loose turns follow each other without a pattern.
    const tint = 0.8 + 0.2 * Math.sin(ring * 2.4) + 0.12 * Math.sin(ring * 7.1)
    for (let face = 0; face <= FACES; face++) {
      const angle = (face / FACES) * Math.PI * 2
      positions?.push(Math.cos(angle) * share * radius, Math.sin(angle) * share * radius, 0)
      normals?.push(0, 0, 1)
      uvs?.push(0, 0)
      tints?.push(tint)
    }
  }
  const row = FACES + 1
  for (let ring = 0; ring + 1 < rings; ring++) {
    for (let face = 0; face < FACES; face++) {
      const at = ring * row + face
      indices?.push(at, at + row, at + row + 1, at, at + row + 1, at + 1)
    }
  }
  const geometry = new BufferGeometry()
  for (const [name, values, size] of [['position', positions, 3], ['normal', normals, 3], ['uv', uvs, 2], ['tint', tints, 1]] as const) {
    geometry.setAttribute(name, new BufferAttribute(new Float32Array(values ?? []), size))
  }
  geometry.setIndex(indices ?? [])
  return geometry
}
