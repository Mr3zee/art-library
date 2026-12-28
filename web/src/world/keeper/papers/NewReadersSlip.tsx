import type { MouseEvent } from 'react'
import { tokens } from '../../../design/design.ts'
import type { Engine } from '../../Engine.ts'
import type { Materials } from '../../materials/materials.ts'
import { PaperLayer } from '../../papers/PaperLayer.tsx'
import { createPaperSheet } from '../../papers/Sheet3D.ts'
import { fromHand, SLIP_Z } from '../../papers/slipRect.ts'
import type { KeeperSide } from '../KeeperSide.ts'
import type { NewReadersControls } from '../useNewReaders.ts'
import { signAgain, signBack, signConfirm, signFailed, signProblem, signSlipSpoken, signWarning } from '../words.ts'
import { onlyOnce } from './onlyOnce.ts'
import { placeSignSlip, SIGN_SLIP } from './signSlipPlace.ts'

const UNIT = tokens['size.slip-grain']
const build = (materials: Materials) => createPaperSheet(materials, SIGN_SLIP.width / UNIT, SIGN_SLIP.height / UNIT)

/** The slip beside the sign "New readers": what the next mode means, before the second motion turns the sign completely. It also says why the sign doesn't turn. */
export function NewReadersSlip({ engine, side, sign, screen }: { engine: Engine | null; side: KeeperSide | null; sign: NewReadersControls; screen: { width: number; height: number } }) {
  const { view, offered, isRunning, hasSlip } = sign
  const { step, problem, accountsEachDay } = view
  const depth = () => side?.ledger.depthBeforeDesk ?? SLIP_Z
  const rect = placeSignSlip(side?.signOnWindow() ?? null, screen)
  /** The second click of a double click isn't a motion of its own. */
  const confirm = (event: MouseEvent) => { if (event.detail <= 1) sign.confirm() }
  return (
    <PaperLayer engine={engine} className="slip sign-slip" isOpen={hasSlip} rect={rect} unit={UNIT} z={SLIP_Z} depth={depth} home={() => ({ ...fromHand(rect)(), z: depth() })} build={build}>
      <div className="slip-text" role="group" aria-label={signSlipSpoken()} onKeyDown={onlyOnce}>
        {step.problem ? <p role="alert">{signProblem(step.problem)}</p> : offered ? <p>{signWarning(offered, accountsEachDay)}</p> : problem ? <p role="alert">{signFailed()}</p> : null}
        <div className="slip-actions">
          {offered && <button type="button" className="paper-word" autoFocus aria-disabled={isRunning} onClick={confirm}>{signConfirm()}</button>}
          {!offered && !step.problem && problem && <button type="button" className="paper-word" autoFocus onClick={sign.again}>{signAgain()}</button>}
          <button type="button" className="paper-word" data-quiet aria-disabled={isRunning} onClick={sign.goBack}>{signBack()}</button>
        </div>
      </div>
    </PaperLayer>
  )
}
