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
/** In the drawer, the first card is so far in front of the back of the free space. */
const FIRST_MM = 5
/** The guide is the last sheet of a drawer: it stands so far behind the first card there. The found cards stand between them. */
export const GUIDE_MM = 11.5
/** The cards rise when all of them are so far in front of the closed drawers. A cabinet can have a second row of drawers above this one. */
const PASS_MM = 1.5
/** The air between a card and each side of its drawer. */
const SIDE_MM = 1.5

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
      const z = (depth ?? back - FIRST_MM - behind) - scene.objects.drawers.restOf(drawer)
      const { scale, ...point } = scene.project(x, (bottom + top) / 2, z)
      // The card fits into the drawer.
      return { ...point, scale: Math.min(((width - 2 * SIDE_MM) * scale) / rect.width, ((top - bottom - 5) * scale) / (rect.height + 2 * above)), angle: 0, z }
    },
    stands: {
      canRise: () => !drawers || (drawers.spaceOf(drawer).back - FIRST_MM - GUIDE_MM - drawers.restOf(drawer) > drawers.knobFront + PASS_MM && !drawers.isClosing(drawer)),
      drift: () => {
        if (!engine) return { x: 0, y: 0 }
        const { x, top } = engine.objects.drawers.spaceOf(drawer)
        const now = engine.project(x, top, CARD_Z)
        return { x: now.x - drawerX, y: now.y - drawerY }
      },
    },
  }
}
