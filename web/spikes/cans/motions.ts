// The frames of the motions, books and cans in turns. Usage: node spikes/cans/motions.ts 1920x1080@1 COPIES SLOW ROUNDS VARIANT...
import { MOTIONS } from '../../scale/motions.ts'
import { installRecorder, percentile, record, type FrameRecord } from '../../scale/recorder.ts'
import { rest } from '../../scale/room.ts'
import { launch } from '../../scale/silent.ts'
import { load, openVariant, refuseInQuietWindow } from './pages.ts'

const [, , size = '1920x1080@1', copies = '1', slow = '1', rounds = '2', ...variants] = process.argv
const WANTED = (process.env['ONLY'] ?? 'lever,scroll,tidy up,book out,book back,lamp off,lamp on').split(',')
refuseInQuietWindow()
const browser = await launch('chromium')
const pages = []
for (const variant of variants) {
  const page = await openVariant(browser, variant, { size, copies: Number(copies), slow: Number(slow), count: true })
  await installRecorder(page, { hasTimer: true })
  pages.push(page)
}
const start = load()
const turns = new Map<string, { card: number; frame: number }[]>()
const all = new Map<string, { frames: FrameRecord[]; graphics: number[]; load: string }>()
for (let round = 0; round < Number(rounds); round++) {
  for (const motion of MOTIONS.filter(({ name }) => WANTED.includes(name))) {
    for (const [index, variant] of variants.entries()) {
      const page = pages[index]
      if (!page) continue
      await page.bringToFront()
      // Its usual preparation closes the note, which isn't open here, so it would close the book.
      if (motion.name !== 'book back') await motion.prepare?.(page)
      const { frames, graphics } = await record(page, () => motion.start(page), rest)
      const key = `${motion.name} | ${variant}`
      const known = all.get(key)
      const times = frames.flatMap(({ interval }) => interval ?? [])
      turns.set(key, [...(turns.get(key) ?? []), { card: percentile(graphics, 0.5), frame: times.reduce((sum, time) => sum + time, 0) / Math.max(1, times.length) }])
      all.set(key, { frames: [...(known?.frames ?? []), ...frames], graphics: [...(known?.graphics ?? []), ...graphics], load: load() })
    }
  }
  // The lever is at its last shelf after some rounds.
  for (const page of pages) await page.evaluate(() => { window.room.engine.travels.bookcase.goTo(0) }).then(() => rest(page))
}
console.log(`${size}, graphics copies ${copies}, scripts ${slow} times slower, ${rounds} rounds, ${start} to ${load()}`)
console.log('motion | variant | frames | median | p95 | p99 | worst | over 34 ms | script median | p95 | worst | card median | p95 | draws | triangles | texture KB | buffer KB | programs | load')
for (const [key, { frames, graphics, load }] of all) {
  const times = frames.flatMap(({ interval }) => interval ?? [])
  const scripts = frames.map(({ script }) => script)
  const cells = [times.length, ...[0.5, 0.95, 0.99].map((share) => percentile(times, share).toFixed(1)), Math.max(0, ...times).toFixed(1), times.filter((time) => time > 34).length,
    percentile(scripts, 0.5).toFixed(1), percentile(scripts, 0.95).toFixed(1), Math.max(0, ...scripts).toFixed(1), percentile(graphics, 0.5).toFixed(1), percentile(graphics, 0.95).toFixed(1),
    ...(['drawCalls', 'triangles'] as const).map((name) => Math.max(...frames.map((frame) => frame[name]))), ...(['textureBytes', 'bufferBytes'] as const).map((name) => (Math.max(...frames.map((frame) => frame[name])) / 1024).toFixed(0)),
    frames.reduce((sum, { programs }) => sum + programs, 0), load]
  console.log(`${key} | ${cells.join(' | ')}`)
}
console.log('motion | variant | card median for each turn | mean frame for each turn | times the first variant: card | frame')
for (const [key, own] of turns) {
  const base = turns.get(`${key.split(' | ')[0] ?? ''} | ${variants[0] ?? ''}`) ?? []
  const cell = (kind: 'card' | 'frame') => { const ratios = own.map((turn, index) => turn[kind] / (base[index]?.[kind] ?? 1)); return ratios.map((each) => each.toFixed(2)).join(' ') + (Math.max(...ratios) / Math.min(...ratios) > 1.15 ? ' DROPPED' : '') }
  console.log(`${key} | ${own.map(({ card }) => card.toFixed(1)).join(' ')} | ${own.map(({ frame }) => frame.toFixed(1)).join(' ')} | ${cell('card')} | ${cell('frame')}`)
}
await browser.close()
