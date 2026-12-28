import { useState } from 'react'
import { tokens } from '../../../../design/design.ts'
import { t } from '../../../../texts/texts.ts'
import { LOW_Z } from '../../../depths.ts'
import type { Engine } from '../../../Engine.ts'
import type { Materials } from '../../../materials/materials.ts'
import { PaperLayer } from '../../../papers/PaperLayer.tsx'
import { createPaperSheet } from '../../../papers/Sheet3D.ts'
import { fromHand } from '../../../papers/slipRect.ts'

const UNIT = tokens['size.slip-grain']
const SIZE = { width: 290, height: 132 }
/** The books can move behind it. */
const Z = LOW_Z
const TOP = 16

const build = (materials: Materials) => createPaperSheet(materials, SIZE.width / UNIT, SIZE.height / UNIT)

interface SetSlipProps {
  engine: Engine
  screen: { width: number; height: number }
  /** `null`: the slip goes away. */
  text: string | null
  onAgain: (() => void) | null
  onLeave: () => void
}

/** A slip of paper above the set: a change failed, or the friends can be out of date. */
export function SetSlip({ engine, screen, text, onAgain, onLeave }: SetSlipProps) {
  // The slip keeps its words on its way out.
  const [last, setLast] = useState({ text: text ?? '', canTryAgain: onAgain !== null })
  if (text !== null && text !== last.text) setLast({ text, canTryAgain: onAgain !== null })
  const rect = { ...SIZE, left: Math.round((screen.width - SIZE.width) / 2), top: TOP }
  return (
    <PaperLayer engine={engine} className="slip set-slip" isOpen={text !== null} rect={rect} unit={UNIT} z={Z} home={() => ({ ...fromHand(rect)(), z: Z })} build={build}>
      <div className="slip-text" role="group" aria-label={t('friends.set.clasp.spoken')}>
        <p role="alert">{last.text}</p>
        <div className="slip-actions">
          {last.canTryAgain && <button type="button" className="paper-word" onClick={() => { onAgain?.() }}>{t('friends.clasp.again')}</button>}
          <button type="button" className="paper-word" data-quiet onClick={onLeave}>{t('friends.clasp.leave')}</button>
        </div>
      </div>
    </PaperLayer>
  )
}
