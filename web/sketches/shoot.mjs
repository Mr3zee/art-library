/* global process, window, console */
// Draws the sketches without a window: SKETCH_PORT=5430 node sketches/shoot.mjs OUT_DIR [scene…]
import { writeFileSync } from 'node:fs'
import { chromium } from '@playwright/test'
import { CARD_ARGS } from '../scripts/browserArgs.ts'
import { prepare } from '../scale/silent.ts'

const [out = '.', ...names] = process.argv.slice(2)
const browser = await chromium.launch({ headless: true, channel: 'chromium', args: CARD_ARGS })
const context = await prepare(await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 }))
for (const name of names) {
  const page = await context.newPage()
  page.on('pageerror', (error) => { console.log(name, 'ERROR', error.message) })
  page.on('console', (message) => { if (message.type() === 'error') console.log(name, message.text().slice(0, 600)) })
  await page.goto(`http://127.0.0.1:${process.env.SKETCH_PORT ?? 5430}/sketches/index.html?scene=${name}`)
  await page.waitForFunction(() => Reflect.get(window, 'ready') === true, null, { timeout: 120_000 }).catch(() => { console.log(name, 'not ready') })
  writeFileSync(`${out}/${name.replace('2/', '')}.png`, await page.screenshot({ fullPage: true }))
  console.log(name, JSON.stringify(await page.evaluate(() => Reflect.get(window, 'info'))))
  await page.close()
}
await browser.close()
