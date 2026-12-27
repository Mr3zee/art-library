import { tokens } from '../../design/design.ts'
import type { Engine } from '../Engine.ts'
import { CARD_Z, type CardPlace } from './catalogRect.ts'
import type { PaperSpec, ScreenPose } from './Papers.ts'

export const UNIT = tokens['size.slip-grain']
/**
 * The found cards go straight down at this depth, between the first card and the guide. They can leave while the two others stay, and they
 * must not go through them.
 */
export const FOUND_Z = CARD_Z - 1.2
/** The card rises when the drawer is so far out. Then the card is in front of the ledge above the drawers. */
const OPEN_ENOUGH = 0.72

/**
 * How each card of the catalog stands in its drawer.
 *
 * @param behind the distance to the first card in the drawer, in millimeters
 * @param depth the depth in the open drawer, for cards that go straight down
 * @param above the height of the tabs over the card, in CSS pixels. They must fit into the drawer too.
 */
export function standIn(engine: Engine | null, drawer: number, { rect, drawerX, drawerY }: CardPlace, { behind = 0, above = 0, depth }: { behind?: number; above?: number; depth?: number } = {}): { home: (engine: Engine) => ScreenPose; stands: NonNullable<PaperSpec['stands']> } {
  const { drawers } = engine?.objects ?? {}
  return {
    home: (scene) => {
      const { x, back, width, bottom, top } = scene.objects.drawers.spaceOf(drawer)
      // The card moves with its drawer.
      const z = (depth ?? back - 5 - behind) - scene.objects.drawers.restOf(drawer)
      const { scale, ...point } = scene.project(x, (bottom + top) / 2, z)
      // The card fits into the drawer.
      return { ...point, scale: Math.min((width * scale) / rect.width, ((top - bottom - 5) * scale) / (rect.height + 2 * above)), angle: 0, z }
    },
    stands: {
      canRise: () => !drawers || (drawers.opennessOf(drawer) > OPEN_ENOUGH && !drawers.isClosing(drawer)),
      drift: () => {
        if (!engine) return { x: 0, y: 0 }
        const { x, top } = engine.objects.drawers.spaceOf(drawer)
        const now = engine.project(x, top, CARD_Z)
        return { x: now.x - drawerX, y: now.y - drawerY }
      },
    },
  }
}
