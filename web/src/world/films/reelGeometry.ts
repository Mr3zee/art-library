import { BufferAttribute, BufferGeometry, ExtrudeGeometry, Path, Shape } from 'three'
import { addScrew, at, facing } from '../objects/parts.ts'
import { GRAIN_TILE, SolidBuilder } from '../objects/SolidBuilder.ts'
import { turned } from '../objects/turned.ts'
import { FLANGE, WOUND } from './leaderPath.ts'

/** The reel in the can, in parts of the radius of the can. It has five openings, as a projector reel. */
const REEL = { edge: FLANGE.edge, hub: 0.24, hole: 0.045, rim: FLANGE.rim, spokes: 5, spoke: 0.11 }
const FLANGE_MM = FLANGE.thickness
/** Enough sides that the edge of the reel is round in front of the reader. */
const FACES = 128
/** The turns of the film that the reader sees as single lines. Real film has more of them than the screen has pixels. */
const TURNS = 104
/** The edges of the turns look a little to the middle and a little away from it, so the light makes two long wedges on them, as on a record. */
const ROUND = 0.34
/** The depth of the wound film behind its front, in millimeters. */
const DEEP = 20
/** The spokes are pressed this much lower than the hub and the rim, in millimeters. */
const PRESSED = 0.55
/** The three screws of the hub: their distance from the axis and their radius, in millimeters of a can with a radius of 92. */
const SCREW = { away: 12.5, radius: 2.2 }

/** The pressed plate with its five openings, below the hub and the rim. */
function createPlate(radius: number): BufferGeometry {
  const shape = new Shape().absarc(0, 0, (REEL.edge - 0.008) * radius, 0, Math.PI * 2, false)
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
  shape.holes.push(new Path().absarc(0, 0, (REEL.hole + 0.006) * radius, 0, Math.PI * 2, true))
  const plate = new ExtrudeGeometry(shape, { depth: FLANGE_MM - PRESSED - 0.5, bevelEnabled: true, bevelThickness: 0.25, bevelSize: 0.25, bevelSegments: 2, curveSegments: FACES / 2 })
  const uv = plate.getAttribute('uv')
  // The metal is brushed in one direction. The builder makes the picture larger, so the lines get their size here.
  for (let index = 0; index < uv.count; index++) uv.setXY(index, (uv.getX(index) * 10) / GRAIN_TILE.length, (uv.getY(index) * 5) / GRAIN_TILE.width)
  return plate
}

/** The front flange of the reel. Its axis is Z, and its front is at Z = 0: a pressed plate, its rolled rim, and the turned hub with three screws. */
export function createFlange(radius: number): BufferGeometry {
  const steel = new SolidBuilder()
  const [rim, edge, hub, groove, hole] = [REEL.rim * radius + 0.4, REEL.edge * radius, REEL.hub * radius - 1.2, 0.195 * radius, REEL.hole * radius]
  const [web, low] = [-PRESSED - 0.02, -0.34]
  steel.add(createPlate(radius), at(0, 0, 0.25 - FLANGE_MM))
  steel.add(turned([[edge, -FLANGE_MM], [edge, -0.6], [edge - 0.3, -0.16], [edge - 0.9, 0], [edge - 1.4, 0], [rim + 1.4, 0], [rim + 0.9, 0], [rim + 0.35, -0.12], [rim, web]], FACES, 1), facing(0, 0, 0))
  // The screws are in a shallow turned ring.
  const [inner, outer] = [SCREW.away - SCREW.radius - 1, SCREW.away + SCREW.radius + 1]
  steel.add(turned([
    [hub, web], [hub - 0.2, -0.14], [hub - 0.7, 0], [hub - 1.1, 0], [groove + 1.1, 0], [groove + 0.7, 0], [groove, -0.35], [groove - 0.7, 0], [groove - 1.1, 0],
    [outer + 0.6, 0], [outer, low], [inner, low], [inner - 0.6, 0], [hole + 0.8, 0], [hole + 0.4, -0.05], [hole, -0.4], [hole, -FLANGE_MM],
  ], FACES, 1), facing(0, 0, 0))
  for (let index = 0; index < 3; index++) {
    const angle = Math.PI / 2 + (index * 2 * Math.PI) / 3
    addScrew(steel, Math.cos(angle) * SCREW.away, Math.sin(angle) * SCREW.away, low, SCREW.radius, index * 1.3 + 0.5)
  }
  return steel.build()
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
    const next = ring(share, 0, (turn % 2 ? ROUND : -ROUND) * (0.6 + 0.4 * loose), 0.7 + 0.3 * loose)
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
