/* global process, window, console */
// Draws the sketches without a window: SKETCH_PORT=5430 node sketches/shoot.mjs OUT_DIR [scene…]
import { writeFileSync } from 'node:fs'
import { launch, prepare } from '../scale/silent.ts'

const [out = '.', ...names] = process.argv.slice(2)
const browser = await launch('chromium')
const context = await prepare(await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 }))
for (const name of names) {
  const page = await context.newPage()
  page.on('pageerror', (error) => { console.log(name, 'ERROR', error.message) })
  page.on('console', (message) => { if (message.type() === 'error') console.log(name, message.text().slice(0, 600)) })
  await page.goto(`http://127.0.0.1:${process.env.SKETCH_PORT ?? 5430}/sketches/index.html?scene=${name}`)
  await page.waitForFunction(() => Reflect.get(window, 'ready') === true, null, { timeout: 120_000 }).catch(() => { console.log(name, 'not ready') })
  const sheet = await page.evaluate(() => { const r = window.document.querySelector('canvas').getBoundingClientRect(); return { x: 0, y: 0, width: Math.min(1600, Math.ceil(r.width)), height: Math.floor(r.height) } })
  writeFileSync(`${out}/${name.replace(/^\d\//, '')}.png`, await page.screenshot({ fullPage: true, clip: sheet }))
  console.log(name, JSON.stringify(await page.evaluate(() => Reflect.get(window, 'info'))))
  await page.close()
}
await browser.close()
