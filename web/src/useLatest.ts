import { useEffect, useState } from 'react'

type Handlers = Record<string, (...args: never[]) => void>

/** Returns functions that never change and call the last version of the handlers. So `memo` works. */
export function useLatest<T extends Handlers>(handlers: T): T {
  const [store] = useState(() => createStore(handlers))
  useEffect(() => {
    store.update(handlers)
  })
  return store.stable
}

function createStore<T extends Handlers>(handlers: T) {
  let latest = handlers
  const stable = Object.fromEntries(
    Object.keys(handlers).map((name) => [
      name,
      (...args: never[]) => {
        latest[name]?.(...args)
      },
    ]),
  ) as T
  return {
    stable,
    update: (next: T) => {
      latest = next
    },
  }
}
