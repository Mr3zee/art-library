import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { ViewModel } from 'art-library-client'

type View<Model> = Model extends ViewModel<infer V> ? V : never

/**
 * Creates a Kotlin view model for the lifetime of the component and renders the component again after
 * each change of the state. After React hides and shows the component again, the view model is a new
 * one, and its state is lost.
 *
 * @param room another value closes the view model, and the component gets the one of this room
 */
export function useViewModel<Model extends ViewModel<unknown>>(create: (room: string) => Model, room = ''): [View<Model>, Model] {
  const [held, setHeld] = useState(() => ({ room, model: create(room) }))
  const pendingClose = useRef<{ model: Model; timer: ReturnType<typeof setTimeout> }>(undefined)
  if (held.room !== room) setHeld({ room, model: create(room) })
  const { model } = held

  useEffect(() => {
    // React StrictMode runs the cleanup and then the effect again with the same view model.
    if (pendingClose.current?.model === model) clearTimeout(pendingClose.current.timer)
    return () => {
      const timer = setTimeout(() => {
        model.close()
        // A hidden component can come back, and a closed view model can't start again.
        setHeld((now) => (now.model === model ? { room: now.room, model: create(now.room) } : now))
      })
      pendingClose.current = { model, timer }
    }
  }, [model, create])

  return [useView(model), model]
}

/** Renders the component again after each change of a view model that something else owns. */
export function useView<Model extends ViewModel<unknown>>(model: Model): View<Model> {
  const subscribe = useCallback((onChange: () => void) => model.subscribe(onChange), [model])
  return useSyncExternalStore(subscribe, () => model.getSnapshot() as View<Model>)
}
