import { tokens } from '../../design/design.ts'
import { t } from '../../texts/texts.ts'
import type { Engine } from '../Engine.ts'
import type { Materials } from '../materials/materials.ts'
import { POCKET_CARD_Z } from '../depths.ts'
import { PaperLayer } from '../papers/PaperLayer.tsx'
import { createPaperSheet } from '../papers/Sheet3D.ts'
import { fromHand } from '../papers/slipRect.ts'

const UNIT = tokens['size.slip-grain']
const SIZE = { width: 270, height: 132 }
const Z = POCKET_CARD_Z

const build = (materials: Materials) => createPaperSheet(materials, SIZE.width / UNIT, SIZE.height / UNIT)

/** The slip at the closed clasp: the friends didn't load. */
export function ClaspSlip({ engine, isAtSet, isOpen, screen, onAgain, onLeave }: { engine: Engine | null; /** The room has the television set and not the address book. */ isAtSet: boolean; isOpen: boolean; screen: { width: number; height: number }; onAgain: () => void; onLeave: () => void }) {
  const rect = { ...SIZE, left: Math.round((screen.width - SIZE.width) / 2), top: Math.round(screen.height * 0.2) }
  return (
    <PaperLayer engine={engine} className="slip clasp-slip" isOpen={isOpen} rect={rect} unit={UNIT} z={Z} home={() => ({ ...fromHand(rect)(), z: Z })} build={build}>
      <div className="slip-text" role="group" aria-label={t(isAtSet ? 'friends.set.clasp.spoken' : 'friends.clasp.spoken')}>
        <p role="alert">{t(isAtSet ? 'friends.set.clasp.text' : 'friends.clasp.text')}</p>
        <div className="slip-actions">
          <button type="button" className="paper-word" autoFocus onClick={onAgain}>{t('friends.clasp.again')}</button>
          <button type="button" className="paper-word" data-quiet onClick={onLeave}>{t('friends.clasp.leave')}</button>
        </div>
      </div>
    </PaperLayer>
  )
}
