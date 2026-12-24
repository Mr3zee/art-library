import { useSyncExternalStore } from 'react'
import type { Engine } from './Engine.ts'

/** The papers have the inks of the night. It changes while the light changes. */
export function useNight(engine: Engine | null): boolean {
  return useSyncExternalStore(engine?.objects.lamp.listen ?? nothing, () => engine?.objects.lamp.isNight ?? false)
}

const nothing = () => () => undefined
