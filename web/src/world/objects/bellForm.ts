import { Matrix4, type BufferGeometry } from 'three'
import { hash } from '../../design/noise.ts'
import { SolidBuilder } from './SolidBuilder.ts'
import { nearTurned } from './nearTurned.ts'
import { turned } from './turned.ts'

/**
 * A bell of a front desk, in millimeters, on the plane Y = 0: a cast foot, a post in its middle, the dome that hangs on the post, and the button
 * on top. The bell on the bookcase and the one in the drawer have this form.
 */
export const BELL = {
  /** The largest radius of the foot. */
  foot: 23.8,
  dome: { radius: 21, rim: 6, top: 24.6, wall: 0.9 },
  /** The button goes down so far until it is on the nut. */
  travel: 3.4,
  height: 34.6,
} as const

/** The picture of the brushed metal starts and ends on one line of a turned piece. The reader is in front, so this line is at the back. */
export const SEAM_BEHIND = new Matrix4().makeRotationY(Math.PI)

const FOOT = [[0, 0], [21.8, 0], [22.3, 0], [22.8, 0.12], [23.5, 0.6], [23.8, 1.4], [23.3, 2.5], [21.6, 3.3], [18.4, 3.9], [16.4, 4.2], [16, 4.8], [15.6, 9], [14.6, 10], [0, 10]] as const
const STEPS = 9

/** A dome that is a little higher than a half of a ball, with a rolled rim. It goes from the inside over the rim to the top. */
function domeProfile(): (readonly [number, number])[] {
  const { radius, rim, top, wall } = BELL.dome
  const curve = Array.from({ length: STEPS + 1 }, (_, index) => {
    const angle = (0.06 + 0.94 * (index / STEPS)) * (Math.PI / 2)
    // The side is steeper than the one of a ball.
    return [(radius - 0.9) * Math.cos(angle) ** 0.86, rim + 1.6 + (top - rim - 1.6) * Math.sin(angle)] as const
  })
  return [[radius - wall - 3, rim + 5], [radius - wall - 0.8, rim + 1.6], [radius - wall, rim + 0.2], [radius - 0.2, rim - 0.1], [radius + 0.5, rim + 0.35], [radius + 0.5, rim + 0.95], [radius - 0.1, rim + 1.5], ...curve.map(([r, y]) => [Math.max(0, r), y] as const)]
}

/** The foot with the works of the bell. They fill the dome, so nobody looks through the gap below it. */
const footParts = (times = 1) => [nearTurned(FOOT, times)]
/** The dome, and the nut that holds it on the post. @param times how much nearer than usual the reader sees it, see `nearTurned` */
const domeParts = (times = 1) => [nearTurned(domeProfile(), times), turned([[3.9, 24.1], [4.1, 24.5], [3.9, 25.3], [3.3, 25.7], [2, 25.8]])]
const buttonParts = (times = 1) => [nearTurned([[1.55, 20], [1.55, 28.7], [1.9, 29.2], [3.7, 29.8], [4.7, 30.7], [4.9, 31.7], [4.4, 33], [3, 34], [1.4, 34.5], [0, 34.6]], times)]

/**
 * Hands and cloths polish the rolled rim, so it is brighter than the dome. By night, the room has little light for the metal, and this thin line and
 * the one at the edge of the button show the form of the bell. The upper half of the dome looks to the dark ceiling. The cloth goes over it too, so it
 * gets brighter to the top, and the reader sees brass there and not a black ball.
 */
const polish = (x: number, y: number, z: number) => {
  const { radius, rim, top } = BELL.dome
  if (y < rim + 1.3) return Math.hypot(x, z) > radius - 0.6 ? POLISHED : 1
  return y > top - 0.6 ? POLISHED : 1 + (CLEAN - 1) * Math.min(1, (y - rim - 1.3) / (0.6 * (top - rim)))
}
const POLISHED = 2.6
const CLEAN = 3.6

function buildParts(parts: readonly BufferGeometry[]): SolidBuilder {
  const builder = new SolidBuilder()
  for (const part of parts) builder.add(part, SEAM_BEHIND, polish)
  return builder
}
/** The bell on the bookcase is larger than the one in the drawer, and the reader comes near to it. */
const NEAR = 2.5
export const buildBellFoot = (): SolidBuilder => buildParts(footParts(NEAR))
export const buildDome = (): SolidBuilder => buildParts(domeParts(NEAR))
export const buildButton = (): SolidBuilder => buildParts(buttonParts(NEAR))

/** Adds a small bell that doesn't move to other things. */
export function addSmallBell(dark: SolidBuilder, metal: SolidBuilder, place: Matrix4) {
  const pose = place.clone().multiply(SEAM_BEHIND)
  const add = (target: SolidBuilder, parts: readonly BufferGeometry[]) => {
    for (const part of parts) target.add(fineBrush(part), pose)
  }
  add(dark, footParts())
  add(metal, [...domeParts(), ...buttonParts()])
}

/** The lines of the brushed metal on a small piece are finer. */
function fineBrush(geometry: BufferGeometry): BufferGeometry {
  const uv = geometry.getAttribute('uv')
  for (let index = 0; index < uv.count; index++) uv.setXY(index, uv.getX(index) * 0.1 + hash(0, 2, 5), uv.getY(index) * 0.2 + hash(0, 3, 5))
  return geometry
}
