import { useLayoutEffect, useState } from 'react'

type Handlers = Record<string, (...args: never[]) => unknown>

/** Returns functions that never change and call the last version of the handlers. So `memo` works. */
export function useLatest<T extends Handlers>(handlers: T): T {
  const [store] = useState(() => createStore(handlers))
  // The effects of the children run before the ones of this component, and they can call a handler.
  useLayoutEffect(() => {
    store.update(handlers)
  })
  return store.stable
}

function createStore<T extends Handlers>(handlers: T) {
  let latest = handlers
  const stable = Object.fromEntries(
    Object.keys(handlers).map((name) => [
      name,
      (...args: never[]) => latest[name]?.(...args),
    ]),
  ) as T
  return {
    stable,
    update: (next: T) => {
      latest = next
    },
  }
}
