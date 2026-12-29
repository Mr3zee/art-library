import type { Page } from '@playwright/test'
import { logDifference, MOST_DIFFERENT, MOST_VALUES } from './room.ts'

interface Difference {
  frame: number
  count: number
  most: number
  place: { left: number; bottom: number; right: number; top: number }
}

/**
 * Compares each frame that the room draws, or only some of them.
 *
 * @param hasLateShadows the shadows come only in each third frame, as on a computer without a graphics card. It compares only these frames
 */
export const compareFrames = (page: Page, every = 1, hasLateShadows = false) =>
  page.evaluate(({ every, hasLateShadows }) => {
    const { engine } = window.room
    const log = { frames: 0, checked: 0, differences: [] as Difference[] }
    Object.assign(window, { comparison: log })
    if (hasLateShadows) Object.assign(engine, { shadowEvery: 3 })
    const draw = engine.draw.bind(engine)
    engine.draw = () => {
      draw()
      // The next room goes to the graphics card, and the canvas keeps the picture of the old one until the way starts. So this is no frame.
      if (Reflect.get(engine, 'isSending')) return
      if (++log.frames % every !== 0 || (hasLateShadows && engine.picture.keepsShadows)) return
      log.checked++
      const { count, most, place } = engine.comparePicture()
      if (count > 0) log.differences.push({ frame: log.frames, count, most, place })
    }
  }, { every, hasLateShadows })

/** The frames since the last call that show something old. */
export const result = async (page: Page) => {
  const found = await page.evaluate(() => {
    const log = Reflect.get(window, 'comparison') as { frames: number; checked: number; differences: Difference[] }
    const { checked, differences } = log
    Object.assign(log, { frames: 0, checked: 0, differences: [] })
    return { checked, differences }
  })
  logDifference({ count: Math.max(0, ...found.differences.map(({ count }) => count)), most: Math.max(0, ...found.differences.map(({ most }) => most)) })
  return found
}

export const tooLarge = ({ count, most }: Difference) => most > MOST_DIFFERENT || count > MOST_VALUES
