import { useEffect, useState } from 'react'

/**
 * Tells when the second frame after a new `key` starts. The first frame shows the start of the motion, so the answer to a press doesn't wait
 * for the large elements that come with it.
 *
 * @param key `null` when nothing is there
 */
export function useSecondFrame(key: string | null): boolean {
  const [reached, setReached] = useState<string | null>(null)
  useEffect(() => {
    if (key === null) return
    let request = requestAnimationFrame(() => {
      request = requestAnimationFrame(() => {
        setReached(key)
      })
    })
    return () => {
      cancelAnimationFrame(request)
      setReached(null)
    }
  }, [key])
  return key !== null && reached === key
}
