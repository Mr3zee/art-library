import { useState, type Dispatch, type SetStateAction } from 'react'
import type { Engine } from '../../Engine.ts'
import { useIsRubbing } from '../../friends/inkRubber.ts'

/** `coming`: folded, on its way to the page. `turning`: folded, and its other side comes to the front. */
type Stage = 'coming' | 'unfolding' | 'open' | 'folding' | 'turning' | 'leaving' | 'tearing'

export interface StripStages {
  stage: Stage
  setStage: Dispatch<SetStateAction<Stage>>
  isTurned: boolean
}

/**
 * Where a strip in the hand is on its way. An open strip follows the server when no call runs: it tears, or it folds and goes back.
 *
 * @param isGone the server doesn't have it any more
 * @param isTurned the server says that the other side is in front
 */
export function useStripStage(engine: Engine | null, { isGone, isTurned = false, isWanted, isBusy }: { isGone: boolean; isTurned?: boolean; isWanted: boolean; isBusy: boolean }): StripStages {
  const [stage, setStage] = useState<Stage>('coming')
  const isRubbing = useIsRubbing(engine)
  if (stage === 'open' && !isBusy && !isRubbing) {
    if (isGone) setStage('tearing')
    else if (isTurned || !isWanted) setStage('folding')
  }
  return { stage, setStage, isTurned }
}
