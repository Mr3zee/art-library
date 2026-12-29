import type { SignalBoxControls } from './useSignalBox.ts'
import { lookOfLamp, slowText, testStatus } from './boxWords.ts'
import type { BoxLook } from './boxLook.ts'
import { stepsStatus } from './listWords.ts'

/** What the 3D box shows. */
export function lookOfBox({ view, mode, offered, paper, steps, isCovered, isSlow }: Pick<SignalBoxControls, 'view' | 'mode' | 'offered' | 'paper' | 'steps' | 'isCovered' | 'isSlow'>): BoxLook {
  const { test } = view
  return {
    mode, offered, isCovered,
    inHand: paper,
    // The cloth doesn't reach to the ends of the papers, so all papers go into the box before it covers them.
    hasLists: view.isLoaded && view.domain != null && !isCovered,
    isLocked: view.isLoaded && view.domain == null,
    isTesting: test.isRunning,
    lamps: test.lamps.map(lookOfLamp),
    strip: isCovered ? null : test.hasReport ? testStatus(test.lamps) : isSlow ? slowText() : steps && !test.isRunning ? stepsStatus(steps) : null,
  }
}
