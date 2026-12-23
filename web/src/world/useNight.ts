import { useSyncExternalStore } from 'react'
import type { Engine } from './Engine.ts'

/** The papers have the inks of the night. It changes in the dark moment between the two lights. */
export function useNight(engine: Engine | null): boolean {
  return useSyncExternalStore(engine?.objects.lamp.listen ?? nothing, () => engine?.objects.lamp.isNight ?? false)
}

const nothing = () => () => undefined
