import { CylinderGeometry, LatheGeometry, Matrix4, SphereGeometry, Vector2 } from 'three'
import { SolidBuilder } from './SolidBuilder.ts'

/** The size of the shade. The origin of the lamp is the place where its cable hangs, above the view. */
export const SHADE = { radius: 58, height: 44 }

const points = (profile: readonly (readonly [number, number])[]) => profile.map(([x, y]) => new Vector2(x, y))
const at = (x: number, y: number, z: number) => new Matrix4().makeTranslation(x, y, z)

/** A pendant lamp with an enameled shade. `drop` is the length of the cable to the top of the shade. */
export function buildLamp(drop: number) {
  const { radius, height } = SHADE
  const top = -drop
  const outside = new LatheGeometry(
    points([[13, 0], [16, -3], [24, -10], [36, -17], [47, -27], [54, -38], [radius, -height], [radius + 1.6, -height - 0.6], [radius + 1.8, -height - 1.8], [radius + 0.6, -height - 2.6]]).reverse(),
    72,
  ).applyMatrix4(at(0, top, 0))
  const inside = new LatheGeometry(
    points([[radius - 0.2, -height - 1.6], [52.5, -38.5], [45.5, -28], [34.8, -18.3], [22, -11.4], [8, -8]]).reverse(),
    72,
  ).applyMatrix4(at(0, top, 0))
  const brass = new SolidBuilder()
  brass.add(new LatheGeometry(points([[14, -1], [14, 1.5], [12.4, 3], [8, 5], [7, 8], [7.6, 9], [7.6, 13], [6, 15], [3, 21], [1.6, 24], [0, 24]]), 36), at(0, top, 0))
  const cable = new SolidBuilder()
  cable.add(new CylinderGeometry(1.5, 1.5, drop, 10, 1), at(0, top / 2 + 10, 0))
  const bulb = new SphereGeometry(12, 28, 18).applyMatrix4(at(0, top - 32, 0))
  return { outside, inside, brass: brass.build(), cable: cable.build(), bulb }
}

/** The pull cord with its brass bead. The origin is the upper end. */
export function buildCord(length: number) {
  const cord = new SolidBuilder()
  // A chain of small beads.
  const count = Math.round(length / 3.1)
  for (let index = 0; index < count; index++) cord.add(new SphereGeometry(1.05, 8, 6), at(0, -index * 3.1, 0))
  cord.add(new LatheGeometry(points([[0, -9], [2.6, -8.4], [4.2, -6], [4, -3.4], [2.2, -1], [1.4, 1], [0, 1.2]]), 20), at(0, -length, 0))
  return cord.build()
}

/** A small bell on a bracket. The origin is the point where it hangs. */
export function buildBell() {
  const bell = new SolidBuilder()
  bell.add(
    new LatheGeometry(
      points([[17, -31], [18.2, -30.2], [18, -28.6], [15.2, -26], [12.8, -21], [11.4, -14], [9.4, -8.6], [5.4, -5.2], [2.4, -4.2], [2.4, -1.6], [3.4, 0], [2.2, 1.8], [0, 2]]),
      48,
    ),
    at(0, 0, 0),
  )
  bell.add(new SphereGeometry(3.6, 16, 12), at(0, -32, 0))
  const bracket = new SolidBuilder()
  bracket.block({ x: -9, y: -4, z: -32, width: 18, height: 30, depth: 2.4, bevel: 1, grain: 'y', seed: 1 })
  bracket.block({ x: -2.2, y: 3.4, z: -30, width: 4.4, height: 4, depth: 34, bevel: 1.2, grain: 'z', seed: 2 })
  for (const y of [1, 21]) bracket.add(new SphereGeometry(2, 12, 6), at(0, y - 1, -29.6).multiply(new Matrix4().makeScale(1, 1, 0.5)))
  const hood = new LatheGeometry(
    points([[20.6, -33.5], [21, -31], [18, -26], [15.4, -19], [13.6, -12], [11, -6], [6, -2], [3.2, 1.4], [0, 2.8]]),
    40,
  )
  return { bell: bell.build(), bracket: bracket.build(), hood }
}
