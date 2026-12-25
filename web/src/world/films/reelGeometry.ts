import { BufferAttribute, BufferGeometry, ExtrudeGeometry, Path, Shape } from 'three'
import { GRAIN_TILE } from '../objects/SolidBuilder.ts'
import { FLANGE, WOUND } from './leaderPath.ts'

/** The reel in the can, in parts of the radius of the can. It has five openings, as a projector reel. */
const REEL = { edge: FLANGE.edge, hub: 0.24, hole: 0.045, rim: FLANGE.rim, spokes: 5, spoke: 0.11 }
const FLANGE_MM = FLANGE.thickness
/** Enough sides that the edge of the reel is round in front of the reader. */
const FACES = 128
/** The turns of the film that the reader sees as single lines. Real film has more of them than the screen has pixels. */
const TURNS = 68
/** The edges of the turns look a little to the middle and a little away from it, so the light makes two long wedges on them, as on a record. */
const ROUND = 0.42
/** The depth of the wound film behind its front, in millimeters. */
const DEEP = 20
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
  const geometry = new ExtrudeGeometry(shape, { depth: FLANGE_MM - 0.6, bevelEnabled: true, bevelThickness: 0.3, bevelSize: 0.3, bevelSegments: 3, curveSegments: FACES / 2 })
  const { position, uv } = geometry.attributes as Record<'position' | 'uv', BufferAttribute>
  // The metal is brushed in one direction.
  for (let index = 0; index < uv.count; index++) uv.setXY(index, position.getX(index) / GRAIN_TILE.length, position.getY(index) / GRAIN_TILE.width)
  return geometry.translate(0, 0, -FLANGE_MM + 0.3)
}

/** The film on the reel: the edges of its turns from the hub to the last one, and the outer side of the last turn. `tint` makes the turns. */
export function createWoundFilm(radius: number): BufferGeometry {
  const [positions, normals, tints, indices]: [number[], number[], number[], number[]] = [[], [], [], []]
  const ring = (share: number, z: number, slope: number, tint: number, isSide = false) => {
    const [out, front] = isSide ? [1, 0] : [Math.sin(slope), Math.cos(slope)]
    for (let face = 0; face <= FACES; face++) {
      const angle = (face / FACES) * Math.PI * 2
      const [x, y] = [Math.cos(angle), Math.sin(angle)]
      positions.push(x * share * radius, y * share * radius, z)
      normals.push(x * out, y * out, front)
      tints.push(tint)
    }
    return positions.length / 3 - FACES - 1
  }
  const join = (from: number, to: number) => {
    for (let face = 0; face < FACES; face++) indices.push(from + face, to + face, to + face + 1, from + face, to + face + 1, from + face + 1)
  }
  let last: number | null = null
  for (let turn = 0; turn <= TURNS; turn++) {
    const share = 0.12 + ((WOUND - 0.12) * turn) / TURNS
    // Tight and loose turns follow each other without a pattern.
    const loose = Math.sin(turn * 2.4) * 0.5 + Math.sin(turn * 0.61 + 1) * 0.3 + Math.sin(turn * 7.1) * 0.2
    const next = ring(share, 0, (turn % 2 ? ROUND : -ROUND) * (0.7 + 0.3 * loose), 0.72 + 0.26 * loose)
    if (last !== null) join(last, next)
    last = next
  }
  join(ring(WOUND, 0, 0, 0.8, true), ring(WOUND, -DEEP, 0, 0.8, true))
  const geometry = new BufferGeometry()
  for (const [name, values, size] of [['position', positions, 3], ['normal', normals, 3], ['tint', tints, 1]] as const) {
    geometry.setAttribute(name, new BufferAttribute(new Float32Array(values), size))
  }
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(tints.length * 2), 2))
  geometry.setIndex(indices)
  return geometry
}
