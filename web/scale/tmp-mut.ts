import { webkit } from '@playwright/test'
import { prepare } from './silent.ts'
import { open, rest, someBook } from './room.ts'
const b = await webkit.launch(); const c = await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, baseURL: process.argv[2]! }); await prepare(c)
const p = await c.newPage(); await open(p); await rest(p); const { x, y } = await someBook(p)
await p.evaluate(() => { const w = window as any; w.m = []; addEventListener('click', () => { let k = 0; const f = () => { k++; if (k < 12) requestAnimationFrame(f) }; requestAnimationFrame(f); new MutationObserver((l) => { for (const r of l) w.m.push([k, r.type, (r.target as Element).className || (r.target as Element).nodeName, r.attributeName, r.attributeName ? (r.target as Element).getAttribute(r.attributeName) : r.addedNodes.length]) }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true }); for (const t of ['focusin', 'focusout']) addEventListener(t, (e) => w.m.push([k, t, (e.target as Element).className]), true) }, { once: true, capture: true }) })
await p.mouse.click(x, y); await p.waitForSelector('.page[data-ready=true]'); await rest(p)
for (const l of (await p.evaluate(() => (window as any).m)).slice(0, 45)) console.log(JSON.stringify(l).slice(0, 200))
await b.close()
