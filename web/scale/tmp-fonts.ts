import { prepare } from './silent.ts'
import { chromium, firefox } from '@playwright/test'
import { MOTIONS } from './motions.ts'
import { rest } from './room.ts'
const url = process.argv[2]!
for (const t of [chromium, firefox]) {
  const b = await t.launch(); const c = await b.newContext({ viewport: { width: 1440, height: 900 }, baseURL: url }); await prepare(c)
  const p = await c.newPage()
  await p.addInitScript(() => { const log: string[] = []; (window as unknown as { log: string[] }).log = log; document.fonts.addEventListener('loadingdone', (e) => { log.push((e as FontFaceSetLoadEvent).fontfaces.map((f) => `${f.family} ${f.style} ${f.weight} ${f.unicodeRange.slice(0, 40)}`).join(' ; ')) }) })
  await p.goto('/?books=2000'); await p.waitForFunction(() => 'room' in window && !document.getElementById('first')); await rest(p)
  const read = () => p.evaluate(() => (window as unknown as { log: string[] }).log.splice(0))
  console.log('load', await read())
  for (const m of MOTIONS.slice(0, 8)) { await m.prepare?.(p); await m.start(p); await rest(p); const l = await read(); if (l.length) console.log(m.name, l) }
  await b.close()
}
