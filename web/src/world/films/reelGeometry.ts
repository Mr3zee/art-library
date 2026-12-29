import { BufferAttribute, BufferGeometry, ExtrudeGeometry, LatheGeometry, Path, Shape, Vector2 } from 'three'
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { addScrew, at, facing } from '../objects/parts.ts'
import { GRAIN_TILE, SolidBuilder } from '../objects/SolidBuilder.ts'
import { rounded } from '../objects/turned.ts'
import { FLANGE, WOUND } from './leaderPath.ts'

/** The reel in the can, in parts of the radius of the can. It has five openings, as a projector reel. */
const REEL = { edge: FLANGE.edge, hub: 0.24, hole: 0.045, rim: FLANGE.rim, spokes: 5, spoke: 0.11 }
const FLANGE_MM = FLANGE.thickness
/** Enough sides that the edge of the reel is round in front of the reader. */
const FACES = 128
/** The reel in front of the reader is so many times larger than on a shelf, so a turned part needs more sides than its size alone says. */
const NEAR = 3.5
/** The turns of the film that the reader sees as single lines. Real film has more of them than the screen has pixels. */
const TURNS = 104
/** The edges of the turns look a little to the middle and a little away from it, so the light makes two long wedges on them, as on a record. */
const ROUND = 0.34
/** The depth of the wound film behind its front, in millimeters, and the place of its front behind the front flange. */
const DEEP = 20
export const FILM_BEHIND = 2.2
/** From the front of the reel to the back of its rear flange. */
export const REEL_DEPTH = FILM_BEHIND + DEEP + FLANGE_MM
/** The spokes are pressed this much lower than the hub and the rim, in millimeters. */
const PRESSED = 0.55
/** The three screws of the hub: their distance from the axis and their radius, in millimeters of a can with a radius of 92. */
const SCREW = { away: 12.5, radius: 2.2 }

/** The outline of a plate with its five openings. */
function plateShape(radius: number): Shape {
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
  return shape
}

/** The parts of one curve in the outline of a plate. */
const CURVE = FACES / 2

/** The pressed plate with its five openings, below the hub and the rim. */
function createPlate(radius: number): BufferGeometry {
  const step = (Math.PI * 2) / REEL.spokes
  const plate = new ExtrudeGeometry(plateShape(radius), { depth: FLANGE_MM - PRESSED - 0.5, bevelEnabled: true, bevelThickness: 0.25, bevelSize: 0.25, bevelSegments: 2, curveSegments: CURVE })
  const [place, uv] = [plate.getAttribute('position'), plate.getAttribute('uv')]
  // The lines of the brush go along each spoke. The builder makes the picture larger, so the lines get their size here.
  for (let first = 0; first < uv.count; first += 3) {
    const corners = [first, first + 1, first + 2]
    const [x, y] = [corners.reduce((sum, index) => sum + place.getX(index), 0), corners.reduce((sum, index) => sum + place.getY(index), 0)]
    const spoke = Math.round((Math.atan2(y, x) - Math.PI / 2) / step)
    const [cos, sin] = [Math.cos(Math.PI / 2 + spoke * step), Math.sin(Math.PI / 2 + spoke * step)]
    for (const index of corners) {
      const [along, across] = [place.getX(index) * cos + place.getY(index) * sin, place.getY(index) * cos - place.getX(index) * sin]
      uv.setXY(index, (along * 10) / GRAIN_TILE.length + spoke * 0.37, (across * 5) / GRAIN_TILE.width + spoke * 0.23)
    }
  }
  // three.js gives each triangle points of its own, and the soft edges need them. After that, the graphics card gets a point of several triangles only one time.
  return mergeVertices(rounded(plate))
}

type Profile = readonly (readonly [number, number])[]

/** The rolled rim of the front flange. */
function frontRim(radius: number): Profile {
  const [rim, edge] = [REEL.rim * radius - 0.3, REEL.edge * radius]
  return [[edge, -FLANGE_MM], [edge, -0.6], [edge - 0.3, -0.16], [edge - 0.9, 0], [edge - 1.4, 0], [rim + 1.4, 0], [rim + 0.9, 0], [rim + 0.35, -0.12], [rim, -PRESSED - 0.02]]
}

function rearRim(radius: number): Profile {
  const [rim, edge, rear] = [REEL.rim * radius - 0.3, REEL.edge * radius, -REEL_DEPTH]
  return [[rim, rear + 0.3], [rim, rear], [edge - 0.6, rear], [edge, rear + 0.6], [edge, rear + FLANGE_MM - 0.6], [edge - 0.6, rear + FLANGE_MM], [rim, rear + FLANGE_MM], [rim, rear + 0.3]]
}

/** A turned part of the reel. Its lines go around the axis. */
const turnedPart = (profile: Profile) => rounded(new LatheGeometry(profile.map(([x, y]) => new Vector2(x, y)), FACES), NEAR)

/**
 * The metal of the reel. Its axis is Z, and its front is at Z = 0. The front flange is a pressed plate with a rolled rim and a turned hub with three
 * screws. The rear flange is an equal plate behind the film.
 */
export function createReel(radius: number): BufferGeometry {
  const steel = new SolidBuilder()
  const [hub, groove, hole] = [REEL.hub * radius - 1.2, 0.195 * radius, REEL.hole * radius]
  const [web, low] = [-PRESSED - 0.02, -0.34]
  const plate = createPlate(radius)
  steel.add(plate.clone(), at(0, 0, 0.25 - FLANGE_MM))
  // A narrow turned ring covers the place where the lines of the spokes meet.
  steel.add(turnedPart([[REEL.hub * radius + 0.3, web - 0.2], [REEL.hub * radius + 0.2, web + 0.04], [hub - 0.1, web + 0.04]]), facing(0, 0, 0))
  const rear = -REEL_DEPTH
  steel.add(plate, at(0, 0, rear + 0.25))
  steel.add(turnedPart(rearRim(radius)), facing(0, 0, 0))
  steel.add(turnedPart(frontRim(radius)), facing(0, 0, 0))
  // The screws are in a shallow turned ring.
  const [inner, outer] = [SCREW.away - SCREW.radius - 1, SCREW.away + SCREW.radius + 1]
  steel.add(turnedPart([
    [hub, web], [hub - 0.2, -0.14], [hub - 0.7, 0], [hub - 1.1, 0], [groove + 1.1, 0], [groove + 0.7, 0], [groove, -0.35], [groove - 0.7, 0], [groove - 1.1, 0],
    [outer + 0.6, 0], [outer, low], [inner, low], [inner - 0.6, 0], [hole + 0.8, 0], [hole + 0.4, -0.05], [hole, -0.4], [hole, -FLANGE_MM],
  ]), facing(0, 0, 0))
  for (let index = 0; index < 3; index++) {
    const angle = Math.PI / 2 + (index * 2 * Math.PI) / 3
    addScrew(steel, Math.cos(angle) * SCREW.away, Math.sin(angle) * SCREW.away, low, SCREW.radius, index * 1.3 + 0.5)
  }
  return steel.build()
}

/** A shadow doesn't show a smaller step in the outline of a rim, in millimeters. */
const STEP_MM = 0.1

/** The outline of a turned part with its rounded edges, which reach 0.2 mm over the points of its profile. */
function outlineOf(part: BufferGeometry): Profile {
  const points = part.getAttribute('position')
  const angle = (index: number) => Math.atan2(points.getZ(index), points.getX(index))
  const outline: (readonly [number, number])[] = []
  for (let index = 0; index < points.count; index++) {
    if (Math.abs(angle(index) - angle(0)) > 1e-4) continue
    const point = [Math.hypot(points.getX(index), points.getZ(index)), points.getY(index)] as const
    if (!outline.some(([x, y]) => Math.hypot(point[0] - x, point[1] - y) < 1e-3)) outline.push(point)
  }
  part.dispose()
  return thinOut(outline)
}

const closed = (outline: Profile): Profile => [...outline, ...outline.slice(0, 1)]

/** Leaves out each point that is on the way between its neighbors. */
function thinOut(outline: Profile): Profile {
  const [first, last] = [outline[0], outline.at(-1)]
  if (!first || !last || outline.length < 3) return outline
  const [x, y] = [last[0] - first[0], last[1] - first[1]]
  const away = outline.map((point) => Math.abs((point[0] - first[0]) * y - (point[1] - first[1]) * x) / Math.hypot(x, y))
  const most = away.reduce((best, value, index) => (value > (away[best] ?? 0) ? index : best), 0)
  if ((away[most] ?? 0) <= STEP_MM) return [first, last]
  return [...thinOut(outline.slice(0, most + 1)), ...thinOut(outline.slice(most)).slice(1)]
}

/**
 * The forms that throw the shadow of the reel: its flanges and its hub, with their exact outlines, openings, and bevels, but without screws and turned lines. The
 * film is only 2 mm behind the front flange, so a form with moved outlines shows there.
 */
export function createReelShadow(radius: number): BufferGeometry[] {
  const [hub, hole, web] = [REEL.hub * radius - 1.2, REEL.hole * radius, -PRESSED - 0.02]
  const ring = (profile: Profile, faces = FACES) => new LatheGeometry(profile.map(([x, y]) => new Vector2(x, y)), faces).rotateX(Math.PI / 2)
  const { holes, ...outline } = plateShape(radius).extractPoints(CURVE)
  // An arc of an opening is a small part of a circle.
  const sparse = (points: Vector2[]) => points.filter((_, index) => index % 4 === 0 || index === points.length - 1)
  const shape = new Shape(outline.shape)
  shape.holes.push(...holes.map((points) => {
    const half = points.length / 2
    return new Path(points.length > FACES * 1.5 ? [...sparse(points.slice(0, half)), ...sparse(points.slice(half))] : sparse(points))
  }))
  const plate = (back: number) => new ExtrudeGeometry(shape, { depth: FLANGE_MM - PRESSED - 0.5, bevelEnabled: true, bevelThickness: 0.25, bevelSize: 0.25, bevelSegments: 1 }).translate(0, 0, back + 0.25)
  return [
    plate(-FLANGE_MM),
    plate(-REEL_DEPTH),
    // The front rim is open at its back, as the real one. The back of a form throws the shadow, so a closed one would throw another shadow.
    ring(outlineOf(turnedPart(frontRim(radius)))),
    ring(closed(outlineOf(turnedPart(rearRim(radius))))),
    ring(closed([[hole, -FLANGE_MM], [hub, web], [hub - 0.6, 0], [hole + 0.6, 0], [hole, -0.4]]), FACES / 2),
  ]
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
    const loose = Math.sin(turn * 2.4) * 0.6 + Math.sin(turn * 0.61 + 1) * 0.4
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
