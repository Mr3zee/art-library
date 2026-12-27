import { BoxGeometry, CatmullRomCurve3, CylinderGeometry, Matrix4, PlaneGeometry, Shape, TubeGeometry, Vector3, type BufferGeometry } from 'three'
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { hash } from '../../design/noise.ts'
import { joinGeometries } from '../objects/joinGeometries.ts'
import { at } from '../objects/parts.ts'
import { extrude } from '../objects/shapes.ts'
import { GRAIN_TILE, SolidBuilder } from '../objects/SolidBuilder.ts'
import { turned } from '../objects/turned.ts'
import { withoutBack } from '../objects/withoutBack.ts'
import { PAD_MM, PAD_PARTS } from './padPlace.ts'
import { RatingWheel } from './RatingWheel.ts'
import type { StampFoot } from './StampTool.ts'
import { STAMP } from './wheelShape.ts'

const OUTWARD = new Matrix4().makeRotationX(Math.PI / 2)
/** Puts a turned piece on the axis of the stamp. */
const on = (z: number) => new Matrix4().makeTranslation(0, 0, z).multiply(OUTWARD)
/** Points of [radius, height] from the brass ring to the round end: a foot, a thin neck for the fingers, and a pear for the palm. */
const HANDLE = [[0, 0], [2.5, 0], [2.75, 0.5], [2.5, 1.1], [1.75, 2], [1.5, 3.6], [1.7, 6], [2.5, 8.8], [3.7, 11.6], [4.4, 14], [4.35, 15.8], [3.5, 17.3], [1.9, 18], [0, 18.2]] as const
const RING = [[0, 0], [3.1, 0], [3.2, 0.3], [2.9, 0.7], [2.6, 0.9], [2.6, 1.9], [0, 1.9]] as const

/**
 * The facets of the turned parts, and the rings between two points of their profile. The stamp is near the reader, so it has twice the facets that
 * its size needs.
 */
const TURNED = [48, 3] as const

/** A stamp of an office: the rubber, a mount, and a turned handle. The one for the ratings has a brass frame with its wheel between the mount and the handle. */
export function buildStamp(foot: StampFoot): Record<'wood' | 'rubber' | 'brass', BufferGeometry> {
  const [wood, rubber, brass] = [new SolidBuilder(), new SolidBuilder(), new SolidBuilder()]
  let start = 7.6
  let mount: BufferGeometry | null = null
  if (foot === 'rating') {
    rubber.add(new CylinderGeometry(3.6, 3.7, STAMP.rubber, 48), on(STAMP.rubber / 2))
    const { radius } = STAMP
    const tall = STAMP.mount - STAMP.rubber
    mount = buildMount(turned([[0, 0], [radius - 0.3, 0], [radius, 0.35], [radius, tall - 0.8], [radius - 0.5, tall - 0.1], [0, tall]], ...TURNED))
    RatingWheel.addHolder(brass)
    start = STAMP.frame
  } else {
    rubber.add(new BoxGeometry(31, 1.6, 9.4), on(0.8))
    wood.block({ x: -17, y: -6, z: 1.6, width: 34, height: 12, depth: 6, bevel: 1, grain: 'x', seed: 11, tint: 0.7 })
  }
  brass.add(turned(RING, ...TURNED), on(start))
  wood.addTurned(turned(HANDLE, ...TURNED), on(start + STAMP.ring - STAMP.frame), 4, 0.82)
  const turnedWood = wood.build()
  return { wood: mount ? joinGeometries([turnedWood, mount]) : turnedWood, rubber: rubber.build(), brass: brass.build() }
}

/** The lines of the grain on the mount are so far apart as on a small piece of hard wood: one picture of the wood in millimeters, along and across. */
const HARD_WOOD = { length: 420, width: 46 }

/** The mount is sawn across a round rod: the grain goes straight up its side, and only the two ends show the rings. */
function buildMount(form: BufferGeometry): BufferGeometry {
  const wood = new SolidBuilder()
  wood.add(form, on(STAMP.rubber), 0.6)
  const geometry = wood.build()
  const [position, normal, uv] = [geometry.getAttribute('position'), geometry.getAttribute('normal'), geometry.getAttribute('uv')]
  for (let index = 0; index < position.count; index++) {
    const [x, y, z] = [position.getX(index), position.getY(index), position.getZ(index)]
    const isEnd = Math.abs(normal.getZ(index)) > 0.85
    // The way around starts at the side that lies on the paper.
    const around = Math.atan2(x, -y) * STAMP.radius
    uv.setXY(index, z / HARD_WOOD.length + 0.37, (isEnd ? Math.hypot(x, y) : around) / HARD_WOOD.width + 0.5)
  }
  return geometry
}

/** A rectangle with round corners around the origin. */
function roundRect<T extends Shape>(shape: T, width: number, height: number, radius: number): T {
  const [x, y] = [width / 2 - radius, height / 2 - radius]
  shape.absarc(x, y, radius, 0, Math.PI / 2, false)
  shape.absarc(-x, y, radius, Math.PI / 2, Math.PI, false)
  shape.absarc(-x, -y, radius, Math.PI, Math.PI * 1.5, false)
  shape.absarc(x, -y, radius, Math.PI * 1.5, Math.PI * 2, false)
  return shape
}

/** The fibers of the felt are so many times finer than the ones of a paper. */
const FIBERS = 2.5
const CORNER = 2.5
/** The sheet metal is thin, and its edge is rolled around a wire. */
const SHEET = { floor: 0.5, wall: 0.42, bead: 0.3 }
/** How high the walls of the tin and of its lid are. */
const TALL = { tin: 3.7, lid: 2.1 }
/** The felt ends this far from the outer side of the tin, and this high over the paper. */
const INSIDE = 0.85
const LOW = 2.6
/**
 * The hands rubbed the paint off the highest line of the rolled edge, most of all at the corners: parts of the way around, from the upper right corner to
 * the left. The first number is 0 for the tin and 1 for the lid.
 */
const WORN = [[0, 0.004, 0.075], [0, 0.315, 0.4], [0, 0.505, 0.585], [0, 0.835, 0.915], [1, 0, 0.08], [1, 0.335, 0.39], [1, 0.52, 0.575], [1, 0.85, 0.93]] as const

/** The points of the way around the tin, and the parts of its rolled edge between two of them. The parts are short in the corners and long at the straight sides. */
const EDGE = { points: 36, parts: 2 }

/** The rolled edge has its rings at the points of its way, and not at equal distances. So the straight sides need only a few. */
class RolledEdge extends CatmullRomCurve3 {
  override getPointAt(share: number, target?: Vector3): Vector3 {
    return this.getPoint(share, target)
  }

  override getTangentAt(share: number, target?: Vector3): Vector3 {
    return this.getTangent(share, target)
  }
}

/** The middle of the rolled edge, all around. */
function edgeOf(width: number, height: number, radius: number, z: number): CatmullRomCurve3 {
  const [x, y] = [width / 2 - radius, height / 2 - radius]
  const corners = [[x, y], [-x, y], [-x, -y], [x, -y]] as const
  const points = corners.flatMap(([cx, cy], corner) =>
    Array.from({ length: 9 }, (_, step) => {
      const angle = (corner + step / 8) * (Math.PI / 2)
      return new Vector3(cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius, z)
    }))
  return new CatmullRomCurve3(points, true, 'centripetal')
}

/** An open ink pad: a painted tin with a soaked felt, and its lid, which lies open on two hinges. `steel` is the metal without its paint. */
export function buildPad(): Record<'tin' | 'steel' | 'felt' | 'wet', BufferGeometry> {
  const { tin: place, size: { width, height }, gap } = PAD_PARTS
  const [tin, steel] = [new SolidBuilder(), new SolidBuilder()]
  const lidY = place.y + height + gap
  const { floor, wall, bead } = SHEET
  const trays = [{ y: place.y, tall: TALL.tin }, { y: lidY, tall: TALL.lid }]
  const edges = trays.map(({ y, tall }) => {
    const [wide, high] = [width - 2 * bead + 0.1, height - 2 * bead + 0.1]
    tin.plate({ x: place.x - wide / 2, y: y - high / 2, z: 0, width: wide, height: high, depth: floor, bevel: 0.08, round: CORNER, corners: 8, crown: 0.03 })
    const side = roundRect(new Shape(), wide, high, CORNER)
    side.holes.push(roundRect(new Shape(), wide - 2 * wall, high - 2 * wall, CORNER - wall))
    // The triangles share their equal points, so fewer bytes go to the graphics card when the pad comes.
    tin.add(mergeVertices(extrude(side, tall - bead, 0.04, 1)), at(place.x, y, 0))
    const edge = edgeOf(width - 2 * bead, height - 2 * bead, CORNER - bead, tall - bead)
    tin.add(new TubeGeometry(new RolledEdge(edge.points, true, 'centripetal'), EDGE.points * EDGE.parts, bead, 16, true), at(place.x, y, 0), 1.5)
    return edge
  })
  // Two flat steps are pressed into the lid, so the thin metal is stiff.
  for (const { inset, z } of [{ inset: 2.4, z: floor }, { inset: 3.5, z: floor + 0.32 }]) {
    tin.plate({ x: place.x - width / 2 + inset, y: lidY - height / 2 + inset, z, width: width - 2 * inset, height: height - 2 * inset, depth: 0.32, bevel: 0.24, round: 1.1, corners: 8, crown: 0.03 })
  }
  const across = new Matrix4().makeRotationZ(Math.PI / 2)
  for (const side of [-1, 1]) {
    const hinge = at(place.x + side * 6, place.y + (height + gap) / 2, 1.5).multiply(across)
    tin.add(new CylinderGeometry(0.62, 0.62, 3, 24), hinge)
    steel.add(new CylinderGeometry(0.34, 0.34, 4.1, 20), hinge)
  }
  for (const [tray, from, to] of WORN) {
    const [edge, y] = [edges[tray], trays[tray]?.y ?? 0]
    if (!edge) continue
    // Only the crest of this wire is above the paint, and its ends go under it. It is half a millimeter wide, so it needs few faces.
    const points = Array.from({ length: 25 }, (_, step) => {
      const share = step / 24
      return edge.getPointAt(from + (to - from) * share).add(new Vector3(0, 0, 0.02 + 0.026 * Math.sin(Math.PI * share) * (1 + 0.25 * Math.sin(share * 17 + from * 50))))
    })
    steel.add(new TubeGeometry(new CatmullRomCurve3(points), 14, bead - 0.03, 14), at(place.x, y, 0))
  }
  return { tin: tin.build(), steel: withoutBack(steel.build()), ...buildFelt() }
}

/** The places where the felt is soaked, from the middle of the tin. */
const SPOTS = [{ x: -4.7, y: 0.9, radius: 3 }, { x: 2.4, y: -1.5, radius: 3.8 }, { x: 6.7, y: 2.4, radius: 1.7 }]

/** How wet the felt is, from 0 to 1. The ink goes along the fibers, so a wet place has no clean outline. */
function wetness(x: number, y: number): number {
  return Math.max(...SPOTS.map((spot, index) => {
    const [dx, dy] = [x - spot.x, (y - spot.y) / 0.78]
    const angle = Math.atan2(dy, dx)
    const reach = spot.radius * (1 + 0.13 * Math.sin(angle * 2 + index * 2) + 0.07 * Math.sin(angle * 5 + index) + 0.05 * Math.sin(angle * 11 + index * 3))
    const share = Math.min(1, Math.max(0, (1.15 - Math.hypot(dx, dy) / reach) / 0.42))
    return share * share * (3 - 2 * share)
  }))
}

/** The felt, and its wet parts as an own piece: they lie in the same surface, and only their light is different. */
function buildFelt(): Record<'felt' | 'wet', BufferGeometry> {
  const { tin: place, size: { width, height } } = PAD_PARTS
  const [halfWide, halfHigh, round] = [width / 2 - INSIDE, height / 2 - INSIDE, CORNER - INSIDE + 0.3]
  const cushion = new PlaneGeometry(2 * halfWide, 2 * halfHigh, 64, 43)
  const points = cushion.getAttribute('position')
  const wet: number[] = []
  for (let index = 0; index < points.count; index++) {
    let [x, y] = [points.getX(index), points.getY(index)]
    const [overX, overY] = [Math.abs(x) - halfWide + round, Math.abs(y) - halfHigh + round]
    let toEdge = Math.min(halfWide - Math.abs(x), halfHigh - Math.abs(y))
    if (overX > 0 && overY > 0) {
      const far = Math.hypot(overX, overY)
      toEdge = Math.max(0, round - far)
      if (far > round) {
        x = Math.sign(x) * (halfWide - round + (overX * round) / far)
        y = Math.sign(y) * (halfHigh - round + (overY * round) / far)
      }
    }
    // Full in the middle, and down to the floor of the tin at the edge.
    const full = 1 - (1 - Math.min(1, toEdge / 1.3)) ** 2
    points.setXYZ(index, x, y, LOW + (PAD_MM - LOW) * full + (hash(index, 3, 9) - 0.5) * 0.04)
    wet.push(wetness(x, y))
  }
  cushion.computeVertexNormals()
  const all = [...(cushion.getIndex()?.array ?? [])]
  const part = (isWet: boolean) => {
    const own = cushion.clone()
    own.setIndex(all.filter((_, corner) => {
      const first = corner - (corner % 3)
      return isWet === [0, 1, 2].every((next) => (wet[all[first + next] ?? 0] ?? 0) > 0.6)
    }))
    const felt = new SolidBuilder()
    // Each piece has only its own points.
    felt.add(mergeVertices(own), at(place.x, place.y, 0), (x, y) => (0.94 + hash(Math.round(x * 9), Math.round(y * 9), 5) * 0.14) * (1 - 0.58 * wetness(x, y)))
    const geometry = felt.build()
    // The fibers are as long in both directions, and finer than the ones of a paper.
    const uv = geometry.getAttribute('uv')
    for (let index = 0; index < uv.count; index++) uv.setXY(index, (uv.getX(index) * FIBERS * GRAIN_TILE.length) / GRAIN_TILE.width, uv.getY(index) * FIBERS)
    return geometry
  }
  return { felt: part(false), wet: part(true) }
}
