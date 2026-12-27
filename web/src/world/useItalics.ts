import { useEffect } from 'react'
import { bringItalics } from '../design/letters.ts'
import { useLatest } from '../useLatest.ts'
import type { Engine } from './Engine.ts'

/** The italic letters load with the first open book. When they come after the picture of the page, the page gets another picture. */
export function useItalics(engine: Engine | null, text: string, paint: () => void) {
  const latest = useLatest({ paint })
  useEffect(() => {
    let isGone = false
    void bringItalics(text)?.then(() => {
      if (!isGone && engine?.pulled.hasInk) latest.paint()
    })
    return () => { isGone = true }
  }, [engine, text, latest])
}
