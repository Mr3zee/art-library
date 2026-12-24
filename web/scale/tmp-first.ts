import { prepare } from './silent.ts'
import { chromium, firefox, webkit } from '@playwright/test'
import { installRecorder, record } from './recorder.ts'
import { MOTIONS } from './motions.ts'
import { open, rest, someBook } from './room.ts'
const [url = '', name = 'chromium', rate = '4', top = '40'] = process.argv.slice(2)
const b = name === 'firefox' ? await firefox.launch({ headless: false }) : name === 'webkit' ? await webkit.launch() : await chromium.launch({ channel: 'chromium', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] })
const c = await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, baseURL: url }); await prepare(c)
const p = await c.newPage(); await open(p)
const cdp = name === 'chromium' ? await c.newCDPSession(p) : null
if (cdp) { await cdp.send('Emulation.setCPUThrottlingRate', { rate: Number(rate) }); await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 200 }) }
await rest(p); await installRecorder(p)
const out = MOTIONS.find((m) => m.name === 'book out')!
const totals: Map<string, number>[] = []
for (let i = 0; i < 2; i++) {
  await p.mouse.move(3, 3); await p.waitForTimeout(1500)
  await cdp?.send('Profiler.start')
  const r = await record(p, () => i === 0 ? out.start(p) : (async () => { const { x, y } = await someBook(p, 'bookcase', i); await p.mouse.click(x, y); await p.waitForSelector('.page[data-ready=true]') })(), rest)
  const total = new Map<string, number>()
  if (cdp) { const { profile } = await cdp.send('Profiler.stop'); const nodes = new Map(profile.nodes.map((n) => [n.id, n])); const parent = new Map<number, number>(); for (const n of profile.nodes) for (const ch of n.children ?? []) parent.set(ch, n.id)
    profile.samples!.forEach((id, k) => { const seen = new Set<string>(); for (let n: number | undefined = id; n; n = parent.get(n)) { const f = nodes.get(n)!.callFrame; const key = `${f.functionName || '(anon)'}:${f.url.split('/').pop()!.split('-')[0]}:${f.lineNumber}`; if (!seen.has(key)) total.set(key, (total.get(key) ?? 0) + profile.timeDeltas![k]! / 1000); seen.add(key) } }) }
  totals.push(total)
  const long = r.frames.map((f, k) => [k, Math.round(f.interval ?? 0), Math.round(f.script), Math.round(f.textureBytes / 1024), Math.round(f.bufferBytes / 1024), f.commits, f.programs]).filter((f) => f[1]! > 20 || f[2]! > 15)
  console.log(`book ${i + 1}: delay ${r.inputDelay?.toFixed(0)} frames ${r.frames.length} long [index, interval, script, texKB, bufKB, commits, programs]: ${JSON.stringify(long)}`)
  await p.keyboard.press('Escape'); await rest(p)
}
if (cdp) console.log([...totals[0]!].map(([k, v]) => [k, v, totals[1]!.get(k) ?? 0] as const).sort((a, z) => z[1] - a[1]).filter(([k]) => !k.includes('(idle)')).slice(0, Number(top)).map(([k, v, w]) => `${v.toFixed(1).padStart(8)} ${w.toFixed(1).padStart(8)} ${k}`).join('\n'))
await b.close()
