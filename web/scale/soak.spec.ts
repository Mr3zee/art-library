import { IS_FULL, objectOf, open, rest, test } from './room.ts'

/**
 * A stress test of the book motions: random actions of the user, with the collision check on. It prints each contact
 * with `SOAK` and doesn't fail on one, so read its output. Run it with `SCALE_FULL=1 pnpm test:quick soak`.
 */
test.skip(!IS_FULL, 'A long stress test that runs only with SCALE_FULL=1.')
for (const books of [2000, 0]) for (const seed of [1, 2, 3]) test(`soak ${String(books)} ${String(seed)}`, async ({ page }) => {
  test.setTimeout(400_000)
  await open(page, books)
  let s = seed * 7919; const r = () => (s = (s * 48271) % 2147483647) / 2147483647
  const at = async () => page.evaluate((q) => { const b = window.room.books.filter((e) => e.mode === 'shelf' && !e.isAway && e.top > 0 && e.bottom < innerHeight && e.left > 4 && e.right < innerWidth - 4); const f = b[Math.floor(q * b.length)]; return f ? { x: (f.left + f.right) / 2, y: (f.top + f.bottom) / 2 } : null }, r())
  for (let round = 0; round < 12; round++) {
    const trail: string[] = []
    await page.evaluate(() => { window.room.watchCollisions() })
    for (let i = 0; i < 4; i++) {
      const k = r(); const from = await at(); if (!from) continue
      const go = async (to: { x: number; y: number }) => { await page.mouse.move(from.x, from.y); await page.mouse.down(); await page.mouse.move(from.x + 8, from.y + 2, { steps: 2 }); await page.mouse.move(to.x, to.y, { steps: 3 + Math.floor(r() * 10) }); await page.waitForTimeout(r() * 400); await page.mouse.up() }
      if (k < 0.45) { const to = await at(); if (to) { if (r() < 0.3) await page.evaluate(() => { window.room.failNextChange() }); trail.push('move'); await go(to) } }
      else if (k < 0.65) { const c = await objectOf(page, 'crate'); trail.push('give'); await go({ x: c.x, y: c.y - 60 }) }
      else if (k < 0.75) { trail.push('crate'); const c = await objectOf(page, 'crate'); await page.mouse.click(c.x, c.y) }
      else if (k < 0.88) { trail.push('open'); await page.mouse.click(from.x, from.y); await page.waitForTimeout(r() * 1500); await page.keyboard.press('Escape'); await page.waitForTimeout(r() * 700) }
      else if (k < 0.94) { trail.push('wheel'); await page.mouse.move(from.x, from.y); await page.mouse.wheel(0, r() < 0.5 ? 240 : -240) }
      else { trail.push('tidy'); const d = await objectOf(page, 'duster'); await page.mouse.click(d.x, d.y); await page.mouse.click(from.x, from.y); await page.waitForTimeout(500); const t = await page.evaluate((n) => window.room.object(n), `tag-${String(Math.floor(r() * 5))}`); if (t) await page.mouse.click(t.x, t.y); else await page.keyboard.press('Escape') }
      await page.waitForTimeout(r() * 900)
    }
    await page.keyboard.press('Escape'); await rest(page)
    const rep = await page.evaluate(() => window.room.stopCollisions())
    for (const c of rep?.collisions.slice(0, 5) ?? []) console.log(`SOAK ${String(books)}/${String(seed)}/${String(round)} ${trail.join()} | ${c.first} | ${c.second}: ${c.depth.toFixed(1)} mm at ${c.at.toFixed(2)}, ${String(c.samples)} (${c.phases}) ${String(c.place)}`)
  }
  console.log(`SOAK ${String(books)}/${String(seed)} done`)
})
