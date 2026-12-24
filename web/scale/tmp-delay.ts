import { prepare } from './silent.ts'
import { chromium } from '@playwright/test'
import { installRecorder, record } from './recorder.ts'
import { MOTIONS } from './motions.ts'
import { open, rest } from './room.ts'
const [url = '', runs = '3', only = '', prof = ''] = process.argv.slice(2)
const names = ['lever', 'scroll', 'tidy up', 'book out', 'note out', 'note in', 'write a line']
const all = new Map<string, string[]>()
for (let run = 0; run < Number(runs); run++) {
  const b = await chromium.launch({ channel: 'chromium', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] }); const c = await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, baseURL: url }); await prepare(c)
  const p = await c.newPage()
  const cdp = await c.newCDPSession(p); if (process.env['EARLY']) await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
  await open(p)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 }); await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 200 })
  await rest(p); await installRecorder(p)
  await p.evaluate(() => {
    const w = window as unknown as { io: number[] }
    w.io = []
    function inputMark() { const end = performance.now() + 1.2; while (performance.now() < end) { /* a mark in the profile */ } }
    for (const type of ['pointerdown', 'keydown', 'wheel', 'click']) window.addEventListener(type, (e) => { const t = performance.now(); if (w.io.length === 0) inputMark(); w.io.push(e.timeStamp, t) }, { capture: true, passive: true })
  })
  for (const m of MOTIONS.slice(0, Number(process.env['N'] ?? 7))) {
    await m.prepare?.(p)
    await p.waitForTimeout(Number(process.env['WAIT'] ?? 1200))
    const isProf = prof !== '' && m.name === only
    let now = 0
    await p.evaluate(() => { (window as unknown as { io: number[] }).io.length = 0 })
    if (isProf) { await cdp.send('Profiler.start'); now = await p.evaluate(() => performance.now()) }
    const r = await record(p, () => m.start(p), rest)
    const io = await p.evaluate(() => (window as unknown as { io: number[] }).io)
    if (isProf) {
      const { profile } = await cdp.send('Profiler.stop')
      void now; let from = 0, to = 0; { let q = profile.startTime; const mark = profile.nodes.find((n) => n.callFrame.functionName === 'inputMark')?.id; for (const [i, id] of profile.samples!.entries()) { q += profile.timeDeltas![i]!; if (id === mark) { from = q; break } } } from -= (io[1]! - io[0]!) * 1000; to = from + (r.inputDelay ?? 0) * 1000
      { let q = profile.startTime; const by = new Map<number, Map<string, number>>(); const N = new Map(profile.nodes.map((n) => [n.id, n])); profile.samples!.forEach((id, i) => { q += profile.timeDeltas![i]!; const k = Math.floor((q - profile.startTime) / 10000); const f = N.get(id)!.callFrame.functionName || '(anon)'; const m = by.get(k) ?? new Map<string, number>(); m.set(f, (m.get(f) ?? 0) + profile.timeDeltas![i]! / 1000); by.set(k, m) }); if ((io[1]! - io[0]!) > 60) for (const [k, m] of [...by].slice(0, 45)) console.log('T', k * 10, [...m].sort((a, z) => z[1] - a[1]).slice(0, 4).map(([f, v]) => `${f} ${v.toFixed(1)}`).join(', ')) }
      const nodes = new Map(profile.nodes.map((n) => [n.id, n])); const parent = new Map<number, number>(); for (const n of profile.nodes) for (const ch of n.children ?? []) parent.set(ch, n.id)
      const total = new Map<string, number>(); let t = profile.startTime
      profile.samples!.forEach((id, i) => { t += profile.timeDeltas![i]!; if (t < from || t > to) return; const seen = new Set<string>(); for (let n: number | undefined = id; n; n = parent.get(n)) { const f = nodes.get(n)!.callFrame; const k = `${f.functionName || '(anon)'}:${f.url.split('/').pop()!.split('-')[0]}:${f.lineNumber}`; if (!seen.has(k)) total.set(k, (total.get(k) ?? 0) + profile.timeDeltas![i]! / 1000); seen.add(k) } })
      console.log(`== ${m.name} delay ${r.inputDelay?.toFixed(0)}`); console.log([...total].sort((a, z) => z[1] - a[1]).slice(0, Number(prof)).map(([k, v]) => `${v.toFixed(1).padStart(7)} ${k}`).join('\n'))
    }
    if (names.includes(m.name)) (all.get(m.name) ?? all.set(m.name, []).get(m.name)!).push(`${(r.inputDelay ?? 0).toFixed(0)}(${(io[1]! - io[0]!).toFixed(0)})`)
  }
  await b.close()
}
for (const [n, v] of all) console.log(n.padEnd(14), v.join(' '))
