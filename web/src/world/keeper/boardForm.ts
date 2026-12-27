import { BufferAttribute, Matrix4, Path, Shape, ShapeGeometry, SphereGeometry, TorusKnotGeometry, TubeGeometry, CatmullRomCurve3, Vector3, type BufferGeometry, type Curve } from 'three'
import { DESK } from '../deskPlan.ts'
import { layFelt } from '../objects/feltCap.ts'
import { at, facing } from '../objects/parts.ts'
import { nearTurned } from '../objects/nearTurned.ts'
import { extrude, tube } from '../objects/shapes.ts'
import { GRAIN_TILE, SolidBuilder } from '../objects/SolidBuilder.ts'
import { turned } from '../objects/turned.ts'
import { KEY_PLACE } from './keeperPlan.ts'
import { KEY } from './keyForm.ts'

/**
 * The key board: a small frame of wood with felt that leans in a wooden foot. The key hangs on its hook, and the paper
 * tag hangs on its pin. The lower edge is at the origin, and the felt is in the plane Z = 0.
 */
export const BOARD = { width: 90, height: 82, rim: 4.5, proud: 1.4, back: 2.1 } as const
/** The board leans back in its foot, in radians. */
export const LEAN = 0.2
/**
 * The brass shoe below the foot. It runs on the rail of the desk: its two cheeks are beside the bead, and the bead is in the channel between them.
 * It doesn't touch the wood of the desk. `channel` is a half of its width. The lip is the round front, which goes almost down to the wood and hides the gap.
 */
export const SHOE = { width: 2 * KEY_PLACE.halfWidth, front: 9, back: -23, bottom: 0.6, roof: 1.9, top: 2.9, channel: 2.2, lip: { back: -2.1, bottom: 0.15 } } as const
/**
 * The foot stands on the shoe: a flat slab, a lip in front of the board, and a bar behind it. The board stands on the slab, `floor` above the shoe.
 * The slab is long behind the board, because the board leans to that side. It ends in front of the pen.
 */
export const FOOT = { width: SHOE.width - 3, slab: 2.6, back: -23, front: 8, lip: { from: 1.7, height: 6.4 }, rail: { depth: 6, to: -3.6, height: 8 }, floor: 2.75 } as const
/** The hook, with the thickness of its arm. The ring of the key lies on the arm. */
export const HOOK = { x: -26, y: 71.2, arm: 0.85, tip: { y: 1.4, z: 5, radius: 0.88 } } as const
/** The middle of the hanging key. Its metal doesn't press into the felt. */
export const HANG = { x: HOOK.x, y: HOOK.y + HOOK.arm - KEY.ring.hole - KEY.ring.y, z: KEY.thickHalf + 0.1 } as const
/** The paper tag with the hole for its string. The string goes up behind the paper, so the tag hangs a little in front of the felt. */
export const TAG = { x: 14.5, z: 1.15, top: 63.5, width: 48, height: 42, cut: 7, thickness: 0.55, hole: { below: 4.6, radius: 1.5 } } as const
export const PIN = { y: 71.5, radius: 0.8, front: 3.4 } as const
/** The string touches the pin here, so the tag swings around this height above its upper edge. */
export const TAG_HANG = PIN.y + PIN.radius - TAG.top
/** The ring of the key touches the arm of the hook here, above the middle of the key. */
export const KEY_HANG = KEY.ring.y + KEY.ring.hole

/** Four bars with mitred corners around a thin back. */
export function buildFrame(): BufferGeometry {
  const { width, height, rim, proud, back } = BOARD
  const wood = new SolidBuilder()
  wood.block({ x: 1 - width / 2, y: 1, z: -back, width: width - 2, height: height - 2, depth: back - 0.5, bevel: 0.2, grain: 'x', seed: 861 })
  const middle = at(0, height / 2, -back)
  for (const [turn, length, away, seed] of [[0, width, height, 863], [1, height, width, 865], [2, width, height, 867], [3, height, width, 869]] as const) {
    const [half, edge] = [length / 2 - BEVEL, BEVEL]
    const slope = rim - BEVEL
    const bar = new Shape().moveTo(-half, edge).lineTo(half, edge).lineTo(half - slope + edge, slope).lineTo(slope - edge - half, slope).closePath()
    const geometry = extrude(bar, back + proud, BEVEL, 4)
    const [position, uv] = [geometry.getAttribute('position'), geometry.getAttribute('uv')]
    for (let index = 0; index < position.count; index++) {
      // The saw cuts each end at 45 degrees, so the four bars close without a gap.
      const end = length / 2 - position.getY(index)
      position.setX(index, Math.max(-end, Math.min(end, position.getX(index))))
      // `SolidBuilder.add` makes these coordinates smaller. The grain goes along each bar.
      uv.setXY(index, position.getX(index) / 60, (position.getY(index) + position.getZ(index)) / 32)
    }
    wood.add(geometry, middle.clone().multiply(new Matrix4().makeRotationZ((turn * Math.PI) / 2)).multiply(at(0, -away / 2, 0)), 0.8, seed)
  }
  return wood.build()
}
const BEVEL = 0.55

/** The shoe on the rail. The desk top is at Y = 0. */
export function buildShoe(): BufferGeometry {
  const brass = new SolidBuilder()
  const { width, front, back, bottom, roof, top, channel, lip } = SHOE
  const bead = DESK.rail.z - KEY_PLACE.z
  // One soft curve from the wood to the top. A narrow bevel would be thinner than a pixel, and its light would break into dots.
  const edge = 0.12
  const [low, high, far, near] = [lip.bottom + edge, top - edge, lip.back + edge, front - edge]
  const face = new Shape().moveTo(far, low).lineTo(near - 0.3, low).quadraticCurveTo(near, low, near, low + 0.4)
  face.bezierCurveTo(near, high - 0.7, near - 0.8, high, near - 2, high).lineTo(far, high).closePath()
  const round = extrude(face, width, edge, 1, 10)
  const [position, uv] = [round.getAttribute('position'), round.getAttribute('uv')]
  // `SolidBuilder.add` makes these coordinates smaller.
  for (let index = 0; index < position.count; index++) uv.setXY(index, (position.getZ(index) / GRAIN_TILE.length) * 10, ((position.getX(index) + position.getY(index)) / GRAIN_TILE.width) * 5)
  brass.add(round, at(width / 2, 0, 0).multiply(new Matrix4().makeRotationY(-Math.PI / 2)), 1, 891)
  for (const [from, to] of [[back, bead - channel], [bead + channel, lip.back + 0.1]] as const) {
    brass.block({ x: -width / 2, y: bottom, z: from, width, height: top - bottom, depth: to - from, bevel: 0.1, grain: 'x', seed: 891 })
  }
  brass.block({ x: 0.6 - width / 2, y: roof, z: bead - channel - 1, width: width - 1.2, height: top - roof, depth: 2 * channel + 2, bevel: 0.1, grain: 'x', seed: 891 })
  const shoe = brass.build()
  // The lines of brushed brass are fine. At the size of the wood, they look like grain.
  const lines = shoe.getAttribute('uv')
  for (let index = 0; index < lines.count; index++) lines.setXY(index, lines.getX(index) * BRUSH, lines.getY(index) * BRUSH)
  return shoe
}
const BRUSH = 5

/** The foot of the board. Its lower side is on the shoe, and the lower edge of the board is above Z = 0. */
export function buildFoot(): BufferGeometry {
  const wood = new SolidBuilder()
  const { width, slab, back, front, lip, rail } = FOOT
  wood.block({ x: -width / 2, y: 0, z: back, width, height: slab, depth: front - back, bevel: 0.7, grain: 'x', seed: 871 })
  for (const [z, depth, height, seed] of [[lip.from, front - 1 - lip.from, lip.height, 873], [rail.to - rail.depth, rail.depth, rail.height, 875]] as const) {
    wood.block({ x: 1 - width / 2, y: slab - 0.3, z, width: width - 2, height: height - slab + 0.3, depth, bevel: 0.9, grain: 'x', seed })
  }
  return wood.build()
}

export function buildFelt(): BufferGeometry {
  const { width, height, rim } = BOARD
  const felt = new SolidBuilder()
  felt.block({ x: -width / 2 + rim - 0.3, y: rim - 0.3, z: -0.5, width: width - 2 * rim + 0.6, height: height - 2 * rim + 0.6, depth: 0.5, bevel: 0.1, grain: 'x', seed: 873 })
  return layFelt(felt.build(), 'y')
}
/** The hook and the pin, each with a turned rose on the felt. */
export function buildFittings(): BufferGeometry {
  const brass = new SolidBuilder()
  const rose = [[3.1, 0], [3.1, 0.35], [2.7, 0.7], [1.9, 0.8], [1.5, 1.05], [0, 1.1]] as const
  for (const { x, y } of [HOOK, { x: TAG.x, y: PIN.y }]) brass.add(nearTurned(rose, 1.6), facing(x, y, 0), (px, py) => (Math.hypot(px, py) > 1.4 ? 1 : 0.8))
  const { arm, tip } = HOOK
  brass.add(tube([[0, 0, 0.4], [0, 0, 2.2], [0, 0, 3.4], [0, 0, 4.3], [0, 0.5, 4.87], [0, tip.y, tip.z]], arm, 5, 14), at(HOOK.x, HOOK.y, 0))
  brass.add(new SphereGeometry(tip.radius, 16, 10), at(HOOK.x, HOOK.y + tip.y, tip.z))
  const { radius, front } = PIN
  brass.add(turned([[radius, 0], [radius, front - 0.9], [1.25, front - 0.7], [1.35, front - 0.3], [0.9, front], [0, front + 0.1]]), facing(TAG.x, PIN.y, 0))
  return brass.build()
}

/** The eyelet in the hole of the tag. The middle of the upper edge of the tag is the origin. */
export function buildEyelet(): BufferGeometry {
  const brass = new SolidBuilder()
  const hole = TAG.hole.radius
  brass.add(nearTurned([[hole + 1.25, 0], [hole + 1.2, 0.2], [hole + 0.7, 0.55], [hole + 0.1, 0.55], [hole - 0.3, 0.2], [hole - 0.25, -0.4]], 3), facing(0, -TAG.hole.below, TAG.thickness))
  return brass.build()
}

/** The outline of the tag around its hole, with the middle of the upper edge as the origin. @param inset the distance to the edge of the paper */
function tagOutline(inset: number): Shape {
  const { width, height, cut, hole } = TAG
  const [x, corner] = [width / 2 - inset, width / 2 - cut - inset * 0.41]
  const [top, bottom] = [-inset, inset - height]
  const shape = new Shape().moveTo(-corner, top).lineTo(corner, top).lineTo(x, -cut - inset * 0.41).lineTo(x, bottom + 1).quadraticCurveTo(x, bottom, x - 1, bottom)
  shape.lineTo(1 - x, bottom).quadraticCurveTo(-x, bottom, -x, bottom + 1).lineTo(-x, -cut - inset * 0.41).closePath()
  shape.holes.push(new Path().absarc(0, -hole.below, hole.radius + inset, 0, Math.PI * 2, true))
  return shape
}

const RIM = 0.16
/** The thick paper of the tag. */
export function buildTag(): BufferGeometry {
  const paper = new SolidBuilder()
  paper.add(extrude(tagOutline(RIM), TAG.thickness, RIM, 1, 56), at(0, 0, 0))
  return paper.build()
}

/** The printed face of the tag. The picture covers the complete paper. */
export function buildTagFace(): BufferGeometry {
  const { width, height, thickness } = TAG
  const geometry = new ShapeGeometry(tagOutline(RIM + 0.04), 56).translate(0, 0, thickness + 0.03)
  const [position, uv] = [geometry.getAttribute('position'), geometry.getAttribute('uv')]
  for (let index = 0; index < position.count; index++) uv.setXY(index, position.getX(index) / width + 0.5, position.getY(index) / height + 1)
  geometry.setAttribute('tint', new BufferAttribute(new Float32Array(position.count).fill(1), 1))
  geometry.setAttribute('pictureRect', new BufferAttribute(new Float32Array(Array.from({ length: position.count }, () => [0, 0, 1, 1]).flat()), 4))
  return geometry
}

const PLY = 0.27
/** Two plies of the string, twisted around their way. */
function addTwine(string: SolidBuilder, points: readonly (readonly [number, number, number])[]) {
  const way: Curve<Vector3> = new CatmullRomCurve3(points.map((point) => new Vector3(...point)), false, 'centripetal')
  const length = way.getLength()
  const count = Math.ceil(length * 2.4)
  const { normals, binormals } = way.computeFrenetFrames(count)
  for (const side of [0, Math.PI]) {
    const ply = Array.from({ length: count + 1 }, (_, index) => {
      const turn = side + ((index / count) * length * Math.PI * 2) / 2.6
      return way.getPointAt(index / count).addScaledVector(normals[index] ?? new Vector3(), Math.cos(turn) * PLY * 0.8).addScaledVector(binormals[index] ?? new Vector3(), Math.sin(turn) * PLY * 0.8)
    })
    string.add(new TubeGeometry(new CatmullRomCurve3(ply), count, PLY, 5), at(0, 0, 0), side === 0 ? 1 : 0.86)
  }
}

/** The string goes from its knot down in front of the tag, through the eyelet, and up behind the tag to the knot. Its loop hangs over the pin. It has the origin of the tag. */
export function buildString(): BufferGeometry {
  const string = new SolidBuilder()
  const { x, top, hole, thickness } = TAG
  const eye = top - hole.below
  const front = thickness + 0.75
  const knot = [x, top + 1.5, 0.95] as const
  const behind = -0.56
  addTwine(string, [knot, [x - 0.1, top - 0.6, front], [x - 0.1, eye + 1.5, front], [x - 0.05, eye + 0.45, front - 0.15], [x, eye - 0.05, 0.5], [x + 0.05, eye + 0.4, -0.35], [x + 0.1, eye + 1.4, behind], [x + 0.1, top - 0.4, behind], [x + 0.1, top + 0.5, 0], knot])
  const over = PIN.y + PIN.radius + 0.55
  addTwine(string, [knot, [x - 1.1, top + 4, 1.1], [x - 1.35, PIN.y - 0.6, 1.4], [x - 0.95, over - 0.45, 1.5], [x, over, 1.5], [x + 0.95, over - 0.45, 1.5], [x + 1.35, PIN.y - 0.6, 1.4], [x + 1.1, top + 4, 1.1], knot])
  string.add(new TorusKnotGeometry(0.72, 0.36, 40, 6, 2, 3), at(...knot))
  for (const [side, far] of [[-1, 3.1], [1, 2.4]] as const) addTwine(string, [knot, [x + side * 1.3, top + 1.6, 1.15], [x + side * far, top + 0.3, 1.05]])
  return string.build().translate(-TAG.x, -TAG.top, 0)
}
