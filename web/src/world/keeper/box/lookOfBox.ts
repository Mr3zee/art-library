import type { SignalBoxControls } from './useSignalBox.ts'
import { lookOfLamp, slowText, testStatus } from './boxWords.ts'
import type { BoxLook } from './boxLook.ts'

/** What the 3D box shows. */
export function lookOfBox({ view, mode, offered, isStripOpen, isCovered, isSlow }: Pick<SignalBoxControls, 'view' | 'mode' | 'offered' | 'isStripOpen' | 'isCovered' | 'isSlow'>): BoxLook {
  const { test } = view
  return {
    mode, offered, isStripOpen, isCovered,
    isLocked: view.isLoaded && view.domain == null,
    isTesting: test.isRunning,
    lamps: test.lamps.map(lookOfLamp),
    strip: test.hasReport ? testStatus(test.lamps) : isSlow ? slowText() : null,
  }
}
