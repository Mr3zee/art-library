import { Matrix4 } from 'three'
import { SolidBuilder } from './SolidBuilder.ts'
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
const STEPS = 11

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
export function buildBellFoot(): SolidBuilder {
  const foot = new SolidBuilder()
  foot.add(turned(FOOT, 56, 1), SEAM_BEHIND)
  return foot
}

export function buildDome(): SolidBuilder {
  const dome = new SolidBuilder()
  dome.add(turned(domeProfile(), 72, 1), SEAM_BEHIND)
  // The nut holds the dome on the post.
  dome.add(turned([[3.9, 24.1], [4.1, 24.5], [3.9, 25.3], [3.3, 25.7], [2, 25.8]], 32, 1), SEAM_BEHIND)
  return dome
}

export function buildButton(): SolidBuilder {
  const button = new SolidBuilder()
  button.add(turned([[1.55, 20], [1.55, 28.7], [1.9, 29.2], [3.7, 29.8], [4.7, 30.7], [4.9, 31.7], [4.4, 33], [3, 34], [1.4, 34.5], [0, 34.6]], 36, 2), SEAM_BEHIND)
  return button
}
