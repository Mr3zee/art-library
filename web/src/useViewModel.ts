import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { ViewModel } from 'art-library-client'

type View<Model> = Model extends ViewModel<infer V> ? V : never

/**
 * Creates a Kotlin view model for the lifetime of the component and renders the component again after
 * each change of the state.
 */
export function useViewModel<Model extends ViewModel<unknown>>(
  create: () => Model,
): [View<Model>, Model] {
  const [model] = useState(create)
  const pendingClose = useRef<ReturnType<typeof setTimeout>>(undefined)

  useEffect(() => {
    clearTimeout(pendingClose.current)
    return () => {
      // React StrictMode runs the cleanup and then the effect again with the same view model.
      pendingClose.current = setTimeout(() => {
        model.close()
      })
    }
  }, [model])

  const subscribe = useCallback((onChange: () => void) => model.subscribe(onChange), [model])
  const view = useSyncExternalStore(subscribe, () => model.getSnapshot() as View<Model>)
  return [view, model]
}
