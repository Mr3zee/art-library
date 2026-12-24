import { firefox } from '@playwright/test'
import { prepare } from './silent.ts'
const b = await firefox.launch(); const c = await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 }); await prepare(c)
const p = await c.newPage(); await p.goto(process.argv[2] + '/?books=2000'); await p.waitForFunction(() => 'room' in window && !document.getElementById('first'), undefined, { timeout: 120000 })
const keys = await p.evaluate(() => (window.room.engine.renderer.info.programs ?? []).map((x) => ({ key: x.cacheKey, used: x.usedTimes, type: (x as unknown as { type: string }).type })))
const depth = keys.filter((k) => k.type === 'MeshDepthMaterial'); const split = depth.map((d) => d.key.split(','))
console.log('programs', keys.length, 'depth', depth.length)
for (const [i, k] of split.entries()) console.log(depth[i]!.used, k.map((v, j) => (split.some((o) => o[j] !== v) ? `${j}:${v.slice(0, 40).replace(/\s+/g, ' ')}` : '')).filter(Boolean).join(' '))
await b.close()
