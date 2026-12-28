import { useState, type MouseEvent } from 'react'
import { tokens } from '../../../design/design.ts'
import type { Engine } from '../../Engine.ts'
import type { Materials } from '../../materials/materials.ts'
import { PaperLayer } from '../../papers/PaperLayer.tsx'
import { createPaperSheet } from '../../papers/Sheet3D.ts'
import { fromHand, SLIP_Z } from '../../papers/slipRect.ts'
import type { KeeperSide } from '../KeeperSide.ts'
import { onlyOnce } from '../papers/onlyOnce.ts'
import { SIGN_SLIP } from '../papers/signSlipPlace.ts'
import { againWord, failedText, leverBack, leverConfirm, leverProblem, modeText, noDomainText, putAwayWord, slipLabel, testProblem } from './boxWords.ts'
import { placeBoxSlip } from './boxPapersPlace.ts'
import type { SignalBoxControls } from './useSignalBox.ts'

const UNIT = tokens['size.slip-grain']
const build = (materials: Materials) => createPaperSheet(materials, SIGN_SLIP.width / UNIT, SIGN_SLIP.height / UNIT)

/** `MODE`: the lever waits for its second motion. `FAILED`: the server doesn't answer. */
type Kind = 'MODE' | 'PROBLEM' | 'LOCKED' | 'FAILED'

function wordsOf({ view, offered, isCovered }: Pick<SignalBoxControls, 'view' | 'offered' | 'isCovered'>): { kind: Kind; text: string } {
  const { problem } = view.lever
  if (isCovered) return { kind: 'FAILED', text: failedText() }
  if (problem) return { kind: 'PROBLEM', text: leverProblem(problem) }
  const { problem: reason } = view.test
  if (offered) return { kind: 'MODE', text: modeText(offered, view.allowed.length === 0) }
  if (reason) return { kind: 'PROBLEM', text: testProblem(reason) }
  return { kind: 'LOCKED', text: noDomainText() }
}

/** The slip beside the lever: what the new position means, before the second motion moves the lever. It also says why the lever doesn't move. */
export function BoxSlip({ engine, side, box, screen }: { engine: Engine | null; side: KeeperSide | null; box: SignalBoxControls; screen: { width: number; height: number } }) {
  const { isMoving, hasSlip } = box
  const now = wordsOf(box)
  // The slip keeps its words until it is gone.
  const [words, setWords] = useState(now)
  if (hasSlip && (now.text !== words.text || now.kind !== words.kind)) setWords(now)
  const { text, kind } = words
  const rect = placeBoxSlip(screen, kind === 'FAILED')
  const depth = () => side?.depthBeforeNear ?? SLIP_Z
  /** The second click of a double click isn't a motion of its own. */
  const confirm = (event: MouseEvent) => { if (event.detail <= 1) box.confirm() }
  return (
    <PaperLayer engine={engine} className="slip box-slip" isOpen={hasSlip} rect={rect} unit={UNIT} z={SLIP_Z} depth={depth} home={() => ({ ...fromHand(rect)(), z: depth() })} build={build}>
      <div className="slip-text" role="group" aria-label={slipLabel()} onKeyDown={onlyOnce}>
        <p role={kind === 'PROBLEM' || kind === 'FAILED' ? 'alert' : undefined}>{text}</p>
        <div className="slip-actions">
          {kind === 'MODE' && <button type="button" className="paper-word" aria-disabled={isMoving} onClick={confirm}>{leverConfirm()}</button>}
          {kind === 'FAILED' && <button type="button" className="paper-word" autoFocus onClick={box.again}>{againWord()}</button>}
          <button type="button" className="paper-word" data-quiet aria-disabled={isMoving} onClick={box.close}>{kind === 'MODE' ? leverBack() : putAwayWord()}</button>
        </div>
      </div>
    </PaperLayer>
  )
}
