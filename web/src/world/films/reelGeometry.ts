import { BufferAttribute, BufferGeometry, ExtrudeGeometry, Path, Shape } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { GRAIN_TILE } from '../objects/SolidBuilder.ts'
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
const SCREW = { away: 12.5, radius: 2.7, slot: 0.45 }

/** A point of the cut through a turned part: its radius, its height, and the direction of the light on it. */
type Cut = readonly [radius: number, z: number, out: number, front: number]

/** Turned metal around the axis. The brush went around it, so its lines are circles. */
function turned(strips: readonly (readonly Cut[])[], faces: number): BufferGeometry {
  const [positions, normals, uvs, tints, indices]: [number[], number[], number[], number[], number[]] = [[], [], [], [], []]
  for (const strip of strips) {
    const mean = strip.reduce((sum, [radius]) => sum + radius, 0) / strip.length
    // A whole number of pictures goes around, so the lines have no seam.
    const around = Math.max(1, Math.round((2 * Math.PI * mean) / GRAIN_TILE.length))
    let way = 0
    strip.forEach(([radius, z, out, front], index) => {
      const before = strip[index - 1]
      if (before) way += Math.hypot(radius - before[0], z - before[1])
      for (let face = 0; face <= faces; face++) {
        const angle = (face / faces) * 2 * Math.PI
        const size = Math.hypot(out, front)
        positions.push(Math.cos(angle) * radius, Math.sin(angle) * radius, z)
        normals.push((Math.cos(angle) * out) / size, (Math.sin(angle) * out) / size, front / size)
        uvs.push((face / faces) * around, (mean + way) / GRAIN_TILE.width)
        tints.push(1)
      }
      if (!before) return
      const [to, from] = [positions.length / 3 - faces - 1, positions.length / 3 - 2 * (faces + 1)]
      for (let face = 0; face < faces; face++) indices.push(from + face, to + face, to + face + 1, from + face, to + face + 1, from + face + 1)
    })
  }
  return geometryOf(positions, normals, uvs, tints, indices)
}

function geometryOf(positions: number[], normals: number[], uvs: number[], tints: number[], indices: number[]): BufferGeometry {
  const geometry = new BufferGeometry()
  for (const [name, values, size] of [['position', positions, 3], ['normal', normals, 3], ['uv', uvs, 2], ['tint', tints, 1]] as const) {
    geometry.setAttribute(name, new BufferAttribute(new Float32Array(values), size))
  }
  geometry.setIndex(indices)
  return geometry
}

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
  const deep = FLANGE_MM - PRESSED
  const plate = new ExtrudeGeometry(shape, { depth: deep - 0.5, bevelEnabled: true, bevelThickness: 0.25, bevelSize: 0.25, bevelSegments: 2, curveSegments: FACES / 2 })
  const { position, uv } = plate.attributes as Record<'position' | 'uv', BufferAttribute>
  for (let index = 0; index < uv.count; index++) uv.setXY(index, position.getX(index) / GRAIN_TILE.length, position.getY(index) / GRAIN_TILE.width)
  plate.setAttribute('tint', new BufferAttribute(new Float32Array(position.count).fill(1), 1))
  plate.setIndex(Array.from({ length: position.count }, (_, index) => index))
  return plate.translate(0, 0, -FLANGE_MM + 0.25)
}

/** The head of a screw: a low dome with a dark slot. @param turn the direction of its slot */
function createScrew(x: number, y: number, turn: number): BufferGeometry {
  const { radius, slot } = SCREW
  const [low, top] = [-0.34, 0]
  const head = turned([[[radius, low, 1, 0.2], [radius * 0.94, low * 0.45, 1, 0.8], [radius * 0.7, top - 0.04, 0.35, 1], [0.01, top - 0.01, 0, 1]]], 24)
  const [long, z] = [radius * 0.86, top]
  const groove = geometryOf(
    [[-long, -slot], [long, -slot], [long, slot], [-long, slot]].flatMap(([a = 0, b = 0]) => [a, b, z]),
    [0, -0.6, 0.8, 0, -0.6, 0.8, 0, 0.6, 0.8, 0, 0.6, 0.8],
    [0, 0, 0, 0, 0, 0, 0, 0],
    [0.07, 0.07, 0.2, 0.2],
    [0, 1, 2, 0, 2, 3],
  )
  return mergeGeometries([head, groove]).rotateZ(turn).translate(x, y, 0)
}

/** The front flange of the reel. Its axis is Z, and its front is at Z = 0: a pressed plate, its rolled rim, and the turned hub with three screws. */
export function createFlange(radius: number): BufferGeometry {
  const at = (share: number) => share * radius
  const web = -PRESSED - 0.02
  const [rimIn, rimOut] = [at(REEL.rim) + 0.4, at(REEL.edge)]
  const rim: Cut[][] = [
    [[rimIn, web, -1, 0.4], [rimIn + 0.35, -0.12, -1, 1], [rimIn + 0.9, 0, 0, 1]],
    [[rimIn + 0.9, 0, 0, 1], [rimOut - 0.9, 0, 0, 1]],
    [[rimOut - 0.9, 0, 0, 1], [rimOut - 0.3, -0.16, 1, 1], [rimOut, -0.6, 1, 0], [rimOut, -FLANGE_MM, 1, 0]],
  ]
  const [hubOut, groove, hole] = [at(REEL.hub) - 1.2, at(0.195), at(REEL.hole)]
  const hub: Cut[][] = [
    [[hole, -FLANGE_MM, -1, 0], [hole, -0.4, -1, 0], [hole + 0.4, -0.05, -1, 1], [hole + 0.8, 0, 0, 1]],
    // The screws are in a shallow turned ring.
    [[hole + 0.8, 0, 0, 1], [SCREW.away - SCREW.radius - 1.6, 0, 0, 1], [SCREW.away - SCREW.radius - 1, -0.34, 0.2, 1], [SCREW.away + SCREW.radius + 1, -0.34, -0.2, 1], [SCREW.away + SCREW.radius + 1.6, 0, 0, 1], [groove - 0.7, 0, 0, 1]],
    [[groove - 0.7, 0, 0.5, 1], [groove, -0.35, 0, 1], [groove + 0.7, 0, -0.5, 1]],
    [[groove + 0.7, 0, 0, 1], [hubOut - 0.7, 0, 0, 1]],
    [[hubOut - 0.7, 0, 0, 1], [hubOut - 0.2, -0.14, 1, 1], [hubOut, web, 1, 0.3]],
  ]
  const screws = [0, 1, 2].map((index) => {
    const angle = Math.PI / 2 + (index * 2 * Math.PI) / 3
    return createScrew(Math.cos(angle) * SCREW.away, Math.sin(angle) * SCREW.away, index * 1.3 + 0.5)
  })
  const parts = [createPlate(radius), turned(rim, FACES), turned(hub, FACES), ...screws]
  const flange = mergeGeometries(parts)
  for (const part of parts) part.dispose()
  return flange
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
