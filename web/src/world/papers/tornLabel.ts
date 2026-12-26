import { BufferAttribute, BufferGeometry } from 'three'
import { hash } from '../../design/noise.ts'
import { GRAIN_TILE } from '../objects/SolidBuilder.ts'
import { tearLine } from './tearLine.ts'

/** The columns of a half, from its cut end to its torn end. They are many enough for a round bend. */
const COLUMNS = [0, 0.1, 0.22, 0.35, 0.48, 0.61, 0.74, 0.87, 1]
/** The white fibers at a torn edge reach so far out of the paper, in millimeters. */
const FIBERS = { least: 0.25, more: 0.95, tint: 1.16 }

/**
 * One half of a torn label with its middle at the origin. Its torn edge is uneven and has fibers. It is bent like a paper in the air by 1 mm at its
 * ends, so the scale of its mesh along Z is the bend in millimeters.
 */
export function buildTornHalf(width: number, height: number, side: 'left' | 'right', seed: number): BufferGeometry {
  const line = tearLine(seed)
  const sign = side === 'left' ? 1 : -1
  const [end, middle, reach] = [side === 'left' ? 0 : width, width * (side === 'left' ? 0.25 : 0.75), width / 4]
  const [positions, normals, uvs, tints, indices]: [number[], number[], number[], number[], number[]] = [[], [], [], [], []]
  for (const face of [1, -1] as const) {
    const start = positions.length / 3
    line.forEach((point, row) => {
      const torn = point.x * width
      const fibers = FIBERS.least + FIBERS.more * hash(row, seed, 11) ** 2
      const columns = [...COLUMNS.map((share) => ({ x: end + (torn - end) * share, tint: 1 })), { x: torn, tint: FIBERS.tint }, { x: torn + sign * fibers, tint: FIBERS.tint }]
      const y = (0.5 - point.y) * height
      for (const { x, tint } of columns) {
        const across = (x - middle) / reach
        const slope = (2 * across) / reach
        const long = Math.hypot(slope, 1)
        positions.push(x - middle, y, across * across)
        normals.push((-slope / long) * face, 0, face / long)
        uvs.push(x / GRAIN_TILE.length + seed * 0.13, y / GRAIN_TILE.width + seed * 0.31)
        tints.push(tint * (face === 1 ? 1 : 0.93))
      }
    })
    const wide = COLUMNS.length + 2
    for (let row = 0; row + 1 < line.length; row++) {
      for (let column = 0; column + 1 < wide; column++) {
        const at = start + row * wide + column
        // The rows go down, and the columns of the right half go to the left.
        const isTurned = (face === 1) === (sign === 1)
        indices.push(...(isTurned ? [at, at + wide, at + 1, at + 1, at + wide, at + wide + 1] : [at, at + 1, at + wide, at + 1, at + wide + 1, at + wide]))
      }
    }
  }
  const geometry = new BufferGeometry()
  const spread = new Float32Array((positions.length / 3) * 2).fill(-1e6)
  for (const [name, values, size] of [['position', positions, 3], ['normal', normals, 3], ['uv', uvs, 2], ['tint', tints, 1], ['spread', spread, 2]] as const) {
    geometry.setAttribute(name, new BufferAttribute(new Float32Array(values), size))
  }
  geometry.setIndex(indices)
  return geometry
}

/** Where a half is on its way, from its place in the label. X, Y, and the size are CSS pixels, and Y goes down. */
export interface HalfPose {
  x: number
  y: number
  /** Clockwise, in radians. */
  angle: number
  /** The half leans back or to the front, in radians. */
  tilt: number
  /** In millimeters. */
  bend: number
}

/** The hands pull the halves apart in this time, in seconds. Then the halves fall. */
const APART = 0.26
/** Air holds a paper: it reaches its speed in CSS pixels for one second after about this time, and then it swings from side to side. */
const AIR = { speed: 820, takes: 0.34, wide: 44, turn: 0.32, bend: 7.5, flutter: 0.22 }
/** The two halves never swing in the same way. Each one turns over: `over` is its last tilt, after the time `turns` in seconds. */
const SWINGS = { left: { speed: 5.4, start: 0.5, over: Math.PI * 1.08, turns: 1 }, right: { speed: 4.5, start: 2.6, over: -Math.PI * 0.94, turns: 1.25 } }

const ease = (share: number) => share * share * (3 - 2 * share)

/** @param seconds the time since the tear */
export function poseOfHalf(side: 'left' | 'right', seconds: number): HalfPose {
  const out = side === 'left' ? -1 : 1
  const apart = ease(Math.min(1, seconds / APART))
  const falls = Math.max(0, seconds - APART)
  const { speed, start, over, turns } = SWINGS[side]
  // The swing begins with 0, so the half never jumps.
  const swing = (shift: number) => Math.sin(speed * falls + start + shift) - Math.sin(start + shift)
  const loose = ease(Math.min(1, falls / 0.5))
  return {
    x: out * (9 * apart + 70 * falls) + AIR.wide * loose * swing(0),
    y: AIR.speed * (falls - AIR.takes * (1 - Math.exp(-falls / AIR.takes))),
    angle: out * (0.09 * apart + 0.3 * falls) + AIR.turn * loose * swing(0.6),
    tilt: 0.3 * Math.sign(over) * apart + (over - 0.3 * Math.sign(over)) * ease(Math.min(1, falls / turns)) + AIR.flutter * loose * Math.sin(speed * 1.7 * falls),
    bend: 0.05 + 2.4 * apart + AIR.bend * loose * (0.8 + 0.2 * Math.sin(speed * falls * 1.3)),
  }
}
