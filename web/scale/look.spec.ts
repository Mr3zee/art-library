import { crossedLine, crossOut, writeLine } from './card.ts'
import { open, openBook, test } from './room.ts'
test('look', async ({ page }) => {
  await open(page, 0)
  page.on('console', (m) => { if (m.text().startsWith('EV')) console.log(m.text()) })
  const book = await openBook(page, 'Foundation')
  await writeLine(book, 'May 2024', 9, 'Better the second time. The mayor is the best part of it, and I read the end two times.')
  await crossOut(book, 'May 2024')
  await page.evaluate(() => {
    for (const name of ['mousedown', 'mouseup', 'click'])
      window.addEventListener(name, (e) => { console.log('EV', name, performance.now().toFixed(0), (e as MouseEvent).detail, (e.target as HTMLElement).className, (e.target as HTMLElement).textContent?.slice(0, 20), (e as MouseEvent).clientY, document.querySelector('.crossed-actions')?.getBoundingClientRect().top) }, true)
  })
  for (let i = 0; i < 6; i++) {
    console.log('--')
    await crossedLine(book).click()
    await book.getByRole('button', { name: /^Rub it out/ }).click()
    await page.waitForTimeout(100)
    console.log(await book.getByRole('button', { name: /^Rub all/ }).count())
    if (i % 2) await page.waitForTimeout(1500)
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    if (i % 3) await page.waitForTimeout(700)
  }
  await page.waitForTimeout(700)
  await page.screenshot({ path: '/private/tmp/claude-502/s/083334099652/scratchpad/wb4/dbg.png' })
})
