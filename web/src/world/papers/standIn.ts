import { tokens } from '../../design/design.ts'
import type { Engine } from '../Engine.ts'
import { CARD_Z, type CardPlace } from './catalogRect.ts'
import type { PaperLayerProps } from './PaperLayer.tsx'

export const UNIT = tokens['size.slip-grain']
/** The card rises when the drawer is so far out. */
const OPEN_ENOUGH = 0.6

/** How each card of the catalog stands in its drawer. */
export function standIn(engine: Engine | null, drawer: number, { rect, drawerX }: CardPlace): Pick<PaperLayerProps, 'home' | 'stands'> {
  const { drawers } = engine?.objects ?? {}
  return {
    home: (scene) => {
      const { x, back, width, bottom, top } = scene.objects.drawers.spaceOf(drawer)
      // The card moves with its drawer.
      const z = back - 5 - scene.objects.drawers.restOf(drawer)
      const { scale, ...point } = scene.project(x, (bottom + top) / 2, z)
      // The card fits into the drawer.
      return { ...point, scale: Math.min((width * scale) / rect.width, ((top - bottom - 5) * scale) / rect.height), angle: 0, z }
    },
    stands: {
      canRise: () => (drawers?.opennessOf(drawer) ?? 1) > OPEN_ENOUGH,
      drift: () => {
        if (!engine) return 0
        const { x, top } = engine.objects.drawers.spaceOf(drawer)
        return engine.project(x, top, CARD_Z).x - drawerX
      },
    },
  }
}
