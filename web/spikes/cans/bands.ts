// The time to paint the bands and to cut the posters, with slow scripts. Usage: node spikes/cans/bands.ts 1920x1080@1 SLOW VARIANT...
import { percentile } from '../../scale/recorder.ts'
import { launch } from '../../scale/silent.ts'
import { load, openVariant, refuseInQuietWindow } from './pages.ts'

const [, , size = '1920x1080@1', slow = '6', ...variants] = process.argv
refuseInQuietWindow()
const browser = await launch('chromium')
console.log(`${size}, scripts ${slow} times slower, ${load()}`)
for (const variant of variants) {
  const page = await openVariant(browser, variant, { size, slow: Number(slow) })
  const result = await page.evaluate(() => {
    const { atlas, renderer } = window.room.engine
    const gl = renderer.getContext()
    const pixel = new Uint8Array(4)
    const wait = () => { gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel) }
    const rounds = [0, 1, 2, 3].map(() => {
      atlas.repaint()
      wait()
      const start = performance.now()
      const parts: number[] = []
      while (atlas.hasWork) {
        const begin = performance.now()
        atlas.paint(0.0167)
        parts.push(performance.now() - begin)
      }
      wait()
      return { time: performance.now() - start, parts }
    })
    return { rounds, texts: atlas.books.length, size: atlas.size, bytes: window.room.stats.textBytes }
  })
  // The first round finds the lines too.
  for (const [index, { time, parts }] of result.rounds.entries()) {
    console.log(`${variant} | round ${String(index + 1)} | ${String(result.texts)} texts | ${time.toFixed(0)} ms | ${(time / result.texts).toFixed(2)} ms for one | parts ${String(parts.length)}, median ${percentile(parts, 0.5).toFixed(1)}, p95 ${percentile(parts, 0.95).toFixed(1)}, worst ${Math.max(...parts).toFixed(1)} ms`)
  }
  console.log(`  atlas ${String(result.size.width)}x${String(result.size.height)}, ${(result.bytes / 1e6).toFixed(1)} MB with its small versions`)
  await page.context().close()
}

// Real posters come as files. Three ways to get a part of them into the desk canvas of the atlas.
const page = await openVariant(browser, 'cans', { size, slow: Number(slow) })
const posters = await page.evaluate(async () => {
  const [width, height, count] = [342, 513, 40]
  const random = (seed: number) => { const value = Math.sin(seed * 127.1) * 43758.5453; return value - Math.floor(value) }
  const files: { whole: Blob; part: Blob }[] = []
  for (let index = 0; index < count; index++) {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) continue
    // As much detail as a photo has.
    for (let shape = 0; shape < 900; shape++) {
      context.fillStyle = `hsl(${String(random(index * 31 + shape) * 360)} 45% ${String(15 + random(shape * 7 + index) * 60)}% / 0.6)`
      context.beginPath()
      context.arc(random(shape * 3 + index) * width, random(shape * 5 + index * 11) * height, 4 + random(shape + index * 5) * 46, 0, 7)
      context.fill()
    }
    const part = document.createElement('canvas')
    part.width = 64
    part.height = 140
    part.getContext('2d')?.drawImage(canvas, 100, 60, 130, 284, 0, 0, 64, 140)
    const blobOf = (from: HTMLCanvasElement) => new Promise<Blob>((resolve, reject) => { from.toBlob((blob) => { if (blob) resolve(blob); else reject(new Error('No file.')) }, 'image/jpeg', 0.82) })
    files.push({ whole: await blobOf(canvas), part: await blobOf(part) })
  }
  const desk = document.createElement('canvas')
  desk.width = 1024
  desk.height = 520
  const context = desk.getContext('2d', { willReadFrequently: true })
  if (!context) return []
  /** @returns for one poster: the time until all are there, the longest stop of the page, and the time of the script */
  const measure = async (name: string, run: (file: { whole: Blob; part: Blob }, x: number) => Promise<number>) => {
    let longest = 0
    let isDone = false
    let last = performance.now()
    const channel = new MessageChannel()
    channel.port1.onmessage = () => { const now = performance.now(); longest = Math.max(longest, now - last); last = now; if (!isDone) channel.port2.postMessage(0) }
    channel.port2.postMessage(0)
    const start = performance.now()
    let script = 0
    for (const [index, file] of files.entries()) script += await run(file, (index % 20) * 48)
    context.getImageData(0, 0, 1, 1)
    isDone = true
    return { name, all: (performance.now() - start) / files.length, longest, script: script / files.length }
  }
  const draw = (image: CanvasImageSource, x: number, from: readonly [number, number, number, number]) => { const start = performance.now(); context.drawImage(image, ...from, x, 0, 44, 100); context.getImageData(x, 0, 1, 1); return performance.now() - start }
  const results = [
    await measure('the page decodes the whole file and draws a part', async ({ whole }, x) => {
      const image = new Image()
      image.src = URL.createObjectURL(whole)
      await image.decode()
      const time = draw(image, x, [100, 60, 130, 284])
      URL.revokeObjectURL(image.src)
      return time
    }),
    await measure('createImageBitmap cuts and scales the whole file', async ({ whole }, x) => {
      const image = await createImageBitmap(whole, 100, 60, 130, 284, { resizeWidth: 44, resizeHeight: 100 })
      const time = draw(image, x, [0, 0, 44, 100])
      image.close()
      return time
    }),
    await measure('the server cuts the part, the page gets 64x140 pixels', async ({ part }, x) => {
      const image = await createImageBitmap(part)
      const time = draw(image, x, [0, 0, 64, 140])
      image.close()
      return time
    }),
  ]
  const mean = (kind: 'whole' | 'part') => files.reduce((sum, file) => sum + file[kind].size, 0) / files.length / 1024
  return [...results.map(({ name, all, longest, script }) => `${name}: ${all.toFixed(1)} ms for one, ${script.toFixed(1)} ms of it draw, longest stop ${longest.toFixed(1)} ms`), `file: whole ${mean('whole').toFixed(0)} KB, part ${mean('part').toFixed(1)} KB`]
})
for (const line of posters) console.log(line)
console.log(load())
await browser.close()
