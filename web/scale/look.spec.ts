import { writeFileSync } from 'node:fs'
import type { Page } from '@playwright/test'
import { crossedLine, crossOut, expectDry, rubAll, rubOut, writeLine } from './card.ts'
import { turnLampOff } from './contrast.ts'
import { open, openBook, rest, test } from './room.ts'
const D = '/private/tmp/claude-502/s/083334099652/scratchpad/wb4/'
const REVIEW = 'Better the second time. The mayor is the best part of it, and I read the end two times.'
const fill = async (page: Page) => {
  const book = await openBook(page, 'Foundation')
  await writeLine(book, 'May 2024', 9, REVIEW)
  await writeLine(book, '2022', 6, 'Too long.')
  await crossOut(book, 'May 2024')
  await rest(page)
  return book
}
test.use({ viewport: { width: 1000, height: 700 } })
test('look', async ({ page }) => {
  test.setTimeout(200_000)
  await open(page, 0)
  const book = await fill(page)
  await page.mouse.move(700, 690)
  await page.waitForTimeout(900)
  await page.screenshot({ path: `${D}card-crossed.png` })
  await crossedLine(book).click()
  await rubOut(book).click()
  await rest(page)
  const clip = { x: 180, y: 100, width: 300, height: 480 }
  const frames: string[] = []
  const shot = async () => { frames.push((await page.screenshot({ clip })).toString('base64')) }
  await shot()
  await rubAll(book).click()
  const at = (rubbed: number) => page.waitForFunction((rubbed) => Number(document.querySelector<HTMLElement>('[data-rubbed]')?.dataset['rubbed'] ?? 0) >= rubbed, rubbed, { polling: 'raf' })
  await at(1.4)
  await shot()
  await at(3.3)
  await shot()
  await rest(page)
  await page.waitForTimeout(1000)
  await shot()
  const strip = await page.evaluate(async (frames) => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 1000, height: 400 })
    const context = canvas.getContext('2d')
    for (const [index, frame] of frames.entries()) {
      const picture = new Image()
      picture.src = `data:image/png;base64,${frame}`
      await picture.decode()
      context?.drawImage(picture, index * 250, 0, 250, 400)
    }
    return canvas.toDataURL('image/png').split(',')[1] ?? ''
  }, frames)
  writeFileSync(`${D}card-rub-strip.png`, Buffer.from(strip, 'base64'))
  await book.locator('.note-corner').click()
  await rest(page)
  await book.getByRole('textbox', { name: 'Private note' }).fill('Bob has it since May. Ask at the party in June, and take the other two books too.')
  await page.keyboard.press('Control+Enter')
  await rest(page)
  await book.locator('.note-corner').click()
  await rest(page)
  await book.getByRole('button', { name: 'Cross out the private note' }).click()
  await expectDry(crossedLine(book, 'private note'))
  await page.keyboard.type('Ann has it now.')
  await page.mouse.move(700, 690)
  await page.waitForTimeout(1500)
  await page.screenshot({ path: `${D}note-crossed.png` })
})
test('night', async ({ page }) => {
  await open(page, 0)
  await turnLampOff(page)
  await fill(page)
  await page.mouse.move(700, 690)
  await page.waitForTimeout(900)
  await page.screenshot({ path: `${D}card-crossed-night.png` })
})
