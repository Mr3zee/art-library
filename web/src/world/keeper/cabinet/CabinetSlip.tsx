import { useCallback, useState, type MouseEvent } from 'react'
import { tokens } from '../../../design/design.ts'
import type { Engine } from '../../Engine.ts'
import type { Materials } from '../../materials/materials.ts'
import { PaperLayer } from '../../papers/PaperLayer.tsx'
import { createPaperSheet } from '../../papers/Sheet3D.ts'
import { fromHand, SLIP_Z } from '../../papers/slipRect.ts'
import { againWord, failedText, noDomainText, putAwayWord } from '../box/boxWords.ts'
import type { KeeperSide } from '../KeeperSide.ts'
import { onlyOnce } from '../papers/onlyOnce.ts'
import { placeCabinetSlip } from './cabinetPapersPlace.ts'
import { actionWords, cabinetProblem, cabinetSlipLabel, leaveWord, refusedText } from './cabinetWords.ts'
import type { KeyCabinetControls } from './useKeyCabinet.ts'

const UNIT = tokens['size.slip-grain']

/** `ACTION`: a key waits for its second motion. `FAILED`: the server doesn't answer. */
interface SlipWords { kind: 'ACTION' | 'PROBLEM' | 'EMPTY' | 'FAILED'; texts: readonly string[]; confirm: string }

function wordsOf({ view, offered, isCovered }: Pick<KeyCabinetControls, 'view' | 'offered' | 'isCovered'>): SlipWords {
  const { problem } = view.step
  if (isCovered) return { kind: 'FAILED', texts: [failedText()], confirm: '' }
  if (problem) return { kind: 'PROBLEM', texts: [cabinetProblem(problem)], confirm: '' }
  if (!offered) return { kind: 'EMPTY', texts: [noDomainText()], confirm: '' }
  const { text, confirm } = actionWords(offered)
  return { kind: 'ACTION', texts: offered === 'REPLACE' && view.isRefused ? [refusedText(), text] : [text], confirm }
}

/** The slip beside the keys: what the second motion does, before it does it. It also says why a key didn't change. */
export function CabinetSlip({ engine, side, cabinet, screen }: { engine: Engine | null; side: KeeperSide | null; cabinet: KeyCabinetControls; screen: { width: number; height: number } }) {
  const { isMoving, hasSlip, isCovered, view } = cabinet
  const now = wordsOf(cabinet)
  // The slip keeps its words until it is gone.
  const [words, setWords] = useState(now)
  if (hasSlip && (now.kind !== words.kind || now.texts.join() !== words.texts.join())) setWords(now)
  const { kind, texts, confirm } = words
  const rect = placeCabinetSlip(screen, { isCovered, isRefused: view.isRefused })
  const { width, height } = rect
  const build = useCallback((materials: Materials) => createPaperSheet(materials, width / UNIT, height / UNIT), [width, height])
  const depth = () => side?.depthBeforeNear ?? SLIP_Z
  /** The second click of a double click isn't a motion of its own. */
  const onConfirm = (event: MouseEvent) => { if (event.detail <= 1) cabinet.confirm() }
  const isAlert = kind === 'PROBLEM' || kind === 'FAILED'
  return (
    <PaperLayer engine={engine} className="slip box-slip" isOpen={hasSlip} rect={rect} unit={UNIT} z={SLIP_Z} depth={depth} home={() => ({ ...fromHand(rect)(), z: depth() })} build={build}>
      <div className="slip-text" role="group" aria-label={cabinetSlipLabel()} onKeyDown={onlyOnce}>
        {texts.map((text) => <p key={text} role={isAlert ? 'alert' : undefined}>{text}</p>)}
        <div className="slip-actions">
          {kind === 'ACTION' && <button type="button" className="paper-word" aria-disabled={isMoving} onClick={onConfirm}>{confirm}</button>}
          {kind === 'FAILED' && <button type="button" className="paper-word" autoFocus onClick={cabinet.again}>{againWord()}</button>}
          <button type="button" className="paper-word" data-quiet autoFocus={kind !== 'FAILED'} aria-disabled={isMoving} onClick={cabinet.close}>{kind === 'ACTION' ? leaveWord() : putAwayWord()}</button>
        </div>
      </div>
    </PaperLayer>
  )
}
