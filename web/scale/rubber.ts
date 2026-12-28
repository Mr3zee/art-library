import { expect, type Locator, type Page } from '@playwright/test'

/** The most frames of the way of the rubber to its work, and of the work itself. */
const FRAMES = 240

/**
 * Holds the clock, does the press that calls the rubber, and stops at the first frame in which the rubber lies over the middle of a thing. A test then
 * presses there, and starts the clock again with `goOn`.
 *
 * @returns the middle of the thing on the window
 */
export async function stopRubberOver(page: Page, target: Locator, call: () => Promise<void>): Promise<{ x: number; y: number }> {
  await page.evaluate(() => { window.holdClock?.(true) })
  await call()
  const at = await target.evaluate(async (element, frames) => {
    const { rubber } = window.room.engine
    for (let frame = 0; frame < frames; frame++) {
      await window.stepClock?.()
      if (!rubber.group.visible) continue
      const { left, top, width, height } = element.getBoundingClientRect()
      const [x, y] = [left + width / 2, top + height / 2]
      const outline = (Reflect.get(rubber, 'outline') as () => { x: number; y: number }[]).call(rubber)
      const isBelow = outline.every((from, index) => {
        const to = outline[(index + 1) % outline.length] ?? from
        return (to.x - from.x) * (y - from.y) - (to.y - from.y) * (x - from.x) > 0
      })
      if (isBelow) return { x, y }
    }
    return null
  }, FRAMES)
  expect(at, 'the rubber lies over the thing').not.toBeNull()
  return at ?? { x: 0, y: 0 }
}

export const goOn = (page: Page) => page.evaluate(() => { window.holdClock?.(false) })
