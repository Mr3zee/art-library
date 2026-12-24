import { firefox } from '@playwright/test'
import { prepare } from './silent.ts'
const b = await firefox.launch(); const c = await b.newContext({ viewport: { width: 1150, height: 650 } }); await prepare(c)
const p = await c.newPage(); await p.goto(process.argv[2] + '/?books=2000'); await p.waitForFunction(() => 'room' in window && !document.getElementById('first'), undefined, { timeout: 120000 })
console.log(await p.evaluate(() => window.room.stats)); await b.close()
