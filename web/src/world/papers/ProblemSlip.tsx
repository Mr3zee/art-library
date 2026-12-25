import { useEffect, useState } from 'react'
import { tokens } from '../../design/design.ts'
import { playSound } from '../../sound/player.ts'
import { t } from '../../texts/texts.ts'
import type { Engine } from '../Engine.ts'
import type { Materials } from '../materials/materials.ts'
import type { SlipProblem } from '../useProblem.ts'
import { PaperLayer } from './PaperLayer.tsx'
import type { ScreenPose } from './Papers.ts'
import type { Rect } from './rect.ts'
import { SLIP_Z } from './slipRect.ts'
import { createPaperSheet } from './Sheet3D.ts'
import { useKept } from './useKept.ts'

interface ProblemSlipProps {
  engine: Engine | null
  problem: SlipProblem | null
  rect: Rect
  onAgain: () => void
  onLeave: () => void
}

const UNIT = tokens['size.slip-grain']

/** The slip of paper that says why the room couldn't save something. It has no time limit: it stays until the reader answers it. */
export function ProblemSlip({ engine, problem, rect, onAgain, onLeave }: ProblemSlipProps) {
  const kept = useKept(problem)
  const { width, height } = rect
  const [build, setBuild] = useState(() => builder(width, height))
  const [size, setSize] = useState({ width, height })
  if (size.width !== width || size.height !== height) {
    setSize({ width, height })
    setBuild(() => builder(width, height))
  }
  const text = problem?.text
  useEffect(() => {
    if (text !== undefined) playSound('paper')
  }, [text])
  return (
    <PaperLayer engine={engine} className="slip" isOpen={problem !== null} rect={rect} unit={UNIT} z={SLIP_Z} home={belowWindow(rect)} build={build}>
      {kept && (
        <div role="group" aria-label={t('problem.slip.spoken')} className="slip-text" key={kept.text}>
          <p dir="auto" data-problem>{kept.text}</p>
          <div className="slip-actions">
            {kept.canTryAgain && (
              <button type="button" className="paper-word" onClick={onAgain}>
                {t('problem.slip.again')}
              </button>
            )}
            <button type="button" className="paper-word" data-quiet={kept.canTryAgain} onClick={onLeave}>
              {t('problem.slip.leave')}
            </button>
          </div>
        </div>
      )}
    </PaperLayer>
  )
}

const builder = (width: number, height: number) => (materials: Materials) => createPaperSheet(materials, width / UNIT, height / UNIT, materials.nearSlip)

const belowWindow = (rect: Rect) => (): ScreenPose => ({ x: rect.left + rect.width * 0.7, y: window.innerHeight + rect.height, scale: 1, angle: 0.16, z: SLIP_Z })
