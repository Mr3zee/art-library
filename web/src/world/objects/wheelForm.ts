import { BufferAttribute, CylinderGeometry, LatheGeometry, Matrix4, Shape, ShapeGeometry, Vector2, type BufferGeometry } from 'three'
import { GRAIN_TILE, SolidBuilder } from './SolidBuilder.ts'
import { addScrew, at, facing } from './parts.ts'
import { joinGeometries } from './joinGeometries.ts'
import { barShadows, onePointEach } from './plainShadow.ts'
import { extrude } from './shapes.ts'
import { turned } from './turned.ts'
import { ACROSS, angleOf, endHeightAt, type WheelSize } from './wheelPlan.ts'

/** The teeth on the rim. Each tray has the same number of them, with 3 and with 4 trays. */
export const RIM_TEETH = 132
/** The teeth of the small gear that turns the rim. */
export const PINION_TEETH = 22
export const TOOTH_MM = 4.4
/** The height of the wood of a rim. */
const RIM_MM = 17
/** The profile of the wood in parts of its height and of the width of the wheel: a wide step at the inner edge and a flat band above it. */
const RIM = [[0, 0.06], [0.42, 0], [0.42, 0.09], [1, 0.09], [1, 0.91], [0.42, 0.91], [0.42, 1], [0, 0.94], [0, 0.06]] as const
/** A spoke from the lathe: its radius along its way from the hub to the rim. */
const SPOKE = [[3.2, 0], [3.2, 0.07], [4.7, 0.1], [3.3, 0.14], [4.9, 0.42], [3.3, 0.86], [4.4, 0.9], [3.2, 0.93], [3.2, 1]] as const
export const AXLE_MM = 4.5
const HUB_MM = 21
const HUB = [[AXLE_MM, 0], [12, 0], [14, 1.6], [20, 2], [21, 3.4], [21, 9.4], [20, 10.8], [14, 11.2], [12, 12.8], [AXLE_MM, 12.8]] as const
const PANEL_MM = 2.4
const BACK_MM = 3

/** Turns a piece whose axis is Y, so that its axis goes to the right. */
const alongX = (x: number, y: number, z: number) => at(x, y, z).multiply(new Matrix4().makeRotationZ(-Math.PI / 2))
/** Puts a flat form, whose X and Y are up and to the reader, into the plane of a wheel. Its depth goes to the right. */
const intoWheel = (x: number) => new Matrix4().set(0, 0, 1, x, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1)

/** The radius where the teeth of the rim and of the small gear roll on each other. */
export const pitchOf = ({ rim }: WheelSize) => rim + TOOTH_MM / 2
export const pinionPitchOf = (size: WheelSize) => (pitchOf(size) * PINION_TEETH) / RIM_TEETH

/** The outline of a gear with round teeth. The first tooth is at the angle 0. */
function gear(pitch: number, teeth: number): Shape {
  const [root, tip] = [pitch - TOOTH_MM / 2, pitch + TOOTH_MM / 2]
  const step = (Math.PI * 2) / teeth
  const outline = Array.from({ length: teeth }, (_, tooth) => ([[-0.27, root], [-0.12, tip], [0.12, tip], [0.27, root]] as const).map(([share, radius]) => {
    const angle = (tooth + share) * step
    return [Math.sin(angle) * radius, Math.cos(angle) * radius] as const
  })).flat()
  const shape = new Shape()
  outline.forEach(([x, y], index) => { if (index === 0) shape.moveTo(x, y); else shape.lineTo(x, y) })
  shape.closePath()
  return shape
}

const circle = (radius: number) => new Shape().absarc(0, 0, radius, 0, Math.PI * 2, true)

/** Wood on a flat form: the grain goes along a direction in its plane. */
function withGrain(geometry: BufferGeometry, angle: number): BufferGeometry {
  const [position, uv] = [geometry.getAttribute('position'), new Float32Array(geometry.getAttribute('position').count * 2)]
  for (let index = 0; index < position.count; index++) {
    const [x, y] = [position.getX(index), position.getY(index)]
    // `SolidBuilder.add` makes these numbers smaller.
    uv[index * 2] = (x * Math.cos(angle) + y * Math.sin(angle)) / GRAIN_TILE.length / 0.1
    uv[index * 2 + 1] = (y * Math.cos(angle) - x * Math.sin(angle)) / GRAIN_TILE.width / 0.2
  }
  return geometry.setAttribute('uv', new BufferAttribute(uv, 2))
}

/** Two wheels as one piece that turns around X. The origin is on the axle, at the left side of the stand. The tray 0 is at the angle of the turn 0. */
export function buildWheels(size: WheelSize, { hasToothedShadow = false }: WheelLook = {}) {
  const [wood, brass] = [new SolidBuilder(), new SolidBuilder()]
  const spokes = size.trays * 2
  const { inner, outer } = { inner: size.rim - RIM_MM, outer: size.rim }
  const { wheel } = ACROSS
  let toothed: BufferGeometry | undefined
  ACROSS.wheels.forEach((left, side) => {
    wood.addTurned(turned(RIM.map(([up, across]) => [inner + up * (outer - inner), across * wheel] as const).toReversed()), alongX(left, 0, 0), 611 + side)
    if (side === 0) {
      // Only the right wheel has teeth, because the crank is there. The left one has a plain brass hoop. It is round across its width, so it has a bright line from each side.
      brass.add(turned([[outer - 0.6, 1.4], [outer + 0.5, 1.4], [outer + 1.5, 2.6], [outer + 2.2, 4.2], [outer + 2.4, 6], [outer + 2.2, 7.8], [outer + 1.5, 9.4], [outer + 0.5, 10.6], [outer - 0.6, 10.6]]), alongX(left, 0, 0))
    } else {
      const teeth = gear(pitchOf(size), RIM_TEETH)
      teeth.holes.push(circle(outer - 0.6))
      // The rim hides the inner edge of the brass.
      const [band, place] = [extrude(teeth, 5.6, 0.4, 1, 72), intoWheel(left + 3.2)]
      if (hasToothedShadow) toothed = onePointEach(band).applyMatrix4(place)
      brass.add(band, place)
    }
    wood.addTurned(turned(HUB), alongX(left + wheel / 2 - 6.4, 0, 0), 613 + side)
    for (const end of [0, 1]) brass.add(turned([[AXLE_MM, 0], [9.4, 0], [9.2, 0.8], [7.4, 1.3], [AXLE_MM, 1.4]]), alongX(left + wheel / 2 + (end ? 6.1 : -6.1), 0, 0).multiply(new Matrix4().makeRotationZ(end ? 0 : Math.PI)))
    for (let spoke = 0; spoke < spokes; spoke++) {
      const angle = angleOf(size, 0, 0) + (spoke * Math.PI * 2) / spokes
      const length = inner - HUB_MM + 5
      const outwards = at(left + wheel / 2, 0, 0).multiply(new Matrix4().makeRotationX(Math.PI / 2 - angle)).multiply(at(0, HUB_MM - 2.5, 0))
      wood.addTurned(turned(SPOKE.map(([r, share]) => [r, share * length] as const)), outwards, 621 + side * spokes + spoke)
      const [y, z] = [Math.sin(angle) * size.radius, Math.cos(angle) * size.radius]
      // Each second spoke carries a tray on its pin, with a brass washer at the outer side of the rim. The plate on the end of the tray hides the inner side.
      if (spoke % 2 === 0) brass.add(turned([[0, 0], [6.6, 0], [6.2, 1.2], [3.2, 1.4], [2.8, 2.5], [0, 2.7]]), alongX(side ? left + wheel - 1.1 : left + 1.1, y, z).multiply(new Matrix4().makeRotationZ(side ? 0 : Math.PI)))
    }
    if (side === 0) addPanels(wood, size, left + wheel / 2 - PANEL_MM / 2, inner)
  })
  return { wood: wood.build(), brass: brass.build(), shadows: ACROSS.wheels.flatMap((left, side) => wheelShadow(size, left, side === 0, side === 0 ? undefined : toothed)) }
}

/** The facets of the shadow of a wheel. With so many, its outline is at most 0.6 mm inside the real one. */
const SHADOW_FACETS = 48
/** The plain forms are so far inside the real ones. */
const INSIDE_MM = 0.3

/**
 * The plain forms for the shadow of one wheel: its rim, the band of brass on it, its hub, its spokes, and the panels as one disc.
 *
 * @param toothed the exact form of the band with its teeth. Without it, the band has a plain form, and its shadow has no teeth.
 */
function wheelShadow(size: WheelSize, left: number, hasPanels: boolean, toothed?: BufferGeometry): BufferGeometry[] {
  const { wheel } = ACROSS
  const [inner, outer, middle] = [size.rim - RIM_MM + 2 * INSIDE_MM, size.rim - INSIDE_MM, left + wheel / 2]
  const step = inner + 0.42 * RIM_MM - 3 * INSIDE_MM
  const lathe = (points: readonly (readonly [number, number])[], x: number, facets = SHADOW_FACETS) => new LatheGeometry(points.map(([r, across]) => new Vector2(r, across)), facets).applyMatrix4(alongX(x, 0, 0))
  const ring = (from: number, to: number, half: number) => lathe([[from, -half], [to, -half], [to, half], [from, half], [from, -half]], middle)
  const [wide, narrow] = [wheel / 2 - 3 * INSIDE_MM, wheel * 0.41 - INSIDE_MM]
  const spokes = size.trays * 2
  return [
    ring(inner, step, wide), ring(step - 1, outer, narrow), toothed ?? ring(outer - 1, outer + 2, 2.4),
    lathe([[0, -6], [HUB_MM - 1, -3.6], [HUB_MM - 1, 3.6], [0, 6]], middle, 20),
    ...(hasPanels ? [lathe([[0, -0.9], [inner + 1, -0.9], [inner + 1, 0.9], [0, 0.9]], middle)] : []),
    ...Array.from({ length: spokes }, (_, spoke) => new CylinderGeometry(3.2, 3.2, inner - HUB_MM + 2, 6, 1, true)
      .applyMatrix4(at(middle, 0, 0).multiply(new Matrix4().makeRotationX(Math.PI / 2 - angleOf(size, 0, 0) - (spoke * Math.PI * 2) / spokes)).multiply(at(0, (inner + HUB_MM) / 2, 0)))),
  ]
}

/** One side of a panel. The left one looks back along its depth. */
function flatSide(shape: Shape, isRight: boolean): BufferGeometry {
  const side = new ShapeGeometry(shape, 24)
  if (isRight) return side
  const [index, normal] = [side.getIndex(), side.getAttribute('normal')]
  for (let corner = 0; index && corner < index.count; corner += 3) {
    const [second, third] = [index.getX(corner + 1), index.getX(corner + 2)]
    index.setX(corner + 1, third).setX(corner + 2, second)
  }
  for (let point = 0; point < normal.count; point++) normal.setZ(point, -1)
  return side
}

/** The thin panels between the spokes of the left wheel. Nobody sees the trays behind the front ones through them. */
function addPanels(wood: SolidBuilder, size: WheelSize, x: number, inner: number) {
  const spokes = size.trays * 2
  const part = (Math.PI * 2) / spokes
  for (let index = 0; index < spokes; index++) {
    // In the plane of the panel, the angle 0 is up.
    const from = Math.PI / 2 - angleOf(size, 0, 0) + index * part
    const shape = new Shape().absarc(0, 0, inner + 2, from, from + part, false)
    shape.absarc(0, 0, HUB_MM - 3, from + part, from, true)
    shape.closePath()
    // Its edges are in the rim, the hub, and the spokes, so it has only its two sides.
    for (const isRight of [false, true]) wood.add(withGrain(flatSide(shape, isRight), from + part / 2), intoWheel(isRight ? x + PANEL_MM : x), 0.86 + 0.05 * (index % 2), 641 + index)
  }
}

/** The outline of the end of a tray, see `endHeightAt`. The first number is the way from the back. The curve is almost upright where it meets the front edge. */
function endOutline(size: WheelSize, depth: number, low: number): Shape {
  const steps = 80
  const shape = new Shape().moveTo(0, low).lineTo(depth, low)
  for (let step = steps; step > 0; step--) shape.lineTo((step / steps) * depth, endHeightAt(size, step / steps) - 0.7)
  return shape.lineTo(0, size.back - 0.7).closePath()
}

/** What a room changes in the form of its wheel. */
export interface WheelLook {
  /** Adds the board of a tray between its front edge of brass and its back, in the place of three planks. Its upper side is at Y 0. */
  addBoard?: (wood: SolidBuilder, place: { width: number; back: number; front: number; thickness: number }) => void
  /** The paint of the grip of the crank. Without it, the grip is of the wood of the room. */
  grip?: string
  /** The band with the teeth throws its exact shadow, see `wheelShadow`. */
  hasToothedShadow?: boolean
}

/** One tray. The origin is at the left end of the front edge of its board, on the upper side. */
export function buildTray(size: WheelSize, { addBoard }: WheelLook = {}) {
  const { board, back, hang } = size
  const [wood, brass] = [new SolidBuilder(), new SolidBuilder()]
  const { boardWidth: width, end, wing } = ACROSS
  const { depth, thickness } = board
  const planks = 3
  const all = depth - 2.4 - BACK_MM
  addBoard?.(wood, { width, back: -depth + BACK_MM, front: -2.4, thickness })
  for (let plank = 0; plank < (addBoard ? 0 : planks); plank++) {
    wood.block({ x: 0, y: -thickness, z: -depth + BACK_MM + (plank * all) / planks, width, height: thickness, depth: all / planks - (plank + 1 < planks ? 0.5 : 0), bevel: 0.8, grain: 'x', seed: 661 + plank })
  }
  // A brass edge with screws keeps the front of the board.
  brass.block({ x: -end, y: -thickness - 0.6, z: -2.4, width: width + 2 * end, height: thickness + 0.6, depth: 2.4, bevel: 0.7, grain: 'x', seed: 9, crown: 0.22 })
  for (const share of [0.04, 0.5, 0.96]) addScrew(brass, width * share, -thickness / 2, -0.1, 1.7, share * 5)
  for (let plank = 0; plank < 2; plank++) wood.block({ x: -end - wing, y: plank ? back / 2 : -thickness, z: -depth, width: width + 2 * (end + wing), height: back / 2 + (plank ? 0 : thickness - 0.4), depth: BACK_MM, bevel: 0.7, grain: 'x', seed: 671 + plank })
  // The outline of an end has Z as its first number, and its depth goes to the left.
  const upright = (x: number) => new Matrix4().set(0, 0, -1, x + end, 0, 1, 0, 0, 1, 0, 0, 0.7 - depth + BACK_MM, 0, 0, 0, 1)
  const outline = endOutline(size, depth - 3.3 - BACK_MM, -thickness + 0.7)
  for (const [index, x] of [-end, width].entries()) {
    wood.add(withGrain(extrude(outline, end, 0.7, 2), Math.PI / 2), upright(x), 1, 681 + index)
    // The pin goes from the end into the rim of its wheel, through a plate on the end.
    const [out, side] = index === 0 ? [Math.PI, -end] : [0, width + end]
    brass.add(turned([[11, -0.4], [11, 0.7], [10, 1.2], [5, 1.4], [3.4, 2.2], [3, 2.6], [3, 10]]), alongX(side, hang, -depth / 2).multiply(new Matrix4().makeRotationZ(out)))
  }
  const timber = wood.build()
  // The shadow of an end has its curve. The other pieces are boxes.
  const shadows = [...barShadows(timber).slice(0, -2), ...[-end, width].map((x) => new ShapeGeometry(outline).applyMatrix4(upright(x - end / 2)))]
  return { wood: timber, brass: brass.build(), shadows }
}

/** The still axle. The board of the sign hangs on it between the wheels. */
export function addAxle(brass: SolidBuilder, { axle }: WheelSize, left: number) {
  brass.add(new CylinderGeometry(AXLE_MM, AXLE_MM, ACROSS.width - 2, 32), alongX(left + ACROSS.width / 2, axle.y, axle.z))
  for (const [x, out] of [[left - 0.6, Math.PI], [left + ACROSS.width + 0.6, 0]] as const) brass.add(turned([[0, -1], [8.6, -1], [8.8, 0], [7.4, 1.6], [5, 2.6], [0, 3.4]]), alongX(x, axle.y, axle.z).multiply(new Matrix4().makeRotationZ(out)))
}

/** The stand: the ends of its feet on Z, the height of their wood over the floor, and the casters. The front ones end before the lower edge of a very wide window. */
export const STAND = { back: -92, front: 234, over: 33, height: 13, casters: [-78, 213], caster: 12.5 } as const
/**
 * The crank faces the reader, so the reader sees its whole turn. Its box stands on the foot in front of the right leg, and two bevel gears in it turn the shaft of
 * the small gear. X counts from the left side of the stand. The crank and the counter are at the same height in both rooms, and `gear` is the depth of the small gear.
 *
 * A thing this near to the reader looks larger, so all parts end where the right edge of the window is, see `wheelSight.test.ts`.
 */
export const CRANK = {
  gear: 230, post: 257, postWidth: 11, postDepth: 13,
  box: { left: 244.5, width: 24, back: 221.5, front: 247 },
  /** The middle of the crank, the plane of its arm in front of the box, and the way from the middle to the grip. */
  x: 247, y: 137, arm: 13, out: 15.8, grip: 14, gripRadius: 4,
  counterY: 99,
} as const
const TIRE = [[0.5, -0.24], [0.8, -0.24], [0.975, -0.12], [0.975, 0.12], [0.8, 0.24], [0.5, 0.24]] as const
const DISC = [[0.54, 0.2], [0.44, 0.22], [0.32, 0.14], [0.2, 0.22], [0, 0.26]] as const

/** The middle of the small gear. */
export function pinionAt(size: WheelSize): { y: number; z: number } {
  const way = pitchOf(size) + pinionPitchOf(size)
  return { y: size.axle.y - Math.sqrt(way ** 2 - (CRANK.gear - size.axle.z) ** 2), z: CRANK.gear }
}

/** The lower and the upper side of the box. The shaft of the small gear and the crank are both in it. */
export function boxHeights(size: WheelSize, floor: number): readonly [bottom: number, top: number] {
  return [floor + STAND.over + STAND.height + 0.2, Math.max(pinionAt(size).y + 20, CRANK.y + 24)]
}

/** A straight piece of wood in a plane across X, between two points as [y, z]. */
function leg(x: number, from: readonly [number, number], to: readonly [number, number], width: number, thick: number, seed: number): BufferGeometry {
  const [dy, dz] = [to[0] - from[0], to[1] - from[1]]
  const wood = new SolidBuilder().block({ x: 0, y: 0, z: -thick / 2, width, height: Math.hypot(dy, dz), depth: thick, bevel: 1.8, grain: 'y', seed })
  return wood.build().applyMatrix4(at(x, from[0], from[1]).multiply(new Matrix4().makeRotationX(Math.atan2(dz, dy))))
}

function addCaster(brass: SolidBuilder, rubber: SolidBuilder, x: number, floor: number, z: number, top: number) {
  const radius = STAND.caster
  const y = floor + radius
  const scaled = (profile: readonly (readonly [number, number])[]) => turned(profile.map(([r, h]) => [r * radius, h * radius] as const))
  rubber.add(scaled(TIRE), facing(x, y, z))
  brass.add(scaled(DISC), facing(x, y, z))
  for (const side of [-1, 1]) brass.plate({ x: x - radius * 0.27, y: y - radius * 0.27, z: z + side * radius * 0.42 - 0.8, width: radius * 0.54, height: radius * 1.56, depth: 1.6, bevel: 0.5, round: radius * 0.26, crown: 0.3 })
  brass.add(turned([[radius * 0.2, 0], [radius * 0.18, 0.9], [0, 1.5]]), facing(x, y, z + radius * 0.42 + 0.8))
  brass.add(turned([[0, -3.4], [radius * 0.5, -3.4], [radius * 0.56, -2.4], [radius * 0.46, 0]]), at(x, top, z))
}

/** All parts that stand still: two sides with their feet and casters, the axle, and the post of the crank. `left` is the left side of the stand in the room. */
export function buildStand(size: WheelSize, left: number, floor: number) {
  const [wood, brass, rubber] = [new SolidBuilder(), new SolidBuilder(), new SolidBuilder()]
  const legs: BufferGeometry[] = []
  const { axle } = size
  const low = floor + STAND.over
  const high = low + STAND.height
  for (const [side, x] of [left, left + ACROSS.rightLeg].entries()) {
    wood.block({ x: x - 0.6, y: low, z: STAND.back, width: ACROSS.leg + 1.2, height: STAND.height, depth: STAND.front - STAND.back, bevel: 2, grain: 'z', seed: 701 + side })
    for (const [index, z] of STAND.casters.entries()) {
      legs.push(leg(x, [high - 1.5, z], [axle.y, axle.z], ACROSS.leg, 14, 703 + side * 2 + index))
      addCaster(brass, rubber, x + ACROSS.leg / 2, floor, z, low)
    }
    // A round block of wood holds the ends of both legs and the axle. It stands out only on the outer side, because the hub is at the inner one.
    const block = turned([[0, 0], [18, 0], [18, ACROSS.leg], [16.6, ACROSS.leg + 1], [0, ACROSS.leg + 1]])
    wood.addTurned(block, side === 0 ? alongX(x + ACROSS.leg, axle.y, axle.z).multiply(new Matrix4().makeRotationZ(Math.PI)) : alongX(x, axle.y, axle.z), 707 + side)
    // A rail between the legs keeps them together.
    const share = 0.42
    const [back, front] = STAND.casters.map((z) => z + (axle.z - z) * share) as [number, number]
    wood.block({ x: x + 2, y: high + (axle.y - high) * share - 5, z: back - 2, width: ACROSS.leg - 4, height: 10, depth: front - back + 4, bevel: 1.4, grain: 'z', seed: 709 + side })
  }
  addAxle(brass, size, left)
  addPost(wood, brass, size, left, floor)
  // The plain form of a tire is 0.1 mm smaller, so its shadow begins at the floor under it.
  const tire = [[0, -0.24], [0.8, -0.24], [0.975, -0.12], [0.975, 0.12], [0.8, 0.24], [0, 0.24]].map(([r = 0, h = 0]) => new Vector2(Math.max(0, r * STAND.caster - 0.1), h * STAND.caster))
  const tires = [left, left + ACROSS.rightLeg].flatMap((x) => STAND.casters.map((z) => new LatheGeometry(tire, 20).applyMatrix4(facing(x + ACROSS.leg / 2, floor + STAND.caster, z))))
  return { wood: joinGeometries([wood.build(), ...legs]), brass: brass.build(), rubber: rubber.build(), tires: joinGeometries(tires) }
}

/** The post at the right front with the scale, and the box of the crank. */
function addPost(wood: SolidBuilder, brass: SolidBuilder, size: WheelSize, left: number, floor: number) {
  const { y, z } = pinionAt(size)
  const { post, postWidth, postDepth, box, x } = CRANK
  const low = floor + STAND.over
  const back = STAND.front - postDepth
  wood.block({ x: left + ACROSS.rightLeg + ACROSS.leg, y: low, z: back - 6, width: post + postWidth - ACROSS.rightLeg - ACROSS.leg + 1, height: STAND.height, depth: postDepth + 6, bevel: 2, grain: 'x', seed: 713 })
  wood.block({ x: left + post, y: low + STAND.height, z: back, width: postWidth, height: size.post - low - STAND.height, depth: postDepth, bevel: 1.8, grain: 'y', seed: 714 })
  const [bottom, top] = boxHeights(size, floor)
  // The box is of old, dark brass, so the bright crank and its turn are easy to see.
  const dark = new SolidBuilder().block({ x: left + box.left, y: bottom, z: box.back, width: box.width, height: top - bottom, depth: box.front - box.back, bevel: 2.4, grain: 'y', seed: 11, crown: 0.2 })
  brass.add(dark.build(), at(0, 0, 0), 0.34)
  for (const height of [bottom + 5, top - 5]) for (const side of [5, box.width - 5]) addScrew(brass, left + box.left + side, height, box.front, 1.7, height + side)
  // A round plate holds the bearing of the crank. It stands out over the left side of the box.
  brass.add(turned([[7.6, -0.6], [7.6, 0.8], [7, 1.4], [4.6, 1.6], [4.2, 3.4], [3, 3.6]]), facing(left + x, CRANK.y, box.front))
  // The shaft of the small gear goes in front of the leg.
  brass.add(new CylinderGeometry(3.4, 3.4, box.left - ACROSS.wheels[1] - 2, 24), alongX(left + (box.left + ACROSS.wheels[1] + 2) / 2, y, z))
}

/** The small gear. It turns around X, and its origin is its middle at the left side of the stand. Its first tooth stands in a gap of the rim at each whole tray. */
export function buildPinion(size: WheelSize): BufferGeometry {
  const brass = new SolidBuilder()
  const pitch = pinionPitchOf(size)
  const teeth = gear(pitch, PINION_TEETH)
  for (let hole = 0; hole < 5; hole++) teeth.holes.push(new Shape().absarc(Math.cos((hole * 2 * Math.PI) / 5) * pitch * 0.55, Math.sin((hole * 2 * Math.PI) / 5) * pitch * 0.55, pitch * 0.2, 0, Math.PI * 2, true))
  brass.add(extrude(teeth, 5, 0.4, 1, 24), intoWheel(ACROSS.wheels[1] + 3.5))
  brass.add(turned([[0, 0], [7, 0], [7, 6.6], [6, 7.6], [0, 7.6]]), alongX(ACROSS.wheels[1] + 2.2, 0, 0))
  return brass.build()
}

/** The crank. It turns around Z, its origin is the middle of its shaft at the front of the box, and its arm goes up. A weight is at the other end of the arm. */
export function buildCrank() {
  const [brass, wood] = [new SolidBuilder(), new SolidBuilder()]
  const { arm, out, grip, gripRadius } = CRANK
  const thick = 3.2
  brass.add(new CylinderGeometry(3, 3, out, 24), facing(0, 0, out / 2))
  const shape = new Shape().absarc(0, arm, 4, 0, Math.PI, false).lineTo(-3.6, 0)
  shape.absarc(0, 0, 11, Math.PI * 1.18, Math.PI * 1.82, false).lineTo(3.6, 0)
  brass.add(extrude(shape.closePath(), thick, 0.7, 2), at(0, 0, out))
  brass.add(turned([[4.4, 0], [4, 1.4], [0, 2]]), facing(0, 0, out + thick))
  const from = out + thick
  brass.add(new CylinderGeometry(1.5, 1.5, grip + 1.6, 16), facing(0, arm, from + grip / 2))
  const profile = [[0, 0], [0.68, 0], [0.8, 0.06], [0.7, 0.16], [1, 0.55], [0.88, 0.82], [0.5, 0.96], [0, 1]] as const
  wood.addTurned(turned(profile.map(([radius, share]) => [radius * gripRadius, share * grip] as const)), facing(0, arm, from + 0.4), 721)
  return { brass: brass.build(), wood: wood.build() }
}
