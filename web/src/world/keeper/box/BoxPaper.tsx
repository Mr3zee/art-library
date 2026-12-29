import { useCallback, type ReactNode } from 'react'
import { tokens } from '../../../design/design.ts'
import type { Engine } from '../../Engine.ts'
import type { Materials } from '../../materials/materials.ts'
import { PaperLayer } from '../../papers/PaperLayer.tsx'
import type { Rect } from '../../papers/rect.ts'
import { createPaperSheet } from '../../papers/Sheet3D.ts'
import { fromHand, SLIP_Z } from '../../papers/slipRect.ts'
import type { KeeperSide } from '../KeeperSide.ts'
import { onlyOnce } from '../papers/onlyOnce.ts'
import { putAwayWord } from './boxWords.ts'

const UNIT = tokens['size.slip-grain']

interface BoxPaperProps {
  engine: Engine | null
  side: KeeperSide | null
  isOpen: boolean
  rect: Rect
  /** The name for a screen reader. */
  label: string
  /** The words that are first in the lower line, before the way back. */
  ways?: ReactNode
  /** The way back gets the focus. */
  hasFocus?: boolean
  /** The hand took the folded paper up, so it comes from there. */
  isFromAbove?: boolean
  onPutBack: () => void
  onGone?: () => void
  children: ReactNode
}

/** A paper from one of the slots of the signal box, in the hand. Its words can be longer than the paper, and then they scroll. */
export function BoxPaper({ engine, side, isOpen, rect, label, ways, hasFocus = true, isFromAbove = false, onPutBack, onGone, children }: BoxPaperProps) {
  const { width, height } = rect
  const depth = () => side?.depthBeforeNear ?? SLIP_Z
  const build = useCallback((materials: Materials) => createPaperSheet(materials, width / UNIT, height / UNIT), [width, height])
  return (
    <PaperLayer engine={engine} className="slip box-strip" isOpen={isOpen} rect={rect} unit={UNIT} z={SLIP_Z} depth={depth} home={() => ({ ...fromHand(rect)(), ...(isFromAbove && { y: -rect.height }), z: depth() })} build={build} onGone={onGone ?? (() => undefined)}>
      <div className="box-strip-words" role="group" aria-label={label} onKeyDown={onlyOnce}>
        <div className="box-strip-list" tabIndex={-1}>{children}</div>
        <div className="slip-actions">
          {ways}
          <button type="button" className="paper-word" data-quiet autoFocus={hasFocus} onClick={onPutBack}>{putAwayWord()}</button>
        </div>
      </div>
    </PaperLayer>
  )
}
