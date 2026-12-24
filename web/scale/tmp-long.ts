import { chromium } from '@playwright/test'
import { prepare } from './silent.ts'
import { installRecorder, record, countCommits } from './recorder.ts'
import { MOTIONS } from './motions.ts'
import { open, rest } from './room.ts'
const TIMED = ['lever', 'scroll', 'tidy up', 'book out', 'book back', 'drag a book', 'lamp off', 'desk away']
const b = await chromium.launch({ channel: 'chromium', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] }); const c = await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, baseURL: process.argv[2]! }); await prepare(c)
const p = await c.newPage(); const cdp = await c.newCDPSession(p); await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 }); await p.addInitScript(countCommits)
await open(p); await installRecorder(p); let n = 0, long = 0; const all: number[] = []
for (const m of MOTIONS) { await m.prepare?.(p); const { frames, inputDelay } = await record(p, () => m.start(p), rest); if (!TIMED.includes(m.name)) continue
  const v = frames.map((f, i) => [i, Math.round(f.interval ?? 0), Math.round(frames[i - 1]?.script ?? 0), Math.round((frames[i - 1]?.textureBytes ?? 0) / 1024), f.commits, f.ratio]); n += v.length; const l = v.filter((f) => f[1]! > 34); long += l.length; all.push(...v.map((f) => f[1]!))
  console.log(m.name.padEnd(12), 'delay', inputDelay?.toFixed(0), 'frames', v.length, 'long', l.length, JSON.stringify(l.slice(0, 10))) }
all.sort((x, y) => x - y); console.log('frames', n, 'over 34 ms', long, 'p99', all[Math.floor(all.length * 0.99)]); await b.close()
