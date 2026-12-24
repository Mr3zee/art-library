import { firefox } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { prepare } from './silent.ts'
const { dumped } = JSON.parse(readFileSync(process.argv[2]!, 'utf8')) as { dumped: { s: string[] }[] }
const b = await firefox.launch({ headless: false }); const c = await b.newContext(); await prepare(c)
const p = await c.newPage(); await p.goto('about:blank')
console.log(await p.evaluate(async ({ programs, salt }) => {
  const gl = document.createElement('canvas').getContext('webgl2')!
  const salted = (s: string) => { const f = !s.includes('gl_Position'); return s.replace(/void main\s*\(\s*(?:void)?\s*\)\s*\{/, (m) => m + (f ? ` if (gl_FragCoord.x < -${salt}.0) discard;` : '')) }
  let block = 0, raf = 0, frames = 0, last = performance.now(), lastR = last, on = true
  const tick = () => { const n = performance.now(); block = Math.max(block, n - last); last = n; if (on) setTimeout(tick, 0) }; tick()
  const r = () => { const n = performance.now(); raf = Math.max(raf, n - lastR); lastR = n; frames++; if (on) requestAnimationFrame(r) }; requestAnimationFrame(r)
  await new Promise((r) => setTimeout(r, 300)); block = raf = frames = 0
  const t0 = performance.now(); const all: WebGLProgram[] = []; const syncs: number[] = []
  for (const s of programs) {
    const pr = gl.createProgram(); for (const src of s) { const sh = gl.createShader(src.includes('gl_Position') ? gl.VERTEX_SHADER : gl.FRAGMENT_SHADER)!; gl.shaderSource(sh, salted(src)); gl.compileShader(sh); gl.attachShader(pr, sh) } gl.linkProgram(pr); all.push(pr)
    const f = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)!; gl.flush()
    while (gl.getSyncParameter(f, gl.SYNC_STATUS) !== gl.SIGNALED) await new Promise((r) => setTimeout(r, 4))
    syncs.push(Math.round(performance.now() - t0))
  }
  const t1 = performance.now(); for (const pr of all) gl.getProgramParameter(pr, gl.LINK_STATUS); const t2 = performance.now(); on = false
  return JSON.stringify({ fenced: t1 - t0, questions: t2 - t1, block, raf, frames, syncs })
}, { programs: dumped.slice(23, 43).map((d) => d.s), salt: 1 + Math.floor(Math.random() * 1e6) }))
await b.close()
