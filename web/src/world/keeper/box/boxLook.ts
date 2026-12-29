import type { FlapForm } from './boxForm.ts'
import type { BoxPaperName, LeverMode } from './boxPlan.ts'

export const LIGHTS = ['DARK', 'GREEN', 'YELLOW', 'RED'] as const
export type Light = (typeof LIGHTS)[number]

/** What one lamp shows. A dark lamp without a flap has no result. */
export interface LampLook {
  light: Light
  flap: { form: FlapForm; word: string } | null
}

export interface BoxLook {
  /** `null` for a mode of a newer server. The lever is then between two positions. */
  mode: LeverMode | null
  /** The mode of the first motion, or `null`. */
  offered: LeverMode | null
  /** The library has no address: a pin locks the guard, and a tag says why. */
  isLocked: boolean
  isTesting: boolean
  lamps: readonly LampLook[]
  /** The first words of the printed strip, or `null` without one. */
  strip: string | null
  /** The lists of the other libraries hang out of the box. */
  hasLists: boolean
  /** The hand has this paper. */
  inHand: BoxPaperName | null
  /** The contact service doesn't answer, so a cloth is over the box. */
  isCovered: boolean
}
