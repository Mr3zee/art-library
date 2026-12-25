import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { ViewModel } from 'art-library-client'

type View<Model> = Model extends ViewModel<infer V> ? V : never

/**
 * Creates a Kotlin view model for the lifetime of the component and renders the component again after
 * each change of the state. After React hides and shows the component again, the view model is a new
 * one, and its state is lost.
 */
export function useViewModel<Model extends ViewModel<unknown>>(
  create: () => Model,
): [View<Model>, Model] {
  const [model, setModel] = useState(create)
  const pendingClose = useRef<ReturnType<typeof setTimeout>>(undefined)

  useEffect(() => {
    clearTimeout(pendingClose.current)
    return () => {
      // React StrictMode runs the cleanup and then the effect again with the same view model.
      pendingClose.current = setTimeout(() => {
        model.close()
        // A hidden component can come back, and a closed view model can't start again.
        setModel(create)
      })
    }
  }, [model, create])

  return [useView(model), model]
}

/** Renders the component again after each change of a view model that something else owns. */
export function useView<Model extends ViewModel<unknown>>(model: Model): View<Model> {
  const subscribe = useCallback((onChange: () => void) => model.subscribe(onChange), [model])
  return useSyncExternalStore(subscribe, () => model.getSnapshot() as View<Model>)
}
