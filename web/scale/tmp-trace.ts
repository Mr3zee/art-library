import { prepare } from './silent.ts'
import { chromium } from '@playwright/test'
import { MOTIONS } from './motions.ts'
import { open, rest } from './room.ts'
const [url = '', only = 'book out'] = process.argv.slice(2)
const b = await chromium.launch({ channel: 'chromium', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] }); const c = await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, baseURL: url }); await prepare(c)
const p = await c.newPage(); await open(p)
const cdp = await c.newCDPSession(p); await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 }); await rest(p)
for (const m of MOTIONS.slice(0, 7)) {
  await m.prepare?.(p); await p.waitForTimeout(1200)
  if (only !== 'all' && m.name !== only) { await m.start(p); await rest(p); continue }
  const events: { name: string; ts: number; dur?: number; ph: string; args: Record<string, never>; cat: string }[] = []
  const on = (e: { value: unknown[] }) => { events.push(...(e.value as typeof events)) }
  cdp.on('Tracing.dataCollected', on)
  await cdp.send('Tracing.start', { transferMode: 'ReportEvents', traceConfig: { includedCategories: ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'blink.user_timing'] } } as never)
  await m.start(p); await rest(p)
  const done = new Promise((r) => cdp.once('Tracing.tracingComplete', r)); await cdp.send('Tracing.end'); await done; cdp.off('Tracing.dataCollected', on)
  events.sort((a, z) => a.ts - z.ts)
  const input = events.find((e) => e.name === 'EventDispatch' && ['mousedown', 'pointerdown', 'keydown', 'wheel'].includes((e.args as unknown as { data: { type: string } }).data.type))!
  console.log(`== ${m.name}`)
  for (const e of events) if (e.ts >= input.ts && e.ts < input.ts + 260_000 && (e.dur ?? 0) > 1500 && !/RunTask|ThreadController|v8\.|GPUTask|Rasterize|ImageDecode/.test(e.name)) console.log(`${((e.ts - input.ts) / 1000).toFixed(1).padStart(7)} +${((e.dur ?? 0) / 1000).toFixed(1)} ${e.name} ${JSON.stringify(e.args).slice(0, 170)}`)
}
await b.close()
