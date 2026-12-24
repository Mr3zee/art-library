import { Matrix4, PlaneGeometry, SphereGeometry, Vector2 } from 'three'
import type { SolidBuilder } from './SolidBuilder.ts'
import { turned } from './turned.ts'

/** The depth of the wall behind the furniture. */
export const WALL_Z = -262

export const at = (x: number, y: number, z: number) => new Matrix4().makeTranslation(x, y, z)
export const facing = (x: number, y: number, z: number) => at(x, y, z).multiply(new Matrix4().makeRotationX(Math.PI / 2))
export const lying = (x: number, y: number, z: number) => at(x, y, z).multiply(new Matrix4().makeRotationZ(Math.PI / 2))
export const points = (profile: readonly (readonly [number, number])[]) => profile.map(([x, y]) => new Vector2(x, y))

/** A turned knob that looks to the reader. */
export function addKnob(brass: SolidBuilder, x: number, y: number, z: number, radius: number) {
  const profile = [[0, 0], [1.05, 0], [1.05, 0.12], [0.62, 0.2], [0.5, 0.35], [0.42, 0.75], [0.7, 1], [1, 1.35], [0.94, 1.75], [0.6, 2.05], [0, 2.15]] as const
  brass.add(turned(profile.map(([r, h]) => [r * radius, h * radius] as const), 26, 1), facing(x, y, z))
}

/** A screw with a slot. */
export function addScrew(brass: SolidBuilder, x: number, y: number, z: number, radius: number, angle: number) {
  brass.add(new SphereGeometry(radius, 14, 4, 0, Math.PI * 2, 0, Math.PI / 2), facing(x, y, z).multiply(new Matrix4().makeScale(1, 0.5, 1)), 0.95)
  const slot = new PlaneGeometry(radius * 1.7, radius * 0.34)
  brass.add(slot, at(x, y, z + radius * 0.52).multiply(new Matrix4().makeRotationZ(angle)), 0.12)
}

/** Four thin bars around a paper label. */
export function addFrame(brass: SolidBuilder, x: number, y: number, z: number, width: number, height: number, rim: number) {
  for (const edge of [y, y + height - rim]) brass.block({ x, y: edge, z, width, height: rim, depth: 1.8, bevel: 0.5, grain: 'x', seed: 1 })
  for (const edge of [x, x + width - rim]) brass.block({ x: edge, y, z, width: rim, height, depth: 1.8, bevel: 0.5, grain: 'y', seed: 2 })
}
