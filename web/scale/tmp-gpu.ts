import { chromium, firefox } from '@playwright/test'
import { loadavg } from 'node:os'
import { CARD_ARGS } from '../scripts/browserArgs.ts'
import { prepare } from './silent.ts'
import { rest } from './room.ts'
const urls = process.argv.slice(3); const name = process.argv[2]
const b = name === 'firefox' ? await firefox.launch({ headless: false }) : await chromium.launch({ args: CARD_ARGS, channel: 'chromium' })
const pages = []; for (const url of urls) { const c = await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 }); await prepare(c); const p = await c.newPage(); await p.goto(url + '/?books=2000'); await p.waitForFunction(() => 'room' in window && !document.getElementById('first')); await rest(p); pages.push(p) }
const all = urls.map(() => [] as number[])
for (let r = 0; r < 12; r++) for (const [i, p] of pages.entries()) all[i]!.push(await p.evaluate(() => { const { engine } = window.room; const gl = engine.renderer.getContext(); const px = new Uint8Array(4); const go = (n: number) => { const t = performance.now(); for (let k = 0; k < n; k++) { engine.objects.lamp.changeShadows(); engine.renderer.shadowMap.needsUpdate = true; engine.renderNow() } gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); return (performance.now() - t) / n }; go(10); return go(30) }))
console.log(name, all.map((a, i) => `${urls[i]} min ${Math.min(...a).toFixed(2)} median ${a.sort((x, y) => x - y)[6]!.toFixed(2)}`).join(' | '), 'load', loadavg()[0]!.toFixed(1)); await b.close()
