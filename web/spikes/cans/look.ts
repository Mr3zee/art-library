// A picture of a variant. Usage: node spikes/cans/look.ts VARIANT 1150x650@2 FILE.png [x,y,width,height]
import { rest } from '../../scale/room.ts'
import { launch } from '../../scale/silent.ts'
import { openVariant, refuseInQuietWindow } from './pages.ts'

const [, , variant = 'cans', size = '1150x650@2', path = '', part] = process.argv
refuseInQuietWindow()
const browser = await launch('chromium')
const page = await openVariant(browser, variant, { size })
await page.mouse.move(3, 3)
await rest(page)
const [x = 0, y = 0, width = 0, height = 0] = (part ?? '').split(',').map(Number)
await page.screenshot({ path, ...(part ? { clip: { x, y, width, height } } : {}) })
console.log(path, await page.evaluate(() => {
  const { books, stats, openings } = window.room
  const seen = books.filter(({ area, top, bottom }) => bottom > openings[area].top && top < openings[area].bottom)
  return { inView: { bookcase: seen.filter(({ area }) => area === 'bookcase').length, cart: seen.filter(({ area }) => area === 'cart').length }, near: books.length, ...stats }
}))
await browser.close()
