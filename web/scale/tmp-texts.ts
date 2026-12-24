import { prepare } from './silent.ts'
import { chromium } from '@playwright/test'
import { open, rest, someBook } from './room.ts'
for (const url of process.argv.slice(2)) {
  const b = await chromium.launch({ channel: 'chromium', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] })
  const c = await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, baseURL: url }); await prepare(c)
  const p = await c.newPage(); await open(p); await rest(p)
  await p.evaluate(() => { const { atlas } = window.room.engine as unknown as { atlas: Record<string, (...a: unknown[]) => unknown>; field: Record<string, (...a: unknown[]) => unknown> }; const log: string[] = []; (window as unknown as { log: string[] }).log = log; for (const [n, o] of [['prepare', atlas], ['request', atlas], ['repaint', atlas]] as const) { const old = o[n]!.bind(o); o[n] = (...a: unknown[]) => { const r = old(...a); log.push(`${n} -> ${String(r)} ${a.map((x) => Array.isArray(x) ? x.length : typeof x === 'number' ? Math.round(x * 100) / 100 : '?').join(',')} | ${(new Error().stack ?? '').split('\n').slice(2, 6).map((l) => l.trim().split(' ')[1]).join('<')}`); return r } } })
  const painted = () => p.evaluate(() => window.room.stats.texts)
  console.log(url, 'start', await painted())
  for (let i = 0; i < 2; i++) { const { x, y } = await someBook(p, 'bookcase', i); await p.mouse.click(x, y); await p.waitForSelector('.page[data-ready=true]'); await rest(p); console.log('open', await painted()); await p.keyboard.press('Escape'); await rest(p); console.log('back', await painted()) }
  console.log((await p.evaluate(() => (window as unknown as { log: string[] }).log)).join('\n'))
  await b.close()
}
