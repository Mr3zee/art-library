import { chromium } from '@playwright/test'
import { SOFTWARE_ARGS, SOFTWARE_DENSITY } from '../scripts/browserArgs.ts'
import type {} from './room.ts'
import { silence } from './silent.ts'

const FRAMES = 12
const MAX_WAIT_MS = 120_000

/**
 * Measures the time of one frame of a motion with 2,000 books on a computer without a graphics card. The time limits of the
 * tests depend on it, see `playwright.config.ts`. On the command line: `node scale/speed.ts <address of the room>` prints it.
 *
 * @returns the median in milliseconds
 */
async function measureFrame(url: string): Promise<number> {
  const browser = await chromium.launch({ args: SOFTWARE_ARGS })
  try {
    const page = await browser.newPage({ viewport: { width: 1150, height: 650 }, deviceScaleFactor: SOFTWARE_DENSITY })
    page.setDefaultTimeout(MAX_WAIT_MS)
    await page.addInitScript(silence)
    await page.route(/^https?:\/\/(?!localhost|127\.0\.0\.1)/, (route) => route.abort())
    await page.goto(`${url}/?books=2000`)
    // Behind the shutter, a motion ends in a few frames.
    await page.waitForFunction(() => !document.getElementById('first') && 'room' in window && window.room.books.length > 0 && window.room.isSettled)
    return await page.evaluate(async (count) => {
      const { room } = window
      room.engine.travels.bookcase.stepBy(2)
      const times: number[] = []
      let last = performance.now()
      for (let frames = room.frames; times.length < count; ) {
        await new Promise((resolve) => requestAnimationFrame(resolve))
        if (room.frames === frames) {
          if (!room.isMoving && times.length > 0) break
          continue
        }
        frames = room.frames
        const now = performance.now()
        times.push(now - last)
        last = now
      }
      return times.sort((a, b) => a - b)[times.length >> 1] ?? 0
    }, FRAMES)
  } finally {
    await browser.close()
  }
}

console.log(Math.round(await measureFrame(process.argv[2] ?? '')))
