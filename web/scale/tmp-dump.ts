import { firefox } from '@playwright/test'
import { writeFileSync } from 'node:fs'
import { prepare } from '/Users/Alexander.Sysoev/Desktop/AlexFolder/github/art-library/.worktrees/perf2-first-visit/web/scale/silent.ts'
const b = await firefox.launch({ headless: false }); const c = await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 }); await prepare(c)
await c.addInitScript(() => {
  const p = WebGL2RenderingContext.prototype; const src = new Map(); const out: unknown[] = []
  const s = p.shaderSource; p.shaderSource = function (sh, t) { src.set(sh, t); s.call(this, sh, t) }
  const l = p.linkProgram; p.linkProgram = function (pr) { const attr = {}; out.push({ s: (this.getAttachedShaders(pr) ?? []).map((x) => src.get(x)), attr }); l.call(this, pr) }
  Object.assign(window, { dumped: out })
})
const g = await c.newPage(); await g.goto(process.argv[2] + '/?books=2000'); await g.waitForFunction(() => 'room' in window && !document.getElementById('first'), undefined, { timeout: 120000 })
const r = await g.evaluate(() => { const gl = document.createElement('canvas').getContext('webgl2')!; const progs = (window as any).room.engine.renderer.info.programs.map((p: any) => ({ name: p.name, key: p.cacheKey.replace(/^.*?(?=customVertex|$)/s, '').slice(-300), used: p.usedTimes, type: p.type })); return { dumped: (window as any).dumped, progs, ext: gl.getSupportedExtensions(), v: gl.getParameter(gl.VERSION), r: gl.getParameter(gl.RENDERER) } })
writeFileSync(process.argv[3]!, JSON.stringify(r)); console.log(r.v, r.r, r.ext?.filter((e) => /parallel|debug|timer/i.test(e)), r.dumped.length); await b.close()
