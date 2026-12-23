import { useEffect } from 'react'
import { tokens } from '../design/design.ts'

/** Takes the picture of the dark room from `index.html` away. Its endless animation costs power also under the room. */
export function useNightPicture(isCovered: boolean) {
  useEffect(() => {
    if (!isCovered) return
    const timer = setTimeout(() => {
      for (const night of document.querySelectorAll<SVGElement>('.night')) night.style.display = 'none'
    }, tokens['motion.light'])
    return () => {
      clearTimeout(timer)
    }
  }, [isCovered])
}
