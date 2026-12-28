import { Matrix4, PlaneGeometry, type BufferGeometry } from 'three'
import { hash } from '../../design/noise.ts'
import { bodyOf, flapOf, type EnvelopeStyle } from '../objects/envelopeForm.ts'
import { joinGeometries } from '../objects/joinGeometries.ts'
import { LiveForm, type Patch } from '../objects/LiveForm.ts'
import { nearTurned } from '../objects/nearTurned.ts'
import { at, lying } from '../objects/parts.ts'
import { ENVELOPE } from '../objects/plans.ts'
import { slab } from '../objects/shapes.ts'
import { GRAIN_TILE, SolidBuilder } from '../objects/SolidBuilder.ts'

/**
 * The rack with the blank envelopes, the stamp, and the stick of sealing wax. The middle of its front lower edge is the origin, and it goes back from there.
 * `x` and `front` are its place on the desk: left of the ledger, because the key board needs the space at the right.
 */
export const RACK = { x: -1108, front: 176, width: 120, depth: 58, base: 6 } as const
/** The two boards that hold the envelopes: the places of their front sides, and their heights. */
const BOARDS = { left: -58, width: 82, thick: 4, back: { z: -48, height: 42 }, front: { z: -21, height: 20 } } as const
/** The envelopes lean on the board behind them. */
const ENVELOPES = { count: 11, x: -17, first: -47, step: 1.7, lean: 0.07 } as const
export const STAMP = { x: 43, z: -34, height: 47 } as const
export const WAX = { x: -17, z: -10.5, radius: 3.6, length: 64 } as const
/** The end that was in the flame is thicker by this. */
const MELTED = 1.08
const LIP = { depth: 3, height: 3.4 } as const
/** The rack is from the same oak as the stand of the ledger. */
const TONE = 0.8

/** The handle of the stamp from its brass foot up: a neck, a round body for the hand, and a flat top. */
const HANDLE = [[5.2, 0], [5.2, 1.2], [4, 3], [3.3, 7], [4.1, 13], [6.4, 20], [7.4, 26], [7, 31], [5, 34.4], [2.4, 35.6], [0, 35.8]] as const
/** The brass foot of the stamp: the face that presses the wax, a groove, and a collar for the handle. */
const FOOT = [[0, 0], [7.4, 0], [7.6, 0.5], [7.6, 3.4], [7, 4], [5.8, 4.6], [5.5, 6.4], [6.2, 7.4], [6.2, 9.4], [5.4, 10.2], [0, 10.2]] as const

/** The wood of the rack, and the handle of the stamp. */
export function buildRack(): BufferGeometry {
  const wood = new SolidBuilder()
  const { width, depth, base } = RACK
  wood.block({ x: -width / 2, y: 0, z: -depth, width, height: base, depth, bevel: 1, grain: 'x', seed: 981 })
  wood.block({ x: 1 - width / 2, y: base - 0.4, z: -LIP.depth - 1, width: width - 2, height: LIP.height + 0.4, depth: LIP.depth, bevel: 0.9, grain: 'x', seed: 983 })
  for (const [{ z, height }, seed] of [[BOARDS.back, 985], [BOARDS.front, 987]] as const) {
    const board = slab({ width: BOARDS.width, height: height + 0.4, depth: BOARDS.thick, round: [9, 9, 0.6, 0.6], bevel: 0.9 })
    const [position, uv] = [board.getAttribute('position'), board.getAttribute('uv')]
    // The grain goes along the board, as in a block. `SolidBuilder.add` makes these coordinates smaller.
    for (let point = 0; point < position.count; point++) uv.setXY(point, position.getX(point) / (0.1 * GRAIN_TILE.length), (position.getY(point) - position.getZ(point)) / (0.2 * GRAIN_TILE.width))
    wood.add(board, at(BOARDS.left, base - 0.4, z), 1, seed)
  }
  wood.add(nearTurned(HANDLE, 2), at(STAMP.x, base + STAMP.height - 36, STAMP.z), 0.62, 989)
  return darker(wood.build())
}

function darker(geometry: BufferGeometry): BufferGeometry {
  const tint = geometry.getAttribute('tint')
  for (let index = 0; index < tint.count; index++) tint.setX(index, tint.getX(index) * TONE)
  return geometry
}

/** The stamp in the hand. It stands on its face at the origin, and its handle goes up. */
export function buildHeldStamp(): { wood: BufferGeometry; brass: BufferGeometry } {
  const [wood, brass] = [new SolidBuilder(), new SolidBuilder()]
  wood.add(nearTurned(HANDLE, 2), at(0, STAMP.height - 36, 0), 0.62, 989)
  brass.add(nearTurned(FOOT, 2), at(0, 0, 0))
  return { wood: darker(wood.build()), brass: brass.build() }
}

/** The stick of wax in the hand. Its melted end is at the origin, and the stick goes up. */
export const buildHeldStick = (): BufferGeometry => buildStick().translate(WAX.length / 2, 0, 0).rotateZ(Math.PI / 2)

export function buildStampFoot(): BufferGeometry {
  const brass = new SolidBuilder()
  brass.add(nearTurned(FOOT, 2), at(STAMP.x, RACK.base, STAMP.z))
  return brass.build()
}

/** A stick of wax around the X axis. Its left end was in the flame, so it is round and a little thicker. */
function buildStick(): BufferGeometry {
  const { radius, length } = WAX
  const wax = new SolidBuilder()
  const half = length / 2
  const profile = [[0, -half], [radius - 0.5, -half], [radius, 0.5 - half], [radius, half - 7], [radius * MELTED, half - 4], [radius * 0.95, half - 1.4], [radius * 0.5, half - 0.2], [0, half]] as const
  wax.add(nearTurned(profile, 2), lying(0, 0, 0))
  return wax.build()
}

/** The stick of wax in front of the envelopes. */
export function buildWaxStick(): BufferGeometry {
  const stick = buildStick()
  stick.computeBoundingBox()
  // It lies on its thickest place.
  return stick.translate(WAX.x, RACK.base - (stick.boundingBox?.min.y ?? 0), WAX.z)
}

/** Each envelope is from the same box, so they differ only a little. */
const styleAt = (index: number): EnvelopeStyle => ({ flap: ENVELOPE.flap, tip: 0.12, tint: 0.95 + 0.05 * hash(index, 4, 3) })

/**
 * The front of an envelope without its steps, which are lower than a pixel here. Its brightness shows the seams. Some rows of the form go back over the row
 * before them at a seam. Here they stay at its height, because a fold would be a dark spot in this paper.
 */
const flat = (patch: Patch, z: number): Patch => ({
  ...patch,
  at: (column, row, spot) => {
    let highest = -Infinity
    for (let below = 0; below <= row; below++) {
      patch.at(column, below, spot)
      highest = Math.max(highest, spot.y)
    }
    spot.y = highest
    spot.z = z
  },
})

/** The flap and the seams of the blank envelope in front. */
function buildFront(style: EnvelopeStyle): BufferGeometry {
  const state = { turn: 0, stacked: 1 }
  const [flap] = flapOf(style, ENVELOPE, ENVELOPE.thickness, () => state)
  const front = new LiveForm([flat(bodyOf(style, ENVELOPE, ENVELOPE.thickness, state), ENVELOPE.thickness + 0.1), ...(flap ? [flap] : [])]).geometry
  const [position, normal, uv] = [front.getAttribute('position'), front.getAttribute('normal'), front.getAttribute('uv')]
  for (let point = 0; point < position.count; point++) {
    normal.setXYZ(point, 0, 0, 1)
    uv.setXY(point, position.getX(point) / 160, position.getY(point) / 40)
  }
  return front
}

/** The blank envelopes with their flaps shut. Nobody has written on them. The ones behind the first show only their upper edges, so they are plain paper. */
export function buildBlanks(): BufferGeometry {
  const { count, x, first, step, lean } = ENVELOPES
  const parts = Array.from({ length: count }, (_, index) => {
    const paper = new SolidBuilder()
    paper.block({ x: 0, y: 0, z: 0, width: ENVELOPE.width, height: ENVELOPE.height * 0.996, depth: ENVELOPE.thickness, bevel: 0.25, grain: 'x', seed: 991 + index, tint: 0.9 })
    const place = at(x - ENVELOPE.width / 2 + 1.6 * (hash(index, 6, 3) - 0.5), RACK.base + 0.2, first + index * step).multiply(new Matrix4().makeRotationX(-lean))
    return joinGeometries([paper.build(), ...(index === count - 1 ? [buildFront(styleAt(index))] : [])]).applyMatrix4(place)
  })
  const whole = joinGeometries(parts)
  for (const part of parts) part.dispose()
  return whole
}

/** The soft shadow below the rack. */
export const buildRackShade = (): BufferGeometry => new PlaneGeometry(RACK.width + 26, RACK.depth + 24).rotateX(-Math.PI / 2).translate(0, 0.3, -RACK.depth / 2 + 2)
