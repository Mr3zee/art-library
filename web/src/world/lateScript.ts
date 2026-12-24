import { useSyncExternalStore } from 'react'

type State<T> = { phase: 'none' | 'loading' | 'failed' } | { phase: 'ready'; module: T }

/** A part of the room with its own script. The first view doesn't need it, so the browser loads it after the shutter is gone. */
export interface LateScript<T> {
  /** Starts the load. During a load and after it, this does nothing. After a failure, it tries again. */
  load: () => void
  read: () => State<T>
  subscribe: (onChange: () => void) => () => void
}

export function createLateScript<T>(start: () => Promise<T>): LateScript<T> {
  let state: State<T> = { phase: 'none' }
  const listeners = new Set<() => void>()
  const change = (next: State<T>) => {
    state = next
    for (const listener of listeners) listener()
  }
  return {
    load: () => {
      if (state.phase === 'loading' || state.phase === 'ready') return
      change({ phase: 'loading' })
      start().then(
        (module) => { change({ phase: 'ready', module }) },
        () => { change({ phase: 'failed' }) },
      )
    },
    read: () => state,
    subscribe: (onChange) => {
      listeners.add(onChange)
      return () => {
        listeners.delete(onChange)
      }
    },
  }
}

export const useLateScript = <T>({ subscribe, read }: LateScript<T>) => useSyncExternalStore(subscribe, read)
