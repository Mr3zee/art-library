import { LatheGeometry, Matrix4, PlaneGeometry, Vector2 } from 'three'
import type { SolidBuilder } from './SolidBuilder.ts'
import { heightOfSlot, screwHead } from './roundHead.ts'
import { rounded } from './turned.ts'

/** The depth of the wall behind the furniture. */
export const WALL_Z = -262

export const at = (x: number, y: number, z: number) => new Matrix4().makeTranslation(x, y, z)
export const facing = (x: number, y: number, z: number) => at(x, y, z).multiply(new Matrix4().makeRotationX(Math.PI / 2))
export const lying = (x: number, y: number, z: number) => at(x, y, z).multiply(new Matrix4().makeRotationZ(Math.PI / 2))
export const points = (profile: readonly (readonly [number, number])[]) => profile.map(([x, y]) => new Vector2(x, y))

/**
 * The profile of a turned knob, from its foot to its face, in parts of its radius. The foot is a flat rose with a step. The neck goes in and has a
 * thin ring, and the head is flatter than a ball, with a turned face. The back lies on the wood, so it isn't there.
 */
const KNOB = [
  [1.3, 0], [1.3, 0.1], [1.22, 0.16], [0.98, 0.17], [0.96, 0.25], [0.88, 0.29], [0.6, 0.31],
  [0.42, 0.46], [0.36, 0.72], [0.38, 0.96], [0.54, 1.02], [0.58, 1.09], [0.54, 1.16], [0.44, 1.19],
  [0.7, 1.28], [0.94, 1.42], [1, 1.57], [0.95, 1.73], [0.8, 1.84], [0.62, 1.88], [0.58, 1.86], [0.3, 1.9], [0, 1.92],
] as const
/** The reader opens a drawer near its knob, so the knob has the facets of a form that is so many times larger. */
const KNOB_NEAR = 2
/** The closed form for the shadow of a knob. It is inside the knob. */
const KNOB_SHADOW = [[0, 0.06], [1.2, 0.06], [0.34, 0.5], [0.34, 1.2], [0.92, 1.55], [0.74, 1.8], [0, 1.84]] as const

/** The radius of the rose of a knob, in parts of the radius of the knob. */
export const KNOB_ROSE = 1.3

const sized = (profile: readonly (readonly [number, number])[], radius: number) => points(profile.map(([r, h]) => [r * radius, h * radius] as const))

/** The plain form that throws the shadow of a knob at the same place. */
export const knobShadow = (x: number, y: number, z: number, radius: number) => new LatheGeometry(sized(KNOB_SHADOW, radius), 16).applyMatrix4(facing(x, y, z))

/** A turned knob that looks to the reader. Dirt darkens its neck. */
export function addKnob(brass: SolidBuilder, x: number, y: number, z: number, radius: number) {
  brass.add(rounded(new LatheGeometry(sized(KNOB, radius), 24), KNOB_NEAR), facing(x, y, z), (_, height) => 1 - 0.45 * Math.exp(-(((height / radius - 0.7) / 0.34) ** 2)))
}

/**
 * The printed lines of an index card: a strong one below its head, and thin ones for the words.
 *
 * @param z the front of the card
 */
export function addRules(paper: SolidBuilder, { left, right, top, bottom, z }: { left: number; right: number; top: number; bottom: number; z: number }) {
  for (let y = top - RULES.head, index = 0; y > bottom + 1; y -= RULES.step, index++) {
    const isHead = index === 0
    paper.add(new PlaneGeometry(right - left, isHead ? 0.55 : 0.3), at((left + right) / 2, y, z + 0.08), isHead ? 0.42 : 0.62)
  }
}
const RULES = { head: 6, step: 4 }

/** The dark slot is so far over the head of its screw. Nearer to it, the graphics card can't tell which of the two is in front, and the ends of the slot get teeth. */
const SLOT_MM = 0.13

/** A screw with a slot, which goes over the round of its head. */
export function addScrew(brass: SolidBuilder, x: number, y: number, z: number, radius: number, angle: number) {
  // The gap around the head is dark.
  brass.add(screwHead(radius), facing(x, y, z), (px, _, pz) => (Math.hypot(px, pz) > radius * 0.97 ? 0.35 : 0.95))
  const slot = new PlaneGeometry(radius * 1.72, radius * 0.27, 2, 1)
  const position = slot.getAttribute('position')
  for (let index = 0; index < position.count; index++) position.setZ(index, radius * heightOfSlot(Math.abs(position.getX(index)) / radius) + SLOT_MM)
  brass.add(slot, at(x, y, z).multiply(new Matrix4().makeRotationZ(angle)), 0.12)
}

/** Four thin bars around a paper label. */
export function addFrame(brass: SolidBuilder, x: number, y: number, z: number, width: number, height: number, rim: number) {
  for (const edge of [y, y + height - rim]) brass.block({ x, y: edge, z, width, height: rim, depth: 1.8, bevel: 0.5, grain: 'x', seed: 1 })
  for (const edge of [x, x + width - rim]) brass.block({ x: edge, y, z, width: rim, height, depth: 1.8, bevel: 0.5, grain: 'y', seed: 2 })
}
