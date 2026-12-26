import { Matrix4, PlaneGeometry, Vector2 } from 'three'
import type { SolidBuilder } from './SolidBuilder.ts'
import { turned } from './turned.ts'

/** The depth of the wall behind the furniture. */
export const WALL_Z = -262

export const at = (x: number, y: number, z: number) => new Matrix4().makeTranslation(x, y, z)
export const facing = (x: number, y: number, z: number) => at(x, y, z).multiply(new Matrix4().makeRotationX(Math.PI / 2))
export const lying = (x: number, y: number, z: number) => at(x, y, z).multiply(new Matrix4().makeRotationZ(Math.PI / 2))
export const points = (profile: readonly (readonly [number, number])[]) => profile.map(([x, y]) => new Vector2(x, y))

/** A turned knob that looks to the reader. Its foot is a rosette on the wood, which is wider than the head, and dirt darkens its neck. */
export function addKnob(brass: SolidBuilder, x: number, y: number, z: number, radius: number) {
  const profile = [[0, 0], [1.28, 0], [1.3, 0.07], [1.16, 0.17], [0.86, 0.2], [0.62, 0.3], [0.44, 0.52], [0.44, 0.8], [0.7, 1], [0.98, 1.28], [1, 1.52], [0.86, 1.84], [0.5, 2.06], [0, 2.14]] as const
  brass.add(turned(profile.map(([r, h]) => [r * radius, h * radius] as const)), facing(x, y, z), (_, height) => 1 - 0.4 * Math.exp(-(((height / radius - 0.5) / 0.3) ** 2)))
}

/** The outline of a screw head, in parts of its radius. */
/** Without its lower side, which lies on the plate. */
const SCREW = [[1, 0], [1, 0.12], [0.9, 0.3], [0.62, 0.44], [0, 0.51]] as const
const heightOfScrew = (reach: number) => 0.51 * Math.sqrt(Math.max(0, 1 - reach * reach * 0.72))

/** A screw with a slot, which goes over the round of its head. */
export function addScrew(brass: SolidBuilder, x: number, y: number, z: number, radius: number, angle: number) {
  // The gap around the head is dark.
  brass.add(turned(SCREW.map(([r, h]) => [r * radius, h * radius] as const)), facing(x, y, z), (px, _, pz) => (Math.hypot(px, pz) > radius * 0.97 ? 0.35 : 0.95))
  const slot = new PlaneGeometry(radius * 1.72, radius * 0.27, 4, 1)
  const position = slot.getAttribute('position')
  for (let index = 0; index < position.count; index++) position.setZ(index, radius * (heightOfScrew(Math.abs(position.getX(index)) / radius) + 0.025))
  brass.add(slot, at(x, y, z).multiply(new Matrix4().makeRotationZ(angle)), 0.12)
}

/** Four thin bars around a paper label. */
export function addFrame(brass: SolidBuilder, x: number, y: number, z: number, width: number, height: number, rim: number) {
  for (const edge of [y, y + height - rim]) brass.block({ x, y: edge, z, width, height: rim, depth: 1.8, bevel: 0.5, grain: 'x', seed: 1 })
  for (const edge of [x, x + width - rim]) brass.block({ x: edge, y, z, width: rim, height, depth: 1.8, bevel: 0.5, grain: 'y', seed: 2 })
}
