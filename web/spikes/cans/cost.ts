// The time of one full frame of each variant, in turns. Usage: node spikes/cans/cost.ts 1920x1080@1 COPIES ROUNDS VARIANT...
import { launch } from '../../scale/silent.ts'
import { load, openVariant, refuseInQuietWindow } from './pages.ts'

const [, , size = '1920x1080@1', copies = '1', rounds = '8', ...variants] = process.argv
refuseInQuietWindow()
const browser = await launch('chromium')
const start = load()
const pages = []
for (const variant of variants) pages.push(await openVariant(browser, variant, { size, copies: Number(copies) }))
const all = variants.map((): { plain: number[]; shadows: number[] } => ({ plain: [], shadows: [] }))
const FRAMES = Number(copies) > 1 ? 4 : 24
for (let round = 0; round < Number(rounds); round++) {
  for (const index of round % 2 ? [...variants.keys()].reverse() : [...variants.keys()]) {
    const time = await pages[index]?.evaluate((count) => {
      const { engine } = window.room
      const { renderer } = engine
      const gl = renderer.getContext()
      const pixel = new Uint8Array(4)
      const draw = (count: number, hasShadows: boolean) => {
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
        const start = performance.now()
        for (let frame = 0; frame < count; frame++) {
          if (hasShadows) {
            engine.objects.lamp.changeShadows()
            renderer.shadowMap.needsUpdate = true
          }
          engine.renderNow()
        }
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
        return (performance.now() - start) / count
      }
      draw(2, true)
      return [draw(count, false), draw(count, true)]
    }, FRAMES)
    all[index]?.plain.push(time?.[0] ?? 0)
    all[index]?.shadows.push(time?.[1] ?? 0)
  }
}
/** Two turns, each with a half of the rounds. A comparison counts only when both agree. */
const medianOf = (values: number[]) => values.toSorted((a, b) => a - b)[values.length >> 1] ?? 0
const ratioOf = (index: number, kind: 'plain' | 'shadows') => {
  const half = Number(rounds) >> 1
  const [first, second] = [[0, half], [half, Number(rounds)]].map(([from, to]) => medianOf(all[index]?.[kind].slice(from, to) ?? []) / medianOf(all[0]?.[kind].slice(from, to) ?? [])) as [number, number]
  return `${first.toFixed(2)} ${second.toFixed(2)}${Math.abs(first / second - 1) > 0.15 ? ' DROPPED' : ''}`
}
console.log(`${size}, graphics copies ${copies}, ${rounds} rounds, ${start} to ${load()}`)
console.log(['variant', 'least', 'median', 'least with shadows', 'median with shadows', `times ${variants[0] ?? ''}, turn 1 and 2`, 'the same with shadows', 'draws', 'triangles', 'programs', 'textures', 'text MB'].join(' | '))
for (const [index, variant] of variants.entries()) {
  const cell = (values: number[]) => { const sorted = values.toSorted((a, b) => a - b); return `${(sorted[0] ?? 0).toFixed(2)} | ${(sorted[sorted.length >> 1] ?? 0).toFixed(2)}` }
  const stats = await pages[index]?.evaluate(() => ({ ...window.room.stats, programs: window.room.engine.renderer.info.programs?.length ?? 0 }))
  console.log(`${variant} | ${cell(all[index]?.plain ?? [])} | ${cell(all[index]?.shadows ?? [])} | ${ratioOf(index, 'plain')} | ${ratioOf(index, 'shadows')} | ${[stats?.drawCalls, stats?.triangles, stats?.programs, stats?.textures, ((stats?.textBytes ?? 0) / 1e6).toFixed(1)].join(' | ')}`)
}
await browser.close()
