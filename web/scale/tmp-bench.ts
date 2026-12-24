import { firefox, webkit, chromium } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { loadavg } from 'node:os'
import { prepare } from './silent.ts'
// tmp-bench.ts SOURCES.json browser mode(each|all) [filter regexp on index list]
const [, , file = '', name = 'firefox', mode = 'each', list = ''] = process.argv
const { dumped } = JSON.parse(readFileSync(file, 'utf8')) as { dumped: { s: string[] }[] }
const wanted = list ? list.split(',').map(Number) : dumped.map((_, i) => i)
const b = await { firefox, webkit, chromium }[name as 'firefox']!.launch({ headless: false }); const c = await b.newContext(); await prepare(c)
const p = await c.newPage(); await p.goto('about:blank')
const out = await p.evaluate(async ({ programs, mode, salt }) => {
  const gl = document.createElement('canvas').getContext('webgl2')!
  gl.getExtension('EXT_color_buffer_float'); gl.getExtension('EXT_color_buffer_half_float')
  const salted = (s: string) => { const f = !s.includes('gl_Position'); return s.replace(/void main\s*\(\s*(?:void)?\s*\)\s*\{/, (m) => m + (f ? ` if (gl_FragCoord.x < -${salt}.0) discard;` : '')).replace(/(gl_Position\s*=[^;]*;)/, f ? '$1' : `$1 gl_Position.x += float(gl_VertexID) > ${salt + 1e7}.0 ? 1.0 : 0.0;`) }
  // three.js adds the first line itself, and the source is complete.
  const make = (s: string[]) => { const pr = gl.createProgram(); for (const src of s) { const sh = gl.createShader(src.includes('gl_Position') ? gl.VERTEX_SHADER : gl.FRAGMENT_SHADER)!; gl.shaderSource(sh, salted(src)); gl.compileShader(sh); gl.attachShader(pr, sh) } gl.linkProgram(pr); return pr }
  const wait = (pr: WebGLProgram) => gl.getProgramParameter(pr, gl.LINK_STATUS) as boolean

  const px = new Uint8Array(4)
  const draw = (pr: WebGLProgram) => {
    gl.useProgram(pr); const n = gl.getProgramParameter(pr, gl.ACTIVE_UNIFORMS) as number; const units = new Map<number, number>()
    for (let i = 0; i < n; i++) { const u = gl.getActiveUniform(pr, i)!; if (![gl.SAMPLER_2D, gl.SAMPLER_CUBE, gl.SAMPLER_2D_SHADOW, 0x8dc5, gl.INT_SAMPLER_2D, gl.SAMPLER_2D_ARRAY, gl.SAMPLER_3D].includes(u.type)) continue; if (!units.has(u.type)) units.set(u.type, units.size); for (let k = 0; k < u.size; k++) gl.uniform1i(gl.getUniformLocation(pr, u.name.replace('[0]', `[${k}]`)), units.get(u.type)!) }
    gl.drawArrays(gl.TRIANGLES, 0, 3); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); return gl.getError()
  }
  draw(make(['#version 300 es\nvoid main() { gl_Position = vec4(0.0); }', '#version 300 es\nprecision highp float; out vec4 c; void main() { c = vec4(1.0); }']))
  const t0 = performance.now(); const rows: number[][] = []
  if (mode === 'each') for (const s of programs) { let t = performance.now(); const pr = make(s); const ok = wait(pr); const a = performance.now() - t; t = performance.now(); const e = ok ? draw(pr) : -1; rows.push([a, performance.now() - t, e]); await new Promise((r) => setTimeout(r, 0)) }
  else { const all = programs.map(make); for (const pr of all) { const t = performance.now(); wait(pr); rows.push([performance.now() - t]) } const t = performance.now(); for (const pr of all) draw(pr); rows.push([-1, performance.now() - t]) }
  return { rows, total: performance.now() - t0, renderer: gl.getParameter(gl.RENDERER), parallel: !!gl.getExtension('KHR_parallel_shader_compile') }
}, { programs: wanted.map((i) => dumped[i]!.s), mode, salt: 1 + Math.floor(Math.random() * 1e6) })
console.log(name, mode, 'total', out.total.toFixed(0), 'parallel', out.parallel, out.renderer, 'load', loadavg()[0]?.toFixed(1))
if (mode === 'each') console.log(out.rows.map(([a, d, e], i) => `${wanted[i]}: ${a!.toFixed(0)}+${d!.toFixed(0)}${e ? ' e' + e : ''}`).join('  '), '\nsum', out.rows.reduce((s, [a]) => s + a!, 0).toFixed(0), '+', out.rows.reduce((s, [, d]) => s + d!, 0).toFixed(0))
else console.log(out.rows.map((r) => r.map((x) => x.toFixed(0)).join('/')).join(' '))
await b.close()
