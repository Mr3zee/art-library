import { firefox } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { prepare } from './silent.ts'
import { press, rest, someBook } from './room.ts'
// tmp-look.ts URL DIR: pictures at rest: lamp on, off, open book, desk, drawer of the desk
const [, , url = '', dir = ''] = process.argv; mkdirSync(dir, { recursive: true })
const b = await firefox.launch({ headless: false }); const c = await b.newContext({ viewport: { width: 1150, height: 650 }, deviceScaleFactor: 2 }); await prepare(c)
const p = await c.newPage(); await p.goto(url + '/?books=2000'); await p.waitForFunction(() => 'room' in window && !document.getElementById('first'), undefined, { timeout: 120000 }); await p.evaluate(() => document.fonts.ready); await rest(p)
const shot = async (n: string) => { await p.mouse.move(2, 2); await rest(p); const s = await p.evaluate(() => { window.room.engine.renderNow(); return document.querySelector('canvas')!.toDataURL('image/png') }); writeFileSync(`${dir}/${n}.png`, Buffer.from(s.split(',')[1]!, 'base64')) }
await shot('lamp'); await press(p, 'lamp'); await shot('night'); await press(p, 'lamp'); await rest(p)
const { x, y } = await someBook(p); await p.mouse.click(x, y); await p.locator('.page[data-ready=true]').waitFor(); await shot('book')
await p.locator('.page').getByRole('button', { name: /private note/i }).first().click(); await shot('note'); await p.keyboard.press('Escape'); await rest(p)
for (let i = 0; i < 3 && (await p.locator('.page').count()) > 0; i++) { await p.keyboard.press('Escape'); await rest(p) }
await press(p, 'drawer-2'); await shot('drawer'); await press(p, 'drawer-2'); await rest(p)
await press(p, 'desk-call'); await shot('desk'); await press(p, 'lamp').catch(() => 0); await shot('desk-night')
await b.close()
