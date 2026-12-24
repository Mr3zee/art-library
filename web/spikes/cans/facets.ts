// How many pixels differ from a can with 360 sides, or from the variant REFERENCE. Usage: [REFERENCE=cans] node spikes/cans/facets.ts 1150x650@2 VARIANT...
import { launch } from '../../scale/silent.ts'
import { openVariant, refuseInQuietWindow } from './pages.ts'

const [, , size = '1150x650@2', ...variants] = process.argv
refuseInQuietWindow()
const browser = await launch('chromium')
const pictureOf = async (variant: string) => {
  const page = await openVariant(browser, variant, { size })
  const text = await page.evaluate(() => {
    const { engine } = window.room
    const gl = engine.renderer.getContext()
    engine.objects.lamp.changeShadows()
    engine.renderer.shadowMap.needsUpdate = true
    engine.renderNow()
    const data = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4)
    gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, data)
    let result = ''
    for (let at = 0; at < data.length; at += 0x8000) result += String.fromCharCode(...data.subarray(at, at + 0x8000))
    return btoa(result)
  })
  await page.context().close()
  return Buffer.from(text, 'base64')
}
console.log(`${size}: values from 0 to 255 that differ from ${process.env['REFERENCE'] ?? 'the same options with 360 sides'}`)
const references = new Map<string, Buffer>()
for (const variant of variants) {
  const name = process.env['REFERENCE'] ?? `${variant.replace(/&(front|back)=\d+/g, '')}&front=180&back=180`
  const whole = references.get(name) ?? await pictureOf(name)
  references.set(name, whole)
  const picture = await pictureOf(variant)
  let [over8, over24, most] = [0, 0, 0]
  for (let at = 0; at < whole.length; at += 4) {
    const change = Math.max(...[0, 1, 2].map((channel) => Math.abs((whole[at + channel] ?? 0) - (picture[at + channel] ?? 0))))
    if (change > 8) over8++
    if (change > 24) over24++
    most = Math.max(most, change)
  }
  console.log(`${variant} | pixels over 8: ${String(over8)} | over 24: ${String(over24)} | most: ${String(most)} | of ${String(whole.length / 4)}`)
}
await browser.close()
