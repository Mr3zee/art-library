import { webkit } from '@playwright/test'
import { prepare } from './silent.ts'
import { open, rest, someBook } from './room.ts'
const [url = '', css = ''] = process.argv.slice(2)
const b = await webkit.launch(); const c = await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, baseURL: url }); await prepare(c)
const p = await c.newPage(); await open(p); if (css) await p.addStyleTag({ content: css }); await rest(p)
for (let i = 0; i < 2; i++) {
  await p.mouse.move(3, 3); await p.waitForTimeout(1500)
  const { x, y } = await someBook(p, 'bookcase', i)
  await p.evaluate(() => { const w = window as any; w.log = []; let l = performance.now(); w.go = true; const f = () => { const n = performance.now(); w.log.push(Math.round(n - l)); l = n; if (w.go && w.log.length < 400) requestAnimationFrame(f) }; addEventListener('click', () => { l = performance.now(); requestAnimationFrame(f) }, { once: true, capture: true }) })
  await p.mouse.click(x, y); await p.waitForSelector('.page[data-ready=true]', { state: 'attached' }); await rest(p)
  console.log(i, JSON.stringify(await p.evaluate(() => { (window as any).go = false; return (window as any).log.map((v: number, k: number) => [k, v]).filter(([, v]: number[]) => v! > 22) })))
  await p.keyboard.press('Escape'); await rest(p)
}
await b.close()
