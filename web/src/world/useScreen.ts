import { useEffect, useState, useSyncExternalStore } from 'react'

export interface Screen {
  /** The size of the window in CSS pixels. */
  width: number
  height: number
  /** The number of device pixels for one CSS pixel. */
  ratio: number
}

const read = (): Screen => ({
  width: Math.max(1, window.innerWidth),
  height: Math.max(1, window.innerHeight),
  ratio: window.devicePixelRatio,
})

let current: Screen | null = null

function getSnapshot(): Screen {
  current ??= read()
  return current
}

function subscribe(onChange: () => void) {
  const update = () => {
    const next = read()
    const last = getSnapshot()
    if (next.width === last.width && next.height === last.height && next.ratio === last.ratio) return
    current = next
    onChange()
  }
  // A window that goes to another screen can keep its size in CSS pixels, so `resize` isn't enough. The query is about
  // one exact ratio, and each change needs a new one.
  let query: MediaQueryList | null = null
  const onRatio = () => {
    query?.removeEventListener('change', onRatio)
    query = window.matchMedia(`(resolution: ${String(window.devicePixelRatio)}dppx)`)
    query.addEventListener('change', onRatio)
    update()
  }
  onRatio()
  // Chrome doesn't report each change of the ratio. The next use of the window finds the rest.
  const events = ['resize', 'focus', 'pointermove'] as const
  for (const event of events) window.addEventListener(event, update)
  const observer = new ResizeObserver(update)
  try {
    observer.observe(document.documentElement, { box: 'device-pixel-content-box' })
  } catch {
    // Safari doesn't know the size in device pixels. The query is enough there.
  }
  return () => {
    query?.removeEventListener('change', onRatio)
    for (const event of events) window.removeEventListener(event, update)
    observer.disconnect()
  }
}

export function useScreen(): Screen {
  return useSyncExternalStore(subscribe, getSnapshot)
}

const RATIO_REST_MS = 250

/** The pixel density after it stops changing. The texts are drawn for it, so a zoom in steps doesn't draw them each time. */
export function useSettledRatio(ratio: number): number {
  const [settled, setSettled] = useState(ratio)
  useEffect(() => {
    const timer = setTimeout(() => {
      setSettled(ratio)
    }, RATIO_REST_MS)
    return () => {
      clearTimeout(timer)
    }
  }, [ratio])
  return settled
}
