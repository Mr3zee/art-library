import { firefox } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { prepare } from './silent.ts'
const S = process.env['LOAD_PROFILES'] ?? '/tmp'
const c = await firefox.launchPersistentContext(mkdtempSync(`${S}/jobs-`), { headless: false, viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 }); await prepare(c)
const p = await c.newPage()
await p.addInitScript((salt) => {
  const log: unknown[] = []; (window as unknown as { log: unknown[] }).log = log
  const proto = WebGL2RenderingContext.prototype as unknown as Record<string, (...a: unknown[]) => unknown>
  let names: string[] = []; const marks = new Map<unknown, { names: string[]; at: number }>()
  const src = new Map<unknown, string>()
  const wrap = (n: string, f: (old: (...a: unknown[]) => unknown, self: unknown, a: unknown[]) => unknown) => { const old = proto[n]!; proto[n] = function (this: unknown, ...a: unknown[]) { return f(old, this, a) } }
  wrap('shaderSource', (o, s, a) => { const t = String(a[1]); src.set(a[0], t); const isF = /gl_FragColor|out\s+(?:highp |mediump )?vec4\s+\w+;/.test(t) && !t.includes('gl_Position'); const out = t.replace(/void main\s*\(\s*(?:void)?\s*\)\s*\{/, (x) => `${x} ${isF ? `if (gl_FragCoord.x < -${salt}.0) discard;` : ''}`).replace(/(gl_Position\s*=[^;]*;)/, isF ? '$1' : `$1 gl_Position.x += position.x > ${1e9 + salt * 1000}.0 ? 1.0 : 0.0;`); return o.call(s, a[0], out) })
  const att = new Map<unknown, string[]>()
  wrap('attachShader', (o, s, a) => { att.set(a[0], [...(att.get(a[0]) ?? []), src.get(a[1])!]); return o.call(s, ...a) })
  wrap('linkProgram', (o, s, a) => { const [v, f] = att.get(a[0])!; const t = /#define SHADER_NAME (\w+)/.exec(f!)?.[1]; const d = [...new Set([...f!.matchAll(/^#define (USE_\w+|IS_\w+)/gm)].map((m) => m[1]))].filter((x) => !/COLOR_|SHADOWMAP|ENVMAP$/.test(x!)); names.push(`${t} v${v!.length} f${f!.length} ${d.join(' ')} | ${[...f!.matchAll(/uniform \w+ (u[A-Z]\w+)/g)].map((m) => m[1]).slice(0, 6).join(',')}`); return o.call(s, ...a) })
  wrap('fenceSync', (o, s, a) => { const m = o.call(s, ...a); marks.set(m, { names, at: performance.now() }); names = []; return m })
  wrap('getSyncParameter', (o, s, a) => { const r = o.call(s, ...a); const m = marks.get(a[0]); if (r === 37145 && m) { log.push([Math.round(m.at), Math.round(performance.now()), m.names]); marks.delete(a[0]) } return r })
}, Math.floor(Math.random() * 1e6))
await p.goto(process.argv[2] + '/?books=2000'); await p.waitForFunction(() => 'room' in window && !document.getElementById('first'), undefined, { timeout: 120000 })
let last = 0
for (const [at, done, names] of (await p.evaluate(() => (window as unknown as { log: [number, number, string[]][] }).log))) { console.log(String(done - Math.max(at, last)).padStart(5), at, done, names.join(' && ').slice(0, 260)); last = done }
await c.close()
