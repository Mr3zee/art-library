/* global process, window, console */
// Draws the sketches without a window: node sketches/shoot.mjs OUT_DIR [scene…]
import { writeFileSync } from 'node:fs'
import { launch, prepare } from '../scale/silent.ts'

const [out = '.', ...names] = process.argv.slice(2)
const browser = await launch('chromium')
const context = await prepare(await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 }))
for (const name of names) {
  const page = await context.newPage()
  page.on('pageerror', (error) => { console.log(name, 'ERROR', error.message) })
  page.on('console', (message) => { if (message.type() === 'error') console.log(name, message.text().slice(0, 600)) })
  await page.goto(`http://127.0.0.1:5430/sketches/index.html?scene=${name}`)
  await page.waitForFunction(() => Reflect.get(window, 'ready') === true, null, { timeout: 45_000 }).catch(() => { console.log(name, 'not ready') })
  writeFileSync(`${out}/${name}.png`, await page.screenshot())
  console.log(name, JSON.stringify(await page.evaluate(() => Reflect.get(window, 'info'))))
  await page.close()
}
await browser.close()
