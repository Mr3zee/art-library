import { chromium } from '@playwright/test'
import { prepare } from './silent.ts'
import { installLoadRecorder } from './loadRecorder.ts'
const [url = '', top = '60'] = process.argv.slice(2)
const b = await chromium.launch({ channel: 'chromium', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] }); const c = await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 }); await prepare(c); await c.addInitScript(installLoadRecorder, 0)
const p = await c.newPage(); const cdp = await c.newCDPSession(p); await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 }); await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 500 })
await cdp.send('Profiler.start'); await p.goto(url + '/?books=2000'); await p.waitForFunction(() => 'room' in window && !document.getElementById('first'), undefined, { timeout: 60000 })
const { profile } = await cdp.send('Profiler.stop'); console.log(JSON.stringify(await p.evaluate(() => { const r = (window as any).loadRecording(); return { blocks: r.blocks, marks: r.marks, lift: r.lift } })))
const N = new Map(profile.nodes.map((n) => [n.id, n])); const parent = new Map<number, number>(); for (const n of profile.nodes) for (const ch of n.children ?? []) parent.set(ch, n.id)
// the longest run without idle
let q = profile.startTime, run = 0, s = q; let best = [0, 0]; const at: number[] = []
profile.samples!.forEach((id, i) => { q += profile.timeDeltas![i]!; at.push(q); if (N.get(id)!.callFrame.functionName === '(idle)') { if (q - s > best[1]! - best[0]!) best = [s, q]; s = q; run = 0 } })
void run; const total = new Map<string, number>()
profile.samples!.forEach((id, i) => { if (at[i]! < best[0]! || at[i]! > best[1]!) return; const seen = new Set<string>(); for (let n: number | undefined = id; n; n = parent.get(n)) { const f = N.get(n)!.callFrame; const k = `${f.functionName || '(anon)'}:${f.url.split('/').pop()!.split('-')[0]}:${f.lineNumber}`; if (!seen.has(k)) total.set(k, (total.get(k) ?? 0) + profile.timeDeltas![i]! / 1000); seen.add(k) } })
console.log('longest', ((best[1]! - best[0]!) / 1000).toFixed(0)); console.log([...total].sort((a, z) => z[1] - a[1]).slice(0, Number(top)).map(([k, v]) => `${v.toFixed(0).padStart(6)} ${k}`).join('\n'))
await b.close()
