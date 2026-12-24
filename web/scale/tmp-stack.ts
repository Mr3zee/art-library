import { firefox } from '@playwright/test'
import { prepare } from './silent.ts'
const b = await firefox.launch({ headless: false }); const c = await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 }); await prepare(c)
const p = await c.newPage()
await p.addInitScript(() => {
  const log: string[] = []
  ;(window as unknown as { log: string[] }).log = log
  const proto = WebGL2RenderingContext.prototype
  for (const name of ['linkProgram', 'getProgramInfoLog', 'fenceSync'] as const) {
    const old = proto[name] as (...a: unknown[]) => unknown
    ;(proto as unknown as Record<string, unknown>)[name] = function (this: unknown, ...a: unknown[]) {
      const at = performance.now(); const r = old.apply(this, a)
      log.push(`${Math.round(at)} ${name} +${Math.round(performance.now() - at)} ` + (new Error().stack ?? '').split('\n').slice(1, 9).map((l) => l.replace(/@.*?:(\d+:\d+)$/, '@$1').slice(-30)).join(' < '))
      return r
    }
  }
})
await p.goto(process.argv[2] + '/?books=2000'); await p.waitForFunction(() => 'room' in window && !document.getElementById('first'), undefined, { timeout: 120000 })
console.log((await p.evaluate(() => (window as unknown as { log: string[] }).log)).slice(0, Number(process.argv[3] ?? 40)).join('\n'))
await b.close()
