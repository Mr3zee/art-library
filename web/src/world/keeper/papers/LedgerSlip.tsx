import { tokens } from '../../../design/design.ts'
import type { Engine } from '../../Engine.ts'
import type { Materials } from '../../materials/materials.ts'
import { PaperLayer } from '../../papers/PaperLayer.tsx'
import { createPaperSheet } from '../../papers/Sheet3D.ts'
import { fromHand, SLIP_Z } from '../../papers/slipRect.ts'
import type { KeeperSide } from '../KeeperSide.ts'
import { slipAgain, slipLeave, slipSpoken, slipText } from '../words.ts'

const UNIT = tokens['size.slip-grain']
const SIZE = { width: 270, height: 132 }

const build = (materials: Materials) => createPaperSheet(materials, SIZE.width / UNIT, SIZE.height / UNIT)

/** The slip in front of the closed ledger: the list of the readers didn't load. */
export function LedgerSlip({ engine, side, isOpen, screen, onAgain, onLeave }: { engine: Engine | null; side: KeeperSide | null; isOpen: boolean; screen: { width: number; height: number }; onAgain: () => void; onLeave: () => void }) {
  // The ledger and the key board are higher than the slip in a low window, so it is in front of them on its complete way.
  const depth = () => side?.ledger.depthBeforeDesk ?? SLIP_Z
  const rect = { ...SIZE, left: Math.round((screen.width - SIZE.width) / 2), top: Math.round(screen.height * 0.2) }
  return (
    <PaperLayer engine={engine} className="slip ledger-slip" isOpen={isOpen} rect={rect} unit={UNIT} z={SLIP_Z} depth={depth} home={() => ({ ...fromHand(rect)(), z: depth() })} build={build}>
      <div className="slip-text" role="group" aria-label={slipSpoken()}>
        <p role="alert">{slipText()}</p>
        <div className="slip-actions">
          <button type="button" className="paper-word" autoFocus onClick={onAgain}>{slipAgain()}</button>
          <button type="button" className="paper-word" data-quiet onClick={onLeave}>{slipLeave()}</button>
        </div>
      </div>
    </PaperLayer>
  )
}
